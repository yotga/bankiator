import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import type { ImportConfig, IsoDate, Movement, StoredSource } from '@/domain/types'
import { processSource } from '@/domain/import'
import { readWorkbook, type Workbook } from '@/domain/xlsx'
import * as idb from '@/db/idb'
import { useCategoriesStore } from './categories'

export interface Source {
  id: string
  name: string
  fileName: string
  hash: string
  config: ImportConfig
  importedAt: string
  /** Ordenados por fecha efectiva y, dentro del día, por `seq`. */
  movements: Movement[]
  invalidCount: number
}

export interface SourceSummary {
  id: string
  name: string
  fileName: string
  count: number
  firstDate: IsoDate | null
  lastDate: IsoDate | null
  balanceComputed: boolean
  importedAt: string
}

export interface NewSource {
  name: string
  fileName: string
  raw: ArrayBuffer
  hash: string
  config: ImportConfig
  /** Solo `xlsx`: libro ya leído (si falta se lee de `raw`). */
  workbook?: Workbook
}

function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

/** Aplica una fecha editada a un movimiento (o la restaura si coincide con la del CSV o es `null`). */
function withDate(m: Movement, date: IsoDate | null): Movement {
  const original = m.originalDate ?? m.date
  if (date === null || date === original) {
    const { originalDate: _omit, ...rest } = m
    return { ...rest, date: original }
  }
  return { ...m, date, originalDate: original }
}

/** Fechas editadas de un CSV, por `seq`, a partir de sus movimientos. */
function dateEditsOf(movements: Movement[]): Record<number, IsoDate> {
  const dates: Record<number, IsoDate> = {}
  for (const m of movements) if (m.originalDate !== undefined) dates[m.seq] = m.date
  return dates
}

/**
 * Orden cronológico por fecha efectiva y, dentro del día, por `seq`. Sin fechas editadas
 * coincide con el orden por `seq`; los saldos del dashboard dependen de este orden.
 */
function byDate(movements: Movement[]): Movement[] {
  return [...movements].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.seq - b.seq))
}

/** `seq` de los movimientos no visibles de un CSV. */
function hiddenSeqsOf(movements: Movement[]): number[] {
  return movements.filter((m) => m.hidden).map((m) => m.seq).sort((a, b) => a - b)
}

/** Marca un movimiento como visible (sin el campo) o no visible (`hidden: true`). */
function withHidden(m: Movement, hidden: boolean): Movement {
  if (hidden) return m.hidden ? m : { ...m, hidden: true }
  if (!m.hidden) return m
  const { hidden: _omit, ...rest } = m
  return rest
}

/**
 * Libro de una fuente `xlsx` leído de sus bytes; `undefined` si es CSV o si no se
 * puede leer (la fuente se carga entonces sin movimientos en lugar de romper la carga).
 */
async function workbookOf(stored: Pick<StoredSource, 'raw' | 'config'>): Promise<Workbook | undefined> {
  if (stored.config.fileType !== 'xlsx') return undefined
  try {
    return await readWorkbook(stored.raw)
  } catch {
    return undefined
  }
}

function build(stored: StoredSource, workbook?: Workbook, dates: Record<number, IsoDate> = {}, hidden: ReadonlySet<number> = new Set()): Source {
  const { movements, invalid } = processSource(stored.raw, stored.config, workbook)
  return {
    id: stored.id,
    name: stored.name,
    fileName: stored.fileName,
    hash: stored.hash,
    config: stored.config,
    importedAt: stored.importedAt,
    movements: byDate(
      movements.map((m) => {
        const movement: Movement = { ...m, id: `${stored.id}:${m.seq}`, sourceId: stored.id }
        const edited = dates[m.seq]
        const dated = edited === undefined ? movement : withDate(movement, edited)
        return hidden.has(m.seq) ? withHidden(dated, true) : dated
      }),
    ),
    invalidCount: invalid.length,
  }
}

async function requestPersistentStorage(): Promise<void> {
  try {
    if (navigator.storage?.persist && !(await navigator.storage.persisted())) await navigator.storage.persist()
  } catch {
    /* no soportado: se ignora */
  }
}

