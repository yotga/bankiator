import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { mount, flushPromises } from '@vue/test-utils'
import { nextTick } from 'vue'
import MovementsView from '@/views/MovementsView.vue'
import SourcesView from '@/views/SourcesView.vue'
import DashboardView from '@/views/DashboardView.vue'
import EmptyState from '@/components/EmptyState.vue'
import MonthlyChart from '@/components/MonthlyChart.vue'
import { useSourcesStore } from '@/stores/sources'
import { useFiltersStore } from '@/stores/filters'
import { useCategoriesStore } from '@/stores/categories'
import { useImportQueue } from '@/stores/importQueue'
import { resetIndexedDb, newSource, csvWith } from './helpers'
import { mountOptions } from './vuetify'

// ECharts necesita canvas real: en los tests de vista se sustituye por un stub.
vi.mock('vue-echarts', () => ({ default: { name: 'VChart', props: ['option'], template: '<div class="vchart-stub" />' } }))

beforeEach(async () => {
  await resetIndexedDb()
  setActivePinia(createPinia())
  document.body.innerHTML = ''
})

const CSV = [
  'Fecha;Concepto;Importe;Saldo',
  '01/01/2024;Nómina;1.500,00;1.500,00',
  '02/01/2024;MERCADONA compra;-20,00;1.480,00',
  '02/01/2024;Café Plaza;3,00;1.483,00',
  '03/01/2024;Mercadona;-1.500,00;-17,00',
].join('\n')

describe('8.3 EmptyState', () => {
  it('renderiza título, texto y acciones', () => {
    const w = mount(EmptyState, mountOptions({ props: { title: 'Hola', text: 'Texto' }, slots: { default: '<button>Acción</button>' } }))
    expect(w.text()).toContain('Hola')
    expect(w.text()).toContain('Texto')
    expect(w.find('button').text()).toBe('Acción')
  })
  it('dashboard y listado muestran el estado vacío sin CSVs', async () => {
    const d = mount(DashboardView, mountOptions())
    expect(d.find('[data-testid="empty-state"]').text()).toContain('Bienvenido')
    const l = mount(MovementsView, mountOptions())
    expect(l.find('[data-testid="empty-state"]').exists()).toBe(true)
  })
  it('solo acepta archivos soltados si es droppable', async () => {
    const file = new File(['a;b'], 'x.csv', { type: 'text/csv' })
    const drop = (w: ReturnType<typeof mount>) => w.find('[data-testid="empty-state"]').trigger('drop', { dataTransfer: { files: [file] } })
    const off = mount(EmptyState, mountOptions({ props: { title: 'T' } }))
    await drop(off)
    expect(off.emitted('files')).toBeUndefined()
    const on = mount(EmptyState, mountOptions({ props: { title: 'T', droppable: true } }))
    await on.find('[data-testid="empty-state"]').trigger('dragenter')
    expect(on.find('.empty-state--dragging').exists()).toBe(true)
    await drop(on)
    expect(on.emitted('files')).toEqual([[[file]]])
    expect(on.find('.empty-state--dragging').exists()).toBe(false)
  })
  it('soltar un CSV en la bienvenida del dashboard lo encola para importar', async () => {
    const queue = useImportQueue()
    const enqueue = vi.spyOn(queue, 'enqueue').mockImplementation(() => {})
    const file = new File([CSV], 'banco.csv', { type: 'text/csv' })
    const d = mount(DashboardView, mountOptions())
    await d.find('[data-testid="empty-state"]').trigger('drop', { dataTransfer: { files: [file] } })
    expect(enqueue).toHaveBeenCalledWith([file])
  })
  it('dashboard muestra estado vacío si los filtros no dejan movimientos', async () => {
    await useSourcesStore().add(newSource('A', CSV))
    useFiltersStore().selectedSourceIds = []
    const d = mount(DashboardView, mountOptions())
    await flushPromises()
    expect(d.find('[data-testid="empty-state"]').text()).toContain('No hay movimientos para los filtros actuales')
  })
})

