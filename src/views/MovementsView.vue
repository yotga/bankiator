<script setup lang="ts">
import { computed, ref } from 'vue'
import { useDisplay, useTheme } from 'vuetify'
import { useSourcesStore } from '@/stores/sources'
import { useFiltersStore } from '@/stores/filters'
import { useCategoriesStore } from '@/stores/categories'
import RecalcAlert from '@/components/RecalcAlert.vue'
import { categoryColor } from '@/utils/categoryColors'
import FiltersBar from '@/components/FiltersBar.vue'
import EmptyState from '@/components/EmptyState.vue'
import ImportDropzone from '@/components/ImportDropzone.vue'
import ListTotals from '@/components/ListTotals.vue'
import DateField from '@/components/DateField.vue'
import TransferPairsDialog from '@/components/TransferPairsDialog.vue'
import { totals } from '@/domain/stats'
import { formatAmount, formatCount, formatDate, normalizeText } from '@/utils/format'
import { parseAmount } from '@/domain/values'
import type { IsoDate, Movement } from '@/domain/types'

const sources = useSourcesStore()
const filters = useFiltersStore()
const categories = useCategoriesStore()
const theme = useTheme()

const search = ref('')
/** Filtro de tipo: solo afecta al listado, como la búsqueda. */
type TypeFilter = 'all' | 'income' | 'expense'
const typeFilter = ref<TypeFilter>('all')
const TYPE_OPTIONS: { value: TypeFilter; title: string }[] = [
  { value: 'all', title: 'Todos' },
  { value: 'income', title: 'Ingresos' },
  { value: 'expense', title: 'Gastos' },
]
/** Filtro de visibilidad: solo afecta al listado. */
type VisibilityFilter = 'all' | 'visible' | 'hidden'
const visibilityFilter = ref<VisibilityFilter>('all')
const VISIBILITY_OPTIONS: { value: VisibilityFilter; title: string }[] = [
  { value: 'all', title: 'Todos' },
  { value: 'visible', title: 'Visibles' },
  { value: 'hidden', title: 'Ocultos' },
]
/** Filtro por importe: compara estrictamente el valor absoluto con la cantidad; solo afecta al listado. */
type AmountOp = 'gt' | 'lt'
const amountOp = ref<AmountOp>('gt')
const amountText = ref<string | null>('')
const AMOUNT_OPTIONS: { value: AmountOp; title: string }[] = [
  { value: 'gt', title: 'Mayor que' },
  { value: 'lt', title: 'Menor que' },
]
/** Cantidad del filtro en valor absoluto; `null` = sin filtro (vacía o no válida). */
const amountParsed = computed<{ limit: number | null; error: string | null }>(() => {
  const text = (amountText.value ?? '').trim()
  if (!text) return { limit: null, error: null }
  const value = parseAmount(text, ',', '.')
  return value === null ? { limit: null, error: 'Cantidad no válida' } : { limit: Math.abs(value), error: null }
})

/** En pantallas estrechas cada movimiento se muestra como bloque de etiqueta/valor. */
const { xs } = useDisplay()

interface Row extends Movement {
  /** Posición cronológica global (fecha + orden dentro del día). */
  order: number
  sourceName: string
  categoryName: string
  /** Orden de la categoría (para el color); `null` = Desconocida. */
  categoryOrder: number | null
}

const rows = computed<Row[]>(() => {
  const q = normalizeText(search.value.trim())
  const type = typeFilter.value
  const visibility = visibilityFilter.value
  const limit = amountParsed.value.limit
  const op = amountOp.value
  const names = sources.sourceNames
  const out: Row[] = []
  filters.filteredMovements.forEach((m, order) => {
    if (type === 'income' && !(m.amount > 0)) return
    if (type === 'expense' && !(m.amount < 0)) return
    if (visibility === 'visible' && m.hidden) return
    if (visibility === 'hidden' && !m.hidden) return
    if (limit !== null && !(op === 'gt' ? Math.abs(m.amount) > limit : Math.abs(m.amount) < limit)) return
    if (q && !normalizeText(m.description).includes(q)) return
    const categoryId = categories.categoryIdOf(m)
    const category = categoryId === null ? null : categories.byId.get(categoryId)!
    out.push({
      ...m,
      order,
      sourceName: names.get(m.sourceId) ?? '',
      categoryName: categories.categoryNameOf(m),
      categoryOrder: category?.order ?? null,
    })
  })
  return out
})

