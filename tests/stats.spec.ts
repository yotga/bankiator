import { describe, it, expect } from 'vitest'
import { totals, balanceAt, monthlySeries, chartPeriod, monthRange, expenseByCategory, monthlyExpenseByCategory, monthlyBySource, type SourceMovements } from '@/domain/stats'
import type { Movement } from '@/domain/types'

let n = 0
const mv = (sourceId: string, date: string, amount: number, balance = 0): Movement => ({
  id: `${sourceId}:${n}`,
  sourceId,
  seq: n++,
  date,
  description: 'x',
  amount,
  balance,
})

describe('7.1 totales y saldo', () => {
  it('suma de ingresos', () => {
    expect(totals([mv('a', '2024-01-01', 1500), mv('a', '2024-01-02', -200), mv('a', '2024-01-03', 300)]).income).toBe(1800)
  })
  it('suma de gastos en valor absoluto', () => {
    expect(totals([mv('a', '2024-01-01', 1500), mv('a', '2024-01-02', -200), mv('a', '2024-01-03', -50.5)]).expense).toBe(250.5)
  })
  it('evita errores de coma flotante', () => {
    expect(totals([mv('a', '2024-01-01', 0.1), mv('a', '2024-01-01', 0.2)]).income).toBe(0.3)
  })

  const A: SourceMovements = { sourceId: 'A', movements: [mv('A', '2024-01-10', 0, 500), mv('A', '2024-03-31', 0, 800), mv('A', '2024-03-31', 0, 820), mv('A', '2024-05-01', 0, 1000)] }
  const B: SourceMovements = { sourceId: 'B', movements: [mv('B', '2024-02-01', 0, 2500)] }

  it('dos cuentas: suma del último saldo de cada una', () => {
    expect(balanceAt([A, B], null).total).toBe(3500)
  })
  it('con fecha hasta: último movimiento <= fecha (desempate por orden cronológico)', () => {
    const r = balanceAt([A], '2024-03-31')
    expect(r.total).toBe(820)
    expect(r.perSource[0].date).toBe('2024-03-31')
  })
  it('CSV sin movimientos hasta la fecha aporta 0', () => {
    const r = balanceAt([A, B], '2024-01-31')
    expect(r.total).toBe(500)
    expect(r.perSource[1]).toEqual({ sourceId: 'B', balance: 0, date: null })
  })
  it('sin CSV seleccionados el saldo es 0', () => {
    expect(balanceAt([], null).total).toBe(0)
  })
})

describe('7.2 series mensuales', () => {
  it('meses del rango', () => {
    expect(monthRange('2023-11-15', '2024-02-01')).toEqual(['2023-11', '2023-12', '2024-01', '2024-02'])
    expect(chartPeriod([], null, null)).toEqual([])
    expect(chartPeriod([mv('a', '2024-01-05', 1), mv('a', '2024-03-02', 1)], null, null)).toEqual(['2024-01', '2024-02', '2024-03'])
    expect(chartPeriod([mv('a', '2024-01-05', 1)], null, '2024-02-10')).toEqual(['2024-01', '2024-02'])
    expect(chartPeriod([], '2024-01-01', '2024-03-31')).toEqual(['2024-01', '2024-02', '2024-03'])
  })

  it('mes sin movimientos con 0, ingresos, gastos y diferencia', () => {
    const filtered = [mv('a', '2024-01-02', 1000), mv('a', '2024-01-15', 200), mv('a', '2024-01-20', -300), mv('a', '2024-01-21', -100), mv('a', '2024-03-01', 1000), mv('a', '2024-03-05', -1300)]
    const months = chartPeriod(filtered, null, null)
    const s = monthlySeries(filtered, [], months)
    expect(s.map((p) => p.month)).toEqual(['2024-01', '2024-02', '2024-03'])
    expect(s[0]).toMatchObject({ income: 1200, expense: 400, net: 800 })
    expect(s[1]).toMatchObject({ income: 0, expense: 0, net: 0 })
    expect(s[2]).toMatchObject({ income: 1000, expense: 1300, net: -300 })
  })

  it('saldo a fin de mes', () => {
    const A: SourceMovements = { sourceId: 'A', movements: [mv('A', '2024-01-05', 0, 700), mv('A', '2024-01-31', 0, 900), mv('A', '2024-02-15', 0, 950)] }
    const B: SourceMovements = { sourceId: 'B', movements: [mv('B', '2024-01-20', 0, 100), mv('B', '2024-03-01', 0, 50)] }
    const s = monthlySeries([], [A, B], ['2023-12', '2024-01', '2024-02', '2024-03'])
    expect(s.map((p) => p.balance)).toEqual([0, 1000, 1050, 1000])
  })
})

