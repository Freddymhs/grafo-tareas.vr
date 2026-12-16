// El grafo real, una página (una HU) a la vez (FASE 15), y de cada HU una cara: lo real o el plan (FASE 17). Qué hay en
// cada página lo decide la API (`GET /derivado/paginas`); acá se recorta el grafo a la página, se decide dónde va cada
// nodo y se guardan las posiciones que faltaban (C2). Cada página —cada cara— guarda su acomodo: la primera vez (sus
// nodos sin posición) o con `reordenar`, el layout de la página en el Worker → PUT de sus nodos. Después, las guardadas, y lo nuevo junto a sus vecinos (`ubicarFaltantes`).
// Un nodo que también está en otra página (una persona que bloquea en dos HU) se guarda en la primera («hogar») y en las
// demás se ubica junto a sus vecinos sin pisarla. Los colores salen del grafo entero: las ramas no son contenido de página.
import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef } from 'react'
import { useConexionesControllerFindAll } from '../lib/api/generado/conexiones/conexiones'
import {
  useDerivadoControllerPaginas,
  useDerivadoControllerPlan,
  useDerivadoControllerUltimoCambio,
  useDerivadoControllerVecinos,
} from '../lib/api/generado/derivado/derivado'
import {
  useNodosControllerFindAll,
  useNodosControllerGuardarPosiciones,
} from '../lib/api/generado/nodos/nodos'
import { paginaUnica } from '../lib/alcance'
import { abrirHaciaLosBordes, centrarEn } from '../lib/centrar'
import { coloresPorNodo } from '../lib/colores'
import { textoDelUltimoCambio } from '../lib/ultimo-cambio'
import { API_URL, ERROR_LAYOUT, LIMITE_GRAFO } from '../lib/constants/api'
import { avisoDelMapa } from '../lib/avisos-del-mapa'
import { aGrafo, posicionesGuardadas } from '../lib/desde-api'
import { rotuloFantasma } from '../lib/directorio'
import { posicionesAGuardar } from '../lib/posiciones-a-guardar'
import { Cara, TipoNodo, type Grafo, type Nodo, type Posicion } from '../lib/dominio'
import { useEstadoVr } from '../lib/estado-vr'
import {
  NODOS_MINIMOS_PARA_ZONAS,
  RADIO_PANORAMA,
  aberturaPara,
  lineasPara,
  lineasQueCaben,
  separarNuevas,
} from '../lib/layout'
import {
  almacenDelNavegador,
  huellaDelAcomodo,
  leerEvaluados,
  marcarEvaluados,
} from '../lib/acomodo-evaluado'
import {
  caraVisible,
  grafoDePagina,
  hogares,
  librosDe,
  otraCara,
  ramasDePagina,
  sinPadre,
} from '../lib/paginas'
import { marcasDelPlan, vistaDelPlan, type MarcaDelPlan } from '../lib/plan'
import { contextoDeNivel, hayNivelesPendientes, NIVEL_MAXIMO } from '../lib/niveles'
import { hayCrucesPropios, nodosMovidos } from '../lib/reparar'
import type { PedidoReparacion } from '../lib/reparar.worker'
import { ubicarFaltantes } from '../lib/ubicar'
import { useAlcanceVr } from './useAlcanceVr'
import { useDirectorioVr } from './useDirectorioVr'
import { useLayout } from './useLayout'
import { useReparacion } from './useReparacion'

export interface PaginaVisible {
  readonly titulo: string
  /** El libro (la HU) entre todos: lo que cambian X / Y y girar la pelota. */
  readonly indice: number
  readonly total: number
  readonly cara: Cara
  /** La cara a la que lleva dar vuelta la hoja; `null` si la HU no tiene plan. */
  readonly otra: Cara | null
}

