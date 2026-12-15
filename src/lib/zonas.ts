// Las zonas (2026-12-15, pedido de Freddy: «agrupar por zonas»): en un grafo grande, lo que pertenece a lo mismo va
// junto y las zonas vecinas, una al lado de otra. Es lo que hace una ciudad con sus barrios: pocas calles largas entre
// zonas y muchas cortas dentro. Solo geometría de presentación: no mira tipos ni nombres, solo las conexiones, así que
// vale para cualquier nodo que llegue desde la API, la web o la VR. Sin azar: el mismo grafo da las mismas zonas.
import { TipoConexion, type Conexion } from './dominio'

/** El número de zona de cada nodo (0 es la más grande). */
export type Zonas = ReadonlyMap<string, number>

export interface Caja {
  readonly minX: number
  readonly maxX: number
  readonly minY: number
  readonly maxY: number
}

/** Pertenecer a algo une mucho más que depender de algo: una familia y sus hijos son una zona; las dependencias cruzan (medido: con 1 o 2 se mezclaban familias). */
const PESO_PERTENENCIA = 4
const PESO_OTRA_CONEXION = 1
const PASADAS_MAXIMAS = 20
const EMPATE = 1e-9
/** Una zona de menos nodos que esto se une a la vecina con la que más se conecta: un barrio de dos casas no es un barrio. */
export const TAMANO_MINIMO_DE_ZONA = 3

type Vecinos = ReadonlyMap<string, ReadonlyMap<string, number>>

const pesoDe = (tipo: string) =>
  tipo === TipoConexion.PERTENECE_A ? PESO_PERTENENCIA : PESO_OTRA_CONEXION

function armarVecinos(ids: readonly string[], conexiones: readonly Conexion[]): Vecinos {
  const presentes = new Set(ids)
  const vecinos = new Map<string, Map<string, number>>(ids.map((id) => [id, new Map()]))
  const sumar = (de: string, a: string, peso: number) => {
    const fila = vecinos.get(de)
    fila?.set(a, (fila.get(a) ?? 0) + peso)
  }
  conexiones
    .filter(({ origenId, destinoId }) => origenId !== destinoId)
    .filter(({ origenId, destinoId }) => presentes.has(origenId) && presentes.has(destinoId))
    .forEach(({ origenId, destinoId, tipo }) => {
      sumar(origenId, destinoId, pesoDe(tipo))
      sumar(destinoId, origenId, pesoDe(tipo))
    })
  return vecinos
}

const sumaDe = (valores: Iterable<number>) =>
  [...valores].reduce((total, valor) => total + valor, 0)

/**
 * Modularidad, la fase de mover nodos (Louvain): cada nodo parte en su propia zona y pasa a la de sus vecinos si así
 * hay más conexiones dentro de las zonas de las que habría al azar. Se repite hasta que nadie se mueve.
 */
function agruparPorModularidad(ids: readonly string[], vecinos: Vecinos): Map<string, number> {
  const fuerza = new Map(ids.map((id) => [id, sumaDe(vecinos.get(id)?.values() ?? [])]))
  const dosM = sumaDe(fuerza.values())
  const zonaDe = new Map(ids.map((id, i) => [id, i]))
  const total = new Map(ids.map((id, i) => [i, fuerza.get(id) ?? 0]))
  if (dosM === 0) return zonaDe

  const mover = (id: string): boolean => {
    const k = fuerza.get(id) ?? 0
    const actual = zonaDe.get(id) ?? 0
    const hacia = new Map<number, number>()
    vecinos.get(id)?.forEach((peso, otro) => {
      const zona = zonaDe.get(otro) ?? 0
      hacia.set(zona, (hacia.get(zona) ?? 0) + peso)
    })
    total.set(actual, (total.get(actual) ?? 0) - k)
    const ganancia = (zona: number) => (hacia.get(zona) ?? 0) - ((total.get(zona) ?? 0) * k) / dosM
    const mejor = [...hacia.keys()]
      .filter((zona) => zona !== actual)
      .reduce(
        (elegida, zona) => {
          const g = ganancia(zona)
          const gana = g > elegida.ganancia + EMPATE
          const empata = Math.abs(g - elegida.ganancia) <= EMPATE && zona < elegida.zona
          return gana || empata ? { zona, ganancia: g } : elegida
        },
        { zona: actual, ganancia: ganancia(actual) + EMPATE },
      )
    zonaDe.set(id, mejor.zona)
    total.set(mejor.zona, (total.get(mejor.zona) ?? 0) + k)
    return mejor.zona !== actual
  }
  const repetir = (pasada: number): void => {
    const huboMovimientos = ids.map(mover).includes(true)
    if (huboMovimientos && pasada < PASADAS_MAXIMAS) repetir(pasada + 1)
  }
  repetir(1)
  return zonaDe
}

