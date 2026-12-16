// Nivel 5 · ninguna línea sobre un nodo (Freddy, 2026-12-16, mirando Perfiles: «streaming y volver-al-monitor quedan por
// detrás de la línea de /maquina a rts»). Una línea que pasa por encima de la celda de un nodo que no es suyo se lee como
// si lo tocara, aunque en 3D estén a distinto fondo. El nivel 3 solo se activa por cruces entre líneas y nunca mira esto.
// Parte de lo que dejó el nivel 4: cada nodo tapado prueba lugares libres alrededor de sí y de sus vecinos y se muda al más
// barato (`costoDeNodo`: cruces, líneas sobre él y largo) solo si baja su costo y la página no suma cruces ni tapadas.
// Solo mueve al tapado, nunca a los extremos de la línea; y el marco (`niveles.ts`) descarta el nivel si aun así empeora.
import {
  contarCruces,
  contarTapadas,
  costoDeNodo,
  tapa,
  type Linea,
  type Punto,
} from './desenredar'
import type { Posicion } from './dominio'
import { ANILLOS, lugaresAlrededor, MEJORA_MINIMA_DE_LUGAR, ROCE_PERMITIDO } from './layout'
import { lienzoDe, type ContextoDeNivel, type Lienzo, type Nivel } from './nivel-tipos'

export const NIVEL_LINEAS_SOBRE_NODOS = 5

/** Cuántas veces se recorren los nodos tapados: sacar uno de debajo de una línea puede dejarle lugar a otro. */
const PASADAS_MAXIMAS = 3

/** Cuántos de los lugares más baratos se revisan contra la página entera antes de rendirse con un nodo. */
const LUGARES_A_VERIFICAR = 8

interface Centro {
  readonly punto: Punto
  readonly radio: number
}

const puntosDe = (
  contexto: ContextoDeNivel,
  posiciones: ReadonlyMap<string, Posicion>,
  lienzo: Lienzo,
): ReadonlyMap<string, Punto> =>
  new Map(
    contexto.grafo.nodos.flatMap(({ id }) => {
      const posicion = posiciones.get(id)
      return posicion ? [[id, lienzo.aPantalla(posicion)] as const] : []
    }),
  )

/** Los nodos que alguna línea ajena pasa por encima, por id. */
function nodosTapados(
  puntos: ReadonlyMap<string, Punto>,
  radios: ReadonlyMap<string, number>,
  lineas: readonly Linea[],
): readonly string[] {
  return [...puntos.keys()]
    .filter((id) => {
      const centro = puntos.get(id)
      return (
        centro !== undefined &&
        lineas.some(({ origenId, destinoId }) => {
          const [desde, hasta] = [puntos.get(origenId), puntos.get(destinoId)]
          return (
            origenId !== id &&
            destinoId !== id &&
            origenId !== destinoId &&
            desde !== undefined &&
            hasta !== undefined &&
            tapa(desde, hasta, centro, radios.get(id) ?? 0)
          )
        })
      )
    })
    .toSorted()
}

/** El lugar libre donde `id` cuesta menos que hoy, o `null` si ninguno lo baja. */
function mejorLugarDe(
  id: string,
  puntos: ReadonlyMap<string, Punto>,
  lineas: readonly Linea[],
  lienzo: Lienzo,
): Punto | null {
  const actual = puntos.get(id)
  if (!actual) return null
  const mio = lienzo.radios.get(id) ?? 0
  const vecinos = lineas.flatMap(({ origenId, destinoId }) => {
    const otro = origenId === id ? destinoId : destinoId === id ? origenId : null
    const punto = otro === null ? undefined : puntos.get(otro)
    return otro !== null && punto ? [{ punto, radio: lienzo.radios.get(otro) ?? 0 }] : []
  })
  const centros: readonly Centro[] = [{ punto: actual, radio: mio }, ...vecinos]
  const libre = (lugar: Punto) =>
    Math.abs(lugar.y) <= lienzo.mitadAlto - mio &&
    Math.abs(lugar.x) <= lienzo.mitadAncho - mio &&
    [...puntos].every(
      ([otro, punto]) =>
        otro === id ||
        Math.hypot(lugar.x - punto.x, lugar.y - punto.y) >=
          mio + (lienzo.radios.get(otro) ?? 0) - ROCE_PERMITIDO,
    )
  const costoEn = (lugar: Punto) =>
    costoDeNodo(id, new Map(puntos).set(id, lugar), lienzo.radios, lineas)
  const candidatos = centros
    .flatMap(({ punto, radio }) =>
      ANILLOS.flatMap((anillo) => lugaresAlrededor(punto, anillo * (mio + radio))),
    )
    .filter(libre)
  const hoy = costoEn(actual)
  const crucesHoy = contarCruces(puntos, lineas)
  const tapadasHoy = contarTapadas(puntos, lienzo.radios, lineas)
  // De más barato a más caro; el primero que no deje a la página con más cruces ni más tapadas (el costo del nodo solo mira
  // sus líneas: un lugar puede bajarle el costo y sumar un cruce a otro nodo).
  const mejores = candidatos
    .map((lugar) => ({ lugar, costo: costoEn(lugar) }))
    .filter(({ costo }) => costo < hoy - MEJORA_MINIMA_DE_LUGAR)
    .toSorted((a, b) => a.costo - b.costo)
    .slice(0, LUGARES_A_VERIFICAR)
  const sinEmpeorar = mejores.find(({ lugar }) => {
    const despues = new Map(puntos).set(id, lugar)
    return (
      contarCruces(despues, lineas) <= crucesHoy &&
      contarTapadas(despues, lienzo.radios, lineas) <= tapadasHoy
    )
  })
  return sinEmpeorar?.lugar ?? null
}

export const LINEAS_SOBRE_NODOS: Nivel = {
  numero: NIVEL_LINEAS_SOBRE_NODOS,
  nombre: 'ninguna línea sobre un nodo',
  hayPendiente: (contexto, posiciones) => {
    const lienzo = lienzoDe(contexto.grafo, contexto.radio, contexto.lineas)
    const puntos = puntosDe(contexto, posiciones, lienzo)
    return nodosTapados(puntos, lienzo.radios, contexto.grafo.conexiones).length > 0
  },
  aplicar: (contexto, posiciones) => {
    const lienzo = lienzoDe(contexto.grafo, contexto.radio, contexto.lineas)
    const lineas = contexto.grafo.conexiones
    const inicio = puntosDe(contexto, posiciones, lienzo)
    const pasada = (puntos: ReadonlyMap<string, Punto>): ReadonlyMap<string, Punto> =>
      nodosTapados(puntos, lienzo.radios, lineas).reduce((acum, id) => {
        const lugar = mejorLugarDe(id, acum, lineas, lienzo)
        return lugar ? new Map(acum).set(id, lugar) : acum
      }, puntos)
    const afinar = (
      puntos: ReadonlyMap<string, Punto>,
      quedan: number,
    ): ReadonlyMap<string, Punto> => {
      const despues = pasada(puntos)
      return quedan > 1 && despues !== puntos ? afinar(despues, quedan - 1) : despues
    }
    const final = afinar(inicio, PASADAS_MAXIMAS)
    return new Map(
      [...posiciones].map(([id, posicion]) => {
        const [desde, hasta] = [inicio.get(id), final.get(id)]
        return [id, hasta && hasta !== desde ? lienzo.aCilindro(hasta) : posicion] as const
      }),
    )
  },
}
