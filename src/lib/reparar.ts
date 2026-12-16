// Los cruces entre nodos PROPIOS de una página son lo que más se nota al mirar el grafo: dos líneas que se cortan entre
// cosas de la misma pestaña. El acomodo (d3 + `desenredar`) los pesa junto con muchas otras cosas, y con los atenuados
// dentro del cálculo —que luego se descartan y se vuelven a ubicar— llega a aceptar uno para ahorrar una línea hacia un
// atenuado que ni estará ahí. Este paso corre al final y les da prioridad absoluta: mientras dos líneas propias se
// crucen, muda uno de sus nodos (primero los de menos conexiones) a un lugar libre junto a sus vecinos donde cruce menos.
// No lleva ninguna posición escrita: sirve para cualquier pestaña y para los nodos que se agreguen.
import { medidasEtiqueta } from './constants/etiquetas'
import {
  contarCruces,
  contarTapadas,
  costoDeNodo,
  PESO_CRUCE,
  PESO_TAPADA,
  seCruzan,
  type Linea,
  type Punto,
} from './desenredar'
import type { Grafo, Posicion } from './dominio'
import {
  ALTO_MEDIO,
  ALTURA_OJOS,
  ANILLOS,
  anguloDe,
  calcularLayout,
  enCilindro,
  lugaresAlrededor,
  MEJORA_MINIMA_DE_LUGAR,
  NODOS_MINIMOS_PARA_ZONAS,
  radioDeCelda,
  ROCE_PERMITIDO,
  separarNuevas,
} from './layout'
import { acomodarPorNiveles, contextoDeNivel, NIVEL_MAXIMO } from './niveles'
import { ubicarFaltantes } from './ubicar'

/** Cuántas veces se recorren los nodos con cruces: arreglar uno puede dejar a otro mejor o peor ubicado. */
const VUELTAS_DE_REPARACION = 6

const IGUAL_O_MENOS = 1e-9

/**
 * Lo guardado se cambia por un acomodo nuevo (con zonas) solo si ese cuesta al menos esto menos: más barato de poco no
 * vale mover a quien ya aprendió dónde está cada cosa. Con el mismo grafo y el mismo cálculo, el acomodo nuevo sale
 * igual de caro que el guardado la vez siguiente, así que no se vuelve a cambiar.
 */
const MEJORA_PARA_REACOMODAR = 0.15

/** Los propios cuya posición cambió entre dos mapas (se compara por valor: un Worker devuelve copias). */
export function nodosMovidos(
  antes: ReadonlyMap<string, Posicion>,
  despues: ReadonlyMap<string, Posicion>,
  propios: ReadonlySet<string>,
): ReadonlySet<string> {
  return new Set(
    [...propios].filter((id) => {
      const [a, d] = [antes.get(id), despues.get(id)]
      return (
        a !== undefined &&
        d !== undefined &&
        Math.abs(a.x - d.x) + Math.abs(a.y - d.y) + Math.abs(a.z - d.z) > IGUAL_O_MENOS
      )
    }),
  )
}

const comparten = (a: Linea, b: Linea) =>
  a.origenId === b.origenId ||
  a.origenId === b.destinoId ||
  a.destinoId === b.origenId ||
  a.destinoId === b.destinoId

/** ¿Se cruzan dos líneas propias? Es barato: decide si vale la pena mandar a reparar (`repararYReubicar`). */
export function hayCrucesPropios(
  grafo: Grafo,
  posiciones: ReadonlyMap<string, Posicion>,
  propios: ReadonlySet<string>,
  radio: number,
  lineas: number,
): boolean {
  const { celda } = medidasEtiqueta(lineas)
  const aspecto = celda.ancho / celda.alto
  const plano = (id: string): Punto | undefined => {
    const p = posiciones.get(id)
    return p ? { x: anguloDe(p) * radio, y: (p.y - ALTURA_OJOS) * aspecto } : undefined
  }
  const entre = grafo.conexiones.filter(
    ({ origenId, destinoId }) =>
      origenId !== destinoId && propios.has(origenId) && propios.has(destinoId),
  )
  return entre.some((a, i) =>
    entre.slice(i + 1).some((b) => {
      if (comparten(a, b)) return false
      const [p, q, r, s] = [
        plano(a.origenId),
        plano(a.destinoId),
        plano(b.origenId),
        plano(b.destinoId),
      ]
      return (
        p !== undefined &&
        q !== undefined &&
        r !== undefined &&
        s !== undefined &&
        seCruzan(p, q, r, s)
      )
    }),
  )
}

