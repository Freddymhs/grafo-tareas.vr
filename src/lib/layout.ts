// La pantalla curva (FASE 15, pedido de Freddy en el visor): el grafo rodea al usuario como una pantalla de 360° a
// la altura de los ojos, todo a la misma distancia, sin subir ni bajar. Lo conectado va delante y a los lados; lo que
// no tiene ninguna conexión va junto, en una grilla detrás. El acomodo se calcula en metros de la pantalla desenrollada
// y reserva para cada nodo la celda de su etiqueta (`CELDA`): las fuerzas acercan lo relacionado y el choque impide
// que un texto pise a otro («así es imposible de leer», 2026-10-17). La pertenencia a una rama tira poco: el color ya
// la dice, y con fuerza normal cada rama (≈80 tarjetas) amontonaba todo en un punto. Es solo geometría de presentación;
// se calcula UNA vez fuera del render (FASE 1, D4) y se persiste (C2).
import {
  forceCollide,
  forceLink,
  forceManyBody,
  forceSimulation,
  type FuerzaPropia,
  type NodoSimulacion,
} from 'd3-force-3d'
import {
  CELDA,
  CELDA_HU,
  LINEAS_MAXIMAS,
  LINEAS_MINIMAS,
  medidasEtiqueta,
  type Medidas,
} from './constants/etiquetas'
import { TipoConexion, TipoNodo, type Grafo, type Nodo, type Posicion } from './dominio'
import { costoDeNodo, desenredar, type Punto } from './desenredar'
import { hashUnitario } from './hash'
import { cajasDeZonas, cantidadDeZonas, detectarZonas } from './zonas'

const DIMENSIONES = 2
/** Debajo de esto el grafo se lee de un vistazo y las fuerzas bastan (Perfiles, 39 nodos, y Meta Quest, 12, se ven bien). */
export const NODOS_MINIMOS_PARA_ZONAS = 40
/** Lo que tira cada nodo hacia el centro de su zona, frente a ~1 de un enlace normal. */
const FUERZA_ZONA = 0.15
/** Cuánto del rectángulo de su zona ocupan los nodos al partir. */
const LLENADO_INICIAL_ZONA = 0.5
export const TICKS_LAYOUT = 400
/** Lo que una rama tira de sus tarjetas, frente a ~1 de un enlace normal. */
const FUERZA_RAMA = 0.02
/** Repulsión suave y de corto alcance: separa los grupos sin dispersarlos. */
const CARGA = -0.05
const ALCANCE_CARGA = 2
const VUELTAS_CHOQUE = 3
/** El centro de la banda: los ojos de Freddy sentado (26-10; antes 1,6, de pie, y se miraba hacia arriba). */
export const ALTURA_OJOS = 1.3
/** Distancia (m) de la pantalla al usuario (26-10: 3,4; con 3 la página no cabía en los 180° de adelante). Se calibra con `?radio=`. */
export const RADIO_PANORAMA = 3.4
/** Media altura (m) de la banda: de ALTURA_OJOS − ALTO_MEDIO a ALTURA_OJOS + ALTO_MEDIO. */
export const ALTO_MEDIO = 1.35
const GRADO = Math.PI / 180
/** Hueco entre lo conectado y las sueltas, a cada lado, para que se vean como dos zonas. */
const HUECO = 10 * GRADO
const ARCO_SUELTAS_MINIMO = 30 * GRADO
const ARCO_SUELTAS_MAXIMO = 120 * GRADO
export const VUELTA = 2 * Math.PI
/** Una página (una HU) usa la media pantalla de adelante; si no le alcanza, se ensancha hasta tres cuartos. */
const ABERTURA_PAGINA_MINIMA = Math.PI
const ABERTURA_PAGINA_MAXIMA = 1.5 * Math.PI
/** Qué parte de la pantalla ocupan las celdas: el resto es el aire que deja leer. */
const LLENADO = 0.6

/** Un punto de la pantalla: `angulo` 0 es el frente (−z), positivo hacia la derecha. */
export function enCilindro(angulo: number, altura: number, radio: number): Posicion {
  return { x: radio * Math.sin(angulo), y: altura, z: -radio * Math.cos(angulo) }
}

