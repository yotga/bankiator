import { describe, it, expect } from 'vitest'
import {
  DEFAULT_CATEGORIES,
  addWordTo,
  categorize,
  categorizeSource,
  compileRules,
  configSignature,
  moveTo,
  validateCategoryName,
  type Category,
} from '@/domain/categorize'

const cat = (id: string, order: number, words: string[], name = id): Category => ({ id, name, order, words })

describe('1.1 regla de asignación', () => {
  it('coincide sin mayúsculas ni acentos', () => {
    const rules = compileRules([cat('pan', 1, ['panaderia'], 'Panadería')])
    expect(categorize('PANADERÍA LA ESPIGA', rules)).toBe('pan')
  })
  it('la palabra con acento también coincide con descripciones sin acento', () => {
    const rules = compileRules([cat('pan', 1, ['Panadería'])])
    expect(categorize('panaderia la espiga', rules)).toBe('pan')
  })
  it('gana la categoría de menor orden', () => {
    const rules = compileRules([cat('compras', 5, ['compra']), cat('merca', 2, ['mercadona'])])
    expect(categorize('COMPRA MERCADONA VALENCIA', rules)).toBe('merca')
  })
  it('sin coincidencias es Desconocida (null)', () => {
    const rules = compileRules(DEFAULT_CATEGORIES.map((c, i) => ({ ...c, id: `c${i}` })))
    expect(categorize('TRANSFERENCIA RECIBIDA', rules)).toBeNull()
  })
  it('una categoría sin palabras nunca coincide', () => {
    const rules = compileRules([cat('vacia', 1, []), cat('x', 2, ['abc'])])
    expect(rules.map((r) => r.id)).toEqual(['x'])
    expect(categorize('abc', rules)).toBe('x')
  })
  it('categorizeSource indexa por seq', () => {
    const rules = compileRules([cat('a', 1, ['uno'])])
    expect(categorizeSource([{ seq: 1, description: 'dos' }, { seq: 0, description: 'UNO' }], rules)).toEqual(['a', null])
  })
  it('la firma no cambia al renombrar pero sí al cambiar palabras u orden', () => {
    const base = [cat('a', 1, ['x'], 'A'), cat('b', 2, ['y'], 'B')]
    const sig = configSignature(base)
    expect(configSignature([{ ...base[0], name: 'Otro' }, base[1]])).toBe(sig)
    expect(configSignature([{ ...base[0], words: ['x', 'z'] }, base[1]])).not.toBe(sig)
    expect(configSignature(moveTo(base, 'b', 1))).not.toBe(sig)
  })
  it('hay nueve categorías de ejemplo con orden 1..9', () => {
    expect(DEFAULT_CATEGORIES.map((c) => c.name)).toEqual([
      'Consum', 'Mercadona', 'Panadería', 'Seguros', 'Internet', 'Viajes', 'Hostelería', 'Frutería', 'Compras',
    ])
    expect(DEFAULT_CATEGORIES.map((c) => c.order)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9])
  })
})

describe('1.2 validación y reordenación', () => {
  const list = [cat('m', 1, [], 'Mercadona'), cat('s', 2, [], 'Seguros')]
  it('nombre duplicado (sin mayúsculas, acentos ni espacios)', () => {
    expect(validateCategoryName('mercadona ', list)).toMatch(/Ya existe/)
    expect(validateCategoryName('mercadona', list, 'm')).toBeNull()
  })
  it('nombre obligatorio y reservado', () => {
    expect(validateCategoryName('  ', list)).toMatch(/obligatorio/)
    expect(validateCategoryName('desconocida', list)).toMatch(/reservado/)
  })
  it('añadir palabra recortada y evitar repetidas', () => {
    expect(addWordTo([], '  el corte ingles ')).toEqual(['el corte ingles'])
    const words = ['horno']
    expect(addWordTo(words, 'HORNO')).toBe(words)
    expect(addWordTo(words, '   ')).toBe(words)
  })
  it('subir una categoría desplaza las demás', () => {
    const abc = [cat('A', 1, []), cat('B', 2, []), cat('C', 3, [])]
    expect(moveTo(abc, 'C', 1).map((c) => `${c.id}${c.order}`)).toEqual(['C1', 'A2', 'B3'])
  })
  it('orden fuera de rango se acota', () => {
    const abc = [cat('A', 1, []), cat('B', 2, []), cat('C', 3, [])]
    expect(moveTo(abc, 'A', 10).map((c) => `${c.id}${c.order}`)).toEqual(['B1', 'C2', 'A3'])
    expect(moveTo(abc, 'C', -4).map((c) => `${c.id}${c.order}`)).toEqual(['C1', 'A2', 'B3'])
  })
})
