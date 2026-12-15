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
import { totals } from '@/domain/stats'
import { formatAmount, formatCount, formatDate, normalizeText } from '@/utils/format'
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
  const names = sources.sourceNames
  const out: Row[] = []
  filters.filteredMovements.forEach((m, order) => {
    if (type === 'income' && !(m.amount > 0)) return
    if (type === 'expense' && !(m.amount < 0)) return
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

/** Totales de todas las filas filtradas (no solo de la página visible). */
const listTotals = computed(() => {
  const t = totals(rows.value)
  return { income: t.income, expense: t.expense === 0 ? 0 : -t.expense, balance: t.net }
})

const headers = [
  { title: 'Fecha', key: 'date', width: 160, sortRaw: (a: Row, b: Row) => a.order - b.order },
  { title: 'Descripción', key: 'description', sort: (a: string, b: string) => a.localeCompare(b, 'es', { sensitivity: 'base' }) },
  { title: 'Importe', key: 'amount', align: 'end' as const, width: 150 },
  { title: 'Saldo', key: 'balance', align: 'end' as const, width: 150 },
  { title: 'Categoría', key: 'categoryName', width: 170, sort: (a: string, b: string) => a.localeCompare(b, 'es', { sensitivity: 'base' }) },
  { title: 'CSV', key: 'sourceName', width: 180, sort: (a: string, b: string) => a.localeCompare(b, 'es', { sensitivity: 'base' }) },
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
      text="Importa tus CSV de movimientos bancarios para verlos aquí en forma de listado."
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
        <div class="d-flex align-center flex-wrap ga-3 pa-4">
          <div>
            <div class="text-subtitle-1 font-weight-bold">Movimientos</div>
            <div class="text-caption text-medium-emphasis" data-testid="movements-total">{{ formatCount(rows.length) }} movimientos</div>
          </div>
          <v-spacer />
          <v-btn
            variant="text"
            prepend-icon="mdi-tag-arrow-right-outline"
            :loading="categories.recalculating"
            data-testid="recalc"
            @click="categories.recalculate()"
          >
            Recalcular categorías
          </v-btn>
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
        <v-divider />
        <v-data-table
          v-model:sort-by="sortBy"
          v-model:items-per-page="itemsPerPage"
          v-model:page="page"
          :headers="headers"
          :items="rows"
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
              Fecha original del CSV: <span class="num">{{ formatDate(editing.originalDate) }}</span>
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
  .search {
    max-width: none;
    width: 100%;
  }
}
</style>
