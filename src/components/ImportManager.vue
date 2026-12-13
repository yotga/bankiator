<script setup lang="ts">
import { computed } from 'vue'
import { useDisplay } from 'vuetify'
import { useImportQueue } from '@/stores/importQueue'
import ImportWizard from './ImportWizard.vue'

const queue = useImportQueue()
const { smAndDown } = useDisplay()
const open = computed(() => queue.current !== null)
const remaining = computed(() => queue.queue.length)
</script>

<template>
  <v-dialog :model-value="open" persistent scrollable :fullscreen="smAndDown" max-width="960" transition="dialog-bottom-transition">
    <ImportWizard v-if="queue.current" :key="queue.current.hash + queue.current.fileName" :file="queue.current" @close="queue.finishCurrent()" />
  </v-dialog>

  <v-snackbar :model-value="remaining > 0 && open" location="bottom" :timeout="-1" color="surface-variant" data-testid="queue-info">
    Quedan {{ remaining }} archivo(s) por importar después de este.
  </v-snackbar>

  <div class="import-errors">
    <v-slide-y-reverse-transition group>
      <v-alert
        v-for="(err, i) in queue.errors"
        :key="err + i"
        type="error"
        variant="elevated"
        density="compact"
        closable
        class="mb-2"
        data-testid="import-error"
        @click:close="queue.dismissError(i)"
      >
        {{ err }}
      </v-alert>
    </v-slide-y-reverse-transition>
  </div>
</template>

<style scoped>
.import-errors {
  position: fixed;
  right: 16px;
  bottom: 16px;
  z-index: 2500;
  max-width: min(480px, calc(100vw - 32px));
}
</style>