/** El ángulo de un punto en la pantalla, en (−π, π]: 0 al frente, ±π detrás. */
export function anguloDe({ x, z }: Posicion): number {
  return Math.atan2(x, -z)
}

function conConexion(grafo: Grafo): ReadonlySet<string> {
  return new Set(grafo.conexiones.flatMap(({ origenId, destinoId }) => [origenId, destinoId]))
}

export const radioDeCelda = (tipo: string | undefined, celda: Medidas) =>
  (tipo === TipoNodo.HISTORIA ? CELDA_HU.ancho : celda.ancho) / 2

/**
 * Lo conectado, enrollado en `arco` centrado en el ángulo `centro`. La simulación corre en la pantalla desenrollada: `x` en metros
 * a lo largo del arco y `y` en metros de altura × ASPECTO, para que la celda (ancha y baja) sea un círculo.
 */
function ubicarConectadas(
  grafo: Grafo,
  ids: ReadonlySet<string>,
  arco: number,
  radio: number,
  ticks: number,
  centro: number,
  celda: Medidas,
  conZonas: boolean,
): ReadonlyArray<readonly [string, Posicion]> {
  // Las celdas son anchas y bajas: la altura se estira por este factor y el choque se calcula con círculos.
  const aspecto = celda.ancho / celda.alto
  const tipoDe = new Map(grafo.nodos.map(({ id, tipo }) => [id, tipo]))
  const grado = new Map<string, number>()
  grafo.conexiones.forEach(({ origenId, destinoId }) => {
    grado.set(origenId, (grado.get(origenId) ?? 0) + 1)
    grado.set(destinoId, (grado.get(destinoId) ?? 0) + 1)
  })
  const mitadAncho = (arco * radio) / 2
  const mitadAlto = ALTO_MEDIO * aspecto
  // Las zonas (`zonas.ts`): en un grafo grande, lo que pertenece a lo mismo parte junto y se queda cerca.
  const zonas =
    conZonas && ids.size >= NODOS_MINIMOS_PARA_ZONAS
      ? detectarZonas([...ids], grafo.conexiones)
      : undefined
  const cajas =
    zonas && cantidadDeZonas(zonas) > 1
      ? cajasDeZonas(zonas, grafo.conexiones, {
          minX: -mitadAncho,
          maxX: mitadAncho,
          minY: -mitadAlto,
          maxY: mitadAlto,
        })
      : undefined
  const cajaDe = (id: string) => cajas?.get(zonas?.get(id) ?? -1)
  // d3 escribe x/y en estos objetos: son copias que nacen y mueren acá, el grafo de entrada no se toca. Arrancan
  // repartidas (fijo por id): por toda la pantalla, o dentro de la caja de su zona.
  const arranque = (id: string) => {
    const caja = cajaDe(id)
    const [u, v] = [2 * hashUnitario(id, 'u') - 1, 2 * hashUnitario(id, 'v') - 1]
    if (!caja) return { x: u * mitadAncho * 0.9, y: v * mitadAlto * 0.9 }
    const [medioAncho, medioAlto] = [(caja.maxX - caja.minX) / 2, (caja.maxY - caja.minY) / 2]
    return {
      x: (caja.minX + caja.maxX) / 2 + u * medioAncho * LLENADO_INICIAL_ZONA,
      y: (caja.minY + caja.maxY) / 2 + v * medioAlto * LLENADO_INICIAL_ZONA,
    }
  }
  const nodosSimulacion: NodoSimulacion[] = [...ids].map((id) => ({ id, ...arranque(id) }))
  const enlaces = grafo.conexiones.map(({ origenId, destinoId, tipo }) => ({
    source: origenId,
    target: destinoId,
    fuerza:
      tipo === TipoConexion.PERTENECE_A && tipoDe.get(destinoId) === TipoNodo.RAMA
        ? FUERZA_RAMA
        : 1 / Math.min(grado.get(origenId) ?? 1, grado.get(destinoId) ?? 1),
  }))
  const radioDe = ({ id }: NodoSimulacion) => radioDeCelda(tipoDe.get(id), celda)
  // Las paredes de la pantalla: ninguna celda sale del arco ni de la banda de los ojos. d3 mueve cada nodo DESPUÉS de
  // las fuerzas (x += vx), así que la pared recorta la velocidad, no la posición.
  const acotar = (valor: number, minimo: number, maximo: number) =>
    Math.min(maximo, Math.max(minimo, valor))
  const dentroDeLaPantalla: FuerzaPropia = () =>
    nodosSimulacion.forEach((nodo) => {
      const margen = radioDe(nodo)
      const { x = 0, y = 0, vx = 0, vy = 0 } = nodo
      nodo.vx = acotar(x + vx, -mitadAncho + margen, mitadAncho - margen) - x
      nodo.vy = acotar(y + vy, -mitadAlto + margen, mitadAlto - margen) - y
    })
  const haciaSuZona: FuerzaPropia = (alfa) =>
    nodosSimulacion.forEach((nodo) => {
      const caja = cajaDe(nodo.id)
      if (!caja) return
      const { x = 0, y = 0, vx = 0, vy = 0 } = nodo
      nodo.vx = vx + ((caja.minX + caja.maxX) / 2 - x) * FUERZA_ZONA * alfa
      nodo.vy = vy + ((caja.minY + caja.maxY) / 2 - y) * FUERZA_ZONA * alfa
    })
  forceSimulation(nodosSimulacion, DIMENSIONES)
    .force(
      'enlace',
      forceLink(enlaces)
        .id(({ id }) => id)
        .distance(celda.ancho)
        .strength((enlace) => ('fuerza' in enlace ? Number(enlace.fuerza) : 1)),
    )
    .force('carga', forceManyBody().strength(CARGA).distanceMax(ALCANCE_CARGA))
    .force('choque', forceCollide().radius(radioDe).iterations(VUELTAS_CHOQUE))
    .force('zona', haciaSuZona)
    .force('pantalla', dentroDeLaPantalla)
    .stop()
    .tick(ticks)
  // Las fuerzas no saben de cruces: después, que ninguna línea cruce a otra si se puede (`desenredar.ts`, 2026-12-10).
  const lugares = nodosSimulacion.map((nodo) => ({
    id: nodo.id,
    punto: { x: nodo.x ?? 0, y: nodo.y ?? 0 },
    radio: radioDe(nodo),
  }))
  const desenredadas = desenredar(lugares, grafo.conexiones, {
    minX: -mitadAncho,
    maxX: mitadAncho,
    minY: -mitadAlto,
    maxY: mitadAlto,
  })
  return lugares.map(({ id, punto }) => {
    const { x, y } = desenredadas.get(id) ?? punto
    const altura = ALTURA_OJOS + y / aspecto
    return [id, enCilindro(centro + x / radio, altura, radio)] as const
  })
}

