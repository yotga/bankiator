import { describe, it, expect } from 'vitest'
import {
  formatAmount,
  formatCount,
  formatDate,
  formatMonth,
  parseDisplayDate,
  endOfMonth,
  normalizeText,
  round2,
} from '@/utils/format'

describe('formatAmount (spec app-shell)', () => {
  it('importe con miles', () => {
    expect(formatAmount(-1234567.5)).toBe('-1.234.567,50 €')
  })
  it('importe de cuatro cifras', () => {
    expect(formatAmount(1234)).toBe('1.234,00 €')
  })
  it('valores pequeños y cero', () => {
    expect(formatAmount(0)).toBe('0,00 €')
    expect(formatAmount(-0.004)).toBe('0,00 €')
    expect(formatAmount(12.3)).toBe('12,30 €')
    expect(formatAmount(-45.9)).toBe('-45,90 €')
  })
  it('redondea coma flotante', () => {
    expect(formatAmount(0.1 + 0.2)).toBe('0,30 €')
    expect(round2(1.005)).toBe(1.01)
  })
})

describe('formatCount', () => {
  it('agrupa miles también con 4 cifras', () => {
    expect(formatCount(2000)).toBe('2.000')
    expect(formatCount(999)).toBe('999')
    expect(formatCount(1234567)).toBe('1.234.567')
    expect(formatCount(-12000)).toBe('-12.000')
  })
})

describe('fechas', () => {
  it('formatDate', () => {
    expect(formatDate('2024-03-05')).toBe('05-03-2024')
  })
  it('formatMonth', () => {
    expect(formatMonth('2024-03')).toBe('03-2024')
  })
  it('parseDisplayDate', () => {
    expect(parseDisplayDate('05-03-2024')).toBe('2024-03-05')
    expect(parseDisplayDate('5/3/2024')).toBe('2024-03-05')
    expect(parseDisplayDate('31-02-2024')).toBeNull()
    expect(parseDisplayDate('2024-03-05')).toBeNull()
    expect(parseDisplayDate('')).toBeNull()
  })
  it('endOfMonth', () => {
    expect(endOfMonth('2024-02')).toBe('2024-02-29')
    expect(endOfMonth('2023-02')).toBe('2023-02-28')
    expect(endOfMonth('2024-12')).toBe('2024-12-31')
  })
})

describe('normalizeText', () => {
  it('quita acentos y mayúsculas', () => {
    expect(normalizeText('MERCADONA Café')).toBe('mercadona cafe')
  })
})
