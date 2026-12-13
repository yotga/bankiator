import { onBeforeUnmount, ref, type Ref } from 'vue'

const QUERY = '(prefers-reduced-motion: reduce)'

export function prefersReducedMotion(): boolean {
  try {
    return window.matchMedia(QUERY).matches
  } catch {
    return false
  }
}

/** Ref reactiva a la preferencia del sistema de reducir movimiento. */
export function useReducedMotion(): Ref<boolean> {
  const reduced = ref(prefersReducedMotion())
  let mql: MediaQueryList | null = null
  const onChange = (e: MediaQueryListEvent) => (reduced.value = e.matches)
  try {
    mql = window.matchMedia(QUERY)
    mql.addEventListener?.('change', onChange)
  } catch {
    mql = null
  }
  onBeforeUnmount(() => mql?.removeEventListener?.('change', onChange))
  return reduced
}
