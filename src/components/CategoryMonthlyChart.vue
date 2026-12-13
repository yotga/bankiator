<script setup lang="ts">
import { computed } from 'vue'
import { useTheme } from 'vuetify'
import VChart from 'vue-echarts'
import { use } from 'echarts/core'
import { BarChart } from 'echarts/charts'
import { GridComponent, LegendComponent, TooltipComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import type { EChartsOption } from 'echarts'
import { escapeHtml, formatAmount, formatMonth, round2 } from '@/utils/format'
import { useReducedMotion } from '@/utils/motion'
import { categoryColor } from '@/utils/categoryColors'
import type { CategorySeries } from '@/composables/useDashboard'

use([BarChart, GridComponent, LegendComponent, TooltipComponent, CanvasRenderer])

/** Barras apiladas mes a mes: una sección por categoría con su gasto del mes. */
const props = defineProps<{
  title: string
  subtitle?: string
  months: string[]
  series: CategorySeries[]
  index?: number
  testid?: string
}>()

const theme = useTheme()
const reduced = useReducedMotion()

const monthTotals = computed(() => props.months.map((_, i) => round2(props.series.reduce((s, x) => s + x.values[i], 0))))
const total = computed(() => round2(monthTotals.value.reduce((s, v) => s + v, 0)))

const option = computed<EChartsOption>(() => {
  const dark = theme.current.value.dark
  const surface = (theme.current.value.colors.surface as string | undefined) ?? '#FFFFFF'
  const grid = (theme.current.value.colors['chart-grid'] as string | undefined) ?? '#E6E8F0'
  const ink = dark ? 'rgba(255,255,255,0.62)' : 'rgba(25,25,35,0.6)'
  const labels = props.months.map(formatMonth)
  const many = props.months.length > 18
  return {
    animation: !reduced.value,
    animationDuration: 380,
    animationEasing: 'cubicOut',
    animationDurationUpdate: 300,
    grid: { left: 8, right: 12, top: 16, bottom: 36, containLabel: true },
    legend: {
      type: 'scroll',
      bottom: 0,
      icon: 'roundRect',
      itemWidth: 10,
      itemHeight: 10,
      textStyle: { color: ink, fontSize: 12 },
      pageTextStyle: { color: ink },
    },
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: 'shadow', shadowStyle: { color: dark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.04)' } },
      backgroundColor: surface,
      borderColor: grid,
      borderWidth: 1,
      padding: [8, 12],
      textStyle: { color: dark ? '#EFEFEF' : '#191919', fontFamily: 'Roboto, sans-serif', fontSize: 13 },
      extraCssText: 'border-radius:10px;box-shadow:0 8px 24px -8px rgba(0,0,0,.25);',
      formatter: (params: unknown) => {
        const first = (Array.isArray(params) ? params[0] : params) as { dataIndex: number }
        const i = first.dataIndex
        // De arriba abajo, como se apilan las secciones
        const rows = props.series
          .filter((s) => s.values[i] > 0)
          .reverse()
          .map(
            (s) =>
              `<div style="display:flex;align-items:center;gap:8px"><span style="width:10px;height:10px;border-radius:3px;background:${categoryColor(s.order, dark)};display:inline-block"></span>` +
              `<span style="flex:1">${escapeHtml(s.name)}</span><span style="font-variant-numeric:tabular-nums;margin-left:12px">${formatAmount(s.values[i])}</span></div>`,
          )
          .join('')
        return `<div style="font-size:12px;opacity:.7;margin-bottom:4px">${labels[i]}</div>${rows}
          <div style="display:flex;gap:8px;border-top:1px solid ${grid};margin-top:4px;padding-top:4px"><span style="flex:1">Total</span><strong style="font-variant-numeric:tabular-nums">${formatAmount(monthTotals.value[i])}</strong></div>`
      },
    },
    xAxis: {
      type: 'category',
      data: labels,
      axisLine: { lineStyle: { color: grid } },
      axisTick: { show: false },
      axisLabel: { color: ink, fontSize: 11, hideOverlap: true, interval: many ? 'auto' : 0 },
    },
    yAxis: {
      type: 'value',
      splitNumber: 4,
      axisLabel: { color: ink, fontSize: 11, formatter: (v: number) => formatAmount(v) },
      splitLine: { lineStyle: { color: grid, type: [4, 4] } },
    },
    series: props.series.map((s) => ({
      type: 'bar' as const,
      name: s.name,
      stack: 'total',
      barMaxWidth: 28,
      barCategoryGap: '30%',
      // Sin sección para los meses sin gasto en la categoría
      data: s.values.map((v) => (v > 0 ? v : null)),
      itemStyle: { color: categoryColor(s.order, dark), borderColor: surface, borderWidth: 1 },
      emphasis: { focus: 'series' as const },
    })),
  }
})
</script>

<template>
  <v-card class="mb-surface chart-card stagger pa-5 h-100" :style="{ '--i': index ?? 0 }" :data-testid="testid">
    <div class="d-flex align-start justify-space-between mb-2 ga-4">
      <div>
        <div class="text-subtitle-1 font-weight-bold">{{ title }}</div>
        <div v-if="subtitle" class="text-caption text-medium-emphasis">{{ subtitle }}</div>
      </div>
      <div class="text-right">
        <div class="text-caption text-medium-emphasis">Total periodo</div>
        <div class="text-body-2 font-weight-bold num">{{ formatAmount(total) }}</div>
      </div>
    </div>
    <div class="chart-wrap" role="img" :aria-label="`${title}: ${months.length} meses`">
      <v-chart :option="option" autoresize class="chart" />
    </div>
  </v-card>
</template>

<style scoped>
.chart-wrap {
  height: 300px;
  margin: 0 -4px;
}
.chart {
  width: 100%;
  height: 100%;
}
</style>
