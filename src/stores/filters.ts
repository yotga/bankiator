import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import type { IsoDate, Movement } from '@/domain/types'
import { useSourcesStore } from './sources'

export const useFiltersStore = defineStore('filters', () => {
  const sourcesStore = useSourcesStore()

  const dateFrom = ref<IsoDate | null>(null)
  const dateTo = ref<IsoDate | null>(null)
  /**
   * Se guardan los CSV *deseleccionados*: así todos están seleccionados por defecto
   * y un CSV recién importado queda seleccionado automáticamente.
   */
  const excluded = ref<Set<string>>(new Set())

  const rangeError = computed<string | null>(() =>
    dateFrom.value && dateTo.value && dateFrom.value > dateTo.value
      ? 'La fecha desde es posterior a la fecha hasta'
      : null,
  )

  /** Rango efectivo (si es inválido no se aplica). */
  const effectiveFrom = computed(() => (rangeError.value ? null : dateFrom.value))
  const effectiveTo = computed(() => (rangeError.value ? null : dateTo.value))

  const selectedSourceIds = computed<string[]>({
    get: () => sourcesStore.sources.filter((s) => !excluded.value.has(s.id)).map((s) => s.id),
    set: (ids) => {
      const keep = new Set(ids)
      excluded.value = new Set(sourcesStore.sources.filter((s) => !keep.has(s.id)).map((s) => s.id))
    },
  })

  const selectedSet = computed(() => new Set(selectedSourceIds.value))

  const filteredMovements = computed<Movement[]>(() => {
    const from = effectiveFrom.value
    const to = effectiveTo.value
    const selected = selectedSet.value
    return sourcesStore.allMovements.filter(
      (m) => selected.has(m.sourceId) && (!from || m.date >= from) && (!to || m.date <= to),
    )
  })

  const isDefault = computed(() => !dateFrom.value && !dateTo.value && selectedSourceIds.value.length === sourcesStore.sources.length)

  function reset(): void {
    dateFrom.value = null
    dateTo.value = null
    excluded.value = new Set()
  }

  return { dateFrom, dateTo, rangeError, effectiveFrom, effectiveTo, selectedSourceIds, selectedSet, filteredMovements, isDefault, reset }
})
