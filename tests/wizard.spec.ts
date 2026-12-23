import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils'
import { nextTick } from 'vue'
import ImportWizard from '@/components/ImportWizard.vue'
import { useSourcesStore } from '@/stores/sources'
import { useImportQueue, delimitedTextError, prepareFile } from '@/stores/importQueue'
import { hashContent } from '@/domain/import'
import { resetIndexedDb, enc, newSource, csvWith } from './helpers'
import { mountOptions } from './vuetify'
import { buildXlsx } from './xlsx-builder'
import type { ImportConfig } from '@/domain/types'

beforeEach(async () => {
  await resetIndexedDb()
  setActivePinia(createPinia())
  document.body.innerHTML = ''
})

const CSV = 'Fecha;Concepto;Importe;Saldo\n01/01/2024;Nómina;1.500,00;1.500,00\n02/01/2024;Mercadona;-45,90;1.454,10\n03/01/2024;Error;n/a;1.454,10\n'

async function mountWizard(text = CSV, fileName = 'movimientos_bbva_2024.csv') {
  const raw = enc(text)
  const wrapper = mount(ImportWizard, mountOptions({ props: { file: { fileName, raw, hash: await hashContent(raw) } } }))
  await flushPromises()
  return wrapper
}

type WizardVm = { step: number; config: ImportConfig; name: string; canAdvance: boolean }
const vm = (w: VueWrapper) => w.vm as unknown as WizardVm
const next = async (w: VueWrapper) => {
  await w.get('[data-testid="wizard-next"]').trigger('click')
  await flushPromises()
}
const nextDisabled = (w: VueWrapper) => w.get('[data-testid="wizard-next"]').attributes('disabled') !== undefined

describe('6.1 paso 1: nombre, formato y duplicados', () => {
  it('nombre prerrellenado desde el archivo', async () => {
    const w = await mountWizard()
    expect((w.get('[data-testid="source-name"] input').element as HTMLInputElement).value).toBe('movimientos_bbva_2024')
    expect(w.get('.v-card-title').text()).toBe('Importar archivo')
    expect(w.get('[data-testid="source-name"]').text()).toContain('Nombre del archivo')
    expect(w.get('[data-testid="raw-preview"]').text()).toContain('Mercadona')
  })
  it('nombre duplicado: error y no avanza', async () => {
    await useSourcesStore().add(newSource('BBVA', csvWith(1)))
    const w = await mountWizard()
    await w.get('[data-testid="source-name"] input').setValue('bbva')
    expect(w.text()).toContain('Ya existe un archivo importado con ese nombre')
    expect(nextDisabled(w)).toBe(true)
  })
  it('nombre vacío no avanza', async () => {
    const w = await mountWizard()
    await w.get('[data-testid="source-name"] input').setValue('  ')
    expect(nextDisabled(w)).toBe(true)
  })
  it('aviso de archivo ya importado: continuar o cancelar', async () => {
    const raw = enc(CSV)
    await useSourcesStore().add({ ...newSource('BBVA nómina', CSV), hash: await hashContent(raw) })
    const w = await mountWizard()
    expect(w.get('[data-testid="duplicate-warning"]').text()).toContain('BBVA nómina')
    await w.get('[data-testid="source-name"] input').setValue('Otro nombre')
    expect(nextDisabled(w)).toBe(true)
    await w.get('[data-testid="duplicate-continue"]').trigger('click')
    expect(nextDisabled(w)).toBe(false)
    await w.get('[data-testid="duplicate-cancel"]').trigger('click')
    expect(w.emitted('close')?.[0]).toEqual([false])
  })
  it('la vista previa se actualiza al cambiar filas a ignorar', async () => {
    const w = await mountWizard('Banco X\nCuenta 1\nFecha;Concepto;Importe\n01/01/2024;A;1,00\n02/01/2024;B;2,00\n')
    expect(vm(w).config.skipRows).toBe(2)
    expect(w.get('[data-testid="raw-preview"] thead').text()).toContain('Concepto')
    await w.get('[data-testid="skip-rows"] input').setValue('0')
    await nextTick()
    expect(w.get('[data-testid="raw-preview"] thead').text()).not.toContain('Concepto')
  })
})

describe('6.2 paso 2: mapeo', () => {
  it('no avanza sin importe, sí sin saldo', async () => {
    const w = await mountWizard()
    await next(w)
    expect(vm(w).step).toBe(2)
    expect(vm(w).config.columns).toEqual({ date: 0, description: 1, amount: 2, balance: 3 })

    vm(w).config.columns.amount = null
    await nextTick()
    expect(nextDisabled(w)).toBe(true)
    expect(w.text()).toContain('Falta asignar la columna de importe')

    vm(w).config.columns.amount = 2
    vm(w).config.columns.balance = null
    await nextTick()
    expect(nextDisabled(w)).toBe(false)
    expect(w.get('[data-testid="balance-computed-info"]').text()).toContain('se calculará')
  })
  it('no permite columnas repetidas', async () => {
    const w = await mountWizard()
    await next(w)
    vm(w).config.columns.description = 0
    await nextTick()
    expect(nextDisabled(w)).toBe(true)
  })
})

