import { describe, expect, it } from 'vitest'
import { medidasEtiqueta } from './constants/etiquetas'
import { contarCruces } from './desenredar'
import { EstadoNodo, TipoConexion, TipoNodo, type Grafo, type Posicion } from './dominio'
import { ALTURA_OJOS, RADIO_PANORAMA, anguloDe, enCilindro } from './layout'
import { aberturaPara } from './layout'
import { NIVEL_REPARAR } from './niveles'
import {
  costoDelAcomodo,
  hayCrucesPropios,
  nodosMovidos,
  repararCrucesPropios,
  repararYReubicar,
} from './reparar'

const LINEAS = 2
const { celda } = medidasEtiqueta(LINEAS)
const aspecto = celda.ancho / celda.alto
const tarea = (id: string) => ({ id, tipo: TipoNodo.TAREA, titulo: id, estado: EstadoNodo.ABIERTO })
const enlace = (origenId: string, destinoId: string) => ({
  id: `${origenId}-${destinoId}`,
  origenId,
  destinoId,
  tipo: TipoConexion.DEPENDE_DE,
})
/** Un punto de la pantalla desenrollada: `u` metros a lo largo del arco, `v` de altura ya estirada. */
const enPantalla = (u: number, v: number) =>
  enCilindro(u / RADIO_PANORAMA, ALTURA_OJOS + v / aspecto, RADIO_PANORAMA)
const aPlano = (p: Posicion) => ({
  x: anguloDe(p) * RADIO_PANORAMA,
  y: (p.y - ALTURA_OJOS) * aspecto,
})
const crucesEntre = (
  grafo: Grafo,
  posiciones: ReadonlyMap<string, Posicion>,
  ids: ReadonlySet<string>,
) =>
  contarCruces(
    new Map([...posiciones].map(([id, p]) => [id, aPlano(p)])),
    grafo.conexiones.filter(({ origenId, destinoId }) => ids.has(origenId) && ids.has(destinoId)),
  )

describe('repararCrucesPropios — ninguna línea propia cruza a otra', () => {
  // «hoja» cuelga de «centro» por una línea horizontal; la cadena a—b pasa vertical justo entre los dos.
  const grafo: Grafo = {
    nodos: ['centro', 'hoja', 'a', 'b'].map(tarea),
    conexiones: [enlace('centro', 'hoja'), enlace('a', 'b'), enlace('centro', 'a')],
  }
  const propios = new Set(['centro', 'hoja', 'a', 'b'])
  const cruzado = new Map([
    ['centro', enPantalla(0, 0)],
    ['hoja', enPantalla(-1.4, 0.05)],
    ['a', enPantalla(-0.7, 0.9)],
    ['b', enPantalla(-0.7, -0.9)],
  ])

  it('el punto de partida sí tiene el cruce', () => {
    expect(crucesEntre(grafo, cruzado, propios)).toBe(1)
  })

  it('lo quita mudando un nodo, sin que se lo digan', () => {
    const reparado = repararCrucesPropios(grafo, cruzado, propios, RADIO_PANORAMA, LINEAS)
    expect(crucesEntre(grafo, reparado, propios)).toBe(0)
  })

  it('muda un nodo con una sola conexión y deja quietos a los que sostienen varias', () => {
    const reparado = repararCrucesPropios(grafo, cruzado, propios, RADIO_PANORAMA, LINEAS)
    const movidos = [...reparado].filter(([id, p]) => p !== cruzado.get(id)).map(([id]) => id)
    expect(movidos).toHaveLength(1)
    expect(['hoja', 'b']).toContain(movidos[0])
  })

  it('lo que ya no se cruza no se toca', () => {
    const limpio = new Map([...cruzado, ['hoja', enPantalla(1.4, 0.05)]])
    const reparado = repararCrucesPropios(grafo, limpio, propios, RADIO_PANORAMA, LINEAS)
    expect([...reparado]).toEqual([...limpio])
  })

  it('nunca mueve a un atenuado, y un cruce con su línea no se toca', () => {
    const conAtenuado: Grafo = {
      nodos: [...grafo.nodos, tarea('otra')],
      conexiones: [...grafo.conexiones, enlace('otra', 'centro')],
    }
    const posiciones = new Map([...cruzado, ['otra', enPantalla(-2.4, 0.4)]])
    const reparado = repararCrucesPropios(conAtenuado, posiciones, propios, RADIO_PANORAMA, LINEAS)
    expect(reparado.get('otra')).toBe(posiciones.get('otra'))
  })

  it('un cruce solo entre una línea propia y la de un atenuado no es de este paso', () => {
    const soloAtenuado: Grafo = {
      nodos: ['centro', 'hoja', 'x', 'y'].map(tarea),
      conexiones: [enlace('centro', 'hoja'), enlace('x', 'y')],
    }
    const posiciones = new Map([
      ['centro', enPantalla(0, 0)],
      ['hoja', enPantalla(-1.4, 0.05)],
      ['x', enPantalla(-0.7, 0.9)],
      ['y', enPantalla(-0.7, -0.9)],
    ])
    const reparado = repararCrucesPropios(
      soloAtenuado,
      posiciones,
      new Set(['centro', 'hoja']),
      RADIO_PANORAMA,
      LINEAS,
    )
    expect([...reparado]).toEqual([...posiciones])
  })
})

