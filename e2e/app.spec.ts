import { test, expect, type Page, type BrowserContext } from '@playwright/test'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SAMPLES = ['banco_europeo_con_saldo.csv', 'cuenta_anglosajona.csv', 'tarjeta_sin_saldo_win1252.csv'].map((f) => path.join(ROOT, 'samples', f))
/** Valores calculados de forma independiente a partir de los 3 CSV de ejemplo. */
const EXPECTED_STATS = ['26.120,07 €', '29.177,61 €', '15.907,94 €']

/** Navega con el menú (lateral en escritorio, inferior en móvil), como un usuario. */
async function go(page: Page, route: 'dashboard' | 'movements' | 'categories' | 'sources') {
  const side = page.getByTestId(`nav-${route}`)
  await ((await side.isVisible()) ? side : page.getByTestId(`bnav-${route}`)).click()
  await expect(page).toHaveURL(new RegExp(`#/${route}$`))
  // La transición de empuje mantiene la página saliente en el DOM hasta que termina
  await expect(page.locator('.page-leave-active')).toHaveCount(0)
}

/**
 * Importa los archivos indicados aceptando las propuestas del asistente.
 * Con `reuseOpenWizard` se continúa con un asistente ya abierto para esos archivos.
 */
async function importFiles(page: Page, files: string[], { reuseOpenWizard = false } = {}) {
  if (!reuseOpenWizard) {
    await page.goto('./#/sources')
    await expect(page.getByTestId('dropzone')).toBeVisible()
    await page.setInputFiles('[data-testid="file-input"]', files)
  }
  const wizard = page.getByTestId('import-wizard')
  for (const [i, file] of files.entries()) {
    await expect(wizard.locator('.v-card-subtitle').first()).toHaveText(path.basename(file))
    for (const next of ['Columnas', 'Formatos', 'Revisión']) {
      await page.getByTestId('wizard-next').click()
      await expect(wizard.locator('.v-stepper-item--selected')).toContainText(next)
    }
    await expect(page.getByTestId('wizard-next')).toBeEnabled()
    await page.getByTestId('wizard-next').click() // Importar
    // La cola abre el siguiente archivo; tras el último, el asistente se cierra
    if (i < files.length - 1) await expect(wizard.locator('.v-card-subtitle').first()).toHaveText(path.basename(files[i + 1]))
    else await expect(wizard).toBeHidden()
  }
  await expect(page.getByTestId('source-card')).toHaveCount(files.length)
}

/** Registra cualquier petición a un origen distinto del de la app (`baseURL`). */
function trackExternalRequests(context: BrowserContext, baseURL: string | undefined): string[] {
  const appHost = new URL(baseURL!).host
  const external: string[] = []
  context.on('request', (r) => {
    const url = new URL(r.url())
    if (url.protocol.startsWith('http') && url.host !== appHost) external.push(r.url())
  })
  return external
}

test('primer uso, importación secuencial de 3 CSV y contadores del dashboard', async ({ page, context, baseURL }) => {
  const external = trackExternalRequests(context, baseURL)
  const errors: string[] = []
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))

  await page.goto('./')
  await expect(page.getByText('Bienvenido a tus movimientos bancarios')).toBeVisible()

  await importFiles(page, SAMPLES)
  await expect(page.getByTestId('balance-origin')).toHaveText(['Saldo del archivo', 'Saldo del archivo', 'Saldo calculado'])

  await go(page, 'dashboard')
  await expect(page.getByTestId('nav-dashboard')).toHaveClass(/v-list-item--active/)
  await expect(page.getByTestId('stat-value')).toHaveText(EXPECTED_STATS)
  for (const id of ['chart-income', 'chart-expense', 'chart-net', 'chart-balance', 'chart-account-income', 'chart-account-expense', 'chart-category-pie', 'chart-category-monthly']) {
    await expect(page.getByTestId(id).locator('canvas').first()).toBeVisible()
  }

  // Importación sin tráfico de red y sin errores (incluida la CSP)
  expect(external).toEqual([])
  expect(errors).toEqual([])
})

