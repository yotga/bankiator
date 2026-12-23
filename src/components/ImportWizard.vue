<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue'
import { useSourcesStore } from '@/stores/sources'
import type { PendingFile } from '@/stores/importQueue'
import { DATE_FORMATS, type ImportConfig } from '@/domain/types'
import { columnLabels, decode, type ParsedTable } from '@/domain/csv-parse'
import { sheetTable, suggestConfig, suggestFormats, suggestSheetConfig } from '@/domain/import'
import { suggestMapping } from '@/domain/detect'
import { mappingErrors, normalize } from '@/domain/normalize'
import { parseTable } from '@/domain/csv-parse'
import { parseAmount, parseDate } from '@/domain/values'
import { formatAmount, formatDate } from '@/utils/format'

const props = defineProps<{ file: PendingFile }>()
const emit = defineEmits<{ close: [imported: boolean] }>()

const sources = useSourcesStore()

const step = ref(1)
const saving = ref(false)
const saveError = ref<string | null>(null)
const name = ref(props.file.fileName.replace(/\.[^.]+$/, ''))
const workbook = props.file.kind === 'xlsx' ? props.file.workbook : undefined
const isXlsx = !!workbook
const config = reactive<ImportConfig>(suggestConfig(props.file.raw, workbook))

const duplicateOf = computed(() => sources.findByHash(props.file.hash)?.name ?? null)
const duplicateAccepted = ref(false)

// ---------- Paso 1: formato del archivo ----------
const DELIMITER_OPTIONS = [
  { title: 'Punto y coma ( ; )', value: ';' },
  { title: 'Coma ( , )', value: ',' },
  { title: 'Tabulador', value: '\t' },
  { title: 'Barra vertical ( | )', value: '|' },
  { title: 'Otro…', value: 'other' },
]
const delimiterChoice = ref(DELIMITER_OPTIONS.some((o) => o.value === config.delimiter) ? config.delimiter : 'other')
const customDelimiter = ref(delimiterChoice.value === 'other' ? config.delimiter : '')
watch([delimiterChoice, customDelimiter], ([choice, custom]) => {
  if (choice !== 'other') config.delimiter = choice
  else if (custom) config.delimiter = custom.slice(0, 1)
})

const ENCODING_OPTIONS = [
  { title: 'UTF-8', value: 'utf-8' },
  { title: 'ISO-8859-1 / Windows-1252', value: 'windows-1252' },
]

// Hojas del libro (solo .xlsx)
const sheetItems = (workbook?.sheets ?? []).map((s) => s.name)
// Al cambiar de hoja se vuelven a proponer filas a ignorar, cabecera, mapeo y formatos.
watch(
  () => config.sheet,
  (sheet) => {
    if (!workbook || sheet === undefined) return
    const { skipRows, hasHeader, columns, decimalSep, thousandsSep, dateFormat } = suggestSheetConfig(workbook, sheet)
    Object.assign(config, { skipRows, hasHeader, columns, decimalSep, thousandsSep, dateFormat })
  },
)

const text = computed(() => decode(props.file.raw, config.encoding))
const table = computed<ParsedTable>(() => {
  const skipRows = Math.max(0, Number(config.skipRows) || 0)
  if (workbook) {
    const sheet = workbook.sheets.find((s) => s.name === config.sheet)
    return sheet ? sheetTable(sheet, { skipRows, hasHeader: config.hasHeader }) : { header: null, rows: [] }
  }
  return parseTable(text.value, { delimiter: config.delimiter, skipRows, hasHeader: config.hasHeader })
})
const labels = computed(() => columnLabels(table.value))

// Si cambian las columnas (por delimitador, cabecera o filas ignoradas) se vuelve a proponer el mapeo.
watch(
  () => labels.value.join('\u0000'),
  () => {
    config.columns = suggestMapping(table.value)
    Object.assign(config, suggestFormats(table.value, config.columns))
  },
)