describe('al cargar: detectar, reparar y recolocar a los atenuados', () => {
  const grafo: Grafo = {
    nodos: [
      ...['centro', 'hoja', 'a', 'b'].map(tarea),
      { ...tarea('fantasma'), fantasma: 'ThinkPad' },
    ],
    conexiones: [
      enlace('centro', 'hoja'),
      enlace('a', 'b'),
      enlace('centro', 'a'),
      enlace('fantasma', 'centro'),
    ],
  }
  const propios = new Set(['centro', 'hoja', 'a', 'b'])
  const abertura = aberturaPara(grafo.nodos.length, RADIO_PANORAMA)
  const cruzado = new Map([
    ['centro', enPantalla(0, 0)],
    ['hoja', enPantalla(-1.4, 0.05)],
    ['a', enPantalla(-0.7, 0.9)],
    ['b', enPantalla(-0.7, -0.9)],
    ['fantasma', enPantalla(1.2, 0.3)],
  ])

  it('hayCrucesPropios ve el cruce, y no ve uno que no existe', () => {
    expect(hayCrucesPropios(grafo, cruzado, propios, RADIO_PANORAMA, LINEAS)).toBe(true)
    const limpio = new Map([...cruzado, ['hoja', enPantalla(1.4, 0.05)]])
    expect(hayCrucesPropios(grafo, limpio, propios, RADIO_PANORAMA, LINEAS)).toBe(false)
  })

  it('con un cruce: repara y devuelve a todos, atenuados incluidos', () => {
    const resultado = repararYReubicar(grafo, cruzado, propios, RADIO_PANORAMA, abertura, LINEAS)
    expect([...resultado.keys()].toSorted()).toEqual([...cruzado.keys()].toSorted())
    expect(crucesEntre(grafo, resultado, propios)).toBe(0)
    expect(nodosMovidos(cruzado, resultado, propios).size).toBe(1)
  })

  it('sin cruces devuelve las mismas posiciones, sin tocar ni recolocar nada', () => {
    const limpio = new Map([...cruzado, ['hoja', enPantalla(1.4, 0.05)]])
    expect(repararYReubicar(grafo, limpio, propios, RADIO_PANORAMA, abertura, LINEAS)).toBe(limpio)
  })

  it('nodosMovidos compara por valor: una copia igual no cuenta como movida', () => {
    const copia = new Map([...cruzado].map(([id, p]) => [id, { ...p }]))
    expect(nodosMovidos(cruzado, copia, propios).size).toBe(0)
  })
})

