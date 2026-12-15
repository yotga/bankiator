<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { formatDate, parseDisplayDate, toIso } from '@/utils/format'
import type { IsoDate } from '@/domain/types'

const props = defineProps<{ modelValue: IsoDate | null; label: string; errorMessages?: string | string[] }>()
const emit = defineEmits<{
  'update:modelValue': [value: IsoDate | null]
  /** Si el texto escrito es una fecha válida (o está vacío). */
  'update:valid': [valid: boolean]
}>()

const text = ref(props.modelValue ? formatDate(props.modelValue) : '')
const menu = ref(false)
const formatError = ref<string | null>(null)

watch(
  () => props.modelValue,
  (v) => {
    const current = parseDisplayDate(text.value)
    if (v !== current) text.value = v ? formatDate(v) : ''
    if (v) formatError.value = null
  },
)

/** Inserta guiones automáticamente mientras se escribe: dd-mm-aaaa */
function onInput(value: string) {
  let v = value.replace(/[^\d-/]/g, '').replace(/\//g, '-')
  const digits = v.replace(/-/g, '')
  if (!v.includes('-') && digits.length > 2) {
    v = digits.slice(0, 2) + '-' + digits.slice(2, 4) + (digits.length > 4 ? '-' + digits.slice(4, 8) : '')
  }
  text.value = v.slice(0, 10)
  commit(false)
  emit('update:valid', !text.value.trim() || parseDisplayDate(text.value.trim()) !== null)
}

function commit(showErrors = true) {
  const v = text.value.trim()
  if (!v) {
    formatError.value = null
    emit('update:modelValue', null)
    return
  }
  const iso = parseDisplayDate(v)
  if (iso) {
    formatError.value = null
    if (iso !== props.modelValue) emit('update:modelValue', iso)
  } else if (showErrors) {
    formatError.value = 'Usa el formato dd-mm-aaaa'
  }
}

const pickerValue = computed<Date | null>({
  get: () => {
    if (!props.modelValue) return null
    const [y, m, d] = props.modelValue.split('-').map(Number)
    return new Date(y, m - 1, d)
  },
  set: (date) => {
    if (!date) return
    const iso = toIso(date.getFullYear(), date.getMonth() + 1, date.getDate())
    text.value = formatDate(iso)
    formatError.value = null
    emit('update:modelValue', iso)
    emit('update:valid', true)
    menu.value = false
  },
})

const errors = computed(() => {
  const list: string[] = []
  if (formatError.value) list.push(formatError.value)
  if (props.errorMessages) list.push(...(Array.isArray(props.errorMessages) ? props.errorMessages : [props.errorMessages]))
  return list
})

function clear() {
  text.value = ''
  formatError.value = null
  emit('update:modelValue', null)
  emit('update:valid', true)
}
</script>

<template>
  <v-text-field
    :model-value="text"
    :label="label"
    placeholder="dd-mm-aaaa"
    prepend-inner-icon="mdi-calendar"
    :error-messages="errors"
    clearable
    hide-details="auto"
    inputmode="numeric"
    maxlength="10"
    @update:model-value="onInput($event ?? '')"
    @blur="commit()"
    @keydown.enter="commit()"
    @click:clear="clear"
  >
    <template #append-inner>
      <v-menu v-model="menu" :close-on-content-click="false" location="bottom end">
        <template #activator="{ props: activator }">
          <v-btn v-bind="activator" icon="mdi-calendar-month-outline" variant="text" size="small" density="comfortable" :aria-label="`Elegir ${label}`" />
        </template>
        <v-date-picker v-model="pickerValue" show-adjacent-months :first-day-of-week="1" color="primary" />
      </v-menu>
    </template>
  </v-text-field>
</template>
