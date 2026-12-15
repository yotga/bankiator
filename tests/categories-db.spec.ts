import { describe, it, expect, beforeEach } from 'vitest'
import { openDB } from 'idb'
import * as idb from '@/db/idb'
import { resetIndexedDb, config, enc } from './helpers'

beforeEach(async () => {
  await resetIndexedDb()
})

describe('2.1 IndexedDB v2: categorías, asignaciones y meta', () => {
  it('guarda y lista categorías por orden, sustituyendo la configuración entera', async () => {
    await idb.replaceCategories([
      { id: 'b', name: 'B', words: ['y'], order: 2 },
      { id: 'a', name: 'A', words: ['x'], order: 1 },
    ])
    expect((await idb.listCategories()).map((c) => c.id)).toEqual(['a', 'b'])
    await idb.replaceCategories([{ id: 'c', name: 'C', words: [], order: 1 }])
    expect((await idb.listCategories()).map((c) => c.id)).toEqual(['c'])
  })

  it('guarda, borra por CSV y borra todas las asignaciones', async () => {
    await idb.saveAssignments([
      { sourceId: 's1', signature: 'sig', categoryIds: ['a', null] },
      { sourceId: 's2', signature: 'sig', categoryIds: [null] },
    ])
    expect((await idb.listAssignments()).map((r) => r.sourceId).sort()).toEqual(['s1', 's2'])
    await idb.deleteAssignments('s1')
    expect((await idb.listAssignments()).map((r) => r.sourceId)).toEqual(['s2'])
    await idb.clearAssignments()
    expect(await idb.listAssignments()).toEqual([])
  })

  it('lee y escribe metadatos', async () => {
    expect(await idb.getMeta('categoriesSeeded')).toBeUndefined()
    await idb.setMeta('categoriesSeeded', true)
    expect(await idb.getMeta('categoriesSeeded')).toBe(true)
  })

  it('una base de datos de la versión 1 conserva sus CSV al abrirse en la versión 2', async () => {
    const v1 = await openDB('movimientos-bancarios', 1, {
      upgrade(database) {
        database.createObjectStore('sources', { keyPath: 'id' })
      },
    })
    await v1.put('sources', { id: 'old', name: 'Antiguo', fileName: 'a.csv', raw: enc('x'), hash: 'h', config, importedAt: '2024-01-01T00:00:00Z' })
    v1.close()

    expect((await idb.listSources()).map((s) => s.name)).toEqual(['Antiguo'])
    expect(await idb.listCategories()).toEqual([])
    expect(await idb.listAssignments()).toEqual([])
  })
})

describe('1.1 IndexedDB v3: fechas editadas', () => {
  it('guarda, lee, borra por CSV y borra todas las fechas editadas', async () => {
    await idb.saveDateEdits({ sourceId: 's1', dates: { 0: '2024-02-28', 3: '2024-03-01' } })
    await idb.saveDateEdits({ sourceId: 's2', dates: { 1: '2024-01-01' } })
    const all = await idb.listDateEdits()
    expect(all.find((r) => r.sourceId === 's1')?.dates).toEqual({ 0: '2024-02-28', 3: '2024-03-01' })
    await idb.deleteDateEdits('s1')
    expect((await idb.listDateEdits()).map((r) => r.sourceId)).toEqual(['s2'])
    await idb.saveDateEdits({ sourceId: 's2', dates: {} })
    expect(await idb.listDateEdits()).toEqual([])
    await idb.saveDateEdits({ sourceId: 's3', dates: { 0: '2024-01-01' } })
    await idb.clearDateEdits()
    expect(await idb.listDateEdits()).toEqual([])
  })

  it('una base de datos de la versión 2 conserva CSV y asignaciones al abrirse en la versión 3', async () => {
    const v2 = await openDB('movimientos-bancarios', 2, {
      upgrade(database) {
        database.createObjectStore('sources', { keyPath: 'id' })
        database.createObjectStore('categories', { keyPath: 'id' })
        database.createObjectStore('assignments', { keyPath: 'sourceId' })
        database.createObjectStore('meta', { keyPath: 'key' })
      },
    })
    await v2.put('sources', { id: 'old', name: 'Antiguo', fileName: 'a.csv', raw: enc('x'), hash: 'h', config, importedAt: '2024-01-01T00:00:00Z' })
    await v2.put('assignments', { sourceId: 'old', signature: 'sig', categoryIds: ['a'] })
    v2.close()

    expect((await idb.listSources()).map((s) => s.name)).toEqual(['Antiguo'])
    expect((await idb.listAssignments()).map((r) => r.categoryIds)).toEqual([['a']])
    expect(await idb.listDateEdits()).toEqual([])
  })
})
