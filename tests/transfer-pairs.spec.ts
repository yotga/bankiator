import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { mount, flushPromises } from '@vue/test-utils'
import { nextTick } from 'vue'
import TransferPairsDialog from '@/components/TransferPairsDialog.vue'
import { useSourcesStore } from '@/stores/sources'
import { resetIndexedDb, newSource } from './helpers'
import { mountOptions } from './vuetify'

beforeEach(async () => {
  await resetIndexedDb()
  setActivePinia(createPinia())
  document.body.innerHTML = ''
})

const NOMINA = [
  'Fecha;Concepto;Importe;Saldo',
  '01/03/2024;Nómina;2.000,00;2.000,00',
  '02/03/2024;TRANSFERENCIA A AHORRO;-500,00;1.500,00',
  '10/03/2024;Traspaso a tarjeta;-120,50;1.379,50',
  '15/03/2024;Mercadona;-45,90;1.333,60',
].join('\n')
const AHORRO = [
  'Fecha;Concepto;Importe;Saldo',
  '04/03/2024;TRANSFERENCIA RECIBIDA;500,00;500,00',
  '21/03/2024;Intereses;45,90;545,90',
].join('\n')
const TARJETA = ['Fecha;Concepto;Importe;Saldo', '10/03/2024;Recarga desde nómina;120,50;120,50'].join('\n')

async function setup(csvs: [string, string][] = [['Nómina', NOMINA], ['Ahorro', AHORRO], ['Tarjeta', TARJETA]]) {
  const store = useSourcesStore()
  for (const [name, csv] of csvs) await store.add(newSource(name, csv))
  const w = mount(TransferPairsDialog, mountOptions({ props: { modelValue: true, 'onUpdate:modelValue': (v: boolean) => w.setProps({ modelValue: v }) } }))
  await flushPromises()
  return { w, store }
}
const dialog = () => document.querySelector('[data-testid="transfers-dialog"]')
const all = (sel: string) => [...document.querySelectorAll<HTMLElement>(`[data-testid="${sel}"]`)]
const click = async (sel: string) => {
  document.querySelector<HTMLElement>(`[data-testid="${sel}"]`)!.click()
  await flushPromises()
  await nextTick()
}
const byDesc = (store: ReturnType<typeof useSourcesStore>, d: string) => store.allMovements.find((m) => m.description === d)!

describe('revisión de los pares en la modal', () => {
  it('recuento de pares y movimientos', async () => {
    await setup()
    expect(all('transfers-count')[0].textContent).toMatch(/2\s+pares\s+·\s+4\s+movimientos/)
    expect(all('transfer-pair')).toHaveLength(2)
  })

  it('contenido de cada par, ordenados por fecha del gasto descendente', async () => {
    await setup()
    const [first, second] = all('transfer-pair')
    expect(first.textContent).toContain('10-03-2024')
    expect(first.textContent).toContain('Recarga desde nómina')
    expect(first.textContent).toContain('Mismo día')
    const text = second.textContent!
    for (const s of ['02-03-2024', 'TRANSFERENCIA A AHORRO', '-500,00 €', 'Nómina', '04-03-2024', 'TRANSFERENCIA RECIBIDA', '500,00 €', 'Ahorro', '2 días']) {
      expect(text).toContain(s)
    }
    // Mercadona -45,90 (15-03) e Intereses 45,90 (21-03) están a 6 días: no forman par
    expect(dialog()!.textContent).not.toContain('Mercadona')
  })

  it('indica los movimientos ya no visibles', async () => {
    const store = useSourcesStore()
    await store.add(newSource('Nómina', NOMINA))
    await store.add(newSource('Ahorro', AHORRO))
    await store.setHidden([byDesc(store, 'TRANSFERENCIA A AHORRO').id], true)
    mount(TransferPairsDialog, mountOptions({ props: { modelValue: true } }))
    await flushPromises()
    const states = all('transfer-movement').map((el) => el.dataset.hidden)
    expect(states).toEqual(['true', 'false'])
  })

  it('sin pares: mensaje y sin acciones de visibilidad', async () => {
    await setup([['Nómina', NOMINA]])
    expect(all('transfers-empty')).toHaveLength(1)
    expect(all('transfers-hide')).toHaveLength(0)
    expect(all('transfers-show')).toHaveLength(0)
    expect(all('transfers-close')).toHaveLength(1)
  })
})

describe('cambiar la visibilidad de todos los pares', () => {
  it('Ocultar todos: oculta los 4 movimientos de los pares y ningún otro, y cierra', async () => {
    const { w, store } = await setup()
    await click('transfers-hide')
    await vi.waitFor(() => expect(w.emitted('update:modelValue')).toBeTruthy())
    const hidden = store.allMovements.filter((m) => m.hidden).map((m) => m.description).sort()
    expect(hidden).toEqual(['Recarga desde nómina', 'TRANSFERENCIA A AHORRO', 'TRANSFERENCIA RECIBIDA', 'Traspaso a tarjeta'])
    expect(w.emitted('update:modelValue')!.at(-1)).toEqual([false])
  })

  it('Mostrar todos: los vuelve visibles', async () => {
    const store = useSourcesStore()
    await store.add(newSource('Nómina', NOMINA))
    await store.add(newSource('Ahorro', AHORRO))
    await store.setHidden(store.allMovements.map((m) => m.id), true)
    mount(TransferPairsDialog, mountOptions({ props: { modelValue: true } }))
    await flushPromises()
    await click('transfers-show')
    await vi.waitFor(() => expect(byDesc(store, 'TRANSFERENCIA A AHORRO').hidden).toBeUndefined())
    expect(byDesc(store, 'TRANSFERENCIA A AHORRO').hidden).toBeUndefined()
    expect(byDesc(store, 'TRANSFERENCIA RECIBIDA').hidden).toBeUndefined()
    // El resto sigue oculto
    expect(byDesc(store, 'Mercadona').hidden).toBe(true)
  })

  it('cerrar sin aplicar no cambia nada', async () => {
    const { w, store } = await setup()
    await click('transfers-close')
    expect(store.allMovements.some((m) => m.hidden)).toBe(false)
    expect(w.emitted('update:modelValue')!.at(-1)).toEqual([false])
  })

  it('error al guardar: la modal sigue abierta con el error y nada cambia', async () => {
    const { w, store } = await setup()
    vi.spyOn(store, 'setHidden').mockRejectedValueOnce(new Error('Fallo de almacenamiento'))
    await click('transfers-hide')
    await vi.waitFor(() => expect(all('transfers-error')).toHaveLength(1))
    expect(all('transfers-error')[0].textContent).toContain('Fallo de almacenamiento')
    expect(w.emitted('update:modelValue')).toBeUndefined()
    expect(store.allMovements.some((m) => m.hidden)).toBe(false)
  })

  it('persiste tras recargar el store', async () => {
    const { store } = await setup()
    await click('transfers-hide')
    await vi.waitFor(() => expect(store.allMovements.filter((m) => m.hidden)).toHaveLength(4))
    setActivePinia(createPinia())
    const reloaded = useSourcesStore()
    await reloaded.load()
    expect(reloaded.allMovements.filter((m) => m.hidden)).toHaveLength(4)
  })
})