describe('8.4 DashboardView', () => {
  it('muestra contadores calculados y los 4 gráficos (con movimiento reducido, sin animación)', async () => {
    const original = window.matchMedia
    window.matchMedia = ((q: string) => ({ ...original(q), matches: q.includes('reduced-motion') })) as typeof window.matchMedia
    await useSourcesStore().add(newSource('A', CSV))
    const d = mount(DashboardView, mountOptions())
    await flushPromises()
    window.matchMedia = original
    const values = d.findAll('[data-testid="stat-value"]').map((x) => x.text())
    expect(values).toEqual(['-17,00 €', '1.503,00 €', '1.520,00 €'])
    for (const id of ['chart-income', 'chart-expense', 'chart-net', 'chart-balance']) expect(d.find(`[data-testid="${id}"]`).exists()).toBe(true)
    // Gastos como valores negativos: barras hacia abajo
    const expense = d.findAllComponents(MonthlyChart).find((c) => c.props('testid') === 'chart-expense')!
    expect(expense.props('values')).toEqual([-1520])
    const income = d.findAllComponents(MonthlyChart).find((c) => c.props('testid') === 'chart-income')!
    expect(income.props('values')).toEqual([1503])
  })
})

describe('8.5 MovementsView', () => {
  async function mountList() {
    await useSourcesStore().add(newSource('Cuenta', CSV))
    const w = mount(MovementsView, mountOptions())
    await flushPromises()
    return w
  }
  const amounts = (w: ReturnType<typeof mount>) => w.findAll('[data-testid="movements-table"] tbody tr').map((tr) => tr.findAll('td')[2]?.text())

  it('columnas y orden por defecto: fecha descendente respetando el orden del día', async () => {
    const w = await mountList()
    const first = w.findAll('[data-testid="movements-table"] tbody tr')[0].findAll('td').map((td) => td.text())
    expect(first).toEqual(['03-01-2024', 'Mercadona', '-1.500,00 €', '-17,00 €', 'Mercadona', 'Cuenta'])
    expect(amounts(w)).toEqual(['-1.500,00 €', '3,00 €', '-20,00 €', '1.500,00 €'])
    expect(w.get('[data-testid="movements-total"]').text()).toContain('4 movimientos')
  })
  it('ordenar por importe ascendente usa el valor numérico', async () => {
    const w = await mountList()
    const header = w.findAll('[data-testid="movements-table"] thead th').find((th) => th.text().includes('Importe'))!
    await header.trigger('click')
    await nextTick()
    expect(amounts(w)).toEqual(['-1.500,00 €', '-20,00 €', '3,00 €', '1.500,00 €'])
  })
  it('colorea importes según signo', async () => {
    const w = await mountList()
    expect(w.find('[data-sign="negative"]').classes()).toContain('text-expense-text')
    expect(w.find('[data-sign="positive"]').classes()).toContain('text-income-text')
  })
  it('búsqueda sin mayúsculas ni acentos', async () => {
    const w = await mountList()
    await w.get('[data-testid="search"] input').setValue('mercadona')
    await nextTick()
    expect(amounts(w)).toHaveLength(2)
    await w.get('[data-testid="search"] input').setValue('cafe')
    await nextTick()
    expect(amounts(w)).toEqual(['3,00 €'])
  })
  const categoriesOf = (w: ReturnType<typeof mount>) => w.findAll('[data-testid="movement-category"]').map((c) => c.text())

  it('columna categoría: Desconocida diferenciada visualmente', async () => {
    const w = await mountList()
    expect(categoriesOf(w)).toEqual(['Mercadona', 'Desconocida', 'Mercadona', 'Desconocida'])
    const unknown = w.findAll('[data-testid="movement-category"]')[1]
    expect(unknown.classes()).toContain('category--unknown')
    expect(w.findAll('[data-testid="movement-category"]')[0].classes()).not.toContain('category--unknown')
  })
  it('ordenar por categoría sin distinguir mayúsculas ni acentos', async () => {
    const categories = useCategoriesStore()
    await categories.load()
    const seguros = categories.categories.find((c) => c.name === 'Seguros')!
    await categories.addWord(seguros.id, 'nomina') // ejemplo: "Nómina" → Seguros
    const w = await mountList()
    const header = w.findAll('[data-testid="movements-table"] thead th').find((th) => th.text().includes('Categoría'))!
    await header.trigger('click')
    await nextTick()
    expect(categoriesOf(w)).toEqual(['Desconocida', 'Mercadona', 'Mercadona', 'Seguros'])
  })
  it('recalcular desde el listado mantiene la búsqueda', async () => {
    const w = await mountList()
    const categories = useCategoriesStore()
    const compras = categories.categories.find((c) => c.name === 'Compras')!
    await categories.addWord(compras.id, 'cafe')
    await w.get('[data-testid="search"] input').setValue('cafe')
    await flushPromises()
    expect(categoriesOf(w)).toEqual(['Desconocida'])
    expect(w.find('[data-testid="recalc-alert"]').exists()).toBe(true)
    await w.get('[data-testid="recalc"]').trigger('click')
    await vi.waitFor(() => expect(categories.pendingRecalc).toBe(false))
    await flushPromises()
    expect(categoriesOf(w)).toEqual(['Compras'])
    expect((w.get('[data-testid="search"] input').element as HTMLInputElement).value).toBe('cafe')
  })
  it('paginación con total (escenario "Muchos movimientos": 2.000)', async () => {
    await useSourcesStore().add(newSource('Grande', csvWith(2000)))
    const w = mount(MovementsView, mountOptions())
    await flushPromises()
    expect(w.findAll('[data-testid="movements-table"] tbody tr')).toHaveLength(50)
    expect(w.get('[data-testid="movements-total"]').text()).toContain('2.000 movimientos')
    expect(w.get('[data-testid="movements-table"]').text()).toContain('1-50 de 2.000')
  })
})

