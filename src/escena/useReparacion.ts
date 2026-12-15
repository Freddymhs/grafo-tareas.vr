import { useEffect, useState } from 'react'
import type { Posicion } from '../lib/dominio'
import type { PedidoReparacion, RespuestaReparacion } from '../lib/reparar.worker'
import { registrarError } from '../lib/registro'

interface Resultado {
  readonly pedido: PedidoReparacion
  /** `null` si el Worker falló: el mapa sigue con las posiciones sin reparar, que se ven igual. */
  readonly posiciones: ReadonlyMap<string, Posicion> | null
}

export interface Reparacion {
  /** `true` mientras el Worker trabaja; sin pedido no hay nada que esperar. */
  readonly pendiente: boolean
  readonly posiciones: ReadonlyMap<string, Posicion> | null
}

const SIN_PEDIDO: Reparacion = { pendiente: false, posiciones: null }
const EN_CURSO: Reparacion = { pendiente: true, posiciones: null }

/**
 * Repara en un Worker los cruces entre líneas propias de un mapa ya acomodado (`repararYReubicar`). Con `null` no hace
 * nada; con un pedido, `pendiente` es `true` hasta que el Worker responde (o falla: ahí `posiciones` queda `null`).
 */
export function useReparacion(pedido: PedidoReparacion | null): Reparacion {
  const [resultado, setResultado] = useState<Resultado | null>(null)

  useEffect(() => {
    if (!pedido) return
    const worker = new Worker(new URL('../lib/reparar.worker.ts', import.meta.url), {
      type: 'module',
    })
    worker.onmessage = ({ data }: MessageEvent<RespuestaReparacion>) =>
      setResultado({ pedido, posiciones: new Map(data) })
    worker.onerror = (evento: ErrorEvent) => {
      registrarError('reparar los cruces en el Worker', evento.error ?? evento.message)
      setResultado({ pedido, posiciones: null })
    }
    worker.postMessage(pedido)
    return () => worker.terminate()
  }, [pedido])

  if (!pedido) return SIN_PEDIDO
  if (!resultado || resultado.pedido !== pedido) return EN_CURSO
  return { pendiente: false, posiciones: resultado.posiciones }
}