describe('al cargar una pestaña grande: reacomodar con zonas si cuesta claramente menos', () => {
  // Tres familias (15, 14 y 13 hijos) unidas por dos dependencias: 45 propios, sobre el mínimo para usar zonas.
  const hijosDe = (centro: string, n: number) =>
    Array.from({ length: n }, (_, i) => enlace(`${centro}${i}`, centro))
  const conexiones = [
    ...hijosDe('a', 14),
    ...hijosDe('b', 13),
    ...hijosDe('c', 12),
    enlace('a0', 'b'),
    enlace('b0', 'c'),
  ]
  const idsPropios = [
    ...new Set(conexiones.flatMap(({ origenId, destinoId }) => [origenId, destinoId])),
  ]
  const grande: Grafo = { nodos: idsPropios.map(tarea), conexiones }
  const propiosGrandes = new Set(idsPropios)
  const abertura = aberturaPara(grande.nodos.length, RADIO_PANORAMA)
  // Lo guardado, revuelto: cada nodo en un lugar que no tiene que ver con su familia.
  const revuelto = new Map(
    idsPropios.map(
      (id, i) =>
        [id, enPantalla(((i * 37) % 100) / 10 - 5, (((i * 53) % 100) / 100 - 0.5) * 2)] as const,
    ),
  )
  const costo = (posiciones: ReadonlyMap<string, Posicion>) =>
    costoDelAcomodo(grande, posiciones, propiosGrandes, RADIO_PANORAMA, LINEAS)

  it('con lo guardado revuelto, el acomodo con zonas cuesta mucho menos', () => {
    const resultado = repararYReubicar(
      grande,
      revuelto,
      propiosGrandes,
      RADIO_PANORAMA,
      abertura,
      LINEAS,
      true,
    )
    expect(costo(resultado)).toBeLessThan(costo(revuelto) * 0.5)
    expect(resultado.size).toBe(revuelto.size)
  })

  it('pidiéndolo cuesta menos que solo reparando', () => {
    const [con, sin] = [true, false].map((reacomodar) =>
      repararYReubicar(
        grande,
        revuelto,
        propiosGrandes,
        RADIO_PANORAMA,
        abertura,
        LINEAS,
        reacomodar,
      ),
    )
    expect(costo(con)).toBeLessThan(costo(sin))
  })

  it('un acomodo que ya salió de las zonas no se vuelve a cambiar', () => {
    const una = repararYReubicar(
      grande,
      revuelto,
      propiosGrandes,
      RADIO_PANORAMA,
      abertura,
      LINEAS,
      true,
    )
    const dos = repararYReubicar(
      grande,
      una,
      propiosGrandes,
      RADIO_PANORAMA,
      abertura,
      LINEAS,
      true,
    )
    expect(nodosMovidos(una, dos, propiosGrandes).size).toBe(0)
  })

  it('una pestaña chica nunca se reacomoda, aunque se pida', () => {
    const chica: Grafo = {
      nodos: ['centro', 'hoja', 'a', 'b'].map(tarea),
      conexiones: [enlace('centro', 'hoja'), enlace('a', 'b'), enlace('centro', 'a')],
    }
    const ids4 = new Set(['centro', 'hoja', 'a', 'b'])
    const cruzadoChica = new Map([
      ['centro', enPantalla(0, 0)],
      ['hoja', enPantalla(-1.4, 0.05)],
      ['a', enPantalla(-0.7, 0.9)],
      ['b', enPantalla(-0.7, -0.9)],
    ])
    const con = repararYReubicar(
      chica,
      cruzadoChica,
      ids4,
      RADIO_PANORAMA,
      aberturaPara(4, RADIO_PANORAMA),
      LINEAS,
      true,
    )
    const sin = repararYReubicar(
      chica,
      cruzadoChica,
      ids4,
      RADIO_PANORAMA,
      aberturaPara(4, RADIO_PANORAMA),
      LINEAS,
      false,
    )
    expect([...con].toSorted()).toEqual([...sin].toSorted())
  })
})

describe('al cargar: los niveles de orden después de reparar los cruces', () => {
  // «padre» cuelga de «otro» (que sigue en «mas») y tiene dos hojas en lados opuestos: sin cruces, pero abiertas.
  const grafo: Grafo = {
    nodos: ['padre', 'otro', 'mas', 'h0', 'h1'].map(tarea),
    conexiones: [
      enlace('padre', 'otro'),
      enlace('otro', 'mas'),
      enlace('h0', 'padre'),
      enlace('h1', 'padre'),
    ],
  }
  const propios = new Set(grafo.nodos.map(({ id }) => id))
  const abertura = aberturaPara(grafo.nodos.length, RADIO_PANORAMA)
  const abiertas = new Map([
    ['padre', enPantalla(0, 0)],
    ['otro', enPantalla(0, 1)],
    ['mas', enPantalla(0, 1.8)],
    ['h0', enPantalla(-0.6, 0.1)],
    ['h1', enPantalla(0.6, -0.1)],
  ])
  const distanciaEntreHojas = (posiciones: ReadonlyMap<string, Posicion>) => {
    const [a, b] = [
      aPlano(posiciones.get('h0') as Posicion),
      aPlano(posiciones.get('h1') as Posicion),
    ]
    return Math.hypot(a.x - b.x, a.y - b.y)
  }

  it('sin cruces, junta las hojas abiertas de un padre', () => {
    expect(crucesEntre(grafo, abiertas, propios)).toBe(0)
    const resultado = repararYReubicar(grafo, abiertas, propios, RADIO_PANORAMA, abertura, LINEAS)
    expect(distanciaEntreHojas(resultado)).toBeLessThan(distanciaEntreHojas(abiertas) / 2)
    expect(crucesEntre(grafo, resultado, propios)).toBe(0)
  })

  it('con `hastaNivel` en 3 (reparar cruces) las deja donde estaban', () => {
    const resultado = repararYReubicar(
      grafo,
      abiertas,
      propios,
      RADIO_PANORAMA,
      abertura,
      LINEAS,
      false,
      NIVEL_REPARAR,
    )
    expect(resultado).toBe(abiertas)
  })
})