/** Totales de todas las filas filtradas (no solo de la página visible), sin los movimientos no visibles. */
const listTotals = computed(() => {
  const t = totals(rows.value.filter((r) => !r.hidden))
  return { income: t.income, expense: t.expense === 0 ? 0 : -t.expense, balance: t.net }
})

const headers = [
  // Ascendente: primero los no visibles
  { title: 'Visible', key: 'hidden', align: 'center' as const, width: 90, sortRaw: (a: Row, b: Row) => Number(!a.hidden) - Number(!b.hidden) },
  { title: 'Fecha', key: 'date', width: 160, sortRaw: (a: Row, b: Row) => a.order - b.order },
  { title: 'Descripción', key: 'description', sort: (a: string, b: string) => a.localeCompare(b, 'es', { sensitivity: 'base' }) },
  { title: 'Importe', key: 'amount', align: 'end' as const, width: 150 },
  { title: 'Saldo', key: 'balance', align: 'end' as const, width: 150 },
  { title: 'Categoría', key: 'categoryName', width: 170, sort: (a: string, b: string) => a.localeCompare(b, 'es', { sensitivity: 'base' }) },
  { title: 'Archivo', key: 'sourceName', width: 180, sort: (a: string, b: string) => a.localeCompare(b, 'es', { sensitivity: 'base' }) },
]

const sortBy = ref<{ key: string; order: 'asc' | 'desc' }[]>([{ key: 'date', order: 'desc' }])
const itemsPerPage = ref(50)
const page = ref(1)

/* ---------- Edición de la fecha de un movimiento ---------- */
const editing = ref<Row | null>(null)
const draftDate = ref<IsoDate | null>(null)
const draftValid = ref(true)
const savingDate = ref(false)
const editError = ref<string | null>(null)
const editOpen = computed({
  get: () => editing.value !== null,
  set: (open) => {
    if (!open && !savingDate.value) editing.value = null
  },
})
const canSave = computed(() => draftValid.value && draftDate.value !== null && draftDate.value !== editing.value?.date && !savingDate.value)

function openEdit(row: Row) {
  editing.value = row
  draftDate.value = row.date
  draftValid.value = true
  editError.value = null
}

/** Guarda la fecha (o la restaura con `null`); la búsqueda, el tipo y la ordenación no se tocan. */
async function saveDate(date: IsoDate | null) {
  if (!editing.value) return
  savingDate.value = true
  editError.value = null
  try {
    await sources.setMovementDate(editing.value.id, date)
    savingDate.value = false
    editing.value = null
  } catch (e) {
    editError.value = e instanceof Error ? e.message : 'No se ha podido guardar la fecha'
    savingDate.value = false
  }
}

/* ---------- Visibilidad de los movimientos ---------- */
const visibilityError = ref<string | null>(null)
const rowProps = ({ item }: { item: Row }) => (item.hidden ? { class: 'row--hidden', 'data-hidden': 'true' } : {})

async function applyHidden(ids: string[], hidden: boolean): Promise<boolean> {
  visibilityError.value = null
  try {
    await sources.setHidden(ids, hidden)
    return true
  } catch (e) {
    visibilityError.value = e instanceof Error ? e.message : 'No se ha podido cambiar la visibilidad'
    return false
  }
}

/** Cambio masivo: se fijan los ids al abrir la confirmación para que el recuento sea el aplicado. */
const bulk = ref<{ hidden: boolean; ids: string[] } | null>(null)
const bulkSaving = ref(false)
const bulkOpen = computed({
  get: () => bulk.value !== null,
  set: (open) => {
    if (!open && !bulkSaving.value) bulk.value = null
  },
})
function openBulk(hidden: boolean) {
  if (rows.value.length === 0) return
  bulk.value = { hidden, ids: rows.value.map((r) => r.id) }
}
async function confirmBulk() {
  if (!bulk.value) return
  bulkSaving.value = true
  const ok = await applyHidden(bulk.value.ids, bulk.value.hidden)
  bulkSaving.value = false
  if (ok) bulk.value = null
}

/** Búsqueda de pares de transferencia entre cuentas (sobre los filtros compartidos). */
const transfersOpen = ref(false)

/** Texto del pie ("1-50 de 2.000") con el formato de números de la aplicación. */
const pageText = computed(() => {
  const total = rows.value.length
  if (total === 0) return '0 de 0'
  const perPage = itemsPerPage.value > 0 ? itemsPerPage.value : total
  const start = (page.value - 1) * perPage + 1
  const end = Math.min(page.value * perPage, total)
  return `${formatCount(start)}-${formatCount(end)} de ${formatCount(total)}`
})
</script>

