// Que las líneas del mapa no se crucen (Freddy, 2026-12-10, mirando el proyecto «Perro» en el visor: «lo que me molesta
// es que se solapan las líneas»). Las fuerzas de `layout.ts` acercan lo conectado pero no saben de cruces. Esto corre
// DESPUÉS: intercambia los lugares de dos nodos cuando eso baja el costo (cruces × peso + largo de las líneas que tocan).
// Es la mejora local por intercambios de la bibliografía de «crossing minimization», con reinicios sacudidos (búsqueda
// local iterada) para salir de los mínimos donde se atasca un solo descenso. No pide capas ni izquierda-derecha, y no
// inventa lugares nuevos —solo permuta los que el acomodo ya dejó libres—, así que los textos siguen sin pisarse.
// Puro y determinista: sin Math.random, el orden de los nodos manda. Sin imports a propósito: lo corre también
// `bin/desenredar-proyecto.mjs` con Node, para reacomodar un proyecto ya guardado.

export interface Punto {
  readonly x: number
  readonly y: number
}

export interface Lugar {
  readonly id: string
  readonly punto: Punto
  /** El radio de su celda (círculo de choque): dos nodos solo intercambian lugar si miden igual (una HU no cabe donde cabe una tarea). */
  readonly radio: number
}

/** Hasta dónde puede llegar un nodo movido: la pared de la pantalla (el centro del nodo, ya sin su radio). */
export interface Limites {
  readonly minX: number
  readonly maxX: number
  readonly minY: number
  readonly maxY: number
}

export interface Linea {
  readonly origenId: string
  readonly destinoId: string
}

/** Cuánto pesa un cruce frente al largo de las líneas (m): un cruce vale lo que diez metros de línea de más. */
export const PESO_CRUCE = 10
/** Una línea que pasa sobre la celda de otro nodo le tapa la etiqueta: se lee tan mal como un cruce. */
export const PESO_TAPADA = PESO_CRUCE
/** Qué parte del radio de una celda cuenta como «encima»: rozar el borde no tapa el texto. */
const FRACCION_TAPADA = 0.8
/** A cuántos vecinos más cercanos (de su misma celda) se les ofrece el cambio; con pocos nodos son todos. */
export const VECINOS_A_PROBAR = 16
/** Tope de vueltas: cada una recorre todos los nodos; casi siempre termina antes por no mejorar. */
export const PASADAS_MAXIMAS = 40
/** Cuántas veces se sacude lo mejor encontrado y se vuelve a descender (mientras alcance el presupuesto). */
export const REINTENTOS = 12
/** Qué parte de los nodos se intercambia al azar en cada sacudida. */
const FRACCION_SACUDIDA = 0.2
const SACUDIDAS_MINIMAS = 2
/** Cuánto se prueba mover un nodo, en radios de su celda, hacia cada una de las ocho direcciones. */
const PASOS_EN_RADIOS = [0.5, 1, 2, 4]
const DIRECCIONES = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [0.7071, 0.7071],
  [0.7071, -0.7071],
  [-0.7071, 0.7071],
  [-0.7071, -0.7071],
] as const
/** Dos celdas pueden rozarse esto (m) sin contar como choque: el choque de d3 también deja roces. */
const TOLERANCIA_CHOQUE = 0.01
/**
 * Cuánto trabajo se permite en total, en pruebas de «¿se cruzan estas dos líneas?». Es un tope por trabajo y no por reloj
 * para que el resultado sea el mismo en el PC y en el visor: un mapa chico (el proyecto «Perro», 51 líneas) termina antes;
 * uno grande se queda con lo que alcanzó a mejorar. Medido 2026-12-10: ~1 s por cada 9 millones en Node.
 */
export const PRESUPUESTO_PRUEBAS = 20_000_000
/** Mover un nodo a un lugar libre solo vale si quita (más o menos) un cruce: acortar una línea no alcanza para andar moviéndolo. */
const GANANCIA_MINIMA_AL_MOVER = PESO_CRUCE / 2
/** Cuántas veces se alterna entre mover a lugares libres e intercambiar. */
const RONDAS_MAXIMAS = 6
/** Una mejora menor que esto es ruido de coma flotante, no mejora. */
const MEJORA_MINIMA = 1e-9

