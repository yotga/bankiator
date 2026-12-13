import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { mount, flushPromises } from '@vue/test-utils'
import CategoryPieChart from '@/components/CategoryPieChart.vue'
import CategoryMonthlyChart from '@/components/CategoryMonthlyChart.vue'
import DashboardView from '@/views/DashboardView.vue'
import { useSourcesStore } from '@/stores/sources'
import { categoryColor } from '@/utils/categoryColors'
import { formatPercent } from '@/utils/format'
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

const slices = [
  { id: 'm', name: 'Mercadona', order: 2, value: 600 },
  { id: 's', name: 'Seguros', order: 4, value: 200 },
]

describe('6.2 CategoryPieChart', () => {
  it('un dato por categoría con su color y tooltip con nombre, importe y porcentaje', () => {
    const w = mount(CategoryPieChart, mountOptions({ props: { title: 'Gastos por categoría', slices } }))
    const opt = optionOf(w)
    const data = opt.series[0].data
    expect(data.map((d: any) => [d.name, d.value])).toEqual([['Mercadona', 600], ['Seguros', 200]])
    expect(data[1].itemStyle.color).toBe(categoryColor(4))
    const tip = strip(opt.tooltip.formatter({ dataIndex: 1 }))
    expect(tip).toContain('Seguros')
    expect(tip).toContain('200,00 €')
    expect(tip).toContain('25 %')
    expect(w.text()).toContain('800,00 €')
  })
  it('escapa los nombres en el tooltip y formatea porcentajes con coma', () => {
    const w = mount(CategoryPieChart, mountOptions({ props: { title: 't', slices: [{ id: 'x', name: '<b>x</b>', order: 1, value: 1 }] } }))
    expect(optionOf(w).tooltip.formatter({ dataIndex: 0 })).toContain('&lt;b&gt;x&lt;/b&gt;')
    expect(formatPercent(12.34)).toBe('12,3 %')
  })
})

describe('6.3 CategoryMonthlyChart', () => {
  const series = [
    { id: 'm', name: 'Mercadona', order: 2, values: [0, 100] },
    { id: 'i', name: 'Internet', order: 5, values: [0, 40] },
    { id: null, name: 'Desconocida', order: null, values: [0, 25] },
  ]
  it('series apiladas en orden con Desconocida al final y meses sin gasto sin barra', () => {
    const w = mount(CategoryMonthlyChart, mountOptions({ props: { title: 't', months: ['2024-02', '2024-03'], series } }))
    const opt = optionOf(w)
    expect(opt.series.map((s: any) => s.name)).toEqual(['Mercadona', 'Internet', 'Desconocida'])
    expect(opt.series.every((s: any) => s.stack === 'total')).toBe(true)
    expect(opt.series[0].data).toEqual([null, 100])
    expect(opt.xAxis.data).toEqual(['02-2024', '03-2024'])
    expect(opt.series[2].itemStyle.color).toBe(categoryColor(null))
  })
  it('tooltip con mes, importe de cada categoría y total', () => {
    const w = mount(CategoryMonthlyChart, mountOptions({ props: { title: 't', months: ['2024-02', '2024-03'], series } }))
    const tip = strip(optionOf(w).tooltip.formatter([{ dataIndex: 1 }]))
    expect(tip.startsWith('03-2024')).toBe(true)
    for (const t of ['Mercadona 100,00 €', 'Internet 40,00 €', 'Desconocida 25,00 €', 'Total 165,00 €']) expect(tip).toContain(t)
  })
  it('la misma categoría tiene el mismo color en ambos gráficos', () => {
    const pie = mount(CategoryPieChart, mountOptions({ props: { title: 't', slices } }))
    const bars = mount(CategoryMonthlyChart, mountOptions({ props: { title: 't', months: ['2024-02', '2024-03'], series } }))
    expect(optionOf(pie).series[0].data[0].itemStyle.color).toBe(optionOf(bars).series[0].itemStyle.color)
  })
})

describe('6.4 DashboardView con gráficos de categorías', () => {
  const CSV = [
    'Fecha;Concepto;Importe;Saldo',
    '01/01/2024;Nómina;1.500,00;1.500,00',
    '02/01/2024;MERCADONA compra;-20,00;1.480,00',
    '03/02/2024;RECIBO MAPFRE;-200,00;1.280,00',
    '04/02/2024;Cajero;-50,00;1.230,00',
  ].join('\n')

  it('renderiza los seis gráficos y la tarta suma los gastos totales', async () => {
    const sources = useSourcesStore()
    await sources.load()
    await sources.add(newSource('A', CSV))
    const d = mount(DashboardView, mountOptions())
    await flushPromises()
    for (const id of ['chart-income', 'chart-expense', 'chart-net', 'chart-balance', 'chart-category-pie', 'chart-category-monthly'])
      expect(d.find(`[data-testid="${id}"]`).exists()).toBe(true)
    const pie = d.findComponent(CategoryPieChart)
    expect(pie.props('slices').map((s: any) => [s.name, s.value])).toEqual([['Mercadona', 20], ['Seguros', 200], ['Desconocida', 50]])
    const monthly = d.findComponent(CategoryMonthlyChart)
    expect(monthly.props('months')).toEqual(['2024-01', '2024-02'])
    expect(monthly.props('series').map((s: any) => [s.name, s.values])).toEqual([['Mercadona', [20, 0]], ['Seguros', [0, 200]], ['Desconocida', [0, 50]]])
  })
})