const CSV_TOTALS = [
  'Fecha;Concepto;Importe;Saldo',
  '01/03/2024;Nómina;1.200,00;1.200,00',
  '02/03/2024;Seguro hogar;-45,90;1.154,10',
  '03/03/2024;MERCADONA compra;-20,00;1.134,10',
  '04/03/2024;Ajuste;0,00;1.134,10',
].join('\n')

async function mountTotals(csv = CSV_TOTALS) {
  await useSourcesStore().add(newSource('Cuenta', csv))
  const w = mount(MovementsView, mountOptions())
  await flushPromises()
  return w
}
const rowAmounts = (w: ReturnType<typeof mount>) => w.findAll('[data-testid="movements-table"] tbody tr').map((tr) => tr.findAll('td')[2]?.text())
const totalsOf = (w: ReturnType<typeof mount>) =>
  ['income', 'expense', 'balance'].map((k) => w.get(`[data-testid="total-${k}"] [data-testid="total-value"]`).text())
async function chooseType(w: ReturnType<typeof mount>, type: 'all' | 'income' | 'expense') {
  await w.get(`[data-testid="type-${type}"]`).trigger('click')
  await nextTick()
}

describe('3.1 filtro por tipo de movimiento', () => {
  it('Todos por defecto; solo ingresos; solo gastos', async () => {
    const w = await mountTotals()
    expect(rowAmounts(w)).toEqual(['0,00 €', '-20,00 €', '-45,90 €', '1.200,00 €'])
    expect(w.get('[data-testid="type-all"]').classes()).toContain('v-btn--active')
    await chooseType(w, 'income')
    expect(rowAmounts(w)).toEqual(['1.200,00 €'])
    await chooseType(w, 'expense')
    expect(rowAmounts(w)).toEqual(['-20,00 €', '-45,90 €'])
    expect(w.get('[data-testid="movements-total"]').text()).toContain('2 movimientos')
  })
  it('importe cero: solo con Todos', async () => {
    const w = await mountTotals()
    expect(rowAmounts(w)).toContain('0,00 €')
    await chooseType(w, 'income')
    expect(rowAmounts(w)).not.toContain('0,00 €')
    await chooseType(w, 'expense')
    expect(rowAmounts(w)).not.toContain('0,00 €')
  })
  it('combinado con la búsqueda', async () => {
    const w = await mountTotals(CSV)
    await w.get('[data-testid="search"] input').setValue('mercadona')
    await nextTick()
    await chooseType(w, 'expense')
    expect(rowAmounts(w)).toEqual(['-1.500,00 €', '-20,00 €'])
    await chooseType(w, 'income')
    expect(w.get('[data-testid="movements-table"] tbody').text()).toContain('No hay movimientos para los filtros actuales')
  })
  it('vuelve a la primera página al cambiar', async () => {
    await useSourcesStore().add(newSource('Grande', csvWith(120)))
    const w = mount(MovementsView, mountOptions())
    await flushPromises()
    await w.get('[data-testid="movements-table"] button[aria-label="Next page"], [data-testid="movements-table"] .v-pagination__next button').trigger('click')
    await nextTick()
    expect(w.get('[data-testid="movements-table"]').text()).toContain('51-100 de 120')
    await chooseType(w, 'income')
    expect(w.get('[data-testid="movements-table"]').text()).toContain('1-50 de 120')
  })
  it('no afecta al dashboard', async () => {
    const w = await mountTotals()
    await chooseType(w, 'expense')
    w.unmount()
    const d = mount(DashboardView, mountOptions())
    await flushPromises()
    expect(d.get('[data-testid="stat-income"] [data-testid="stat-value"]').attributes('aria-label')).toContain('1.200,00')
  })
})