/** Une cada zona chica con la vecina a la que más la liga, de la más chica a la más grande. Una sin vecinas se queda. */
function unirChicas(zonaDe: Map<string, number>, vecinos: Vecinos): Map<string, number> {
  const tamanos = () => {
    const cuenta = new Map<number, number>()
    zonaDe.forEach((zona) => cuenta.set(zona, (cuenta.get(zona) ?? 0) + 1))
    return cuenta
  }
  const chicas = [...tamanos()]
    .filter(([, n]) => n < TAMANO_MINIMO_DE_ZONA)
    .toSorted((a, b) => a[1] - b[1] || a[0] - b[0])
    .map(([zona]) => zona)
  chicas.forEach((zona) => {
    const miembros = [...zonaDe].filter(([, z]) => z === zona).map(([id]) => id)
    if (miembros.length === 0 || miembros.length >= TAMANO_MINIMO_DE_ZONA) return
    const ligas = new Map<number, number>()
    miembros.forEach((id) =>
      vecinos.get(id)?.forEach((peso, otro) => {
        const z = zonaDe.get(otro) ?? zona
        if (z !== zona) ligas.set(z, (ligas.get(z) ?? 0) + peso)
      }),
    )
    const [destino] = [...ligas].toSorted((a, b) => b[1] - a[1] || a[0] - b[0])[0] ?? []
    if (destino !== undefined) miembros.forEach((id) => zonaDe.set(id, destino))
  })
  return zonaDe
}

/** Numera las zonas de la más grande a la más chica (a igual tamaño, por el menor id): siempre el mismo orden. */
function renumerar(zonaDe: ReadonlyMap<string, number>): Zonas {
  const miembros = new Map<number, string[]>()
  zonaDe.forEach((zona, id) => miembros.set(zona, [...(miembros.get(zona) ?? []), id]))
  const ordenadas = [...miembros.values()].toSorted(
    (a, b) => b.length - a.length || a.toSorted()[0].localeCompare(b.toSorted()[0]),
  )
  return new Map(ordenadas.flatMap((ids, numero) => ids.map((id) => [id, numero] as const)))
}

/** Las zonas de `ids` según sus conexiones. */
export function detectarZonas(ids: readonly string[], conexiones: readonly Conexion[]): Zonas {
  const ordenados = ids.toSorted()
  const vecinos = armarVecinos(ordenados, conexiones)
  return renumerar(unirChicas(agruparPorModularidad(ordenados, vecinos), vecinos))
}

export const cantidadDeZonas = (zonas: Zonas) => new Set(zonas.values()).size

/** Cuánto se ligan dos zonas distintas: la suma de sus conexiones entre sí. */
function afinidades(zonas: Zonas, conexiones: readonly Conexion[]): Map<string, number> {
  const mapa = new Map<string, number>()
  conexiones.forEach(({ origenId, destinoId, tipo }) => {
    const a = zonas.get(origenId)
    const b = zonas.get(destinoId)
    if (a === undefined || b === undefined || a === b) return
    const clave = a < b ? `${a}|${b}` : `${b}|${a}`
    mapa.set(clave, (mapa.get(clave) ?? 0) + pesoDe(tipo))
  })
  return mapa
}

const afinidadEntre = (mapa: ReadonlyMap<string, number>, a: number, b: number) =>
  mapa.get(a < b ? `${a}|${b}` : `${b}|${a}`) ?? 0

/** Las zonas en fila: empieza por la más ligada a las demás y sigue con la que más se liga a la última puesta. */
function cadenaDeZonas(
  numeros: readonly number[],
  tamanos: ReadonlyMap<number, number>,
  afinidad: ReadonlyMap<string, number>,
) {
  const ligaTotal = (zona: number) =>
    sumaDe(numeros.map((otra) => afinidadEntre(afinidad, zona, otra)))
  const mejorDe = (candidatas: readonly number[], puntaje: (zona: number) => readonly number[]) =>
    candidatas.toSorted((a, b) => {
      const [pa, pb] = [puntaje(a), puntaje(b)]
      const diferencia = pa.map((valor, i) => pb[i] - valor).find((d) => d !== 0)
      return diferencia ?? a - b
    })[0]
  const primera = mejorDe(numeros, (zona) => [ligaTotal(zona), tamanos.get(zona) ?? 0])
  return numeros.slice(1).reduce<number[]>(
    (puestas) => {
      const ultima = puestas[puestas.length - 1]
      const faltan = numeros.filter((zona) => !puestas.includes(zona))
      const siguiente = mejorDe(faltan, (zona) => [
        afinidadEntre(afinidad, zona, ultima),
        sumaDe(puestas.map((puesta) => afinidadEntre(afinidad, zona, puesta))),
        tamanos.get(zona) ?? 0,
      ])
      return [...puestas, siguiente]
    },
    [primera],
  )
}

/** Cuántas veces se prueba intercambiar zonas de lugar: cada pasada revisa todos los pares. */
const PASADAS_DE_ORDEN = 12

