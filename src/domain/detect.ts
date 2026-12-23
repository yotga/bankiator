import Papa from 'papaparse'
import { DATE_FORMATS, type ColumnMapping, type DateFormat, type DecimalSeparator, type ThousandsSeparator } from './types'
import { splitLines, type ParsedTable } from './csv-parse'
import { isWellFormedAmount, parseAmount, parseDate } from './values'
import { normalizeText } from '@/utils/format'

const DELIMITERS = [';', ',', '\t', '|']
const SAMPLE_LINES = 60

function countColumns(line: string, delimiter: string): number {
  const parsed = Papa.parse<string[]>(line, { delimiter, header: false })
  return parsed.data[0]?.length ?? 0
}

function mode(values: number[]): { value: number; count: number } {
  const counts = new Map<number, number>()
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1)
  let best = { value: 0, count: 0 }
  for (const [value, count] of counts) if (count > best.count || (count === best.count && value > best.value)) best = { value, count }
  return best
}

export interface LayoutGuess {
  delimiter: string
  skipRows: number
}

/**
 * Detecta delimitador y número de filas iniciales a ignorar (preámbulo del banco):
 * el delimitador que produce un número de columnas > 1 más consistente, y como filas
 * a ignorar las líneas previas a la primera con ese número de columnas.
 */
export function detectLayout(text: string): LayoutGuess {
  const lines = splitLines(text).slice(0, SAMPLE_LINES)
  const nonEmpty = lines.map((l, i) => ({ l, i })).filter(({ l }) => l.trim() !== '')
  let best: { delimiter: string; score: number; columns: number } = { delimiter: ',', score: -1, columns: 1 }
  for (const delimiter of DELIMITERS) {
    const counts = nonEmpty.map(({ l }) => countColumns(l, delimiter))
    const m = mode(counts)
    if (m.value < 2) continue
    const score = m.count * 1000 + m.value
    if (score > best.score) best = { delimiter, score, columns: m.value }
  }
  const counts = lines.map((l) => (l.trim() === '' ? 0 : countColumns(l, best.delimiter)))
  return { delimiter: best.delimiter, skipRows: firstRowWithColumns(counts, best.columns, 'exact') }
}

/**
 * Índice de la primera fila con el número de columnas indicado (`exact`) o
 * con al menos ese número (`atLeast`). Las filas vacías tienen 0 columnas.
 * Devuelve 0 si ninguna fila lo cumple.
 */
function firstRowWithColumns(counts: number[], columns: number, match: 'exact' | 'atLeast'): number {
  const i = counts.findIndex((c) => c > 0 && (match === 'exact' ? c === columns : c >= columns))
  return Math.max(0, i)
}

/**
 * Filas a ignorar en una hoja de cálculo (preámbulo del banco): las filas previas a
 * la primera que tiene al menos el número de celdas no vacías más frecuente (> 1)
 * entre las primeras filas. Se usa `al menos` porque la cabecera suele estar
 * completa aunque algunas filas de datos tengan celdas vacías.
 */
export function detectSheetSkipRows(rows: string[][]): number {
  const counts = rows.slice(0, SAMPLE_LINES).map((r) => r.filter((c) => c.trim() !== '').length)
  const m = mode(counts.filter((c) => c > 0))
  if (m.value < 2) return 0
  return firstRowWithColumns(counts, m.value, 'atLeast')
}

function rowHasDate(cells: string[]): boolean {
  return cells.some((c) => DATE_FORMATS.some((f) => parseDate(c, f) !== null))
}

/** Hay cabecera si la primera fila no contiene fechas y la siguiente sí. */
export function detectHeader(firstRow: string[] | undefined, secondRow: string[] | undefined): boolean {
  if (!firstRow) return true
  if (!secondRow) return !rowHasDate(firstRow)
  return !rowHasDate(firstRow) && rowHasDate(secondRow)
}

export function detectDateFormat(values: string[]): DateFormat | null {
  const sample = values.filter((v) => v.trim() !== '')
  if (sample.length === 0) return null
  return DATE_FORMATS.find((f) => sample.every((v) => parseDate(v, f) !== null)) ?? null
}

