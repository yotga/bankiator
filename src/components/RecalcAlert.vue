<script setup lang="ts">
import { useCategoriesStore } from '@/stores/categories'

/** Aviso de que la configuración de categorías cambió desde la última categorización. */
const categories = useCategoriesStore()
</script>

<template>
  <v-expand-transition>
    <v-alert
      v-if="categories.pendingRecalc"
      type="warning"
      variant="tonal"
      icon="mdi-tag-arrow-right-outline"
      density="comfortable"
      class="mb-4"
      data-testid="recalc-alert"
    >
      <div class="d-flex align-center flex-wrap ga-3">
        <span class="flex-grow-1">La configuración de categorías ha cambiado. Recalcula para aplicarla a los movimientos.</span>
        <v-btn
          color="warning"
          variant="flat"
          size="small"
          prepend-icon="mdi-refresh"
          :loading="categories.recalculating"
          data-testid="recalc-alert-btn"
          @click="categories.recalculate()"
        >
          Recalcular categorías
        </v-btn>
      </div>
    </v-alert>
  </v-expand-transition>
</template>