const orientacion = (a: Punto, b: Punto, c: Punto) =>
  (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)

/** Dos segmentos se cruzan si cada uno deja los extremos del otro a lados opuestos. Rozarse en un extremo no cuenta. */
export function seCruzan(a: Punto, b: Punto, c: Punto, d: Punto): boolean {
  return (
    orientacion(c, d, a) * orientacion(c, d, b) < 0 &&
    orientacion(a, b, c) * orientacion(a, b, d) < 0
  )
}

/** Qué tan cerca pasa el segmento a-b del punto `p` (m). */
function distanciaASegmento(p: Punto, a: Punto, b: Punto): number {
  const [dx, dy] = [b.x - a.x, b.y - a.y]
  const cuadrado = dx * dx + dy * dy
  const avance = cuadrado === 0 ? 0 : ((p.x - a.x) * dx + (p.y - a.y) * dy) / cuadrado
  const t = Math.min(1, Math.max(0, avance))
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy))
}

/** La línea a-b pasa sobre la celda (círculo de `radio`) centrada en `centro`. */
export function tapa(a: Punto, b: Punto, centro: Punto, radio: number): boolean {
  return distanciaASegmento(centro, a, b) < radio * FRACCION_TAPADA
}

interface Arista {
  readonly origenId: string
  readonly destinoId: string
}

/** Sin líneas repetidas (A→B y B→A son una) ni líneas de un nodo a sí mismo ni a un nodo que no está. */
function aristasDe(lineas: readonly Linea[], ids: ReadonlySet<string>): readonly Arista[] {
  const vistas = new Set<string>()
  return lineas.filter(({ origenId, destinoId }) => {
    const clave = [origenId, destinoId].toSorted().join('|')
    const valida =
      origenId !== destinoId && ids.has(origenId) && ids.has(destinoId) && !vistas.has(clave)
    vistas.add(clave)
    return valida
  })
}

const comparten = (a: Arista, b: Arista) =>
  a.origenId === b.origenId ||
  a.origenId === b.destinoId ||
  a.destinoId === b.origenId ||
  a.destinoId === b.destinoId

function cruzan(a: Arista, b: Arista, puntos: ReadonlyMap<string, Punto>): boolean {
  if (comparten(a, b)) return false
  const [pa, pb, pc, pd] = [a.origenId, a.destinoId, b.origenId, b.destinoId].map((id) =>
    puntos.get(id),
  )
  return (
    pa !== undefined &&
    pb !== undefined &&
    pc !== undefined &&
    pd !== undefined &&
    seCruzan(pa, pb, pc, pd)
  )
}

/** Cuántos pares de líneas se cruzan con estas posiciones. */
export function contarCruces(
  posiciones: ReadonlyMap<string, Punto>,
  lineas: readonly Linea[],
): number {
  const aristas = aristasDe(lineas, new Set(posiciones.keys()))
  return aristas.reduce(
    (suma, a, i) => suma + aristas.slice(i + 1).filter((b) => cruzan(a, b, posiciones)).length,
    0,
  )
}

/** Cuántos nodos (de `candidatos`, sin sus propios extremos) tienen la celda bajo la línea `arista`. */
function cuantosTapa(
  arista: Arista,
  candidatos: Iterable<string>,
  puntos: ReadonlyMap<string, Punto>,
  radios: ReadonlyMap<string, number>,
): number {
  const [desde, hasta] = [puntos.get(arista.origenId), puntos.get(arista.destinoId)]
  if (!desde || !hasta) return 0
  return [...candidatos].filter((id) => {
    const [centro, radio] = [puntos.get(id), radios.get(id)]
    return (
      id !== arista.origenId &&
      id !== arista.destinoId &&
      centro !== undefined &&
      radio !== undefined &&
      tapa(desde, hasta, centro, radio)
    )
  }).length
}

/** Cuántas veces una línea pasa sobre la celda de un nodo que no es suyo. */
export function contarTapadas(
  posiciones: ReadonlyMap<string, Punto>,
  radios: ReadonlyMap<string, number>,
  lineas: readonly Linea[],
): number {
  return aristasDe(lineas, new Set(posiciones.keys())).reduce(
    (suma, arista) => suma + cuantosTapa(arista, posiciones.keys(), posiciones, radios),
    0,
  )
}

