import { describe, it, expect, beforeEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useSourcesStore } from '@/stores/sources'
import { resetIndexedDb, newSource, csvWith } from './helpers'
import { processSource, readTable, suggestConfig, suggestFormats } from '@/domain/import'
import { detectSheetSkipRows } from '@/domain/detect'
import { readWorkbook } from '@/domain/xlsx'
import { buildXlsx, type XlsxCell } from './xlsx-builder'

const MOVEMENTS: XlsxCell[][] = [
  ['Fecha', 'Concepto', 'Importe', 'Saldo'],
  [{ date: '2024-01-02' }, 'Nómina', { currency: 1500 }, { currency: 1500 }],
  [{ date: '2024-01-05' }, 'Supermercado', { currency: -45.3 }, { currency: 1454.7 }],
  [{ date: '2024-01-05', time: '18:00' }, 'Farmacia', { currency: -12.5 }, { currency: 1442.2 }],
]
const PREAMBLE: XlsxCell[][] = [['Extracto de movimientos'], ['Cuenta', 'ES00 0000 0000 0000'], []]

async function load(rows: XlsxCell[][], extraSheets: { name: string; rows: XlsxCell[][] }[] = []) {
  const raw = buildXlsx([...extraSheets, { name: 'Movimientos', rows }])
  return { raw, workbook: await readWorkbook(raw) }
}

describe('filas a ignorar en hojas', () => {
  it('una hoja con 3 filas de preámbulo propone ignorar 3 filas', async () => {
    const { workbook } = await load([...PREAMBLE, ...MOVEMENTS])
    expect(detectSheetSkipRows(workbook.sheets[0].rows)).toBe(3)
  })
  it('sin preámbulo no ignora ninguna fila', () => {
    expect(detectSheetSkipRows([['Fecha', 'Importe'], ['2024-01-01', '1'], ['2024-01-02', '']])).toBe(0)
  })
})

describe('importación de un .xlsx de extremo a extremo', () => {
  it('propone hoja, preámbulo, cabecera, mapeo y formatos, y produce los movimientos esperados', async () => {
    const { raw, workbook } = await load([...PREAMBLE, ...MOVEMENTS], [{ name: 'Resumen', rows: [] }])
    const config = suggestConfig(raw, workbook)
    expect(config).toMatchObject({
      fileType: 'xlsx',
      sheet: 'Movimientos',
      skipRows: 3,
      hasHeader: true,
      columns: { date: 0, description: 1, amount: 2, balance: 3 },
      decimalSep: '.',
      thousandsSep: '',
      dateFormat: 'aaaa-mm-dd',
    })
    const { movements, invalid } = processSource(raw, config, workbook)
    expect(invalid).toEqual([])
    expect(movements.map((m) => [m.date, m.description, m.amount, m.balance])).toEqual([
      ['2024-01-02', 'Nómina', 1500, 1500],
      ['2024-01-05', 'Supermercado', -45.3, 1454.7],
      ['2024-01-05', 'Farmacia', -12.5, 1442.2],
    ])
  })

  it('una fila no válida se informa con su número de fila de la hoja', async () => {
    const rows = [...PREAMBLE, ...MOVEMENTS]
    rows[6] = [{ date: '2024-01-05' }, 'Supermercado', 'pendiente', { currency: 1454.7 }] // fila 7 de la hoja
    const { raw, workbook } = await load(rows)
    const config = suggestConfig(raw, workbook)
    const { movements, invalid } = processSource(raw, config, workbook)
    expect(movements).toHaveLength(2)
    expect(invalid.map((r) => r.line)).toEqual([7])
  })

  it('las fechas guardadas como texto se interpretan con el formato propuesto', async () => {
    const { raw, workbook } = await load([['Fecha', 'Concepto', 'Importe'], ['03/02/2024', 'Recibo', -20], ['04/02/2024', 'Bizum', 10]])
    const config = suggestConfig(raw, workbook)
    expect(config.dateFormat).toBe('dd/mm/aaaa')
    expect(processSource(raw, config, workbook).movements.map((m) => m.date)).toEqual(['2024-02-03', '2024-02-04'])
  })

  it('una hoja guardada que ya no existe da cero movimientos sin lanzar error', async () => {
    const { raw, workbook } = await load(MOVEMENTS)
    const config = { ...suggestConfig(raw, workbook), sheet: 'Otra' }
    expect(processSource(raw, config, workbook)).toEqual({ movements: [], invalid: [] })
    expect(processSource(raw, config)).toEqual({ movements: [], invalid: [] })
  })

  it('sin libro leído una fuente xlsx no se interpreta como texto', async () => {
    const { raw, workbook } = await load(MOVEMENTS)
    expect(readTable(raw, suggestConfig(raw, workbook)).rows).toEqual([])
  })
})

