import { describe, expect, it } from 'vitest'
import {
  EstadoNodo,
  TipoConexion,
  TipoNodo,
  type Conexion,
  type Grafo,
  type Posicion,
} from './dominio'
import {
  NODOS_MINIMOS_PARA_ZONAS,
  RADIO_PANORAMA,
  aberturaPara,
  anguloDe,
  calcularLayout,
} from './layout'

const LINEAS = 2
const nodo = (id: string) => ({ id, tipo: TipoNodo.TAREA, titulo: id, estado: EstadoNodo.ABIERTO })
const pertenece = (origenId: string, destinoId: string): Conexion => ({
  id: `${origenId}-${destinoId}`,
  origenId,
  destinoId,
  tipo: TipoConexion.PERTENECE_A,
})
const hijosDe = (centro: string, n: number) =>
  Array.from({ length: n }, (_, i) => pertenece(`${centro}${i}`, centro))
const grafoDe = (conexiones: readonly Conexion[]): Grafo => ({
  nodos: [...new Set(conexiones.flatMap(({ origenId, destinoId }) => [origenId, destinoId]))].map(
    nodo,
  ),
  conexiones,
})
const aPlano = (p: Posicion) => ({ x: anguloDe(p) * RADIO_PANORAMA, y: p.y })
const distancia = (a: Posicion, b: Posicion) => {
  const [pa, pb] = [aPlano(a), aPlano(b)]
  return Math.hypot(pa.x - pb.x, pa.y - pb.y)
}
const promedio = (valores: readonly number[]) => valores.reduce((s, v) => s + v, 0) / valores.length

describe('calcularLayout con zonas', () => {
  it('un grafo chico se acomoda igual con y sin zonas: lo que ya se ve bien no cambia', () => {
    const chico = grafoDe([...hijosDe('a', 5), ...hijosDe('b', 4), pertenece('a0', 'b')])
    expect(chico.nodos.length).toBeLessThan(NODOS_MINIMOS_PARA_ZONAS)
    const abertura = aberturaPara(chico.nodos.length, RADIO_PANORAMA)
    const [con, sin] = [true, false].map((zonas) =>
      calcularLayout(chico, RADIO_PANORAMA, abertura, LINEAS, undefined, zonas),
    )
    expect([...con]).toEqual([...sin])
  })

  it('en uno grande y muy cruzado, las zonas mantienen a cada familia junta (sin ellas se mezclan)', () => {
    // Cuatro familias de 11 hijos; cada nodo de una depende de uno de la siguiente: las fuerzas solas las mezclan.
    const familias = ['a', 'b', 'c', 'd']
    const dependencias: Conexion[] = familias.flatMap((familia, f) =>
      Array.from({ length: 10 }, (_, i) => ({
        id: `dep-${familia}${i}`,
        origenId: `${familia}${i}`,
        destinoId: `${familias[(f + 1) % familias.length]}${(i * 3) % 10}`,
        tipo: TipoConexion.DEPENDE_DE,
      })),
    )
    const grande = grafoDe([
      ...familias.flatMap((familia) => hijosDe(familia, 11)),
      ...dependencias,
    ])
    expect(grande.nodos.length).toBeGreaterThanOrEqual(NODOS_MINIMOS_PARA_ZONAS)
    const abertura = aberturaPara(grande.nodos.length, RADIO_PANORAMA)
    const cohesion = (conZonas: boolean) => {
      const posiciones = calcularLayout(
        grande,
        RADIO_PANORAMA,
        abertura,
        LINEAS,
        undefined,
        conZonas,
      )
      const pares = grande.nodos.flatMap((a, i) =>
        grande.nodos.slice(i + 1).map((b) => ({
          misma: a.id[0] === b.id[0],
          d: distancia(posiciones.get(a.id) as Posicion, posiciones.get(b.id) as Posicion),
        })),
      )
      const [dentro, entre] = [true, false].map((misma) =>
        promedio(pares.filter((par) => par.misma === misma).map(({ d }) => d)),
      )
      return dentro / entre
    }
    expect(cohesion(true)).toBeLessThan(0.7)
    expect(cohesion(true)).toBeLessThan(cohesion(false) * 0.8)
  })

  it('es determinista: el mismo grafo da las mismas posiciones', () => {
    const g = grafoDe([...hijosDe('a', 22), ...hijosDe('b', 20), pertenece('a0', 'b')])
    const abertura = aberturaPara(g.nodos.length, RADIO_PANORAMA)
    const [uno, dos] = [1, 2].map(() => calcularLayout(g, RADIO_PANORAMA, abertura, LINEAS))
    expect([...uno]).toEqual([...dos])
  })
})
