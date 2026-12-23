import { describe, it, expect, beforeEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { mount, flushPromises } from '@vue/test-utils'
import { useSourcesStore } from '@/stores/sources'
import { useFiltersStore } from '@/stores/filters'
import FiltersBar from '@/components/FiltersBar.vue'
import { resetIndexedDb, csvWith, newSource } from './helpers'
import { mountOptions } from './vuetify'

beforeEach(async () => {
  await resetIndexedDb()
  setActivePinia(createPinia())
})

async function setup() {
  const sources = useSourcesStore()
  const a = await sources.add(newSource('Cuenta', csvWith(62, '2023-12-31')))
  const b = await sources.add(newSource('Tarjeta crédito', csvWith(10, '2024-01-01')))
  return { sources, filters: useFiltersStore(), a, b }
}

describe('5.1 filtersStore', () => {
  it('rango inclusivo', async () => {
    const { filters } = await setup()
    filters.dateFrom = '2024-01-01'
    filters.dateTo = '2024-01-31'
    const dates = filters.filteredMovements.map((m) => m.date)
    expect(dates).toContain('2024-01-01')
    expect(dates).toContain('2024-01-31')
    expect(dates).not.toContain('2023-12-31')
    expect(dates).not.toContain('2024-02-01')
  })
  it('solo fecha desde', async () => {
    const { filters } = await setup()
    filters.dateFrom = '2024-02-01'
    expect(filters.filteredMovements.every((m) => m.date >= '2024-02-01')).toBe(true)
    expect(filters.filteredMovements.some((m) => m.date === '2024-03-01')).toBe(true)
  })
  it('rango invertido: error y sin filtrar por fecha', async () => {
    const { filters } = await setup()
    filters.dateFrom = '2024-03-01'
    filters.dateTo = '2024-02-01'
    expect(filters.rangeError).toBeTruthy()
    expect(filters.filteredMovements).toHaveLength(72)
  })
  it('todos seleccionados por defecto, quitar un CSV y ninguno', async () => {
    const { filters, b } = await setup()
    expect(filters.selectedSourceIds).toHaveLength(2)
    filters.selectedSourceIds = filters.selectedSourceIds.filter((id) => id !== b.id)
    expect(filters.filteredMovements.some((m) => m.sourceId === b.id)).toBe(false)
    filters.selectedSourceIds = []
    expect(filters.filteredMovements).toEqual([])
  })
  it('un CSV recién importado queda seleccionado', async () => {
    const { filters, sources, b } = await setup()
    filters.selectedSourceIds = filters.selectedSourceIds.filter((id) => id !== b.id)
    const c = await sources.add(newSource('Nuevo', csvWith(3)))
    expect(filters.selectedSourceIds).toContain(c.id)
    expect(filters.selectedSourceIds).not.toContain(b.id)
  })
  it('restablecer', async () => {
    const { filters } = await setup()
    filters.dateFrom = '2024-01-01'
    filters.selectedSourceIds = []
    filters.reset()
    expect(filters.dateFrom).toBeNull()
    expect(filters.dateTo).toBeNull()
    expect(filters.selectedSourceIds).toHaveLength(2)
    expect(filters.isDefault).toBe(true)
  })
})

describe('5.2 FiltersBar', () => {
  it('escribir fechas actualiza el store y el rango invertido muestra error', async () => {
    const { filters } = await setup()
    const wrapper = mount(FiltersBar, mountOptions())
    await flushPromises()
    const inputs = wrapper.findAll('input[placeholder="dd-mm-aaaa"]')
    expect(inputs).toHaveLength(2)
    await inputs[0].setValue('01-03-2024')
    expect(filters.dateFrom).toBe('2024-03-01')
    await inputs[1].setValue('01022024')
    expect(filters.dateTo).toBe('2024-02-01')
    expect(wrapper.text()).toContain('La fecha desde es posterior a la fecha hasta')
    await wrapper.get('[data-testid="reset-filters"]').trigger('click')
    expect(filters.dateFrom).toBeNull()
    expect((inputs[0].element as HTMLInputElement).value).toBe('')
  })
  it('formato inválido muestra error al salir del campo', async () => {
    const { filters } = await setup()
    const wrapper = mount(FiltersBar, mountOptions())
    const input = wrapper.find('input[placeholder="dd-mm-aaaa"]')
    await input.setValue('31-02-2024')
    await input.trigger('blur')
    expect(filters.dateFrom).toBeNull()
    expect(wrapper.text()).toContain('Usa el formato dd-mm-aaaa')
  })
  it('muestra los CSV seleccionados como chips', async () => {
    await setup()
    const wrapper = mount(FiltersBar, mountOptions())
    await flushPromises()
    expect(wrapper.text()).toContain('Cuenta')
    expect(wrapper.text()).toContain('Tarjeta crédito')
  })
  it('el selector se titula "Archivos incluidos" e indica cuando no hay ninguno seleccionado', async () => {
    const { filters } = await setup()
    const wrapper = mount(FiltersBar, mountOptions())
    await flushPromises()
    expect(wrapper.text()).toContain('Archivos incluidos')
    filters.selectedSourceIds = []
    await flushPromises()
    expect(wrapper.find('input[placeholder="Ningún archivo seleccionado"]').exists()).toBe(true)
  })
})