const largo = (a: Arista, puntos: ReadonlyMap<string, Punto>) => {
  const [desde, hasta] = [puntos.get(a.origenId), puntos.get(a.destinoId)]
  return desde && hasta ? Math.hypot(desde.x - hasta.x, desde.y - hasta.y) : 0
}

/**
 * El costo de las líneas `tocadas` frente a todas: sus cruces (cada par una sola vez) por `PESO_CRUCE`, las celdas que
 * tapan (o que les tapan a los `movidos`) por `PESO_TAPADA`, más su largo. Solo estas líneas y estos nodos cambian al
 * mover algo, así que comparar este costo antes y después basta.
 */
function costoDe(
  tocadas: readonly number[],
  aristas: readonly Arista[],
  puntos: ReadonlyMap<string, Punto>,
  gasto: Gasto,
  radios: ReadonlyMap<string, number>,
  movidos: readonly string[],
): number {
  // Estado compartido a propósito: es la cuenta del presupuesto de toda la búsqueda.
  gasto.pruebas +=
    tocadas.length * (aristas.length + radios.size) +
    (aristas.length - tocadas.length) * movidos.length
  const tocadasSet = new Set(tocadas)
  const cruces = tocadas.reduce(
    (suma, i) =>
      suma +
      aristas.filter(
        (otra, j) => j !== i && !(tocadasSet.has(j) && j < i) && cruzan(aristas[i], otra, puntos),
      ).length,
    0,
  )
  const largos = tocadas.reduce((suma, i) => suma + largo(aristas[i], puntos), 0)
  // Una línea tocada tapa a cualquiera; una que no se tocó solo puede tapar a los nodos que se movieron.
  const tapadas = aristas.reduce(
    (suma, arista, i) =>
      suma + cuantosTapa(arista, tocadasSet.has(i) ? radios.keys() : movidos, puntos, radios),
    0,
  )
  return cruces * PESO_CRUCE + tapadas * PESO_TAPADA + largos
}

/**
 * Lo que cuesta dejar `nodo` donde está en `puntos` (los demás ya colocados): sus cruces, lo que tapa y es tapado, y el
 * largo de sus líneas. Sirve para elegir entre lugares candidatos de un nodo que llega a un mapa ya acomodado.
 */
export function costoDeNodo(
  nodo: string,
  puntos: ReadonlyMap<string, Punto>,
  radios: ReadonlyMap<string, number>,
  lineas: readonly Linea[],
): number {
  const aristas = aristasDe(lineas, new Set(puntos.keys()))
  const propias = aristas.flatMap((a, i) =>
    a.origenId === nodo || a.destinoId === nodo ? [i] : [],
  )
  return costoDe(propias, aristas, puntos, { pruebas: 0 }, radios, [nodo])
}

interface Gasto {
  pruebas: number
}

/** Una disposición de los nodos y lo que cuesta. */
interface Solucion {
  readonly puntos: ReadonlyMap<string, Punto>
  readonly costo: number
}

const distancia = (a: Punto, b: Punto) => Math.hypot(a.x - b.x, a.y - b.y)

/** A quién se le ofrece el cambio a `nodo`: sus vecinos más cercanos de su misma celda, en orden fijo. */
function candidatos(
  nodo: Lugar,
  lugares: readonly Lugar[],
  puntos: ReadonlyMap<string, Punto>,
): readonly Lugar[] {
  const desde = puntos.get(nodo.id) ?? nodo.punto
  return lugares
    .filter(({ id, radio }) => id !== nodo.id && radio === nodo.radio)
    .map((otro) => ({ otro, lejania: distancia(desde, puntos.get(otro.id) ?? otro.punto) }))
    .toSorted((a, b) => a.lejania - b.lejania || a.otro.id.localeCompare(b.otro.id))
    .slice(0, VECINOS_A_PROBAR)
    .map(({ otro }) => otro)
}

