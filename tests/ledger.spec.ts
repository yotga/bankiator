import { describe, it, expect, beforeEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useSourcesStore } from '@/stores/sources'
import { useCategoriesStore } from '@/stores/categories'
import { useDashboard } from '@/composables/useDashboard'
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

describe('fechas editadas por el usuario', () => {
  const CSV = [
    'Fecha;Concepto;Importe;Saldo',
    '27/02/2024;Café;-2,00;98,00',
    '28/02/2024;Compra;-10,00;88,00',
    '02/03/2024;Nómina;1.000,00;1.088,00',
    '03/03/2024;Seguro;-45,90;1.042,10',
  ].join('\n')
  const byDesc = (store: ReturnType<typeof useSourcesStore>, d: string) => store.allMovements.find((m) => m.description === d)!

  it('2.1 sin ediciones los movimientos no tienen fecha original y conservan el orden', async () => {
    const store = useSourcesStore()
    await store.add(newSource('A', CSV))
    expect(store.allMovements.map((m) => [m.seq, m.date])).toEqual([
      [0, '2024-02-27'],
      [1, '2024-02-28'],
      [2, '2024-03-02'],
      [3, '2024-03-03'],
    ])
    expect(store.allMovements.every((m) => !('originalDate' in m))).toBe(true)
  })

  it('2.1 la fecha editada se aplica al recargar', async () => {
    const store = useSourcesStore()
    await store.add(newSource('A', CSV))
    await store.setMovementDate(byDesc(store, 'Nómina').id, '2024-02-28')

    setActivePinia(createPinia())
    const reloaded = useSourcesStore()
    await reloaded.load()
    expect(byDesc(reloaded, 'Nómina')).toMatchObject({ date: '2024-02-28', originalDate: '2024-03-02', seq: 2 })
  })

  it('2.2 reordena la lista unificada y conserva saldo, importe y categoría', async () => {
    const store = useSourcesStore()
    const categories = useCategoriesStore()
    await store.add(newSource('A', CSV))
    const before = byDesc(store, 'Nómina')
    const categoryBefore = categories.categoryIdOf(before)

    await store.setMovementDate(before.id, '2024-02-27')
    expect(store.allMovements.map((m) => m.description)).toEqual(['Café', 'Nómina', 'Compra', 'Seguro'])
    const after = byDesc(store, 'Nómina')
    expect(after).toMatchObject({ date: '2024-02-27', originalDate: '2024-03-02', balance: 1088, amount: 1000, seq: 2 })
    expect(categories.categoryIdOf(after)).toBe(categoryBefore)
    // Los movimientos del CSV quedan ordenados por fecha efectiva (los saldos del dashboard dependen de ello)
    expect(store.sources[0].movements.map((m) => m.seq)).toEqual([0, 2, 1, 3])
  })

  it('2.2 restaurar con null o con la fecha original elimina la edición persistida', async () => {
    const store = useSourcesStore()
    await store.add(newSource('A', CSV))
    const id = byDesc(store, 'Nómina').id

    await store.setMovementDate(id, '2024-02-28')
    expect(await idb.listDateEdits()).toEqual([{ sourceId: store.sources[0].id, dates: { 2: '2024-02-28' } }])
    await store.setMovementDate(id, null)
    expect(byDesc(store, 'Nómina').date).toBe('2024-03-02')
    expect('originalDate' in byDesc(store, 'Nómina')).toBe(false)
    expect(await idb.listDateEdits()).toEqual([])

    await store.setMovementDate(id, '2024-02-28')
    await store.setMovementDate(id, '2024-03-02')
    expect('originalDate' in byDesc(store, 'Nómina')).toBe(false)
    expect(await idb.listDateEdits()).toEqual([])
  })

  it('2.2 editar un movimiento inexistente falla', async () => {
    const store = useSourcesStore()
    await expect(store.setMovementDate('nope:0', '2024-01-01')).rejects.toThrow()
  })

  it('2.3 eliminar el CSV y reimportarlo da las fechas originales', async () => {
    const store = useSourcesStore()
    const a = await store.add(newSource('A', CSV))
    await store.setMovementDate(byDesc(store, 'Nómina').id, '2024-02-28')
    await store.remove(a.id)
    expect(await idb.listDateEdits()).toEqual([])
    await store.add(newSource('A', CSV))
    expect(byDesc(store, 'Nómina').date).toBe('2024-03-02')
  })

  it('2.3 borrar todos los datos elimina las fechas editadas', async () => {
    const store = useSourcesStore()
    await store.add(newSource('A', CSV))
    await store.setMovementDate(byDesc(store, 'Nómina').id, '2024-02-28')
    await store.clearAll()
    expect(await idb.listDateEdits()).toEqual([])
  })

  it('2.3 el rango del CSV refleja una fecha editada fuera del rango original', async () => {
    const store = useSourcesStore()
    await store.add(newSource('A', CSV))
    await store.setMovementDate(byDesc(store, 'Café').id, '2024-04-15')
    expect(store.summaries[0]).toMatchObject({ firstDate: '2024-02-28', lastDate: '2024-04-15' })
    await store.setMovementDate(byDesc(store, 'Seguro').id, '2024-01-10')
    expect(store.summaries[0]).toMatchObject({ firstDate: '2024-01-10', lastDate: '2024-04-15' })
  })

  it('2.4 mover un ingreso de marzo a febrero cambia los ingresos mensuales y el saldo de fin de mes', async () => {
    const store = useSourcesStore()
    await store.add(newSource('A', CSV))
    const d = useDashboard()
    const point = (month: string) => d.series.value.find((p) => p.month === month)!
    expect([point('2024-02').income, point('2024-03').income]).toEqual([0, 1000])

    await store.setMovementDate(byDesc(store, 'Nómina').id, '2024-02-28')
    expect([point('2024-02').income, point('2024-03').income]).toEqual([1000, 0])
    // Fin de febrero: último movimiento del día 28 por orden del CSV (la nómina, seq 2)
    expect(point('2024-02').balance).toBe(1088)
    expect(point('2024-03').balance).toBe(1042.1)
  })
})

