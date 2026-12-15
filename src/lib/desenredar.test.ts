import { describe, expect, it } from 'vitest'
import {
  contarCruces,
  contarTapadas,
  desenredar,
  seCruzan,
  tapa,
  type Lugar,
  type Punto,
} from './desenredar'

const RADIO = 0.25
const lugar = (id: string, x: number, y: number, radio = RADIO): Lugar => ({
  id,
  punto: { x, y },
  radio,
})
const linea = (origenId: string, destinoId: string) => ({ origenId, destinoId })
const posiciones = (lugares: readonly Lugar[]) =>
  new Map(lugares.map(({ id, punto }) => [id, punto]))

describe('seCruzan', () => {
  it('dos diagonales de un cuadrado se cruzan', () => {
    expect(seCruzan({ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 1, y: 0 }, { x: 0, y: 1 })).toBe(true)
  })

  it('dos líneas que solo se tocan en un extremo no se cruzan', () => {
    expect(seCruzan({ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 1, y: 1 }, { x: 2, y: 0 })).toBe(false)
  })

  it('dos líneas paralelas no se cruzan', () => {
    expect(seCruzan({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 1 }, { x: 1, y: 1 })).toBe(false)
  })
})

describe('contarCruces', () => {
  const cuadrado = [lugar('a', 0, 0), lugar('b', 1, 1), lugar('c', 1, 0), lugar('d', 0, 1)]

  it('cuenta un par de líneas que se cruzan', () => {
    expect(contarCruces(posiciones(cuadrado), [linea('a', 'b'), linea('c', 'd')])).toBe(1)
  })

  it('las líneas que comparten un nodo no cuentan, y A→B con B→A es la misma línea', () => {
    expect(
      contarCruces(posiciones(cuadrado), [linea('a', 'b'), linea('a', 'c'), linea('b', 'a')]),
    ).toBe(0)
  })

  it('ignora las líneas hacia nodos que no están', () => {
    expect(contarCruces(posiciones(cuadrado), [linea('a', 'b'), linea('c', 'fantasma')])).toBe(0)
  })
})

describe('desenredar', () => {
  const cuadrado = [lugar('a', 0, 0), lugar('b', 1, 1), lugar('c', 1, 0), lugar('d', 0, 1)]
  const cruzadas = [linea('a', 'b'), linea('c', 'd')]

  it('deshace el cruce de dos líneas intercambiando nodos', () => {
    const resultado = desenredar(cuadrado, cruzadas)
    expect(contarCruces(posiciones(cuadrado), cruzadas)).toBe(1)
    expect(contarCruces(resultado, cruzadas)).toBe(0)
  })

  it('solo reparte los lugares que ya había: ningún nodo queda en un lugar nuevo', () => {
    const resultado = desenredar(cuadrado, cruzadas)
    const clave = ({ x, y }: Punto) => `${x},${y}`
    expect([...resultado.values()].map(clave).toSorted()).toEqual(
      cuadrado.map(({ punto }) => clave(punto)).toSorted(),
    )
  })

  it('es determinista: lo mismo de entrada da lo mismo de salida', () => {
    expect(desenredar(cuadrado, cruzadas)).toEqual(desenredar(cuadrado, cruzadas))
  })

  it('un nodo grande no cambia de lugar con uno chico', () => {
    const mezclados = [lugar('a', 0, 0, 0.8), lugar('b', 1, 1), lugar('c', 1, 0), lugar('d', 0, 1)]
    const resultado = desenredar(mezclados, cruzadas)
    expect(resultado.get('a')).toEqual({ x: 0, y: 0 })
  })

  it('no mueve nada si no hay cruces', () => {
    const sinCruces = [linea('a', 'c'), linea('b', 'd')]
    expect(desenredar(cuadrado, sinCruces)).toEqual(posiciones(cuadrado))
  })

  it('con límites, ningún nodo movido sale de la pantalla ni pisa a otro', () => {
    const limites = { minX: -0.5, maxX: 1.5, minY: -0.5, maxY: 1.5 }
    const resultado = desenredar(cuadrado, cruzadas, limites)
    const puntos = [...resultado.values()]
    puntos.forEach(({ x, y }) => {
      expect(x).toBeGreaterThanOrEqual(limites.minX + RADIO - 1e-9)
      expect(x).toBeLessThanOrEqual(limites.maxX - RADIO + 1e-9)
      expect(y).toBeGreaterThanOrEqual(limites.minY + RADIO - 1e-9)
      expect(y).toBeLessThanOrEqual(limites.maxY - RADIO + 1e-9)
    })
    const distancias = puntos.flatMap((p, i) =>
      puntos.slice(i + 1).map((q) => Math.hypot(p.x - q.x, p.y - q.y)),
    )
    distancias.forEach((distancia) => expect(distancia).toBeGreaterThanOrEqual(2 * RADIO - 0.011))
  })
})

describe('tapa — una línea que pasa sobre la celda de otro nodo', () => {
  it('pasa por el centro: tapa', () => {
    expect(tapa({ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 1, y: 0.05 }, RADIO)).toBe(true)
  })

  it('pasa lejos: no tapa', () => {
    expect(tapa({ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 1, y: 1 }, RADIO)).toBe(false)
  })

  it('rozar el borde de la celda no tapa el texto', () => {
    expect(tapa({ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 1, y: RADIO * 0.95 }, RADIO)).toBe(false)
  })

  it('un nodo más allá del extremo de la línea no queda tapado', () => {
    expect(tapa({ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 3, y: 0 }, RADIO)).toBe(false)
  })
})

describe('desenredar — líneas sobre etiquetas', () => {
  const radios = (lugares: readonly Lugar[]) => new Map(lugares.map(({ id, radio }) => [id, radio]))
  /**
   * a—b es una línea recta y c está justo encima de ella, sin ningún cruce de por medio; d es un lugar libre. a y b son
   * más grandes: no cambian de lugar con c ni d, así que solo mudar c abarata algo (acortar la línea no cuenta).
   */
  const tapado = [lugar('a', 0, 0, 0.6), lugar('b', 2, 0, 0.6), lugar('c', 1, 0), lugar('d', 1, 1)]
  const lineas = [linea('a', 'b')]

  it('cuenta la celda que una línea ajena tapa, y no la de sus propios extremos', () => {
    expect(contarTapadas(posiciones(tapado), radios(tapado), lineas)).toBe(1)
    expect(contarTapadas(posiciones(tapado), radios(tapado), [linea('a', 'c')])).toBe(0)
  })

  it('aparta del camino de la línea al nodo que la tapa, aunque no haya ningún cruce', () => {
    const resultado = desenredar(tapado, lineas)
    expect(contarCruces(posiciones(tapado), lineas)).toBe(0)
    expect(contarTapadas(posiciones(tapado), radios(tapado), lineas)).toBe(1)
    expect(contarTapadas(resultado, radios(tapado), lineas)).toBe(0)
  })

  it('con tres nodos en fila y la línea del primero al último, el del medio no queda debajo', () => {
    const fila = [lugar('a', 0, 0, 0.6), lugar('m', 1, 0), lugar('b', 2, 0, 0.6), lugar('x', 1, 1)]
    const resultado = desenredar(fila, [linea('a', 'b')])
    expect(contarTapadas(resultado, radios(fila), [linea('a', 'b')])).toBe(0)
  })
})
