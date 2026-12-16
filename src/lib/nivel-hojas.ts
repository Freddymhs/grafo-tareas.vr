// Nivel 4 · hojas juntas (Freddy, 2026-12-16, mirando el Mac Mini: «Salud tiene dos hijos, health-records y health-coach, en
// lados opuestos, a 180°»). Una hoja es un nodo propio con una sola línea; las hijas de un mismo padre quedan mejor juntas,
// en un abanico, que repartidas alrededor de él: así se lee de un vistazo qué cuelga de qué y se libera el otro lado para
// las líneas que pasan. Parte de lo que dejó el nivel 3 y no lo deshace: un grupo solo se junta si no suma cruces ni
// líneas que tapen a otro nodo, y cada hoja solo se muda si el lugar nuevo no la deja mucho peor (`HOLGURA_DE_LARGO`).
import { contarCruces, contarTapadas, costoDeNodo, type Linea, type Punto } from './desenredar'
import type { Posicion } from './dominio'
import { ROCE_PERMITIDO, VUELTA } from './layout'
import { lienzoDe, type ContextoDeNivel, type Lienzo, type Nivel } from './nivel-tipos'

const GRADO = Math.PI / 180
/**
 * Lo que pide cada hoja de abanico: a dos celdas de ancho de su padre, unos 30° separan a dos vecinas sin pisarse. Dos hojas
 * caben en 60° (como Salud con sus dos hijas); cuatro, en 120°; un padre con doce o más ya las rodea por completo y no hay
 * abanico que pedirle.
 */
export const ABANICO_POR_HOJA = 30 * GRADO

/** Lo ancho que puede ser el abanico de las hojas de un padre, de la primera a la última. */
export const abanicoMaximoDe = (hojas: number) => hojas * ABANICO_POR_HOJA
/** Cuánto más cara (m) puede quedar una hoja en su lugar nuevo: se paga con líneas algo más largas, nunca con un cruce. */
const HOLGURA_DE_LARGO = 1

/** Cuántos abanicos, cuántas distancias a su padre y cuántos lugares por distancia se prueban con cada rejilla. */
interface Rejilla {
  readonly ejes: number
  readonly anillos: readonly number[]
  readonly lugares: number
}
/** La primera pasada: barata, arregla casi todo. */
const REJILLA_GRUESA: Rejilla = { ejes: 24, anillos: [1.1, 1.5, 2, 2.6, 3.4], lugares: 48 }
/** La segunda, solo para los grupos que la gruesa no arregló: en un mapa lleno un hueco cabe entre dos nodos. */
const REJILLA_FINA: Rejilla = {
  ejes: 36,
  anillos: [1.1, 1.3, 1.5, 1.75, 2, 2.3, 2.6, 3, 3.4],
  lugares: 72,
}
/** Dos direcciones que difieren menos que esto (rad) cuentan como la misma: es ruido de coma flotante. */
const MARGEN_ANGULAR = 1e-6

const lugaresEnTorno = (centro: Punto, distancia: number, lugares: number): readonly Punto[] =>
  Array.from({ length: lugares }, (_, i) => {
    const angulo = (VUELTA * i) / lugares
    return {
      x: centro.x + distancia * Math.cos(angulo),
      y: centro.y + distancia * Math.sin(angulo),
    }
  })

/** El arco más corto que contiene todas las direcciones (rad): lo que mide el abanico. */
export function abanicoDe(direcciones: readonly number[]): number {
  if (direcciones.length < 2) return 0
  const orden = direcciones.toSorted((a, b) => a - b)
  const huecos = orden.map((angulo, i) =>
    i + 1 < orden.length ? orden[i + 1] - angulo : orden[0] + VUELTA - angulo,
  )
  return VUELTA - Math.max(...huecos)
}

/** La diferencia entre dos direcciones, en [0, π]. */
const separacion = (a: number, b: number) => {
  const vuelta = Math.abs(a - b) % VUELTA
  return Math.min(vuelta, VUELTA - vuelta)
}

const direccionDe = (desde: Punto, hasta: Punto) => Math.atan2(hasta.y - desde.y, hasta.x - desde.x)

/** Los padres con dos o más hojas, y sus hojas: ordenado por id, para que el resultado no dependa del orden de llegada. */
export function gruposDeHojas(
  conexiones: readonly Linea[],
): ReadonlyArray<readonly [string, readonly string[]]> {
  const vecinos = new Map<string, Set<string>>()
  conexiones
    .filter(({ origenId, destinoId }) => origenId !== destinoId)
    .forEach(({ origenId, destinoId }) => {
      vecinos.set(origenId, (vecinos.get(origenId) ?? new Set()).add(destinoId))
      vecinos.set(destinoId, (vecinos.get(destinoId) ?? new Set()).add(origenId))
    })
  const hijasDe = new Map<string, string[]>()
  vecinos.forEach((conectados, id) => {
    if (conectados.size !== 1) return
    const [padre] = [...conectados]
    // Dos nodos que solo se tienen entre sí no son un padre con su hoja.
    if ((vecinos.get(padre)?.size ?? 0) < 2) return
    hijasDe.set(padre, [...(hijasDe.get(padre) ?? []), id])
  })
  return [...hijasDe]
    .filter(([, hojas]) => hojas.length >= 2)
    .map(([padre, hojas]) => [padre, hojas.toSorted()] as const)
    .toSorted(([a], [b]) => a.localeCompare(b))
}

