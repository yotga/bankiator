import type { Movement } from './types'
import { normalizeText } from '@/utils/format'

/** Categoría configurada por el usuario. */
export interface Category {
  id: string
  name: string
  /** Palabras clave tal como las escribió el usuario (recortadas). */
  words: string[]
  /** Posición 1..N (consecutiva, sin repetir). */
  order: number
}

/** Nombre mostrado para los movimientos sin categoría. */
export const UNKNOWN_CATEGORY = 'Desconocida'

/** Categoría compilada para la asignación: palabras normalizadas. */
export interface CategoryRule {
  id: string
  words: string[]
}

/** Categorías de ejemplo que se crean la primera vez. */
export const DEFAULT_CATEGORIES: Omit<Category, 'id'>[] = [
  { name: 'Consum', words: ['consum'] },
  { name: 'Mercadona', words: ['mercadona'] },
  { name: 'Panadería', words: ['panaderia', 'horno', 'forn'] },
  { name: 'Seguros', words: ['seguro', 'mapfre', 'mutua', 'axa', 'allianz'] },
  { name: 'Internet', words: ['movistar', 'vodafone', 'orange', 'digi', 'fibra'] },
  { name: 'Viajes', words: ['renfe', 'iberia', 'vueling', 'ryanair', 'booking', 'airbnb', 'hotel'] },
  { name: 'Hostelería', words: ['restaurante', 'cafeteria', 'cerveceria'] },
  { name: 'Frutería', words: ['fruteria', 'fruta'] },
  { name: 'Compras', words: ['amazon', 'el corte ingles', 'aliexpress', 'zara', 'miravia', 'temu', 'pccomponentes'] },
].map((c, i) => ({ ...c, order: i + 1 }))

/** Copia ordenada por `order`. */
export function sortCategories(categories: Category[]): Category[] {
  return [...categories].sort((a, b) => a.order - b.order)
}

/** Reglas en orden de evaluación; las categorías sin palabras nunca coinciden y se omiten. */
export function compileRules(categories: Category[]): CategoryRule[] {
  return sortCategories(categories)
    .map((c) => ({ id: c.id, words: c.words.map((w) => normalizeText(w.trim())).filter(Boolean) }))
    .filter((r) => r.words.length > 0)
}

/** Id de la primera categoría con alguna palabra contenida en la descripción, o `null` (Desconocida). */
export function categorize(description: string, rules: CategoryRule[]): string | null {
  const text = normalizeText(description)
  for (const rule of rules) {
    if (rule.words.some((w) => text.includes(w))) return rule.id
  }
  return null
}

/** Categoría de cada movimiento de un CSV, indexada por `seq`. */
export function categorizeSource(movements: Pick<Movement, 'seq' | 'description'>[], rules: CategoryRule[]): (string | null)[] {
  const out: (string | null)[] = new Array(movements.length).fill(null)
  for (const m of movements) out[m.seq] = categorize(m.description, rules)
  return out
}

/**
 * Firma de la configuración que afecta a la asignación (orden, ids y palabras).
 * El nombre no forma parte: renombrar no obliga a recalcular.
 */
export function configSignature(categories: Category[]): string {
  return JSON.stringify(compileRules(categories).map((r) => [r.id, r.words]))
}

const nameKey = (name: string) => normalizeText(name.trim())

/** Error de validación del nombre de una categoría, o `null` si es válido. */
export function validateCategoryName(name: string, categories: Category[], exceptId?: string): string | null {
  const key = nameKey(name)
  if (!key) return 'El nombre es obligatorio'
  if (key === nameKey(UNKNOWN_CATEGORY)) return `"${UNKNOWN_CATEGORY}" es un nombre reservado`
  if (categories.some((c) => c.id !== exceptId && nameKey(c.name) === key)) return 'Ya existe una categoría con ese nombre'
  return null
}

/** Añade una palabra (recortada) si no está vacía ni repetida; devuelve la lista resultante. */
export function addWordTo(words: string[], word: string): string[] {
  const clean = word.trim()
  const key = normalizeText(clean)
  if (!key || words.some((w) => normalizeText(w.trim()) === key)) return words
  return [...words, clean]
}

/** Renumera las categorías 1..N respetando el orden de la lista dada. */
export function renumber(categories: Category[]): Category[] {
  return categories.map((c, i) => (c.order === i + 1 ? c : { ...c, order: i + 1 }))
}

/**
 * Lleva la categoría `id` a la posición `n` (acotada a 1..N); las demás se desplazan
 * conservando su orden relativo.
 */
export function moveTo(categories: Category[], id: string, n: number): Category[] {
  const sorted = sortCategories(categories)
  const from = sorted.findIndex((c) => c.id === id)
  if (from < 0) return renumber(sorted)
  const target = Math.min(Math.max(Math.round(Number.isFinite(n) ? n : 1), 1), sorted.length)
  const [item] = sorted.splice(from, 1)
  sorted.splice(target - 1, 0, item)
  return renumber(sorted)
}
