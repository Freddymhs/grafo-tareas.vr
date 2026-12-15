import { describe, expect, it } from 'vitest'
import { TEXTO, medidasEtiqueta } from './constants/etiquetas'
import { NODOS_PRUEBA, SEMILLA_PRUEBA } from './constants/grafo'
import { EstadoNodo, TipoConexion, TipoNodo, type Grafo, type Posicion } from './dominio'
import {
  ALTO_MEDIO,
  ALTURA_OJOS,
  RADIO_PANORAMA,
  aberturaPara,
  anguloDe,
  calcularLayout,
  enCilindro,
  lineasPara,
  lineasQueCaben,
  separarNuevas,
  textosQueSePisan,
} from './layout'
import { contarCruces, contarTapadas } from './desenredar'
import { generarGrafo } from './sintetico'

const grafo = generarGrafo({ nodos: NODOS_PRUEBA, semilla: SEMILLA_PRUEBA })
const TOLERANCIA = 1e-9

describe('generarGrafo', () => {
  it('da exactamente los nodos pedidos', () => {
    expect(grafo.nodos).toHaveLength(NODOS_PRUEBA)
  })

  it('misma semilla, mismo grafo; otra semilla, otro', () => {
    expect(generarGrafo({ nodos: NODOS_PRUEBA, semilla: SEMILLA_PRUEBA })).toEqual(grafo)
    expect(generarGrafo({ nodos: NODOS_PRUEBA, semilla: SEMILLA_PRUEBA + 1 })).not.toEqual(grafo)
  })

  it('toda conexión apunta a nodos que existen, y los ids no se repiten', () => {
    const ids = new Set(grafo.nodos.map(({ id }) => id))
    const huerfanas = grafo.conexiones.filter((c) => !ids.has(c.origenId) || !ids.has(c.destinoId))
    expect(huerfanas).toEqual([])
    expect(ids.size).toBe(grafo.nodos.length)
    expect(new Set(grafo.conexiones.map(({ id }) => id)).size).toBe(grafo.conexiones.length)
  })

  it('tiene la forma medida: cada tarea en una rama, y entre 1 y 3 conexiones por nodo', () => {
    const tareas = grafo.nodos.filter(({ tipo }) => tipo === TipoNodo.TAREA)
    const enRama = new Set(
      grafo.conexiones
        .filter(({ tipo }) => tipo === TipoConexion.PERTENECE_A)
        .map(({ origenId }) => origenId),
    )
    expect(tareas.every(({ id }) => enRama.has(id))).toBe(true)
    const porNodo = grafo.conexiones.length / grafo.nodos.length
    expect(porNodo).toBeGreaterThan(1)
    expect(porNodo).toBeLessThan(3)
  })

  it('DEPENDE_DE solo apunta hacia atrás: no hay ciclos', () => {
    const indice = (id: string) => Number(id.split('-')[1])
    const dependencias = grafo.conexiones.filter(({ tipo }) => tipo === TipoConexion.DEPENDE_DE)
    expect(dependencias.length).toBeGreaterThan(0)
    expect(dependencias.every((c) => indice(c.destinoId) < indice(c.origenId))).toBe(true)
  })
})