interface Intento {
  readonly puntos: ReadonlyMap<string, Punto>
  /** Las hojas que quedaron dentro del abanico. */
  readonly juntas: readonly string[]
}

const abanicoDelGrupo = (
  padre: string,
  hojas: readonly string[],
  puntos: ReadonlyMap<string, Punto>,
): number | null => {
  const centro = puntos.get(padre)
  const lugares = hojas.map((id) => puntos.get(id))
  if (!centro || lugares.some((lugar) => lugar === undefined)) return null
  return abanicoDe(lugares.map((lugar) => direccionDe(centro, lugar as Punto)))
}

/** Cuántas hojas caben hoy, sin mover a nadie, en un arco de `limite` que parte de alguna de ellas. */
const hojasJuntasHoy = (direcciones: readonly number[], limite: number) =>
  Math.max(
    1,
    ...direcciones.map(
      (desde) =>
        direcciones.filter((otra) => (otra - desde + VUELTA) % VUELTA <= limite + MARGEN_ANGULAR)
          .length,
    ),
  )

/**
 * Lo que hace el nivel con un grupo: prueba abanicos centrados en cada dirección de la rejilla (y a media apertura de
 * cada hoja) y, en cada uno, deja las hojas que ya caben y muda a las demás al lugar libre y barato más cercano dentro del
 * abanico. Devuelve el intento con más hojas juntas y, entre iguales, el más barato; `null` si ninguno es válido.
 */
function mejorIntento(
  contexto: ContextoDeNivel,
  lienzo: Lienzo,
  padre: string,
  hojas: readonly string[],
  puntos: ReadonlyMap<string, Punto>,
  rejilla: Rejilla,
): Intento | null {
  const lineas = contexto.grafo.conexiones
  const centro = puntos.get(padre)
  if (!centro) return null
  const limite = abanicoMaximoDe(hojas.length)
  const radioDe = (id: string) => lienzo.radios.get(id) ?? 0
  const direccion = (lugar: Punto) => direccionDe(centro, lugar)
  const libre = (hoja: string, lugar: Punto, ocupados: ReadonlyMap<string, Punto>) =>
    Math.abs(lugar.y) <= lienzo.mitadAlto - radioDe(hoja) &&
    Math.abs(lugar.x) <= lienzo.mitadAncho - radioDe(hoja) &&
    [...ocupados].every(
      ([otro, punto]) =>
        otro === hoja ||
        Math.hypot(lugar.x - punto.x, lugar.y - punto.y) >=
          radioDe(hoja) + radioDe(otro) - ROCE_PERMITIDO,
    )
  const colocar = (eje: number, hoja: string, estado: Intento): Intento => {
    const actual = estado.puntos.get(hoja)
    if (!actual) return estado
    const dentro = (lugar: Punto) =>
      separacion(direccion(lugar), eje) <= limite / 2 + MARGEN_ANGULAR
    if (dentro(actual)) return { ...estado, juntas: [...estado.juntas, hoja] }
    const costoEn = (lugar: Punto) =>
      costoDeNodo(hoja, new Map(estado.puntos).set(hoja, lugar), lienzo.radios, lineas)
    const hoy = costoEn(actual)
    const mejor = rejilla.anillos
      .flatMap((anillo) =>
        lugaresEnTorno(centro, anillo * (radioDe(hoja) + radioDe(padre)), rejilla.lugares),
      )
      .filter((lugar) => dentro(lugar) && libre(hoja, lugar, estado.puntos))
      .map((lugar) => ({ lugar, costo: costoEn(lugar) }))
      .filter(({ costo }) => costo <= hoy + HOLGURA_DE_LARGO)
      .reduce<{ lugar: Punto; costo: number } | null>(
        (menor, prueba) => (menor === null || prueba.costo < menor.costo ? prueba : menor),
        null,
      )
    return mejor
      ? { puntos: new Map(estado.puntos).set(hoja, mejor.lugar), juntas: [...estado.juntas, hoja] }
      : estado
  }
  const direcciones = hojas.map((id) => direccion(puntos.get(id) as Punto))
  const ejes = [
    ...Array.from({ length: rejilla.ejes }, (_, i) => (VUELTA * i) / rejilla.ejes),
    ...direcciones.flatMap((angulo) => [angulo, angulo + limite / 2, angulo - limite / 2]),
  ]
  const intentos = ejes.map((eje) => {
    const cerca = (id: string) => separacion(direccion(puntos.get(id) as Punto), eje)
    const orden = hojas.toSorted((a, b) => cerca(a) - cerca(b) || a.localeCompare(b))
    const intento = orden.reduce<Intento>((estado, hoja) => colocar(eje, hoja, estado), {
      puntos,
      juntas: [],
    })
    const costo = intento.juntas.reduce(
      (suma, id) => suma + costoDeNodo(id, intento.puntos, lienzo.radios, lineas),
      0,
    )
    return { intento, costo, eje }
  })
  const validos = intentos.filter(({ intento }) =>
    // Lo que se mudó quedó libre también frente a lo que se mudó después.
    hojas.every((id) => {
      const lugar = intento.puntos.get(id)
      return lugar !== undefined && libre(id, lugar, intento.puntos)
    }),
  )
  const [mejor] = validos.toSorted(
    (a, b) =>
      b.intento.juntas.length - a.intento.juntas.length || a.costo - b.costo || a.eje - b.eje,
  )
  return mejor?.intento ?? null
}