const nameError = computed(() => {
  if (!name.value.trim()) return 'El nombre es obligatorio'
  if (sources.isNameTaken(name.value)) return 'Ya existe un archivo importado con ese nombre'
  return null
})

const previewRows = computed(() => table.value.rows.slice(0, 8))

// ---------- Paso 2: mapeo ----------
const columnItems = computed(() => labels.value.map((title, value) => ({ title, value })))
const balanceItems = computed(() => [{ title: 'Calcular desde importes', value: null as number | null }, ...columnItems.value])
const MAPPING_FIELDS = [
  { key: 'date', label: 'Fecha', icon: 'mdi-calendar', required: true },
  { key: 'description', label: 'Descripción', icon: 'mdi-text', required: true },
  { key: 'amount', label: 'Importe', icon: 'mdi-cash', required: true },
  { key: 'balance', label: 'Saldo (opcional)', icon: 'mdi-scale-balance', required: false },
] as const
const mappingProblems = computed(() => mappingErrors(config.columns))
function examples(col: number | null): string {
  if (col === null) return ''
  return table.value.rows
    .slice(0, 3)
    .map((r) => r.cells[col] ?? '')
    .filter(Boolean)
    .join(' · ')
}

// Al cambiar el mapeo de fecha/importe/saldo se proponen de nuevo los formatos.
watch(
  () => [config.columns.date, config.columns.amount, config.columns.balance],
  () => Object.assign(config, suggestFormats(table.value, config.columns)),
)

// ---------- Paso 3: formatos ----------
const DECIMAL_OPTIONS = [
  { title: 'Coma ( 1,50 )', value: ',' },
  { title: 'Punto ( 1.50 )', value: '.' },
]
const THOUSANDS_OPTIONS = [
  { title: 'Punto ( 1.000 )', value: '.' },
  { title: 'Coma ( 1,000 )', value: ',' },
  { title: 'Espacio ( 1 000 )', value: ' ' },
  { title: 'Ninguno ( 1000 )', value: '' },
]
const DATE_OPTIONS = DATE_FORMATS.map((f) => ({ title: f, value: f }))

const formatSameSeparators = computed(() =>
  config.decimalSep === config.thousandsSep ? 'El separador decimal y el de miles no pueden ser iguales' : null,
)

const sampleAmount = computed(() => {
  const col = config.columns.amount
  const raw = col === null ? '' : (table.value.rows.find((r) => (r.cells[col] ?? '') !== '')?.cells[col] ?? '')
  let value = parseAmount(raw, config.decimalSep, config.thousandsSep)
  if (value !== null && config.invertSign) value = -value
  return { raw, result: value === null ? null : formatAmount(value) }
})
const sampleDate = computed(() => {
  const col = config.columns.date
  const raw = col === null ? '' : (table.value.rows.find((r) => (r.cells[col] ?? '') !== '')?.cells[col] ?? '')
  const iso = parseDate(raw, config.dateFormat)
  return { raw, result: iso ? formatDate(iso) : null }
})

// ---------- Paso 4: previsualización ----------
const result = computed(() => (step.value === 4 ? normalize(table.value.rows, config) : { movements: [], invalid: [] }))
const previewHeaders = [
  { title: 'Fecha', key: 'date', width: 120 },
  { title: 'Descripción', key: 'description' },
  { title: 'Importe', key: 'amount', align: 'end' as const },
  { title: 'Saldo', key: 'balance', align: 'end' as const },
]

// ---------- Navegación ----------
const canAdvance = computed(() => {
  switch (step.value) {
    case 1:
      return !nameError.value && table.value.rows.length > 0 && (!duplicateOf.value || duplicateAccepted.value) && !!config.delimiter
    case 2:
      return mappingProblems.value.length === 0
    case 3:
      return !formatSameSeparators.value
    case 4:
      return result.value.movements.length > 0 && !saving.value
    default:
      return false
  }
})

const STEPS = ['Archivo', 'Columnas', 'Formatos', 'Revisión']

