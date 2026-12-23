import { describe, it, expect, beforeEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { mount, flushPromises } from '@vue/test-utils'
import { createRouter, createMemoryHistory } from 'vue-router'
import App from '@/App.vue'
import { routes } from '@/router'
import { resetIndexedDb } from './helpers'
import { testVuetify } from './vuetify'

beforeEach(async () => {
  await resetIndexedDb()
  setActivePinia(createPinia())
  document.body.innerHTML = ''
})

describe('navegación de la aplicación', () => {
  it('la opción "Archivos" lleva a la pantalla de archivos importados y queda marcada como activa', async () => {
    const router = createRouter({ history: createMemoryHistory(), routes })
    await router.push('/dashboard')
    const w = mount(App, { attachTo: document.body, global: { plugins: [testVuetify(), createPinia(), router] } })
    await flushPromises()
    const nav = w.get('[data-testid="nav"]')
    const item = nav.findAll('a').find((a) => a.text().includes('Archivos'))
    expect(item).toBeDefined()
    expect(nav.text()).not.toContain('CSV')
    await router.push(item!.attributes('href')!.replace(/^#/, ''))
    await flushPromises()
    expect(router.currentRoute.value.name).toBe('sources')
    expect(document.title).toBe('Archivos importados · Movimientos bancarios')
    expect(nav.findAll('a').find((a) => a.text().includes('Archivos'))!.classes()).toContain('v-list-item--active')
  })
})
