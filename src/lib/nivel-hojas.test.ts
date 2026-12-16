import { describe, expect, it } from 'vitest'
import { medidasEtiqueta } from './constants/etiquetas'
import { contarCruces } from './desenredar'
import { EstadoNodo, TipoConexion, TipoNodo, type Grafo, type Posicion } from './dominio'
import { ALTURA_OJOS, RADIO_PANORAMA, anguloDe, enCilindro } from './layout'
import {
  ABANICO_POR_HOJA,
  abanicoDe,
  abanicoMaximoDe,
  gruposAbiertos,
  gruposDeHojas,
  HOJAS_JUNTAS,
} from './nivel-hojas'
import { contextoDeNivel } from './niveles'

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
const enPantalla = (u: number, v: number) =>
  enCilindro(u / RADIO_PANORAMA, ALTURA_OJOS + v / aspecto, RADIO_PANORAMA)
const aPlano = (p: Posicion) => ({
  x: anguloDe(p) * RADIO_PANORAMA,
  y: (p.y - ALTURA_OJOS) * aspecto,
})
const grado = (rad: number) => (rad * 180) / Math.PI

/** Un padre con sus hojas puestas en las direcciones dadas (grados, desde el padre) a medio metro. */
const abanico = (grados: readonly number[]) => {
  const hojas = grados.map((_, i) => `hoja${i}`)
  const grafo: Grafo = {
    nodos: ['padre', 'otro', 'mas', ...hojas].map(tarea),
    conexiones: [
      enlace('padre', 'otro'),
      enlace('otro', 'mas'),
      ...hojas.map((hoja) => enlace(hoja, 'padre')),
    ],
  }
  const posiciones = new Map<string, Posicion>([
    ['padre', enPantalla(0, 0)],
    ['otro', enPantalla(0, 1)],
    ['mas', enPantalla(0, 1.8)],
    ...hojas.map((hoja, i) => {
      const rad = (grados[i] * Math.PI) / 180
      return [hoja, enPantalla(0.6 * Math.cos(rad), 0.6 * Math.sin(rad))] as const
    }),
  ])
  const propios = new Set(grafo.nodos.map(({ id }) => id))
  return { grafo, posiciones, propios, hojas }
}
const contexto = (grafo: Grafo, propios: ReadonlySet<string>) =>
  contextoDeNivel(grafo, propios, RADIO_PANORAMA, LINEAS)
/** El abanico (grados) que forman las hojas de `padre` en estas posiciones. */
const abanicoDeLas = (hojas: readonly string[], posiciones: ReadonlyMap<string, Posicion>) => {
  const centro = aPlano(posiciones.get('padre') as Posicion)
  return grado(
    abanicoDe(
      hojas.map((id) => {
        const p = aPlano(posiciones.get(id) as Posicion)
        return Math.atan2(p.y - centro.y, p.x - centro.x)
      }),
    ),
  )
}

describe('abanicoDe — el arco más corto que contiene todas las direcciones', () => {
  it('dos direcciones opuestas abren media vuelta; dos pegadas, casi nada', () => {
    expect(grado(abanicoDe([0, Math.PI]))).toBeCloseTo(180)
    expect(grado(abanicoDe([0, 0.1]))).toBeCloseTo(grado(0.1))
  })

  it('cuenta el arco por el lado corto, aunque cruce el ±180°', () => {
    expect(grado(abanicoDe([(170 * Math.PI) / 180, (-170 * Math.PI) / 180]))).toBeCloseTo(20)
  })

  it('una sola dirección no abre nada', () => {
    expect(abanicoDe([1])).toBe(0)
  })

  it('cada hoja pide su parte: dos caben en 60°, cuatro en 120°, doce o más rodean al padre', () => {
    expect(grado(abanicoMaximoDe(2))).toBeCloseTo(60)
    expect(grado(abanicoMaximoDe(4))).toBeCloseTo(120)
    expect(abanicoMaximoDe(12)).toBeCloseTo(2 * Math.PI)
    expect(grado(ABANICO_POR_HOJA)).toBeCloseTo(30)
  })
})

