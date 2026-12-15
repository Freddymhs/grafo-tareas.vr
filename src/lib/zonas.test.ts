import { describe, expect, it } from 'vitest'
import { TipoConexion, type Conexion } from './dominio'
import {
  TAMANO_MINIMO_DE_ZONA,
  cajasDeZonas,
  cantidadDeZonas,
  detectarZonas,
  type Caja,
} from './zonas'

const enlace = (
  origenId: string,
  destinoId: string,
  tipo: string = TipoConexion.PERTENECE_A,
): Conexion => ({
  id: `${origenId}-${destinoId}`,
  origenId,
  destinoId,
  tipo,
})

/** Una familia: un centro y `hijos` nodos que le pertenecen. */
const familia = (centro: string, hijos: number) =>
  Array.from({ length: hijos }, (_, i) => enlace(`${centro}.${i}`, centro))
const ids = (conexiones: readonly Conexion[]) => [
  ...new Set(conexiones.flatMap(({ origenId, destinoId }) => [origenId, destinoId])),
]

// Tres familias de 8 y de 6, 5: solo las une una dependencia por par.
const conexiones: readonly Conexion[] = [
  ...familia('a', 8),
  ...familia('b', 6),
  ...familia('c', 5),
  enlace('a.0', 'b', TipoConexion.DEPENDE_DE),
  enlace('b.0', 'c', TipoConexion.DEPENDE_DE),
]

const caja: Caja = { minX: -5, maxX: 5, minY: -3, maxY: 3 }
const area = ({ minX, maxX, minY, maxY }: Caja) => (maxX - minX) * (maxY - minY)
const centro = ({ minX, maxX, minY, maxY }: Caja) => ({
  x: (minX + maxX) / 2,
  y: (minY + maxY) / 2,
})
const distancia = (a: Caja, b: Caja) =>
  Math.hypot(centro(a).x - centro(b).x, centro(a).y - centro(b).y)
const seSolapan = (a: Caja, b: Caja) =>
  a.minX < b.maxX - 1e-9 &&
  b.minX < a.maxX - 1e-9 &&
  a.minY < b.maxY - 1e-9 &&
  b.minY < a.maxY - 1e-9

describe('detectarZonas — lo que pertenece a lo mismo va junto', () => {
  const zonas = detectarZonas(ids(conexiones), conexiones)

  it('cada familia es una zona, y las dependencias entre familias no las mezclan', () => {
    expect(cantidadDeZonas(zonas)).toBe(3)
    const zonaDe = (prefijo: string) =>
      new Set([...zonas].filter(([id]) => id.startsWith(prefijo)).map(([, zona]) => zona))
    expect(zonaDe('a')).toHaveProperty('size', 1)
    expect(zonaDe('b')).toHaveProperty('size', 1)
    expect(zonaDe('c')).toHaveProperty('size', 1)
  })

  it('numera de la más grande a la más chica', () => {
    expect(zonas.get('a')).toBe(0)
    expect(zonas.get('b')).toBe(1)
    expect(zonas.get('c')).toBe(2)
  })

  it('el orden en que llegan los nodos y las conexiones no cambia el resultado', () => {
    const alReves = detectarZonas(ids(conexiones).toReversed(), conexiones.toReversed())
    expect([...alReves].toSorted()).toEqual([...zonas].toSorted())
  })

  it('una zona de menos nodos que el mínimo se une a la vecina que más la liga', () => {
    const conPar: readonly Conexion[] = [
      ...conexiones,
      enlace('x', 'y'),
      enlace('x', 'a.1', TipoConexion.DEPENDE_DE),
    ]
    const resultado = detectarZonas(ids(conPar), conPar)
    const tamanos = new Map<number, number>()
    resultado.forEach((zona) => tamanos.set(zona, (tamanos.get(zona) ?? 0) + 1))
    expect(Math.min(...tamanos.values())).toBeGreaterThanOrEqual(TAMANO_MINIMO_DE_ZONA)
    expect(resultado.get('x')).toBe(resultado.get('a'))
  })

  it('sin conexiones no hay zonas que unir: cada nodo queda solo', () => {
    expect(cantidadDeZonas(detectarZonas(['p', 'q', 'r'], []))).toBe(3)
  })
})

describe('cajasDeZonas — un rectángulo de la pantalla para cada zona', () => {
  const zonas = detectarZonas(ids(conexiones), conexiones)
  const cajas = cajasDeZonas(zonas, conexiones, caja)

  it('una caja por zona, todas dentro de la pantalla y sin pisarse', () => {
    expect(cajas.size).toBe(3)
    const lista = [...cajas.values()]
    lista.forEach((c) => {
      expect(c.minX).toBeGreaterThanOrEqual(caja.minX - 1e-9)
      expect(c.maxX).toBeLessThanOrEqual(caja.maxX + 1e-9)
      expect(c.minY).toBeGreaterThanOrEqual(caja.minY - 1e-9)
      expect(c.maxY).toBeLessThanOrEqual(caja.maxY + 1e-9)
    })
    lista.forEach((a, i) => lista.slice(i + 1).forEach((b) => expect(seSolapan(a, b)).toBe(false)))
  })

  it('el área de cada una es proporcional a sus nodos', () => {
    const nodos = new Map<number, number>()
    zonas.forEach((zona) => nodos.set(zona, (nodos.get(zona) ?? 0) + 1))
    const total = [...nodos.values()].reduce((s, n) => s + n, 0)
    cajas.forEach((c, zona) =>
      expect(area(c) / area(caja)).toBeCloseTo((nodos.get(zona) ?? 0) / total, 6),
    )
  })

  it('las zonas más ligadas quedan más cerca que las que no se tocan', () => {
    // a—b y c—d se ligan fuerte; entre los dos pares, una sola dependencia.
    const par = (x: string, y: string) => [
      ...familia(x, 6),
      ...familia(y, 6),
      enlace(`${x}.0`, `${y}.0`, TipoConexion.DEPENDE_DE),
      enlace(`${x}.1`, `${y}.1`, TipoConexion.DEPENDE_DE),
      enlace(`${x}.2`, `${y}.2`, TipoConexion.DEPENDE_DE),
    ]
    const cuatro: readonly Conexion[] = [
      ...par('a', 'b'),
      ...par('c', 'd'),
      enlace('b.3', 'c.3', TipoConexion.DEPENDE_DE),
    ]
    const z = detectarZonas(ids(cuatro), cuatro)
    const c = cajasDeZonas(z, cuatro, caja)
    const cajaDe = (id: string) => c.get(z.get(id) ?? -1) as Caja
    expect(distancia(cajaDe('a'), cajaDe('b'))).toBeLessThan(distancia(cajaDe('a'), cajaDe('d')))
    expect(distancia(cajaDe('c'), cajaDe('d'))).toBeLessThan(distancia(cajaDe('a'), cajaDe('d')))
  })
})
