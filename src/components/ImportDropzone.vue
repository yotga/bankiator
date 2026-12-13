<script setup lang="ts">
import { ref } from 'vue'
import { useImportQueue } from '@/stores/importQueue'

withDefaults(defineProps<{ compact?: boolean }>(), { compact: false })
const queue = useImportQueue()
const input = ref<HTMLInputElement | null>(null)
const dragging = ref(false)
let dragDepth = 0

function pick() {
  input.value?.click()
}

function onChange(e: Event) {
  const target = e.target as HTMLInputElement
  if (target.files?.length) queue.enqueue(Array.from(target.files))
  target.value = ''
}

function onDrop(e: DragEvent) {
  dragDepth = 0
  dragging.value = false
  const files = e.dataTransfer?.files
  if (files?.length) queue.enqueue(Array.from(files))
}
function onEnter() {
  dragDepth++
  dragging.value = true
}
function onLeave() {
  dragDepth = Math.max(0, dragDepth - 1)
  if (dragDepth === 0) dragging.value = false
}

defineExpose({ pick })
</script>

<template>
  <div :class="compact ? 'd-inline-block' : ''">
  <input ref="input" type="file" accept=".csv,.txt,.tsv,text/csv,text/plain" multiple hidden data-testid="file-input" @change="onChange" />
  <v-btn v-if="compact" color="primary" prepend-icon="mdi-file-upload-outline" variant="flat" data-testid="import-button" @click="pick">Importar CSV</v-btn>
  <v-sheet
    v-else
    class="dropzone d-flex flex-column align-center justify-center text-center pa-8"
    :class="{ 'dropzone--active': dragging }"
    rounded="xl"
    role="button"
    tabindex="0"
    data-testid="dropzone"
    @click="pick"
    @keydown.enter.prevent="pick"
    @keydown.space.prevent="pick"
    @dragenter.prevent="onEnter"
    @dragover.prevent
    @dragleave.prevent="onLeave"
    @drop.prevent="onDrop"
  >
    <v-icon icon="mdi-cloud-upload-outline" size="48" color="primary" class="mb-3 dropzone__icon" />
    <div class="text-h6">Arrastra aquí tus CSV o haz clic para seleccionarlos</div>
    <div class="text-body-2 text-medium-emphasis mt-1">Puedes seleccionar varios a la vez. Los archivos se procesan solo en tu navegador.</div>
  </v-sheet>
  </div>
</template>

<style scoped>
.dropzone {
  border: 2px dashed rgba(var(--v-theme-primary), 0.35);
  background: rgba(var(--v-theme-primary), 0.04);
  cursor: pointer;
  transition:
    background-color 0.2s ease,
    border-color 0.2s ease,
    transform 0.2s ease;
}
.dropzone:hover,
.dropzone:focus-visible,
.dropzone--active {
  border-color: rgb(var(--v-theme-primary));
  background: rgba(var(--v-theme-primary), 0.09);
  outline: none;
}
.dropzone--active {
  transform: scale(1.01);
}
.dropzone--active .dropzone__icon {
  animation: bounce 0.8s ease infinite;
}
@keyframes bounce {
  50% {
    transform: translateY(-6px);
  }
}
@media (prefers-reduced-motion: reduce) {
  .dropzone,
  .dropzone--active .dropzone__icon {
    transition: none;
    animation: none;
    transform: none;
  }
}
</style>
