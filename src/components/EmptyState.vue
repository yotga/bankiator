<script setup lang="ts">
import { useFileDrop } from '@/composables/useFileDrop'

/** Con `droppable`, el panel acepta archivos arrastrados y los emite en `files`. */
const props = withDefaults(defineProps<{ icon?: string; title: string; text?: string; droppable?: boolean }>(), {
  icon: 'mdi-inbox-outline',
  text: '',
  droppable: false,
})
const emit = defineEmits<{ files: [files: File[]] }>()
const { dragging, onEnter, onLeave, onDrop } = useFileDrop((files) => emit('files', files))

const prevent = (fn: (e: DragEvent) => void) => (e: DragEvent) => {
  e.preventDefault()
  fn(e)
}
const dropHandlers = {
  dragenter: prevent(onEnter),
  dragover: prevent(() => {}),
  dragleave: prevent(onLeave),
  drop: prevent(onDrop),
}
</script>

<template>
  <v-card
    class="mb-surface empty-state stagger text-center pa-10"
    :class="{ 'empty-state--droppable': droppable, 'empty-state--dragging': droppable && dragging }"
    data-testid="empty-state"
    v-on="props.droppable ? dropHandlers : {}"
  >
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
.empty-state--droppable {
  outline: 2px dashed transparent;
  outline-offset: -10px;
  transition:
    outline-color 0.2s ease,
    background-color 0.2s ease;
}
.empty-state--dragging {
  outline-color: rgb(var(--v-theme-primary));
  background: rgba(var(--v-theme-primary), 0.06);
}
.empty-state__icon {
  width: 88px;
  height: 88px;
  border-radius: 28px;
  display: grid;
  place-items: center;
  background: linear-gradient(135deg, rgba(var(--v-theme-primary), 0.16), rgba(var(--v-theme-secondary), 0.12));
}
</style>
