import { defineStore } from 'pinia'
import { ref, watch } from 'vue'

export type ThemeName = 'light' | 'dark'
const KEY = 'mb.theme'

function readStoredTheme(): ThemeName | null {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'light' || v === 'dark' ? v : null
  } catch {
    return null
  }
}

function systemTheme(): ThemeName {
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  } catch {
    return 'light'
  }
}

/** Preferencias de interfaz (el tema se recuerda entre sesiones). */
export const useUiStore = defineStore('ui', () => {
  const theme = ref<ThemeName>(readStoredTheme() ?? systemTheme())

  watch(theme, (value) => {
    try {
      localStorage.setItem(KEY, value)
    } catch {
      /* almacenamiento no disponible */
    }
  })

  function toggleTheme(): void {
    theme.value = theme.value === 'dark' ? 'light' : 'dark'
  }

  return { theme, toggleTheme }
})