/**
 * Las posiciones con los nodos propios movidos hasta que ya no se crucen dos líneas propias (o no haya a dónde moverlos
 * que cruce menos). Solo se mueven nodos propios; los demás (los atenuados) quedan donde estaban. Un nodo se muda solo si
 * así baja SU número de cruces propios; entre los lugares que más lo bajan, al más barato (`costoDeNodo`).
 */
export function repararCrucesPropios(
  grafo: Grafo,
  posiciones: ReadonlyMap<string, Posicion>,
  propios: ReadonlySet<string>,
  radio: number,
  lineas: number,
): ReadonlyMap<string, Posicion> {
  const { celda } = medidasEtiqueta(lineas)
  const aspecto = celda.ancho / celda.alto
  const mitadAlto = ALTO_MEDIO * aspecto
  const mitadAncho = Math.PI * radio
  const tipoDe = new Map(grafo.nodos.map(({ id, tipo }) => [id, tipo]))
  const radios = new Map(
    grafo.nodos.map(({ id }) => [id, radioDeCelda(tipoDe.get(id), celda)] as const),
  )
  const aPantalla = (p: Posicion): Punto => ({
    x: anguloDe(p) * radio,
    y: (p.y - ALTURA_OJOS) * aspecto,
  })
  const entrePropios = grafo.conexiones.filter(
    ({ origenId, destinoId }) =>
      origenId !== destinoId && propios.has(origenId) && propios.has(destinoId),
  )
  const vecinos = new Map<string, string[]>()
  grafo.conexiones.forEach(({ origenId, destinoId }) => {
    vecinos.set(origenId, [...(vecinos.get(origenId) ?? []), destinoId])
    vecinos.set(destinoId, [...(vecinos.get(destinoId) ?? []), origenId])
  })

  /** Cuántas líneas propias que tocan a `id` se cruzan con otra línea propia; con `enLugar`, como si `id` estuviera ahí. */
  const crucesDe = (id: string, puntos: ReadonlyMap<string, Punto>, enLugar?: Punto): number =>
    entrePropios
      .filter(({ origenId, destinoId }) => origenId === id || destinoId === id)
      .reduce((total, mia) => {
        const donde = (otro: string) => (otro === id && enLugar ? enLugar : puntos.get(otro))
        const [a, b] = [donde(mia.origenId), donde(mia.destinoId)]
        if (!a || !b) return total
        return (
          total +
          entrePropios.filter((otra) => {
            if (comparten(mia, otra)) return false
            const [c, d] = [puntos.get(otra.origenId), puntos.get(otra.destinoId)]
            return c !== undefined && d !== undefined && seCruzan(a, b, c, d)
          }).length
        )
      }, 0)

  /** El lugar libre junto a un vecino que deja a `id` con menos cruces propios; `null` si ninguno baja los de ahora. */
  const mejorLugar = (
    id: string,
    puntos: ReadonlyMap<string, Punto>,
    cruzaHoy: number,
  ): Punto | null => {
    const mio = radios.get(id) ?? 0
    const libre = (lugar: Punto) =>
      Math.abs(lugar.y) <= mitadAlto - mio &&
      Math.abs(lugar.x) <= mitadAncho - mio &&
      [...puntos].every(
        ([otro, punto]) =>
          otro === id ||
          Math.hypot(lugar.x - punto.x, lugar.y - punto.y) >=
            mio + (radios.get(otro) ?? 0) - ROCE_PERMITIDO,
      )
    const candidatos = (vecinos.get(id) ?? [])
      .flatMap((vecino) => {
        const punto = puntos.get(vecino)
        return punto
          ? ANILLOS.flatMap((anillo) =>
              lugaresAlrededor(punto, anillo * (mio + (radios.get(vecino) ?? 0))),
            )
          : []
      })
      .filter(libre)
    // Primero lo barato: cuántos cruces propios deja cada lugar. El costo completo solo se calcula entre los empatados
    // en lo mejor, y si ninguno baja los cruces de ahora no se calcula nunca (la mayoría de las cargas).
    const conCruces = candidatos
      .map((lugar) => ({ lugar, cruces: crucesDe(id, puntos, lugar) }))
      .filter(({ cruces }) => cruces < cruzaHoy)
    if (conCruces.length === 0) return null
    const menos = Math.min(...conCruces.map(({ cruces }) => cruces))
    const empatados = conCruces
      .filter(({ cruces }) => cruces === menos)
      .map(({ lugar }) => ({
        lugar,
        costo: costoDeNodo(id, new Map(puntos).set(id, lugar), radios, grafo.conexiones),
      }))
    return empatados.reduce((mejor, prueba) =>
      prueba.costo < mejor.costo - MEJORA_MINIMA_DE_LUGAR ? prueba : mejor,
    ).lugar
  }

  const gradoDe = (id: string) => (vecinos.get(id) ?? []).length
  const nodosPropios = [...propios].filter((id) => posiciones.has(id))
  const totalDeCruces = (puntos: ReadonlyMap<string, Punto>) =>
    nodosPropios.reduce((suma, id) => suma + crucesDe(id, puntos), 0)

  const recorrer = (
    puntos: ReadonlyMap<string, Punto>,
    vuelta: number,
  ): ReadonlyMap<string, Punto> => {
    const cruzados = nodosPropios
      .filter((id) => crucesDe(id, puntos) > 0)
      .toSorted((a, b) => gradoDe(a) - gradoDe(b) || a.localeCompare(b))
    const despues = cruzados.reduce((acum, id) => {
      const hoy = crucesDe(id, acum)
      if (hoy === 0) return acum
      const lugar = mejorLugar(id, acum, hoy)
      return lugar ? new Map(acum).set(id, lugar) : acum
    }, puntos)
    const mejoro = totalDeCruces(despues) < totalDeCruces(puntos)
    return mejoro && vuelta < VUELTAS_DE_REPARACION ? recorrer(despues, vuelta + 1) : despues
  }

  const inicial = new Map([...posiciones].map(([id, p]) => [id, aPantalla(p)] as const))
  const reparados = recorrer(inicial, 1)
  return new Map(
    [...posiciones].map(([id, original]) => {
      const antes = inicial.get(id)
      const ahora = reparados.get(id)
      if (!antes || !ahora || (antes.x === ahora.x && antes.y === ahora.y))
        return [id, original] as const
      return [id, enCilindro(ahora.x / radio, ALTURA_OJOS + ahora.y / aspecto, radio)] as const
    }),
  )
}

