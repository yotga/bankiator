import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { mount, flushPromises } from '@vue/test-utils'
import DashboardView from '@/views/DashboardView.vue'
import MonthlyChart from '@/components/MonthlyChart.vue'
import AccountMonthlyChart from '@/components/AccountMonthlyChart.vue'
import { useSourcesStore } from '@/stores/sources'
import { useFiltersStore } from '@/stores/filters'
import { useDashboard } from '@/composables/useDashboard'
import { accountColor } from '@/utils/categoryColors'
import { resetIndexedDb, newSource } from './helpers'
import { mountOptions } from './vuetify'

vi.mock('vue-echarts', () => ({ default: { name: 'VChart', props: ['option'], template: '<div class="vchart-stub" />' } }))

beforeEach(async () => {
  await resetIndexedDb()
  setActivePinia(createPinia())
  document.body.innerHTML = ''
})

/* eslint-disable @typescript-eslint/no-explicit-any */
const optionOf = (w: ReturnType<typeof mount>) => w.findComponent({ name: 'VChart' }).props('option') as any
const strip = (html: string) => html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
const CSV_A = [
  'Fecha;Concepto;Importe;Saldo',
  '01/03/2024;Nómina;1.000,00;1.000,00',
  '02/03/2024;Extra;200,00;1.200,00',
  '03/03/2024;Compra;-300,00;900,00',
  '04/03/2024;Compra;-100,00;800,00',
  '01/04/2024;Nómina;500,00;1.300,00',
].join('\n')
const CSV_B = [
  'Fecha;Concepto;Importe;Saldo',
  '05/03/2024;Tarjeta;-50,00;-50,00',
  '06/04/2024;Tarjeta;-20,00;-70,00',
].join('\n')

async function load(...csvs: [string, string][]) {
  const sources = useSourcesStore()
  await sources.load()
  for (const [name, csv] of csvs) await sources.add(newSource(name, csv))
  return sources
}

describe('2.1 accountColor', () => {
  it('mismo índice, mismo color; índices distintos, colores distintos', () => {
    expect(accountColor(1)).toBe(accountColor(1))
    expect(accountColor(1, true)).toBe(accountColor(1, true))
    expect(accountColor(1)).not.toBe(accountColor(2))
    expect(accountColor(2, true)).not.toBe(accountColor(3, true))
  })
})

describe('2.2 series por cuenta en useDashboard', () => {
  it('ingresos y gastos por cuenta; cuenta solo con gastos no aparece en ingresos', async () => {
    await load(['A', CSV_A], ['B', CSV_B])
    const d = useDashboard()
    expect(d.months.value).toEqual(['2024-03', '2024-04'])
    expect(d.accountIncomeMonthly.value.map((s) => [s.name, s.colorIndex, s.values])).toEqual([['A', 1, [1200, 500]]])
    expect(d.accountExpenseMonthly.value.map((s) => [s.name, s.colorIndex, s.values])).toEqual([
      ['A', 1, [-400, 0]],
      ['B', 2, [-50, -20]],
    ])
    expect(Object.is(d.accountExpenseMonthly.value[0].values[1], -0)).toBe(false)
  })
  it('un CSV deseleccionado no aparece y el color de los demás no cambia', async () => {
    const sources = await load(['A', CSV_A], ['B', CSV_B])
    const filters = useFiltersStore()
    const d = useDashboard()
    const [a, b] = sources.sources
    filters.selectedSourceIds = [b.id]
    expect(a.name).toBe('A')
    expect(d.accountIncomeMonthly.value).toEqual([])
    expect(d.accountExpenseMonthly.value.map((s) => [s.name, s.colorIndex])).toEqual([['B', 2]])
  })
})

describe('3.1 AccountMonthlyChart', () => {
  const series = [
    { id: 'a', name: 'A', colorIndex: 1, values: [0, -400] },
    { id: 'b', name: 'B', colorIndex: 3, values: [-20, -50] },
  ]
  const mk = (props: Record<string, unknown> = {}) =>
    mount(AccountMonthlyChart, mountOptions({ props: { title: 't', months: ['2024-02', '2024-03'], series, ...props } }))
  it('series apiladas en orden con el color de su cuenta y meses sin importe sin sección', () => {
    const opt = optionOf(mk())
    expect(opt.series.map((s: any) => s.name)).toEqual(['A', 'B'])
    expect(opt.series.every((s: any) => s.stack === 'total')).toBe(true)
    expect(opt.series[0].data).toEqual([null, -400])
    expect(opt.series[1].data).toEqual([-20, -50])
    expect(opt.series[0].itemStyle.color).toBe(accountColor(1))
    expect(opt.series[1].itemStyle.color).toBe(accountColor(3))
    expect(opt.xAxis.data).toEqual(['02-2024', '03-2024'])
    expect(opt.xAxis.axisLine.onZero).toBe(false)
    expect(opt.series[0].markLine.data).toEqual([{ yAxis: 0 }])
    expect(opt.legend).toBeTruthy()
  })
  it('total del periodo en la cabecera', () => {
    expect(mk().text()).toContain('-470,00')
  })
})