describe('3.2 totales del listado', () => {
  it('sin filtros adicionales: Ingresos, Gastos (negativo) y Balance', async () => {
    const w = await mountTotals()
    expect(totalsOf(w)).toEqual(['1.200,00 €', '-65,90 €', '1.134,10 €'])
    expect(w.get('[data-testid="total-income"] [data-testid="total-value"]').classes()).toContain('text-income-text')
    expect(w.get('[data-testid="total-expense"] [data-testid="total-value"]').classes()).toContain('text-expense-text')
    expect(w.get('[data-testid="total-balance"] [data-testid="total-value"]').classes()).toContain('text-income-text')
  })
  it('con búsqueda: solo las filas que quedan', async () => {
    const w = await mountTotals()
    await w.get('[data-testid="search"] input').setValue('mercadona')
    await nextTick()
    expect(rowAmounts(w)).toHaveLength(1)
    expect(totalsOf(w)).toEqual(['0,00 €', '-20,00 €', '-20,00 €'])
  })
  it('con filtro Gastos: Ingresos 0 y Balance igual a Gastos', async () => {
    const w = await mountTotals()
    await chooseType(w, 'expense')
    expect(totalsOf(w)).toEqual(['0,00 €', '-65,90 €', '-65,90 €'])
    expect(w.get('[data-testid="total-balance"] [data-testid="total-value"]').classes()).toContain('text-expense-text')
  })
  it('con filtros compartidos: se actualizan al cambiar el rango', async () => {
    const w = await mountTotals()
    useFiltersStore().dateFrom = '2024-03-02'
    await nextTick()
    expect(totalsOf(w)).toEqual(['0,00 €', '-65,90 €', '-65,90 €'])
  })
  it('independientes de la paginación (2.000 movimientos, 50 por página)', async () => {
    await useSourcesStore().add(newSource('Grande', csvWith(2000)))
    const w = mount(MovementsView, mountOptions())
    await flushPromises()
    expect(w.findAll('[data-testid="movements-table"] tbody tr')).toHaveLength(50)
    expect(totalsOf(w)).toEqual(['2.000,00 €', '0,00 €', '2.000,00 €'])
  })
  it('sin resultados: todo a 0,00', async () => {
    const w = await mountTotals()
    await w.get('[data-testid="search"] input').setValue('zzz')
    await nextTick()
    expect(totalsOf(w)).toEqual(['0,00 €', '0,00 €', '0,00 €'])
    // Gastos siempre con el color de gasto; el balance 0 no es negativo
    expect(w.findAll('[data-testid="total-value"]').map((v) => v.attributes('data-sign'))).toEqual(['positive', 'negative', 'positive'])
  })
  it('balance negativo con el color de gasto', async () => {
    const w = await mountTotals(CSV)
    await w.get('[data-testid="search"] input').setValue('mercadona')
    await nextTick()
    expect(totalsOf(w)).toEqual(['0,00 €', '-1.520,00 €', '-1.520,00 €'])
    expect(w.get('[data-testid="total-balance"] [data-testid="total-value"]').classes()).toContain('text-expense-text')
  })
})

const CSV_EDIT = [
  'Fecha;Concepto;Importe;Saldo',
  '28/02/2024;Café;-2,00;98,00',
  '01/03/2024;Seguro;-45,90;52,10',
  '02/03/2024;Nómina;1.000,00;1.052,10',
  '03/03/2024;MERCADONA compra;-20,00;1.032,10',
].join('\n')

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T | null
const descriptions = (w: ReturnType<typeof mount>) => w.findAll('[data-testid="movements-table"] tbody tr').map((tr) => tr.findAll('td')[1]?.text())
const dateOf = (w: ReturnType<typeof mount>, desc: string) => w.findAll('[data-testid="movements-table"] tbody tr').find((tr) => tr.findAll('td')[1]?.text() === desc)!

