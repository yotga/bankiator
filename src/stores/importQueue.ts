import { defineStore } from 'pinia'
import { ref, shallowRef } from 'vue'
import { decode, detectEncoding, looksLikeText, parseTable } from '@/domain/csv-parse'
import { detectLayout } from '@/domain/detect'
import { hashContent } from '@/domain/import'

export interface PendingFile {
  fileName: string
  raw: ArrayBuffer
  hash: string
}

function readAsArrayBuffer(file: File): Promise<ArrayBuffer> {
  if (typeof file.arrayBuffer === 'function') return file.arrayBuffer()
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as ArrayBuffer)
    reader.onerror = () => reject(reader.error)
    reader.readAsArrayBuffer(file)
  })
}

/** Valida que el archivo es texto delimitado; devuelve el motivo si no lo es. */
export function delimitedTextError(raw: ArrayBuffer): string | null {
  if (raw.byteLength === 0) return 'el archivo está vacío'
  const text = decode(raw, detectEncoding(raw))
  if (!looksLikeText(text)) return 'no es un archivo de texto'
  const { delimiter, skipRows } = detectLayout(text)
  const table = parseTable(text, { delimiter, skipRows, hasHeader: false })
  const maxCols = Math.max(0, ...table.rows.slice(0, 50).map((r) => r.cells.length))
  if (maxCols < 2) return 'no se reconocen columnas separadas por un delimitador'
  return null
}

/**
 * Cola de archivos a importar: el asistente se abre de forma secuencial,
 * un archivo cada vez.
 */
export const useImportQueue = defineStore('importQueue', () => {
  const queue = shallowRef<File[]>([])
  const current = shallowRef<PendingFile | null>(null)
  const errors = ref<string[]>([])
  const busy = ref(false)

  function enqueue(files: Iterable<File>): void {
    queue.value = [...queue.value, ...files]
    void next()
  }

  async function next(): Promise<void> {
    if (current.value || busy.value) return
    busy.value = true
    try {
      while (queue.value.length > 0) {
        const [file, ...rest] = queue.value
        queue.value = rest
        try {
          const raw = await readAsArrayBuffer(file)
          const error = delimitedTextError(raw)
          if (error) {
            errors.value = [...errors.value, `No se pudo importar «${file.name}»: ${error}.`]
            continue
          }
          current.value = { fileName: file.name, raw, hash: await hashContent(raw) }
          return
        } catch {
          errors.value = [...errors.value, `No se pudo leer «${file.name}».`]
        }
      }
    } finally {
      busy.value = false
    }
  }

  /** Cierra el asistente actual (importado o cancelado) y pasa al siguiente. */
  function finishCurrent(): void {
    current.value = null
    void next()
  }

  function dismissError(index: number): void {
    errors.value = errors.value.filter((_, i) => i !== index)
  }

  return { queue, current, errors, busy, enqueue, finishCurrent, dismissError }
})
