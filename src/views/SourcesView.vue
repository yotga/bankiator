<script setup lang="ts">
import { computed, ref } from 'vue'
import { useSourcesStore, type SourceSummary } from '@/stores/sources'
import ImportDropzone from '@/components/ImportDropzone.vue'
import { formatCount, formatDate } from '@/utils/format'

const sources = useSourcesStore()

// Renombrar
const renaming = ref<SourceSummary | null>(null)
const newName = ref('')
const renameError = ref<string | null>(null)
const renameValidation = computed(() => {
  if (!renaming.value) return null
  if (!newName.value.trim()) return 'El nombre es obligatorio'
  if (sources.isNameTaken(newName.value, renaming.value.id)) return 'Ya existe un archivo con ese nombre'
  return null
})
function startRename(s: SourceSummary) {
  renaming.value = s
  newName.value = s.name
  renameError.value = null
}
async function confirmRename() {
  if (!renaming.value || renameValidation.value) return
  try {
    await sources.rename(renaming.value.id, newName.value)
    renaming.value = null
  } catch (e) {
    renameError.value = e instanceof Error ? e.message : String(e)
  }
}

// Eliminar
const deleting = ref<SourceSummary | null>(null)
async function confirmDelete() {
  if (!deleting.value) return
  await sources.remove(deleting.value.id)
  deleting.value = null
}

// Borrar todo
const clearing = ref(false)
async function confirmClear() {
  await sources.clearAll()
  clearing.value = false
}

const totalMovements = computed(() => sources.summaries.reduce((s, x) => s + x.count, 0))
</script>

<template>
  <div class="sources">
    <ImportDropzone class="stagger mb-6" />

    <v-alert type="info" variant="tonal" icon="mdi-shield-lock-outline" class="mb-6 stagger" style="--i: 1" density="comfortable">
      Los archivos se guardan únicamente en este navegador (no se envían a ningún servidor). Si borras los datos del navegador o usas otro equipo, tendrás que importarlos de nuevo.
    </v-alert>

    <div class="d-flex align-center mb-3">
      <div>
        <div class="text-subtitle-1 font-weight-bold">Archivos importados</div>
        <div class="text-caption text-medium-emphasis">{{ sources.summaries.length }} archivos · {{ formatCount(totalMovements) }} movimientos</div>
      </div>
      <v-spacer />
      <v-btn v-if="sources.hasData" color="error" variant="text" prepend-icon="mdi-delete-sweep-outline" data-testid="clear-all" @click="clearing = true">Borrar todos los datos</v-btn>
    </div>

    <v-card v-if="!sources.hasData" class="mb-surface pa-8 text-center text-medium-emphasis" data-testid="no-sources">
      Todavía no has importado ningún archivo.
    </v-card>

    <v-row v-else>
      <v-col v-for="(s, i) in sources.summaries" :key="s.id" cols="12" md="6" xl="4">
        <v-card class="mb-surface stagger h-100" :style="{ '--i': i + 2 }" data-testid="source-card">
          <v-card-item>
            <template #prepend>
              <v-avatar color="primary" variant="tonal" rounded="lg"><v-icon icon="mdi-file-delimited-outline" /></v-avatar>
            </template>
            <v-card-title class="text-subtitle-1 font-weight-bold" data-testid="source-name">{{ s.name }}</v-card-title>
            <v-card-subtitle>{{ s.fileName }}</v-card-subtitle>
            <template #append>
              <v-btn icon="mdi-pencil-outline" variant="text" size="small" :aria-label="`Renombrar ${s.name}`" data-testid="rename" @click="startRename(s)" />
              <v-btn icon="mdi-delete-outline" variant="text" size="small" color="error" :aria-label="`Eliminar ${s.name}`" data-testid="delete" @click="deleting = s" />
            </template>
          </v-card-item>
          <v-card-text class="d-flex flex-wrap ga-2">
            <v-chip size="small" prepend-icon="mdi-swap-vertical" variant="tonal">{{ formatCount(s.count) }} movimientos</v-chip>
            <v-chip v-if="s.firstDate && s.lastDate" size="small" prepend-icon="mdi-calendar-range" variant="tonal">{{ formatDate(s.firstDate) }} → {{ formatDate(s.lastDate) }}</v-chip>
            <v-chip size="small" :prepend-icon="s.balanceComputed ? 'mdi-calculator-variant-outline' : 'mdi-file-check-outline'" :color="s.balanceComputed ? 'info' : 'success'" variant="tonal" data-testid="balance-origin">
              {{ s.balanceComputed ? 'Saldo calculado' : 'Saldo del archivo' }}
            </v-chip>
          </v-card-text>
        </v-card>
      </v-col>
    </v-row>

    <!-- Renombrar -->
    <v-dialog :model-value="!!renaming" max-width="440" @update:model-value="!$event && (renaming = null)">
      <v-card v-if="renaming" title="Renombrar archivo" class="pa-2">
        <v-card-text>
          <v-text-field v-model="newName" label="Nombre" autofocus :error-messages="renameValidation ?? renameError ?? undefined" data-testid="rename-input" @keydown.enter="confirmRename" />
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="renaming = null">Cancelar</v-btn>
          <v-btn color="primary" variant="flat" :disabled="!!renameValidation" data-testid="rename-confirm" @click="confirmRename">Guardar</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- Eliminar -->
    <v-dialog :model-value="!!deleting" max-width="460" @update:model-value="!$event && (deleting = null)">
      <v-card v-if="deleting" class="pa-2" data-testid="delete-dialog">
        <v-card-title>¿Eliminar «{{ deleting.name }}»?</v-card-title>
        <v-card-text>Se quitarán sus {{ formatCount(deleting.count) }} movimientos del dashboard y del listado. Esta acción no se puede deshacer.</v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="deleting = null">Cancelar</v-btn>
          <v-btn color="error" variant="flat" data-testid="delete-confirm" @click="confirmDelete">Eliminar</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- Borrar todo -->
    <v-dialog v-model="clearing" max-width="460">
      <v-card class="pa-2" data-testid="clear-dialog">
        <v-card-title>¿Borrar todos los datos?</v-card-title>
        <v-card-text>Se eliminarán todos los archivos importados y sus movimientos de este navegador.</v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="clearing = false">Cancelar</v-btn>
          <v-btn color="error" variant="flat" data-testid="clear-confirm" @click="confirmClear">Borrar todo</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>
