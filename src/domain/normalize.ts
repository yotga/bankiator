import type { ImportConfig, InvalidRow, Movement, NormalizeResult } from './types'
import type { ParsedRow } from './csv-parse'
import { parseAmount, parseDate } from './values'
import { round2 } from '@/utils/format'

type Draft = Omit<Movement, 'id' | 'sourceId' | 'seq'> & { line: number }

/** Comprueba que el mapeo tiene los campos obligatorios y sin columnas repetidas. */
export function mappingErrors(columns: ImportConfig['columns']): string[] {
  const errors: string[] = []
  if (columns.date === null) errors.push('Falta asignar la columna de fecha')
  if (columns.description === null) errors.push('Falta asignar la columna de descripción')
  if (columns.amount === null) errors.push('Falta asignar la columna de importe')
  const used = Object.values(columns).filter((c): c is number => c !== null)
  if (new Set(used).size !== used.length) errors.push('Una misma columna está asignada a varios campos')
  return errors
}

/**
 * Convierte filas del CSV en movimientos normalizados.
 * - Detecta el orden del archivo (ascendente/descendente) y asigna `seq` cronológico.
 * - Si no hay columna de saldo, lo calcula desde 0 acumulando importes.
 */
export function normalize(rows: ParsedRow[], config: ImportConfig): NormalizeResult {
  const { columns } = config
  if (mappingErrors(columns).length > 0) return { movements: [], invalid: [] }
  const dateCol = columns.date!
  const descCol = columns.description!
  const amountCol = columns.amount!
  const balanceCol = columns.balance

  const valid: Draft[] = []
  const invalid: InvalidRow[] = []

  for (const row of rows) {
    const needed = Math.max(dateCol, descCol, amountCol, balanceCol ?? -1)
    if (row.cells.length <= needed) {
      invalid.push({ line: row.line, reason: 'La fila tiene menos columnas de las esperadas' })
      continue
    }
    const rawDate = row.cells[dateCol]
    const date = parseDate(rawDate, config.dateFormat)
    if (!date) {
      invalid.push({ line: row.line, reason: `Fecha no válida: "${rawDate}"` })
      continue
    }
    const rawAmount = row.cells[amountCol]
    let amount = parseAmount(rawAmount, config.decimalSep, config.thousandsSep)
    if (amount === null) {
      invalid.push({ line: row.line, reason: `Importe no válido: "${rawAmount}"` })
      continue
    }
    if (config.invertSign) amount = -amount
    let balance = 0
    if (balanceCol !== null) {
      const rawBalance = row.cells[balanceCol]
      const parsed = parseAmount(rawBalance, config.decimalSep, config.thousandsSep)
      if (parsed === null) {
        invalid.push({ line: row.line, reason: `Saldo no válido: "${rawBalance}"` })
        continue
      }
      balance = parsed
    }
    valid.push({
      line: row.line,
      date,
      description: row.cells[descCol],
      amount: round2(amount) + 0,
      balance: round2(balance) + 0,
    })
  }

  // Orden del archivo: si la primera fecha es posterior a la última, está en orden descendente.
  if (valid.length > 1 && valid[0].date > valid[valid.length - 1].date) valid.reverse()
  // Orden estable por fecha (conserva el orden del archivo dentro de un mismo día).
  const ordered = valid
    .map((m, i) => ({ m, i }))
    .sort((a, b) => (a.m.date < b.m.date ? -1 : a.m.date > b.m.date ? 1 : a.i - b.i))
    .map(({ m }) => m)

  let running = 0
  const movements = ordered.map((m, seq) => {
    if (balanceCol === null) {
      running = round2(running + m.amount)
      return { seq, date: m.date, description: m.description, amount: m.amount, balance: running + 0 }
    }
    return { seq, date: m.date, description: m.description, amount: m.amount, balance: m.balance }
  })

  invalid.sort((a, b) => a.line - b.line)
  return { movements, invalid }
}