export const useSourcesStore = defineStore('sources', () => {
  // shallowRef: los movimientos no necesitan reactividad profunda (se reemplazan enteros)
  const sources = shallowRef<Source[]>([])
  const loaded = ref(false)
  const loading = ref(false)

  const sourceOrder = computed(() => new Map(sources.value.map((s, i) => [s.id, i])))

  /** Lista unificada, ordenada cronológicamente (fecha, CSV, posición). */
  const allMovements = computed<Movement[]>(() => {
    const order = sourceOrder.value
    return sources.value
      .flatMap((s) => s.movements)
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : order.get(a.sourceId)! - order.get(b.sourceId)! || a.seq - b.seq))
  })

  const sourceNames = computed(() => new Map(sources.value.map((s) => [s.id, s.name])))

  const summaries = computed<SourceSummary[]>(() =>
    sources.value.map((s) => {
      // Con fechas editadas el orden por `seq` ya no garantiza el orden por fecha
      let firstDate: IsoDate | null = null
      let lastDate: IsoDate | null = null
      for (const m of s.movements) {
        if (firstDate === null || m.date < firstDate) firstDate = m.date
        if (lastDate === null || m.date > lastDate) lastDate = m.date
      }
      return {
        id: s.id,
        name: s.name,
        fileName: s.fileName,
        count: s.movements.length,
        firstDate,
        lastDate,
        balanceComputed: s.config.columns.balance === null,
        importedAt: s.importedAt,
      }
    }),
  )

  const hasData = computed(() => sources.value.length > 0)

  /** Marca de tiempo estrictamente creciente: fija el orden de los CSV entre recargas. */
  function nextTimestamp(): string {
    const last = sources.value.reduce((max, s) => Math.max(max, Date.parse(s.importedAt)), 0)
    return new Date(Math.max(Date.now(), last + 1)).toISOString()
  }

  function isNameTaken(name: string, exceptId?: string): boolean {
    const n = name.trim().toLocaleLowerCase('es')
    return sources.value.some((s) => s.id !== exceptId && s.name.trim().toLocaleLowerCase('es') === n)
  }

  function findByHash(hash: string): Source | undefined {
    return sources.value.find((s) => s.hash === hash)
  }

  async function load(): Promise<void> {
    if (loaded.value || loading.value) return
    loading.value = true
    try {
      const [stored, edits, hidden] = await Promise.all([idb.listSources(), idb.listDateEdits(), idb.listHidden()])
      const datesBySource = new Map(edits.map((r) => [r.sourceId, r.dates]))
      const hiddenBySource = new Map(hidden.map((r) => [r.sourceId, new Set(r.seqs)]))
      const workbooks = await Promise.all(stored.map(workbookOf))
      const built = stored.map((s, i) => build(s, workbooks[i], datesBySource.get(s.id), hiddenBySource.get(s.id)))
      await useCategoriesStore().syncSources(built)
      sources.value = built
      loaded.value = true
    } finally {
      loading.value = false
    }
  }

  async function add(input: NewSource): Promise<Source> {
    const name = input.name.trim()
    if (!name) throw new Error('El nombre es obligatorio')
    if (isNameTaken(name)) throw new Error(`Ya existe un archivo llamado "${name}"`)
    const stored: StoredSource = {
      id: newId(),
      name,
      fileName: input.fileName,
      raw: input.raw,
      hash: input.hash,
      config: JSON.parse(JSON.stringify(input.config)),
      importedAt: nextTimestamp(),
    }
    const source = build(stored, input.workbook ?? (await workbookOf(stored)))
    await idb.saveSource(stored)
    // Se categoriza con la configuración actual antes de mostrarse
    await useCategoriesStore().assignSource(source)
    const first = sources.value.length === 0
    sources.value = [...sources.value, source]
    if (first) void requestPersistentStorage()
    return source
  }

  async function rename(id: string, name: string): Promise<void> {
    const trimmed = name.trim()
    if (!trimmed) throw new Error('El nombre es obligatorio')
    if (isNameTaken(trimmed, id)) throw new Error(`Ya existe un archivo llamado "${trimmed}"`)
    await idb.renameSource(id, trimmed)
    sources.value = sources.value.map((s) => (s.id === id ? { ...s, name: trimmed } : s))
  }

  /**
   * Edita la fecha de un movimiento; `null` (o la fecha original del CSV) la restaura.
   * Solo cambia la fecha: saldo, categoría y posición en el CSV se conservan.
   */
  async function setMovementDate(movementId: string, date: IsoDate | null): Promise<void> {
    const source = sources.value.find((s) => s.movements.some((m) => m.id === movementId))
    if (!source) throw new Error(`No existe el movimiento ${movementId}`)
    const movements = byDate(source.movements.map((m) => (m.id === movementId ? withDate(m, date) : m)))
    await idb.saveDateEdits({ sourceId: source.id, dates: dateEditsOf(movements) })
    sources.value = sources.value.map((s) => (s.id === source.id ? { ...s, movements } : s))
  }

  /**
   * Marca como visibles o no visibles los movimientos indicados (de uno o varios CSV).
   * Solo cambia la visibilidad: fecha, importe, saldo, categoría y orden se conservan.
   */
  async function setHidden(movementIds: readonly string[], hidden: boolean): Promise<void> {
    const ids = new Set(movementIds)
    if (ids.size === 0) return
    const changed = new Map<string, Movement[]>()
    for (const s of sources.value) {
      if (!s.movements.some((m) => ids.has(m.id) && !!m.hidden !== hidden)) continue
      changed.set(s.id, s.movements.map((m) => (ids.has(m.id) ? withHidden(m, hidden) : m)))
    }
    if (changed.size === 0) return
    await idb.saveHidden([...changed].map(([sourceId, movements]) => ({ sourceId, seqs: hiddenSeqsOf(movements) })))
    sources.value = sources.value.map((s) => (changed.has(s.id) ? { ...s, movements: changed.get(s.id)! } : s))
  }

  async function remove(id: string): Promise<void> {
    await idb.deleteSource(id)
    await idb.deleteDateEdits(id)
    await idb.deleteHidden(id)
    await useCategoriesStore().forgetSource(id)
    sources.value = sources.value.filter((s) => s.id !== id)
  }

  async function clearAll(): Promise<void> {
    await idb.clearSources()
    await idb.clearDateEdits()
    await idb.clearHidden()
    await useCategoriesStore().forgetAll()
    sources.value = []
  }

  return { sources, loaded, loading, allMovements, sourceNames, summaries, hasData, isNameTaken, findByHash, load, add, rename, setMovementDate, setHidden, remove, clearAll }
})
