// Los niveles de orden (Freddy, 2026-12-16): el acomodo se mejora «por porciones». Los niveles 1 a 3 ya existían escondidos
// (1 fuerzas de `layout.ts`, 2 zonas de `zonas.ts`, 3 reparar cruces de `reparar.ts`) y no se tocan. Cada nivel nuevo
// parte de lo que dejó el anterior y vive en su archivo: así se ve si el último hizo algo bueno o malo (`niveles.ts`).
import { medidasEtiqueta } from './constants/etiquetas'
import type { Punto } from './desenredar'
import type { Grafo, Posicion } from './dominio'
import { ALTO_MEDIO, ALTURA_OJOS, anguloDe, enCilindro, radioDeCelda } from './layout'

/** Lo que un nivel necesita saber de la página: solo los propios, y las líneas entre ellos. */
export interface ContextoDeNivel {
  readonly grafo: Grafo
  readonly radio: number
  readonly lineas: number
}

export interface Nivel {
  readonly numero: number
  readonly nombre: string
  /** Barato: ¿le queda algo por hacer a este nivel con estas posiciones? Decide si vale la pena mandar a acomodar. */
  readonly hayPendiente: (
    contexto: ContextoDeNivel,
    posiciones: ReadonlyMap<string, Posicion>,
  ) => boolean
  /** Las posiciones con lo que este nivel mejora. Solo muda a los propios y deja iguales (misma referencia) a los demás. */
  readonly aplicar: (
    contexto: ContextoDeNivel,
    posiciones: ReadonlyMap<string, Posicion>,
  ) => ReadonlyMap<string, Posicion>
}

/** La pantalla desenrollada, donde las celdas (anchas y bajas) son círculos: `x` a lo largo del arco, `y` ya estirada. */
export interface Lienzo {
  readonly mitadAlto: number
  readonly mitadAncho: number
  readonly radios: ReadonlyMap<string, number>
  readonly aPantalla: (posicion: Posicion) => Punto
  readonly aCilindro: (punto: Punto) => Posicion
}

export function lienzoDe(grafo: Grafo, radio: number, lineas: number): Lienzo {
  const { celda } = medidasEtiqueta(lineas)
  const aspecto = celda.ancho / celda.alto
  return {
    mitadAlto: ALTO_MEDIO * aspecto,
    mitadAncho: Math.PI * radio,
    radios: new Map(grafo.nodos.map(({ id, tipo }) => [id, radioDeCelda(tipo, celda)] as const)),
    aPantalla: (posicion) => ({
      x: anguloDe(posicion) * radio,
      y: (posicion.y - ALTURA_OJOS) * aspecto,
    }),
    aCilindro: ({ x, y }) => enCilindro(x / radio, ALTURA_OJOS + y / aspecto, radio),
  }
}
