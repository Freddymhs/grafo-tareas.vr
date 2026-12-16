import { describe, expect, it } from 'vitest'
import { EstadoNodo, TipoConexion, TipoNodo, type Nodo } from './dominio'
import {
  Filtro,
  encendidosPor,
  familiaFiltrada,
  filtroAlMostrar,
  filtroDeTexto,
  filtroVigente,
  filtrosDelEspacio,
  hilosDelFiltro,
  hilosEncendidosPor,
  pendientes,
  siguienteFiltro,
} from './filtro'

const nodo = (id: string, extra: Partial<Nodo> = {}): Nodo => ({
  id,
  tipo: TipoNodo.TAREA,
  titulo: id,
  estado: EstadoNodo.ABIERTO,
  ...extra,
})

describe('familiaFiltrada — una selección con filtro enciende su familia, pero solo lo que el filtro deja (Freddy, 2026-10-19)', () => {
  const familia = ['persona-b', 'duda-abierta', 'duda-contestada']

  it('con el 3, elegir a Persona B no enciende la duda que ya contestó: solo lo abierto y él', () => {
    const encendidos = new Set(['duda-abierta'])
    expect(familiaFiltrada(familia, encendidos, 'persona-b')).toEqual(
      new Set(['persona-b', 'duda-abierta']),
    )
  })

  it('con el 1 (todo) se ve la familia entera: ahí está el histórico', () => {
    expect(familiaFiltrada(familia, null, 'persona-b')).toEqual(new Set(familia))
  })
})

const DEL_METODO = filtrosDelEspacio(true, [])
const CON_CICLO = filtrosDelEspacio(false, [{ tieneCiclo: true }, { tieneCiclo: false }])
const SIN_CICLO = filtrosDelEspacio(false, [{ tieneCiclo: false }, { tieneCiclo: false }])

describe('filtrosDelEspacio — qué filtros tiene cada espacio (FASE 26, D3)', () => {
  it('con método (SIGSA), los cuatro de siempre', () => {
    expect(DEL_METODO).toEqual([
      Filtro.TODO,
      Filtro.PENDIENTE,
      Filtro.SIN_TRAMITES,
      Filtro.LO_QUE_FRENA,
    ])
  })

  it('sin método, con algún tipo con ciclo: 1, 2 y 4; el 3 (trámites de Azure) no existe', () => {
    expect(CON_CICLO).toEqual([Filtro.TODO, Filtro.PENDIENTE, Filtro.LO_QUE_FRENA])
  })

  it('sin método y sin ningún tipo con ciclo (Mis máquinas): todo y «solo esta pestaña»', () => {
    expect(SIN_CICLO).toEqual([Filtro.TODO, Filtro.SOLO_ESTA_PESTANA])
    expect(filtrosDelEspacio(false, [])).toEqual([Filtro.TODO, Filtro.SOLO_ESTA_PESTANA])
  })
})

describe('filtroVigente — un filtro que el espacio no tiene no se aplica (FASE 26, D3)', () => {
  it('el puesto, si el espacio lo tiene; si no, «todo»', () => {
    expect(filtroVigente(Filtro.PENDIENTE, CON_CICLO)).toBe(Filtro.PENDIENTE)
    expect(filtroVigente(Filtro.SIN_TRAMITES, CON_CICLO)).toBe(Filtro.TODO)
    expect(filtroVigente(Filtro.PENDIENTE, SIN_CICLO)).toBe(Filtro.TODO)
  })
})