test('importación de un Excel .xlsx: hoja y preámbulo propuestos y contadores del dashboard', async ({ page, context, baseURL }) => {
  const external = trackExternalRequests(context, baseURL)
  const errors: string[] = []
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()))
  const xlsx = path.join(ROOT, 'samples', 'extracto_excel.xlsx')

  await page.goto('./#/sources')
  await page.setInputFiles('[data-testid="file-input"]', [xlsx])
  const wizard = page.getByTestId('import-wizard')
  await expect(wizard.locator('.v-card-title').first()).toHaveText('Importar archivo')
  // Se propone la hoja con datos (la primera está vacía) y se salta el preámbulo del banco
  await expect(page.getByTestId('sheet')).toContainText('Movimientos')
  await expect(page.getByTestId('delimiter')).toHaveCount(0)
  await expect(page.getByTestId('raw-preview')).toContainText('Nómina enero')
  await expect(page.getByTestId('raw-preview')).not.toContainText('Banco de ejemplo')

  await importFiles(page, [xlsx], { reuseOpenWizard: true })
  await go(page, 'sources')
  await expect(page.getByTestId('nav-sources')).toHaveText(/Archivos/)
  await expect(page.getByTestId('source-card')).toContainText('extracto_excel')

  await go(page, 'dashboard')
  // Saldo, ingresos y gastos calculados a mano a partir de samples/extracto_excel.xlsx
  await expect(page.getByTestId('stat-value')).toHaveText(['5.102,45 €', '5.150,00 €', '1.047,55 €'])

  // La librería de Excel se carga desde la propia app, sin peticiones a terceros ni errores de CSP
  expect(external).toEqual([])
  expect(errors).toEqual([])
})

test('tooltip de gráfico con mes mm-aaaa e importe formateado', async ({ page }) => {
  await importFiles(page, SAMPLES)
  await go(page, 'dashboard')
  const canvas = page.getByTestId('chart-expense').locator('canvas').first()
  await expect(canvas).toBeVisible()
  await page.waitForTimeout(500)
  const box = (await canvas.boundingBox())!
  await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.4)
  const tooltip = page.locator('div', { hasText: /^\d{2}-2024\s+-?[\d.]+,\d{2} €$/ }).last()
  await expect(tooltip).toBeVisible()
  // Los gastos se representan como salidas (valores negativos)
  await expect(tooltip).toContainText('-')
})

test('filtros compartidos entre dashboard y listado con actualización inmediata', async ({ page }) => {
  await importFiles(page, SAMPLES)
  await go(page, 'dashboard')
  await expect(page.getByTestId('stat-value')).toHaveText(EXPECTED_STATS)

  const from = page.getByTestId('date-from').locator('input[placeholder="dd-mm-aaaa"]')
  const to = page.getByTestId('date-to').locator('input[placeholder="dd-mm-aaaa"]')
  await from.fill('01-03-2024')
  await to.fill('31-03-2024')
  await expect(page.getByTestId('stat-value').first()).not.toHaveText(EXPECTED_STATS[0])

  await go(page, 'movements')
  await expect(page.getByTestId('date-from').locator('input[placeholder="dd-mm-aaaa"]')).toHaveValue('01-03-2024')
  const firstCells = page.locator('[data-testid="movements-table"] tbody tr td:nth-child(2)')
  await expect(firstCells.first()).toHaveText(/^\d{2}-03-2024$/)
  const dates = await firstCells.allInnerTexts()
  expect(dates.length).toBeGreaterThan(0)
  for (const d of dates) expect(d).toMatch(/^\d{2}-03-2024$/)

  await page.getByTestId('reset-filters').click()
  await expect(page.getByTestId('movements-total')).toHaveText('139 movimientos')
})