export type EstadoMapa =
  | { readonly estado: 'cargando'; readonly mensaje: string }
  | { readonly estado: 'error'; readonly mensaje: string }
  | {
      readonly estado: 'listo'
      /** Solo la página que se ve. */
      readonly grafo: Grafo
      /** Para la vista: la página girada con su HU al frente (`centrarEn`); lo guardado no cambia. */
      readonly posiciones: ReadonlyMap<string, Posicion>
      /** Del grafo entero: la rama de una tarjeta no está en su página. */
      readonly colores: ReadonlyMap<string, string>
      /** Las ramas que colorean esta página, para la leyenda. */
      readonly ramas: readonly Nodo[]
      readonly pagina: PaginaVisible
      /** Líneas de cada etiqueta en esta página: más donde hay espacio (FASE 15). */
      readonly lineas: number
      /** Las tareas sin padre (calculado sobre el grafo entero): llevan su fecha a la vista. */
      readonly conFecha: ReadonlySet<string>
      /** Lo que frena en la página, según la API (filtro 4); `null` si la API todavía no lo manda. */
      readonly frenan: ReadonlySet<string> | null
      /** En la cara plan: el número de cada pieza en su carril y los carriles que espera (`GET /derivado/plan`). */
      readonly marcas: ReadonlyMap<string, MarcaDelPlan>
      /** Lo último que cambió en la página (`GET /derivado/ultimo-cambio`), para leer bajo las pestañas. */
      readonly ultimoCambio: string | null
      /** Lo que falló sin tumbar el mapa (guardar posiciones, vecinos, plan, último cambio): se ve igual, pero falta eso. */
      readonly aviso: string | null
    }

const SIN_ID = ''
const SIN_GUARDADAS: ReadonlyMap<string, Posicion> = new Map()
const NINGUNO: ReadonlySet<string> = new Set()
const SIN_MARCAS: ReadonlyMap<string, MarcaDelPlan> = new Map()

