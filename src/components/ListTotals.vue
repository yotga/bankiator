<script setup lang="ts">
import { computed } from 'vue'
import { formatAmount } from '@/utils/format'

/** Totales del listado: `expense` llega en negativo, como en la columna importe. */
const props = defineProps<{ income: number; expense: number; balance: number }>()

const items = computed(() => [
  { key: 'income', title: 'Ingresos', value: props.income, icon: 'mdi-arrow-down-bold-circle-outline', color: 'income', negative: false },
  { key: 'expense', title: 'Gastos', value: props.expense, icon: 'mdi-arrow-up-bold-circle-outline', color: 'expense', negative: true },
  { key: 'balance', title: 'Balance', value: props.balance, icon: 'mdi-scale-balance', color: props.balance < 0 ? 'expense' : 'income', negative: props.balance < 0 },
])
</script>

<template>
  <v-card class="mb-surface list-totals" data-testid="list-totals">
    <div v-for="item in items" :key="item.key" class="list-totals__item" :data-testid="`total-${item.key}`">
      <v-icon :icon="item.icon" :color="item.color" size="20" class="list-totals__icon" />
      <div class="min-w-0">
        <div class="text-caption text-medium-emphasis">{{ item.title }}</div>
        <div
          class="num font-weight-bold list-totals__value"
          :class="item.negative ? 'text-expense-text' : 'text-income-text'"
          :data-sign="item.negative ? 'negative' : 'positive'"
          data-testid="total-value"
        >
          {{ formatAmount(item.value) }}
        </div>
      </div>
    </div>
  </v-card>
</template>

<style scoped>
.list-totals {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
}
.list-totals__item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 16px;
  min-width: 0;
}
.list-totals__item + .list-totals__item {
  border-left: 1px solid rgba(var(--v-border-color), 0.08);
}
.list-totals__value {
  font-size: 1.15rem;
  overflow: hidden;
  text-overflow: ellipsis;
}
.min-w-0 {
  min-width: 0;
}
@media (max-width: 600px) {
  .list-totals__item {
    padding: 8px 10px;
  }
  .list-totals__icon {
    display: none;
  }
  .list-totals__value {
    font-size: 0.95rem;
  }
}
</style>
