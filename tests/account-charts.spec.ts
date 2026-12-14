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
