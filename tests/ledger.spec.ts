import { describe, it, expect, beforeEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useSourcesStore } from '@/stores/sources'
import * as idb from '@/db/idb'
import { resetIndexedDb, csvWith, newSource, config, enc } from './helpers'
import type { StoredSource } from '@/domain/types'

beforeEach(async () => {
  await resetIndexedDb()
  setActivePinia(createPinia())
})

describe('4.1 capa IndexedDB', () => {
  const stored = (id: string, importedAt: string): StoredSource => ({
    id,
    name: id,
    fileName: `${id}.csv`,
    raw: enc('x'),
    hash: id,
    config,
    importedAt,
  })

  it('guarda, lista en orden de importación, renombra, elimina y borra todo', async () => {
    await idb.saveSource(stored('b', '2024-02-01T00:00:00Z'))
    await idb.saveSource(stored('a', '2024-01-01T00:00:00Z'))
    expect((await idb.listSources()).map((s) => s.id)).toEqual(['a', 'b'])
    const listed = await idb.listSources()
    expect(new TextDecoder().decode(listed[0].raw)).toBe('x')

    await idb.renameSource('a', 'Nuevo')
    expect((await idb.listSources())[0].name).toBe('Nuevo')

    await idb.deleteSource('a')
    expect((await idb.listSources()).map((s) => s.id)).toEqual(['b'])

    await idb.clearSources()
    expect(await idb.listSources()).toEqual([])
  })
  it('renombrar un id inexistente falla', async () => {
    await expect(idb.renameSource('nope', 'x')).rejects.toThrow()
  })
})

describe('4.2 sourcesStore', () => {
  it('unión de dos CSV (100 + 50 = 150) ordenada cronológicamente', async () => {
    const store = useSourcesStore()
    await store.add(newSource('A', csvWith(100, '2024-01-01')))
    await store.add(newSource('B', csvWith(50, '2023-12-01')))
    expect(store.allMovements).toHaveLength(150)
    const dates = store.allMovements.map((m) => m.date)
    expect([...dates].sort()).toEqual(dates)
    expect(store.allMovements[0].date).toBe('2023-12-01')
  })

  it('movimientos idénticos de distintos CSV no se fusionan', async () => {
    const store = useSourcesStore()
    const text = csvWith(3)
    await store.add(newSource('A', text))
    await store.add(newSource('B', text))
    expect(store.allMovements).toHaveLength(6)
  })

  it('persiste y reconstruye tras recargar', async () => {
    const store = useSourcesStore()
    await store.add(newSource('A', csvWith(10)))
    await store.add(newSource('B', csvWith(5)))

    setActivePinia(createPinia())
    const reloaded = useSourcesStore()
    expect(reloaded.hasData).toBe(false)
    await reloaded.load()
    expect(reloaded.summaries.map((s) => [s.name, s.count])).toEqual([
      ['A', 10],
      ['B', 5],
    ])
    expect(reloaded.allMovements).toHaveLength(15)
  })

  it('eliminar un CSV quita sus movimientos', async () => {
    const store = useSourcesStore()
    await store.add(newSource('A', csvWith(10)))
    const b = await store.add(newSource('B', csvWith(50)))
    await store.remove(b.id)
    expect(store.allMovements).toHaveLength(10)
    expect(store.summaries.map((s) => s.name)).toEqual(['A'])
    expect(await idb.listSources()).toHaveLength(1)
  })

  it('renombrar mantiene la unicidad y persiste', async () => {
    const store = useSourcesStore()
    const a = await store.add(newSource('Cuenta 1', csvWith(2)))
    await store.add(newSource('Otra', csvWith(2)))
    await store.rename(a.id, 'BBVA nómina')
    expect(store.sourceNames.get(a.id)).toBe('BBVA nómina')
    await expect(store.rename(a.id, 'otra')).rejects.toThrow(/Ya existe/)
    expect((await idb.listSources()).find((s) => s.id === a.id)?.name).toBe('BBVA nómina')
  })

  it('nombre duplicado al añadir', async () => {
    const store = useSourcesStore()
    await store.add(newSource('A', csvWith(1)))
    expect(store.isNameTaken(' a ')).toBe(true)
    await expect(store.add(newSource('A', csvWith(1)))).rejects.toThrow(/Ya existe/)
  })

  it('borrar todos los datos', async () => {
    const store = useSourcesStore()
    await store.add(newSource('A', csvWith(3)))
    await store.clearAll()
    expect(store.allMovements).toEqual([])
    expect(await idb.listSources()).toEqual([])
  })

  it('resumen con rango de fechas, origen del saldo y búsqueda por hash', async () => {
    const store = useSourcesStore()
    await store.add(newSource('A', csvWith(31, '2024-01-01')))
    const noBalance = { ...config, columns: { ...config.columns, balance: null } }
    await store.add(newSource('B', csvWith(2), { config: noBalance, hash: 'h-b' }))
    expect(store.summaries[0]).toMatchObject({ count: 31, firstDate: '2024-01-01', lastDate: '2024-01-31', balanceComputed: false })
    expect(store.summaries[1].balanceComputed).toBe(true)
    expect(store.findByHash('h-b')?.name).toBe('B')
    expect(store.findByHash('zzz')).toBeUndefined()
  })
})
