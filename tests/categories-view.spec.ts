import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { mount, flushPromises } from '@vue/test-utils'
import CategoriesView from '@/views/CategoriesView.vue'
import { useCategoriesStore } from '@/stores/categories'
import { useSourcesStore } from '@/stores/sources'
import { routes } from '@/router'
import { categoryColor, UNKNOWN_COLOR } from '@/utils/categoryColors'
import { resetIndexedDb, newSource } from './helpers'
import { mountOptions } from './vuetify'

beforeEach(async () => {
  await resetIndexedDb()
  setActivePinia(createPinia())
  document.body.innerHTML = ''
})

const CSV = ['Fecha;Concepto;Importe;Saldo', '01/01/2024;AMAZON EU;-20,00;-20,00'].join('\n')

async function setup() {
  const cats = useCategoriesStore()
  await cats.load()
  const w = mount(CategoriesView, mountOptions())
  await flushPromises()
  return { cats, w }
}

function typeInto(selector: string, value: string) {
  const input = document.querySelector(`${selector} input`) as HTMLInputElement
  input.value = value
  input.dispatchEvent(new Event('input'))
  return input
}

const card = (w: Awaited<ReturnType<typeof setup>>['w'], name: string) => w.get(`[data-testid="category-card"][data-name="${name}"]`)

describe('4.1 ruta y navegación', () => {
  it('existe la ruta /categories con título Categorías', () => {
    const r = routes.find((x) => x.path === '/categories')
    expect(r?.meta?.title).toBe('Categorías')
  })
})

describe('4.2 pantalla Categorías', () => {
  it('muestra las categorías en orden con su número y palabras', async () => {
    const { w } = await setup()
    const cards = w.findAll('[data-testid="category-card"]')
    expect(cards).toHaveLength(9)
    expect(cards[0].get('[data-testid="category-name"]').text()).toBe('Consum')
    expect((cards[1].get('[data-testid="category-order"] input').element as HTMLInputElement).value).toBe('2')
    expect(cards[1].text()).toContain('mercadona')
  })

  it('añadir categoría y validar nombre duplicado', async () => {
    const { cats, w } = await setup()
    await w.get('[data-testid="add-category"]').trigger('click')
    await flushPromises()
    typeInto('[data-testid="category-name-input"]', 'seguros')
    await flushPromises()
    expect(document.body.textContent).toContain('Ya existe una categoría con ese nombre')
    typeInto('[data-testid="category-name-input"]', 'Farmacia')
    await flushPromises()
    ;(document.querySelector('[data-testid="category-name-confirm"]') as HTMLElement).click()
    await vi.waitFor(() => expect(cats.categories.map((c) => c.name)).toContain('Farmacia'))
    expect(cats.categories.find((c) => c.name === 'Farmacia')!.order).toBe(10)
  })

  it('renombrar una categoría', async () => {
    const { cats, w } = await setup()
    await card(w, 'Compras').get('[data-testid="category-rename"]').trigger('click')
    await flushPromises()
    typeInto('[data-testid="category-name-input"]', 'Compras online')
    await flushPromises()
    ;(document.querySelector('[data-testid="category-name-confirm"]') as HTMLElement).click()
    await vi.waitFor(() => expect(cats.categories[8].name).toBe('Compras online'))
  })

  it('añadir y quitar palabras', async () => {
    const { cats, w } = await setup()
    const input = card(w, 'Consum').get('[data-testid="category-word-input"] input')
    await input.setValue('  supermercado consum ')
    await input.trigger('keydown', { key: 'Enter' })
    await vi.waitFor(() => expect(cats.categories[0].words).toEqual(['consum', 'supermercado consum']))
    await flushPromises()
    expect((input.element as HTMLInputElement).value).toBe('')
    const chip = card(w, 'Consum').findAll('[data-testid="category-word"]')[0]
    await chip.get('.v-chip__close').trigger('click')
    await vi.waitFor(() => expect(cats.categories[0].words).toEqual(['supermercado consum']))
  })

  it('cambiar el orden con el campo numérico y con los botones', async () => {
    const { cats, w } = await setup()
    const input = card(w, 'Compras').get('[data-testid="category-order"] input')
    ;(input.element as HTMLInputElement).value = '1'
    await input.trigger('change')
    await vi.waitFor(() => expect(cats.categories[0].name).toBe('Compras'))
    expect(cats.categories[1].name).toBe('Consum')
    await flushPromises()
    await card(w, 'Compras').get('[data-testid="category-down"]').trigger('click')
    await vi.waitFor(() => expect(cats.categories[1].name).toBe('Compras'))
  })

  it('eliminar con confirmación; cancelar no elimina', async () => {
    const { cats, w } = await setup()
    await card(w, 'Seguros').get('[data-testid="category-delete"]').trigger('click')
    await flushPromises()
    ;(document.querySelector('[data-testid="category-delete-cancel"]') as HTMLElement).click()
    await flushPromises()
    expect(cats.categories).toHaveLength(9)
    await card(w, 'Seguros').get('[data-testid="category-delete"]').trigger('click')
    await flushPromises()
    expect(document.querySelector('[data-testid="category-delete-dialog"]')!.textContent).toContain('¿Eliminar «Seguros»?')
    ;(document.querySelector('[data-testid="category-delete-confirm"]') as HTMLElement).click()
    await vi.waitFor(() => expect(cats.categories).toHaveLength(8))
    expect(cats.categories.map((c) => c.order)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
  })

  it('muestra el aviso de recálculo pendiente y desaparece al recalcular', async () => {
    const sources = useSourcesStore()
    await sources.load()
    const src = await sources.add(newSource('A', CSV))
    const { cats, w } = await setup()
    const compras = cats.categories.find((c) => c.name === 'Compras')!
    await cats.removeWord(compras.id, 'amazon')
    await flushPromises()
    expect(w.find('[data-testid="recalc-alert"]').exists()).toBe(true)
    await w.get('[data-testid="recalc-alert-btn"]').trigger('click')
    await vi.waitFor(() => expect(cats.pendingRecalc).toBe(false))
    expect(cats.categoryNameOf(src.movements[0])).toBe('Desconocida')
  })
})

describe('4.3 colores de categorías', () => {
  it('la misma posición obtiene el mismo color y Desconocida el neutro', () => {
    expect(categoryColor(3)).toBe(categoryColor(3))
    expect(categoryColor(1)).not.toBe(categoryColor(2))
    expect(categoryColor(null)).toBe(UNKNOWN_COLOR.light)
    expect(categoryColor(null, true)).toBe(UNKNOWN_COLOR.dark)
    expect(categoryColor(13)).toBe(categoryColor(1))
  })
})