describe('filtroAlMostrar — los dedos de la mano derecha eligen el filtro (Freddy, 2026-10-18)', () => {
  it('1 = todo, 2 = pendiente, 3 = pendiente sin trámites, 4 = lo que frena; el 5 todavía no elige nada', () => {
    expect(filtroAlMostrar(1, Filtro.SIN_TRAMITES, DEL_METODO)).toBe(Filtro.TODO)
    expect(filtroAlMostrar(2, Filtro.TODO, DEL_METODO)).toBe(Filtro.PENDIENTE)
    expect(filtroAlMostrar(3, Filtro.PENDIENTE, DEL_METODO)).toBe(Filtro.SIN_TRAMITES)
    expect(filtroAlMostrar(4, Filtro.TODO, DEL_METODO)).toBe(Filtro.LO_QUE_FRENA)
    expect([0, 5].map((n) => filtroAlMostrar(n, Filtro.PENDIENTE, DEL_METODO))).toEqual([
      null,
      null,
    ])
  })

  it('el número del filtro puesto lo apaga: vuelve a ver todo', () => {
    expect(filtroAlMostrar(2, Filtro.PENDIENTE, DEL_METODO)).toBe(Filtro.TODO)
    expect(filtroAlMostrar(3, Filtro.SIN_TRAMITES, DEL_METODO)).toBe(Filtro.TODO)
  })

  it('un número cuyo filtro el espacio no tiene no hace nada (FASE 26)', () => {
    expect(filtroAlMostrar(3, Filtro.TODO, CON_CICLO)).toBeNull()
    expect(filtroAlMostrar(4, Filtro.TODO, CON_CICLO)).toBe(Filtro.LO_QUE_FRENA)
    expect([1, 2, 3, 4].map((n) => filtroAlMostrar(n, Filtro.TODO, SIN_CICLO))).toEqual([
      Filtro.TODO,
      Filtro.SOLO_ESTA_PESTANA,
      null,
      null,
    ])
  })

  it('en Mis máquinas el 2 es «solo esta pestaña» y repetirlo lo apaga; en los demás espacios el 2 sigue siendo pendiente', () => {
    expect(filtroAlMostrar(2, Filtro.TODO, SIN_CICLO)).toBe(Filtro.SOLO_ESTA_PESTANA)
    expect(filtroAlMostrar(2, Filtro.SOLO_ESTA_PESTANA, SIN_CICLO)).toBe(Filtro.TODO)
    expect(filtroAlMostrar(1, Filtro.SOLO_ESTA_PESTANA, SIN_CICLO)).toBe(Filtro.TODO)
    expect(filtroAlMostrar(2, Filtro.TODO, CON_CICLO)).toBe(Filtro.PENDIENTE)
    expect(filtroAlMostrar(2, Filtro.TODO, DEL_METODO)).toBe(Filtro.PENDIENTE)
  })
})

describe('siguienteFiltro — el botón B recorre los filtros del espacio', () => {
  it('con método: todo → pendiente → sin trámites → lo que frena → todo; `?filtro=` acepta los mismos nombres', () => {
    expect(siguienteFiltro(Filtro.TODO, DEL_METODO)).toBe(Filtro.PENDIENTE)
    expect(siguienteFiltro(Filtro.PENDIENTE, DEL_METODO)).toBe(Filtro.SIN_TRAMITES)
    expect(siguienteFiltro(Filtro.SIN_TRAMITES, DEL_METODO)).toBe(Filtro.LO_QUE_FRENA)
    expect(siguienteFiltro(Filtro.LO_QUE_FRENA, DEL_METODO)).toBe(Filtro.TODO)
    expect(filtroDeTexto('sin-tramites')).toBe(Filtro.SIN_TRAMITES)
    expect(filtroDeTexto('lo-que-frena')).toBe(Filtro.LO_QUE_FRENA)
    expect(filtroDeTexto('cualquiera')).toBe(Filtro.TODO)
    expect(filtroDeTexto(null)).toBe(Filtro.TODO)
  })

  it('sin método se salta el 3; con uno que el espacio no tiene puesto, sigue como desde «todo» (FASE 26)', () => {
    expect(siguienteFiltro(Filtro.PENDIENTE, CON_CICLO)).toBe(Filtro.LO_QUE_FRENA)
    expect(siguienteFiltro(Filtro.LO_QUE_FRENA, CON_CICLO)).toBe(Filtro.TODO)
    expect(siguienteFiltro(Filtro.SIN_TRAMITES, CON_CICLO)).toBe(Filtro.PENDIENTE)
  })

  it('en Mis máquinas el botón B alterna entre todo y «solo esta pestaña»; sin ningún filtro, queda en «todo»', () => {
    expect(siguienteFiltro(Filtro.TODO, SIN_CICLO)).toBe(Filtro.SOLO_ESTA_PESTANA)
    expect(siguienteFiltro(Filtro.SOLO_ESTA_PESTANA, SIN_CICLO)).toBe(Filtro.TODO)
    expect(siguienteFiltro(Filtro.TODO, [])).toBe(Filtro.TODO)
    expect(filtroDeTexto('solo-esta-pestana')).toBe(Filtro.SOLO_ESTA_PESTANA)
  })
})