describe('3.2 tooltip de AccountMonthlyChart', () => {
  it('mes, importe negativo de cada cuenta y total', () => {
    const series = [
      { id: 'a', name: 'A', colorIndex: 1, values: [-400] },
      { id: 'b', name: 'B', colorIndex: 2, values: [-50] },
    ]
    const w = mount(AccountMonthlyChart, mountOptions({ props: { title: 't', months: ['2024-03'], series } }))
    const tip = strip(optionOf(w).tooltip.formatter([{ dataIndex: 0 }]))
    expect(tip.startsWith('03-2024')).toBe(true)
    for (const t of ['A -400,00 €', 'B -50,00 €', 'Total -450,00 €']) expect(tip).toContain(t)
    expect(tip.indexOf('A ')).toBeLessThan(tip.indexOf('B '))
  })
  it('ingresos en orden de arriba abajo y cuentas sin importe omitidas', () => {
    const series = [
      { id: 'a', name: 'A', colorIndex: 1, values: [1200] },
      { id: 'b', name: 'B', colorIndex: 2, values: [0] },
      { id: 'c', name: 'C', colorIndex: 3, values: [300] },
    ]
    const w = mount(AccountMonthlyChart, mountOptions({ props: { title: 't', months: ['2024-03'], series } }))
    const tip = strip(optionOf(w).tooltip.formatter([{ dataIndex: 0 }]))
    expect(tip.indexOf('C ')).toBeLessThan(tip.indexOf('A '))
    expect(tip).not.toContain(' B ')
    expect(tip).toMatch(/Total 1\.500,00/)
  })
  it('muestra literalmente nombres con < y &', () => {
    const series = [{ id: 'x', name: '<b>A&B</b>', colorIndex: 1, values: [10] }]
    const w = mount(AccountMonthlyChart, mountOptions({ props: { title: 't', months: ['2024-03'], series } }))
    const html = optionOf(w).tooltip.formatter([{ dataIndex: 0 }])
    expect(html).toContain('&lt;b&gt;A&amp;B&lt;/b&gt;')
    expect(html).not.toContain('<b>A')
  })
})

describe('4.1 DashboardView con gráficos por cuenta', () => {
  it('renderiza ambos gráficos y cada mes suma lo mismo que los gráficos de ingresos y gastos', async () => {
    await load(['A', CSV_A], ['B', CSV_B])
    const d = mount(DashboardView, mountOptions())
    await flushPromises()
    for (const id of ['chart-income', 'chart-expense', 'chart-account-income', 'chart-account-expense'])
      expect(d.find(`[data-testid="${id}"]`).exists()).toBe(true)
    const [inc, exp] = d.findAllComponents(AccountMonthlyChart)
    expect(inc.props('title')).toBe('Ingresos por cuenta y mes')
    expect(inc.props('series').map((s: any) => [s.name, s.values])).toEqual([['A', [1200, 500]]])
    expect(exp.props('series').map((s: any) => [s.name, s.values])).toEqual([['A', [-400, 0]], ['B', [-50, -20]]])
    const monthly = d.findAllComponents(MonthlyChart)
    const byTestid = (id: string) => monthly.find((c) => c.props('testid') === id)!.props('values') as number[]
    const sumBy = (series: any[], i: number) => Math.round(series.reduce((s, x) => s + x.values[i], 0) * 100) / 100
    ;[0, 1].forEach((i) => {
      expect(sumBy(inc.props('series'), i)).toBe(byTestid('chart-income')[i])
      expect(sumBy(exp.props('series'), i)).toBe(byTestid('chart-expense')[i])
    })
  })
})

