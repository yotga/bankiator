<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue'
import { useTheme } from 'vuetify'
import { useCategoriesStore } from '@/stores/categories'
import RecalcAlert from '@/components/RecalcAlert.vue'
import { categoryColor } from '@/utils/categoryColors'
import type { Category } from '@/domain/categorize'

const categories = useCategoriesStore()
const theme = useTheme()
const error = ref<string | null>(null)

onMounted(() => categories.load())

const colorOf = (c: Category) => categoryColor(c.order, theme.current.value.dark)

async function run(action: () => Promise<unknown>): Promise<boolean> {
  try {
    error.value = null
    await action()
    return true
  } catch (e) {
    error.value = e instanceof Error ? e.message : String(e)
    return false
  }
}

// Nombre: añadir (id null) o renombrar
const editing = ref<{ id: string | null; name: string } | null>(null)
const nameValidation = computed(() => (editing.value ? categories.nameError(editing.value.name, editing.value.id ?? undefined) : null))
function startAdd() {
  editing.value = { id: null, name: '' }
}
function startRename(c: Category) {
  editing.value = { id: c.id, name: c.name }
}
async function confirmName() {
  const e = editing.value
  if (!e || nameValidation.value) return
  const ok = await run(() => (e.id ? categories.rename(e.id, e.name) : categories.add(e.name)))
  if (ok) editing.value = null
}

// Palabras clave
const drafts = reactive<Record<string, string>>({})
async function addWord(c: Category) {
  const word = drafts[c.id] ?? ''
  if (!word.trim()) return
  if (await run(() => categories.addWord(c.id, word))) drafts[c.id] = ''
}

// Orden
function changeOrder(c: Category, value: string | number) {
  const n = Number(value)
  if (!Number.isFinite(n) || n === c.order) return
  void run(() => categories.setOrder(c.id, n))
}

// Eliminar
const deleting = ref<Category | null>(null)
async function confirmDelete() {
  const c = deleting.value
  if (!c) return
  await run(() => categories.remove(c.id))
  deleting.value = null
}
</script>