describe('6.3 paso 3: formatos', () => {
  it('el ejemplo cambia con el formato', async () => {
    const w = await mountWizard()
    await next(w)
    await next(w)
    expect(vm(w).step).toBe(3)
    expect(w.get('[data-testid="sample-amount"]').text()).toContain('1.500,00 €')
    expect(w.get('[data-testid="sample-date"]').text()).toContain('01-01-2024')

    vm(w).config.decimalSep = '.'
    vm(w).config.thousandsSep = ','
    await nextTick()
    expect(w.get('[data-testid="sample-amount"]').text()).toContain('1,50 €')

    vm(w).config.dateFormat = 'aaaa-mm-dd'
    await nextTick()
    expect(w.get('[data-testid="sample-date"]').text()).toContain('No válida')

    vm(w).config.decimalSep = ','
    vm(w).config.thousandsSep = '.'
    vm(w).config.invertSign = true
    await nextTick()
    expect(w.get('[data-testid="sample-amount"]').text()).toContain('-1.500,00 €')
  })
})

describe('6.4 paso 4: revisión y confirmación', () => {
  it('confirma importando solo las filas válidas', async () => {
    const w = await mountWizard()
    await next(w)
    await next(w)
    await next(w)
    expect(vm(w).step).toBe(4)
    expect(w.get('[data-testid="valid-count"]').text()).toContain('2 filas válidas')
    expect(w.get('[data-testid="invalid-count"]').text()).toContain('1 filas no válidas')
    expect(w.get('[data-testid="normalized-preview"]').text()).toContain('-45,90 €')
    expect(w.get('[data-testid="normalized-preview"]').text()).toContain('02-01-2024')
    await next(w)
    await vi.waitFor(() => expect(w.emitted('close')).toBeTruthy())
    const store = useSourcesStore()
    expect(store.allMovements).toHaveLength(2)
    expect(store.summaries[0].name).toBe('movimientos_bbva_2024')
    expect(w.emitted('close')?.[0]).toEqual([true])
  })
  it('sin filas válidas no se puede confirmar', async () => {
    const w = await mountWizard()
    await next(w)
    await next(w)
    vm(w).config.dateFormat = 'aaaa-mm-dd'
    await next(w)
    expect(w.find('[data-testid="no-valid-rows"]').exists()).toBe(true)
    expect(nextDisabled(w)).toBe(true)
  })
  it('cancelar no añade nada', async () => {
    const w = await mountWizard()
    await next(w)
    await next(w)
    await next(w)
    await w.get('[data-testid="wizard-cancel"]').trigger('click')
    expect(w.emitted('close')?.[0]).toEqual([false])
    expect(useSourcesStore().hasData).toBe(false)
  })
  it('atrás vuelve al paso anterior', async () => {
    const w = await mountWizard()
    await next(w)
    await w.get('[data-testid="wizard-back"]').trigger('click')
    expect(vm(w).step).toBe(1)
  })
})

