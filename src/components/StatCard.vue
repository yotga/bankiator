<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { formatAmount } from '@/utils/format'
import { prefersReducedMotion } from '@/utils/motion'

const props = withDefaults(defineProps<{ title: string; value: number; icon: string; color: string; subtitle?: string; index?: number }>(), {
  subtitle: '',
  index: 0,
})

/** Valor mostrado, animado con un conteo hasta el valor real. */
const shown = ref(props.value)
let frame = 0

function animateTo(target: number, from: number) {
  cancelAnimationFrame(frame)
  if (prefersReducedMotion() || typeof requestAnimationFrame !== 'function') {
    shown.value = target
    return
  }
  const duration = 400
  const start = performance.now()
  const step = (now: number) => {
    const t = Math.min(1, (now - start) / duration)
    const eased = 1 - Math.pow(1 - t, 3)
    shown.value = t >= 1 ? target : from + (target - from) * eased
    if (t < 1) frame = requestAnimationFrame(step)
  }
  frame = requestAnimationFrame(step)
}

// Conteo inicial desde 0 y en cada cambio de valor
animateTo(props.value, 0)
watch(
  () => props.value,
  (v, old) => animateTo(v, old ?? 0),
)
onBeforeUnmount(() => cancelAnimationFrame(frame))
</script>

<template>
  <v-card class="mb-surface stat-card stagger pa-5 h-100" :style="{ '--i': index }" :data-testid="`stat-${color}`">
    <div class="d-flex align-center justify-space-between mb-4">
      <span class="text-body-2 font-weight-medium text-medium-emphasis">{{ title }}</span>
      <v-avatar :color="color" variant="tonal" rounded="lg" size="40">
        <v-icon :icon="icon" />
      </v-avatar>
    </div>
    <div class="text-h4 font-weight-bold num stat-card__value" :aria-label="`${title}: ${formatAmount(value)}`" data-testid="stat-value">
      {{ formatAmount(shown) }}
    </div>
    <div class="d-flex align-center ga-1 text-caption text-medium-emphasis mt-2">
      <span>{{ subtitle }}</span>
      <slot name="info" />
    </div>
    <div class="stat-card__accent" :style="{ background: `rgb(var(--v-theme-${color}))` }" />
  </v-card>
</template>

<style scoped>
.stat-card {
  position: relative;
  overflow: hidden;
}
.stat-card__value {
  letter-spacing: -0.02em !important;
  font-size: clamp(1.5rem, 2.6vw, 2.1rem) !important;
}
.stat-card__accent {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 4px;
  opacity: 0.85;
}
</style>