const cuentaDe = (
  puntos: ReadonlyMap<string, Punto>,
  radios: ReadonlyMap<string, number>,
  lineas: readonly Linea[],
) => ({ cruces: contarCruces(puntos, lineas), tapadas: contarTapadas(puntos, radios, lineas) })

/** Los propios con su lugar en la pantalla desenrollada. */
const puntosDe = (
  contexto: ContextoDeNivel,
  lienzo: Lienzo,
  posiciones: ReadonlyMap<string, Posicion>,
): ReadonlyMap<string, Punto> =>
  new Map(
    contexto.grafo.nodos.flatMap(({ id }) => {
      const posicion = posiciones.get(id)
      return posicion ? [[id, lienzo.aPantalla(posicion)] as const] : []
    }),
  )

/** Cuántos padres tienen sus hojas repartidas en más abanico del permitido. */
export function gruposAbiertos(
  contexto: ContextoDeNivel,
  posiciones: ReadonlyMap<string, Posicion>,
): number {
  const lienzo = lienzoDe(contexto.grafo, contexto.radio, contexto.lineas)
  const puntos = puntosDe(contexto, lienzo, posiciones)
  return gruposDeHojas(contexto.grafo.conexiones).filter(([padre, hojas]) => {
    const abanico = abanicoDelGrupo(padre, hojas, puntos)
    return abanico !== null && abanico > abanicoMaximoDe(hojas.length) + MARGEN_ANGULAR
  }).length
}

const hayPendiente = (contexto: ContextoDeNivel, posiciones: ReadonlyMap<string, Posicion>) =>
  gruposAbiertos(contexto, posiciones) > 0

function aplicar(
  contexto: ContextoDeNivel,
  posiciones: ReadonlyMap<string, Posicion>,
): ReadonlyMap<string, Posicion> {
  const lienzo = lienzoDe(contexto.grafo, contexto.radio, contexto.lineas)
  const lineas = contexto.grafo.conexiones
  const inicial = puntosDe(contexto, lienzo, posiciones)
  const juntar = (
    puntos: ReadonlyMap<string, Punto>,
    [padre, hojas]: readonly [string, readonly string[]],
  ): ReadonlyMap<string, Punto> => {
    const abanico = abanicoDelGrupo(padre, hojas, puntos)
    if (abanico === null || abanico <= abanicoMaximoDe(hojas.length) + MARGEN_ANGULAR) return puntos
    const centro = puntos.get(padre) as Punto
    const hoy = hojasJuntasHoy(
      hojas.map((id) => direccionDe(centro, puntos.get(id) as Punto)),
      abanicoMaximoDe(hojas.length),
    )
    // Solo vale si junta a más hojas de las que ya estaban juntas: así no se mueve por moverlas ni se repite cada carga.
    const mejora = (intento: Intento | null): intento is Intento =>
      intento !== null && intento.juntas.length > hoy
    const gruesa = mejorIntento(contexto, lienzo, padre, hojas, puntos, REJILLA_GRUESA)
    // La fina solo si la gruesa no dejó a todas juntas; se queda con la que junte más.
    const intentos = [
      gruesa,
      gruesa?.juntas.length === hojas.length
        ? null
        : mejorIntento(contexto, lienzo, padre, hojas, puntos, REJILLA_FINA),
    ]
      .filter(mejora)
      .toSorted((a, b) => b.juntas.length - a.juntas.length)
    const [nuevo] = intentos
    if (!nuevo) return puntos
    const [antes, despues] = [
      cuentaDe(puntos, lienzo.radios, lineas),
      cuentaDe(nuevo.puntos, lienzo.radios, lineas),
    ]
    return despues.cruces <= antes.cruces && despues.tapadas <= antes.tapadas
      ? nuevo.puntos
      : puntos
  }
  const final = gruposDeHojas(lineas).reduce(juntar, inicial)
  return new Map(
    [...posiciones].map(([id, original]) => {
      const [antes, ahora] = [inicial.get(id), final.get(id)]
      if (!antes || !ahora || (antes.x === ahora.x && antes.y === ahora.y))
        return [id, original] as const
      return [id, lienzo.aCilindro(ahora)] as const
    }),
  )
}

export const HOJAS_JUNTAS: Nivel = {
  numero: 4,
  nombre: 'hojas juntas',
  hayPendiente,
  aplicar,
}