describe('pista de columnas numéricas', () => {
  it('una columna numérica con el valor 1,234 (texto canónico `1.234`) propone punto decimal y no lo lee como 1234', async () => {
    const { raw, workbook } = await load([['Fecha', 'Concepto', 'Importe'], [{ date: '2024-01-01' }, 'Venta', 1234], [{ date: '2024-01-02' }, 'Compra', -1.234]])
    const config = suggestConfig(raw, workbook)
    expect(config).toMatchObject({ decimalSep: '.', thousandsSep: '' })
    expect(processSource(raw, config, workbook).movements.map((m) => m.amount)).toEqual([1234, -1.23])
  })

  it('una columna de texto con formato europeo sigue proponiendo coma decimal y punto de miles', async () => {
    const { raw, workbook } = await load([['Fecha', 'Concepto', 'Importe'], [{ date: '2024-01-01' }, 'Venta', '-1.234,56 €'], [{ date: '2024-01-02' }, 'Compra', '20,00 €']])
    const config = suggestConfig(raw, workbook)
    expect(config).toMatchObject({ decimalSep: ',', thousandsSep: '.' })
    expect(processSource(raw, config, workbook).movements.map((m) => m.amount)).toEqual([-1234.56, 20])
  })

  it('una tabla CSV no aplica la pista', () => {
    const table = { header: null, rows: [{ line: 1, cells: ['1.234'] }] }
    expect(suggestFormats(table, { date: null, description: null, amount: 0, balance: null })).toMatchObject({ decimalSep: ',', thousandsSep: '.' })
  })
})

describe('fuentes .xlsx guardadas', () => {
  beforeEach(async () => {
    await resetIndexedDb()
    setActivePinia(createPinia())
  })

  const summary = (movements: { date: string; description: string; amount: number; balance: number }[]) =>
    movements.map((m) => [m.date, m.description, m.amount, m.balance])

  it('un .xlsx importado se vuelve a cargar desde IndexedDB con los mismos movimientos', async () => {
    const { raw, workbook } = await load([...PREAMBLE, ...MOVEMENTS])
    const config = suggestConfig(raw, workbook)
    const added = await useSourcesStore().add({ name: 'Ahorro', fileName: 'ahorro.xlsx', raw, hash: 'h-xlsx', config, workbook })
    expect(added.movements).toHaveLength(3)
    expect(added.config).toMatchObject({ fileType: 'xlsx', sheet: 'Movimientos' })

    setActivePinia(createPinia())
    const reloaded = useSourcesStore()
    await reloaded.load()
    expect(reloaded.sources).toHaveLength(1)
    expect(reloaded.sources[0].config).toMatchObject({ fileType: 'xlsx', sheet: 'Movimientos' })
    expect(summary(reloaded.sources[0].movements)).toEqual(summary(added.movements))
  })

  it('sin libro ya leído, add lo lee de los bytes', async () => {
    const { raw, workbook } = await load(MOVEMENTS)
    const added = await useSourcesStore().add({ name: 'Ahorro', fileName: 'ahorro.xlsx', raw, hash: 'h-xlsx', config: suggestConfig(raw, workbook) })
    expect(added.movements).toHaveLength(3)
  })

  it('un CSV guardado sin fileType (anterior al cambio) sigue cargando junto a un .xlsx', async () => {
    const store = useSourcesStore()
    await store.add(newSource('Nómina', csvWith(5)))
    const { raw, workbook } = await load(MOVEMENTS)
    await store.add({ name: 'Ahorro', fileName: 'ahorro.xlsx', raw, hash: 'h-xlsx', config: suggestConfig(raw, workbook), workbook })

    setActivePinia(createPinia())
    const reloaded = useSourcesStore()
    await reloaded.load()
    expect(reloaded.sources.map((s) => [s.name, s.config.fileType, s.movements.length])).toEqual([
      ['Nómina', undefined, 5],
      ['Ahorro', 'xlsx', 3],
    ])
  })
})