/** Un generador con semilla (mulberry32): la misma semilla da la misma sacudida, así que el resultado es repetible. */
function aleatorioConSemilla(semilla: number): () => number {
  const estado = { valor: semilla >>> 0 }
  return () => {
    estado.valor = (estado.valor + 0x6d2b79f5) >>> 0
    const mezcla = Math.imul(estado.valor ^ (estado.valor >>> 15), estado.valor | 1)
    const final = mezcla ^ (mezcla + Math.imul(mezcla ^ (mezcla >>> 7), mezcla | 61))
    return ((final ^ (final >>> 14)) >>> 0) / 0x1_0000_0000
  }
}

/** Intercambia al azar unos cuantos pares de nodos de la misma celda: lo justo para salir de un mínimo local. */
function sacudir(
  puntos: ReadonlyMap<string, Punto>,
  ordenados: readonly Lugar[],
  semilla: number,
): ReadonlyMap<string, Punto> {
  const sorteo = aleatorioConSemilla(semilla)
  const copia = new Map(puntos)
  const cuantas = Math.max(SACUDIDAS_MINIMAS, Math.ceil(ordenados.length * FRACCION_SACUDIDA))
  Array.from({ length: cuantas }).forEach(() => {
    const a = ordenados[Math.floor(sorteo() * ordenados.length)]
    const iguales = ordenados.filter(({ id, radio }) => id !== a.id && radio === a.radio)
    if (iguales.length === 0) return
    const b = iguales[Math.floor(sorteo() * iguales.length)]
    const [pa, pb] = [copia.get(a.id), copia.get(b.id)]
    if (!pa || !pb) return
    copia.set(a.id, pb)
    copia.set(b.id, pa)
  })
  return copia
}

/**
 * Las posiciones con los lugares intercambiados donde eso baja el costo. Un descenso ofrece a cada nodo el cambio con
 * sus vecinos y se queda con el que más mejora; repite hasta que una vuelta entera no mejora nada. Después, si la
 * pregunta es chica, sacude lo mejor y vuelve a descender `REINTENTOS` veces, y se queda con el más barato. Todo nodo
 * conserva un lugar que ya era de alguien: el conjunto de lugares no cambia, solo quién ocupa cuál.
 */
