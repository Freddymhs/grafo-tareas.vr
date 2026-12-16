import { describe, expect, it } from 'vitest'
import { medidasEtiqueta } from './constants/etiquetas'
import { EstadoNodo, TipoConexion, TipoNodo, type Grafo, type Posicion } from './dominio'
import { ALTURA_OJOS, RADIO_PANORAMA, enCilindro } from './layout'
import { LINEAS_SOBRE_NODOS, NIVEL_LINEAS_SOBRE_NODOS } from './nivel-tapadas'
import { acomodarPorNiveles, contextoDeNivel, puntajeDelAcomodo } from './niveles'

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

// «p» y «q» son una línea; «tapado» queda justo debajo de ella y cuelga de «arriba».
const grafo: Grafo = {
  nodos: ['p', 'q', 'tapado', 'arriba'].map(tarea),
  conexiones: [enlace('p', 'q'), enlace('tapado', 'arriba')],
}
const propios = new Set(grafo.nodos.map(({ id }) => id))
const contexto = contextoDeNivel(grafo, propios, RADIO_PANORAMA, LINEAS)
const tapado = new Map<string, Posicion>([
  ['p', punto(-2, 0)],
  ['q', punto(2, 0)],
  ['tapado', punto(0, 0.05)],
  ['arriba', punto(0, 1.5)],
])
const limpio = new Map<string, Posicion>([...tapado, ['tapado', punto(0, 1.0)]])

describe('nivel 5 · ninguna línea sobre un nodo', () => {
  it('es el nivel 5', () => {
    expect(NIVEL_LINEAS_SOBRE_NODOS).toBe(5)
    expect(LINEAS_SOBRE_NODOS.numero).toBe(5)
  })

  it('hay pendiente mientras una línea pasa por encima de un nodo, y no cuando ninguna lo hace', () => {
    expect(puntajeDelAcomodo(contexto, tapado).tapadas).toBeGreaterThan(0)
    expect(LINEAS_SOBRE_NODOS.hayPendiente(contexto, tapado)).toBe(true)
    expect(puntajeDelAcomodo(contexto, limpio).tapadas).toBe(0)
    expect(LINEAS_SOBRE_NODOS.hayPendiente(contexto, limpio)).toBe(false)
  })

  it('saca de debajo de la línea al nodo tapado y no mueve a nadie más', () => {
    const despues = LINEAS_SOBRE_NODOS.aplicar(contexto, tapado)
    expect(puntajeDelAcomodo(contexto, despues).tapadas).toBe(0)
    expect(despues.get('tapado')).not.toBe(tapado.get('tapado'))
    ;['p', 'q', 'arriba'].forEach((id) => expect(despues.get(id)).toBe(tapado.get(id)))
  })

  it('si ninguna línea tapa a nadie no cambia nada (misma referencia en cada posición)', () => {
    const despues = LINEAS_SOBRE_NODOS.aplicar(contexto, limpio)
    expect([...despues].every(([id, posicion]) => posicion === limpio.get(id))).toBe(true)
  })

  it('es determinista', () => {
    expect(LINEAS_SOBRE_NODOS.aplicar(contexto, tapado)).toEqual(
      LINEAS_SOBRE_NODOS.aplicar(contexto, tapado),
    )
  })

  it('dentro del marco de niveles queda aceptado y no suma cruces ni tapadas', () => {
    const { pasos } = acomodarPorNiveles(contexto, tapado, NIVEL_LINEAS_SOBRE_NODOS, [
      LINEAS_SOBRE_NODOS,
    ])
    const [paso] = pasos
    expect(paso.aceptado).toBe(true)
    expect(paso.despues.cruces).toBeLessThanOrEqual(paso.antes.cruces)
    expect(paso.despues.tapadas).toBeLessThan(paso.antes.tapadas)
  })
})
