import type { ImportConfig, NormalizeResult } from './types'
import { decode, detectEncoding, parseTable, type ParsedRow, type ParsedTable } from './csv-parse'
import { detectDateFormat, detectHeader, detectLayout, detectNumberFormat, detectSheetSkipRows, suggestMapping } from './detect'
import { normalize } from './normalize'
import { suggestSheet, type Workbook, type WorkbookSheet } from './xlsx'

type LayoutConfig = Pick<ImportConfig, 'fileType' | 'sheet' | 'encoding' | 'delimiter' | 'skipRows' | 'hasHeader'>

/** Valores fijos que se guardan en una fuente `xlsx` para los campos que solo usa CSV. */
const XLSX_TEXT_DEFAULTS = { encoding: 'utf-8', delimiter: ',' } as const

/** Construye la tabla de una hoja aplicando filas a ignorar y cabecera. El número de línea es el de la fila de la hoja. */
export function sheetTable(sheet: WorkbookSheet, opts: Pick<ImportConfig, 'skipRows' | 'hasHeader'>): ParsedTable {
  const skip = Math.max(0, Math.min(opts.skipRows, sheet.rows.length))
  const rows: (ParsedRow & { numeric: boolean[] })[] = []
  for (let i = skip; i < sheet.rows.length; i++) {
    const cells = sheet.rows[i]
    if (cells.every((c) => c.trim() === '')) continue
    rows.push({ line: i + 1, cells, numeric: sheet.numeric[i] ?? [] })
  }
  let header: string[] | null = null
  if (opts.hasHeader && rows.length > 0) header = rows.shift()!.cells
  const width = Math.max(0, ...sheet.rows.map((r) => r.length))
  const numericColumns = Array.from({ length: width }, (_, c) => {
    const filled = rows.filter((r) => (r.cells[c] ?? '') !== '')
    return filled.length > 0 && filled.every((r) => r.numeric[c])
  })
  return { header, rows: rows.map(({ line, cells }) => ({ line, cells })), numericColumns }
}

/** Lee el archivo según la configuración y devuelve la tabla parseada. */
export function readTable(raw: ArrayBuffer, config: LayoutConfig, workbook?: Workbook): ParsedTable {
  if (config.fileType === 'xlsx') {
    const sheet = workbook?.sheets.find((s) => s.name === config.sheet)
    return sheet ? sheetTable(sheet, config) : { header: null, rows: [] }
  }
  return parseTable(decode(raw, config.encoding), config)
}

/** Pipeline completo: bytes (y libro ya leído, si es `xlsx`) + configuración → movimientos normalizados. */
export function processSource(raw: ArrayBuffer, config: ImportConfig, workbook?: Workbook): NormalizeResult {
  return normalize(readTable(raw, config, workbook).rows, config)
}

/** Propone una configuración completa para un archivo. Para un `.xlsx` hay que pasar el libro ya leído. */
export function suggestConfig(raw: ArrayBuffer, workbook?: Workbook): ImportConfig {
  if (workbook) return suggestSheetConfig(workbook, suggestSheet(workbook) ?? workbook.sheets[0]?.name ?? '')
  const encoding = detectEncoding(raw)
  const text = decode(raw, encoding)
  const { delimiter, skipRows } = detectLayout(text)
  const probe = parseTable(text, { delimiter, skipRows, hasHeader: false })
  const hasHeader = detectHeader(probe.rows[0]?.cells, probe.rows[1]?.cells)
  const table = parseTable(text, { delimiter, skipRows, hasHeader })
  const columns = suggestMapping(table)
  return { fileType: 'csv', encoding, delimiter, skipRows, hasHeader, columns, invertSign: false, ...suggestFormats(table, columns) }
}

/** Propone la configuración para una hoja concreta de un libro. */
export function suggestSheetConfig(workbook: Workbook, sheetName: string): ImportConfig {
  const sheet = workbook.sheets.find((s) => s.name === sheetName) ?? { name: sheetName, rows: [], numeric: [] }
  const skipRows = detectSheetSkipRows(sheet.rows)
  const probe = sheetTable(sheet, { skipRows, hasHeader: false })
  const hasHeader = detectHeader(probe.rows[0]?.cells, probe.rows[1]?.cells)
  const table = sheetTable(sheet, { skipRows, hasHeader })
  const columns = suggestMapping(table)
  return {
    fileType: 'xlsx',
    sheet: sheet.name,
    ...XLSX_TEXT_DEFAULTS,
    skipRows,
    hasHeader,
    columns,
    invertSign: false,
    ...suggestFormats(table, columns),
  }
}

/**
 * Propone formato numérico y de fecha a partir de las columnas mapeadas.
 * Si las columnas de importe y saldo de una hoja de Excel son todo celdas numéricas,
 * su texto canónico usa siempre punto decimal y ningún separador de miles.
 */
export function suggestFormats(table: ParsedTable, columns: ImportConfig['columns']): Pick<ImportConfig, 'decimalSep' | 'thousandsSep' | 'dateFormat'> {
  const rows = table.rows.slice(0, 200)
  const pick = (i: number | null) => (i === null ? [] : rows.map((r) => r.cells[i] ?? ''))
  const dateFormat = detectDateFormat(pick(columns.date)) ?? 'dd/mm/aaaa'
  const numberColumns = [columns.amount, columns.balance].filter((c): c is number => c !== null)
  if (table.numericColumns && numberColumns.length > 0 && numberColumns.every((c) => table.numericColumns![c])) {
    return { decimalSep: '.', thousandsSep: '', dateFormat }
  }
  const numbers = [...pick(columns.amount), ...pick(columns.balance)]
  const { decimalSep, thousandsSep } = detectNumberFormat(numbers)
  return { decimalSep, thousandsSep, dateFormat }
}

/** SHA-256 en hexadecimal del contenido del archivo. */
export async function hashContent(raw: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', raw)
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('')
}