describe('encendidosPor — el filtro 3 apaga además los trámites de cierre (Freddy, 2026-10-18)', () => {
  const nodos = [
    nodo('tramite-abierto', { tramite: true }),
    nodo('tarea-abierta'),
    nodo('cerrada', { estado: EstadoNodo.CERRADO }),
  ]
  it('con «todo» no se apaga nada; «pendiente» deja el trámite; «sin trámites» lo apaga', () => {
    expect(encendidosPor(Filtro.TODO, nodos)).toBeNull()
    expect([...(encendidosPor(Filtro.PENDIENTE, nodos) ?? [])].sort()).toEqual([
      'tarea-abierta',
      'tramite-abierto',
    ])
    expect([...(encendidosPor(Filtro.SIN_TRAMITES, nodos) ?? [])]).toEqual(['tarea-abierta'])
  })
})

describe('encendidosPor — el filtro 4 deja solo lo que frena (Freddy, 2026-10-18)', () => {
  it('las dudas, las personas, lo «para decir» y la HU abiertos; ni tareas, ni FASE, ni una duda ya cerrada', () => {
    const nodos = [
      nodo('hu', { tipo: TipoNodo.HISTORIA }),
      nodo('duda', { tipo: TipoNodo.DUDA }),
      nodo('duda-cerrada', { tipo: TipoNodo.DUDA, estado: EstadoNodo.CERRADO }),
      nodo('persona-a', { tipo: TipoNodo.PERSONA }),
      nodo('para-decir', { tipo: TipoNodo.DAILY_ITEM }),
      nodo('pieza'),
      nodo('fase', { tipo: TipoNodo.FASE }),
    ]
    expect([...(encendidosPor(Filtro.LO_QUE_FRENA, nodos) ?? [])].sort()).toEqual([
      'duda',
      'hu',
      'para-decir',
      'persona-a',
    ])
  })

  it('con lo que la API dice que frena: también el trabajo del que otro depende, y no la duda que no frena nada', () => {
    const nodos = [
      nodo('hu', { tipo: TipoNodo.HISTORIA }),
      nodo('esquema'),
      nodo('duda-que-frena', { tipo: TipoNodo.DUDA }),
      nodo('duda-suelta', { tipo: TipoNodo.DUDA }),
      nodo('para-decir', { tipo: TipoNodo.DAILY_ITEM }),
      nodo('pieza'),
    ]
    const frenan = new Set(['esquema', 'duda-que-frena'])
    expect([...(encendidosPor(Filtro.LO_QUE_FRENA, nodos, frenan) ?? [])].sort()).toEqual([
      'duda-que-frena',
      'esquema',
      'hu',
      'para-decir',
    ])
  })
})

describe('«solo esta pestaña» — deja encendido lo propio y apaga los nodos de otras pestañas, con sus líneas (Freddy, 2026-12-16)', () => {
  const nodos = [
    nodo('propio-a'),
    nodo('propio-b', { estado: EstadoNodo.CERRADO }),
    nodo('de-otra-pestana', { fantasma: 'ThinkPad · Mis máquinas' }),
  ]
  const { BLOQUEADA_POR, PERTENECE_A } = TipoConexion
  const conexiones = [
    { id: 'a-b', origenId: 'propio-a', destinoId: 'propio-b', tipo: PERTENECE_A },
    { id: 'a-otra', origenId: 'propio-a', destinoId: 'de-otra-pestana', tipo: BLOQUEADA_POR },
    { id: 'otra-b', origenId: 'de-otra-pestana', destinoId: 'propio-b', tipo: PERTENECE_A },
    { id: 'a-en-otra', origenId: 'propio-a', destinoId: 'de-otra-pestana', tipo: PERTENECE_A },
  ]

  it('los nodos que quedan son los propios, también los cerrados: no es un filtro de pendiente', () => {
    const encendidos = encendidosPor(Filtro.SOLO_ESTA_PESTANA, nodos)
    expect([...(encendidos ?? [])].sort()).toEqual(['propio-a', 'propio-b'])
  })

  it('las líneas que quedan son las que tienen las dos puntas en la pestaña: ninguna toca a un nodo de otra', () => {
    const encendidos = encendidosPor(Filtro.SOLO_ESTA_PESTANA, nodos) ?? new Set<string>()
    expect([...hilosEncendidosPor(Filtro.SOLO_ESTA_PESTANA, conexiones, encendidos)]).toEqual([
      'a-b',
    ])
  })

  it('los filtros de pendiente siguen con su regla de siempre', () => {
    const pendientesDeLaPagina = new Set(['propio-a'])
    expect(hilosEncendidosPor(Filtro.PENDIENTE, conexiones, pendientesDeLaPagina)).toEqual(
      hilosDelFiltro(conexiones, pendientesDeLaPagina),
    )
  })
})

