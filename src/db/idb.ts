import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { IsoDate, StoredSource } from '@/domain/types'
import type { Category } from '@/domain/categorize'

/** Categoría asignada a cada movimiento de un CSV (por `seq`; `null` = Desconocida). */
export interface StoredAssignments {
  sourceId: string
  /** Firma de la configuración de categorías con la que se calcularon. */
  signature: string
  categoryIds: (string | null)[]
}

/** Fechas editadas por el usuario en los movimientos de un CSV (por `seq`). */
export interface StoredDateEdits {
  sourceId: string
  dates: Record<number, IsoDate>
}

/** Movimientos de un CSV marcados como no visibles (por `seq`). */
export interface StoredHidden {
  sourceId: string
  seqs: number[]
}

export interface MetaEntry {
  key: string
  value: unknown
}

interface BanksDB extends DBSchema {
  sources: { key: string; value: StoredSource }
  categories: { key: string; value: Category }
  assignments: { key: string; value: StoredAssignments }
  meta: { key: string; value: MetaEntry }
  dateEdits: { key: string; value: StoredDateEdits }
  hidden: { key: string; value: StoredHidden }
}

const DB_NAME = 'movimientos-bancarios'
const DB_VERSION = 4
let dbPromise: Promise<IDBPDatabase<BanksDB>> | null = null

function db(): Promise<IDBPDatabase<BanksDB>> {
  dbPromise ??= openDB<BanksDB>(DB_NAME, DB_VERSION, {
    upgrade(database) {
      // v1: CSVs importados. v2: categorías, asignaciones y metadatos. v3: fechas editadas.
      // v4: movimientos no visibles.
      // Cada versión solo añade almacenes: los datos existentes no se tocan.
      if (!database.objectStoreNames.contains('sources')) database.createObjectStore('sources', { keyPath: 'id' })
      if (!database.objectStoreNames.contains('categories')) database.createObjectStore('categories', { keyPath: 'id' })
      if (!database.objectStoreNames.contains('assignments')) database.createObjectStore('assignments', { keyPath: 'sourceId' })
      if (!database.objectStoreNames.contains('meta')) database.createObjectStore('meta', { keyPath: 'key' })
      if (!database.objectStoreNames.contains('dateEdits')) database.createObjectStore('dateEdits', { keyPath: 'sourceId' })
      if (!database.objectStoreNames.contains('hidden')) database.createObjectStore('hidden', { keyPath: 'sourceId' })
    },
  })
  return dbPromise
}

export async function listSources(): Promise<StoredSource[]> {
  const all = await (await db()).getAll('sources')
  return all.sort((a, b) => a.importedAt.localeCompare(b.importedAt))
}

export async function saveSource(source: StoredSource): Promise<void> {
  await (await db()).put('sources', source)
}

export async function renameSource(id: string, name: string): Promise<void> {
  const database = await db()
  const tx = database.transaction('sources', 'readwrite')
  const current = await tx.store.get(id)
  if (!current) throw new Error(`No existe el archivo ${id}`)
  await tx.store.put({ ...current, name })
  await tx.done
}

export async function deleteSource(id: string): Promise<void> {
  await (await db()).delete('sources', id)
}

export async function clearSources(): Promise<void> {
  await (await db()).clear('sources')
}

export async function listCategories(): Promise<Category[]> {
  const all = await (await db()).getAll('categories')
  return all.sort((a, b) => a.order - b.order)
}

/** Sustituye toda la configuración de categorías en una transacción. */
export async function replaceCategories(categories: Category[]): Promise<void> {
  const tx = (await db()).transaction('categories', 'readwrite')
  await tx.store.clear()
  for (const c of categories) await tx.store.put({ ...c, words: [...c.words] })
  await tx.done
}

export async function listAssignments(): Promise<StoredAssignments[]> {
  return (await db()).getAll('assignments')
}

export async function saveAssignments(records: StoredAssignments[]): Promise<void> {
  const tx = (await db()).transaction('assignments', 'readwrite')
  for (const r of records) await tx.store.put({ ...r, categoryIds: [...r.categoryIds] })
  await tx.done
}

export async function deleteAssignments(sourceId: string): Promise<void> {
  await (await db()).delete('assignments', sourceId)
}

export async function clearAssignments(): Promise<void> {
  await (await db()).clear('assignments')
}

export async function listDateEdits(): Promise<StoredDateEdits[]> {
  return (await db()).getAll('dateEdits')
}

/** Guarda las fechas editadas de un CSV; sin ninguna fecha se elimina el registro. */
export async function saveDateEdits(record: StoredDateEdits): Promise<void> {
  if (Object.keys(record.dates).length === 0) return deleteDateEdits(record.sourceId)
  await (await db()).put('dateEdits', { sourceId: record.sourceId, dates: { ...record.dates } })
}

export async function deleteDateEdits(sourceId: string): Promise<void> {
  await (await db()).delete('dateEdits', sourceId)
}

export async function clearDateEdits(): Promise<void> {
  await (await db()).clear('dateEdits')
}

export async function listHidden(): Promise<StoredHidden[]> {
  return (await db()).getAll('hidden')
}

/** Guarda los movimientos no visibles de varios CSV en una transacción; sin ninguno se elimina el registro. */
export async function saveHidden(records: StoredHidden[]): Promise<void> {
  const tx = (await db()).transaction('hidden', 'readwrite')
  for (const r of records) {
    if (r.seqs.length === 0) await tx.store.delete(r.sourceId)
    else await tx.store.put({ sourceId: r.sourceId, seqs: [...r.seqs] })
  }
  await tx.done
}

export async function deleteHidden(sourceId: string): Promise<void> {
  await (await db()).delete('hidden', sourceId)
}

export async function clearHidden(): Promise<void> {
  await (await db()).clear('hidden')
}

export async function getMeta<T>(key: string): Promise<T | undefined> {
  return (await (await db()).get('meta', key))?.value as T | undefined
}

export async function setMeta(key: string, value: unknown): Promise<void> {
  await (await db()).put('meta', { key, value })
}

/** Solo para tests: cierra la conexión para poder reabrir/borrar la base de datos. */
export async function closeDb(): Promise<void> {
  if (dbPromise) (await dbPromise).close()
  dbPromise = null
}
