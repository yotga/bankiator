import { defineStore } from 'pinia'
import { computed, ref, shallowRef } from 'vue'
import type { Movement } from '@/domain/types'
import {
  DEFAULT_CATEGORIES,
  UNKNOWN_CATEGORY,
  addWordTo,
  categorizeSource,
  compileRules,
  configSignature,
  moveTo,
  renumber,
  sortCategories,
  validateCategoryName,
  type Category,
} from '@/domain/categorize'
import { normalizeText } from '@/utils/format'
import * as idb from '@/db/idb'
import type { StoredAssignments } from '@/db/idb'
import { useSourcesStore } from './sources'

const SEEDED_KEY = 'categoriesSeeded'

/** CSV a categorizar: su id y sus movimientos (con `seq`). */
export interface CategorizableSource {
  id: string
  movements: Pick<Movement, 'seq' | 'description'>[]
}

function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID()
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

export const useCategoriesStore = defineStore('categories', () => {
  /** Categorías ordenadas por `order` (1..N). */
  const categories = shallowRef<Category[]>([])
  /** Asignaciones guardadas por CSV. Se reemplaza entero en cada cambio. */
  const assignments = shallowRef<Map<string, StoredAssignments>>(new Map())
  const loaded = ref(false)
  const recalculating = ref(false)
  let loadPromise: Promise<void> | null = null

  const byId = computed(() => new Map(categories.value.map((c) => [c.id, c])))
  const signature = computed(() => configSignature(categories.value))
  /** Hay CSV categorizados con una configuración distinta de la actual. */
  const pendingRecalc = computed(() => [...assignments.value.values()].some((r) => r.signature !== signature.value))

  async function doLoad(): Promise<void> {
    let stored = await idb.listCategories()
    if (!(await idb.getMeta<boolean>(SEEDED_KEY))) {
      if (stored.length === 0) {
        stored = DEFAULT_CATEGORIES.map((c) => ({ ...c, words: [...c.words], id: newId() }))
        await idb.replaceCategories(stored)
      }
      await idb.setMeta(SEEDED_KEY, true)
    }
    const records = await idb.listAssignments()
    categories.value = renumber(sortCategories(stored))
    assignments.value = new Map(records.map((r) => [r.sourceId, r]))
    loaded.value = true
  }

  /** Carga la configuración y las asignaciones (una sola vez); crea las de ejemplo el primer día. */
  function load(): Promise<void> {
    loadPromise ??= doLoad().catch((e) => {
      loadPromise = null
      throw e
    })
    return loadPromise
  }

  // ---- Consulta -------------------------------------------------------------

  /** Id de la categoría guardada del movimiento; `null` si es Desconocida o la categoría ya no existe. */
  function categoryIdOf(m: Pick<Movement, 'sourceId' | 'seq'>): string | null {
    const id = assignments.value.get(m.sourceId)?.categoryIds[m.seq] ?? null
    return id !== null && byId.value.has(id) ? id : null
  }

  function categoryNameOf(m: Pick<Movement, 'sourceId' | 'seq'>): string {
    const id = categoryIdOf(m)
    return id === null ? UNKNOWN_CATEGORY : byId.value.get(id)!.name
  }

  function nameError(name: string, exceptId?: string): string | null {
    return validateCategoryName(name, categories.value, exceptId)
  }

  // ---- Configuración --------------------------------------------------------

  async function commit(next: Category[]): Promise<void> {
    const ordered = renumber(next)
    await idb.replaceCategories(ordered)
    categories.value = ordered
  }

  async function add(name: string): Promise<Category> {
    await load()
    const error = nameError(name)
    if (error) throw new Error(error)
    const category: Category = { id: newId(), name: name.trim(), words: [], order: categories.value.length + 1 }
    await commit([...categories.value, category])
    return category
  }

  async function rename(id: string, name: string): Promise<void> {
    const error = nameError(name, id)
    if (error) throw new Error(error)
    await commit(categories.value.map((c) => (c.id === id ? { ...c, name: name.trim() } : c)))
  }

  async function remove(id: string): Promise<void> {
    await commit(categories.value.filter((c) => c.id !== id))
  }

  async function addWord(id: string, word: string): Promise<boolean> {
    const current = byId.value.get(id)
    if (!current) return false
    const words = addWordTo(current.words, word)
    if (words === current.words) return false
    await commit(categories.value.map((c) => (c.id === id ? { ...c, words } : c)))
    return true
  }

  async function removeWord(id: string, word: string): Promise<void> {
    const key = normalizeText(word.trim())
    await commit(categories.value.map((c) => (c.id === id ? { ...c, words: c.words.filter((w) => normalizeText(w.trim()) !== key) } : c)))
  }

  async function setOrder(id: string, order: number): Promise<void> {
    await commit(moveTo(categories.value, id, order))
  }

  // ---- Asignaciones ---------------------------------------------------------

  function compute(source: CategorizableSource, rules = compileRules(categories.value)): StoredAssignments {
    return { sourceId: source.id, signature: signature.value, categoryIds: categorizeSource(source.movements, rules) }
  }

  async function store(records: StoredAssignments[]): Promise<void> {
    if (records.length === 0) return
    await idb.saveAssignments(records)
    const next = new Map(assignments.value)
    for (const r of records) next.set(r.sourceId, r)
    assignments.value = next
  }

  /** Categoriza un CSV con la configuración actual y guarda el resultado. */
  async function assignSource(source: CategorizableSource): Promise<void> {
    await load()
    await store([compute(source)])
  }

  /**
   * Al cargar: categoriza los CSV sin asignaciones guardadas (p. ej. importados antes de
   * existir categorías) o cuyo número de movimientos no coincide, y olvida las huérfanas.
   */
  async function syncSources(sources: CategorizableSource[]): Promise<void> {
    await load()
    const rules = compileRules(categories.value)
    const missing = sources.filter((s) => assignments.value.get(s.id)?.categoryIds.length !== s.movements.length)
    await store(missing.map((s) => compute(s, rules)))
    const ids = new Set(sources.map((s) => s.id))
    for (const sourceId of assignments.value.keys()) if (!ids.has(sourceId)) await forgetSource(sourceId)
  }

  async function forgetSource(sourceId: string): Promise<void> {
    await idb.deleteAssignments(sourceId)
    if (!assignments.value.has(sourceId)) return
    const next = new Map(assignments.value)
    next.delete(sourceId)
    assignments.value = next
  }

  /** Elimina todas las asignaciones; la configuración de categorías se conserva. */
  async function forgetAll(): Promise<void> {
    await idb.clearAssignments()
    assignments.value = new Map()
  }

  /** Recalcula la categoría de todos los movimientos de todos los CSV con la configuración actual. */
  async function recalculate(): Promise<void> {
    recalculating.value = true
    try {
      await load()
      const rules = compileRules(categories.value)
      await store(useSourcesStore().sources.map((s) => compute(s, rules)))
    } finally {
      recalculating.value = false
    }
  }

  return {
    categories,
    assignments,
    loaded,
    recalculating,
    signature,
    pendingRecalc,
    byId,
    load,
    categoryIdOf,
    categoryNameOf,
    nameError,
    add,
    rename,
    remove,
    addWord,
    removeWord,
    setOrder,
    assignSource,
    syncSources,
    forgetSource,
    forgetAll,
    recalculate,
  }
})
