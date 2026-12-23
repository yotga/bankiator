import type { IsoDate, Movement } from '@/domain/types'

/** Par de transferencia entre cuentas: el gasto en la cuenta de origen y el ingreso en la de destino. */
export interface TransferPair {
  /** Movimiento negativo (salida). */
  out: Movement
  /** Movimiento positivo (entrada). */
  in: Movement
  /** Días de diferencia entre ambas fechas (valor absoluto). */
  days: number
}

const DAY_MS = 86_400_000

/** Día como número entero (días desde la época), sin zona horaria. */
function dayNumber(iso: IsoDate): number {
  const [y, m, d] = iso.split('-').map(Number)
  return Date.UTC(y, m - 1, d) / DAY_MS
}

interface Entry {
  m: Movement
  /** Posición en la lista de entrada (orden cronológico global): desempate determinista. */
  pos: number
  day: number
}

interface Candidate {
  out: Entry
  in: Entry
  days: number
}

/**
 * Busca pares de transferencia: un movimiento negativo y otro positivo del mismo importe en valor absoluto
 * (al céntimo), de CSV distintos y con fechas separadas como máximo `maxDays` días. Cada movimiento forma parte
 * como mucho de un par; ante varios candidatos se elige el más cercano en fecha.
 *
 * Devuelve los pares ordenados por fecha del movimiento negativo de más reciente a más antiguo.
 */
export function findTransferPairs(movements: readonly Movement[], maxDays = 5): TransferPair[] {
  // Agrupación por importe en céntimos (enteros: evita errores de coma flotante).
  const groups = new Map<number, { outs: Entry[]; ins: Entry[] }>()
  movements.forEach((m, pos) => {
    const cents = Math.round(Math.abs(m.amount) * 100)
    if (cents === 0) return
    let g = groups.get(cents)
    if (!g) groups.set(cents, (g = { outs: [], ins: [] }))
    ;(m.amount < 0 ? g.outs : g.ins).push({ m, pos, day: dayNumber(m.date) })
  })

  const candidates: Candidate[] = []
  for (const { outs, ins } of groups.values()) {
    if (outs.length === 0 || ins.length === 0) continue
    ins.sort((a, b) => a.day - b.day || a.pos - b.pos)
    for (const o of outs) {
      // Ventana por fecha: primer ingreso con día >= o.day - maxDays.
      let lo = 0
      let hi = ins.length
      while (lo < hi) {
        const mid = (lo + hi) >> 1
        if (ins[mid].day < o.day - maxDays) lo = mid + 1
        else hi = mid
      }
      for (let i = lo; i < ins.length && ins[i].day <= o.day + maxDays; i++) {
        const p = ins[i]
        if (p.m.sourceId === o.m.sourceId) continue
        candidates.push({ out: o, in: p, days: Math.abs(p.day - o.day) })
      }
    }
  }

  candidates.sort((a, b) => a.days - b.days || a.out.pos - b.out.pos || a.in.pos - b.in.pos)
  const used = new Set<Movement>()
  const pairs: Candidate[] = []
  for (const c of candidates) {
    if (used.has(c.out.m) || used.has(c.in.m)) continue
    used.add(c.out.m)
    used.add(c.in.m)
    pairs.push(c)
  }

  pairs.sort((a, b) => b.out.day - a.out.day || b.out.pos - a.out.pos)
  return pairs.map((c) => ({ out: c.out.m, in: c.in.m, days: c.days }))
}
