import { describe, expect, it } from 'vitest'
import { EstadoNodo, TipoConexion, TipoNodo, type Grafo, type Posicion } from './dominio'
import {
  huellaDelAcomodo,
  leerEvaluados,
  marcarEvaluados,
  VERSION_DEL_ACOMODO,
} from './acomodo-evaluado'
import { NIVEL_MAXIMO } from './niveles'

const nodo = (id: string) => ({ id, tipo: TipoNodo.TAREA, titulo: id, estado: EstadoNodo.ABIERTO })
const grafo: Grafo = {
  nodos: [nodo('a'), nodo('b'), { ...nodo('f'), fantasma: 'ThinkPad' }],
  conexiones: [
    { id: 'ab', origenId: 'a', destinoId: 'b', tipo: TipoConexion.DEPENDE_DE },
    { id: 'fa', origenId: 'f', destinoId: 'a', tipo: TipoConexion.DEPENDE_DE },
  ],
}
const propios = new Set(['a', 'b'])
const posiciones = new Map<string, Posicion>([
  ['a', { x: 1, y: 1.3, z: -3 }],
  ['b', { x: 2, y: 1.2, z: -2.5 }],
  ['f', { x: -2, y: 1.4, z: -2 }],
])

/** Un almacén en memoria con la forma del del navegador. */
const almacen = () => {
  const guardado = new Map<string, string>()
  return {
    getItem: (clave: string) => guardado.get(clave) ?? null,
    setItem: (clave: string, valor: string) => void guardado.set(clave, valor),
  }
}

describe('huellaDelAcomodo — la firma de lo que se acomodó', () => {
  const base = huellaDelAcomodo(grafo, posiciones, propios)

  it('lleva la versión del cálculo y el nivel más alto: sumar un nivel invalida lo ya evaluado', () => {
    expect(base.startsWith(`${VERSION_DEL_ACOMODO}.${NIVEL_MAXIMO}:`)).toBe(true)
  })

  it('es la misma para el mismo estado', () => {
    expect(huellaDelAcomodo(grafo, new Map(posiciones), new Set(['b', 'a']))).toBe(base)
  })

  it('cambia si un propio se mueve un centímetro', () => {
    const movido = new Map(posiciones).set('a', { x: 1.01, y: 1.3, z: -3 })
    expect(huellaDelAcomodo(grafo, movido, propios)).not.toBe(base)
  })

  it('no distingue diferencias menores a un milímetro (la API devuelve más decimales)', () => {
    const casi = new Map(posiciones).set('a', { x: 1.0000001, y: 1.3, z: -3.0000001 })
    expect(huellaDelAcomodo(grafo, casi, propios)).toBe(base)
  })

  it('no mira a los atenuados: ellos se vuelven a ubicar siempre', () => {
    const otroLugar = new Map(posiciones).set('f', { x: 9, y: 9, z: 9 })
    expect(huellaDelAcomodo(grafo, otroLugar, propios)).toBe(base)
  })

  it('cambia si cambian las líneas entre propios', () => {
    const sinLinea: Grafo = {
      ...grafo,
      conexiones: grafo.conexiones.filter(({ id }) => id !== 'ab'),
    }
    expect(huellaDelAcomodo(sinLinea, posiciones, propios)).not.toBe(base)
  })
})

describe('leerEvaluados y marcarEvaluados', () => {
  it('lo marcado se lee, sin repetir', () => {
    const a = almacen()
    marcarEvaluados(a, ['x', 'y'])
    marcarEvaluados(a, ['y', 'z'])
    expect(leerEvaluados(a)).toEqual(['x', 'y', 'z'])
  })

  it('recuerda solo los más recientes', () => {
    const a = almacen()
    const muchas = Array.from({ length: 100 }, (_, i) => `h${i}`)
    marcarEvaluados(a, muchas)
    const recordadas = leerEvaluados(a)
    expect(recordadas.length).toBeLessThan(100)
    expect(recordadas).toContain('h99')
    expect(recordadas).not.toContain('h0')
  })

  it('sin almacén o con uno que falla, no se rompe: solo se vuelve a evaluar', () => {
    expect(leerEvaluados(undefined)).toEqual([])
    expect(() => marcarEvaluados(undefined, ['x'])).not.toThrow()
    const roto = {
      getItem: () => {
        throw new Error('modo privado')
      },
      setItem: () => {
        throw new Error('modo privado')
      },
    }
    expect(leerEvaluados(roto)).toEqual([])
    expect(() => marcarEvaluados(roto, ['x'])).not.toThrow()
  })

  it('un valor guardado que no es una lista de textos se ignora', () => {
    const a = almacen()
    a.setItem('grafo-tareas.vr.acomodo-evaluado', '{"no":"es una lista"}')
    expect(leerEvaluados(a)).toEqual([])
  })
})
