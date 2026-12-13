import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { decode, detectEncoding, looksLikeText, parseTable } from '@/domain/csv-parse'
import { parseAmount, parseDate, isWellFormedAmount } from '@/domain/values'
import { normalize, mappingErrors } from '@/domain/normalize'
import { detectLayout, detectHeader, detectDateFormat, detectNumberFormat, suggestMapping } from '@/domain/detect'
import { processSource, suggestConfig, hashContent } from '@/domain/import'
import type { ImportConfig } from '@/domain/types'
import type { ParsedRow } from '@/domain/csv-parse'

const enc = (s: string) => new TextEncoder().encode(s).buffer as ArrayBuffer
const sample = (name: string) => {
  const buf = readFileSync(resolve(__dirname, '../samples', name))
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer
}

const baseConfig: ImportConfig = {
  delimiter: ';',
  encoding: 'utf-8',
  hasHeader: true,
  skipRows: 0,
  columns: { date: 0, description: 1, amount: 2, balance: 3 },
  decimalSep: ',',
  thousandsSep: '.',
  invertSign: false,
  dateFormat: 'dd/mm/aaaa',
}
const rows = (...lines: string[][]): ParsedRow[] => lines.map((cells, i) => ({ line: i + 2, cells }))

describe('3.1 decodificación y parseo', () => {
  it('detecta UTF-8 y Windows-1252', () => {
    expect(detectEncoding(enc('Fecha;Concepto\n01/01/2024;Café'))).toBe('utf-8')
    const latin = new Uint8Array([0x43, 0x61, 0x66, 0xe9]).buffer // "Café" en cp1252
    expect(detectEncoding(latin)).toBe('windows-1252')
    expect(decode(latin, 'windows-1252')).toBe('Café')
  })
  it('elimina BOM', () => {
    const withBom = new Uint8Array([0xef, 0xbb, 0xbf, 0x61]).buffer
    expect(decode(withBom, 'utf-8')).toBe('a')
  })
  it('parsea con ; comillas y filas a ignorar', () => {
    const text = 'Banco X\nCuenta 123\n\n\nFecha;Concepto;Importe\n01/01/2024;"Compra; con punto y coma";-10,00\n\n02/01/2024;Otro;5,00\n'
    const t = parseTable(text, { delimiter: ';', skipRows: 4, hasHeader: true })
    expect(t.header).toEqual(['Fecha', 'Concepto', 'Importe'])
    expect(t.rows).toHaveLength(2)
    expect(t.rows[0].cells[1]).toBe('Compra; con punto y coma')
    expect(t.rows[0].line).toBe(6)
    expect(t.rows[1].line).toBe(8)
  })
  it('detecta contenido binario', () => {
    expect(looksLikeText('a;b\n1;2')).toBe(true)
    expect(looksLikeText('\u0000\u0001\u0002PNG\u0000\u0000')).toBe(false)
    expect(looksLikeText('   ')).toBe(false)
  })
})

describe('3.2 parseAmount', () => {
  it('formato europeo', () => {
    expect(parseAmount('-1.234,56 €', ',', '.')).toBe(-1234.56)
  })
  it('formato anglosajón', () => {
    expect(parseAmount('1,234.56', '.', ',')).toBe(1234.56)
  })
  it('símbolos, espacios, signo final y paréntesis', () => {
    expect(parseAmount('EUR 12,50', ',', '.')).toBe(12.5)
    expect(parseAmount('1 234,56', ',', ' ')).toBe(1234.56)
    expect(parseAmount('123,45-', ',', '.')).toBe(-123.45)
    expect(parseAmount('(50.00)', '.', ',')).toBe(-50)
    expect(parseAmount('+7', ',', '.')).toBe(7)
    expect(parseAmount('€ -3,1', ',', '.')).toBe(-3.1)
  })
  it('rechaza valores no numéricos', () => {
    expect(parseAmount('abc', ',', '.')).toBeNull()
    expect(parseAmount('', ',', '.')).toBeNull()
    expect(parseAmount('12a34', ',', '.')).toBeNull()
    expect(parseAmount('1.234,56', ',', '')).toBeNull()
  })
  it('isWellFormedAmount distingue formatos', () => {
    expect(isWellFormedAmount('1.234,56', ',', '.')).toBe(true)
    expect(isWellFormedAmount('1.234,56', '.', ',')).toBe(false)
    expect(isWellFormedAmount('12.50', ',', '.')).toBe(false)
    expect(isWellFormedAmount('12.50', '.', ',')).toBe(true)
  })
  it('inversión de signo en normalize', () => {
    const r = normalize(rows(['01/01/2024', 'x', '25,00', '0']), { ...baseConfig, invertSign: true })
    expect(r.movements[0].amount).toBe(-25)
  })
})

