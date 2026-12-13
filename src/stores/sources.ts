import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import type { ImportConfig, IsoDate, Movement, StoredSource } from '@/domain/types'
import { processSource } from '@/domain/import'
import * as idb from '@/db/idb'
import { useCategoriesStore } from './categories'

export interface Source {
  id: string
  name: string
  fileName: string
  hash: string
  config: ImportConfig
  importedAt: string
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
}

function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function build(stored: StoredSource): Source {
  const { movements, invalid } = processSource(stored.raw, stored.config)
  return {
    id: stored.id,
    name: stored.name,
    fileName: stored.fileName,
    hash: stored.hash,
    config: stored.config,
    importedAt: stored.importedAt,
    movements: movements.map((m) => ({ ...m, id: `${stored.id}:${m.seq}`, sourceId: stored.id })),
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
    sources.value.map((s) => ({
      id: s.id,
      name: s.name,
      fileName: s.fileName,
      count: s.movements.length,
      firstDate: s.movements[0]?.date ?? null,
      lastDate: s.movements[s.movements.length - 1]?.date ?? null,
      balanceComputed: s.config.columns.balance === null,
      importedAt: s.importedAt,
    })),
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
      const stored = await idb.listSources()
      const built = stored.map(build)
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
    if (isNameTaken(name)) throw new Error(`Ya existe un CSV llamado "${name}"`)
    const stored: StoredSource = {
      id: newId(),
      name,
      fileName: input.fileName,
      raw: input.raw,
      hash: input.hash,
      config: JSON.parse(JSON.stringify(input.config)),
      importedAt: nextTimestamp(),
    }
    const source = build(stored)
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
    if (isNameTaken(trimmed, id)) throw new Error(`Ya existe un CSV llamado "${trimmed}"`)
    await idb.renameSource(id, trimmed)
    sources.value = sources.value.map((s) => (s.id === id ? { ...s, name: trimmed } : s))
  }

  async function remove(id: string): Promise<void> {
    await idb.deleteSource(id)
    await useCategoriesStore().forgetSource(id)
    sources.value = sources.value.filter((s) => s.id !== id)
  }

  async function clearAll(): Promise<void> {
    await idb.clearSources()
    await useCategoriesStore().forgetAll()
    sources.value = []
  }

  return { sources, loaded, loading, allMovements, sourceNames, summaries, hasData, isNameTaken, findByHash, load, add, rename, remove, clearAll }
})
