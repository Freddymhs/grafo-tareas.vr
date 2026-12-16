import { describe, expect, it } from 'vitest'
import { medidasEtiqueta } from './constants/etiquetas'
import { EstadoNodo, TipoConexion, TipoNodo, type Grafo, type Posicion } from './dominio'
import { ALTURA_OJOS, RADIO_PANORAMA, enCilindro } from './layout'
import { HOJAS_JUNTAS } from './nivel-hojas'
import type { Nivel } from './nivel-tipos'
import {
  acomodarPorNiveles,
  contextoDeNivel,
  hayNivelesPendientes,
  NIVEL_MAXIMO,
  NIVEL_REPARAR,
  NIVELES,
  puntajeDelAcomodo,
} from './niveles'

const LINEAS = 2
const { celda } = medidasEtiqueta(LINEAS)
const aspecto = celda.ancho / celda.alto
const tarea = (id: string) => ({ id, tipo: TipoNodo.TAREA, titulo: id, estado: EstadoNodo.ABIERTO })
const enlace = (origenId: string, destinoId: string) => ({
  id: `${origenId}-${destinoId}`,
  origenId,
  destinoId,
  tipo: TipoConexion.DEPENDE_DE,
})
/** Un punto de la pantalla desenrollada: `u` metros a lo largo del arco, `v` de altura ya estirada. */
const punto = (u: number, v: number) =>
  enCilindro(u / RADIO_PANORAMA, ALTURA_OJOS + v / aspecto, RADIO_PANORAMA)

// «cruz» y «lado» son una línea que pasa por el medio; «a» y «b» cuelgan de «cruz» (sus dos hojas).
const grafo: Grafo = {
  nodos: ['cruz', 'lado', 'otro', 'a', 'b'].map(tarea),
  conexiones: [
    enlace('cruz', 'lado'),
    enlace('lado', 'otro'),
    enlace('a', 'cruz'),
    enlace('b', 'cruz'),
  ],
}
const propios = new Set(grafo.nodos.map(({ id }) => id))
const contexto = contextoDeNivel(grafo, propios, RADIO_PANORAMA, LINEAS)
const hojasAbiertas = new Map<string, Posicion>([
  ['cruz', punto(0, 0)],
  ['lado', punto(1.2, 0)],
  ['otro', punto(2.4, 0)],
  ['a', punto(-0.6, 0.45)],
  ['b', punto(-0.6, -0.45)],
])

describe('el marco de niveles', () => {
  it('el último nivel es el 5 (ninguna línea sobre un nodo), el 4 junta hojas y el 3 es reparar cruces', () => {
    expect(NIVEL_REPARAR).toBe(3)
    expect(NIVELES.map(({ numero }) => numero)).toEqual([4, 5])
    expect(NIVEL_MAXIMO).toBe(5)
  })

  it('puntaje: cuenta nodos, líneas, cruces, tapadas, largo y hojas abiertas', () => {
    const puntaje = puntajeDelAcomodo(contexto, hojasAbiertas)
    expect(puntaje).toMatchObject({ nodos: 5, lineas: 4, cruces: 0 })
    expect(puntaje.largo).toBeCloseTo(1.2 + 1.2 + 2 * Math.hypot(0.6, 0.45), 6)
    expect(puntaje.lineaMasLarga).toBeCloseTo(1.2, 6)
    expect(puntaje.hojasAbiertas).toBe(1)
  })

  it('aplica el nivel 4 y deja constancia: puntaje antes y después', () => {
    const { posiciones, pasos } = acomodarPorNiveles(contexto, hojasAbiertas, NIVEL_MAXIMO, [
      HOJAS_JUNTAS,
    ])
    expect(pasos).toHaveLength(1)
    expect(pasos[0]).toMatchObject({ nivel: 4, nombre: 'hojas juntas' })
    expect(pasos[0].aceptado).toBe(true)
    expect(pasos[0].antes.hojasAbiertas).toBe(1)
    expect(pasos[0].despues.hojasAbiertas).toBe(0)
    expect(posiciones.get('a')).not.toBe(hojasAbiertas.get('a'))
  })

  it('con `hasta` en 3 no aplica ningún nivel nuevo: queda lo que dejó reparar', () => {
    const { posiciones, pasos } = acomodarPorNiveles(contexto, hojasAbiertas, NIVEL_REPARAR)
    expect(pasos).toEqual([])
    expect(posiciones).toBe(hojasAbiertas)
    expect(hayNivelesPendientes(contexto, hojasAbiertas, NIVEL_REPARAR)).toBe(false)
  })

  it('hayNivelesPendientes ve lo que falta y deja de verlo cuando ya está', () => {
    expect(hayNivelesPendientes(contexto, hojasAbiertas)).toBe(true)
    const { posiciones } = acomodarPorNiveles(contexto, hojasAbiertas)
    expect(hayNivelesPendientes(contexto, posiciones)).toBe(false)
  })

  it('un nivel que suma un cruce se descarta entero y las posiciones quedan como estaban', () => {
    const estropea: Nivel = {
      numero: 4,
      nombre: 'estropea',
      hayPendiente: () => true,
      // Sube «cruz» y baja «a»: la línea a—cruz pasa por encima de la línea lado—otro y la cruza.
      aplicar: (_contexto, posiciones) =>
        new Map([...posiciones, ['cruz', punto(1.8, 0.6)], ['a', punto(1.8, -0.6)]]),
    }
    const { posiciones, pasos } = acomodarPorNiveles(contexto, hojasAbiertas, NIVEL_MAXIMO, [
      estropea,
    ])
    expect(pasos[0].aceptado).toBe(false)
    expect(pasos[0].despues).toEqual(pasos[0].antes)
    expect(posiciones).toBe(hojasAbiertas)
  })

  it('un nivel que no cambia nada no cuenta como aceptado', () => {
    const quieto: Nivel = {
      numero: 4,
      nombre: 'quieto',
      hayPendiente: () => false,
      aplicar: (_c, p) => p,
    }
    const { pasos } = acomodarPorNiveles(contexto, hojasAbiertas, NIVEL_MAXIMO, [quieto])
    expect(pasos[0].aceptado).toBe(false)
  })

  it('un nivel ya junto no necesita nada: el nivel 4 solo se llama por su número', () => {
    expect(HOJAS_JUNTAS.numero).toBe(4)
  })
})