describe('3.3 parseDate', () => {
  it('día-mes-año vs mes-día-año', () => {
    expect(parseDate('03/02/2024', 'dd/mm/aaaa')).toBe('2024-02-03')
    expect(parseDate('03/02/2024', 'mm/dd/aaaa')).toBe('2024-03-02')
  })
  it('fecha inexistente', () => {
    expect(parseDate('31/02/2024', 'dd/mm/aaaa')).toBeNull()
  })
  it('todos los formatos y parte horaria', () => {
    expect(parseDate('05-03-2024', 'dd-mm-aaaa')).toBe('2024-03-05')
    expect(parseDate('5.3.2024', 'dd.mm.aaaa')).toBe('2024-03-05')
    expect(parseDate('05/03/24', 'dd/mm/aa')).toBe('2024-03-05')
    expect(parseDate('2024-03-05', 'aaaa-mm-dd')).toBe('2024-03-05')
    expect(parseDate('2024/03/05', 'aaaa/mm/dd')).toBe('2024-03-05')
    expect(parseDate('2024-03-05T10:20:00', 'aaaa-mm-dd')).toBe('2024-03-05')
    expect(parseDate('05/03/2024 10:20', 'dd/mm/aaaa')).toBe('2024-03-05')
    expect(parseDate('05/03/2024', 'dd/mm/aa')).toBeNull()
  })
})

describe('3.4 normalize', () => {
  it('filas inválidas con motivo', () => {
    const r = normalize(
      rows(['01/01/2024', 'a', '10,00', '10,00'], ['xx', 'b', '1,00', '1'], ['02/01/2024', 'c', 'n/a', '1'], ['03/01/2024', 'd']),
      baseConfig,
    )
    expect(r.movements).toHaveLength(1)
    expect(r.invalid.map((i) => i.line)).toEqual([3, 4, 5])
    expect(r.invalid[0].reason).toMatch(/Fecha/)
    expect(r.invalid[1].reason).toMatch(/Importe/)
    expect(r.invalid[2].reason).toMatch(/columnas/)
  })
  it('archivo ascendente: seq en orden del archivo', () => {
    const r = normalize(rows(['01/01/2024', 'a', '1', '1'], ['01/01/2024', 'b', '1', '2'], ['02/01/2024', 'c', '1', '3']), baseConfig)
    expect(r.movements.map((m) => [m.seq, m.description])).toEqual([[0, 'a'], [1, 'b'], [2, 'c']])
  })
  it('archivo descendente: dentro del día, el más reciente es el que aparece antes', () => {
    const r = normalize(
      rows(['31/01/2024', 'z', '1', '9'], ['01/01/2024', 'b', '1', '8'], ['01/01/2024', 'a', '1', '7']),
      baseConfig,
    )
    expect(r.movements.map((m) => m.description)).toEqual(['a', 'b', 'z'])
    expect(r.movements.map((m) => m.seq)).toEqual([0, 1, 2])
  })
  it('saldo calculado: acumulado desde 0', () => {
    const cfg = { ...baseConfig, columns: { ...baseConfig.columns, balance: null } }
    const r = normalize(rows(['01/01/2024', 'a', '1.000,00'], ['02/01/2024', 'b', '-200,00'], ['03/01/2024', 'c', '50,00']), cfg)
    expect(r.movements.map((m) => m.balance)).toEqual([1000, 800, 850])
  })
  it('saldo calculado en archivo descendente', () => {
    const cfg = { ...baseConfig, columns: { ...baseConfig.columns, balance: null } }
    const r = normalize(rows(['31/01/2024', 'x', '-100,00'], ['01/01/2024', 'y', '500,00']), cfg)
    expect(r.movements.map((m) => [m.date, m.balance])).toEqual([
      ['2024-01-01', 500],
      ['2024-01-31', 400],
    ])
  })
  it('valida el mapeo', () => {
    expect(mappingErrors({ date: 0, description: 1, amount: 2, balance: null })).toEqual([])
    expect(mappingErrors({ date: 0, description: 1, amount: null, balance: 3 })).toHaveLength(1)
    expect(mappingErrors({ date: 0, description: 0, amount: 2, balance: null })).toHaveLength(1)
  })
})