/**
 * Las sueltas en una grilla centrada en `centro`, de la más antigua a la más reciente (FASE 15: «ordenarlas por fecha»),
 * y por título si comparten fecha o no la tienen: se leen como una lista.
 */
function ubicarSueltas(
  sueltas: readonly Nodo[],
  arco: number,
  radio: number,
  centro: number,
  celda: Medidas,
): ReadonlyArray<readonly [string, Posicion]> {
  const columnas = Math.max(1, Math.floor((arco * radio) / celda.ancho))
  const filas = Math.ceil(sueltas.length / columnas)
  const ordenadas = sueltas.toSorted(
    (a, b) =>
      (a.fecha ?? '').localeCompare(b.fecha ?? '') ||
      a.titulo.localeCompare(b.titulo) ||
      a.id.localeCompare(b.id),
  )
  return ordenadas.map(({ id }, i) => {
    const columna = i % columnas
    const fila = Math.floor(i / columnas)
    const angulo = centro - arco / 2 + (arco * (columna + 0.5)) / columnas
    const altura = ALTURA_OJOS + ALTO_MEDIO - (2 * ALTO_MEDIO * (fila + 0.5)) / filas
    return [id, enCilindro(angulo, altura, radio)] as const
  })
}

/** Cuánto ocupan las sueltas: lo que su grilla necesita, acotado (ni un hilo ni la mitad de la abertura). */
function arcoDeSueltas(
  sueltas: number,
  total: number,
  radio: number,
  abertura: number,
  celda: Medidas,
): number {
  if (sueltas === 0) return 0
  if (sueltas === total) return abertura - HUECO
  const filasEnLaBanda = Math.max(1, Math.floor((2 * ALTO_MEDIO) / celda.alto))
  const necesario = (Math.ceil(sueltas / filasEnLaBanda) * celda.ancho) / radio
  const maximo = Math.min(ARCO_SUELTAS_MAXIMO, abertura / 2)
  return Math.min(maximo, Math.max(ARCO_SUELTAS_MINIMO, necesario))
}