async function openEditFor(w: ReturnType<typeof mount>, desc: string) {
  await dateOf(w, desc).get('[data-testid="edit-date"]').trigger('click')
  await flushPromises()
  expect($('[data-testid="edit-date-dialog"]')).not.toBeNull()
}
async function typeDate(text: string) {
  const input = $<HTMLInputElement>('[data-testid="edit-date-field"] input')!
  input.value = text
  input.dispatchEvent(new Event('input'))
  await flushPromises()
}

describe('4.1 marca de fecha editada', () => {
  it('solo aparece en movimientos editados y muestra la fecha original', async () => {
    const store = useSourcesStore()
    await store.add(newSource('Cuenta', CSV_EDIT))
    const w = mount(MovementsView, mountOptions())
    await flushPromises()
    expect(w.findAll('[data-testid="date-edited"]')).toHaveLength(0)
    expect(w.findAll('[data-testid="edit-date"]')).toHaveLength(4)
    expect(w.findAll('[data-testid="edit-date"]')[0].attributes('aria-label')).toBe('Editar fecha 03-03-2024')

    const nomina = store.allMovements.find((m) => m.description === 'Nómina')!
    await store.setMovementDate(nomina.id, '2024-02-28')
    await flushPromises()
    const marks = w.findAll('[data-testid="date-edited"]')
    expect(marks).toHaveLength(1)
    expect(marks[0].attributes('aria-label')).toBe('Fecha editada. Fecha original: 02-03-2024')
    expect(dateOf(w, 'Nómina').find('[data-testid="date-edited"]').exists()).toBe(true)
    expect(dateOf(w, 'Nómina').findAll('td')[0].text()).toBe('28-02-2024')
  })
})

describe('4.2 edición de la fecha desde el listado', () => {
  async function mountEdit() {
    await useSourcesStore().add(newSource('Cuenta', CSV_EDIT))
    const w = mount(MovementsView, mountOptions())
    await flushPromises()
    return w
  }

  it('cambiar la fecha: fila y orden actualizados, búsqueda y tipo conservados', async () => {
    const w = await mountEdit()
    await chooseType(w, 'expense')
    await w.get('[data-testid="search"] input').setValue('o') // Seguro y MERCADONA compra
    await nextTick()
    expect(descriptions(w)).toEqual(['MERCADONA compra', 'Seguro'])

    await openEditFor(w, 'MERCADONA compra')
    expect($('[data-testid="edit-date-original"]')).toBeNull()
    expect($('[data-testid="edit-date-restore"]')).toBeNull()
    await typeDate('27-02-2024')
    expect($<HTMLButtonElement>('[data-testid="edit-date-save"]')!.disabled).toBe(false)
    $('[data-testid="edit-date-save"]')!.click()
    await vi.waitFor(() => expect(useSourcesStore().allMovements[0].description).toBe('MERCADONA compra'))
    await flushPromises()

    expect(descriptions(w)).toEqual(['Seguro', 'MERCADONA compra'])
    expect(dateOf(w, 'MERCADONA compra').findAll('td')[0].text()).toBe('27-02-2024')
    expect((w.get('[data-testid="search"] input').element as HTMLInputElement).value).toBe('o')
    expect(w.get('[data-testid="type-expense"]').classes()).toContain('v-btn--active')
    expect(totalsOf(w)).toEqual(['0,00 €', '-65,90 €', '-65,90 €'])
  })

  it('fecha no válida: error de formato y la fecha no cambia', async () => {
    const w = await mountEdit()
    await openEditFor(w, 'Nómina')
    await typeDate('31-02-2024')
    expect($<HTMLButtonElement>('[data-testid="edit-date-save"]')!.disabled).toBe(true)
    $('[data-testid="edit-date-field"] input')!.dispatchEvent(new Event('blur'))
    await flushPromises()
    expect($('[data-testid="edit-date-dialog"]')!.textContent).toContain('Usa el formato dd-mm-aaaa')
    $('[data-testid="edit-date-save"]')!.click()
    await flushPromises()
    expect(useSourcesStore().allMovements.find((m) => m.description === 'Nómina')!.date).toBe('2024-03-02')
  })

  it('sale del rango filtrado: desaparece y deja de sumar', async () => {
    const w = await mountEdit()
    const filters = useFiltersStore()
    filters.dateFrom = '2024-03-01'
    filters.dateTo = '2024-03-31'
    await nextTick()
    expect(totalsOf(w)).toEqual(['1.000,00 €', '-65,90 €', '934,10 €'])
    await openEditFor(w, 'Nómina')
    await typeDate('28-02-2024')
    $('[data-testid="edit-date-save"]')!.click()
    await vi.waitFor(() => expect(descriptions(w)).not.toContain('Nómina'))
    expect(totalsOf(w)).toEqual(['0,00 €', '-65,90 €', '-65,90 €'])
  })

  it('cancelar no cambia la fecha', async () => {
    const w = await mountEdit()
    await openEditFor(w, 'Nómina')
    await typeDate('28-02-2024')
    $('[data-testid="edit-date-cancel"]')!.click()
    await flushPromises()
    expect(useSourcesStore().allMovements.find((m) => m.description === 'Nómina')!.date).toBe('2024-03-02')
    expect(w.findAll('[data-testid="date-edited"]')).toHaveLength(0)
  })

  it('restaurar la fecha original', async () => {
    const w = await mountEdit()
    const store = useSourcesStore()
    await store.setMovementDate(store.allMovements.find((m) => m.description === 'Nómina')!.id, '2024-02-28')
    await flushPromises()
    await openEditFor(w, 'Nómina')
    expect($('[data-testid="edit-date-original"]')!.textContent).toContain('02-03-2024')
    $('[data-testid="edit-date-restore"]')!.click()
    await vi.waitFor(() => expect(store.allMovements.find((m) => m.description === 'Nómina')!.date).toBe('2024-03-02'))
    await flushPromises()
    expect(dateOf(w, 'Nómina').findAll('td')[0].text()).toBe('02-03-2024')
    expect(w.findAll('[data-testid="date-edited"]')).toHaveLength(0)
  })
})