describe('calcularLayout — la pantalla curva (FASE 15)', () => {
  const SUELTAS = ['suelta-c', 'suelta-a', 'suelta-b']
  const conSueltas: Grafo = {
    nodos: [
      ...grafo.nodos,
      ...SUELTAS.map((id) => ({
        id,
        tipo: TipoNodo.TAREA,
        titulo: id,
        estado: EstadoNodo.ABIERTO,
      })),
    ],
    conexiones: grafo.conexiones,
  }
  const posiciones = calcularLayout(conSueltas)
  const todas = [...posiciones.values()]
  const horizontal = ({ x, z }: Posicion) => Math.hypot(x, z)
  const detras = (p: Posicion) => Math.abs(Math.abs(anguloDe(p)) - Math.PI) < Math.PI / 2

  it('da una posición finita a cada nodo, todas a la misma distancia del usuario', () => {
    expect(posiciones.size).toBe(conSueltas.nodos.length)
    expect(todas.every(({ x, y, z }) => [x, y, z].every(Number.isFinite))).toBe(true)
    todas.forEach((p) => expect(horizontal(p)).toBeCloseTo(RADIO_PANORAMA, 9))
  })

  it('a la altura de los ojos: ni muy arriba ni muy abajo (sin subir ni bajar)', () => {
    todas.forEach(({ y }) => {
      expect(y).toBeGreaterThanOrEqual(ALTURA_OJOS - ALTO_MEDIO - TOLERANCIA)
      expect(y).toBeLessThanOrEqual(ALTURA_OJOS + ALTO_MEDIO + TOLERANCIA)
    })
  })

  it('lo conectado rodea al usuario; las sueltas van juntas detrás, no lanzadas al borde', () => {
    SUELTAS.forEach((id) => expect(detras(posiciones.get(id) ?? { x: 0, y: 0, z: -1 })).toBe(true))
    const conectadas = grafo.nodos.map(({ id }) => posiciones.get(id) ?? { x: 0, y: 0, z: 0 })
    expect(conectadas.some((p) => p.z < 0)).toBe(true)
    const derecha = conectadas.filter(({ x }) => x > RADIO_PANORAMA / 2).length
    const izquierda = conectadas.filter(({ x }) => x < -RADIO_PANORAMA / 2).length
    expect(derecha).toBeGreaterThan(0)
    expect(izquierda).toBeGreaterThan(0)
  })

  it('el radio se puede calibrar', () => {
    calcularLayout(conSueltas, 5).forEach((p) => expect(horizontal(p)).toBeCloseTo(5, 9))
  })

  it('es determinista: el mapa es el mismo cada vez', () => {
    expect(calcularLayout(conSueltas)).toEqual(posiciones)
  })

  // El tamaño que el visor real tiene que soportar (216 nodos el 2026-10-17), no la prueba de FPS de 500.
  const mediano = generarGrafo({ nodos: 220, semilla: SEMILLA_PRUEBA })
  const acomodo = calcularLayout(mediano)
  /** Coordenadas de la pantalla desenrollada, en metros: a lo largo del arco y en altura. */
  const enPantalla = (p: Posicion) => ({ u: anguloDe(p) * RADIO_PANORAMA, v: p.y })

  it('ningún texto pisa a otro (FASE 15, «así es imposible de leer»)', () => {
    const celdas = [...acomodo.values()].map(enPantalla)
    const pisadas = celdas.filter((a, i) =>
      celdas.some(
        (b, j) => i !== j && Math.abs(a.u - b.u) < TEXTO.ancho && Math.abs(a.v - b.v) < TEXTO.alto,
      ),
    )
    expect(pisadas.length).toBeLessThanOrEqual(Math.ceil(celdas.length * 0.02))
  })

  it('lo que se relaciona queda cerca: una dependencia es corta comparada con dos nodos cualquiera', () => {
    const distancia = (a: string, b: string) => {
      const pa = enPantalla(acomodo.get(a) ?? { x: 0, y: 0, z: 0 })
      const pb = enPantalla(acomodo.get(b) ?? { x: 0, y: 0, z: 0 })
      return Math.hypot(pa.u - pb.u, pa.v - pb.v)
    }
    const dependencias = mediano.conexiones.filter(({ tipo }) => tipo === TipoConexion.DEPENDE_DE)
    const media = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0) / xs.length
    const enlazadas = media(
      dependencias.map(({ origenId, destinoId }) => distancia(origenId, destinoId)),
    )
    const ids = mediano.nodos.map(({ id }) => id)
    const cualquiera = media(ids.map((id, i) => distancia(id, ids[(i * 7 + 13) % ids.length])))
    expect(enlazadas).toBeLessThan(cualquiera / 2)
  })

  it('una página (FASE 15) ocupa la media pantalla de adelante, con sus sueltas al extremo derecho', () => {
    const pagina = calcularLayout(conSueltas, RADIO_PANORAMA, Math.PI)
    const angulos = [...pagina.values()].map(anguloDe)
    angulos.forEach((a) => expect(Math.abs(a)).toBeLessThanOrEqual(Math.PI / 2 + TOLERANCIA))
    const conectadas = grafo.nodos.map(({ id }) =>
      anguloDe(pagina.get(id) ?? { x: 0, y: 0, z: -1 }),
    )
    const sueltas = SUELTAS.map((id) => anguloDe(pagina.get(id) ?? { x: 0, y: 0, z: -1 }))
    expect(Math.min(...sueltas)).toBeGreaterThan(Math.max(...conectadas))
  })
})

