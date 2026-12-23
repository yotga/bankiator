/** Fecha de calendario en formato ISO `YYYY-MM-DD` (sin hora ni zona horaria). */
export type IsoDate = string

export interface Movement {
  /** `${sourceId}:${seq}` */
  id: string
  sourceId: string
  /** Posición cronológica dentro del CSV (0 = más antiguo). */
  seq: number
  /** Fecha efectiva: la editada por el usuario si la hay, si no la del CSV. */
  date: IsoDate
  /** Fecha leída del CSV; solo presente si el usuario ha editado la fecha. */
  originalDate?: IsoDate
  description: string
  /** + ingreso, - gasto */
  amount: number
  /** Saldo tras el movimiento: leído del CSV o calculado. */
  balance: number
  /** Solo presente (`true`) si el usuario lo ha marcado como no visible: no cuenta en ingresos ni gastos. */
  hidden?: boolean
}

export type Encoding = 'utf-8' | 'windows-1252'
export type DecimalSeparator = ',' | '.'
export type ThousandsSeparator = '.' | ',' | ' ' | ''

export const DATE_FORMATS = [
  'dd/mm/aaaa',
  'dd-mm-aaaa',
  'dd.mm.aaaa',
  'dd/mm/aa',
  'mm/dd/aaaa',
  'aaaa-mm-dd',
  'aaaa/mm/dd',
] as const
export type DateFormat = (typeof DATE_FORMATS)[number]

export interface ColumnMapping {
  date: number | null
  description: number | null
  amount: number | null
  /** Opcional: si es null el saldo se calcula acumulando importes desde 0. */
  balance: number | null
}

/** Tipo del archivo importado. */
export type FileType = 'csv' | 'xlsx'

export interface ImportConfig {
  /** Ausente en las fuentes guardadas antes de admitir Excel: equivale a `csv`. */
  fileType?: FileType
  /** Solo `xlsx`: nombre de la hoja importada. */
  sheet?: string
  /** Solo `csv` (en `xlsx` se guarda un valor fijo que se ignora). */
  delimiter: string
  /** Solo `csv` (en `xlsx` se guarda un valor fijo que se ignora). */
  encoding: Encoding
  hasHeader: boolean
  skipRows: number
  columns: ColumnMapping
  decimalSep: DecimalSeparator
  thousandsSep: ThousandsSeparator
  invertSign: boolean
  dateFormat: DateFormat
}

/** Archivo importado (CSV o XLSX) tal como se persiste. */
export interface StoredSource {
  id: string
  name: string
  fileName: string
  /** Contenido original del archivo (bytes) para re-decodificar/re-normalizar. */
  raw: ArrayBuffer
  hash: string
  config: ImportConfig
  importedAt: string
}

export interface InvalidRow {
  /** Número de línea en el archivo (1-based). */
  line: number
  reason: string
}

export interface NormalizeResult {
  movements: Omit<Movement, 'id' | 'sourceId'>[]
  invalid: InvalidRow[]
}