<template>
  <div class="movements">
    <EmptyState
      v-if="!sources.hasData"
      icon="mdi-table-large-plus"
      title="Aún no hay movimientos"
      text="Importa tus archivos de movimientos bancarios (CSV o Excel) para verlos aquí en forma de listado."
    >
      <ImportDropzone compact />
    </EmptyState>

    <template v-else>
      <div class="totals-sticky">
        <ListTotals :income="listTotals.income" :expense="listTotals.expense" :balance="listTotals.balance" />
      </div>
      <FiltersBar />
      <RecalcAlert />
      <v-card class="mb-surface stagger" style="--i: 1" data-testid="movements-card">
        <div class="d-flex align-center flex-wrap ga-3 px-4 pt-4 pb-2">
          <div>
            <div class="text-subtitle-1 font-weight-bold">Movimientos</div>
            <div class="text-caption text-medium-emphasis" data-testid="movements-total">{{ formatCount(rows.length) }} movimientos</div>
          </div>
          <v-spacer />
          <v-btn
            variant="text"
            prepend-icon="mdi-bank-transfer"
            :disabled="filters.filteredMovements.length === 0"
            data-testid="find-transfers"
            @click="transfersOpen = true"
          >
            Buscar transferencias
          </v-btn>
          <v-menu location="bottom end">
            <template #activator="{ props: menu }">
              <v-btn
                v-bind="menu"
                variant="text"
                prepend-icon="mdi-eye-settings-outline"
                append-icon="mdi-menu-down"
                :disabled="rows.length === 0"
                data-testid="bulk-visibility"
              >
                Visibilidad
              </v-btn>
            </template>
            <v-list density="compact">
              <v-list-item prepend-icon="mdi-eye-outline" title="Mostrar todos los filtrados" data-testid="bulk-show" @click="openBulk(false)" />
              <v-list-item prepend-icon="mdi-eye-off-outline" title="Ocultar todos los filtrados" data-testid="bulk-hide" @click="openBulk(true)" />
            </v-list>
          </v-menu>
          <v-btn
            variant="text"
            prepend-icon="mdi-tag-arrow-right-outline"
            :loading="categories.recalculating"
            data-testid="recalc"
            @click="categories.recalculate()"
          >
            Recalcular categorías
          </v-btn>
        </div>
        <div class="d-flex align-center flex-wrap ga-3 px-4 pb-4 toolbar-filters">
          <v-btn-toggle
            v-model="typeFilter"
            mandatory
            density="compact"
            variant="outlined"
            divided
            color="primary"
            class="type-filter"
            aria-label="Tipo de movimiento"
            data-testid="type-filter"
            @update:model-value="page = 1"
          >
            <v-btn v-for="opt in TYPE_OPTIONS" :key="opt.value" :value="opt.value" size="small" :data-testid="`type-${opt.value}`">{{ opt.title }}</v-btn>
          </v-btn-toggle>
          <v-btn-toggle
            v-model="visibilityFilter"
            mandatory
            density="compact"
            variant="outlined"
            divided
            color="primary"
            aria-label="Visibilidad"
            data-testid="visibility-filter"
            @update:model-value="page = 1"
          >
            <v-btn v-for="opt in VISIBILITY_OPTIONS" :key="opt.value" :value="opt.value" size="small" :data-testid="`visibility-${opt.value}`">{{ opt.title }}</v-btn>
          </v-btn-toggle>
          <div class="amount-filter d-flex align-start ga-2">
            <v-btn-toggle
              v-model="amountOp"
              mandatory
              density="compact"
              variant="outlined"
              divided
              color="primary"
              aria-label="Comparación del importe"
              data-testid="amount-op"
              @update:model-value="page = 1"
            >
              <v-btn v-for="opt in AMOUNT_OPTIONS" :key="opt.value" :value="opt.value" size="small" :data-testid="`amount-op-${opt.value}`">{{ opt.title }}</v-btn>
            </v-btn-toggle>
            <v-text-field
              v-model="amountText"
              placeholder="Importe"
              aria-label="Importe en valor absoluto"
              inputmode="decimal"
              suffix="€"
              clearable
              hide-details="auto"
              density="compact"
              class="amount"
              :error-messages="amountParsed.error ?? undefined"
              data-testid="amount-filter"
              @update:model-value="page = 1"
            />
          </div>
          <v-text-field
            v-model="search"
            placeholder="Buscar en la descripción"
            prepend-inner-icon="mdi-magnify"
            clearable
            hide-details
            density="compact"
            class="search"
            data-testid="search"
            @update:model-value="page = 1"
          />
        </div>
        <v-alert v-if="visibilityError" type="error" variant="tonal" density="compact" class="mx-4 mb-3" closable data-testid="visibility-error" @click:close="visibilityError = null">
          {{ visibilityError }}
        </v-alert>
        <v-divider />
        <v-data-table
          v-model:sort-by="sortBy"
          v-model:items-per-page="itemsPerPage"
          v-model:page="page"
          :headers="headers"
          :items="rows"
          :row-props="rowProps"
          :items-per-page-options="[25, 50, 100, 250]"
          item-value="id"
          must-sort
          :mobile="xs"
          hover
          density="comfortable"
          class="movements-table"
          items-per-page-text="Filas por página:"
          :page-text="pageText"
          no-data-text="No hay movimientos para los filtros actuales"
          data-testid="movements-table"
        >
          <template #[`item.hidden`]="{ item }">
            <v-checkbox-btn
              :model-value="!item.hidden"
              density="compact"
              class="visible-toggle"
              true-icon="mdi-eye-outline"
              false-icon="mdi-eye-off-outline"
              :color="item.hidden ? undefined : 'primary'"
              :aria-label="item.hidden ? `Mostrar ${item.description}` : `Ocultar ${item.description}`"
              data-testid="visible-toggle"
              @update:model-value="applyHidden([item.id], !$event)"
            />
          </template>
          <template #[`item.date`]="{ item }">
            <span class="date-cell">
              <span class="num">{{ formatDate(item.date) }}</span>
              <v-tooltip v-if="item.originalDate" :text="`Fecha original: ${formatDate(item.originalDate)}`" location="top">
                <template #activator="{ props: tip }">
                  <v-icon
                    v-bind="tip"
                    icon="mdi-calendar-edit-outline"
                    size="16"
                    color="primary"
                    tabindex="0"
                    role="img"
                    :aria-label="`Fecha editada. Fecha original: ${formatDate(item.originalDate)}`"
                    :data-original="formatDate(item.originalDate)"
                    data-testid="date-edited"
                  />
                </template>
              </v-tooltip>
              <v-btn
                icon="mdi-pencil-outline"
                variant="text"
                size="x-small"
                density="comfortable"
                class="date-edit"
                :aria-label="`Editar fecha ${formatDate(item.date)}`"
                data-testid="edit-date"
                @click="openEdit(item)"
              />
            </span>
          </template>
          <template #[`item.description`]="{ item }"><span class="description">{{ item.description }}</span></template>
          <template #[`item.amount`]="{ item }">
            <span class="num font-weight-medium" :class="item.amount < 0 ? 'text-expense-text' : 'text-income-text'" :data-sign="item.amount < 0 ? 'negative' : 'positive'">{{ formatAmount(item.amount) }}</span>
          </template>
          <template #[`item.balance`]="{ item }"><span class="num">{{ formatAmount(item.balance) }}</span></template>
          <template #[`item.categoryName`]="{ item }">
            <span
              class="category"
              :class="{ 'category--unknown': item.categoryOrder === null }"
              :data-unknown="item.categoryOrder === null"
              data-testid="movement-category"
            >
              <span class="category__dot" :style="{ background: categoryColor(item.categoryOrder, theme.current.value.dark) }" />{{ item.categoryName }}
            </span>
          </template>
          <template #[`item.sourceName`]="{ item }">
            <v-chip size="small" variant="tonal" color="primary" label>{{ item.sourceName }}</v-chip>
          </template>
        </v-data-table>
      </v-card>

      <v-dialog v-model="editOpen" max-width="420" :persistent="savingDate">
        <v-card v-if="editing" class="pa-2" data-testid="edit-date-dialog">
          <v-card-title class="text-h6">Editar fecha</v-card-title>
          <v-card-subtitle class="description-full">{{ editing.description }} · {{ formatAmount(editing.amount) }}</v-card-subtitle>
          <v-card-text>
            <DateField v-model="draftDate" label="Fecha" data-testid="edit-date-field" @update:valid="draftValid = $event" @keydown.enter="canSave && saveDate(draftDate)" />
            <div v-if="editing.originalDate" class="text-caption text-medium-emphasis mt-3" data-testid="edit-date-original">
              Fecha original del archivo: <span class="num">{{ formatDate(editing.originalDate) }}</span>
            </div>
            <v-alert v-if="editError" type="error" variant="tonal" density="compact" class="mt-3">{{ editError }}</v-alert>
          </v-card-text>
          <v-card-actions class="flex-wrap">
            <v-btn
              v-if="editing.originalDate"
              variant="text"
              prepend-icon="mdi-restore"
              :disabled="savingDate"
              data-testid="edit-date-restore"
              @click="saveDate(null)"
            >
              Restaurar original
            </v-btn>
            <v-spacer />
            <v-btn variant="text" :disabled="savingDate" data-testid="edit-date-cancel" @click="editing = null">Cancelar</v-btn>
            <v-btn color="primary" variant="flat" :disabled="!canSave" :loading="savingDate" data-testid="edit-date-save" @click="saveDate(draftDate)">Guardar</v-btn>
          </v-card-actions>
        </v-card>
      </v-dialog>

      <TransferPairsDialog v-model="transfersOpen" />

      <v-dialog v-model="bulkOpen" max-width="440" :persistent="bulkSaving">
        <v-card v-if="bulk" class="pa-2" data-testid="bulk-dialog">
          <v-card-title class="text-h6">{{ bulk.hidden ? 'Ocultar movimientos' : 'Mostrar movimientos' }}</v-card-title>
          <v-card-text data-testid="bulk-text">
            Se marcarán como {{ bulk.hidden ? 'no visibles' : 'visibles' }}
            <strong class="num" data-testid="bulk-count">{{ formatCount(bulk.ids.length) }}</strong>
            {{ bulk.ids.length === 1 ? 'movimiento' : 'movimientos' }}: todos los que muestra el filtro actual, en todas las páginas.
            <template v-if="bulk.hidden"> No contarán en los ingresos ni en los gastos del listado ni del dashboard.</template>
          </v-card-text>
          <v-card-actions>
            <v-spacer />
            <v-btn variant="text" :disabled="bulkSaving" data-testid="bulk-cancel" @click="bulk = null">Cancelar</v-btn>
            <v-btn color="primary" variant="flat" :loading="bulkSaving" data-testid="bulk-confirm" @click="confirmBulk()">
              {{ bulk.hidden ? 'Ocultar' : 'Mostrar' }}
            </v-btn>
          </v-card-actions>
        </v-card>
      </v-dialog>
    </template>
  </div>
