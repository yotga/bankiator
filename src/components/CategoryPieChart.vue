<script setup lang="ts">
import { computed } from 'vue'
import { useTheme } from 'vuetify'
import VChart from 'vue-echarts'
import { use } from 'echarts/core'
import { PieChart } from 'echarts/charts'
import { LegendComponent, TooltipComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import type { EChartsOption } from 'echarts'
import { escapeHtml, formatAmount, formatPercent } from '@/utils/format'
import { useReducedMotion } from '@/utils/motion'
import { categoryColor } from '@/utils/categoryColors'
import type { CategorySlice } from '@/composables/useDashboard'

use([PieChart, LegendComponent, TooltipComponent, CanvasRenderer])

/** Tarta (donut) del gasto por categoría. */
const props = defineProps<{
  title: string
  subtitle?: string
  slices: CategorySlice[]
  index?: number
  testid?: string
}>()

const theme = useTheme()
const reduced = useReducedMotion()

const total = computed(() => props.slices.reduce((s, x) => s + x.value, 0))

const option = computed<EChartsOption>(() => {
  const dark = theme.current.value.dark
  const surface = (theme.current.value.colors.surface as string | undefined) ?? '#FFFFFF'
  const grid = (theme.current.value.colors['chart-grid'] as string | undefined) ?? '#E6E8F0'
  const ink = dark ? 'rgba(255,255,255,0.62)' : 'rgba(25,25,35,0.6)'
  return {
    animation: !reduced.value,
    animationDuration: 380,
    animationEasing: 'cubicOut',
    tooltip: {
      trigger: 'item',
      backgroundColor: surface,
      borderColor: grid,
      borderWidth: 1,
      padding: [8, 12],
      textStyle: { color: dark ? '#EFEFEF' : '#191919', fontFamily: 'Roboto, sans-serif', fontSize: 13 },
      extraCssText: 'border-radius:10px;box-shadow:0 8px 24px -8px rgba(0,0,0,.25);',
      formatter: (params: unknown) => {
        const p = params as { dataIndex: number }
        const s = props.slices[p.dataIndex]
        const pct = total.value > 0 ? (s.value / total.value) * 100 : 0
        return `<div style="display:flex;align-items:center;gap:8px;margin-bottom:2px"><span style="width:10px;height:10px;border-radius:3px;background:${categoryColor(s.order, dark)};display:inline-block"></span>${escapeHtml(s.name)}</div>
          <div style="font-variant-numeric:tabular-nums"><strong>${formatAmount(s.value)}</strong> <span style="opacity:.7">· ${formatPercent(pct)}</span></div>`
      },
    },
    legend: {
      type: 'scroll',
      orient: 'vertical',
      right: 0,
      top: 'middle',
      icon: 'roundRect',
      itemWidth: 10,
      itemHeight: 10,
      textStyle: { color: ink, fontSize: 12 },
      pageTextStyle: { color: ink },
    },
    series: [
      {
        type: 'pie',
        name: props.title,
        radius: ['48%', '78%'],
        center: ['34%', '50%'],
        avoidLabelOverlap: true,
        label: { show: false },
        labelLine: { show: false },
        // Separación de 2px con el color de la superficie entre sectores
        itemStyle: { borderColor: surface, borderWidth: 2, borderRadius: 4 },
        emphasis: { scale: true, scaleSize: 4 },
        data: props.slices.map((s) => ({ name: s.name, value: s.value, itemStyle: { color: categoryColor(s.order, dark) } })),
      },
    ],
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
    <div v-if="slices.length === 0" class="chart-wrap d-flex align-center justify-center text-medium-emphasis text-body-2">No hay gastos en el periodo</div>
    <div v-else class="chart-wrap" role="img" :aria-label="`${title}: ${slices.map((s) => `${s.name} ${formatAmount(s.value)}`).join(', ')}`">
      <v-chart :option="option" autoresize class="chart" />
    </div>
  </v-card>
</template>

<style scoped>
.chart-wrap {
  height: 260px;
  margin: 0 -4px;
}
.chart {
  width: 100%;
  height: 100%;
}
</style>
