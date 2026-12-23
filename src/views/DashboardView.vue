<script setup lang="ts">
import { computed } from 'vue'
import { useSourcesStore } from '@/stores/sources'
import { useFiltersStore } from '@/stores/filters'
import { useImportQueue } from '@/stores/importQueue'
import { useDashboard } from '@/composables/useDashboard'
import FiltersBar from '@/components/FiltersBar.vue'
import StatCard from '@/components/StatCard.vue'
import MonthlyChart from '@/components/MonthlyChart.vue'
import CategoryPieChart from '@/components/CategoryPieChart.vue'
import CategoryMonthlyChart from '@/components/CategoryMonthlyChart.vue'
import AccountMonthlyChart from '@/components/AccountMonthlyChart.vue'
import EmptyState from '@/components/EmptyState.vue'
import ImportDropzone from '@/components/ImportDropzone.vue'
import { formatAmount, formatDate, formatMonth } from '@/utils/format'

const sources = useSourcesStore()
const filters = useFiltersStore()
const importQueue = useImportQueue()
const d = useDashboard()

const period = computed(() => {
  const m = d.months.value
  if (m.length === 0) return ''
  return m.length === 1 ? formatMonth(m[0]) : `${formatMonth(m[0])} – ${formatMonth(m[m.length - 1])}`
})
const balanceSubtitle = computed(() => (filters.effectiveTo ? `A ${formatDate(filters.effectiveTo)}` : 'Último saldo de cada archivo'))
const values = (key: 'income' | 'net' | 'balance') => d.series.value.map((p) => p[key])
/** Los gastos se representan como salidas (valores negativos): las barras van hacia abajo. */
const expenseValues = computed(() => d.series.value.map((p) => (p.expense === 0 ? 0 : -p.expense)))
</script>

<template>
  <div class="dashboard">
    <EmptyState
      v-if="!sources.hasData"
      icon="mdi-chart-box-plus-outline"
      title="Bienvenido a tus movimientos bancarios"
      text="Importa uno o varios archivos CSV o Excel de tus bancos (o arrástralos sobre este panel) para ver tu saldo, ingresos y gastos. Todo se procesa en tu navegador: ningún dato sale de tu PC."
      droppable
      @files="importQueue.enqueue"
    >
      <ImportDropzone compact />
      <v-btn variant="tonal" color="primary" to="/sources" prepend-icon="mdi-file-table-box-multiple-outline">Gestionar archivos</v-btn>
    </EmptyState>

    <template v-else>
      <FiltersBar />

      <EmptyState
        v-if="d.count.value === 0"
        icon="mdi-filter-off-outline"
        title="No hay movimientos para los filtros actuales"
        text="Cambia el rango de fechas o selecciona algún archivo."
      >
        <v-btn color="primary" variant="flat" prepend-icon="mdi-filter-remove-outline" @click="filters.reset()">Restablecer filtros</v-btn>
      </EmptyState>

      <template v-else>
        <v-row>
          <v-col cols="12" md="4">
            <StatCard title="Saldo total" :value="d.totalBalance.value" icon="mdi-scale-balance" color="balance" :subtitle="balanceSubtitle" :index="0">
              <template #info>
                <v-tooltip location="bottom" max-width="360">
                  <template #activator="{ props }">
                    <v-icon v-bind="props" icon="mdi-information-outline" size="14" class="cursor-pointer" aria-label="Detalle del saldo por archivo" data-testid="balance-info" />
                  </template>
                  <div v-for="b in d.balanceDetail.value" :key="b.sourceId" class="d-flex justify-space-between ga-4">
                    <span>{{ b.name }}<span class="text-medium-emphasis"> · {{ b.date ? formatDate(b.date) : 'sin movimientos' }}</span></span>
                    <span class="num">{{ formatAmount(b.balance) }}</span>
                  </div>
                </v-tooltip>
              </template>
            </StatCard>
          </v-col>
          <v-col cols="12" sm="6" md="4">
            <StatCard title="Ingresos totales" :value="d.income.value" icon="mdi-arrow-down-bold-circle-outline" color="income" :subtitle="period" :index="1" />
          </v-col>
          <v-col cols="12" sm="6" md="4">
            <StatCard title="Gastos totales" :value="d.expense.value" icon="mdi-arrow-up-bold-circle-outline" color="expense" :subtitle="period" :index="2" />
          </v-col>
        </v-row>

        <v-row class="mt-1">
          <v-col cols="12" lg="6">
            <MonthlyChart title="Ingresos por mes" subtitle="Suma de importes positivos" :months="d.months.value" :values="values('income')" kind="bar" color="income" :index="3" testid="chart-income" />
          </v-col>
          <v-col cols="12" lg="6">
            <MonthlyChart title="Gastos por mes" subtitle="Suma de importes negativos" :months="d.months.value" :values="expenseValues" kind="bar" color="expense" :index="4" testid="chart-expense" />
          </v-col>
          <v-col cols="12" lg="6">
            <MonthlyChart
              title="Ingresos − gastos"
              subtitle="Diferencia mensual"
              :months="d.months.value"
              :values="values('net')"
              kind="diverging"
              color="income"
              negative-color="expense"
              :index="5"
              testid="chart-net"
            >
              <template #legend>
                <div class="d-flex ga-4 text-caption text-medium-emphasis mb-1">
                  <span class="d-flex align-center ga-1"><span class="swatch bg-income" />Superávit</span>
                  <span class="d-flex align-center ga-1"><span class="swatch bg-expense" />Déficit</span>
                </div>
              </template>
            </MonthlyChart>
          </v-col>
          <v-col cols="12" lg="6">
            <MonthlyChart title="Evolución del saldo" subtitle="Saldo total a fin de mes" :months="d.months.value" :values="values('balance')" kind="line" color="balance" :index="6" testid="chart-balance" />
          </v-col>
        </v-row>

        <v-row class="mt-1">
          <v-col cols="12" lg="6">
            <AccountMonthlyChart
              title="Ingresos por cuenta y mes"
              subtitle="Suma de importes positivos de cada archivo"
              :months="d.months.value"
              :series="d.accountIncomeMonthly.value"
              :index="7"
              testid="chart-account-income"
            />
          </v-col>
          <v-col cols="12" lg="6">
            <AccountMonthlyChart
              title="Gastos por cuenta y mes"
              subtitle="Suma de importes negativos de cada archivo"
              :months="d.months.value"
              :series="d.accountExpenseMonthly.value"
              :index="8"
              testid="chart-account-expense"
            />
          </v-col>
        </v-row>

        <v-row class="mt-1">
          <v-col cols="12" lg="5">
            <CategoryPieChart title="Gastos por categoría" subtitle="Suma de importes negativos" :slices="d.categorySlices.value" :index="9" testid="chart-category-pie" />
          </v-col>
          <v-col cols="12" lg="7">
            <CategoryMonthlyChart
              title="Gastos por categoría y mes"
              subtitle="Suma de importes negativos de cada categoría"
              :months="d.months.value"
              :series="d.categoryMonthly.value"
              :index="10"
              testid="chart-category-monthly"
            />
          </v-col>
        </v-row>
      </template>
    </template>
  </div>
</template>

<style scoped>
.swatch {
  width: 10px;
  height: 10px;
  border-radius: 3px;
  display: inline-block;
}
</style>
