import { describe, it, expect, afterEach } from 'vitest'
import readExcelFile from 'read-excel-file/universal-single-thread'
import { strToU8, zipSync } from 'fflate'
import { cellToText, detectFileKind, numberToText, readWorkbook, suggestSheet } from '@/domain/xlsx'
import { buildXlsx } from './xlsx-builder'

const ORIGINAL_TZ = process.env.TZ
const ZONES = ['America/New_York', 'Asia/Tokyo']

afterEach(() => {
  process.env.TZ = ORIGINAL_TZ
})

describe('comportamiento de read-excel-file con fechas', () => {
  it.each(ZONES)('las fechas se construyen en UTC a medianoche (TZ=%s)', async (zone) => {
    process.env.TZ = zone
    const raw = buildXlsx([{ name: 'H', rows: [[{ date: '2024-02-03' }, { date: '2024-02-03', time: '23:30' }]] }])
    const [{ data }] = await readExcelFile(raw)
    const [date, dateTime] = data[0] as Date[]
    expect(date.toISOString()).toBe('2024-02-03T00:00:00.000Z')
    expect(dateTime.toISOString()).toBe('2024-02-03T23:30:00.000Z')
    // Los componentes locales sí dependen de la zona: hay que leer los UTC.
    expect(date.getDate()).toBe(zone === 'America/New_York' ? 2 : 3)
    expect(dateTime.getDate()).toBe(zone === 'America/New_York' ? 3 : 4)
  })

  it('aplica el sistema de fechas 1904', async () => {
    const raw = buildXlsx([{ name: 'H', rows: [[{ date: '2024-02-03' }]] }], { date1904: true })
    const [{ data }] = await readExcelFile(raw)
    expect((data[0][0] as Date).toISOString()).toBe('2024-02-03T00:00:00.000Z')
  })
})


describe('lectura de .xlsx a texto canónico', () => {
  it.each(ZONES)('fecha → aaaa-mm-dd sin desplazamiento y fecha con hora → solo el día (TZ=%s)', async (zone) => {
    process.env.TZ = zone
    const raw = buildXlsx([{ name: 'H', rows: [[{ date: '2024-02-03' }, { date: '2024-02-03', time: '23:30' }, { date: '2024-12-31', time: '00:01' }]] }])
    const { sheets } = await readWorkbook(raw)
    expect(sheets[0].rows[0]).toEqual(['2024-02-03', '2024-02-03', '2024-12-31'])
  })

  it('libro con sistema de fechas 1904', async () => {
    const raw = buildXlsx([{ name: 'H', rows: [[{ date: '2024-02-03' }]] }], { date1904: true })
    expect((await readWorkbook(raw)).sheets[0].rows[0]).toEqual(['2024-02-03'])
  })

  it('número con formato de moneda → valor exacto con punto decimal', async () => {
    const raw = buildXlsx([{ name: 'H', rows: [[{ currency: -1234.56 }, 1500, 0.30000000000000004]] }])
    const sheet = (await readWorkbook(raw)).sheets[0]
    expect(sheet.rows[0]).toEqual(['-1234.56', '1500', '0.3'])
    expect(sheet.numeric[0]).toEqual([true, true, true])
  })

  it('números sin notación exponencial', () => {
    expect(numberToText(1e-7)).toBe('0.0000001')
    expect(numberToText(123456789012345680000)).toBe('123456789012345680000')
    expect(numberToText(-0)).toBe('0')
    expect(numberToText(0.1 + 0.2)).toBe('0.3')
  })

  it('booleanos, texto y celdas vacías', () => {
    expect(cellToText(true)).toBe('VERDADERO')
    expect(cellToText(false)).toBe('FALSO')
    expect(cellToText('  Nómina  ')).toBe('Nómina')
    expect(cellToText(null)).toBe('')
  })

  it('filas cortas se rellenan al ancho de la hoja y las fechas no cuentan como numéricas', async () => {
    const raw = buildXlsx([{ name: 'H', rows: [['Fecha', 'Concepto', 'Importe', 'Saldo'], [{ date: '2024-01-05' }, 'Recibo', -20]] }])
    const sheet = (await readWorkbook(raw)).sheets[0]
    expect(sheet.rows).toEqual([
      ['Fecha', 'Concepto', 'Importe', 'Saldo'],
      ['2024-01-05', 'Recibo', '-20', ''],
    ])
    expect(sheet.numeric[1]).toEqual([false, false, true, false])
  })

  it('un archivo que no es un libro válido lanza un error', async () => {
    const notXlsx = zipSync({ 'hola.txt': strToU8('hola') })
    await expect(readWorkbook(notXlsx.buffer as ArrayBuffer)).rejects.toThrow()
  })
})

describe('detección del tipo de archivo', () => {
  const bytes = (...b: number[]) => new Uint8Array([...b, 0, 0, 0, 0]).buffer as ArrayBuffer
  it('un .xlsx válido', () => {
    expect(detectFileKind(buildXlsx([{ name: 'H', rows: [['a']] }]), 'extracto.XLSX')).toBe('xlsx')
  })
  it('un .xls binario antiguo', () => {
    expect(detectFileKind(bytes(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1), 'viejo.xls')).toBe('xls')
  })
  it('un CSV', () => {
    expect(detectFileKind(new TextEncoder().encode('Fecha;Importe\n01/01/2024;1,00').buffer as ArrayBuffer, 'a.csv')).toBe('text')
  })
  it('un zip que no se llama .xlsx', () => {
    expect(detectFileKind(buildXlsx([{ name: 'H', rows: [['a']] }]), 'copia.zip')).toBe('text')
  })
})

describe('hoja propuesta', () => {
  it('con la primera hoja vacía propone la segunda', async () => {
    const raw = buildXlsx([
      { name: 'Resumen', rows: [] },
      { name: 'Movimientos', rows: [['Fecha', 'Importe'], [{ date: '2024-01-01' }, 1]] },
    ])
    expect(suggestSheet(await readWorkbook(raw))).toBe('Movimientos')
  })
  it('prefiere una hoja con forma de tabla a una con un único dato', async () => {
    const raw = buildXlsx([
      { name: 'Portada', rows: [['Extracto de cuenta']] },
      { name: 'Datos', rows: [['Fecha', 'Importe'], [{ date: '2024-01-01' }, 1]] },
    ])
    expect(suggestSheet(await readWorkbook(raw))).toBe('Datos')
  })
  it('sin hojas con forma de tabla propone la primera con datos, y null si todas están vacías', async () => {
    expect(suggestSheet(await readWorkbook(buildXlsx([{ name: 'A', rows: [] }, { name: 'B', rows: [['solo']] }])))).toBe('B')
    expect(suggestSheet(await readWorkbook(buildXlsx([{ name: 'A', rows: [] }])))).toBeNull()
  })
})