describe('aberturaPara — cuánta pantalla necesita una página', () => {
  it('la media pantalla de adelante (180°) si cabe; más ancha si no; nunca toda la vuelta', () => {
    expect(aberturaPara(20, RADIO_PANORAMA)).toBe(Math.PI)
    const grande = aberturaPara(200, RADIO_PANORAMA)
    expect(grande).toBeGreaterThan(Math.PI)
    expect(grande).toBeLessThanOrEqual(1.5 * Math.PI)
    expect(aberturaPara(100, RADIO_PANORAMA)).toBeLessThanOrEqual(grande)
  })
})

describe('lineasPara — más texto donde la página tiene espacio (FASE 15)', () => {
  it('pocas pelotas: 4 líneas; muchas: 2; nunca más de lo que cabe', () => {
    expect(lineasPara(20, RADIO_PANORAMA, Math.PI)).toBe(4)
    // Con la banda de 2,7 m (26-10) una página de ~100 todavía lleva 4; desde ~150, 2.
    expect(lineasPara(150, RADIO_PANORAMA, aberturaPara(150, RADIO_PANORAMA))).toBe(2)
    expect(lineasPara(60, RADIO_PANORAMA, Math.PI)).toBeGreaterThanOrEqual(
      lineasPara(150, RADIO_PANORAMA, Math.PI),
    )
  })

  it('con más líneas, la celda es más alta y entra más texto', () => {
    expect(medidasEtiqueta(4).celda.alto).toBeGreaterThan(medidasEtiqueta(2).celda.alto)
    expect(medidasEtiqueta(4).largo).toBe(2 * medidasEtiqueta(2).largo)
  })

  it('una página con etiquetas de 4 líneas tampoco pisa textos', () => {
    const chico = generarGrafo({ nodos: 50, semilla: SEMILLA_PRUEBA })
    const lineas = lineasPara(chico.nodos.length, RADIO_PANORAMA, Math.PI)
    const { texto } = medidasEtiqueta(lineas)
    const celdas = [...calcularLayout(chico, RADIO_PANORAMA, Math.PI, lineas).values()].map(
      (p) => ({
        u: anguloDe(p) * RADIO_PANORAMA,
        v: p.y,
      }),
    )
    const pisadas = celdas.filter((a, i) =>
      celdas.some(
        (b, j) => i !== j && Math.abs(a.u - b.u) < texto.ancho && Math.abs(a.v - b.v) < texto.alto,
      ),
    )
    expect(lineas).toBe(4)
    expect(pisadas.length).toBeLessThanOrEqual(Math.ceil(celdas.length * 0.02))
  })
})