async function confirm() {
  saving.value = true
  saveError.value = null
  try {
    await sources.add({
      name: name.value,
      fileName: props.file.fileName,
      raw: props.file.raw,
      hash: props.file.hash,
      config: { ...config, skipRows: Number(config.skipRows) || 0 },
      workbook,
    })
    emit('close', true)
  } catch (e) {
    saveError.value = e instanceof Error ? e.message : String(e)
  } finally {
    saving.value = false
  }
}

function nextStep() {
  if (!canAdvance.value) return
  if (step.value < 4) step.value++
  else void confirm()
}
</script>

<template>
  <v-card class="import-wizard" data-testid="import-wizard">
    <v-card-item class="pb-0">
      <template #prepend>
        <v-avatar color="primary" variant="tonal" rounded="lg"><v-icon icon="mdi-file-import-outline" /></v-avatar>
      </template>
      <v-card-title>Importar archivo</v-card-title>
      <v-card-subtitle>{{ file.fileName }}</v-card-subtitle>
      <template #append>
        <v-btn icon="mdi-close" variant="text" aria-label="Cancelar importación" data-testid="wizard-close" @click="emit('close', false)" />
      </template>
    </v-card-item>

    <v-stepper v-model="step" flat alt-labels class="bg-transparent" hide-actions>
      <v-stepper-header class="elevation-0">
        <template v-for="(label, i) in STEPS" :key="label">
          <v-stepper-item :value="i + 1" :title="label" :complete="step > i + 1" color="primary" />
          <v-divider v-if="i < STEPS.length - 1" />
        </template>
      </v-stepper-header>

      <v-stepper-window>
        <!-- Paso 1 -->
        <v-stepper-window-item :value="1">
          <v-alert v-if="duplicateOf" type="warning" variant="tonal" class="mb-4" data-testid="duplicate-warning">
            Este archivo tiene el mismo contenido que el archivo importado <strong>«{{ duplicateOf }}»</strong>. Si continúas, sus movimientos aparecerán duplicados.
            <div class="mt-3 d-flex ga-2 flex-wrap">
              <v-btn size="small" color="warning" :variant="duplicateAccepted ? 'flat' : 'outlined'" data-testid="duplicate-continue" @click="duplicateAccepted = true">
                <v-icon v-if="duplicateAccepted" start icon="mdi-check" />Continuar de todos modos
              </v-btn>
              <v-btn size="small" variant="text" data-testid="duplicate-cancel" @click="emit('close', false)">Cancelar importación</v-btn>
            </div>
          </v-alert>
          <v-row dense>
            <v-col cols="12" md="6">
              <v-text-field v-model="name" label="Nombre del archivo" prepend-inner-icon="mdi-tag-outline" :error-messages="nameError ?? undefined" autofocus data-testid="source-name" />
            </v-col>
            <template v-if="isXlsx">
              <v-col cols="12" md="6">
                <v-select v-model="config.sheet" :items="sheetItems" label="Hoja" prepend-inner-icon="mdi-table" data-testid="sheet" />
              </v-col>
            </template>
            <template v-else>
              <v-col cols="12" md="6">
                <v-select v-model="config.encoding" :items="ENCODING_OPTIONS" label="Codificación" data-testid="encoding" />
              </v-col>
              <v-col cols="12" :md="delimiterChoice === 'other' ? 4 : 6">
                <v-select v-model="delimiterChoice" :items="DELIMITER_OPTIONS" label="Delimitador" data-testid="delimiter" />
              </v-col>
              <v-col v-if="delimiterChoice === 'other'" cols="12" md="2">
                <v-text-field v-model="customDelimiter" label="Carácter" maxlength="1" />
              </v-col>
            </template>
            <v-col cols="6" md="3">
              <v-text-field v-model.number="config.skipRows" type="number" min="0" label="Filas a ignorar" data-testid="skip-rows" />
            </v-col>
            <v-col cols="6" md="3" class="d-flex align-center">
              <v-switch v-model="config.hasHeader" color="primary" label="Fila de cabecera" hide-details inset />
            </v-col>
          </v-row>
          <div class="text-subtitle-2 mb-2 mt-2">Vista previa del archivo</div>
          <div class="preview-scroll" data-testid="raw-preview">
            <v-table density="compact" class="rounded-lg border">
              <thead>
                <tr>
                  <th v-for="(l, i) in labels" :key="i" class="text-no-wrap">{{ l }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="row in previewRows" :key="row.line">
                  <td v-for="(_, i) in labels" :key="i" class="text-no-wrap">{{ row.cells[i] ?? '' }}</td>
                </tr>
                <tr v-if="previewRows.length === 0">
                  <td :colspan="Math.max(labels.length, 1)" class="text-medium-emphasis">No hay filas con esta configuración</td>
                </tr>
              </tbody>
            </v-table>
          </div>
        </v-stepper-window-item>

        <!-- Paso 2 -->
        <v-stepper-window-item :value="2">
          <p class="text-body-2 text-medium-emphasis mb-4">Indica qué columna del archivo corresponde a cada campo.</p>
          <v-row dense>
            <v-col v-for="field in MAPPING_FIELDS" :key="field.key" cols="12" md="6">
              <v-select
                v-model="config.columns[field.key]"
                :items="field.key === 'balance' ? balanceItems : columnItems"
                :label="field.label"
                :prepend-inner-icon="field.icon"
                :clearable="field.required"
                :hint="examples(config.columns[field.key]) ? `Ej.: ${examples(config.columns[field.key])}` : undefined"
                persistent-hint
                :data-testid="`map-${field.key}`"
              />
            </v-col>
          </v-row>
          <v-alert v-if="config.columns.balance === null" type="info" variant="tonal" density="compact" class="mt-4" data-testid="balance-computed-info">
            No se ha asignado columna de saldo: se calculará partiendo de 0 en el movimiento más antiguo y sumando los importes en orden cronológico.
          </v-alert>
          <v-alert v-for="p in mappingProblems" :key="p" type="error" variant="tonal" density="compact" class="mt-2" data-testid="mapping-error">{{ p }}</v-alert>
        </v-stepper-window-item>

        <!-- Paso 3 -->
        <v-stepper-window-item :value="3">
          <p class="text-body-2 text-medium-emphasis mb-4">Indica cómo están escritos los números y las fechas en el archivo.</p>
          <v-row dense>
            <v-col cols="12" sm="6"><v-select v-model="config.decimalSep" :items="DECIMAL_OPTIONS" label="Separador decimal" data-testid="decimal-sep" /></v-col>
            <v-col cols="12" sm="6"><v-select v-model="config.thousandsSep" :items="THOUSANDS_OPTIONS" label="Separador de miles" :error-messages="formatSameSeparators ?? undefined" data-testid="thousands-sep" /></v-col>
            <v-col cols="12" sm="6"><v-select v-model="config.dateFormat" :items="DATE_OPTIONS" label="Formato de fecha" data-testid="date-format" /></v-col>
            <v-col cols="12" sm="6" class="d-flex align-center">
              <v-switch v-model="config.invertSign" color="primary" label="Invertir signo del importe" hide-details inset data-testid="invert-sign" />
            </v-col>
          </v-row>
          <v-row dense class="mt-2">
            <v-col cols="12" sm="6">
              <v-sheet rounded="lg" border class="pa-3" data-testid="sample-amount">
                <div class="text-caption text-medium-emphasis">Importe de ejemplo</div>
                <div class="d-flex align-center ga-2 flex-wrap">
                  <code>{{ sampleAmount.raw || '—' }}</code><v-icon icon="mdi-arrow-right" size="small" />
                  <strong v-if="sampleAmount.result">{{ sampleAmount.result }}</strong>
                  <span v-else class="text-error">No válido</span>
                </div>
              </v-sheet>
            </v-col>
            <v-col cols="12" sm="6">
              <v-sheet rounded="lg" border class="pa-3" data-testid="sample-date">
                <div class="text-caption text-medium-emphasis">Fecha de ejemplo</div>
                <div class="d-flex align-center ga-2 flex-wrap">
                  <code>{{ sampleDate.raw || '—' }}</code><v-icon icon="mdi-arrow-right" size="small" />
                  <strong v-if="sampleDate.result">{{ sampleDate.result }}</strong>
                  <span v-else class="text-error">No válida</span>
                </div>
              </v-sheet>
            </v-col>
          </v-row>
        </v-stepper-window-item>

        <!-- Paso 4 -->
        <v-stepper-window-item :value="4">
          <div class="d-flex ga-2 flex-wrap mb-4">
            <v-chip color="success" variant="tonal" prepend-icon="mdi-check-circle-outline" data-testid="valid-count">{{ result.movements.length }} filas válidas</v-chip>
            <v-chip v-if="result.invalid.length" color="error" variant="tonal" prepend-icon="mdi-alert-circle-outline" data-testid="invalid-count">{{ result.invalid.length }} filas no válidas</v-chip>
            <v-chip v-if="config.columns.balance === null" color="info" variant="tonal" prepend-icon="mdi-calculator-variant-outline">Saldo calculado</v-chip>
          </div>
          <v-alert v-if="result.movements.length === 0" type="error" variant="tonal" class="mb-4" data-testid="no-valid-rows">
            Ninguna fila puede interpretarse con la configuración actual. Vuelve atrás para revisarla.
          </v-alert>
          <v-expansion-panels v-if="result.invalid.length" class="mb-4" variant="accordion">
            <v-expansion-panel title="Filas no válidas (no se importarán)" data-testid="invalid-rows">
              <v-expansion-panel-text>
                <v-list density="compact" max-height="200" class="overflow-y-auto">
                  <v-list-item v-for="row in result.invalid" :key="row.line" :title="`Línea ${row.line}`" :subtitle="row.reason" prepend-icon="mdi-alert-outline" />
                </v-list>
              </v-expansion-panel-text>
            </v-expansion-panel>
          </v-expansion-panels>
          <v-data-table
            v-if="result.movements.length"
            :headers="previewHeaders"
            :items="result.movements"
            :items-per-page="5"
            density="compact"
            class="rounded-lg border"
            item-value="seq"
            data-testid="normalized-preview"
          >
            <template #[`item.date`]="{ item }">{{ formatDate(item.date) }}</template>
            <template #[`item.amount`]="{ item }">
              <span :class="item.amount < 0 ? 'text-expense-text' : 'text-income-text'" class="font-weight-medium">{{ formatAmount(item.amount) }}</span>
            </template>
            <template #[`item.balance`]="{ item }">{{ formatAmount(item.balance) }}</template>
          </v-data-table>
          <v-alert v-if="saveError" type="error" variant="tonal" class="mt-4">{{ saveError }}</v-alert>
        </v-stepper-window-item>
      </v-stepper-window>
    </v-stepper>

    <v-divider />
    <v-card-actions class="pa-4">
      <v-btn variant="text" data-testid="wizard-cancel" @click="emit('close', false)">Cancelar</v-btn>
      <v-spacer />
      <v-btn v-if="step > 1" variant="tonal" prepend-icon="mdi-arrow-left" data-testid="wizard-back" @click="step--">Atrás</v-btn>
      <v-btn
        color="primary"
        variant="flat"
        :disabled="!canAdvance"
        :loading="saving"
        :append-icon="step < 4 ? 'mdi-arrow-right' : 'mdi-check'"
        data-testid="wizard-next"
        @click="nextStep"
      >
        {{ step < 4 ? 'Siguiente' : 'Importar' }}
      </v-btn>
    </v-card-actions>
  </v-card>
</template>

<style scoped>
.preview-scroll {
  overflow-x: auto;
  max-width: 100%;
}
.preview-scroll :deep(td),
.preview-scroll :deep(th) {
  max-width: 260px;
  overflow: hidden;
  text-overflow: ellipsis;
}
</style>
