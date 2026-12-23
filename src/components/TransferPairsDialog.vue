<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useDisplay } from 'vuetify'
import { useSourcesStore } from '@/stores/sources'
import { useFiltersStore } from '@/stores/filters'
import { findTransferPairs, type TransferPair } from '@/domain/transfers'
import { formatAmount, formatCount, formatDate } from '@/utils/format'
import type { Movement } from '@/domain/types'

const open = defineModel<boolean>({ default: false })

const sources = useSourcesStore()
const filters = useFiltersStore()
const { xs } = useDisplay()

/** Instantánea al abrir: lo que se muestra es exactamente lo que se aplica. */
const pairs = ref<TransferPair[]>([])
const saving = ref(false)
const error = ref<string | null>(null)

watch(
  open,
  (isOpen) => {
    if (!isOpen) return
    pairs.value = findTransferPairs(filters.filteredMovements)
    error.value = null
  },
  { immediate: true },
)

const dialogOpen = computed({
  get: () => open.value,
  set: (value) => {
    if (!value && saving.value) return
    open.value = value
  },
})

const movementCount = computed(() => pairs.value.length * 2)

async function apply(hidden: boolean) {
  if (pairs.value.length === 0) return
  saving.value = true
  error.value = null
  try {
    await sources.setHidden(
      pairs.value.flatMap((p) => [p.out.id, p.in.id]),
      hidden,
    )
    saving.value = false
    open.value = false
  } catch (e) {
    error.value = e instanceof Error ? e.message : 'No se ha podido cambiar la visibilidad'
    saving.value = false
  }
}

const sourceName = (m: Movement) => sources.sourceNames.get(m.sourceId) ?? ''
const daysText = (days: number) => (days === 0 ? 'Mismo día' : days === 1 ? '1 día' : `${days} días`)
</script>

<template>
  <v-dialog v-model="dialogOpen" :max-width="xs ? undefined : 760" :fullscreen="xs" :persistent="saving" scrollable>
    <v-card class="pa-2" data-testid="transfers-dialog">
      <v-card-title class="text-h6">Transferencias entre cuentas</v-card-title>
      <v-card-subtitle v-if="pairs.length > 0" class="subtitle" data-testid="transfers-count">
        <span class="num">{{ formatCount(pairs.length) }}</span> {{ pairs.length === 1 ? 'par' : 'pares' }} ·
        <span class="num">{{ formatCount(movementCount) }}</span> movimientos
      </v-card-subtitle>
      <v-card-text class="pt-3">
        <div v-if="pairs.length === 0" class="text-medium-emphasis py-4" data-testid="transfers-empty">
          No se han encontrado transferencias: ningún gasto tiene un ingreso del mismo importe en otra cuenta con 5 días o menos de diferencia.
        </div>
        <template v-else>
          <p class="text-body-2 text-medium-emphasis mb-3">
            Gastos e ingresos del mismo importe en cuentas distintas con 5 días o menos de diferencia. Al ocultarlos no cuentan en los ingresos
            ni en los gastos del listado ni del dashboard.
          </p>
          <ul class="pairs">
            <li v-for="p in pairs" :key="`${p.out.id}|${p.in.id}`" class="pair" data-testid="transfer-pair">
              <div v-for="m in [p.out, p.in]" :key="m.id" class="pair__row" :class="{ 'pair__row--hidden': m.hidden }" data-testid="transfer-movement" :data-hidden="m.hidden ? 'true' : 'false'">
                <v-icon
                  :icon="m.hidden ? 'mdi-eye-off-outline' : 'mdi-eye-outline'"
                  size="18"
                  :color="m.hidden ? undefined : 'primary'"
                  role="img"
                  :aria-label="m.hidden ? 'No visible' : 'Visible'"
                  class="pair__eye"
                />
                <span class="num pair__date">{{ formatDate(m.date) }}</span>
                <span class="pair__desc">{{ m.description }}</span>
                <span class="num font-weight-medium pair__amount" :class="m.amount < 0 ? 'text-expense-text' : 'text-income-text'">{{ formatAmount(m.amount) }}</span>
                <v-chip size="small" variant="tonal" color="primary" label class="pair__source">{{ sourceName(m) }}</v-chip>
              </div>
              <div class="pair__days text-caption text-medium-emphasis" data-testid="transfer-days">
                <v-icon icon="mdi-swap-vertical" size="14" /> {{ daysText(p.days) }}
              </div>
            </li>
          </ul>
        </template>
        <v-alert v-if="error" type="error" variant="tonal" density="compact" class="mt-3" data-testid="transfers-error">{{ error }}</v-alert>
      </v-card-text>
      <v-card-actions class="flex-wrap">
        <v-btn variant="text" :disabled="saving" data-testid="transfers-close" @click="dialogOpen = false">Cerrar</v-btn>
        <v-spacer />
        <template v-if="pairs.length > 0">
          <v-btn variant="text" prepend-icon="mdi-eye-outline" :disabled="saving" data-testid="transfers-show" @click="apply(false)">Mostrar todos</v-btn>
          <v-btn color="primary" variant="flat" prepend-icon="mdi-eye-off-outline" :loading="saving" data-testid="transfers-hide" @click="apply(true)">
            Ocultar todos
          </v-btn>
        </template>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.subtitle {
  white-space: normal;
}
.pairs {
  list-style: none;
  padding: 0;
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.pair {
  border: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  border-radius: 8px;
  padding: 8px 12px;
}
.pair__row {
  display: grid;
  grid-template-columns: auto 92px minmax(0, 1fr) 120px 160px;
  align-items: center;
  gap: 8px;
  min-height: 32px;
}
.pair__row--hidden > :not(.pair__eye) {
  opacity: 0.55;
}
.pair__desc {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.pair__amount {
  text-align: right;
  white-space: nowrap;
}
.pair__source {
  justify-self: start;
  max-width: 100%;
  min-width: 0;
  overflow: hidden;
}
.pair__source :deep(.v-chip__content) {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.pair__days {
  display: flex;
  align-items: center;
  gap: 4px;
  padding-left: 26px;
}
@media (max-width: 600px) {
  .pair__row {
    grid-template-columns: auto auto minmax(0, 1fr) auto;
    grid-template-areas:
      'eye date source amount'
      'eye desc desc desc';
    row-gap: 0;
    padding: 4px 0;
  }
  .pair__eye {
    grid-area: eye;
  }
  .pair__date {
    grid-area: date;
  }
  .pair__desc {
    grid-area: desc;
  }
  .pair__amount {
    grid-area: amount;
  }
  .pair__source {
    grid-area: source;
  }
}
</style>