describe('lineasQueCaben — una página acomodada no sube de líneas si eso pisa textos (Freddy, 2026-10-18)', () => {
  // Lo que se fue sumando a una página (ubicado al vuelo, días distintos) queda más junto que un acomodo entero: una
  // columna de 10 pelotas cada `paso` metros. El texto mide de alto 0,084 (2 líneas), 0,126 (3) o 0,168 (4).
  const columna = (paso: number) =>
    Array.from({ length: 10 }, (_, i) =>
      enCilindro(0, ALTURA_OJOS - 0.6 + i * paso, RADIO_PANORAMA),
    )

  it('el caso de la HU 20379: a 0,12 m, con 3 o 4 líneas se pisan; se queda en 2', () => {
    const juntas = columna(0.12)
    expect(textosQueSePisan(juntas, 2, RADIO_PANORAMA)).toBe(0)
    expect(textosQueSePisan(juntas, 4, RADIO_PANORAMA)).toBe(9)
    expect(lineasQueCaben(juntas, 4, RADIO_PANORAMA)).toBe(2)
  })

  it('a 0,15 m caben 3 y no 4: sube hasta donde no agrega pisadas', () => {
    expect(lineasQueCaben(columna(0.15), 4, RADIO_PANORAMA)).toBe(3)
  })

  it('nunca pide más de las que da el espacio', () => {
    expect(lineasQueCaben(columna(0.5), 3, RADIO_PANORAMA)).toBe(3)
  })

  it('una página acomodada para 4 líneas se queda en 4', () => {
    const chico = generarGrafo({ nodos: 50, semilla: SEMILLA_PRUEBA })
    const posiciones = [...calcularLayout(chico, RADIO_PANORAMA, Math.PI, 4).values()]
    expect(lineasQueCaben(posiciones, 4, RADIO_PANORAMA)).toBe(4)
  })
})

describe('separarNuevas — lo que llega a una página guardada no se apila (FASE 15)', () => {
  it('15 invitadas alrededor de la misma madre: ni se pisan entre ellas ni mueven lo guardado', () => {
    const nodo = (id: string) => ({
      id,
      tipo: TipoNodo.TAREA,
      titulo: id,
      estado: EstadoNodo.ABIERTO,
    })
    const hijas = Array.from({ length: 15 }, (_, i) => `hija-${i}`)
    const grafoPagina: Grafo = {
      nodos: [nodo('madre'), nodo('vecina'), ...hijas.map(nodo)],
      conexiones: hijas.map((h) => ({
        id: h,
        origenId: 'madre',
        destinoId: h,
        tipo: TipoConexion.DEPENDE_DE,
      })),
    }
    const fijas = new Map([
      ['madre', enCilindro(0, ALTURA_OJOS, RADIO_PANORAMA)],
      ['vecina', enCilindro(0.3, ALTURA_OJOS, RADIO_PANORAMA)],
    ])
    // Como las deja `ubicarFaltantes`: todas casi encima de la madre.
    const nuevas = new Map(
      hijas.map((h, i) => [h, enCilindro(0.001 * i, ALTURA_OJOS, RADIO_PANORAMA)]),
    )
    const separadas = separarNuevas(grafoPagina, fijas, nuevas, RADIO_PANORAMA, 2)
    const { texto } = medidasEtiqueta(2)
    const enPantalla = (p: Posicion) => ({ u: anguloDe(p) * RADIO_PANORAMA, v: p.y })
    const todas = [...fijas.values(), ...separadas.values()].map(enPantalla)
    const pisadas = todas.filter((a, i) =>
      todas.some(
        (b, j) => i !== j && Math.abs(a.u - b.u) < texto.ancho && Math.abs(a.v - b.v) < texto.alto,
      ),
    )
    expect([...separadas.keys()].sort()).toEqual([...hijas].sort())
    expect(pisadas.length).toBeLessThanOrEqual(1)
    separadas.forEach((p) => expect(Math.hypot(p.x, p.z)).toBeCloseTo(RADIO_PANORAMA, 9))
  })
})

