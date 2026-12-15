import { computed } from 'vue'
import { useFiltersStore } from '@/stores/filters'
import { useSourcesStore } from '@/stores/sources'
import { useCategoriesStore } from '@/stores/categories'
import {
  balanceAt,
  chartPeriod,
  expenseByCategory,
  monthlyBySource,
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

/** Serie mensual de una cuenta (CSV); `colorIndex` = posición 1..N en la lista completa de CSV. */
export interface AccountSeries {
  id: string
  name: string
  colorIndex: number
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

  /**
   * Movimientos filtrados que cuentan en el dashboard: los no visibles (p. ej. traspasos entre
   * cuentas propias) no suman en ingresos, gastos ni en el periodo de los gráficos. El saldo
   * se sigue calculando con todos los movimientos (`selectedSources`).
   */
  const visible = computed(() => filters.filteredMovements.filter((m) => !m.hidden))

  const sums = computed(() => totals(visible.value))
  const balance = computed(() => balanceAt(selectedSources.value, filters.effectiveTo))
  const balanceDetail = computed(() =>
    balance.value.perSource.map((p) => ({ ...p, name: sources.sourceNames.get(p.sourceId) ?? '' })),
  )
  const months = computed(() => chartPeriod(visible.value, filters.effectiveFrom, filters.effectiveTo))
  const series = computed(() => monthlySeries(visible.value, selectedSources.value, months.value))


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
    inOrder(expenseByCategory(visible.value, categoryIdOf))
      .filter((k) => k.data > 0)
      .map(({ data, ...k }) => ({ ...k, value: data })),
  )
  /** Gasto mensual por categoría (barras apiladas). */
  const categoryMonthly = computed<CategorySeries[]>(() =>
    inOrder(monthlyExpenseByCategory(visible.value, categoryIdOf, months.value)).map(({ data, ...k }) => ({ ...k, values: data })),
  )

  const bySource = computed(() => monthlyBySource(visible.value, months.value))
  /** Series por cuenta: CSV seleccionados en el orden de la app, omitiendo las que son todo 0. */
  function accountSeries(kind: 'income' | 'expense'): AccountSeries[] {
    const out: AccountSeries[] = []
    sources.sources.forEach((s, i) => {
      if (!filters.selectedSet.has(s.id)) return
      const data = bySource.value.get(s.id)?.[kind]
      if (!data || data.every((v) => v === 0)) return
      // Los gastos se representan como salidas (negativos), sin -0
      const values = kind === 'expense' ? data.map((v) => (v === 0 ? 0 : -v)) : data
      out.push({ id: s.id, name: s.name, colorIndex: i + 1, values })
    })
    return out
  }
  const accountIncomeMonthly = computed(() => accountSeries('income'))
  const accountExpenseMonthly = computed(() => accountSeries('expense'))

  return {
    accountIncomeMonthly,
    accountExpenseMonthly,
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