export function desenredar(
  lugares: readonly Lugar[],
  lineas: readonly Linea[],
  limites?: Limites,
): ReadonlyMap<string, Punto> {
  const inicial = new Map(lugares.map(({ id, punto }) => [id, punto]))
  const aristas = aristasDe(lineas, new Set(inicial.keys()))
  const tocan = new Map<string, number[]>()
  aristas.forEach(({ origenId, destinoId }, i) => {
    tocan.set(origenId, [...(tocan.get(origenId) ?? []), i])
    tocan.set(destinoId, [...(tocan.get(destinoId) ?? []), i])
  })
  const todas = aristas.map((_, i) => i)
  const gasto: Gasto = { pruebas: 0 }
  const radios = new Map(lugares.map(({ id, radio }) => [id, radio] as const))
  const costo = (
    tocadas: readonly number[],
    puntos: ReadonlyMap<string, Punto>,
    movidos: readonly string[] = [],
  ) => costoDe(tocadas, aristas, puntos, gasto, radios, movidos)
  const sobra = () => gasto.pruebas < PRESUPUESTO_PRUEBAS
  const ordenados = lugares.toSorted((a, b) => a.id.localeCompare(b.id))

  /** Un descenso desde `salida`. Muta SU copia de los puntos: es el estado de esta búsqueda, no del llamador. */
  const descender = (salida: ReadonlyMap<string, Punto>): ReadonlyMap<string, Punto> => {
    const puntos = new Map(salida)
    const mejorar = (nodo: Lugar): boolean => {
      if (!sobra()) return false
      const propias = tocan.get(nodo.id) ?? []
      const pruebas = candidatos(nodo, ordenados, puntos).map((otro) => {
        const tocadas = [...new Set([...propias, ...(tocan.get(otro.id) ?? [])])]
        const movidos = [nodo.id, otro.id]
        const antes = costo(tocadas, puntos, movidos)
        const [mio, suyo] = [puntos.get(nodo.id), puntos.get(otro.id)]
        if (!mio || !suyo) return { otro, ganancia: 0 }
        puntos.set(nodo.id, suyo)
        puntos.set(otro.id, mio)
        const despues = costo(tocadas, puntos, movidos)
        puntos.set(nodo.id, mio)
        puntos.set(otro.id, suyo)
        return { otro, ganancia: antes - despues }
      })
      const mejor = pruebas.reduce((a, b) => (b.ganancia > a.ganancia ? b : a), {
        otro: nodo,
        ganancia: MEJORA_MINIMA,
      })
      const [mio, suyo] = [puntos.get(nodo.id), puntos.get(mejor.otro.id)]
      if (mejor.otro === nodo || !mio || !suyo) return false
      puntos.set(nodo.id, suyo)
      puntos.set(mejor.otro.id, mio)
      return true
    }
    const pasada = (n: number): void => {
      const cambios = ordenados.filter((nodo) => mejorar(nodo)).length
      if (cambios > 0 && n < PASADAS_MAXIMAS) pasada(n + 1)
    }
    pasada(1)
    return puntos
  }

  /** Mueve nodos a lugares libres cercanos (no solo a los que ya había) si con eso se cruzan menos líneas. */
  const afinar = (salida: ReadonlyMap<string, Punto>): ReadonlyMap<string, Punto> => {
    const puntos = new Map(salida)
    const cabe = (nodo: Lugar, destino: Punto) =>
      (!limites ||
        (destino.x >= limites.minX + nodo.radio &&
          destino.x <= limites.maxX - nodo.radio &&
          destino.y >= limites.minY + nodo.radio &&
          destino.y <= limites.maxY - nodo.radio)) &&
      ordenados.every(
        (otro) =>
          otro.id === nodo.id ||
          distancia(destino, puntos.get(otro.id) ?? otro.punto) >=
            nodo.radio + otro.radio - TOLERANCIA_CHOQUE,
      )
    const mover = (nodo: Lugar): boolean => {
      if (!sobra()) return false
      const propias = tocan.get(nodo.id) ?? []
      const actual = puntos.get(nodo.id)
      if (!actual || propias.length === 0) return false
      const antes = costo(propias, puntos, [nodo.id])
      const pruebas = PASOS_EN_RADIOS.flatMap((paso) =>
        DIRECCIONES.map(([dx, dy]) => ({
          x: actual.x + dx * paso * nodo.radio,
          y: actual.y + dy * paso * nodo.radio,
        })),
      )
        .filter((destino) => cabe(nodo, destino))
        .map((destino) => {
          puntos.set(nodo.id, destino)
          const ganancia = antes - costo(propias, puntos, [nodo.id])
          puntos.set(nodo.id, actual)
          return { destino, ganancia }
        })
      const mejor = pruebas.reduce((a, b) => (b.ganancia > a.ganancia ? b : a), {
        destino: actual,
        ganancia: GANANCIA_MINIMA_AL_MOVER,
      })
      if (mejor.destino === actual) return false
      puntos.set(nodo.id, mejor.destino)
      return true
    }
    const pasada = (n: number): void => {
      const cambios = ordenados.filter((nodo) => mover(nodo)).length
      if (cambios > 0 && n < PASADAS_MAXIMAS) pasada(n + 1)
    }
    pasada(1)
    return puntos
  }

  const primero = descender(inicial)
  const mejor = Array.from({ length: REINTENTOS }, (_, i) => i + 1).reduce(
    (actual, semilla) => {
      if (!sobra()) return actual
      const candidato = descender(sacudir(actual.puntos, ordenados, semilla))
      const costoCandidato = costo(todas, candidato)
      return costoCandidato < actual.costo - MEJORA_MINIMA
        ? { puntos: candidato, costo: costoCandidato }
        : actual
    },
    { puntos: primero, costo: costo(todas, primero) },
  )
  /** Alterna mover a lugares libres y volver a intercambiar, mientras eso siga bajando el costo. */
  const alternar = (actual: Solucion, ronda: number): Solucion => {
    const puntos = descender(afinar(actual.puntos))
    const costoNuevo = costo(todas, puntos)
    return costoNuevo < actual.costo - MEJORA_MINIMA && ronda < RONDAS_MAXIMAS
      ? alternar({ puntos, costo: costoNuevo }, ronda + 1)
      : costoNuevo < actual.costo - MEJORA_MINIMA
        ? { puntos, costo: costoNuevo }
        : actual
  }
  return alternar(mejor, 1).puntos
}