describe('gruposDeHojas — quién es hoja y de quién', () => {
  it('una hoja es un nodo con una sola línea; el padre necesita al menos dos', () => {
    const { grafo } = abanico([0, 90, 180])
    const grupos = gruposDeHojas(grafo.conexiones)
    expect(grupos).toEqual([['padre', ['hoja0', 'hoja1', 'hoja2']]])
  })

  it('un padre con una sola hoja no forma grupo', () => {
    expect(
      gruposDeHojas([enlace('h', 'padre'), enlace('padre', 'otro'), enlace('otro', 'mas')]),
    ).toEqual([])
  })

  it('dos nodos que solo se tienen entre sí no son un padre con su hoja', () => {
    expect(gruposDeHojas([enlace('a', 'b')])).toEqual([])
  })

  it('una hoja repetida por dos líneas (A→B y B→A) sigue siendo una hoja', () => {
    const grupos = gruposDeHojas([
      enlace('h1', 'padre'),
      enlace('padre', 'h1'),
      enlace('h2', 'padre'),
      enlace('padre', 'otro'),
      enlace('otro', 'mas'),
    ])
    expect(grupos).toEqual([['padre', ['h1', 'h2']]])
  })
})

describe('hojas juntas (nivel 4)', () => {
  it('Salud: dos hijas en lados opuestos quedan juntas, a menos de 60° una de la otra', () => {
    const { grafo, posiciones, propios, hojas } = abanico([-120, 60])
    const antes = abanicoDeLas(hojas, posiciones)
    expect(antes).toBeGreaterThan(170)
    const despues = HOJAS_JUNTAS.aplicar(contexto(grafo, propios), posiciones)
    expect(abanicoDeLas(hojas, despues)).toBeLessThanOrEqual(60 + 1e-6)
  })

  it('solo muda hojas: el padre y lo demás quedan donde estaban', () => {
    const { grafo, posiciones, propios } = abanico([-120, 60])
    const despues = HOJAS_JUNTAS.aplicar(contexto(grafo, propios), posiciones)
    expect(despues.get('padre')).toBe(posiciones.get('padre'))
    expect(despues.get('otro')).toBe(posiciones.get('otro'))
  })

  it('no suma cruces', () => {
    const { grafo, posiciones, propios } = abanico([-120, 60])
    const plano = (m: ReadonlyMap<string, Posicion>) =>
      new Map([...m].map(([id, p]) => [id, aPlano(p)] as const))
    const despues = HOJAS_JUNTAS.aplicar(contexto(grafo, propios), posiciones)
    expect(contarCruces(plano(despues), grafo.conexiones)).toBeLessThanOrEqual(
      contarCruces(plano(posiciones), grafo.conexiones),
    )
  })

  it('un abanico que ya cabe no se toca', () => {
    const { grafo, posiciones, propios } = abanico([0, 50])
    const despues = HOJAS_JUNTAS.aplicar(contexto(grafo, propios), posiciones)
    expect([...despues]).toEqual([...posiciones])
    expect(HOJAS_JUNTAS.hayPendiente(contexto(grafo, propios), posiciones)).toBe(false)
  })

  it('un padre con muchas hojas las deja rodeándolo: no hay abanico que pedirle', () => {
    const rodeado = abanico(Array.from({ length: 12 }, (_, i) => i * 30))
    const ctx = contexto(rodeado.grafo, rodeado.propios)
    expect(gruposAbiertos(ctx, rodeado.posiciones)).toBe(0)
    expect(HOJAS_JUNTAS.hayPendiente(ctx, rodeado.posiciones)).toBe(false)
  })

  it('hayPendiente ve las hojas abiertas, y deja de verlas una vez juntas', () => {
    const { grafo, posiciones, propios } = abanico([-120, 60])
    const ctx = contexto(grafo, propios)
    expect(HOJAS_JUNTAS.hayPendiente(ctx, posiciones)).toBe(true)
    expect(gruposAbiertos(ctx, posiciones)).toBe(1)
    const despues = HOJAS_JUNTAS.aplicar(ctx, posiciones)
    expect(HOJAS_JUNTAS.hayPendiente(ctx, despues)).toBe(false)
  })

  it('no se repite: aplicarlo otra vez sobre su propio resultado no mueve nada', () => {
    const { grafo, posiciones, propios } = abanico([-120, 60])
    const ctx = contexto(grafo, propios)
    const una = HOJAS_JUNTAS.aplicar(ctx, posiciones)
    const dos = HOJAS_JUNTAS.aplicar(ctx, una)
    expect([...dos]).toEqual([...una])
  })

  it('nunca mueve a un atenuado', () => {
    const base = abanico([-120, 60])
    const grafo: Grafo = {
      nodos: [...base.grafo.nodos, { ...tarea('lejano'), fantasma: 'ThinkPad' }],
      conexiones: [...base.grafo.conexiones, enlace('lejano', 'hoja0')],
    }
    const posiciones = new Map([...base.posiciones, ['lejano', enPantalla(-2, 0.3)]])
    const despues = HOJAS_JUNTAS.aplicar(contexto(grafo, base.propios), posiciones)
    expect(despues.get('lejano')).toBe(posiciones.get('lejano'))
  })
})
