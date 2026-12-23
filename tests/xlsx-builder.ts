/**
 * Construye en memoria libros `.xlsx` mínimos para los tests.
 * Solo importa `fflate` para que también pueda ejecutarse con Node directamente
 * (generación de `samples/extracto_excel.xlsx`).
 */
import { strToU8, zipSync } from 'fflate'

/** Fecha de calendario (`YYYY-MM-DD`) con hora opcional (`HH:MM`). */
export interface XlsxDate {
  date: string
  time?: string
}
/** Número mostrado con formato de moneda europeo (`-1.234,56 €`). */
export interface XlsxCurrency {
  currency: number
}
export type XlsxCell = string | number | boolean | null | undefined | XlsxDate | XlsxCurrency

export interface XlsxSheet {
  name: string
  rows: XlsxCell[][]
}

export interface XlsxOptions {
  /** Usa el sistema de fechas 1904 (`<workbookPr date1904="1"/>`). */
  date1904?: boolean
}

// Índices de `cellXfs` en styles.xml
const STYLE_DATE = 1
const STYLE_DATETIME = 2
const STYLE_CURRENCY = 3

const DAY_MS = 86_400_000

function serialOf(cell: XlsxDate, date1904: boolean): number {
  const [h, m] = (cell.time ?? '00:00').split(':').map(Number)
  const ms = Date.parse(`${cell.date}T00:00:00Z`) + (h * 60 + m) * 60_000
  // Válido para fechas posteriores al 01-03-1900 (el falso 29-02-1900 de Excel queda antes).
  const epoch = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30)
  return (ms - epoch) / DAY_MS
}

function escapeXml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function columnName(index: number): string {
  let name = ''
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) name = String.fromCharCode(65 + ((n - 1) % 26)) + name
  return name
}

function isDate(cell: XlsxCell): cell is XlsxDate {
  return typeof cell === 'object' && cell !== null && 'date' in cell
}
function isCurrency(cell: XlsxCell): cell is XlsxCurrency {
  return typeof cell === 'object' && cell !== null && 'currency' in cell
}

function sheetXml(sheet: XlsxSheet, strings: string[], date1904: boolean): string {
  const stringIndex = (s: string) => {
    let i = strings.indexOf(s)
    if (i < 0) i = strings.push(s) - 1
    return i
  }
  const rows = sheet.rows
    .map((row, r) => {
      const cells = row
        .map((cell, c) => {
          const ref = `${columnName(c)}${r + 1}`
          if (cell === null || cell === undefined) return ''
          if (typeof cell === 'string') return `<c r="${ref}" t="s"><v>${stringIndex(cell)}</v></c>`
          if (typeof cell === 'boolean') return `<c r="${ref}" t="b"><v>${cell ? 1 : 0}</v></c>`
          if (typeof cell === 'number') return `<c r="${ref}"><v>${cell}</v></c>`
          if (isCurrency(cell)) return `<c r="${ref}" s="${STYLE_CURRENCY}"><v>${cell.currency}</v></c>`
          if (isDate(cell)) return `<c r="${ref}" s="${cell.time ? STYLE_DATETIME : STYLE_DATE}"><v>${serialOf(cell, date1904)}</v></c>`
          return ''
        })
        .join('')
      return cells ? `<row r="${r + 1}">${cells}</row>` : ''
    })
    .join('')
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows}</sheetData></worksheet>`
}

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
<numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.00\\ &quot;€&quot;"/></numFmts>
<fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>
<fills count="1"><fill><patternFill patternType="none"/></fill></fills>
<borders count="1"><border/></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="4">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="14" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="22" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>
</cellXfs>
</styleSheet>`

/** Devuelve los bytes de un `.xlsx` con las hojas indicadas. */
export function buildXlsx(sheets: XlsxSheet[], options: XlsxOptions = {}): ArrayBuffer {
  const date1904 = options.date1904 ?? false
  const strings: string[] = []
  const sheetFiles = sheets.map((s) => sheetXml(s, strings, date1904))
  const sharedStrings = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${strings.length}" uniqueCount="${strings.length}">${strings
    .map((s) => `<si><t xml:space="preserve">${escapeXml(s)}</t></si>`)
    .join('')}</sst>`

  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
<Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>
${sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('\n')}
</Types>`),
    '_rels/.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`),
    'xl/workbook.xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
${date1904 ? '<workbookPr date1904="1"/>' : '<workbookPr/>'}
<sheets>${sheets.map((s, i) => `<sheet name="${escapeXml(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets>
</workbook>`),
    'xl/_rels/workbook.xml.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
${sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('\n')}
<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
<Relationship Id="rId${sheets.length + 2}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>
</Relationships>`),
    'xl/styles.xml': strToU8(STYLES),
    'xl/sharedStrings.xml': strToU8(sharedStrings),
  }
  sheetFiles.forEach((xml, i) => (files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(xml)))
  const zipped = zipSync(files)
  return zipped.buffer.slice(zipped.byteOffset, zipped.byteOffset + zipped.byteLength) as ArrayBuffer
}
