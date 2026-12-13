<script setup lang="ts">
import { computed } from 'vue'
import { useTheme } from 'vuetify'
import VChart from 'vue-echarts'
import { use } from 'echarts/core'
import { BarChart, LineChart } from 'echarts/charts'
import { GridComponent, MarkLineComponent, TooltipComponent } from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'
import type { EChartsOption } from 'echarts'
import { formatAmount, formatMonth } from '@/utils/format'
import { useReducedMotion } from '@/utils/motion'

use([BarChart, LineChart, GridComponent, MarkLineComponent, TooltipComponent, CanvasRenderer])

/**
 * Gráfico mensual de una sola serie.
 * - `bar`: barras con el color `color` (los valores negativos se dibujan hacia abajo).
 * - `diverging`: barras con color según signo (positivo / negativo).
 * - `line`: línea con área suave.
 */
const props = defineProps<{
  title: string
  subtitle?: string
  months: string[]
  values: number[]
  kind: 'bar' | 'diverging' | 'line'
  color: string
  negativeColor?: string
  index?: number
  testid?: string
}>()

const theme = useTheme()
const reduced = useReducedMotion()

const c = (name: string) => (theme.current.value.colors[name] as string | undefined) ?? '#888888'
const ink = computed(() => (theme.current.value.dark ? 'rgba(255,255,255,0.62)' : 'rgba(25,25,35,0.6)'))

function withAlpha(hex: string, alpha: number): string {
  const n = parseInt(hex.replace('#', ''), 16)
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`
}

const option = computed<EChartsOption>(() => {
  const main = c(props.color)
  const negative = c(props.negativeColor ?? props.color)
  const surface = c('surface')
  const grid = c('chart-grid')
  const labels = props.months.map(formatMonth)
  const many = props.months.length > 18

  const base: EChartsOption = {
    animation: !reduced.value,
    animationDuration: 380,
    animationEasing: 'cubicOut',
    animationDurationUpdate: 300,
    grid: { left: 8, right: 12, top: 16, bottom: 4, containLabel: true },
    tooltip: {
      trigger: 'axis',
      axisPointer: { type: props.kind === 'line' ? 'line' : 'shadow', lineStyle: { color: ink.value, width: 1 }, shadowStyle: { color: withAlpha(main, 0.08) } },
      backgroundColor: surface,
      borderColor: grid,
      borderWidth: 1,
      padding: [8, 12],
      textStyle: { color: theme.current.value.dark ? '#EFEFEF' : '#191919', fontFamily: 'Roboto, sans-serif', fontSize: 13 },
      extraCssText: 'border-radius:10px;box-shadow:0 8px 24px -8px rgba(0,0,0,.25);',
      formatter: (params: unknown) => {
        const p = (Array.isArray(params) ? params[0] : params) as { dataIndex: number; value: number }
        const v = props.values[p.dataIndex]
        const swatch = props.kind === 'diverging' ? (v < 0 ? negative : main) : main
        return `<div style="font-size:12px;opacity:.7;margin-bottom:2px">${labels[p.dataIndex]}</div>
          <div style="display:flex;align-items:center;gap:8px"><span style="width:10px;height:10px;border-radius:3px;background:${swatch};display:inline-block"></span>
          <strong style="font-variant-numeric:tabular-nums">${formatAmount(v)}</strong></div>`
      },
    },
    xAxis: {
      type: 'category',
      data: labels,
      boundaryGap: props.kind !== 'line',
      // Etiquetas de los meses siempre abajo, aunque haya barras negativas
      axisLine: { onZero: false, lineStyle: { color: grid } },
      axisTick: { show: false },
      axisLabel: { color: ink.value, fontSize: 11, hideOverlap: true, interval: many ? 'auto' : 0 },
    },
    yAxis: {
      type: 'value',
      splitNumber: 4,
      axisLabel: { color: ink.value, fontSize: 11, formatter: (v: number) => formatAmount(v) },
      splitLine: { lineStyle: { color: grid, type: [4, 4] } },
    },
  }

  if (props.kind === 'line') {
    return {
      ...base,
      series: [
        {
          type: 'line',
          name: props.title,
          data: props.values,
          smooth: 0.25,
          symbol: 'circle',
          symbolSize: 8,
          showSymbol: props.months.length <= 24,
          lineStyle: { width: 2, color: main },
          itemStyle: { color: main, borderColor: surface, borderWidth: 2 },
          emphasis: { focus: 'none', scale: 1.4 },
          areaStyle: {
            color: { type: 'linear', x: 0, y: 0, x2: 0, y2: 1, colorStops: [{ offset: 0, color: withAlpha(main, 0.22) }, { offset: 1, color: withAlpha(main, 0) }] },
          },
        },
      ],
    }
  }

  return {
    ...base,
    series: [
      {
        type: 'bar',
        name: props.title,
        barMaxWidth: 28,
        barCategoryGap: '30%',
        data: props.values.map((v) => ({
          value: v,
          itemStyle: {
            color: props.kind === 'diverging' && v < 0 ? negative : main,
            // Esquinas redondeadas solo en el extremo del dato
            borderRadius: v < 0 ? [0, 0, 4, 4] : [4, 4, 0, 0],
          },
        })),
        emphasis: { itemStyle: { opacity: 0.85 } },
        // Línea de cero sólida: referencia para barras positivas y negativas
        markLine: {
          silent: true,
          symbol: 'none',
          label: { show: false },
          lineStyle: { color: ink.value, type: 'solid', width: 1, opacity: 0.5 },
          data: [{ yAxis: 0 }],
          animation: false,
        },
      },
    ],
  }
})

const total = computed(() => props.values.reduce((s, v) => s + v, 0))
</script>

<template>
  <v-card class="mb-surface chart-card stagger pa-5 h-100" :style="{ '--i': index ?? 0 }" :data-testid="testid">
    <div class="d-flex align-start justify-space-between mb-2 ga-4">
      <div>
        <div class="text-subtitle-1 font-weight-bold">{{ title }}</div>
        <div v-if="subtitle" class="text-caption text-medium-emphasis">{{ subtitle }}</div>
      </div>
      <slot name="aside">
        <div v-if="kind !== 'line'" class="text-right">
          <div class="text-caption text-medium-emphasis">Total periodo</div>
          <div class="text-body-2 font-weight-bold num">{{ formatAmount(total) }}</div>
        </div>
      </slot>
    </div>
    <slot name="legend" />
    <div class="chart-wrap" role="img" :aria-label="`${title}: ${months.length} meses`">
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
