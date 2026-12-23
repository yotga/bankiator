import { describe, it, expect } from 'vitest'
import readExcelFile from 'read-excel-file/universal-single-thread'
import { buildXlsx } from './xlsx-builder'

describe('generador de libros .xlsx de prueba', () => {
  it('read-excel-file abre el libro generado y lista sus hojas', async () => {
    const raw = buildXlsx([
      { name: 'Resumen', rows: [] },
      { name: 'Movimientos', rows: [['Fecha', 'Concepto', 'Importe'], [{ date: '2024-02-03' }, 'Nómina & extra', { currency: -1234.56 }]] },
    ])
    const sheets = await readExcelFile(raw)
    expect(sheets.map((s) => s.sheet)).toEqual(['Resumen', 'Movimientos'])
    const data = sheets[1].data
    expect(data[0]).toEqual(['Fecha', 'Concepto', 'Importe'])
    expect(data[1][0]).toBeInstanceOf(Date)
    expect(data[1][1]).toBe('Nómina & extra')
    expect(data[1][2]).toBe(-1234.56)
  })
})