</template>

<style scoped>
/* Totales fijos bajo la barra de la aplicación mientras se desplaza el listado */
.totals-sticky {
  position: sticky;
  top: var(--v-layout-top, 0px);
  z-index: 3;
  margin: -8px -4px 16px;
  padding: 8px 4px;
  background: rgb(var(--v-theme-background));
}
.date-cell {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
}
/* En escritorio el botón de editar aparece al pasar el ratón o con el foco; en táctil, siempre */
@media (hover: hover) {
  .date-edit {
    opacity: 0;
    transition: opacity 120ms;
  }
  .movements-table :deep(tr:hover) .date-edit,
  .date-edit:focus-visible {
    opacity: 1;
  }
}
.description-full {
  white-space: normal;
}
.search {
  max-width: 320px;
  min-width: 200px;
  flex: 1 1 200px;
}
.amount {
  width: 140px;
  flex: none;
}
/* Filas no visibles: atenuadas salvo el control de visibilidad */
.movements-table :deep(tr.row--hidden > td:not(:first-child)) {
  opacity: 0.5;
}
.movements-table :deep(tr.row--hidden .description) {
  text-decoration: line-through;
}
.category {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  white-space: nowrap;
}
.category__dot {
  width: 10px;
  height: 10px;
  border-radius: 3px;
  flex: none;
}
.category--unknown {
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
  font-style: italic;
}
.category--unknown .category__dot {
  background: transparent !important;
  border: 1.5px dashed currentColor;
}
.description {
  display: inline-block;
  max-width: 520px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  vertical-align: middle;
}
@media (max-width: 600px) {
  .search,
  .amount-filter {
    max-width: none;
    width: 100%;
  }
  .amount {
    flex: 1 1 auto;
  }
  .toolbar-filters > .v-btn-toggle {
    width: 100%;
  }
  .toolbar-filters > .v-btn-toggle > .v-btn {
    flex: 1 1 0;
  }
}
</style>
