<script setup lang="ts">
import { computed } from 'vue'
import { storeToRefs } from 'pinia'
import { useFiltersStore } from '@/stores/filters'
import { useSourcesStore } from '@/stores/sources'
import DateField from './DateField.vue'

const filters = useFiltersStore()
const sources = useSourcesStore()
const { dateFrom, dateTo, selectedSourceIds, rangeError, isDefault } = storeToRefs(filters)

const items = computed(() => sources.summaries.map((s) => ({ title: s.name, value: s.id, subtitle: `${s.count} movimientos` })))
const allSelected = computed(() => selectedSourceIds.value.length === items.value.length)
const someSelected = computed(() => selectedSourceIds.value.length > 0 && !allSelected.value)

function toggleAll() {
  selectedSourceIds.value = allSelected.value ? [] : items.value.map((i) => i.value)
}
</script>

<template>
  <v-card class="filters-bar pa-4 mb-6" data-testid="filters-bar">
    <v-row dense align="center">
      <v-col cols="12" sm="6" md="3">
        <DateField v-model="dateFrom" label="Desde" :error-messages="rangeError ?? undefined" data-testid="date-from" />
      </v-col>
      <v-col cols="12" sm="6" md="3">
        <DateField v-model="dateTo" label="Hasta" data-testid="date-to" />
      </v-col>
      <v-col cols="12" md="5">
        <v-select
          v-model="selectedSourceIds"
          :items="items"
          label="Archivos incluidos"
          prepend-inner-icon="mdi-file-table-outline"
          multiple
          chips
          closable-chips
          hide-details
          data-testid="source-select"
          :placeholder="items.length && !selectedSourceIds.length ? 'Ningún archivo seleccionado' : undefined"
          persistent-placeholder
        >
          <template #prepend-item>
            <v-list-item title="Todos" @click="toggleAll">
              <template #prepend>
                <v-checkbox-btn :model-value="allSelected" :indeterminate="someSelected" color="primary" />
              </template>
            </v-list-item>
            <v-divider class="mt-1" />
          </template>
        </v-select>
      </v-col>
      <v-col cols="12" md="1" class="d-flex justify-end">
        <v-tooltip text="Restablecer filtros" location="top">
          <template #activator="{ props }">
            <v-btn
              v-bind="props"
              icon="mdi-filter-remove-outline"
              variant="tonal"
              color="primary"
              :disabled="isDefault"
              aria-label="Restablecer filtros"
              data-testid="reset-filters"
              @click="filters.reset()"
            />
          </template>
        </v-tooltip>
      </v-col>
    </v-row>
  </v-card>
</template>
