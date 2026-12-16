// Qué estados de una página ya se probaron para reacomodarla con zonas (2026-12-15). Probarlo cuesta segundos en el visor,
// y el resultado es el mismo mientras el estado sea el mismo: se recuerda en el navegador para no repetirlo en cada carga.
// Es una comodidad de este visor, no un dato del grafo: si el navegador no deja guardar, simplemente se prueba otra vez.
import type { Grafo, Posicion } from './dominio'
import { NIVEL_MAXIMO } from './niveles'
import { registrarError } from './registro'

const CLAVE = 'grafo-tareas.vr.acomodo-evaluado'
/**
 * Subirlo cuando cambie el cálculo de un nivel que ya existe: lo evaluado con el anterior ya no vale. Sumar un nivel nuevo
 * no hace falta: la huella lleva `NIVEL_MAXIMO` y lo evaluado antes deja de coincidir solo (el 2026-12-16 el nivel 5 no corrió
 * en el Quest porque Perfiles ya figuraba evaluada con los cuatro anteriores).
 */
export const VERSION_DEL_ACOMODO = 3
/** Cuántos estados se recuerdan: los más recientes (cada pestaña deja uno o dos). */
const MAXIMO_RECORDADOS = 60
/** Las posiciones entran a la huella al milímetro: la API las devuelve con más decimales de los que se ven. */
const MILIMETROS = 1000

const hashDeTexto = (texto: string) =>
  [...texto]
    .reduce((hash, letra) => Math.imul(hash ^ letra.charCodeAt(0), 16777619) >>> 0, 2166136261)
    .toString(36)

/** Una firma de lo que se acomodó: los propios con su lugar y las líneas entre ellos, más la versión del cálculo. */
export function huellaDelAcomodo(
  grafo: Grafo,
  posiciones: ReadonlyMap<string, Posicion>,
  propios: ReadonlySet<string>,
): string {
  const milimetro = (valor: number) => Math.round(valor * MILIMETROS)
  const nodos = [...propios].toSorted().map((id) => {
    const p = posiciones.get(id)
    return p ? `${id}:${milimetro(p.x)},${milimetro(p.y)},${milimetro(p.z)}` : id
  })
  const lineas = grafo.conexiones
    .filter(({ origenId, destinoId }) => propios.has(origenId) && propios.has(destinoId))
    .map(({ origenId, destinoId }) => `${origenId}>${destinoId}`)
    .toSorted()
  return `${VERSION_DEL_ACOMODO}.${NIVEL_MAXIMO}:${hashDeTexto([...nodos, '|', ...lineas].join(';'))}`
}

/** El navegador del visor, o `undefined` si no deja guardar (modo privado). */
export function almacenDelNavegador(): Storage | undefined {
  try {
    return globalThis.localStorage
  } catch (error) {
    registrarError('abrir el almacén del navegador', error)
    return undefined
  }
}

export function leerEvaluados(almacen: Pick<Storage, 'getItem'> | undefined): readonly string[] {
  if (!almacen) return []
  try {
    const guardado = almacen.getItem(CLAVE)
    const valor: unknown = guardado === null ? [] : JSON.parse(guardado)
    return Array.isArray(valor)
      ? valor.filter((huella): huella is string => typeof huella === 'string')
      : []
  } catch (error) {
    registrarError('leer los acomodos evaluados', error)
    return []
  }
}

export function marcarEvaluados(
  almacen: Pick<Storage, 'getItem' | 'setItem'> | undefined,
  huellas: readonly string[],
): void {
  if (!almacen) return
  try {
    const recordados = [...new Set([...leerEvaluados(almacen), ...huellas])].slice(
      -MAXIMO_RECORDADOS,
    )
    almacen.setItem(CLAVE, JSON.stringify(recordados))
  } catch (error) {
    registrarError('guardar los acomodos evaluados', error)
  }
}