export function useMapaApi(
  reordenar = false,
  radio = RADIO_PANORAMA,
  nivelPedido = NIVEL_MAXIMO,
): EstadoMapa {
  const indicePedido = useEstadoVr((estado) => estado.libro)
  const caraPedida = useEstadoVr((estado) => estado.cara)
  const espacioPedido = useEstadoVr((estado) => estado.espacioId)
  const verEspacio = useEstadoVr((estado) => estado.verEspacio)
  const verProyecto = useEstadoVr((estado) => estado.verProyecto)
  const avisar = useEstadoVr((estado) => estado.avisar)
  const {
    alcance,
    aviso: avisoDeAlcance,
    params: paramsAlcance,
    espacio,
    proyecto,
    tipos,
    verificado: alcanceVerificado,
    fallo: falloDeAlcance,
    conMetodo,
  } = useAlcanceVr()
  useEffect(() => {
    if (!avisoDeAlcance) return
    if (alcance.espacioId !== espacioPedido) verEspacio(alcance.espacioId)
    else verProyecto(alcance.proyectoId)
    avisar(avisoDeAlcance)
  }, [avisoDeAlcance, alcance, espacioPedido, verEspacio, verProyecto, avisar])
  const nodos = useNodosControllerFindAll(
    { limit: LIMITE_GRAFO, ...paramsAlcance },
    { query: { enabled: alcanceVerificado } },
  )
  const conexiones = useConexionesControllerFindAll()
  const paginasDelMetodo = useDerivadoControllerPaginas(
    alcance.espacioId ? { espacio: alcance.espacioId } : undefined,
    { query: { enabled: alcanceVerificado && conMetodo } },
  )
  const guardar = useNodosControllerGuardarPosiciones()
  // Se refresca al mirar algo nuevo (26-10) —otra HU, la otra cara—, no con un reloj: casi
  // nunca cambia nada mientras se mira, y así no se gasta (Freddy). Entrar a la VR también refresca (App.tsx).
  const queryClient = useQueryClient()
  useEffect(() => {
    void queryClient.invalidateQueries()
  }, [indicePedido, caraPedida, queryClient])
  const guardadoPara = useRef<string | null>(null)

  // Con un proyecto elegido, lo conectado con él desde otros proyectos entra como fantasma (FASE 24, D8).
  const proyectoActivo = alcance.proyectoId
  const vecinos = useDerivadoControllerVecinos(proyectoActivo ?? SIN_ID, {
    query: { enabled: alcanceVerificado && proyectoActivo !== null },
  })
  const directorio = useDirectorioVr()
  const rotulo = useCallback(
    (proyectoId: string) =>
      rotuloFantasma(proyectoId, proyectoActivo ?? undefined, directorio) ?? '',
    [proyectoActivo, directorio],
  )
  const colorPorTipo = useMemo(
    () =>
      new Map(
        (tipos ?? []).flatMap(({ nombre, color }) => (color ? [[nombre, color] as const] : [])),
      ),
    [tipos],
  )

  const grafo = useMemo(
    () =>
      nodos.data && conexiones.data
        ? aGrafo(nodos.data.data, conexiones.data, vecinos.data, rotulo)
        : null,
    [nodos.data, conexiones.data, vecinos.data, rotulo],
  )
  const fantasmas = useMemo(
    () => new Set((grafo?.nodos ?? []).filter(({ fantasma }) => fantasma).map(({ id }) => id)),
    [grafo],
  )
  // Solo las TAREAS: la HU se reconoce por su nombre, y lo que viene de los archivos FASE (una duda) no tiene fecha
  // de origen real (la suya es la de la importación) y mostrarla engañaría.
  const conFecha = useMemo(() => {
    if (!grafo) return NINGUNO
    const raices = sinPadre(grafo)
    return new Set(
      grafo.nodos
        .filter(({ id, tipo }) => tipo === TipoNodo.TAREA && raices.has(id))
        .map(({ id }) => id),
    )
  }, [grafo])
  const lista = useMemo(
    () =>
      conMetodo
        ? paginasDelMetodo.data
        : grafo
          ? [
              paginaUnica(
                grafo.nodos.filter(({ fantasma }) => !fantasma),
                proyecto?.nombre ?? espacio?.nombre ?? '',
              ),
            ]
          : undefined,
    [conMetodo, paginasDelMetodo.data, grafo, proyecto, espacio],
  )
  const libros = useMemo(() => librosDe(lista ?? []), [lista])
  const total = libros.length
  const indice = total > 0 ? indicePedido % total : 0
  const libro = total > 0 ? libros[indice] : null
  const pagina = libro ? caraVisible(libro, caraPedida) : null
  const otra = libro ? otraCara(libro, caraPedida) : null
  const enPlan = pagina?.cara === Cara.PLAN
  const plan = useDerivadoControllerPlan(
    enPlan
      ? { libro: pagina.libro, ...(alcance.espacioId ? { espacio: alcance.espacioId } : {}) }
      : undefined,
    { query: { enabled: enPlan } },
  )
  // Una API anterior al número del plan no manda `orden`: entonces no se dibuja nada encima de las piezas.
  const marcas = useMemo(
    () =>
      enPlan && plan.data?.every(({ nodos }) => nodos.every(({ orden }) => orden !== undefined))
        ? marcasDelPlan(plan.data)
        : SIN_MARCAS,
    [enPlan, plan.data],
  )
  // Una API anterior al filtro 4 no manda `frenan`: entonces el filtro vuelve a elegir por tipo.
  const frenan = useMemo(
    () => (pagina && Array.isArray(pagina.frenan) ? new Set(pagina.frenan) : null),
    [pagina],
  )
  // En el plan se lee la línea: las piezas con el color de su carril, sin el aviso de PBI a medias; lo tomado, marcado.
  const grafoVista = useMemo(() => (grafo ? vistaDelPlan(grafo, marcas) : null), [grafo, marcas])
  const colores = useMemo(
    () => (grafoVista ? coloresPorNodo(grafoVista, colorPorTipo) : null),
    [grafoVista, colorPorTipo],
  )
  // Los fantasmas no son de ninguna página: se suman a lo que se ve, y como no tienen hogar no se guardan (D9).
  const grafoPagina = useMemo(
    () =>
      grafoVista && pagina ? grafoDePagina(grafoVista, [...pagina.nodos, ...fantasmas]) : null,
    [grafoVista, pagina, fantasmas],
  )
  // La leyenda, por página: solo las ramas que colorean lo que se ve.
  const ramas = useMemo(() => {
    if (!grafo || !pagina) return []
    const deLaPagina = ramasDePagina(grafo, pagina.nodos)
    return grafo.nodos.filter(({ id }) => deLaPagina.has(id))
  }, [grafo, pagina])
  const hogar = useMemo(() => hogares(lista ?? []), [lista])
  const guardadas = useMemo(() => {
    if (!nodos.data || !pagina) return SIN_GUARDADAS
    const todas = posicionesGuardadas(nodos.data.data)
    return new Map([...todas].filter(([id]) => hogar.get(id) === pagina.id))
  }, [nodos.data, pagina, hogar])
  const abertura = aberturaPara(grafoPagina?.nodos.length ?? 0, radio)
  const sinAcomodo =
    grafoPagina !== null && grafoPagina.nodos.length > 0 && (guardadas.size === 0 || reordenar)
  const lineasPorEspacio = lineasPara(grafoPagina?.nodos.length ?? 0, radio, abertura)
  const { posiciones: layout, error: falloDeLayout } = useLayout(
    sinAcomodo ? grafoPagina : null,
    radio,
    abertura,
    lineasPorEspacio,
  )
  const ubicacionBase = useMemo(() => {
    if (!grafoPagina) return null
    // Un acomodo nuevo usa las líneas que da el espacio.
    if (sinAcomodo)
      return layout ? { posiciones: layout, nuevas: layout, lineas: lineasPorEspacio } : null
    // Lo nuevo sin vecinos va al extremo derecho de la página, donde el acomodo pone las sueltas; después, lo que llega
    // (nuevo o invitado de otra página) se separa sin mover lo guardado. Uno guardado sube de líneas solo mientras sus
    // posiciones —con lo que llegó— no se pisen (`lineasQueCaben`).
    const { nuevas } = ubicarFaltantes(grafoPagina, guardadas, abertura / 2)
    const separadas = separarNuevas(grafoPagina, guardadas, nuevas, radio, lineasPorEspacio)
    const posiciones = new Map([...guardadas, ...separadas])
    const lineas = lineasQueCaben([...posiciones.values()], lineasPorEspacio, radio)
    return { posiciones, nuevas: separadas, lineas }
  }, [grafoPagina, guardadas, sinAcomodo, layout, abertura, radio, lineasPorEspacio])
  // Siempre que se carga una página —venga el nodo de donde venga— ninguna línea propia queda cruzando a otra. Solo si
  // hay un cruce se manda a reparar (en un Worker); si no, no cuesta nada.
  const propios = useMemo(
    () =>
      new Set((grafoPagina?.nodos ?? []).filter(({ fantasma }) => !fantasma).map(({ id }) => id)),
    [grafoPagina],
  )
  // Una pestaña grande con cruces también se prueba con el acomodo de zonas, y los niveles de orden se aplican: una vez
  // por estado (`acomodo-evaluado.ts`).
  const huellaCargada = useMemo(
    () =>
      grafoPagina && ubicacionBase
        ? huellaDelAcomodo(grafoPagina, ubicacionBase.posiciones, propios)
        : null,
    [grafoPagina, ubicacionBase, propios],
  )
  // Un solo ordenamiento para todo el contenido: los niveles valen igual en cada espacio (`?nivel=` solo sirve para compararlos).
  const hastaNivel = nivelPedido
  const pedidoReparacion = useMemo<PedidoReparacion | null>(() => {
    if (!grafoPagina || !ubicacionBase) return null
    const hayCruces = hayCrucesPropios(
      grafoPagina,
      ubicacionBase.posiciones,
      propios,
      radio,
      lineasPorEspacio,
    )
    const yaEvaluado =
      huellaCargada !== null && leerEvaluados(almacenDelNavegador()).includes(huellaCargada)
    // Lo que ya se evaluó con este cálculo no se vuelve a mandar: los niveles cuestan segundos en el visor.
    const hayNiveles =
      !yaEvaluado &&
      hayNivelesPendientes(
        contextoDeNivel(grafoPagina, propios, radio, lineasPorEspacio),
        ubicacionBase.posiciones,
        hastaNivel,
      )
    if (!hayCruces && !hayNiveles) return null
    const reacomodar =
      hayCruces && huellaCargada !== null && propios.size >= NODOS_MINIMOS_PARA_ZONAS && !yaEvaluado
    return {
      grafo: grafoPagina,
      posiciones: [...ubicacionBase.posiciones],
      propios: [...propios],
      radio,
      abertura,
      lineas: lineasPorEspacio,
      reacomodar,
      hastaNivel,
    }
  }, [
    grafoPagina,
    ubicacionBase,
    propios,
    radio,
    abertura,
    lineasPorEspacio,
    huellaCargada,
    hastaNivel,
  ])
  const reparacion = useReparacion(pedidoReparacion)
  useEffect(() => {
    if (!grafoPagina || !huellaCargada || !pedidoReparacion) return
    if (reparacion.pendiente || !reparacion.posiciones) return
    const huellaFinal = huellaDelAcomodo(grafoPagina, reparacion.posiciones, propios)
    marcarEvaluados(almacenDelNavegador(), [huellaCargada, huellaFinal])
  }, [grafoPagina, huellaCargada, pedidoReparacion, reparacion, propios])
  const ubicacion = useMemo(() => {
    if (!ubicacionBase || !pedidoReparacion) return ubicacionBase
    if (reparacion.pendiente) return null
    // Si el Worker falló, el mapa se ve con las posiciones sin reparar.
    if (!reparacion.posiciones) return ubicacionBase
    const { posiciones: reparadas } = reparacion
    const cambiadas = nodosMovidos(ubicacionBase.posiciones, reparadas, propios)
    // Se guardan lo nuevo y los propios que la reparación movió (los atenuados no se guardan nunca).
    const nuevas = new Map(
      [...reparadas].filter(([id]) => ubicacionBase.nuevas.has(id) || cambiadas.has(id)),
    )
    return { posiciones: reparadas, nuevas, lineas: ubicacionBase.lineas }
  }, [ubicacionBase, pedidoReparacion, reparacion, propios])
  const historia = pagina?.historiaId ?? null
  const posicionesVista = useMemo(
    () => (ubicacion ? abrirHaciaLosBordes(centrarEn(ubicacion.posiciones, historia)) : null),
    [ubicacion, historia],
  )

  const ultimoCambio = useDerivadoControllerUltimoCambio(
    { pagina: pagina?.id ?? '' },
    { query: { enabled: pagina !== null && conMetodo } },
  )
  const cambio = ultimoCambio.data?.ultimo
  const tituloCambiado = cambio
    ? grafo?.nodos.find(({ id }) => id === cambio.nodoId)?.titulo
    : undefined
  const textoDeLaPagina =
    cambio && tituloCambiado ? textoDelUltimoCambio(cambio, tituloCambiado) : null

  const { mutate } = guardar
  useEffect(() => {
    if (!ubicacion || !pagina) return
    const aGuardar = posicionesAGuardar(ubicacion.nuevas, hogar, pagina.id, fantasmas)
    if (aGuardar.length === 0) return
    // Una sola vez por página y conjunto de nodos: un re-render no vuelve a mandar el mismo lote.
    const ids = aGuardar.map(({ id }) => id).sort()
    const clave = `${pagina.id}:${ids.join(',')}`
    if (guardadoPara.current === clave) return
    guardadoPara.current = clave
    mutate({ data: { posiciones: aGuardar } })
  }, [ubicacion, pagina, hogar, fantasmas, mutate])

  if (falloDeAlcance || nodos.isError || conexiones.isError || paginasDelMetodo.isError) {
    return { estado: 'error', mensaje: `No se pudo leer la API en ${API_URL}` }
  }
  if (falloDeLayout) return { estado: 'error', mensaje: `${ERROR_LAYOUT}: ${falloDeLayout}` }
  if (!grafo || !colores || !lista) return { estado: 'cargando', mensaje: 'Leyendo el grafo…' }
  if (!pagina || !grafoPagina) return { estado: 'error', mensaje: 'El grafo no tiene páginas' }
  if (!ubicacion || !posicionesVista)
    return { estado: 'cargando', mensaje: `Acomodando ${pagina.titulo}…` }
  return {
    estado: 'listo',
    grafo: grafoPagina,
    posiciones: posicionesVista,
    colores,
    ramas,
    pagina: { titulo: pagina.titulo, indice, total, cara: pagina.cara, otra },
    lineas: ubicacion.lineas,
    conFecha,
    frenan,
    marcas,
    ultimoCambio: textoDeLaPagina,
    aviso: avisoDelMapa({
      guardar: guardar.isError,
      vecinos: vecinos.isError,
      plan: plan.isError,
      ultimoCambio: ultimoCambio.isError,
    }),
  }
}
