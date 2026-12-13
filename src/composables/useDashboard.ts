import { computed } from 'vue'
import { useFiltersStore } from '@/stores/filters'
import { useSourcesStore } from '@/stores/sources'
import { useCategoriesStore } from '@/stores/categories'
import {
  balanceAt,
  chartPeriod,
  expenseByCategory,
  monthlyExpenseByCategory,
  monthlySeries,
  totals,
  type SourceMovements,
} from '@/domain/stats'
import { UNKNOWN_CATEGORY } from '@/domain/categorize'

/** Categoría tal como la muestran los gráficos; `order` null = Desconocida. */
export interface CategoryKey {
  id: string | null
  name: string
  order: number | null
}

export interface CategorySlice extends CategoryKey {
  value: number
}

export interface CategorySeries extends CategoryKey {
  values: number[]
}

/** Datos del dashboard, derivados de la lista unificada con los filtros aplicados. */
export function useDashboard() {
  const sources = useSourcesStore()
  const filters = useFiltersStore()
  const categories = useCategoriesStore()

  /** Movimientos completos (sin filtro de fecha) de los CSV seleccionados, para los saldos. */
  const selectedSources = computed<SourceMovements[]>(() =>
    sources.sources.filter((s) => filters.selectedSet.has(s.id)).map((s) => ({ sourceId: s.id, movements: s.movements })),
  )

  const sums = computed(() => totals(filters.filteredMovements))
  const balance = computed(() => balanceAt(selectedSources.value, filters.effectiveTo))
  const balanceDetail = computed(() =>
    balance.value.perSource.map((p) => ({ ...p, name: sources.sourceNames.get(p.sourceId) ?? '' })),
  )
  const months = computed(() => chartPeriod(filters.filteredMovements, filters.effectiveFrom, filters.effectiveTo))
  const series = computed(() => monthlySeries(filters.filteredMovements, selectedSources.value, months.value))


  /** Categorías en orden de presentación (por orden y Desconocida al final) que tienen datos. */
  function inOrder<T>(data: Map<string | null, T>): (CategoryKey & { data: T })[] {
    const keys: CategoryKey[] = [
      ...categories.categories.map((c) => ({ id: c.id, name: c.name, order: c.order })),
      { id: null, name: UNKNOWN_CATEGORY, order: null },
    ]
    return keys.filter((k) => data.has(k.id)).map((k) => ({ ...k, data: data.get(k.id)! }))
  }

  const categoryIdOf = (m: Parameters<typeof categories.categoryIdOf>[0]) => categories.categoryIdOf(m)

  /** Gasto total por categoría (tarta). */
  const categorySlices = computed<CategorySlice[]>(() =>
    inOrder(expenseByCategory(filters.filteredMovements, categoryIdOf))
      .filter((k) => k.data > 0)
      .map(({ data, ...k }) => ({ ...k, value: data })),
  )
  /** Gasto mensual por categoría (barras apiladas). */
  const categoryMonthly = computed<CategorySeries[]>(() =>
    inOrder(monthlyExpenseByCategory(filters.filteredMovements, categoryIdOf, months.value)).map(({ data, ...k }) => ({ ...k, values: data })),
  )

  return {
    categorySlices,
    categoryMonthly,
    income: computed(() => sums.value.income),
    expense: computed(() => sums.value.expense),
    totalBalance: computed(() => balance.value.total),
    balanceDetail,
    months,
    series,
    count: computed(() => filters.filteredMovements.length),
  }
}