describe('asistente con un libro .xlsx', () => {
  const book = () =>
    buildXlsx([
      { name: 'Resumen', rows: [] },
      {
        name: 'Movimientos',
        rows: [
          ['Extracto'],
          ['Fecha', 'Concepto', 'Importe', 'Saldo'],
          [{ date: '2024-01-02' }, 'Nómina', { currency: 1500 }, { currency: 1500 }],
          [{ date: '2024-01-05' }, 'Mercadona', { currency: -45.9 }, { currency: 1454.1 }],
        ],
      },
      {
        name: 'Tarjeta',
        rows: [
          ['F. operación', 'Descripción', 'Cantidad'],
          ['03/02/2024', 'Gasolinera', '-60,00'],
          ['04/02/2024', 'Librería', '-12,50'],
        ],
      },
    ])

  async function mountXlsxWizard(fileName = 'extracto_enero.xlsx') {
    const prepared = await prepareFile(fileName, book())
    if (!prepared.ok) throw new Error(prepared.error)
    const wrapper = mount(ImportWizard, mountOptions({ props: { file: prepared.file } }))
    await flushPromises()
    return wrapper
  }

  it('nombre por defecto sin la extensión .xlsx', async () => {
    const w = await mountXlsxWizard()
    expect((w.get('[data-testid="source-name"] input').element as HTMLInputElement).value).toBe('extracto_enero')
  })

  it('muestra la elección de hoja y no muestra delimitador ni codificación', async () => {
    const w = await mountXlsxWizard()
    expect(w.find('[data-testid="sheet"]').exists()).toBe(true)
    expect(w.find('[data-testid="delimiter"]').exists()).toBe(false)
    expect(w.find('[data-testid="encoding"]').exists()).toBe(false)
    expect(vm(w).config).toMatchObject({ sheet: 'Movimientos', skipRows: 1, hasHeader: true })
    expect(w.get('[data-testid="raw-preview"]').text()).toContain('Mercadona')
    expect(w.get('[data-testid="raw-preview"]').text()).toContain('2024-01-02')
  })

  it('al cambiar de hoja se ven sus filas y se vuelven a proponer cabecera, filas a ignorar, mapeo y formatos', async () => {
    const w = await mountXlsxWizard()
    vm(w).config.sheet = 'Tarjeta'
    await flushPromises()
    expect(w.get('[data-testid="raw-preview"]').text()).toContain('Gasolinera')
    expect(w.get('[data-testid="raw-preview"]').text()).not.toContain('Mercadona')
    expect(vm(w).config).toMatchObject({
      skipRows: 0,
      hasHeader: true,
      columns: { date: 0, description: 1, amount: 2, balance: null },
      decimalSep: ',',
      dateFormat: 'dd/mm/aaaa',
    })
  })

  it('confirma y guarda la fuente con el tipo y la hoja', async () => {
    const w = await mountXlsxWizard()
    await next(w)
    await next(w)
    await next(w)
    expect(w.get('[data-testid="valid-count"]').text()).toContain('2 filas válidas')
    expect(w.get('[data-testid="normalized-preview"]').text()).toContain('-45,90 €')
    await next(w)
    await vi.waitFor(() => expect(w.emitted('close')?.[0]).toEqual([true]))
    const store = useSourcesStore()
    expect(store.sources[0].config).toMatchObject({ fileType: 'xlsx', sheet: 'Movimientos' })
    expect(store.allMovements.map((m) => m.amount)).toEqual([1500, -45.9])
  })
})

describe('6.5 cola de importación', () => {
  const file = (name: string, content: string | Uint8Array<ArrayBuffer>) => new File([content], name)

  it('procesa archivos de uno en uno y descarta los que no son texto delimitado', async () => {
    const q = useImportQueue()
    q.enqueue([file('a.csv', CSV), file('imagen.png', new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 1, 2, 3])), file('b.csv', CSV.replace('Nómina', 'Otra'))])
    await flushPromises()
    await new Promise((r) => setTimeout(r, 20))
    expect(q.current?.fileName).toBe('a.csv')
    expect(q.queue).toHaveLength(2)
    q.finishCurrent()
    await new Promise((r) => setTimeout(r, 20))
    expect(q.current?.fileName).toBe('b.csv')
    expect(q.errors).toHaveLength(1)
    expect(q.errors[0]).toContain('imagen.png')
    q.finishCurrent()
    await new Promise((r) => setTimeout(r, 20))
    expect(q.current).toBeNull()
  })
  it('acepta .xlsx y descarta .xls antiguos y libros vacíos, continuando con los siguientes', async () => {
    const q = useImportQueue()
    const xlsx = new Uint8Array(buildXlsx([{ name: 'Movimientos', rows: [['Fecha', 'Concepto', 'Importe'], [{ date: '2024-01-01' }, 'Nómina', 1500]] }]))
    const empty = new Uint8Array(buildXlsx([{ name: 'Hoja1', rows: [] }]))
    const xls = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0, 0, 0])
    q.enqueue([file('a.csv', CSV), file('extracto.xlsx', xlsx), file('viejo.xls', xls), file('vacio.xlsx', empty), file('roto.xlsx', new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]))])
    await vi.waitFor(() => expect(q.current?.fileName).toBe('a.csv'))
    expect(q.current?.kind).toBe('csv')
    q.finishCurrent()
    await vi.waitFor(() => expect(q.current?.fileName).toBe('extracto.xlsx'))
    expect(q.current?.kind).toBe('xlsx')
    expect(q.current?.workbook?.sheets.map((s) => s.name)).toEqual(['Movimientos'])
    q.finishCurrent()
    await vi.waitFor(() => expect(q.busy).toBe(false))
    expect(q.current).toBeNull()
    expect(q.errors).toHaveLength(3)
    expect(q.errors[0]).toMatch(/viejo\.xls.*solo se admiten libros \.xlsx/)
    expect(q.errors[1]).toMatch(/vacio\.xlsx.*ninguna hoja con datos/)
    expect(q.errors[2]).toMatch(/roto\.xlsx.*no se puede abrir/)
  })
  it('detecta archivos no delimitados', () => {
    expect(delimitedTextError(enc(''))).toMatch(/vacío/)
    expect(delimitedTextError(enc('solo una línea de texto\notra línea'))).toMatch(/delimitador/)
    expect(delimitedTextError(enc(CSV))).toBeNull()
  })
})