describe('8.6 SourcesView', () => {
  it('lista CSVs con origen del saldo y elimina con confirmación', async () => {
    const store = useSourcesStore()
    await store.add(newSource('A', csvWith(10)))
    const cfg = { ...newSource('x', '').config }
    await store.add(newSource('B', csvWith(5), { config: { ...cfg, columns: { ...cfg.columns, balance: null } } }))
    const w = mount(SourcesView, mountOptions())
    await flushPromises()
    const cards = w.findAll('[data-testid="source-card"]')
    expect(cards).toHaveLength(2)
    expect(cards[0].text()).toContain('10 movimientos')
    expect(cards[0].text()).toContain('01-01-2024 → 10-01-2024')
    expect(cards[0].get('[data-testid="balance-origin"]').text()).toBe('Saldo del archivo')
    expect(cards[1].get('[data-testid="balance-origin"]').text()).toBe('Saldo calculado')

    await cards[1].get('[data-testid="delete"]').trigger('click')
    await flushPromises()
    const dialog = document.querySelector('[data-testid="delete-dialog"]') as HTMLElement
    expect(dialog.textContent).toContain('¿Eliminar «B»?')
    ;(document.querySelector('[data-testid="delete-confirm"]') as HTMLElement).click()
    await vi.waitFor(() => expect(store.summaries).toHaveLength(1))
    expect(store.allMovements).toHaveLength(10)
  })
  it('renombrar valida duplicados', async () => {
    const store = useSourcesStore()
    await store.add(newSource('A', csvWith(1)))
    await store.add(newSource('B', csvWith(1)))
    const w = mount(SourcesView, mountOptions())
    await flushPromises()
    await w.findAll('[data-testid="rename"]')[0].trigger('click')
    await flushPromises()
    const input = document.querySelector('[data-testid="rename-input"] input') as HTMLInputElement
    input.value = 'b'
    input.dispatchEvent(new Event('input'))
    await flushPromises()
    expect(document.body.textContent).toContain('Ya existe un CSV con ese nombre')
    input.value = 'Cuenta nueva'
    input.dispatchEvent(new Event('input'))
    await flushPromises()
    ;(document.querySelector('[data-testid="rename-confirm"]') as HTMLElement).click()
    await vi.waitFor(() => expect(store.summaries[0].name).toBe('Cuenta nueva'))
  })
  it('borrar todos los datos con confirmación', async () => {
    const store = useSourcesStore()
    await store.add(newSource('A', csvWith(1)))
    const w = mount(SourcesView, mountOptions())
    await flushPromises()
    await w.get('[data-testid="clear-all"]').trigger('click')
    await flushPromises()
    ;(document.querySelector('[data-testid="clear-confirm"]') as HTMLElement).click()
    await vi.waitFor(() => expect(store.hasData).toBe(false))
  })
})
