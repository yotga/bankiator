import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { mount, flushPromises } from '@vue/test-utils'
import { nextTick } from 'vue'
import MovementsView from '@/views/MovementsView.vue'
import SourcesView from '@/views/SourcesView.vue'
import DashboardView from '@/views/DashboardView.vue'
import EmptyState from '@/components/EmptyState.vue'
import ImportDropzone from '@/components/ImportDropzone.vue'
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

describe('ImportDropzone', () => {
  it('el selector de archivos admite CSV y Excel .xlsx', () => {
    const w = mount(ImportDropzone, mountOptions())
    const accept = w.get('[data-testid="file-input"]').attributes('accept')!.split(',')
    expect(accept).toEqual(expect.arrayContaining(['.csv', '.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet']))
  })
  it('los textos hablan de archivos, no de CSV', () => {
    expect(mount(ImportDropzone, mountOptions({ props: { compact: true } })).get('[data-testid="import-button"]').text()).toBe('Importar archivo')
    expect(mount(ImportDropzone, mountOptions()).get('[data-testid="dropzone"]').text()).toContain('Arrastra aquí tus archivos CSV o Excel (.xlsx)')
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
  const amounts = (w: ReturnType<typeof mount>) => w.findAll('[data-testid="movements-table"] tbody tr').map((tr) => tr.findAll('td')[3]?.text())

  it('columnas y orden por defecto: fecha descendente respetando el orden del día', async () => {
    const w = await mountList()
    const first = w.findAll('[data-testid="movements-table"] tbody tr')[0].findAll('td').map((td) => td.text())
    expect(first).toEqual(['', '03-01-2024', 'Mercadona', '-1.500,00 €', '-17,00 €', 'Mercadona', 'Cuenta'])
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
const rowAmounts = (w: ReturnType<typeof mount>) => w.findAll('[data-testid="movements-table"] tbody tr').map((tr) => tr.findAll('td')[3]?.text())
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
const descriptions = (w: ReturnType<typeof mount>) => w.findAll('[data-testid="movements-table"] tbody tr').map((tr) => tr.findAll('td')[2]?.text())
const dateOf = (w: ReturnType<typeof mount>, desc: string) => w.findAll('[data-testid="movements-table"] tbody tr').find((tr) => tr.findAll('td')[2]?.text() === desc)!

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
    expect(dateOf(w, 'Nómina').findAll('td')[1].text()).toBe('28-02-2024')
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
    expect(dateOf(w, 'MERCADONA compra').findAll('td')[1].text()).toBe('27-02-2024')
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
    expect(dateOf(w, 'Nómina').findAll('td')[1].text()).toBe('02-03-2024')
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
    expect(document.body.textContent).toContain('Ya existe un archivo con ese nombre')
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

const CSV_VIS = [
  'Fecha;Concepto;Importe;Saldo',
  '01/03/2024;Nómina;1.200,00;1.200,00',
  '02/03/2024;Seguro hogar;-45,90;1.154,10',
  '03/03/2024;Traspaso a ahorro;-500,00;654,10',
].join('\n')
const rowOf = (w: ReturnType<typeof mount>, desc: string) => w.findAll('[data-testid="movements-table"] tbody tr').find((tr) => tr.findAll('td')[2]?.text() === desc)!
async function toggleVisible(w: ReturnType<typeof mount>, desc: string) {
  await rowOf(w, desc).get('[data-testid="visible-toggle"] input').trigger('click')
  await vi.waitFor(() => expect(useSourcesStore().allMovements.find((m) => m.description === desc)).toBeDefined())
  await flushPromises()
}
const hiddenOf = (desc: string) => !!useSourcesStore().allMovements.find((m) => m.description === desc)!.hidden
async function chooseVisibility(w: ReturnType<typeof mount>, v: 'all' | 'visible' | 'hidden') {
  await w.get(`[data-testid="visibility-${v}"]`).trigger('click')
  await nextTick()
}
async function setAmount(w: ReturnType<typeof mount>, op: 'gt' | 'lt', text: string) {
  await w.get(`[data-testid="amount-op-${op}"]`).trigger('click')
  await w.get('[data-testid="amount-filter"] input').setValue(text)
  await nextTick()
}

describe('3.1 columna Visible', () => {
  it('ocultar y volver a mostrar desde la fila, sin perder búsqueda ni ordenación', async () => {
    const w = await mountTotals(CSV_VIS)
    await w.get('[data-testid="search"] input').setValue('a') // Nómina, Traspaso a ahorro, Seguro hogar
    await nextTick()
    const header = w.findAll('[data-testid="movements-table"] thead th').find((th) => th.text().includes('Importe'))!
    await header.trigger('click')
    await nextTick()
    expect(rowAmounts(w)).toEqual(['-500,00 €', '-45,90 €', '1.200,00 €'])

    await toggleVisible(w, 'Traspaso a ahorro')
    await vi.waitFor(() => expect(hiddenOf('Traspaso a ahorro')).toBe(true))
    await flushPromises()
    expect(rowOf(w, 'Traspaso a ahorro').attributes('data-hidden')).toBe('true')
    expect(rowOf(w, 'Traspaso a ahorro').classes()).toContain('row--hidden')
    expect((rowOf(w, 'Traspaso a ahorro').get('[data-testid="visible-toggle"] input').element as HTMLInputElement).checked).toBe(false)
    expect(rowOf(w, 'Nómina').attributes('data-hidden')).toBeUndefined()
    expect(rowAmounts(w)).toEqual(['-500,00 €', '-45,90 €', '1.200,00 €'])
    expect((w.get('[data-testid="search"] input').element as HTMLInputElement).value).toBe('a')

    await toggleVisible(w, 'Traspaso a ahorro')
    await vi.waitFor(() => expect(hiddenOf('Traspaso a ahorro')).toBe(false))
  })

  it('conserva la página actual', async () => {
    await useSourcesStore().add(newSource('Grande', csvWith(120)))
    const w = mount(MovementsView, mountOptions())
    await flushPromises()
    await w.get('[data-testid="movements-table"] .v-pagination__next button').trigger('click')
    await nextTick()
    const first = w.findAll('[data-testid="movements-table"] tbody tr')[0]
    await first.get('[data-testid="visible-toggle"] input').trigger('click')
    await vi.waitFor(() => expect(useSourcesStore().allMovements.some((m) => m.hidden)).toBe(true))
    await flushPromises()
    expect(w.get('[data-testid="movements-table"]').text()).toContain('51-100 de 120')
  })

  it('ordenar por Visible: ascendente pone primero los no visibles', async () => {
    const w = await mountTotals(CSV_VIS)
    const store = useSourcesStore()
    await store.setHidden([store.allMovements.find((m) => m.description === 'Seguro hogar')!.id], true)
    await flushPromises()
    const header = w.findAll('[data-testid="movements-table"] thead th').find((th) => th.text().includes('Visible'))!
    await header.trigger('click')
    await nextTick()
    expect(descriptions(w)[0]).toBe('Seguro hogar')
  })
})

describe('3.2 totales sin los movimientos no visibles', () => {
  it('la fila oculta se muestra pero no suma, y se actualiza al cambiar', async () => {
    const w = await mountTotals(CSV_VIS)
    expect(totalsOf(w)).toEqual(['1.200,00 €', '-545,90 €', '654,10 €'])
    await toggleVisible(w, 'Traspaso a ahorro')
    await vi.waitFor(() => expect(totalsOf(w)).toEqual(['1.200,00 €', '-45,90 €', '1.154,10 €']))
    expect(rowAmounts(w)).toHaveLength(3)
    await toggleVisible(w, 'Seguro hogar')
    await vi.waitFor(() => expect(totalsOf(w)).toEqual(['1.200,00 €', '0,00 €', '1.200,00 €']))
  })
})

describe('4.1 filtro por visibilidad', () => {
  it('Todos por defecto; Ocultos; Visibles; ocultar con Visibles quita la fila', async () => {
    const w = await mountTotals(CSV_VIS)
    const store = useSourcesStore()
    await store.setHidden([store.allMovements.find((m) => m.description === 'Traspaso a ahorro')!.id], true)
    await flushPromises()
    expect(w.get('[data-testid="visibility-all"]').classes()).toContain('v-btn--active')
    expect(descriptions(w)).toHaveLength(3)
    await chooseVisibility(w, 'hidden')
    expect(descriptions(w)).toEqual(['Traspaso a ahorro'])
    expect(totalsOf(w)).toEqual(['0,00 €', '0,00 €', '0,00 €'])
    await chooseVisibility(w, 'visible')
    expect(descriptions(w)).toEqual(['Seguro hogar', 'Nómina'])
    await toggleVisible(w, 'Seguro hogar')
    await vi.waitFor(() => expect(descriptions(w)).toEqual(['Nómina']))
  })
})

describe('4.2 filtro por importe', () => {
  const CSV_AMOUNTS = [
    'Fecha;Concepto;Importe;Saldo',
    '01/03/2024;Nómina;1.200,00;1.200,00',
    '02/03/2024;Alquiler;-800,00;400,00',
    '03/03/2024;Seguro;-45,90;354,10',
    '04/03/2024;Bizum;500,00;854,10',
    '05/03/2024;Reforma;-1.000,60;-146,50',
  ].join('\n')

  it('Mayor que y Menor que comparan estrictamente el valor absoluto', async () => {
    const w = await mountTotals(CSV_AMOUNTS)
    expect(w.get('[data-testid="amount-op-gt"]').classes()).toContain('v-btn--active')
    await setAmount(w, 'gt', '500')
    expect(rowAmounts(w)).toEqual(['-1.000,60 €', '-800,00 €', '1.200,00 €'])
    await setAmount(w, 'lt', '500')
    expect(rowAmounts(w)).toEqual(['-45,90 €'])
    expect(totalsOf(w)).toEqual(['0,00 €', '-45,90 €', '-45,90 €'])
  })
  it('cantidad con decimales y miles', async () => {
    const w = await mountTotals(CSV_AMOUNTS)
    await setAmount(w, 'gt', '1.000,50')
    expect(rowAmounts(w)).toEqual(['-1.000,60 €', '1.200,00 €'])
  })
  it('vacía no filtra; no válida muestra error y no filtra', async () => {
    const w = await mountTotals(CSV_AMOUNTS)
    await setAmount(w, 'gt', '')
    expect(rowAmounts(w)).toHaveLength(5)
    await setAmount(w, 'gt', 'abc')
    expect(rowAmounts(w)).toHaveLength(5)
    expect(w.get('[data-testid="amount-filter"]').text()).toContain('Cantidad no válida')
  })
  it('combinado con Gastos', async () => {
    const w = await mountTotals(CSV_AMOUNTS)
    await chooseType(w, 'expense')
    await setAmount(w, 'gt', '500')
    expect(rowAmounts(w)).toEqual(['-1.000,60 €', '-800,00 €'])
  })
  it('no afecta al dashboard', async () => {
    const w = await mountTotals(CSV_AMOUNTS)
    await setAmount(w, 'gt', '500')
    w.unmount()
    const d = mount(DashboardView, mountOptions())
    await flushPromises()
    expect(d.get('[data-testid="stat-income"] [data-testid="stat-value"]').attributes('aria-label')).toContain('1.700,00')
  })
})

describe('5.1 cambio masivo de visibilidad', () => {
  async function openBulk(w: ReturnType<typeof mount>, action: 'show' | 'hide') {
    await w.get('[data-testid="bulk-visibility"]').trigger('click')
    await flushPromises()
    $(`[data-testid="bulk-${action}"]`)!.click()
    await flushPromises()
    expect($('[data-testid="bulk-dialog"]')).not.toBeNull()
  }

  it('oculta todas las filas filtradas de todas las páginas y ninguna otra', async () => {
    const store = useSourcesStore()
    await store.add(newSource('Grande', csvWith(120)))
    await store.add(newSource('Otra', CSV_VIS))
    const w = mount(MovementsView, mountOptions())
    await flushPromises()
    await w.get('[data-testid="search"] input').setValue('mov')
    await nextTick()
    expect(w.get('[data-testid="movements-total"]').text()).toContain('120 movimientos')

    await openBulk(w, 'hide')
    expect($('[data-testid="bulk-count"]')!.textContent).toBe('120')
    $('[data-testid="bulk-confirm"]')!.click()
    await vi.waitFor(() => expect(store.allMovements.filter((m) => m.hidden)).toHaveLength(120))
    expect(store.allMovements.filter((m) => !m.hidden).map((m) => m.description).sort()).toEqual(['Nómina', 'Seguro hogar', 'Traspaso a ahorro'])
  })

  it('cancelar no cambia nada', async () => {
    const w = await mountTotals(CSV_VIS)
    await openBulk(w, 'hide')
    expect($('[data-testid="bulk-count"]')!.textContent).toBe('3')
    $('[data-testid="bulk-cancel"]')!.click()
    await flushPromises()
    expect(useSourcesStore().allMovements.some((m) => m.hidden)).toBe(false)
  })

  it('mostrar todos con el filtro Ocultos', async () => {
    const w = await mountTotals(CSV_VIS)
    const store = useSourcesStore()
    await store.setHidden(store.allMovements.filter((m) => m.amount < 0).map((m) => m.id), true)
    await flushPromises()
    await chooseVisibility(w, 'hidden')
    await openBulk(w, 'show')
    expect($('[data-testid="bulk-count"]')!.textContent).toBe('2')
    $('[data-testid="bulk-confirm"]')!.click()
    await vi.waitFor(() => expect(store.allMovements.some((m) => m.hidden)).toBe(false))
  })

  it('sin filas la acción no está disponible', async () => {
    const w = await mountTotals(CSV_VIS)
    await w.get('[data-testid="search"] input').setValue('zzz')
    await nextTick()
    expect(w.get('[data-testid="bulk-visibility"]').attributes('disabled')).toBeDefined()
  })
})

describe('3.1 buscar transferencias desde el listado', () => {
  const NOMINA = [
    'Fecha;Concepto;Importe;Saldo',
    '01/03/2024;Nómina empresa;2.000,00;2.000,00',
    '02/03/2024;TRANSFERENCIA A AHORRO;-500,00;1.500,00',
    '15/03/2024;Mercadona;-45,90;1.454,10',
  ].join('\n')
  const AHORRO = ['Fecha;Concepto;Importe;Saldo', '04/03/2024;TRANSFERENCIA RECIBIDA;500,00;500,00'].join('\n')

  async function mountTransfers() {
    const store = useSourcesStore()
    await store.add(newSource('Nómina', NOMINA))
    await store.add(newSource('Ahorro', AHORRO))
    const w = mount(MovementsView, mountOptions())
    await flushPromises()
    return { w, store }
  }
  const q = (sel: string) => document.querySelector<HTMLElement>(`[data-testid="${sel}"]`)
  const qa = (sel: string) => document.querySelectorAll(`[data-testid="${sel}"]`)

  it('ignora la búsqueda y el filtro de tipo del listado', async () => {
    const { w } = await mountTransfers()
    await w.get('[data-testid="type-expense"]').trigger('click')
    await w.get('[data-testid="search"] input').setValue('mercadona')
    await nextTick()
    await w.get('[data-testid="find-transfers"]').trigger('click')
    await flushPromises()
    expect(qa('transfer-pair')).toHaveLength(1)
    expect(q('transfer-pair')!.textContent).toContain('TRANSFERENCIA RECIBIDA')
  })

  it('respeta los filtros compartidos: con un solo CSV no hay pares', async () => {
    const { w, store } = await mountTransfers()
    useFiltersStore().selectedSourceIds = [store.sources.find((s) => s.name === 'Nómina')!.id]
    await nextTick()
    await w.get('[data-testid="find-transfers"]').trigger('click')
    await flushPromises()
    expect(q('transfers-empty')).not.toBeNull()
  })

  it('sin movimientos filtrados el botón no está disponible', async () => {
    const { w } = await mountTransfers()
    useFiltersStore().selectedSourceIds = []
    await nextTick()
    expect(w.get('[data-testid="find-transfers"]').attributes('disabled')).toBeDefined()
  })

  it('Ocultar todos conserva búsqueda, tipo y ordenación y actualiza los totales', async () => {
    const { w, store } = await mountTransfers()
    await w.get('[data-testid="type-expense"]').trigger('click')
    await w.get('[data-testid="search"] input').setValue('a')
    await nextTick()
    const header = w.findAll('[data-testid="movements-table"] thead th').find((th) => th.text().includes('Importe'))!
    await header.trigger('click')
    await nextTick()
    const before = w.findAll('[data-testid="movements-table"] tbody tr').map((tr) => tr.findAll('td')[3].text())
    expect(before).toEqual(['-500,00 €', '-45,90 €'])
    expect(w.get('[data-testid="list-totals"]').text()).toContain('-545,90')

    await w.get('[data-testid="find-transfers"]').trigger('click')
    await flushPromises()
    q('transfers-hide')!.click()
    await vi.waitFor(() => expect(store.allMovements.filter((m) => m.hidden)).toHaveLength(2))
    await flushPromises()

    expect((w.get('[data-testid="search"] input').element as HTMLInputElement).value).toBe('a')
    expect(w.findAll('[data-testid="movements-table"] tbody tr').map((tr) => tr.findAll('td')[3].text())).toEqual(before)
    expect(w.get('[data-testid="list-totals"]').text()).not.toContain('-545,90')
    expect(w.get('[data-testid="list-totals"]').text()).toContain('-45,90')
  })
})
