import { describe, it, expect } from 'vitest'
import { findTransferPairs } from '@/domain/transfers'
import type { Movement } from '@/domain/types'

let n = 0
const mv = (sourceId: string, date: string, amount: number, extra: Partial<Movement> = {}): Movement => ({
  id: `${sourceId}:${n}`,
  sourceId,
  seq: n++,
  date,
  description: `${sourceId} ${date} ${amount}`,
  amount,
  balance: 0,
  ...extra,
})
/** Ordena cronológicamente como la lista unificada. */
const sorted = (ms: Movement[]) => [...ms].sort((a, b) => a.date.localeCompare(b.date))
const ids = (pairs: ReturnType<typeof findTransferPairs>) => pairs.map((p) => [p.out.id, p.in.id, p.days])

describe('detección de pares de transferencia', () => {
  it('mismo día', () => {
    const out = mv('nomina', '2024-03-02', -500)
    const inn = mv('ahorro', '2024-03-02', 500)
    expect(ids(findTransferPairs([out, inn]))).toEqual([[out.id, inn.id, 0]])
  })

  it('cinco días de diferencia (inclusivo)', () => {
    const out = mv('nomina', '2024-03-02', -500)
    const inn = mv('ahorro', '2024-03-07', 500)
    expect(ids(findTransferPairs([out, inn]))).toEqual([[out.id, inn.id, 5]])
  })

  it('el ingreso puede ser anterior al gasto', () => {
    const inn = mv('ahorro', '2024-02-28', 500)
    const out = mv('nomina', '2024-03-02', -500)
    expect(ids(findTransferPairs([inn, out]))).toEqual([[out.id, inn.id, 3]])
  })

  it('más de cinco días: no forman par', () => {
    expect(findTransferPairs([mv('nomina', '2024-03-02', -500), mv('ahorro', '2024-03-08', 500)])).toEqual([])
  })

  it('mismo CSV: no forman par', () => {
    expect(findTransferPairs([mv('nomina', '2024-03-02', -500), mv('nomina', '2024-03-02', 500)])).toEqual([])
  })

  it('importes distintos: no forman par', () => {
    expect(findTransferPairs([mv('nomina', '2024-03-02', -500), mv('ahorro', '2024-03-02', 500.01)])).toEqual([])
  })

  it('mismo signo: no forman par', () => {
    expect(findTransferPairs([mv('nomina', '2024-03-02', -500), mv('ahorro', '2024-03-02', -500)])).toEqual([])
    expect(findTransferPairs([mv('nomina', '2024-03-02', 500), mv('ahorro', '2024-03-02', 500)])).toEqual([])
  })

  it('importe 0: no forma par', () => {
    expect(findTransferPairs([mv('nomina', '2024-03-02', 0), mv('ahorro', '2024-03-02', -0)])).toEqual([])
  })

  it('usa la fecha efectiva (editada)', () => {
    const out = mv('nomina', '2024-03-02', -500)
    const inn = mv('ahorro', '2024-03-03', 500, { originalDate: '2024-03-20' })
    expect(ids(findTransferPairs([out, inn]))).toEqual([[out.id, inn.id, 1]])
  })

  it('compara al céntimo sin errores de coma flotante', () => {
    const out = mv('nomina', '2024-03-02', -(0.1 + 0.2))
    const inn = mv('ahorro', '2024-03-02', 0.3)
    expect(ids(findTransferPairs([out, inn]))).toEqual([[out.id, inn.id, 0]])
  })

  it('cruce de meses y años', () => {
    const out = mv('nomina', '2023-12-29', -500)
    const inn = mv('ahorro', '2024-01-03', 500)
    expect(ids(findTransferPairs([out, inn]))).toEqual([[out.id, inn.id, 5]])
  })

  it('incluye movimientos no visibles', () => {
    const out = mv('nomina', '2024-03-02', -500, { hidden: true })
    const inn = mv('ahorro', '2024-03-02', 500)
    expect(findTransferPairs([out, inn])).toHaveLength(1)
  })
})

describe('elección entre varios candidatos', () => {
  it('candidato más cercano', () => {
    const out = mv('nomina', '2024-03-02', -500)
    const near = mv('ahorro', '2024-03-03', 500)
    const far = mv('ahorro', '2024-03-06', 500)
    expect(ids(findTransferPairs(sorted([out, far, near])))).toEqual([[out.id, near.id, 1]])
  })

  it('dos transferencias iguales', () => {
    const o1 = mv('nomina', '2024-03-02', -500)
    const o2 = mv('nomina', '2024-03-04', -500)
    const i1 = mv('ahorro', '2024-03-02', 500)
    const i2 = mv('ahorro', '2024-03-04', 500)
    expect(ids(findTransferPairs(sorted([o1, o2, i1, i2])))).toEqual([
      [o2.id, i2.id, 0],
      [o1.id, i1.id, 0],
    ])
  })

  it('ningún movimiento se repite', () => {
    const out = mv('nomina', '2024-03-02', -500)
    const a = mv('ahorro', '2024-03-02', 500)
    const b = mv('tarjeta', '2024-03-02', 500)
    const pairs = findTransferPairs([out, a, b])
    expect(pairs).toHaveLength(1)
    expect(pairs[0].in.id).toBe(a.id)
  })

  it('resultado estable y ordenado por fecha del gasto descendente', () => {
    const list = sorted([
      mv('nomina', '2024-01-10', -100),
      mv('ahorro', '2024-01-12', 100),
      mv('nomina', '2024-03-02', -500),
      mv('ahorro', '2024-03-02', 500),
      mv('tarjeta', '2024-02-15', 75.5),
      mv('nomina', '2024-02-14', -75.5),
    ])
    const first = ids(findTransferPairs(list))
    expect(first.map(([out]) => list.find((m) => m.id === out)!.date)).toEqual(['2024-03-02', '2024-02-14', '2024-01-10'])
    expect(ids(findTransferPairs(list))).toEqual(first)
  })
})
