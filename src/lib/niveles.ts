// El marco de los niveles de orden (Freddy, 2026-12-16): 1 = fuerzas (`layout.ts`), 2 = zonas (`zonas.ts`) y 3 = reparar
// cruces (`reparar.ts`) ya existían y siguen donde estaban. Desde el 4 cada nivel es un archivo aparte que parte de lo que
// dejó el anterior (`NIVELES`, en orden) y se queda con su resultado solo si no suma cruces ni líneas que tapen a otro nodo.
// Cada paso deja su puntaje, antes y después, para ver qué hizo cada nivel y compararlos.
import { contarCruces, contarTapadas, type Linea, type Punto } from './desenredar'
import type { Grafo, Posicion } from './dominio'
import { gruposAbiertos, HOJAS_JUNTAS } from './nivel-hojas'
import { LINEAS_SOBRE_NODOS } from './nivel-tapadas'
import { lienzoDe, type ContextoDeNivel, type Nivel } from './nivel-tipos'

/** El último nivel que ya existía antes del marco: reparar los cruces propios. */
export const NIVEL_REPARAR = 3

/** Los niveles nuevos, en el orden en que se aplican. Sumar uno es agregarlo aquí al final. */
export const NIVELES: readonly Nivel[] = [HOJAS_JUNTAS, LINEAS_SOBRE_NODOS]

export const NIVEL_MAXIMO = NIVELES.reduce(
  (mayor, { numero }) => Math.max(mayor, numero),
  NIVEL_REPARAR,
)

export interface Puntaje {
  readonly nodos: number
  readonly lineas: number
  /** Cruces entre líneas propias. */
  readonly cruces: number
  /** Veces que una línea pasa sobre la celda de un nodo que no es suyo. */
  readonly tapadas: number
  /** Metros de línea entre propios. */
  readonly largo: number
  readonly lineaMasLarga: number
  /** Padres con sus hojas repartidas en más abanico del permitido (nivel 4). */
  readonly hojasAbiertas: number
}

export interface Paso {
  readonly nivel: number
  readonly nombre: string
  readonly antes: Puntaje
  readonly despues: Puntaje
  /** `false`: el nivel no cambió nada, o lo que cambió sumaba cruces o tapadas y se descartó. */
  readonly aceptado: boolean
}

/** Solo los propios y las líneas entre ellos: lo que se ordena de verdad (los atenuados se ubican después). */
export function contextoDeNivel(
  grafo: Grafo,
  propios: ReadonlySet<string>,
  radio: number,
  lineas: number,
): ContextoDeNivel {
  return {
    grafo: {
      nodos: grafo.nodos.filter(({ id }) => propios.has(id)),
      conexiones: grafo.conexiones.filter(
        ({ origenId, destinoId }) => propios.has(origenId) && propios.has(destinoId),
      ),
    },
    radio,
    lineas,
  }
}

export function puntajeDelAcomodo(
  contexto: ContextoDeNivel,
  posiciones: ReadonlyMap<string, Posicion>,
): Puntaje {
  const lienzo = lienzoDe(contexto.grafo, contexto.radio, contexto.lineas)
  const puntos = new Map<string, Punto>(
    contexto.grafo.nodos.flatMap(({ id }) => {
      const posicion = posiciones.get(id)
      return posicion ? [[id, lienzo.aPantalla(posicion)] as const] : []
    }),
  )
  const lineas: readonly Linea[] = contexto.grafo.conexiones
  const largos = lineas.flatMap(({ origenId, destinoId }) => {
    const [a, b] = [puntos.get(origenId), puntos.get(destinoId)]
    return a && b && origenId !== destinoId ? [Math.hypot(a.x - b.x, a.y - b.y)] : []
  })
  return {
    nodos: puntos.size,
    lineas: largos.length,
    cruces: contarCruces(puntos, lineas),
    tapadas: contarTapadas(puntos, lienzo.radios, lineas),
    largo: largos.reduce((suma, largo) => suma + largo, 0),
    lineaMasLarga: Math.max(0, ...largos),
    hojasAbiertas: gruposAbiertos(contexto, posiciones),
  }
}

const nivelesHasta = (hasta: number, niveles: readonly Nivel[]) =>
  niveles.filter(({ numero }) => numero <= hasta).toSorted((a, b) => a.numero - b.numero)

/** ¿Algún nivel nuevo, hasta `hasta`, tiene algo por hacer? Barato: decide si vale la pena mandar a acomodar. */
export function hayNivelesPendientes(
  contexto: ContextoDeNivel,
  posiciones: ReadonlyMap<string, Posicion>,
  hasta: number = NIVEL_MAXIMO,
  niveles: readonly Nivel[] = NIVELES,
): boolean {
  return nivelesHasta(hasta, niveles).some((nivel) => nivel.hayPendiente(contexto, posiciones))
}

/**
 * Las posiciones tras aplicar los niveles nuevos hasta `hasta`, en orden, y lo que hizo cada uno. Un nivel cuyo resultado
 * suma cruces o líneas que tapan a otro nodo se descarta entero. Solo se mueven propios; los atenuados quedan como estaban.
 */
export function acomodarPorNiveles(
  contexto: ContextoDeNivel,
  posiciones: ReadonlyMap<string, Posicion>,
  hasta: number = NIVEL_MAXIMO,
  niveles: readonly Nivel[] = NIVELES,
): { readonly posiciones: ReadonlyMap<string, Posicion>; readonly pasos: readonly Paso[] } {
  return nivelesHasta(hasta, niveles).reduce<{
    posiciones: ReadonlyMap<string, Posicion>
    pasos: readonly Paso[]
  }>(
    (estado, nivel) => {
      const antes = puntajeDelAcomodo(contexto, estado.posiciones)
      const candidatas = nivel.aplicar(contexto, estado.posiciones)
      const despues = puntajeDelAcomodo(contexto, candidatas)
      const aceptado =
        [...candidatas].some(([id, p]) => p !== estado.posiciones.get(id)) &&
        despues.cruces <= antes.cruces &&
        despues.tapadas <= antes.tapadas
      return {
        posiciones: aceptado ? candidatas : estado.posiciones,
        pasos: [
          ...estado.pasos,
          {
            nivel: nivel.numero,
            nombre: nivel.nombre,
            antes,
            despues: aceptado ? despues : antes,
            aceptado,
          },
        ],
      }
    },
    { posiciones, pasos: [] },
  )
}