describe('separarNuevas — una invitada se coloca mirando las líneas, no el promedio de sus vecinos', () => {
  const tarea = (id: string) => ({
    id,
    tipo: TipoNodo.TAREA,
    titulo: id,
    estado: EstadoNodo.ABIERTO,
  })
  const enlace = (origenId: string, destinoId: string) => ({
    id: `${origenId}-${destinoId}`,
    origenId,
    destinoId,
    tipo: TipoConexion.DEPENDE_DE,
  })
  const { celda } = medidasEtiqueta(2)
  const aspecto = celda.ancho / celda.alto
  /** Un punto de la pantalla desenrollada: `u` metros a lo largo del arco, `v` de altura ya estirada. */
  const enPantalla = (u: number, v: number) =>
    enCilindro(u / RADIO_PANORAMA, ALTURA_OJOS + v / aspecto, RADIO_PANORAMA)
  const aPlano = (p: Posicion) => ({
    x: anguloDe(p) * RADIO_PANORAMA,
    y: (p.y - ALTURA_OJOS) * aspecto,
  })

  it('con dos vecinos a lados opuestos de otra línea, no se sienta encima de ella', () => {
    // p—q es una línea horizontal; la invitada g depende de n1 (abajo) y n2 (arriba): su promedio cae sobre p—q.
    const grafoPagina: Grafo = {
      nodos: ['p', 'q', 'n1', 'n2', 'g'].map(tarea),
      conexiones: [enlace('p', 'q'), enlace('g', 'n1'), enlace('g', 'n2')],
    }
    const fijas = new Map([
      ['p', enPantalla(-1.5, 0)],
      ['q', enPantalla(1.5, 0)],
      ['n1', enPantalla(-1, -1)],
      ['n2', enPantalla(1, 1)],
    ])
    const alPromedio = new Map([['g', enPantalla(0, 0)]])
    const radios = new Map(grafoPagina.nodos.map(({ id }) => [id, celda.ancho / 2]))
    const plano = (nuevas: ReadonlyMap<string, Posicion>) =>
      new Map([...fijas, ...nuevas].map(([id, p]) => [id, aPlano(p)]))
    const lineas = grafoPagina.conexiones

    const separadas = separarNuevas(grafoPagina, fijas, alPromedio, RADIO_PANORAMA, 2)

    expect(contarTapadas(plano(alPromedio), radios, lineas)).toBeGreaterThan(0)
    expect(contarTapadas(plano(separadas), radios, lineas)).toBe(0)
    expect(contarCruces(plano(separadas), lineas)).toBe(0)
  })

  it('nunca deja el conjunto peor de lo que lo dejó el choque de celdas', () => {
    const grafoPagina: Grafo = {
      nodos: ['a', 'b', 'g'].map(tarea),
      conexiones: [enlace('a', 'b'), enlace('g', 'a')],
    }
    const fijas = new Map([
      ['a', enPantalla(0, 0)],
      ['b', enPantalla(1.5, 0)],
    ])
    const [lejos, cerca] = [enPantalla(0, 0.6), enPantalla(-0.2, 0.6)]
    const separada = separarNuevas(grafoPagina, fijas, new Map([['g', lejos]]), RADIO_PANORAMA, 2)
    const separadaOtra = separarNuevas(
      grafoPagina,
      fijas,
      new Map([['g', cerca]]),
      RADIO_PANORAMA,
      2,
    )
    ;[separada, separadaOtra].forEach((resultado) => {
      const g = aPlano(resultado.get('g') ?? lejos)
      const a = aPlano(fijas.get('a') ?? lejos)
      expect(Math.hypot(g.x - a.x, g.y - a.y)).toBeLessThan(3 * celda.ancho)
    })
  })
})

describe('las sueltas se ordenan por fecha (FASE 15)', () => {
  it('la grilla se lee de la más antigua a la más reciente, no por orden alfabético', () => {
    const suelta = (id: string, titulo: string, fecha: string) => ({
      id,
      tipo: TipoNodo.TAREA,
      titulo,
      estado: EstadoNodo.ABIERTO,
      fecha,
    })
    const tres: Grafo = {
      nodos: [
        suelta('a', 'A · la más nueva', '2026-10-15T00:00:00.000Z'),
        suelta('b', 'B · la más vieja', '2026-09-13T00:00:00.000Z'),
        suelta('c', 'C · la del medio', '2026-10-01T00:00:00.000Z'),
      ],
      conexiones: [],
    }
    const posiciones = calcularLayout(tres, RADIO_PANORAMA, Math.PI)
    const porAngulo = ['a', 'b', 'c'].toSorted(
      (x, y) =>
        anguloDe(posiciones.get(x) ?? { x: 0, y: 0, z: -1 }) -
        anguloDe(posiciones.get(y) ?? { x: 0, y: 0, z: -1 }),
    )
    expect(porAngulo).toEqual(['b', 'c', 'a'])
  })
})
