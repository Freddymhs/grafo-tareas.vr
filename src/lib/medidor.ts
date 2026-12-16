// Dónde flota el contador de FPS: en el mundo, debajo de la banda del grafo y delante de donde mira la cabeza, sin
// subir ni bajar con la inclinación. Pegado a la cabeza (a -0,42 m del ojo) tapaba nodos cuando se miraba la parte
// baja del grafo: el contador seguía a la mirada y el grafo no (visto en el Quest, ThinkPad, 16-dic).
import type { Posicion } from './dominio'
import { ALTO_MEDIO, ALTURA_OJOS, RADIO_PANORAMA } from './layout'

/** Cuánto delante de la cabeza, en el suelo: un poco antes que la pantalla curva. */
export const DISTANCIA_DEL_MEDIDOR = RADIO_PANORAMA - 0.4
/** Cuánto por debajo del borde de abajo de la banda del grafo (m). */
export const SEPARACION_BAJO_LA_BANDA = 0.3
/** Cuánto a la izquierda de la mirada (m): fuera del centro, donde se mira el grafo. */
export const DESPLAZAMIENTO_A_LA_IZQUIERDA = 0.6
/** La altura del texto vista desde la cabeza: lo mismo que se veía a 0,8 m con letra de 2,5 cm. */
export const ALTO_ANGULAR_DEL_TEXTO = 0.025 / 0.8

const ADELANTE_SI_MIRA_ARRIBA_O_ABAJO = { x: 0, z: -1 }
const MINIMO_PARA_DIRECCION = 1e-6

export const ALTURA_DEL_MEDIDOR = ALTURA_OJOS - ALTO_MEDIO - SEPARACION_BAJO_LA_BANDA

/** `adelante` es hacia dónde mira la cabeza; solo cuenta su giro (x, z): mirar arriba o abajo no mueve el contador. */
export function lugarDelMedidor(
  cabeza: Posicion,
  adelante: { readonly x: number; readonly z: number },
): Posicion {
  const largo = Math.hypot(adelante.x, adelante.z)
  const { x: dx, z: dz } =
    largo < MINIMO_PARA_DIRECCION
      ? ADELANTE_SI_MIRA_ARRIBA_O_ABAJO
      : { x: adelante.x / largo, z: adelante.z / largo }
  // «a la izquierda» de (dx, dz) visto desde arriba es (dz, -dx)
  return {
    x: cabeza.x + dx * DISTANCIA_DEL_MEDIDOR + dz * DESPLAZAMIENTO_A_LA_IZQUIERDA,
    y: ALTURA_DEL_MEDIDOR,
    z: cabeza.z + dz * DISTANCIA_DEL_MEDIDOR - dx * DESPLAZAMIENTO_A_LA_IZQUIERDA,
  }
}

/** El tamaño de letra que, a la distancia del contador, se ve como siempre. */
export const TAMANO_DEL_TEXTO_DEL_MEDIDOR = DISTANCIA_DEL_MEDIDOR * ALTO_ANGULAR_DEL_TEXTO