/** Cuánto espacio necesitan `nodos` celdas con aire (m²). */
const areaNecesaria = (nodos: number, celda: Medidas) =>
  (nodos * celda.ancho * celda.alto) / LLENADO

/**
 * Cuántas líneas lleva cada etiqueta en una página (FASE 15, «si hay espacio, que se muestre»): la mayor que cabe en su
 * pantalla. Una página llena se queda en 2; una con aire sube hasta 4. El acomodo y el dibujo usan el mismo número.
 */
export function lineasPara(nodos: number, radio: number, abertura: number): number {
  const disponible = abertura * radio * 2 * ALTO_MEDIO
  const candidatas = Array.from(
    { length: LINEAS_MAXIMAS - LINEAS_MINIMAS + 1 },
    (_, i) => LINEAS_MAXIMAS - i,
  )
  return (
    candidatas.find(
      (lineas) => areaNecesaria(nodos, medidasEtiqueta(lineas).celda) <= disponible,
    ) ?? LINEAS_MINIMAS
  )
}

/** Cuántos pares de textos de `lineas` líneas se pisan con estas posiciones (el ancho, como arco de la pantalla). */
export function textosQueSePisan(
  posiciones: readonly Posicion[],
  lineas: number,
  radio: number,
): number {
  const { texto } = medidasEtiqueta(lineas)
  const separados = (a: Posicion, b: Posicion) => {
    const diferencia = Math.abs(anguloDe(a) - anguloDe(b))
    const arco = Math.min(diferencia, VUELTA - diferencia) * radio
    return arco >= texto.ancho || Math.abs(a.y - b.y) >= texto.alto
  }
  return posiciones.reduce(
    (pares, a, i) => pares + posiciones.slice(i + 1).filter((b) => !separados(a, b)).length,
    0,
  )
}

/**
 * Las líneas que caben en una página YA acomodada: `lineasPara` mide el espacio, pero lo guardado se acomodó con las
 * líneas de ese día. Si la página perdió nodos (los descartes del 18-10), subía a 4 y pisaba etiquetas acomodadas para 2
 * (Freddy en el visor, HU 20379: «están apilados, no se alcanza a leer»). Sube mientras los pares nuevos que se pisan no
 * pasen de los que el acomodo mismo deja (el roce de esquinas del choque circular: hasta un 2 %).
 */
const PISADAS_TOLERABLES = 0.02

export function lineasQueCaben(
  guardadas: readonly Posicion[],
  porEspacio: number,
  radio: number,
): number {
  const permitidas =
    textosQueSePisan(guardadas, LINEAS_MINIMAS, radio) +
    Math.ceil(guardadas.length * PISADAS_TOLERABLES)
  const candidatas = Array.from({ length: porEspacio - LINEAS_MINIMAS }, (_, i) => porEspacio - i)
  return (
    candidatas.find((lineas) => textosQueSePisan(guardadas, lineas, radio) <= permitidas) ??
    LINEAS_MINIMAS
  )
}

/** La abertura de una página: lo que sus celdas necesitan con aire, entre 180° y 270°. */
export function aberturaPara(nodos: number, radio: number): number {
  const necesaria = areaNecesaria(nodos, CELDA) / (2 * ALTO_MEDIO) / radio
  return Math.min(ABERTURA_PAGINA_MAXIMA, Math.max(ABERTURA_PAGINA_MINIMA, necesaria))
}

/**
 * `abertura` 2π: el grafo entero alrededor, lo conectado al frente y las sueltas detrás. Menos (una página, FASE 15):
 * centrada al frente, lo conectado a la izquierda y las sueltas al extremo derecho.
 */