/** Las cajas de una cadena de zonas, en filas: la de abajo se recorre al revés para que la última de una fila quede junto a la primera de la siguiente. */
function colocarCadena(
  cadena: readonly number[],
  tamanos: ReadonlyMap<number, number>,
  caja: Caja,
): ReadonlyMap<number, Caja> {
  const ancho = caja.maxX - caja.minX
  const alto = caja.maxY - caja.minY
  const total = sumaDe(tamanos.values())
  const filasDeseadas = Math.max(
    1,
    Math.min(cadena.length, Math.round(Math.sqrt((cadena.length * alto) / ancho))),
  )
  const acumulado = cadena.map(
    (zona, i) =>
      sumaDe(cadena.slice(0, i).map((z) => tamanos.get(z) ?? 0)) + (tamanos.get(zona) ?? 0) / 2,
  )
  const filaDe = cadena.map((_, i) =>
    Math.min(filasDeseadas - 1, Math.floor((acumulado[i] / total) * filasDeseadas)),
  )
  const filas = [...new Set(filaDe)]
    .toSorted((a, b) => a - b)
    .map((fila) => cadena.filter((_, i) => filaDe[i] === fila))
  const pesoDeFila = filas.map((fila) => sumaDe(fila.map((z) => tamanos.get(z) ?? 0)))
  return new Map(
    filas.flatMap((fila, indice) => {
      const arribaDelTodo = caja.maxY - (sumaDe(pesoDeFila.slice(0, indice)) / total) * alto
      const abajoDelTodo = arribaDelTodo - (pesoDeFila[indice] / total) * alto
      const enOrden = indice % 2 === 0 ? fila : fila.toReversed()
      return enOrden.map((zona, columna) => {
        const antes = sumaDe(enOrden.slice(0, columna).map((z) => tamanos.get(z) ?? 0))
        const minX = caja.minX + (antes / pesoDeFila[indice]) * ancho
        const maxX = minX + ((tamanos.get(zona) ?? 0) / pesoDeFila[indice]) * ancho
        return [zona, { minX, maxX, minY: abajoDelTodo, maxY: arribaDelTodo }] as const
      })
    }),
  )
}

/** Lo que cuestan las conexiones entre zonas con esta colocación: cada una, por la distancia entre los centros de sus cajas. */
function costoDeColocacion(
  cajas: ReadonlyMap<number, Caja>,
  afinidad: ReadonlyMap<string, number>,
): number {
  const centro = ({ minX, maxX, minY, maxY }: Caja) => ({
    x: (minX + maxX) / 2,
    y: (minY + maxY) / 2,
  })
  return sumaDe(
    [...afinidad].map(([clave, peso]) => {
      const [a, b] = clave.split('|').map(Number)
      const [ca, cb] = [cajas.get(a), cajas.get(b)]
      if (!ca || !cb) return 0
      const [pa, pb] = [centro(ca), centro(cb)]
      return peso * Math.hypot(pa.x - pb.x, pa.y - pb.y)
    }),
  )
}

/**
 * Intercambia zonas de lugar mientras eso acorte las conexiones entre zonas: la cadena voraz de arriba deja al principio
 * lo ligado junto, pero no ve las ligas con zonas que se pusieron después.
 */
function mejorarOrden(
  cadena: readonly number[],
  tamanos: ReadonlyMap<number, number>,
  afinidad: ReadonlyMap<string, number>,
  caja: Caja,
): readonly number[] {
  const costo = (orden: readonly number[]) =>
    costoDeColocacion(colocarCadena(orden, tamanos, caja), afinidad)
  const intercambiar = (orden: readonly number[], i: number, j: number) =>
    orden.map((zona, k) => (k === i ? orden[j] : k === j ? orden[i] : zona))
  const pasada = (orden: readonly number[], numero: number): readonly number[] => {
    const pares = orden.flatMap((_, i) =>
      orden.slice(i + 1).map((__, k) => [i, i + 1 + k] as const),
    )
    const mejor = pares.reduce(
      (elegida, [i, j]) => {
        const candidata = intercambiar(orden, i, j)
        const c = costo(candidata)
        return c < elegida.costo - EMPATE ? { orden: candidata, costo: c } : elegida
      },
      { orden, costo: costo(orden) },
    )
    return mejor.orden !== orden && numero < PASADAS_DE_ORDEN
      ? pasada(mejor.orden, numero + 1)
      : mejor.orden
  }
  return pasada(cadena, 1)
}

/**
 * Le da a cada zona un rectángulo de `caja`, en proporción a sus nodos: en filas, con las zonas más ligadas entre sí lo
 * más cerca posible.
 */
export function cajasDeZonas(
  zonas: Zonas,
  conexiones: readonly Conexion[],
  caja: Caja,
): ReadonlyMap<number, Caja> {
  const tamanos = new Map<number, number>()
  zonas.forEach((zona) => tamanos.set(zona, (tamanos.get(zona) ?? 0) + 1))
  const afinidad = afinidades(zonas, conexiones)
  const numeros = [...tamanos.keys()].toSorted((a, b) => a - b)
  const inicial = cadenaDeZonas(numeros, tamanos, afinidad)
  return colocarCadena(mejorarOrden(inicial, tamanos, afinidad, caja), tamanos, caja)
}
