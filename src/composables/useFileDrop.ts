import { ref } from 'vue'

/**
 * Estado y manejadores para soltar archivos sobre un elemento.
 * Cuenta entradas/salidas para que pasar por encima de elementos hijos no apague el resaltado.
 */
export function useFileDrop(onFiles: (files: File[]) => void) {
  const dragging = ref(false)
  let depth = 0

  function onEnter() {
    depth++
    dragging.value = true
  }
  function onLeave() {
    depth = Math.max(0, depth - 1)
    if (depth === 0) dragging.value = false
  }
  function onDrop(e: DragEvent) {
    depth = 0
    dragging.value = false
    const files = e.dataTransfer?.files
    if (files?.length) onFiles(Array.from(files))
  }

  return { dragging, onEnter, onLeave, onDrop }
}