export function calcularLayout(
  grafo: Grafo,
  radio: number = RADIO_PANORAMA,
  abertura: number = VUELTA,
  lineas: number = LINEAS_MINIMAS,
  ticks: number = TICKS_LAYOUT,
  conZonas: boolean = true,
): ReadonlyMap<string, Posicion> {
  const { celda } = medidasEtiqueta(lineas)
  const conectadas = conConexion(grafo)
  const sueltas = grafo.nodos.filter(({ id }) => !conectadas.has(id))
  const vueltaCompleta = abertura >= VUELTA
  const arcoSueltas = arcoDeSueltas(sueltas.length, grafo.nodos.length, radio, abertura, celda)
  const huecosDeLaVuelta = sueltas.length > 0 ? 2 * HUECO : HUECO
  const huecosDeLaPagina = sueltas.length > 0 ? HUECO : 0
  const huecos = vueltaCompleta ? huecosDeLaVuelta : huecosDeLaPagina
  const arcoConectadas = abertura - arcoSueltas - huecos
  const centroConectadas = vueltaCompleta ? 0 : -abertura / 2 + arcoConectadas / 2
  const centroSueltas = vueltaCompleta ? Math.PI : abertura / 2 - arcoSueltas / 2
  const ubicadas =
    conectadas.size > 0
      ? ubicarConectadas(
          grafo,
          conectadas,
          arcoConectadas,
          radio,
          ticks,
          centroConectadas,
          celda,
          conZonas,
        )
      : []
  return new Map([...ubicadas, ...ubicarSueltas(sueltas, arcoSueltas, radio, centroSueltas, celda)])
}

/** Pocas vueltas: solo se acomoda lo que llega; lo demás ya está quieto. */
const TICKS_SEPARAR = 200
/** Lo que llega se queda cerca de sus vecinos, pero el choque manda. */
const FUERZA_HACIA_VECINOS = 0.3
/** A cuántas «distancias de contacto» del vecino se prueban lugares: pegado, y cada vez más lejos. */
export const ANILLOS = [1.1, 1.5, 2, 2.6, 3.4, 4.4, 5.6, 7, 9, 12]
const LUGARES_POR_ANILLO = 24
/** Dos celdas pueden rozarse esto (m) al elegir un lugar: el choque de d3 también deja roces. */
export const ROCE_PERMITIDO = 0.01
/** Una mudanza solo vale si baja el costo más que esto: menos es ruido de coma flotante. */
export const MEJORA_MINIMA_DE_LUGAR = 1e-9
/** Cuántas veces se revisa el lugar de cada nodo nuevo, ya con los demás nuevos puestos. */
const VUELTAS_DE_REVISION = 2

export const lugaresAlrededor = (centro: Punto, distancia: number): readonly Punto[] =>
  Array.from({ length: LUGARES_POR_ANILLO }, (_, i) => {
    const angulo = (VUELTA * i) / LUGARES_POR_ANILLO
    return {
      x: centro.x + distancia * Math.cos(angulo),
      y: centro.y + distancia * Math.sin(angulo),
    }
  })

/**
 * Lo que llega a una página ya acomodada —un nodo nuevo, o una invitada que vive en otra página (las hijas de una tarjeta
 * de «Sin HU», los nodos atenuados de otra pestaña)— parte de donde lo dejó `ubicarFaltantes` y se separa con el mismo
 * choque de celdas del acomodo, sin mover lo guardado (fijo en d3). Sin esto, quince hijas de una misma madre caían una
 * encima de otra. Después se REVISA mirando las líneas: cada nodo nuevo prueba lugares libres alrededor de sus vecinos y se
 * muda a uno solo si cuesta menos (`costoDeNodo`: cruces, celdas tapadas y largo). Nunca queda peor que tras el choque, y
 * una invitada con dos vecinos lejanos ya no cae en el medio de todo.
 */
