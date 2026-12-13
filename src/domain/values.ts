import type { DateFormat, DecimalSeparator, IsoDate, ThousandsSeparator } from './types'
import { isValidDateParts, toIso } from '@/utils/format'

interface CleanNumber {
  negative: boolean
  /** Solo dígitos, `.` y `,` */
  body: string
}

/** Quita símbolos de moneda, espacios y determina el signo. */
function cleanNumber(text: string): CleanNumber | null {
  let s = text.trim()
  if (!s) return null
  let negative = false
  if (/^\(.*\)$/.test(s)) {
    negative = true
    s = s.slice(1, -1)
  }
  // Los espacios nunca son significativos (incluido el separador de miles ' ')
  s = s.replace(/[\s  ]/g, '')
  // Signo inicial o final (antes o después del símbolo de moneda)
  const signMatch = /^([^\d,.]*)([-+−])|([-+−])([^\d,.]*)$/.exec(s)
  if (signMatch) {
    const sign = signMatch[2] ?? signMatch[3]
    if (sign === '-' || sign === '−') negative = true
  }
  if ((s.match(/[-−]/g) ?? []).length > 1) return null
  const body = s.replace(/[^\d.,]/g, '')
  if (!/\d/.test(body)) return null
  // Rechaza texto con letras mezcladas entre dígitos (p. ej. "12a34")
  const core = s.replace(/^[^\d.,]*/, '').replace(/[^\d.,]*$/, '')
  if (/[^\d.,]/.test(core)) return null
  return { negative, body }
}

/**
 * Interpreta un número según los separadores indicados. Ignora símbolos de
 * moneda y espacios. Admite signo inicial, final y paréntesis.
 */
export function parseAmount(
  text: string,
  decimalSep: DecimalSeparator,
  thousandsSep: ThousandsSeparator,
): number | null {
  const clean = cleanNumber(text)
  if (!clean) return null
  let body = clean.body
  if (thousandsSep && thousandsSep !== ' ') body = body.split(thousandsSep).join('')
  if (decimalSep === ',') body = body.replace(',', '.')
  if (!/^\d*\.?\d+$|^\d+\.?$/.test(body)) return null
  const value = Number(body)
  if (!Number.isFinite(value)) return null
  return clean.negative ? -value : value
}

/**
 * Comprueba si el texto está "bien formado" para un formato numérico:
 * grupos de miles de 3 dígitos y como mucho 2 decimales. Se usa para
 * proponer el formato más probable.
 */
export function isWellFormedAmount(
  text: string,
  decimalSep: DecimalSeparator,
  thousandsSep: ThousandsSeparator,
): boolean {
  const clean = cleanNumber(text)
  if (!clean) return false
  const esc = (c: string) => c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const dec = esc(decimalSep)
  const body = clean.body
  const ths = thousandsSep === ' ' ? '' : thousandsSep
  const intPart = ths ? `\\d{1,3}(?:${esc(ths)}\\d{3})*|\\d+` : '\\d+'
  return new RegExp(`^(?:${intPart})(?:${dec}\\d{1,2})?$`).test(body)
}

const DATE_PATTERNS: Record<DateFormat, { re: RegExp; order: 'dmy' | 'mdy' | 'ymd'; shortYear?: boolean }> = {
  'dd/mm/aaaa': { re: /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/, order: 'dmy' },
  'dd-mm-aaaa': { re: /^(\d{1,2})-(\d{1,2})-(\d{4})$/, order: 'dmy' },
  'dd.mm.aaaa': { re: /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/, order: 'dmy' },
  'dd/mm/aa': { re: /^(\d{1,2})\/(\d{1,2})\/(\d{2})$/, order: 'dmy', shortYear: true },
  'mm/dd/aaaa': { re: /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/, order: 'mdy' },
  'aaaa-mm-dd': { re: /^(\d{4})-(\d{1,2})-(\d{1,2})$/, order: 'ymd' },
  'aaaa/mm/dd': { re: /^(\d{4})\/(\d{1,2})\/(\d{1,2})$/, order: 'ymd' },
}

/** Interpreta una fecha según el formato indicado, ignorando la parte horaria. */
export function parseDate(text: string, format: DateFormat): IsoDate | null {
  const datePart = text.trim().split(/[ T]/)[0]
  const pattern = DATE_PATTERNS[format]
  const m = pattern.re.exec(datePart)
  if (!m) return null
  const [a, b, c] = [Number(m[1]), Number(m[2]), Number(m[3])]
  let y: number, mo: number, d: number
  if (pattern.order === 'dmy') [d, mo, y] = [a, b, c]
  else if (pattern.order === 'mdy') [mo, d, y] = [a, b, c]
  else [y, mo, d] = [a, b, c]
  if (pattern.shortYear) y += 2000
  return isValidDateParts(y, mo, d) ? toIso(y, mo, d) : null
}