<template>
  <div class="categories">
    <RecalcAlert />

    <div class="d-flex align-center flex-wrap ga-3 mb-3 stagger">
      <div>
        <div class="text-subtitle-1 font-weight-bold">Categorías</div>
        <div class="text-caption text-medium-emphasis" data-testid="categories-count">{{ categories.categories.length }} categorías</div>
      </div>
      <v-spacer />
      <v-btn
        variant="text"
        prepend-icon="mdi-refresh"
        :loading="categories.recalculating"
        data-testid="recalc"
        @click="categories.recalculate()"
      >
        Recalcular categorías
      </v-btn>
      <v-btn color="primary" variant="flat" prepend-icon="mdi-plus" data-testid="add-category" @click="startAdd">Añadir categoría</v-btn>
    </div>

    <v-alert type="info" variant="tonal" icon="mdi-information-outline" density="comfortable" class="mb-4 stagger" style="--i: 1">
      Cada movimiento se asigna a la <strong>primera</strong> categoría, por orden, que tenga alguna palabra contenida en su descripción (sin distinguir
      mayúsculas ni acentos). Si ninguna coincide, el movimiento queda como <strong>Desconocida</strong>. Las palabras se buscan dentro del texto: evita
      palabras muy cortas que puedan aparecer dentro de otras.
    </v-alert>

    <v-alert v-if="error" type="error" variant="tonal" class="mb-4" closable data-testid="categories-error" @click:close="error = null">{{ error }}</v-alert>

    <v-card v-if="categories.categories.length === 0" class="mb-surface pa-8 text-center text-medium-emphasis" data-testid="no-categories">
      No hay categorías. Todos los movimientos aparecerán como Desconocida.
    </v-card>

    <transition-group v-else name="list" tag="div" class="d-flex flex-column ga-3">
      <v-card
        v-for="c in categories.categories"
        :key="c.id"
        class="mb-surface category-card"
        :style="{ '--cat': colorOf(c) }"
        data-testid="category-card"
        :data-name="c.name"
      >
        <div class="d-flex align-start flex-wrap ga-3 pa-4">
          <div class="d-flex align-center ga-1">
            <v-text-field
              :model-value="c.order"
              type="number"
              min="1"
              :max="categories.categories.length"
              density="compact"
              hide-details
              class="order-field"
              :aria-label="`Orden de ${c.name}`"
              data-testid="category-order"
              @change="changeOrder(c, ($event.target as HTMLInputElement).value)"
              @keydown.enter="changeOrder(c, ($event.target as HTMLInputElement).value)"
            />
            <div class="d-flex flex-column">
              <v-btn icon="mdi-chevron-up" size="x-small" variant="text" :disabled="c.order === 1" :aria-label="`Subir ${c.name}`" data-testid="category-up" @click="changeOrder(c, c.order - 1)" />
              <v-btn
                icon="mdi-chevron-down"
                size="x-small"
                variant="text"
                :disabled="c.order === categories.categories.length"
                :aria-label="`Bajar ${c.name}`"
                data-testid="category-down"
                @click="changeOrder(c, c.order + 1)"
              />
            </div>
          </div>

          <div class="flex-grow-1 min-w-0">
            <div class="d-flex align-center ga-2 mb-2">
              <span class="swatch" />
              <span class="text-subtitle-1 font-weight-bold" data-testid="category-name">{{ c.name }}</span>
              <v-btn icon="mdi-pencil-outline" size="x-small" variant="text" :aria-label="`Renombrar ${c.name}`" data-testid="category-rename" @click="startRename(c)" />
            </div>
            <div class="d-flex flex-wrap align-center ga-2">
              <v-chip
                v-for="w in c.words"
                :key="w"
                size="small"
                closable
                variant="tonal"
                data-testid="category-word"
                :close-label="`Quitar ${w}`"
                @click:close="run(() => categories.removeWord(c.id, w))"
              >
                {{ w }}
              </v-chip>
              <span v-if="c.words.length === 0" class="text-caption text-medium-emphasis">Sin palabras: no se asignará a ningún movimiento.</span>
              <v-text-field
                v-model="drafts[c.id]"
                placeholder="Añadir palabra"
                density="compact"
                hide-details
                class="word-field"
                prepend-inner-icon="mdi-plus"
                :aria-label="`Añadir palabra a ${c.name}`"
                data-testid="category-word-input"
                @keydown.enter="addWord(c)"
              />
            </div>
          </div>

          <v-btn icon="mdi-delete-outline" size="small" variant="text" color="error" :aria-label="`Eliminar ${c.name}`" data-testid="category-delete" @click="deleting = c" />
        </div>
      </v-card>
    </transition-group>

    <!-- Añadir / renombrar -->
    <v-dialog :model-value="!!editing" max-width="440" @update:model-value="!$event && (editing = null)">
      <v-card v-if="editing" :title="editing.id ? 'Renombrar categoría' : 'Nueva categoría'" class="pa-2" data-testid="category-name-dialog">
        <v-card-text>
          <v-text-field
            v-model="editing.name"
            label="Nombre"
            autofocus
            :error-messages="nameValidation ?? undefined"
            data-testid="category-name-input"
            @keydown.enter="confirmName"
          />
        </v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" @click="editing = null">Cancelar</v-btn>
          <v-btn color="primary" variant="flat" :disabled="!!nameValidation" data-testid="category-name-confirm" @click="confirmName">Guardar</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- Eliminar -->
    <v-dialog :model-value="!!deleting" max-width="460" @update:model-value="!$event && (deleting = null)">
      <v-card v-if="deleting" class="pa-2" data-testid="category-delete-dialog">
        <v-card-title>¿Eliminar «{{ deleting.name }}»?</v-card-title>
        <v-card-text>Sus movimientos aparecerán como Desconocida hasta que recalcules las categorías.</v-card-text>
        <v-card-actions>
          <v-spacer />
          <v-btn variant="text" data-testid="category-delete-cancel" @click="deleting = null">Cancelar</v-btn>
          <v-btn color="error" variant="flat" data-testid="category-delete-confirm" @click="confirmDelete">Eliminar</v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>
  </div>
</template>

<style scoped>
.category-card {
  border-left: 4px solid var(--cat) !important;
}
.swatch {
  width: 12px;
  height: 12px;
  border-radius: 4px;
  background: var(--cat);
  display: inline-block;
}
.order-field {
  width: 76px;
  flex: none;
}
.word-field {
  max-width: 220px;
  min-width: 160px;
}
.min-w-0 {
  min-width: 0;
}
.list-move {
  transition: transform 0.3s ease;
}
@media (prefers-reduced-motion: reduce) {
  .list-move {
    transition: none;
  }
}
</style>
