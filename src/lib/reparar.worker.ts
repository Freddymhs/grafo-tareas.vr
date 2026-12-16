// La reparación de cruces en un Web Worker: en un mapa grande tarda cientos de ms en el PC, y el visor es más lento.
// Igual que el layout (FASE 1, D4): fuera del hilo principal la escena no se congela.

import type { Grafo, Posicion } from './dominio'
import { repararYReubicar } from './reparar'

export type PosicionesPlanas = ReadonlyArray<readonly [string, Posicion]>

export interface PedidoReparacion {
  readonly grafo: Grafo
  readonly posiciones: PosicionesPlanas
  /** Los ids de los nodos de la página (no los atenuados de otra pestaña). */
  readonly propios: readonly string[]
  readonly radio: number
  readonly abertura: number
  readonly lineas: number
  /** Probar también el acomodo con zonas y quedarse con el más barato (solo si aún no se evaluó este estado). */
  readonly reacomodar: boolean
  /** Hasta qué nivel de orden se acomoda (`niveles.ts`): 3 es solo reparar cruces. */
  readonly hastaNivel: number
}

export type RespuestaReparacion = PosicionesPlanas

self.onmessage = ({ data }: MessageEvent<PedidoReparacion>) => {
  const respuesta: RespuestaReparacion = [
    ...repararYReubicar(
      data.grafo,
      new Map(data.posiciones),
      new Set(data.propios),
      data.radio,
      data.abertura,
      data.lineas,
      data.reacomodar,
      data.hastaNivel,
    ),
  ]
  self.postMessage(respuesta)
}