const NUMBER_FORMATS: { decimalSep: DecimalSeparator; thousandsSep: ThousandsSeparator }[] = [
  { decimalSep: ',', thousandsSep: '.' },
  { decimalSep: '.', thousandsSep: ',' },
  { decimalSep: ',', thousandsSep: ' ' },
  { decimalSep: '.', thousandsSep: ' ' },
  { decimalSep: ',', thousandsSep: '' },
  { decimalSep: '.', thousandsSep: '' },
]

export function detectNumberFormat(values: string[]): { decimalSep: DecimalSeparator; thousandsSep: ThousandsSeparator } {
  const sample = values.filter((v) => v.trim() !== '')
  let best = { format: NUMBER_FORMATS[0], score: -1 }
  for (const format of NUMBER_FORMATS) {
    const score = sample.filter((v) => isWellFormedAmount(v, format.decimalSep, format.thousandsSep)).length
    if (score > best.score) best = { format, score }
  }
  return { ...best.format }
}

const HEADER_HINTS: Record<keyof ColumnMapping, RegExp[]> = {
  date: [/^fecha$/, /^f\.? ?operacion$/, /^fecha (de )?operacion$/, /^fecha contable$/, /^date$/, /^fecha valor$/, /^f\.? ?valor$/, /fecha/, /date/],
  description: [/^concepto$/, /^descripcion$/, /^description$/, /^movimiento$/, /^detalle$/, /^concepto/, /descrip/, /concept/, /detalle/, /observaciones/],
  amount: [/^importe$/, /^cantidad$/, /^amount$/, /^importe/, /importe/, /amount/, /cantidad/],
  balance: [/^saldo$/, /^balance$/, /^saldo/, /saldo/, /balance/],
}

/** Propone el mapeo a partir de la cabecera y, si falta, del contenido. */
export function suggestMapping(table: ParsedTable): ColumnMapping {
  const mapping: ColumnMapping = { date: null, description: null, amount: null, balance: null }
  const used = new Set<number>()
  const header = table.header?.map((h) => normalizeText(h.trim())) ?? []
  const fields: (keyof ColumnMapping)[] = ['date', 'balance', 'amount', 'description']
  if (header.length > 0) {
    for (const field of fields) {
      for (const hint of HEADER_HINTS[field]) {
        const idx = header.findIndex((h, i) => !used.has(i) && hint.test(h))
        if (idx >= 0) {
          mapping[field] = idx
          used.add(idx)
          break
        }
      }
    }
  }
  // Respaldo por contenido
  const rows = table.rows.slice(0, 50)
  const colCount = Math.max(0, ...rows.map((r) => r.cells.length))
  const column = (i: number) => rows.map((r) => r.cells[i] ?? '').filter((v) => v !== '')
  if (mapping.date === null) {
    for (let i = 0; i < colCount; i++) {
      if (!used.has(i) && detectDateFormat(column(i))) {
        mapping.date = i
        used.add(i)
        break
      }
    }
  }
  const numericCols: number[] = []
  for (let i = 0; i < colCount; i++) {
    if (used.has(i)) continue
    const values = column(i)
    if (values.length === 0) continue
    const fmt = detectNumberFormat(values)
    if (values.every((v) => parseAmount(v, fmt.decimalSep, fmt.thousandsSep) !== null)) numericCols.push(i)
  }
  if (mapping.amount === null && numericCols.length > 0) {
    const i = numericCols.shift()!
    mapping.amount = i
    used.add(i)
  }
  if (mapping.description === null) {
    let bestCol = -1
    let bestLen = 0
    for (let i = 0; i < colCount; i++) {
      if (used.has(i) || numericCols.includes(i)) continue
      const avg = column(i).reduce((s, v) => s + v.length, 0) / Math.max(1, column(i).length)
      if (avg > bestLen) {
        bestLen = avg
        bestCol = i
      }
    }
    if (bestCol >= 0) {
      mapping.description = bestCol
      used.add(bestCol)
    }
  }
  return mapping
}
