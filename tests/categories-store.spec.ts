import { describe, it, expect, beforeEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useCategoriesStore } from '@/stores/categories'
import { useSourcesStore } from '@/stores/sources'
import * as idb from '@/db/idb'
import { resetIndexedDb, newSource } from './helpers'

beforeEach(async () => {
  await resetIndexedDb()
  setActivePinia(createPinia())
})

/** Simula recargar la página: nuevos stores sobre la misma IndexedDB. */
async function reload() {
  setActivePinia(createPinia())
  const sources = useSourcesStore()
  await sources.load()
  return { sources, categories: useCategoriesStore() }
}

const CSV = [
  'Fecha;Concepto;Importe;Saldo',
  '01/01/2024;AMAZON EU;-20,00;-20,00',
  '02/01/2024;RECIBO MAPFRE;-50,00;-70,00',
  '03/01/2024;COMPRA MERCADONA VALENCIA;-30,00;-100,00',
].join('\n')

const names = (store: ReturnType<typeof useCategoriesStore>) => store.categories.map((c) => `${c.order}:${c.name}`)

describe('3.1 configuración de categorías', () => {
  it('primer uso: crea las nueve categorías de ejemplo con orden 1..9', async () => {
    const cats = useCategoriesStore()
    await cats.load()
    expect(cats.categories.map((c) => c.order)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9])
    expect(cats.categories[0].name).toBe('Consum')
  })

  it('no se recrean si el usuario las elimina todas', async () => {
    const cats = useCategoriesStore()
    await cats.load()
    for (const c of [...cats.categories]) await cats.remove(c.id)
    const { categories } = await reload()
    expect(categories.categories).toEqual([])
  })

  it('nueva categoría al final sin palabras; nombres no válidos se rechazan', async () => {
    const cats = useCategoriesStore()
    await cats.load()
    const c = await cats.add('Farmacia')
    expect(c.order).toBe(10)
    expect(c.words).toEqual([])
    await expect(cats.add('mercadona ')).rejects.toThrow(/Ya existe/)
    await expect(cats.add('Desconocida')).rejects.toThrow(/reservado/)
    await expect(cats.rename(c.id, 'Seguros')).rejects.toThrow(/Ya existe/)
  })

  it('eliminar una categoría intermedia renumera las posteriores', async () => {
    const cats = useCategoriesStore()
    await cats.load()
    for (const c of [...cats.categories]) await cats.remove(c.id)
    const a = await cats.add('A')
    const b = await cats.add('B')
    await cats.add('C')
    await cats.remove(b.id)
    expect(names(cats)).toEqual(['1:A', '2:C'])
    await cats.setOrder(a.id, 5)
    expect(names(cats)).toEqual(['1:C', '2:A'])
  })

  it('la configuración persiste al recargar', async () => {
    const cats = useCategoriesStore()
    await cats.load()
    const f = await cats.add('Farmacia')
    await cats.addWord(f.id, 'farmacia')
    expect(await cats.addWord(f.id, 'FARMACIA')).toBe(false)
    const { categories } = await reload()
    const reloaded = categories.categories.find((c) => c.name === 'Farmacia')!
    expect(reloaded.words).toEqual(['farmacia'])
    expect(reloaded.order).toBe(10)
  })
})

describe('3.2 asignaciones y recálculo', () => {
  async function setup() {
    const sources = useSourcesStore()
    const cats = useCategoriesStore()
    await sources.load()
    const src = await sources.add(newSource('A', CSV))
    const [amazon, mapfre, merca] = src.movements
    return { sources, cats, amazon, mapfre, merca }
  }
  const compras = (cats: ReturnType<typeof useCategoriesStore>) => cats.categories.find((c) => c.name === 'Compras')!

  it('categoriza al importar con la configuración actual', async () => {
    const { cats, mapfre, merca } = await setup()
    expect(cats.categoryNameOf(mapfre)).toBe('Seguros')
    expect(cats.categoryNameOf(merca)).toBe('Mercadona')
    expect(cats.pendingRecalc).toBe(false)
  })

  it('cambiar la configuración no recategoriza hasta recalcular y activa el aviso', async () => {
    const { cats, amazon } = await setup()
    await cats.removeWord(compras(cats).id, 'amazon')
    await cats.recalculate()
    expect(cats.categoryNameOf(amazon)).toBe('Desconocida')
    expect(cats.pendingRecalc).toBe(false)

    await cats.addWord(compras(cats).id, 'amazon')
    expect(cats.categoryNameOf(amazon)).toBe('Desconocida')
    expect(cats.pendingRecalc).toBe(true)

    await cats.recalculate()
    expect(cats.categoryNameOf(amazon)).toBe('Compras')
    expect(cats.pendingRecalc).toBe(false)
  })

  it('deshacer el cambio apaga el aviso; renombrar no lo activa y se ve al momento', async () => {
    const { cats, amazon } = await setup()
    await cats.addWord(compras(cats).id, 'tmp')
    expect(cats.pendingRecalc).toBe(true)
    await cats.removeWord(compras(cats).id, 'tmp')
    expect(cats.pendingRecalc).toBe(false)
    await cats.rename(compras(cats).id, 'Compras online')
    expect(cats.pendingRecalc).toBe(false)
    expect(cats.categoryNameOf(amazon)).toBe('Compras online')
  })

  it('eliminar una categoría muestra sus movimientos como Desconocida hasta recalcular', async () => {
    const { cats, mapfre } = await setup()
    const seguros = cats.categories.find((c) => c.name === 'Seguros')!
    await cats.remove(seguros.id)
    expect(cats.categoryNameOf(mapfre)).toBe('Desconocida')
    expect(cats.pendingRecalc).toBe(true)
  })

  it('las asignaciones persisten al recargar', async () => {
    const { cats, amazon } = await setup()
    await cats.removeWord(compras(cats).id, 'amazon') // sin recalcular: Amazon sigue en Compras
    const { categories } = await reload()
    expect(categories.categoryNameOf(amazon)).toBe('Compras')
    expect(categories.pendingRecalc).toBe(true)
  })
})

describe('3.3 integración con los CSV', () => {
  it('los CSV sin asignaciones (datos anteriores) se categorizan al cargar', async () => {
    const sources = useSourcesStore()
    await sources.load()
    const src = await sources.add(newSource('A', CSV))
    await idb.clearAssignments()
    const { categories } = await reload()
    expect(categories.categoryNameOf(src.movements[1])).toBe('Seguros')
    expect((await idb.listAssignments()).length).toBe(1)
  })

  it('eliminar un CSV borra sus asignaciones', async () => {
    const sources = useSourcesStore()
    await sources.load()
    const a = await sources.add(newSource('A', CSV))
    await sources.add(newSource('B', CSV))
    await sources.remove(a.id)
    expect((await idb.listAssignments()).map((r) => r.sourceId)).not.toContain(a.id)
    expect(useCategoriesStore().assignments.has(a.id)).toBe(false)
  })

  it('borrar todos los datos elimina las asignaciones pero conserva las categorías', async () => {
    const sources = useSourcesStore()
    await sources.load()
    await sources.add(newSource('A', CSV))
    await sources.clearAll()
    expect(await idb.listAssignments()).toEqual([])
    const { categories, sources: reloaded } = await reload()
    expect(reloaded.sources).toEqual([])
    expect(categories.categories).toHaveLength(9)
  })
})
