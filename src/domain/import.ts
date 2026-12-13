import type { ImportConfig, NormalizeResult } from './types'
import { decode, detectEncoding, parseTable, type ParsedTable } from './csv-parse'
import { detectDateFormat, detectHeader, detectLayout, detectNumberFormat, suggestMapping } from './detect'
import { normalize } from './normalize'

/** Lee el archivo según la configuración y devuelve la tabla parseada. */
export function readTable(raw: ArrayBuffer, config: Pick<ImportConfig, 'encoding' | 'delimiter' | 'skipRows' | 'hasHeader'>): ParsedTable {
  return parseTable(decode(raw, config.encoding), config)
}

/** Pipeline completo: bytes + configuración → movimientos normalizados. */
export function processSource(raw: ArrayBuffer, config: ImportConfig): NormalizeResult {
  return normalize(readTable(raw, config).rows, config)
}

/** Propone una configuración completa para un archivo. */
export function suggestConfig(raw: ArrayBuffer): ImportConfig {
  const encoding = detectEncoding(raw)
  const text = decode(raw, encoding)
  const { delimiter, skipRows } = detectLayout(text)
  const probe = parseTable(text, { delimiter, skipRows, hasHeader: false })
  const hasHeader = detectHeader(probe.rows[0]?.cells, probe.rows[1]?.cells)
  const table = parseTable(text, { delimiter, skipRows, hasHeader })
  const columns = suggestMapping(table)
  return { encoding, delimiter, skipRows, hasHeader, columns, invertSign: false, ...suggestFormats(table, columns) }
}

/** Propone formato numérico y de fecha a partir de las columnas mapeadas. */
export function suggestFormats(table: ParsedTable, columns: ImportConfig['columns']): Pick<ImportConfig, 'decimalSep' | 'thousandsSep' | 'dateFormat'> {
  const rows = table.rows.slice(0, 200)
  const pick = (i: number | null) => (i === null ? [] : rows.map((r) => r.cells[i] ?? ''))
  const numbers = [...pick(columns.amount), ...pick(columns.balance)]
  const { decimalSep, thousandsSep } = detectNumberFormat(numbers)
  const dateFormat = detectDateFormat(pick(columns.date)) ?? 'dd/mm/aaaa'
  return { decimalSep, thousandsSep, dateFormat }
}

/** SHA-256 en hexadecimal del contenido del archivo. */
export async function hashContent(raw: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', raw)
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}
