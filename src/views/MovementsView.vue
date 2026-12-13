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
import { formatAmount, formatCount, formatDate, normalizeText } from '@/utils/format'
import type { Movement } from '@/domain/types'

const sources = useSourcesStore()
const filters = useFiltersStore()
const categories = useCategoriesStore()
const theme = useTheme()

const search = ref('')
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
  const names = sources.sourceNames
  const out: Row[] = []
  filters.filteredMovements.forEach((m, order) => {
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

const headers = [
  { title: 'Fecha', key: 'date', width: 130, sortRaw: (a: Row, b: Row) => a.order - b.order },
  { title: 'Descripción', key: 'description', sort: (a: string, b: string) => a.localeCompare(b, 'es', { sensitivity: 'base' }) },
  { title: 'Importe', key: 'amount', align: 'end' as const, width: 150 },
  { title: 'Saldo', key: 'balance', align: 'end' as const, width: 150 },
  { title: 'Categoría', key: 'categoryName', width: 170, sort: (a: string, b: string) => a.localeCompare(b, 'es', { sensitivity: 'base' }) },
  { title: 'CSV', key: 'sourceName', width: 180, sort: (a: string, b: string) => a.localeCompare(b, 'es', { sensitivity: 'base' }) },
]

const sortBy = ref<{ key: string; order: 'asc' | 'desc' }[]>([{ key: 'date', order: 'desc' }])
const itemsPerPage = ref(50)
const page = ref(1)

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
          <template #[`item.date`]="{ item }"><span class="num">{{ formatDate(item.date) }}</span></template>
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
    </template>
  </div>
</template>

<style scoped>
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
