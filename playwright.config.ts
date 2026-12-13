import { defineConfig, devices } from '@playwright/test'

/**
 * Tests end-to-end contra el build de producción.
 * - Por defecto compila y lo sirve con `vite preview` en el puerto 4173.
 * - Con `E2E_BASE_URL` (p. ej. el contenedor Docker: http://localhost:3000/) se usa esa URL
 *   y no se arranca ningún servidor.
 */
const externalBaseUrl = process.env.E2E_BASE_URL
const baseURL = externalBaseUrl ?? 'http://localhost:4173/'

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL,
    locale: 'es-ES',
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } }],
  webServer: externalBaseUrl
    ? undefined
    : {
        command: 'npm run build && npm run preview -- --port 4173 --strictPort',
        url: 'http://localhost:4173/',
        reuseExistingServer: false,
        timeout: 180_000,
      },
})
