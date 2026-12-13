import type { IsoDate } from '@/domain/types'

/** Redondea a 2 decimales evitando errores de coma flotante habituales. */
export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100
}

/** Número con `.` de miles y `,` decimal, 2 decimales, sin símbolo. Ej: -1.234,50 */
export function formatNumber(value: number): string {
  const rounded = round2(value)
  const negative = rounded < 0
  const [int, dec] = Math.abs(rounded).toFixed(2).split('.')
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return `${negative ? '-' : ''}${grouped},${dec}`
}

/** Importe con símbolo de euro. Ej: -1.234.567,50 € */
export function formatAmount(value: number): string {
  return `${formatNumber(value)} €`
}

/** Número entero con `.` de miles siempre (también con 4 cifras). Ej: 2.000 */
export function formatCount(value: number): string {
  const rounded = Math.round(value)
  const int = Math.abs(rounded).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')
  return `${rounded < 0 ? '-' : ''}${int}`
}

/** `YYYY-MM-DD` → `DD-MM-YYYY` */
export function formatDate(iso: IsoDate): string {
  const [y, m, d] = iso.split('-')
  return `${d}-${m}-${y}`
}

/** `YYYY-MM` o `YYYY-MM-DD` → `MM-YYYY` */
export function formatMonth(isoMonth: string): string {
  const [y, m] = isoMonth.split('-')
  return `${m}-${y}`
}

export function isValidDateParts(y: number, m: number, d: number): boolean {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return false
  if (m < 1 || m > 12 || d < 1) return false
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return d <= daysInMonth
}

export function toIso(y: number, m: number, d: number): IsoDate {
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

/** `DD-MM-YYYY` (también acepta `/`) → ISO, o null si no es una fecha válida. */
export function parseDisplayDate(text: string): IsoDate | null {
  const match = /^\s*(\d{1,2})[-/](\d{1,2})[-/](\d{4})\s*$/.exec(text)
  if (!match) return null
  const [d, m, y] = [Number(match[1]), Number(match[2]), Number(match[3])]
  return isValidDateParts(y, m, d) ? toIso(y, m, d) : null
}

/** Último día del mes de `YYYY-MM`. */
export function endOfMonth(isoMonth: string): IsoDate {
  const [y, m] = isoMonth.split('-').map(Number)
  return toIso(y, m, new Date(Date.UTC(y, m, 0)).getUTCDate())
}

/** Minúsculas y sin acentos, para búsquedas. */
export function normalizeText(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
}

/** Porcentaje con hasta un decimal y coma decimal. Ej: 25 → `25 %`, 12.34 → `12,3 %` */
export function formatPercent(value: number): string {
  const rounded = Math.round(value * 10) / 10
  return `${Number.isInteger(rounded) ? rounded : rounded.toFixed(1).replace('.', ',')} %`
}

/** Escapa texto para insertarlo en HTML (p. ej. nombres del usuario en tooltips). */
export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
}