describe('3.5 autodetección', () => {
  it('delimitador ;', () => {
    expect(detectLayout('Fecha;Concepto;Importe\n01/01/2024;A, B;1,00\n02/01/2024;C;2,00').delimiter).toBe(';')
  })
  it('filas de preámbulo', () => {
    const text = 'Banco\nCuenta: 1\nPeriodo: 2024\n\nFecha;Concepto;Importe\n01/01/2024;A;1,00\n02/01/2024;B;2,00'
    expect(detectLayout(text)).toEqual({ delimiter: ';', skipRows: 4 })
  })
  it('cabecera', () => {
    expect(detectHeader(['Fecha', 'Concepto'], ['01/01/2024', 'a'])).toBe(true)
    expect(detectHeader(['01/01/2024', 'a'], ['02/01/2024', 'b'])).toBe(false)
  })
  it('formatos de fecha y número', () => {
    expect(detectDateFormat(['13/02/2024', '01/03/2024'])).toBe('dd/mm/aaaa')
    expect(detectDateFormat(['02/13/2024'])).toBe('mm/dd/aaaa')
    expect(detectDateFormat(['2024-02-13'])).toBe('aaaa-mm-dd')
    expect(detectNumberFormat(['-1.234,56', '12,00'])).toEqual({ decimalSep: ',', thousandsSep: '.' })
    expect(detectNumberFormat(['1,234.56', '-12.00'])).toEqual({ decimalSep: '.', thousandsSep: ',' })
  })
  it('mapeo sugerido por cabecera', () => {
    const t = parseTable('Fecha;Concepto;Importe;Saldo\n01/01/2024;a;1,00;1,00', { delimiter: ';', skipRows: 0, hasHeader: true })
    expect(suggestMapping(t)).toEqual({ date: 0, description: 1, amount: 2, balance: 3 })
  })
  it('mapeo sugerido por contenido sin cabecera', () => {
    const t = parseTable('Compra supermercado;01/01/2024;-10,00\nNómina;02/01/2024;1.500,00', { delimiter: ';', skipRows: 0, hasHeader: false })
    expect(suggestMapping(t)).toEqual({ date: 1, description: 0, amount: 2, balance: null })
  })

  it('muestra europea con saldo', () => {
    const raw = sample('banco_europeo_con_saldo.csv')
    const cfg = suggestConfig(raw)
    expect(cfg).toMatchObject({ delimiter: ';', encoding: 'utf-8', hasHeader: true, skipRows: 0, decimalSep: ',', thousandsSep: '.', dateFormat: 'dd/mm/aaaa' })
    expect(cfg.columns).toEqual({ date: 0, description: 1, amount: 2, balance: 3 })
    const r = processSource(raw, cfg)
    expect(r.invalid).toEqual([])
    expect(r.movements.length).toBeGreaterThan(50)
    // Coherencia: el saldo leído cuadra con el anterior + importe
    for (let i = 1; i < r.movements.length; i++) {
      const prev = r.movements[i - 1]
      const cur = r.movements[i]
      expect(Math.round((prev.balance + cur.amount) * 100) / 100).toBe(cur.balance)
    }
  })
  it('muestra anglosajona', () => {
    const raw = sample('cuenta_anglosajona.csv')
    const cfg = suggestConfig(raw)
    expect(cfg).toMatchObject({ delimiter: ',', hasHeader: true, decimalSep: '.', thousandsSep: ',', dateFormat: 'aaaa-mm-dd' })
    expect(cfg.columns).toEqual({ date: 0, description: 1, amount: 2, balance: 3 })
    const r = processSource(raw, cfg)
    expect(r.invalid).toEqual([])
    expect(r.movements.some((m) => m.description === 'Freelance invoice, client "ACME"')).toBe(true)
  })
  it('muestra Windows-1252 con preámbulo y sin saldo', () => {
    const raw = sample('tarjeta_sin_saldo_win1252.csv')
    const cfg = suggestConfig(raw)
    expect(cfg).toMatchObject({ delimiter: ';', encoding: 'windows-1252', hasHeader: true, skipRows: 4, dateFormat: 'dd-mm-aaaa' })
    expect(cfg.columns).toEqual({ date: 0, description: 1, amount: 2, balance: null })
    const r = processSource(raw, cfg)
    expect(r.invalid).toEqual([])
    expect(r.movements.some((m) => m.description === 'Librería Ñandú')).toBe(true)
    expect(r.movements[0].balance).toBe(r.movements[0].amount)
  })
})

describe('3.6 hash', () => {
  it('contenidos idénticos dan el mismo hash', async () => {
    const a = await hashContent(enc('a;b\n1;2'))
    const b = await hashContent(enc('a;b\n1;2'))
    const c = await hashContent(enc('a;b\n1;3'))
    expect(a).toBe(b)
    expect(a).not.toBe(c)
    expect(a).toMatch(/^[0-9a-f]{64}$/)
  })
})