test('categorías: configurar, recalcular desde el listado y persistir', async ({ page }) => {
  await importFiles(page, SAMPLES)
  await go(page, 'categories')
  await page.reload()
  await expect(page).toHaveURL(/#\/categories$/)
  await expect(page.getByTestId('nav-categories')).toHaveClass(/v-list-item--active/)
  await expect(page.getByTestId('category-card')).toHaveCount(9)

  // Nueva categoría con una palabra que coincide con movimientos hoy desconocidos
  await page.getByTestId('add-category').click()
  await page.getByTestId('category-name-input').locator('input').fill('Combustible')
  await page.getByTestId('category-name-confirm').click()
  const card = page.locator('[data-testid="category-card"][data-name="Combustible"]')
  await expect(card.getByTestId('category-order').locator('input')).toHaveValue('10')
  await card.getByTestId('category-word-input').locator('input').fill('repsol')
  await card.getByTestId('category-word-input').locator('input').press('Enter')
  await expect(card.getByTestId('category-word')).toHaveText(['repsol'])
  await expect(page.getByTestId('recalc-alert')).toBeVisible()

  // Sin recalcular, los movimientos siguen como Desconocida
  await go(page, 'movements')
  await expect(page.getByTestId('recalc-alert')).toBeVisible()
  await page.getByTestId('search').locator('input').fill('repsol')
  const categories = page.getByTestId('movement-category')
  await expect(categories.first()).toHaveText('Desconocida')
  await page.getByTestId('recalc').click()
  await expect(page.getByTestId('recalc-alert')).toBeHidden()
  await expect(categories.first()).toHaveText('Combustible')
  for (const c of await categories.allInnerTexts()) expect(c.trim()).toBe('Combustible')
  await expect(page.getByTestId('search').locator('input')).toHaveValue('repsol')

  // Persistencia tras recargar
  await page.reload()
  await page.getByTestId('search').locator('input').fill('repsol')
  await expect(page.getByTestId('movement-category').first()).toHaveText('Combustible')
  await expect(page.getByTestId('recalc-alert')).toBeHidden()
  await go(page, 'categories')
  await expect(page.locator('[data-testid="category-card"][data-name="Combustible"]').getByTestId('category-word')).toHaveText(['repsol'])
})

test('transiciones, y sin animación con movimiento reducido', async ({ page }) => {
  await importFiles(page, SAMPLES)
  await go(page, 'dashboard')
  const animation = () => page.evaluate(() => getComputedStyle(document.querySelector('.stagger')!).animationName)
  await expect.poll(animation).toBe('mb-fade-up')
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await go(page, 'movements')
  await expect(page.getByTestId('movements-table')).toBeVisible()
  await expect.poll(animation).toBe('none')
})

test('tema oscuro y datos persisten tras recargar', async ({ page }) => {
  await importFiles(page, [SAMPLES[0]])
  await go(page, 'dashboard')
  await page.getByTestId('theme-toggle').click()
  await page.reload()
  await expect(page.locator('.v-application')).toHaveClass(/v-theme--dark/)
  await expect(page.getByTestId('stat-value').first()).toHaveText('5.599,21 €')
})

test('funciona sin conexión tras la primera carga', async ({ page, context }) => {
  await importFiles(page, SAMPLES)
  await go(page, 'dashboard')
  // Basta con que el service worker esté activo (precache completo): en la siguiente carga sirve la app
  await page.evaluate(async () => (await navigator.serviceWorker.ready).active?.state)

  await context.setOffline(true)
  await page.reload()
  await expect(page.getByTestId('stat-value')).toHaveText(EXPECTED_STATS)
  await go(page, 'sources')
  await page.setInputFiles('[data-testid="file-input"]', [SAMPLES[0]])
  await expect(page.getByTestId('duplicate-warning')).toBeVisible()
  await page.getByTestId('wizard-cancel').click()
  await context.setOffline(false)
})

test('listado: totales fijos al desplazarse, filtro de tipo y búsqueda', async ({ page }) => {
  await importFiles(page, SAMPLES)
  await go(page, 'movements')
  const values = page.getByTestId('total-value')
  await expect(values).toHaveCount(3)

  // Página de 250 filas y desplazamiento hasta el final: los totales siguen a la vista
  await page.locator('.v-data-table-footer__items-per-page .v-select').click()
  await page.getByRole('option', { name: '250' }).click()
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  await expect(page.getByTestId('movements-table').locator('.v-data-table-footer')).toBeInViewport()
  await expect(page.getByTestId('list-totals')).toBeInViewport({ ratio: 1 })
  const totalsBox = (await page.getByTestId('list-totals').boundingBox())!
  const barBox = (await page.locator('.app-bar').boundingBox())!
  expect(totalsBox.y).toBeGreaterThanOrEqual(barBox.y + barBox.height - 1)

  // Filtro de tipo: Ingresos deja los gastos a 0 y el balance igual a los ingresos
  const all = await values.allInnerTexts()
  await page.getByTestId('type-income').click()
  await expect(values.nth(1)).toHaveText('0,00 €')
  await expect(values.nth(0)).toHaveText(all[0])
  await expect(values.nth(2)).toHaveText(all[0])
  await page.getByTestId('type-all').click()
  await expect(values).toHaveText(all)

  // La búsqueda recalcula los totales sobre las filas que quedan
  await page.getByTestId('search').locator('input').fill('zzzz-sin-resultados')
  await expect(values).toHaveText(['0,00 €', '0,00 €', '0,00 €'])
})

/** "1.234,56 €" → 1234.56 */
const parseAmount = (text: string) => Number(text.replace(/[^\d,-]/g, '').replace(',', '.'))
const fmtAmount = (n: number) => `${new Intl.NumberFormat('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: 'always' }).format(n)} €`

test('editar la fecha de un movimiento: persiste tras recargar y cambia el mes en el dashboard', async ({ page }) => {
  await importFiles(page, SAMPLES)
  await go(page, 'movements')
  const setRange = async (from: string, to: string) => {
    await page.getByTestId('date-from').locator('input[placeholder="dd-mm-aaaa"]').fill(from)
    await page.getByTestId('date-to').locator('input[placeholder="dd-mm-aaaa"]').fill(to)
  }
  await setRange('01-03-2024', '31-03-2024')
  await page.getByTestId('type-income').click()
  const values = page.getByTestId('total-value')
  const marchIncome = parseAmount(await values.first().innerText())

  // Primer ingreso de marzo: se mueve a febrero
  const row = page.locator('[data-testid="movements-table"] tbody tr').first()
  const description = await row.locator('td').nth(2).innerText()
  const amount = parseAmount(await row.locator('td').nth(3).innerText())
  const original = await row.locator('td').nth(1).innerText()
  await row.getByTestId('edit-date').click()
  const dialog = page.getByTestId('edit-date-dialog')
  await dialog.getByTestId('edit-date-field').locator('input').fill('15-02-2024')
  await dialog.getByTestId('edit-date-save').click()
  await expect(dialog).toBeHidden()
  const expectedMarch = fmtAmount(Math.round((marchIncome - amount) * 100) / 100)
  await expect(values.first()).toHaveText(expectedMarch)

  // Tras recargar: la fecha editada y su marca persisten
  await page.reload()
  await go(page, 'movements')
  await setRange('01-02-2024', '29-02-2024')
  await page.getByTestId('search').locator('input').fill(description)
  const edited = page.locator('[data-testid="movements-table"] tbody tr', { hasText: '15-02-2024' }).first()
  await expect(edited).toBeVisible()
  await expect(edited.getByTestId('date-edited')).toHaveAttribute('data-original', original)

  // El dashboard cuenta el ingreso en febrero y no en marzo
  await go(page, 'dashboard')
  await setRange('01-03-2024', '31-03-2024')
  await expect(page.getByTestId('stat-income').getByTestId('stat-value')).toHaveText(expectedMarch)
})

test('ocultar traspasos: no cuentan en el dashboard, el saldo no cambia y persisten tras recargar', async ({ page }) => {
  await importFiles(page, SAMPLES.slice(0, 2))
  await go(page, 'dashboard')
  const stat = (color: 'balance' | 'income' | 'expense') => page.getByTestId(`stat-${color}`).getByTestId('stat-value')
  await expect(stat('expense')).not.toHaveText('0,00 €')
  const [balance, income, expense] = await Promise.all([stat('balance').innerText(), stat('income').innerText(), stat('expense').innerText()])

  // Listado: búsqueda + filtro por importe dejan solo los 6 traspasos de 500,00
  await go(page, 'movements')
  await page.getByTestId('search').locator('input').fill('transfer')
  await page.getByTestId('amount-op-gt').click()
  await page.getByTestId('amount-filter').locator('input').fill('499')
  await expect(page.getByTestId('movements-total')).toHaveText('6 movimientos')

  await page.getByTestId('bulk-visibility').click()
  await page.getByTestId('bulk-hide').click()
  const dialog = page.getByTestId('bulk-dialog')
  await expect(dialog.getByTestId('bulk-count')).toHaveText('6')
  await dialog.getByTestId('bulk-confirm').click()
  await expect(dialog).toBeHidden()
  await expect(page.locator('[data-testid="movements-table"] tbody tr[data-hidden="true"]')).toHaveCount(6)
  await expect(page.getByTestId('total-value')).toHaveText(['0,00 €', '0,00 €', '0,00 €'])

  // Dashboard: los gastos bajan 3.000,00; ingresos y saldo no cambian
  await go(page, 'dashboard')
  await expect(stat('expense')).toHaveText(fmtAmount(Math.round((parseAmount(expense) - 3000) * 100) / 100))
  await expect(stat('income')).toHaveText(income)
  await expect(stat('balance')).toHaveText(balance)

  // Tras recargar siguen ocultos
  await page.reload()
  await go(page, 'movements')
  await page.getByTestId('visibility-hidden').click()
  await expect(page.getByTestId('movements-total')).toHaveText('6 movimientos')
  await expect(page.locator('[data-testid="movements-table"] tbody tr').first()).toContainText('Transfer to savings')
})

test('buscar transferencias entre cuentas: ocultarlas desde la modal y persistir', async ({ page }) => {
  const fixtures = ['cuenta_origen.csv', 'cuenta_destino.csv'].map((f) => path.join(ROOT, 'e2e', 'fixtures', f))
  await importFiles(page, fixtures)
  await go(page, 'dashboard')
  const stat = (color: 'income' | 'expense') => page.getByTestId(`stat-${color}`).getByTestId('stat-value')
  await expect(stat('income')).toHaveText('2.751,25 €')
  await expect(stat('expense')).toHaveText('833,23 €')

  // Listado: el traspaso de 750,00 con 2 días de diferencia aparece como único par
  await go(page, 'movements')
  await page.getByTestId('find-transfers').click()
  const dialog = page.getByTestId('transfers-dialog')
  await expect(dialog.getByTestId('transfers-count')).toContainText('1 par')
  await expect(dialog.getByTestId('transfer-pair')).toHaveCount(1)
  await expect(dialog.getByTestId('transfer-pair')).toContainText('TRASPASO A CUENTA AHORRO')
  await expect(dialog.getByTestId('transfer-pair')).toContainText('TRASPASO RECIBIDO')
  await expect(dialog.getByTestId('transfer-days')).toContainText('2 días')
  await dialog.getByTestId('transfers-hide').click()
  await expect(dialog).toBeHidden()
  await expect(page.locator('[data-testid="movements-table"] tbody tr[data-hidden="true"]')).toHaveCount(2)

  // Dashboard: ingresos y gastos bajan 750,00
  await go(page, 'dashboard')
  await expect(stat('income')).toHaveText('2.001,25 €')
  await expect(stat('expense')).toHaveText('83,23 €')

  // Tras recargar siguen ocultos
  await page.reload()
  await go(page, 'movements')
  await page.getByTestId('visibility-hidden').click()
  await expect(page.getByTestId('movements-total')).toHaveText('2 movimientos')
})

test.describe('pantalla estrecha (375 px)', () => {
  test.use({ viewport: { width: 375, height: 812 } })

  test('sin scroll horizontal y con navegación inferior', async ({ page }) => {
    await importFiles(page, [SAMPLES[0]])
    for (const route of ['dashboard', 'movements', 'categories', 'sources'] as const) {
      await go(page, route)
      await page.waitForTimeout(500)
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
      expect(overflow, route).toBeLessThanOrEqual(0)
    }
    await expect(page.getByTestId('bottom-nav')).toBeVisible()

    // La barra de acciones del listado y la modal de transferencias caben sin scroll horizontal
    await go(page, 'movements')
    await page.getByTestId('find-transfers').click()
    await expect(page.getByTestId('transfers-dialog')).toBeVisible()
    await page.waitForTimeout(300)
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0)
    const card = await page.getByTestId('transfers-dialog').evaluate((el) => el.scrollWidth - el.clientWidth)
    expect(card).toBeLessThanOrEqual(0)
  })
})
