import '@mdi/font/css/materialdesignicons.css'
import 'vuetify/styles'
import { createVuetify, type VuetifyOptions } from 'vuetify'
import { es } from 'vuetify/locale'

export const vuetifyOptions: VuetifyOptions = {
  locale: { locale: 'es', messages: { es } },
  theme: {
    defaultTheme: 'light',
    themes: {
      light: {
        dark: false,
        colors: {
          primary: '#4F46E5',
          secondary: '#0EA5E9',
          background: '#F5F6FB',
          surface: '#FFFFFF',
          // Paleta de datos validada (CVD-safe): azul = ingreso, rojo = gasto, violeta = saldo
          income: '#257DE0',
          expense: '#EC4647',
          balance: '#6A4CE2',
          // Variantes para texto (contraste >= 4.5:1)
          'income-text': '#1B64BE',
          'expense-text': '#C0392B',
          'chart-grid': '#E6E8F0',
        },
      },
      dark: {
        dark: true,
        colors: {
          primary: '#818CF8',
          secondary: '#38BDF8',
          background: '#0F1220',
          surface: '#181C2E',
          income: '#338CED',
          expense: '#EB6263',
          balance: '#9887EF',
          'income-text': '#6AABF1',
          'expense-text': '#F28B8B',
          'chart-grid': '#2A2F45',
        },
      },
    },
  },
  defaults: {
    VCard: { rounded: 'xl', elevation: 0 },
    VBtn: { rounded: 'lg' },
    VTextField: { variant: 'outlined', density: 'comfortable' },
    VSelect: { variant: 'outlined', density: 'comfortable' },
    VAutocomplete: { variant: 'outlined', density: 'comfortable' },
  },
}

export const vuetify = createVuetify(vuetifyOptions)