describe('movimientos no visibles en el dashboard', () => {
  // A: corriente con un traspaso de -500 a B; B: ahorro que lo recibe
  const CORRIENTE = [
    'Fecha;Concepto;Importe;Saldo',
    '10/01/2024;Nómina;2.000,00;2.000,00',
    '15/01/2024;Supermercado;-100,00;1.900,00',
    '20/02/2024;Traspaso a ahorro;-500,00;1.400,00',
    '25/03/2024;Supermercado;-50,00;1.350,00',
    '05/04/2024;Traspaso a ahorro;-300,00;1.050,00',
  ].join('\n')
  const AHORRO = [
    'Fecha;Concepto;Importe;Saldo',
    '20/02/2024;Traspaso desde corriente;500,00;500,00',
    '05/04/2024;Traspaso desde corriente;300,00;800,00',
  ].join('\n')
  const hide = async (sources: ReturnType<typeof useSourcesStore>, match: (d: string) => boolean) =>
    sources.setHidden(sources.allMovements.filter((m) => match(m.description)).map((m) => m.id), true)

  it('2.1 un traspaso oculto no cuenta en ingresos, gastos, diferencia, categorías ni cuentas', async () => {
    const sources = await load(['A', CORRIENTE], ['B', AHORRO])
    const d = useDashboard()
    expect([d.income.value, d.expense.value]).toEqual([2800, 950])

    await sources.setHidden(sources.allMovements.filter((m) => m.date === '2024-02-20').map((m) => m.id), true)
    expect([d.income.value, d.expense.value]).toEqual([2300, 450])
    const feb = d.series.value.find((p) => p.month === '2024-02')!
    expect([feb.income, feb.expense, feb.net]).toEqual([0, 0, 0])
    expect(d.categorySlices.value.reduce((sum, s) => sum + s.value, 0)).toBe(450)
    expect(d.categoryMonthly.value.every((s) => s.values[d.months.value.indexOf('2024-02')] === 0)).toBe(true)
    expect(d.accountIncomeMonthly.value.map((s) => [s.name, s.values])).toEqual([
      ['A', [2000, 0, 0, 0]],
      ['B', [0, 0, 0, 300]],
    ])
    expect(d.accountExpenseMonthly.value.map((s) => [s.name, s.values])).toEqual([['A', [-100, 0, -50, -300]]])
  })

  it('2.2 el saldo total y el gráfico de saldo no cambian al ocultar el último movimiento de una cuenta', async () => {
    const sources = await load(['A', CORRIENTE], ['B', AHORRO])
    const d = useDashboard()
    const balancesBefore = d.series.value.map((p) => [p.month, p.balance])
    expect(d.totalBalance.value).toBe(1850)

    // Se ocultan los dos traspasos de febrero (mes intermedio): el saldo de cada mes no cambia
    await sources.setHidden(sources.allMovements.filter((m) => m.date === '2024-02-20').map((m) => m.id), true)
    expect(d.series.value.map((p) => [p.month, p.balance])).toEqual(balancesBefore)

    // El último movimiento de A (05-04, saldo 1.050) es no visible y sigue aportando su saldo
    await sources.setHidden(sources.allMovements.filter((m) => m.date === '2024-04-05' && m.amount < 0).map((m) => m.id), true)
    expect(d.totalBalance.value).toBe(1850)
    expect(d.balanceDetail.value.map((b) => [b.name, b.balance])).toEqual([
      ['A', 1050],
      ['B', 800],
    ])
    expect(d.series.value.find((p) => p.month === '2024-04')!.balance).toBe(1850)
  })

  it('2.2 periodo: sin el último mes si solo tiene ocultos, con el mes intermedio y con rango fijado', async () => {
    const sources = await load(['A', CORRIENTE], ['B', AHORRO])
    const filters = useFiltersStore()
    const d = useDashboard()
    expect(d.months.value).toEqual(['2024-01', '2024-02', '2024-03', '2024-04'])

    // Febrero (intermedio) y abril (último) solo tienen traspasos
    await hide(sources, (desc) => desc.startsWith('Traspaso'))
    expect(d.months.value).toEqual(['2024-01', '2024-02', '2024-03'])
    const feb = d.series.value.find((p) => p.month === '2024-02')!
    expect([feb.income, feb.expense]).toEqual([0, 0])

    filters.dateFrom = '2024-01-01'
    filters.dateTo = '2024-04-30'
    expect(d.months.value).toEqual(['2024-01', '2024-02', '2024-03', '2024-04'])
  })

  it('2.2 con todo oculto y sin rango los gráficos quedan sin meses y no se muestra el estado vacío', async () => {
    const sources = await load(['A', CORRIENTE], ['B', AHORRO])
    await hide(sources, () => true)
    const d = useDashboard()
    expect([d.income.value, d.expense.value]).toEqual([0, 0])
    expect(d.months.value).toEqual([])
    expect(d.series.value).toEqual([])
    expect(d.totalBalance.value).toBe(1850)
    expect(d.count.value).toBe(7)

    const w = mount(DashboardView, mountOptions())
    await flushPromises()
    expect(w.text()).not.toContain('No hay movimientos para los filtros actuales')
    expect(w.text()).toContain('Saldo total')
  })
})
