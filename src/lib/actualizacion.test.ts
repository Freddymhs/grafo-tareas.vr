import { describe, expect, it, vi } from 'vitest'
import { recargarAlActualizar } from './actualizacion'

/** Un contenedor de service workers de mentira: guarda los oyentes y deja disparar «controllerchange». */
function contenedor(controller: unknown) {
  const oyentes: Array<() => void> = []
  return {
    servicio: {
      controller,
      addEventListener: (_evento: string, oyente: () => void) => {
        oyentes.push(oyente)
      },
    } as unknown as ServiceWorkerContainer,
    cambiarVersion: () => oyentes.forEach((oyente) => oyente()),
    oyentes,
  }
}

const SIN_VR = () => false
const NUNCA_TERMINA = vi.fn()

describe('recargarAlActualizar', () => {
  it('sin service worker (jsdom, navegador viejo) no hace nada', () => {
    const recargar = vi.fn()
    expect(() =>
      recargarAlActualizar({
        servicio: undefined,
        recargar,
        hayVrAbierto: SIN_VR,
        alTerminarVr: NUNCA_TERMINA,
      }),
    ).not.toThrow()
    expect(recargar).not.toHaveBeenCalled()
  })

  it('la primera instalación no recarga: no había versión vieja que reemplazar', () => {
    const { servicio, cambiarVersion } = contenedor(null)
    const recargar = vi.fn()
    recargarAlActualizar({ servicio, recargar, hayVrAbierto: SIN_VR, alTerminarVr: NUNCA_TERMINA })
    cambiarVersion()
    expect(recargar).not.toHaveBeenCalled()
  })

  it('si ya había una versión y llega otra, se recarga sola', () => {
    const { servicio, cambiarVersion } = contenedor({})
    const recargar = vi.fn()
    recargarAlActualizar({ servicio, recargar, hayVrAbierto: SIN_VR, alTerminarVr: NUNCA_TERMINA })
    cambiarVersion()
    expect(recargar).toHaveBeenCalledTimes(1)
  })

  it('con una sesión VR abierta espera a que termine: no lo saca del visor', () => {
    const { servicio, cambiarVersion } = contenedor({})
    const recargar = vi.fn()
    const alTerminarVr = vi.fn()
    recargarAlActualizar({ servicio, recargar, hayVrAbierto: () => true, alTerminarVr })
    cambiarVersion()
    expect(recargar).not.toHaveBeenCalled()
    expect(alTerminarVr).toHaveBeenCalledTimes(1)
    const [accion] = alTerminarVr.mock.calls[0] as [() => void]
    accion()
    expect(recargar).toHaveBeenCalledTimes(1)
  })
})
