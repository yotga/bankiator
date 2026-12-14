/**
 * Paleta categórica para las categorías, asignada por posición (orden 1..N).
 * Las 8 primeras posiciones son la paleta de datos de la app; 9–12 son pasos adicionales
 * validados (luminosidad, croma, separación CVD y visión normal entre adyacentes) en
 * claro y oscuro. A partir de 12 categorías los colores se repiten: la identidad la dan
 * siempre la leyenda, el tooltip y el nombre en el listado.
 */
const LIGHT = ['#257DE0', '#F47230', '#00B894', '#F2A600', '#EE7FAC', '#008A17', '#6A4CE2', '#EC4647', '#2A5CBF', '#C25E1F', '#0F9488', '#A77D00']
const DARK = ['#338CED', '#E76624', '#00A888', '#D28E05', '#E24D8B', '#0AAC23', '#9887EF', '#EB6263', '#5B8FE0', '#D9773F', '#2BB5A3', '#B88A12']

/** Gris neutro para Desconocida. */
export const UNKNOWN_COLOR = { light: '#9AA0AE', dark: '#6B7185' }

/** Color de la categoría en la posición `order` (1..N); `null` = Desconocida. */
export function categoryColor(order: number | null, dark = false): string {
  if (order === null) return dark ? UNKNOWN_COLOR.dark : UNKNOWN_COLOR.light
  const palette = dark ? DARK : LIGHT
  const i = (((order - 1) % palette.length) + palette.length) % palette.length
  return palette[i]
}

/**
 * Color de la cuenta (CSV) en la posición `index` (1..N) de la lista de CSV.
 * Reutiliza la paleta categórica, sin el gris reservado a Desconocida.
 */
export function accountColor(index: number, dark = false): string {
  return categoryColor(index, dark)
}
