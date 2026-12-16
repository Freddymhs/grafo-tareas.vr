// Freddy (2026-12-16): «la aplicación de VR siempre abre la versión de producción… no hay posibilidad de mostrar otra
// cosa». El service worker (vite-plugin-pwa, autoUpdate) baja y activa el build nuevo en segundo plano, pero la página que
// ya cargó sigue con el JS viejo hasta recargarse: por eso el Quest enseñó el build anterior tras cerrar y reabrir la app.
// Cuando el service worker nuevo toma el control, la página se recarga sola; con una sesión VR abierta espera a que
// termine, para no sacarlo del visor.

export interface PuertasDeActualizacion {
  readonly servicio: Pick<ServiceWorkerContainer, 'controller' | 'addEventListener'> | undefined
  readonly recargar: () => void
  readonly hayVrAbierto: () => boolean
  readonly alTerminarVr: (accion: () => void) => void
}

export function recargarAlActualizar({
  servicio,
  recargar,
  hayVrAbierto,
  alTerminarVr,
}: PuertasDeActualizacion): void {
  if (!servicio) return
  // Sin controlador es la primera instalación: no hay versión vieja que reemplazar.
  const habiaVersionVieja = servicio.controller !== null
  if (!habiaVersionVieja) return
  servicio.addEventListener('controllerchange', () => {
    if (hayVrAbierto()) alTerminarVr(recargar)
    else recargar()
  })
}
