<script setup lang="ts">
withDefaults(defineProps<{ icon?: string; title: string; text?: string }>(), { icon: 'mdi-inbox-outline', text: '' })
</script>

<template>
  <v-card class="mb-surface empty-state stagger text-center pa-10" data-testid="empty-state">
    <div class="empty-state__icon mx-auto mb-5">
      <v-icon :icon="icon" size="44" color="primary" />
    </div>
    <h2 class="text-h5 font-weight-bold mb-2">{{ title }}</h2>
    <p v-if="text" class="text-body-1 text-medium-emphasis mx-auto mb-6" style="max-width: 560px">{{ text }}</p>
    <div class="d-flex justify-center ga-3 flex-wrap">
      <slot />
    </div>
  </v-card>
</template>

<style scoped>
.empty-state__icon {
  width: 88px;
  height: 88px;
  border-radius: 28px;
  display: grid;
  place-items: center;
  background: linear-gradient(135deg, rgba(var(--v-theme-primary), 0.16), rgba(var(--v-theme-secondary), 0.12));
}
</style>