const soloPropios = (grafo: Grafo, propios: ReadonlySet<string>): Grafo => ({
  nodos: grafo.nodos.filter(({ id }) => propios.has(id)),
  conexiones: grafo.conexiones.filter(
    ({ origenId, destinoId }) => propios.has(origenId) && propios.has(destinoId),
  ),
})

/**
 * Lo que cuesta un acomodo de los propios, con lo mismo que pesa el desenredador: cada cruce y cada celda tapada valen
 * `PESO_CRUCE` metros de línea, más el largo de todas las líneas.
 */
export function costoDelAcomodo(
  grafo: Grafo,
  posiciones: ReadonlyMap<string, Posicion>,
  propios: ReadonlySet<string>,
  radio: number,
  lineas: number,
): number {
  const { celda } = medidasEtiqueta(lineas)
  const aspecto = celda.ancho / celda.alto
  const propio = soloPropios(grafo, propios)
  const puntos = new Map<string, Punto>(
    propio.nodos.flatMap(({ id }) => {
      const p = posiciones.get(id)
      return p ? [[id, { x: anguloDe(p) * radio, y: (p.y - ALTURA_OJOS) * aspecto }] as const] : []
    }),
  )
  const radios = new Map(propio.nodos.map(({ id, tipo }) => [id, radioDeCelda(tipo, celda)]))
  const largo = propio.conexiones.reduce((suma, { origenId, destinoId }) => {
    const [a, b] = [puntos.get(origenId), puntos.get(destinoId)]
    return a && b ? suma + Math.hypot(a.x - b.x, a.y - b.y) : suma
  }, 0)
  return (
    PESO_CRUCE * contarCruces(puntos, propio.conexiones) +
    PESO_TAPADA * contarTapadas(puntos, radios, propio.conexiones) +
    largo
  )
}

