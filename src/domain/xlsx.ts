/**
 * Lectura de libros Excel `.xlsx`.
 *
 * Las celdas tipadas se convierten a un texto canónico para que el resto del
 * pipeline (detección, mapeo, `normalize`) las trate igual que un CSV:
 * - fecha → `aaaa-mm-dd`
 * - número → decimal con `.`, sin separador de miles ni notación exponencial
 * - booleano → `VERDADERO` / `FALSO`
 * - vacía → `''`
 *
 * Fechas: `read-excel-file` construye cada `Date` en UTC a partir del número de
 * serie de Excel (teniendo en cuenta el sistema 1904), así que el día de
 * calendario se toma de los componentes UTC (`getUTC*`). Los componentes locales
 * cambiarían de día según la zona horaria del navegador (comprobado en
 * `tests/xlsx.spec.ts`).
 *
 * La librería se carga bajo demanda con `import()` y en su variante de un solo
 * hilo: la de navegador usa workers `blob:` que la CSP (`worker-src 'self'`) bloquea.
 */

export interface WorkbookSheet {
  name: string
  /** Filas de la hoja como texto canónico, todas del mismo ancho. La fila 1 de la hoja es `rows[0]`. */
  rows: string[][]
  /** `numeric[r][c]` indica si la celda era numérica en Excel (no fecha ni texto). */
  numeric: boolean[][]
}

export interface Workbook {
  sheets: WorkbookSheet[]
}

export type FileKind = 'xlsx' | 'xls' | 'text'

type CellValue = string | number | boolean | Date | null | undefined

const pad = (n: number, size = 2) => String(n).padStart(size, '0')

/** Número sin notación exponencial y redondeado a 10 decimales (quita ruido de coma flotante). */
export function numberToText(n: number): string {
  if (!Number.isFinite(n)) return ''
  const text = n.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 10 })
  return text === '-0' ? '0' : text
}

/** Convierte una celda tipada a su texto canónico. */
export function cellToText(cell: CellValue): string {
  if (cell === null || cell === undefined) return ''
  if (cell instanceof Date) {
    if (Number.isNaN(cell.getTime())) return ''
    return `${pad(cell.getUTCFullYear(), 4)}-${pad(cell.getUTCMonth() + 1)}-${pad(cell.getUTCDate())}`
  }
  if (typeof cell === 'number') return numberToText(cell)
  if (typeof cell === 'boolean') return cell ? 'VERDADERO' : 'FALSO'
  return String(cell).trim()
}

/** Convierte los datos de una hoja a filas de texto del mismo ancho. */
export function toSheet(name: string, data: CellValue[][]): WorkbookSheet {
  const width = Math.max(0, ...data.map((r) => r.length))
  const rows: string[][] = []
  const numeric: boolean[][] = []
  for (const row of data) {
    const texts: string[] = []
    const flags: boolean[] = []
    for (let c = 0; c < width; c++) {
      const cell = row[c]
      texts.push(cellToText(cell))
      flags.push(typeof cell === 'number' && Number.isFinite(cell))
    }
    rows.push(texts)
    numeric.push(flags)
  }
  return { name, rows, numeric }
}

/** Lee todas las hojas de un `.xlsx`. Lanza un error si el libro no se puede abrir. */
export async function readWorkbook(raw: ArrayBuffer): Promise<Workbook> {
  const { default: readExcelFile } = await import('read-excel-file/universal-single-thread')
  // Se pasa una vista: un ArrayBuffer de otro contexto (p. ej. devuelto por IndexedDB)
  // no supera `instanceof ArrayBuffer`, mientras que las vistas se reconocen con `ArrayBuffer.isView`.
  const sheets = await readExcelFile(new Uint8Array(raw))
  return { sheets: sheets.map((s) => toSheet(s.sheet, s.data as CellValue[][])) }
}

function startsWith(raw: ArrayBuffer, signature: number[]): boolean {
  if (raw.byteLength < signature.length) return false
  const bytes = new Uint8Array(raw, 0, signature.length)
  return signature.every((b, i) => bytes[i] === b)
}

const ZIP_SIGNATURE = [0x50, 0x4b, 0x03, 0x04]
const OLE_SIGNATURE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]

/**
 * Tipo de archivo según su contenido y extensión:
 * - `xlsx`: zip con extensión `.xlsx`
 * - `xls`: documento OLE (Excel binario antiguo), no soportado
 * - `text`: cualquier otro; se valida después como texto delimitado
 */
export function detectFileKind(raw: ArrayBuffer, fileName: string): FileKind {
  if (startsWith(raw, ZIP_SIGNATURE) && /\.xlsx$/i.test(fileName)) return 'xlsx'
  if (startsWith(raw, OLE_SIGNATURE)) return 'xls'
  return 'text'
}

function filledCells(row: string[]): number {
  return row.filter((c) => c !== '').length
}

/** La hoja tiene alguna celda con contenido. */
export function sheetHasData(sheet: WorkbookSheet): boolean {
  return sheet.rows.some((r) => filledCells(r) > 0)
}

/**
 * Hoja propuesta: la primera con al menos dos filas de dos o más celdas no vacías;
 * si no hay, la primera con algún dato; `null` si todas están vacías.
 */
export function suggestSheet(workbook: Workbook): string | null {
  const tabular = workbook.sheets.find((s) => s.rows.filter((r) => filledCells(r) >= 2).length >= 2)
  return (tabular ?? workbook.sheets.find(sheetHasData))?.name ?? null
}