describe('6.1 gastos por categoría', () => {
  const cat = new Map<string, string | null>()
  const withCat = (date: string, amount: number, category: string | null) => {
    const m = mv('a', date, amount)
    cat.set(m.id, category)
    return m
  }
  const categoryIdOf = (m: Movement) => cat.get(m.id) ?? null

  it('suma por categoría solo los importes negativos, en valor absoluto', () => {
    const ms = [withCat('2024-01-01', -50, 'merca'), withCat('2024-01-02', -30, 'merca'), withCat('2024-01-03', 10, 'merca'), withCat('2024-01-04', -200, 'seg')]
    const sums = expenseByCategory(ms, categoryIdOf)
    expect(sums.get('merca')).toBe(80)
    expect(sums.get('seg')).toBe(200)
  })
  it('incluye Desconocida (null) y omite categorías sin gasto', () => {
    const ms = [withCat('2024-01-01', -12.5, null), withCat('2024-01-02', 100, 'ingresos')]
    const sums = expenseByCategory(ms, categoryIdOf)
    expect(sums.get(null)).toBe(12.5)
    expect(sums.has('ingresos')).toBe(false)
  })
  it('la suma de todas las categorías coincide con los gastos totales', () => {
    const ms = [withCat('2024-01-01', -0.1, 'a'), withCat('2024-01-02', -0.2, null), withCat('2024-01-03', -99.99, 'b'), withCat('2024-01-04', 500, 'a')]
    const sum = [...expenseByCategory(ms, categoryIdOf).values()].reduce((s, v) => s + v, 0)
    expect(Math.round(sum * 100) / 100).toBe(totals(ms).expense)
  })
  it('secciones de un mes y meses sin gasto a 0', () => {
    const ms = [withCat('2024-03-01', -100, 'merca'), withCat('2024-03-05', -40, 'net'), withCat('2024-03-09', -25, null), withCat('2024-01-09', 30, 'merca')]
    const months = ['2024-01', '2024-02', '2024-03']
    const series = monthlyExpenseByCategory(ms, categoryIdOf, months)
    expect(series.get('merca')).toEqual([0, 0, 100])
    expect(series.get('net')).toEqual([0, 0, 40])
    expect(series.get(null)).toEqual([0, 0, 25])
    const total = [...series.values()].reduce((s, v) => s + v[2], 0)
    expect(total).toBe(165)
  })
})

describe('1.1 ingresos y gastos mensuales por cuenta', () => {
  const months = ['2024-03', '2024-04']
  it('secciones de un mes con dos cuentas', () => {
    const ms = [mv('A', '2024-03-01', 1000), mv('A', '2024-03-02', 200), mv('B', '2024-03-03', 300), mv('A', '2024-03-04', -300), mv('A', '2024-03-05', -100), mv('B', '2024-03-06', -50)]
    const r = monthlyBySource(ms, months)
    expect(r.get('A')).toEqual({ income: [1200, 0], expense: [400, 0] })
    expect(r.get('B')).toEqual({ income: [300, 0], expense: [50, 0] })
  })
  it('cuenta sin ingresos en un mes a 0 y movimientos fuera del periodo ignorados', () => {
    const ms = [mv('A', '2024-02-01', 999), mv('A', '2024-04-01', 10), mv('B', '2024-04-02', -5), mv('B', '2024-05-01', 7)]
    const r = monthlyBySource(ms, months)
    expect(r.get('A')).toEqual({ income: [0, 10], expense: [0, 0] })
    expect(r.get('B')).toEqual({ income: [0, 0], expense: [0, 5] })
  })
  it('la suma por mes coincide con monthlySeries con importes decimales', () => {
    const ms = [mv('A', '2024-03-01', 0.1), mv('B', '2024-03-02', 0.2), mv('A', '2024-03-03', -0.1), mv('B', '2024-03-04', -0.2), mv('C', '2024-04-01', -99.99), mv('A', '2024-04-02', 33.33)]
    const r = [...monthlyBySource(ms, months).values()]
    const series = monthlySeries(ms, [], months)
    months.forEach((_, i) => {
      expect(Math.round(r.reduce((s, x) => s + x.income[i], 0) * 100) / 100).toBe(series[i].income)
      expect(Math.round(r.reduce((s, x) => s + x.expense[i], 0) * 100) / 100).toBe(series[i].expense)
    })
  })
})
