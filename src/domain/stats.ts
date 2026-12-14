import type { IsoDate, Movement } from './types'
import { endOfMonth, round2 } from '@/utils/format'

/** Movimientos de un CSV en orden cronológico (por `seq`). */
export interface SourceMovements {
  sourceId: string
  movements: Movement[]
}

export interface Totals {
  income: number
  expense: number
  net: number
}

/** Ingresos = suma de importes > 0; gastos = suma en valor absoluto de importes < 0. */
export function totals(movements: Movement[]): Totals {
  let income = 0
  let expense = 0
  for (const m of movements) {
    if (m.amount > 0) income += m.amount
    else if (m.amount < 0) expense -= m.amount
  }
  income = round2(income)
  expense = round2(expense)
  return { income, expense, net: round2(income - expense) }
}

export interface SourceBalance {
  sourceId: string
  balance: number
  /** Fecha del movimiento del que se toma el saldo (null si no hay ninguno). */
  date: IsoDate | null
}

/** Índice del último movimiento con fecha <= `date` (los movimientos están ordenados). */
function lastIndexUpTo(movements: Movement[], date: IsoDate | null): number {
  if (date === null) return movements.length - 1
  let lo = 0
  let hi = movements.length - 1
  let found = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (movements[mid].date <= date) {
      found = mid
      lo = mid + 1
    } else hi = mid - 1
  }
  return found
}

/**
 * Saldo total en una fecha: suma, para cada CSV, del saldo de su último movimiento
 * con fecha <= `date` (o el último si `date` es null). Un CSV sin movimientos hasta
 * esa fecha aporta 0.
 */
export function balanceAt(sources: SourceMovements[], date: IsoDate | null): { total: number; perSource: SourceBalance[] } {
  const perSource = sources.map(({ sourceId, movements }) => {
    const idx = lastIndexUpTo(movements, date)
    return idx < 0 ? { sourceId, balance: 0, date: null } : { sourceId, balance: movements[idx].balance, date: movements[idx].date }
  })
  return { total: round2(perSource.reduce((s, p) => s + p.balance, 0)), perSource }
}

/** Lista de meses `YYYY-MM` entre dos fechas (inclusive). */
export function monthRange(from: IsoDate, to: IsoDate): string[] {
  const months: string[] = []
  let [y, m] = from.slice(0, 7).split('-').map(Number)
  const [ty, tm] = to.slice(0, 7).split('-').map(Number)
  while (y < ty || (y === ty && m <= tm)) {
    months.push(`${y}-${String(m).padStart(2, '0')}`)
    m++
    if (m > 12) {
      m = 1
      y++
    }
  }
  return months
}

export interface MonthlyPoint {
  month: string
  income: number
  expense: number
  net: number
  balance: number
}

/**
 * Periodo de los gráficos: meses del rango de fechas si está fijado; si falta algún
 * extremo, se toma del primer/último movimiento filtrado.
 */
export function chartPeriod(filtered: Movement[], from: IsoDate | null, to: IsoDate | null): string[] {
  const start = from ?? filtered[0]?.date ?? null
  const end = to ?? filtered[filtered.length - 1]?.date ?? null
  if (!start || !end || start > end) return []
  return monthRange(start, end)
}

/**
 * Series mensuales. `filtered` (ordenado por fecha) alimenta ingresos/gastos;
 * el saldo de fin de mes usa todos los movimientos de los CSV seleccionados.
 */
export function monthlySeries(filtered: Movement[], sources: SourceMovements[], months: string[]): MonthlyPoint[] {
  const byMonth = new Map<string, { income: number; expense: number }>(months.map((mo) => [mo, { income: 0, expense: 0 }]))
  for (const m of filtered) {
    const bucket = byMonth.get(m.date.slice(0, 7))
    if (!bucket) continue
    if (m.amount > 0) bucket.income += m.amount
    else bucket.expense -= m.amount
  }
  // Saldo a fin de mes: un puntero por CSV que avanza mes a mes (O(n + meses × CSVs)).
  const pointers = sources.map(() => -1)
  return months.map((month) => {
    const limit = endOfMonth(month)
    let balance = 0
    sources.forEach(({ movements }, i) => {
      let p = pointers[i]
      while (p + 1 < movements.length && movements[p + 1].date <= limit) p++
      pointers[i] = p
      if (p >= 0) balance += movements[p].balance
    })
    const { income, expense } = byMonth.get(month)!
    return { month, income: round2(income), expense: round2(expense), net: round2(income - expense), balance: round2(balance) }
  })
}

/** Categoría de un movimiento: id o `null` (Desconocida). */
export type CategoryIdOf = (m: Movement) => string | null

/**
 * Gasto por categoría: suma en valor absoluto de los importes negativos.
 * Los importes positivos no cuentan; las categorías sin gasto no aparecen.
 */
export function expenseByCategory(movements: Movement[], categoryIdOf: CategoryIdOf): Map<string | null, number> {
  const sums = new Map<string | null, number>()
  for (const m of movements) {
    if (m.amount >= 0) continue
    const id = categoryIdOf(m)
    sums.set(id, (sums.get(id) ?? 0) - m.amount)
  }
  for (const [id, v] of sums) sums.set(id, round2(v))
  return sums
}

/**
 * Gasto mensual por categoría: para cada categoría con gasto en el periodo, un array
 * alineado con `months` (0 si no hubo gasto ese mes).
 */
export function monthlyExpenseByCategory(movements: Movement[], categoryIdOf: CategoryIdOf, months: string[]): Map<string | null, number[]> {
  const index = new Map(months.map((mo, i) => [mo, i]))
  const out = new Map<string | null, number[]>()
  for (const m of movements) {
    if (m.amount >= 0) continue
    const i = index.get(m.date.slice(0, 7))
    if (i === undefined) continue
    const id = categoryIdOf(m)
    let values = out.get(id)
    if (!values) out.set(id, (values = new Array(months.length).fill(0)))
    values[i] -= m.amount
  }
  for (const values of out.values()) values.forEach((v, i) => (values[i] = round2(v)))
  return out
}

/** Ingresos y gastos (en valor absoluto) de un CSV, alineados con los meses del periodo. */
export interface SourceMonthly {
  income: number[]
  expense: number[]
}

/**
 * Ingresos y gastos mensuales por CSV: para cada CSV con algún movimiento en el periodo,
 * arrays alineados con `months` (0 si no hubo importe ese mes). Fuera del periodo se ignora.
 */
export function monthlyBySource(movements: Movement[], months: string[]): Map<string, SourceMonthly> {
  const index = new Map(months.map((mo, i) => [mo, i]))
  const out = new Map<string, SourceMonthly>()
  for (const m of movements) {
    if (m.amount === 0) continue
    const i = index.get(m.date.slice(0, 7))
    if (i === undefined) continue
    let s = out.get(m.sourceId)
    if (!s) out.set(m.sourceId, (s = { income: new Array(months.length).fill(0), expense: new Array(months.length).fill(0) }))
    if (m.amount > 0) s.income[i] += m.amount
    else s.expense[i] -= m.amount
  }
  for (const s of out.values()) {
    s.income.forEach((v, i) => (s.income[i] = round2(v)))
    s.expense.forEach((v, i) => (s.expense[i] = round2(v)))
  }
  return out
}
