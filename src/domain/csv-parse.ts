import Papa from 'papaparse'
import type { Encoding } from './types'

export interface ParsedRow {
  /** Número de línea en el archivo original (1-based). */
  line: number
  cells: string[]
}

export interface ParsedTable {
  header: string[] | null
  rows: ParsedRow[]
  /**
   * Solo hojas de Excel: por columna, si todas sus celdas no vacías de las filas de
   * datos eran numéricas en el libro (y hay al menos una).
   */
  numericColumns?: boolean[]
}

export interface ParseOptions {
  delimiter: string
  skipRows: number
  hasHeader: boolean
}

/** Detecta la codificación: UTF-8 si es válido, si no Windows-1252. */
export function detectEncoding(buffer: ArrayBuffer): Encoding {
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(buffer)
    return 'utf-8'
  } catch {
    return 'windows-1252'
  }
}

/** Decodifica el archivo y elimina el BOM. */
export function decode(buffer: ArrayBuffer, encoding: Encoding): string {
  const text = new TextDecoder(encoding).decode(buffer)
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
}

/** Heurística: el contenido parece texto (no binario). */
export function looksLikeText(text: string): boolean {
  if (!text.trim()) return false
  const sample = text.slice(0, 4000)
  let control = 0
  for (let i = 0; i < sample.length; i++) {
    const c = sample.charCodeAt(i)
    if (c === 0 || (c < 32 && c !== 9 && c !== 10 && c !== 13)) control++
  }
  return control / sample.length < 0.01
}

export function splitLines(text: string): string[] {
  return text.split(/\r\n|\n|\r/)
}

function isEmptyRow(cells: string[]): boolean {
  return cells.every((c) => c.trim() === '')
}

/** Parsea el texto aplicando delimitador, filas a ignorar y cabecera. */
export function parseTable(text: string, opts: ParseOptions): ParsedTable {
  const lines = splitLines(text)
  const skip = Math.max(0, Math.min(opts.skipRows, lines.length))
  const body = lines.slice(skip).join('\n')
  const result = Papa.parse<string[]>(body, {
    delimiter: opts.delimiter,
    skipEmptyLines: false,
    header: false,
  })
  const rows: ParsedRow[] = []
  result.data.forEach((cells, index) => {
    if (!Array.isArray(cells) || isEmptyRow(cells)) return
    rows.push({ line: skip + index + 1, cells: cells.map((c) => (c ?? '').trim()) })
  })
  if (opts.hasHeader && rows.length > 0) {
    const [first, ...rest] = rows
    return { header: first.cells, rows: rest }
  }
  return { header: null, rows }
}

/** Nombre de columna para mostrar: cabecera si existe, si no "Columna N". */
export function columnLabels(table: ParsedTable): string[] {
  const count = Math.max(table.header?.length ?? 0, ...table.rows.slice(0, 50).map((r) => r.cells.length), 0)
  return Array.from({ length: count }, (_, i) => {
    const h = table.header?.[i]?.trim()
    return h ? h : `Columna ${i + 1}`
  })
}