describe('visibilidad de los movimientos', () => {
  const CSV = [
    'Fecha;Concepto;Importe;Saldo',
    '27/02/2024;Café;-2,00;98,00',
    '28/02/2024;Traspaso a ahorro;-500,00;-402,00',
    '02/03/2024;Nómina;1.000,00;598,00',
  ].join('\n')
  const CSV_B = ['Fecha;Concepto;Importe;Saldo', '28/02/2024;Traspaso desde corriente;500,00;500,00'].join('\n')
  const byDesc = (store: ReturnType<typeof useSourcesStore>, d: string) => store.allMovements.find((m) => m.description === d)!

  it('1.2 capa IndexedDB: guarda, lista, elimina el registro vacío y borra', async () => {
    await idb.saveHidden([
      { sourceId: 'a', seqs: [1, 3] },
      { sourceId: 'b', seqs: [0] },
    ])
    expect((await idb.listHidden()).sort((x, y) => x.sourceId.localeCompare(y.sourceId))).toEqual([
      { sourceId: 'a', seqs: [1, 3] },
      { sourceId: 'b', seqs: [0] },
    ])
    await idb.saveHidden([{ sourceId: 'a', seqs: [] }])
    expect(await idb.listHidden()).toEqual([{ sourceId: 'b', seqs: [0] }])
    await idb.deleteHidden('b')
    expect(await idb.listHidden()).toEqual([])
    await idb.saveHidden([{ sourceId: 'c', seqs: [2] }])
    await idb.clearHidden()
    expect(await idb.listHidden()).toEqual([])
  })

  it('1.2 abre una base v3 existente sin perder datos y con todo visible', async () => {
    const { openDB } = await import('idb')
    const v3 = await openDB('movimientos-bancarios', 3, {
      upgrade(database) {
        for (const [name, keyPath] of [
          ['sources', 'id'],
          ['categories', 'id'],
          ['assignments', 'sourceId'],
          ['meta', 'key'],
          ['dateEdits', 'sourceId'],
        ])
          database.createObjectStore(name, { keyPath })
      },
    })
    await v3.put('sources', { id: 's1', name: 'A', fileName: 'a.csv', raw: enc(CSV), hash: 'h', config, importedAt: '2024-01-01T00:00:00Z' })
    await v3.put('dateEdits', { sourceId: 's1', dates: { 2: '2024-02-28' } })
    v3.close()

    const store = useSourcesStore()
    await store.load()
    expect(store.allMovements).toHaveLength(3)
    expect(byDesc(store, 'Nómina').date).toBe('2024-02-28')
    expect(store.allMovements.every((m) => !('hidden' in m))).toBe(true)
    expect(await idb.listHidden()).toEqual([])
  })

  it('1.3 recién importados son visibles y un movimiento oculto sigue oculto al recargar', async () => {
    const store = useSourcesStore()
    await store.add(newSource('A', CSV))
    expect(store.allMovements.every((m) => !('hidden' in m))).toBe(true)
    await store.setHidden([byDesc(store, 'Traspaso a ahorro').id], true)

    setActivePinia(createPinia())
    const reloaded = useSourcesStore()
    await reloaded.load()
    expect(byDesc(reloaded, 'Traspaso a ahorro').hidden).toBe(true)
    expect(byDesc(reloaded, 'Nómina').hidden).toBeUndefined()
  })

  it('1.4 ocultar y mostrar varios ids de distintos CSV persiste y no altera el movimiento', async () => {
    const store = useSourcesStore()
    const a = await store.add(newSource('A', CSV))
    const b = await store.add(newSource('B', CSV_B))
    const before = store.allMovements.map(({ hidden: _h, ...m }) => m)
    const ids = [byDesc(store, 'Traspaso a ahorro').id, byDesc(store, 'Traspaso desde corriente').id]

    await store.setHidden(ids, true)
    expect(store.allMovements.filter((m) => m.hidden).map((m) => m.description)).toEqual(['Traspaso a ahorro', 'Traspaso desde corriente'])
    expect(store.allMovements.map(({ hidden: _h, ...m }) => m)).toEqual(before)
    expect(byDesc(store, 'Traspaso a ahorro')).toMatchObject({ date: '2024-02-28', amount: -500, balance: -402, seq: 1 })
    expect((await idb.listHidden()).sort((x, y) => (x.sourceId === a.id ? -1 : y.sourceId === a.id ? 1 : 0))).toEqual([
      { sourceId: a.id, seqs: [1] },
      { sourceId: b.id, seqs: [0] },
    ])

    await store.setHidden([ids[0]], false)
    expect('hidden' in byDesc(store, 'Traspaso a ahorro')).toBe(false)
    expect(await idb.listHidden()).toEqual([{ sourceId: b.id, seqs: [0] }])
  })

  it('1.4 sin cambios reales no reemplaza los datos', async () => {
    const store = useSourcesStore()
    await store.add(newSource('A', CSV))
    const sources = store.sources
    await store.setHidden([byDesc(store, 'Nómina').id], false)
    await store.setHidden([], true)
    expect(store.sources).toBe(sources)
  })

  it('1.5 eliminar el CSV y reimportarlo deja todo visible', async () => {
    const store = useSourcesStore()
    const a = await store.add(newSource('A', CSV))
    await store.setHidden([byDesc(store, 'Traspaso a ahorro').id], true)
    await store.remove(a.id)
    expect(await idb.listHidden()).toEqual([])
    await store.add(newSource('A', CSV))
    expect(store.allMovements.every((m) => !m.hidden)).toBe(true)
  })

  it('1.5 borrar todos los datos elimina la visibilidad', async () => {
    const store = useSourcesStore()
    await store.add(newSource('A', CSV))
    await store.setHidden([byDesc(store, 'Traspaso a ahorro').id], true)
    await store.clearAll()
    expect(await idb.listHidden()).toEqual([])
  })

  it('1.5 editar la fecha y recalcular las categorías conservan la visibilidad', async () => {
    const store = useSourcesStore()
    const categories = useCategoriesStore()
    await store.add(newSource('A', CSV))
    const id = byDesc(store, 'Traspaso a ahorro').id
    await store.setHidden([id], true)
    await store.setMovementDate(id, '2024-03-05')
    await categories.recalculate()
    expect(byDesc(store, 'Traspaso a ahorro')).toMatchObject({ hidden: true, date: '2024-03-05', originalDate: '2024-02-28' })

    setActivePinia(createPinia())
    const reloaded = useSourcesStore()
    await reloaded.load()
    expect(byDesc(reloaded, 'Traspaso a ahorro')).toMatchObject({ hidden: true, date: '2024-03-05' })
  })
})
