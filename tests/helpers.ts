import { IDBFactory } from 'fake-indexeddb'
import { closeDb } from '@/db/idb'
import type { ImportConfig } from '@/domain/types'
import type { NewSource } from '@/stores/sources'

export async function resetIndexedDb(): Promise<void> {
  await closeDb()
  globalThis.indexedDB = new IDBFactory()
}

export const enc = (s: string) => new TextEncoder().encode(s).buffer as ArrayBuffer

export const config: ImportConfig = {
  delimiter: ';',
  encoding: 'utf-8',
  hasHeader: true,
  skipRows: 0,
  columns: { date: 0, description: 1, amount: 2, balance: 3 },
  decimalSep: ',',
  thousandsSep: '.',
  invertSign: false,
  dateFormat: 'dd/mm/aaaa',
}

/** CSV con `n` movimientos diarios de +1,00 empezando en `start` (YYYY-MM-DD). */
export function csvWith(n: number, start = '2024-01-01', amount = 1): string {
  const lines = ['Fecha;Concepto;Importe;Saldo']
  const d = new Date(`${start}T00:00:00Z`)
  let balance = 0
  for (let i = 0; i < n; i++) {
    balance += amount
    const dd = String(d.getUTCDate()).padStart(2, '0')
    const mm = String(d.getUTCMonth() + 1).padStart(2, '0')
    lines.push(`${dd}/${mm}/${d.getUTCFullYear()};Mov ${i};${amount.toFixed(2).replace('.', ',')};${balance.toFixed(2).replace('.', ',')}`)
    d.setUTCDate(d.getUTCDate() + 1)
  }
  return lines.join('\n')
}

export function newSource(name: string, text: string, overrides: Partial<NewSource> = {}): NewSource {
  return { name, fileName: `${name}.csv`, raw: enc(text), hash: `hash-${name}`, config, ...overrides }
}