export function separarNuevas(
  grafo: Grafo,
  fijas: ReadonlyMap<string, Posicion>,
  nuevas: ReadonlyMap<string, Posicion>,
  radio: number,
  lineas: number = LINEAS_MINIMAS,
): ReadonlyMap<string, Posicion> {
  if (nuevas.size === 0) return nuevas
  const { celda } = medidasEtiqueta(lineas)
  const aspecto = celda.ancho / celda.alto
  const mitadAlto = ALTO_MEDIO * aspecto
  const mitadAncho = Math.PI * radio
  const tipoDe = new Map(grafo.nodos.map(({ id, tipo }) => [id, tipo]))
  const aPantalla = (p: Posicion) => ({ x: anguloDe(p) * radio, y: (p.y - ALTURA_OJOS) * aspecto })
  // d3 escribe x/y en estos objetos: son copias. Lo guardado lleva fx/fy: no se mueve.
  const nodosSimulacion: NodoSimulacion[] = [
    ...[...fijas].map(([id, p]) => {
      const { x, y } = aPantalla(p)
      return { id, x, y, fx: x, fy: y }
    }),
    ...[...nuevas].map(([id, p]) => ({ id, ...aPantalla(p) })),
  ]
  const presentes = new Set(nodosSimulacion.map(({ id }) => id))
  const enlaces = grafo.conexiones
    .filter(({ origenId, destinoId }) => presentes.has(origenId) && presentes.has(destinoId))
    .map(({ origenId, destinoId }) => ({ source: origenId, target: destinoId }))
  const radioDe = ({ id }: NodoSimulacion) => radioDeCelda(tipoDe.get(id), celda)
  const enLaBanda: FuerzaPropia = () =>
    nodosSimulacion
      .filter(({ fx }) => fx === undefined)
      .forEach((nodo) => {
        const margen = radioDe(nodo)
        const { y = 0, vy = 0 } = nodo
        nodo.vy = Math.min(mitadAlto - margen, Math.max(-mitadAlto + margen, y + vy)) - y
      })
  forceSimulation(nodosSimulacion, DIMENSIONES)
    .force(
      'enlace',
      forceLink(enlaces)
        .id(({ id }) => id)
        .distance(celda.ancho)
        .strength(FUERZA_HACIA_VECINOS),
    )
    .force('choque', forceCollide().radius(radioDe).iterations(VUELTAS_CHOQUE))
    .force('banda', enLaBanda)
    .stop()
    .tick(TICKS_SEPARAR)

  const radios = new Map(grafo.nodos.map(({ id }) => [id, radioDe({ id })] as const))
  const vecinos = new Map<string, string[]>()
  grafo.conexiones.forEach(({ origenId, destinoId }) => {
    vecinos.set(origenId, [...(vecinos.get(origenId) ?? []), destinoId])
    vecinos.set(destinoId, [...(vecinos.get(destinoId) ?? []), origenId])
  })
  /** Dónde queda `id` si se muda al lugar libre más barato junto a sus vecinos; si ninguno mejora, donde está. */
  const revisarLugar = (id: string, puntos: ReadonlyMap<string, Punto>): Punto => {
    const actual = puntos.get(id)
    if (!actual) return { x: 0, y: 0 }
    const puestos = (vecinos.get(id) ?? []).flatMap((vecino) => {
      const punto = puntos.get(vecino)
      return punto ? [{ vecino, punto }] : []
    })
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
    const costoEn = (lugar: Punto) =>
      costoDeNodo(id, new Map(puntos).set(id, lugar), radios, grafo.conexiones)
    const candidatos = puestos
      .flatMap(({ vecino, punto }) =>
        ANILLOS.flatMap((anillo) =>
          lugaresAlrededor(punto, anillo * (mio + (radios.get(vecino) ?? 0))),
        ),
      )
      .filter(libre)
    return candidatos.reduce(
      (mejor, lugar) => {
        const costo = costoEn(lugar)
        return costo < mejor.costo - MEJORA_MINIMA_DE_LUGAR ? { lugar, costo } : mejor
      },
      { lugar: actual, costo: costoEn(actual) },
    ).lugar
  }
  const ids = [...nuevas.keys()].toSorted()
  const despuesDelChoque = new Map([
    ...[...fijas].map(([id, p]) => [id, aPantalla(p)] as const),
    ...nodosSimulacion
      .filter(({ id }) => nuevas.has(id))
      .map(({ id, x = 0, y = 0 }) => [id, { x, y }] as const),
  ])
  const revisados = Array.from({ length: VUELTAS_DE_REVISION }).reduce<ReadonlyMap<string, Punto>>(
    (puntos) => ids.reduce((acum, id) => new Map(acum).set(id, revisarLugar(id, acum)), puntos),
    despuesDelChoque,
  )
  return new Map(
    ids.map((id) => {
      const { x, y } = revisados.get(id) ?? { x: 0, y: 0 }
      return [id, enCilindro(x / radio, ALTURA_OJOS + y / aspecto, radio)] as const
    }),
  )
}