/**
 * En una pestaña grande, el acomodo con zonas (`calcularLayout`, ya reparado y pasado por los niveles nuevos) en vez del
 * guardado si cuesta bastante menos. Sin posiciones escritas: se calcula con las conexiones de hoy, venga cada nodo de donde venga.
 */
function elegirAcomodo(
  grafo: Grafo,
  reparadas: ReadonlyMap<string, Posicion>,
  propios: ReadonlySet<string>,
  radio: number,
  abertura: number,
  lineas: number,
  hastaNivel: number,
): ReadonlyMap<string, Posicion> {
  const propio = soloPropios(grafo, propios)
  const reparada = repararCrucesPropios(
    propio,
    calcularLayout(propio, radio, abertura, lineas),
    propios,
    radio,
    lineas,
  )
  const candidata = acomodarPorNiveles(
    contextoDeNivel(propio, propios, radio, lineas),
    reparada,
    hastaNivel,
  ).posiciones
  const [guardada, nueva] = [
    costoDelAcomodo(grafo, reparadas, propios, radio, lineas),
    costoDelAcomodo(grafo, candidata, propios, radio, lineas),
  ]
  return nueva < guardada * (1 - MEJORA_PARA_REACOMODAR) ? candidata : reparadas
}

/**
 * Lo que se hace al cargar una página: repara los cruces entre propios y, si movió alguno, vuelve a ubicar a los
 * atenuados (los que no son propios) junto a los propios ya definitivos, para que sus líneas sigan sanas. Los propios
 * mandan: nunca se mueven por un atenuado. Con `reacomodar` y una pestaña grande, antes prueba el acomodo con zonas y se
 * queda con el más barato (`elegirAcomodo`). Tras reparar los cruces (nivel 3) aplica los niveles nuevos hasta `hastaNivel`
 * (`niveles.ts`). Devuelve todas las posiciones.
 */
export function repararYReubicar(
  grafo: Grafo,
  posiciones: ReadonlyMap<string, Posicion>,
  propios: ReadonlySet<string>,
  radio: number,
  abertura: number,
  lineas: number,
  reacomodar: boolean = false,
  hastaNivel: number = NIVEL_MAXIMO,
): ReadonlyMap<string, Posicion> {
  const { posiciones: reparadas } = acomodarPorNiveles(
    contextoDeNivel(grafo, propios, radio, lineas),
    repararCrucesPropios(grafo, posiciones, propios, radio, lineas),
    hastaNivel,
  )
  const elegidas =
    reacomodar && propios.size >= NODOS_MINIMOS_PARA_ZONAS
      ? elegirAcomodo(grafo, reparadas, propios, radio, abertura, lineas, hastaNivel)
      : reparadas
  const huboCambios = [...propios].some((id) => elegidas.get(id) !== posiciones.get(id))
  if (!huboCambios) return posiciones
  const fijas = new Map([...elegidas].filter(([id]) => propios.has(id)))
  const { nuevas } = ubicarFaltantes(grafo, fijas, abertura / 2)
  return new Map([...fijas, ...separarNuevas(grafo, fijas, nuevas, radio, lineas)])
}