describe('pendientes — lo que el filtro deja encendido: ni mergeado ni cerrado', () => {
  it('la FASE mergeada y lo cerrado se apagan; lo abierto (las hijas que quedaron) sigue', () => {
    const encendidos = pendientes([
      nodo('fase-mergeada', { tipo: TipoNodo.FASE, mergeada: true }),
      nodo('tarjeta-cerrada', { estado: EstadoNodo.CERRADO }),
      nodo('duda-abierta', { tipo: TipoNodo.DUDA }),
      nodo('fase-sin-mergear', { tipo: TipoNodo.FASE }),
    ])
    expect([...encendidos].sort()).toEqual(['duda-abierta', 'fase-sin-mergear'])
  })
})

describe('hilosDelFiltro — un hilo brilla si lleva a algo pendiente (Freddy, 2026-10-18)', () => {
  const { PERTENECE_A, BLOQUEADA_POR } = TipoConexion
  const hilo = (id: string, origenId: string, tipo: TipoConexion, destinoId: string) => ({
    id,
    origenId,
    destinoId,
    tipo,
  })
  const conexiones = [
    hilo('f19-hu', 'fase-19', PERTENECE_A, 'hu'),
    hilo('cerrada-f19', 'cerrada', PERTENECE_A, 'fase-19'),
    hilo('f20-hu', 'fase-20', PERTENECE_A, 'hu'),
    hilo('abierta-f20', 'abierta', PERTENECE_A, 'fase-20'),
    hilo('abierta-duda', 'abierta', BLOQUEADA_POR, 'duda'),
    hilo('cerrada-duda', 'cerrada', BLOQUEADA_POR, 'duda'),
  ]
  const pendientesDeLaPagina = new Set(['hu', 'abierta', 'duda'])
  const encendidos = hilosDelFiltro(conexiones, pendientesDeLaPagina)

  it('pertenencia: brilla si debajo de la hija queda algo pendiente; la FASE sin nada pendiente se apaga entera', () => {
    expect(encendidos.has('abierta-f20')).toBe(true)
    expect(encendidos.has('f20-hu')).toBe(true)
    expect(encendidos.has('f19-hu')).toBe(false)
    expect(encendidos.has('cerrada-f19')).toBe(false)
  })

  it('dependencia: brilla si las dos puntas siguen pendientes (un bloqueo de algo ya cerrado no importa)', () => {
    expect(encendidos.has('abierta-duda')).toBe(true)
    expect(encendidos.has('cerrada-duda')).toBe(false)
  })

  it('un ciclo de pertenencias no lo cuelga', () => {
    const ciclo = [hilo('a-b', 'a', PERTENECE_A, 'b'), hilo('b-a', 'b', PERTENECE_A, 'a')]
    expect([...hilosDelFiltro(ciclo, new Set())]).toEqual([])
  })
})

describe('pendiente en el plan — lo tomado ya se decidió', () => {
  it('una pieza tomada no está pendiente aunque siga abierta', () => {
    const abierta = { id: 'a', tipo: TipoNodo.TAREA, titulo: 'a', estado: EstadoNodo.ABIERTO }
    expect([...pendientes([abierta, { ...abierta, id: 't', tomada: true }])]).toEqual(['a'])
  })
})
