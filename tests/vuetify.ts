import { createVuetify } from 'vuetify'
import { vuetifyOptions } from '@/plugins/vuetify'
import * as components from 'vuetify/components'
import * as directives from 'vuetify/directives'
import { getActivePinia } from 'pinia'
import { createRouter, createMemoryHistory } from 'vue-router'

export function testVuetify() {
  return createVuetify({ ...vuetifyOptions, components, directives })
}

export function testRouter() {
  return createRouter({ history: createMemoryHistory(), routes: [{ path: '/:p(.*)*', component: { template: '<div />' } }] })
}

/** Opciones de montaje con Vuetify, Pinia activa y router en memoria. */
export function mountOptions(extra: Record<string, unknown> = {}) {
  return {
    attachTo: document.body,
    global: { plugins: [testVuetify(), getActivePinia()!, testRouter()] },
    ...extra,
  }
}
