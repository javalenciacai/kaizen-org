import type { OrcaWorkerApi } from 'orca/worker'
import { ErrorCli, ID_ENTORNO, type ClienteCli } from './cli'
import { MENSAJES_ERROR, categoriaDe, textoDeFallo } from './errores'
import type { CicloVista, EstadoFlota, EstadoNodos, EstadoRemoto, FilaFlota, NodoVista, PluginRemoto } from './protocol'

// Observacion de OTRAS maquinas Orca por el CLI (solo lectura). No decide vetos ni toca la guardia.

const PLUGIN_CLAVE = 'javalenciacai.kaizen-method'
const MAX_PS_REMOTO = 80
const ESTADOS = ['permission', 'working', 'active', 'done', 'inactive']
const LOCAL: NodoVista = { id: 'local', etiqueta: 'Este Orca', plataforma: null }

type Crudo = Record<string, unknown>
const objeto = (v: unknown): Crudo => (v !== null && typeof v === 'object' ? (v as Crudo) : {})
const lista = (v: unknown): Crudo[] => (Array.isArray(v) ? v.filter((x) => x !== null && typeof x === 'object') : []) as Crudo[]
const cadena = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null)
const numero = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
/** Texto de un servidor remoto: sin caracteres de control y acotado (se pinta en el panel). */
const limpio = (v: unknown, max: number): string | null => {
  const t = cadena(v)
  return t === null ? null : t.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max) || null
}

/** `host list --json` -> este Orca primero y despues cada servidor emparejado. */
export function nodosDeHosts(hosts: unknown): NodoVista[] {
  const entradas = lista(hosts)
  const local = entradas.find((h) => h.kind === 'local')
  const maquina = limpio(local?.machineName, 40)
  const nodos: NodoVista[] = [{ ...LOCAL, etiqueta: maquina === null ? LOCAL.etiqueta : `${LOCAL.etiqueta} · ${maquina}`, plataforma: limpio(local?.platform, 16) }]
  for (const h of entradas) {
    const id = cadena(h.id)
    if (h.kind !== 'environment' || id === null || id === 'local' || !ID_ENTORNO.test(id) || nodos.some((n) => n.id === id)) continue
    nodos.push({ id, etiqueta: limpio(h.name, 40) ?? id, plataforma: limpio(h.platform, 16) })
  }
  return nodos
}

/** Lo que el worker ya sabe hacer y este modulo reutiliza. */
export type Ayudas = {
  esKaizen(a: { name: string }): boolean
  vistaDeCiclo(a: { name: string; enabled: boolean; nextRunAt: number | null; lastRunAt: number | null }): CicloVista
  corta(ms: number | null): string | null
  etiquetaDeHost(hostId: string | null | undefined): string
  rango(estado: string): number
  maxFilas: number
}

export function registrarRemoto(orca: OrcaWorkerApi, cli: ClienteCli, ayudas: Ayudas): void {
  const { esKaizen, vistaDeCiclo, corta, etiquetaDeHost, rango, maxFilas } = ayudas
  // Selector de maquina: este Orca y los servidores emparejados. Primero `environment list` (lee el almacen en disco, sin IPC al
  // proceso principal); un CLI antiguo lo rechaza y se cae a `host list`. Las llamadas simultaneas comparten la lectura en vuelo y
  // nada se cachea: un error no se recuerda.
  let enVuelo: Promise<EstadoNodos> | null = null
  const listarMaquinas = async (): Promise<EstadoNodos> => {
    try {
      const nombre = limpio(await cli.nombreLocal(), 40)
      const etiqueta = nombre === null ? LOCAL.etiqueta : `${LOCAL.etiqueta} · ${nombre}`
      let nodos: NodoVista[]
      try {
        const r = objeto(await cli.leer(['environment', 'list']))
        nodos = [{ ...LOCAL, etiqueta }]
        for (const e of lista(r.environments)) {
          const id = cadena(e.id)
          if (id === null || id === 'local' || !ID_ENTORNO.test(id) || nodos.some((n) => n.id === id)) continue
          nodos.push({ id, etiqueta: limpio(e.name, 40) ?? id, plataforma: limpio(e.hostPlatform, 16) })
        }
      } catch (error) {
        if (!(error instanceof ErrorCli) || (error.fin !== 'ok-false' && error.fin !== 'no-json')) throw error
        // CLI antiguo sin `environment list`.
        nodos = nodosDeHosts(objeto(await cli.leer(['host', 'list'])).hosts)
        if (nombre !== null && nodos[0] !== undefined) nodos[0] = { ...nodos[0], etiqueta }
      }
      return { nodos, cli: true, aviso: null }
    } catch (error) {
      orca.log(textoDeFallo('no se pudo listar las maquinas', error, 'consulta_fallida'))
      return { nodos: [LOCAL], cli: false, aviso: textoDeFallo('No se pudo listar las máquinas conectadas', error, 'consulta_fallida') }
    }
  }
  orca.panels.handle('kaizen.nodos', (): Promise<EstadoNodos> => {
    enVuelo ??= listarMaquinas().finally(() => {
      enVuelo = null
    })
    return enVuelo
  })

  // Lectura de un servidor emparejado: tres consultas del CLI en paralelo, cada una aislada. Solo lectura.
  orca.panels.handle('kaizen.remoto', async ({ environmentId }): Promise<EstadoRemoto> => {
    const vacio: EstadoRemoto = { environmentId, leidoEn: corta(Date.now()) ?? '', ciclos: [], ciclosLecturaOk: false, ciclosTruncated: false, flota: null, plugin: null, avisos: [], error: null }
    if (typeof environmentId !== 'string' || environmentId === 'local' || !ID_ENTORNO.test(environmentId)) {
      return { ...vacio, environmentId: '', error: 'El identificador del servidor no es válido.' }
    }
    const [autos, ps, plugins] = await Promise.allSettled([
      cli.leer(['automations', 'list'], environmentId),
      cli.leer(['worktree', 'ps', '--limit', String(MAX_PS_REMOTO)], environmentId),
      cli.leer(['plugin', 'list'], environmentId)
    ])
    const motivo = (e: unknown): string => MENSAJES_ERROR[categoriaDe(e, 'consulta_fallida')]
    if (autos.status === 'rejected' && ps.status === 'rejected' && plugins.status === 'rejected') {
      orca.log(`servidor remoto sin respuesta: ${motivo(autos.reason)}`)
      return { ...vacio, error: `No se pudo leer el servidor: ${motivo(autos.reason)}. Puede estar desconectado.` }
    }
    const avisos: string[] = []
    const fallo = (nombre: string, r: PromiseSettledResult<unknown>): void => {
      if (r.status === 'rejected') avisos.push(`No se pudo leer ${nombre}: ${motivo(r.reason)}`)
    }
    fallo('automations list', autos)
    fallo('worktree ps', ps)
    fallo('plugin list', plugins)

    let ciclos: CicloVista[] = []
    let ciclosTruncated = false
    if (autos.status === 'fulfilled') {
      const r = objeto(autos.value)
      const usos = lista(r.items)
      ciclos = lista(r.automations)
        .filter((a) => esKaizen({ name: String(a.name ?? '') }))
        .map((a) => {
          const uso = usos.find((i) => i.automationId === a.id)
          const ultima = numero(a.lastRunAt) ?? numero(objeto(uso?.usageSummary).lastRunAt)
          return vistaDeCiclo({ name: String(a.name), enabled: a.enabled === true, nextRunAt: numero(a.nextRunAt), lastRunAt: ultima })
        })
      ciclosTruncated = r.truncated === true
    }

    let flota: EstadoFlota | null = null
    if (ps.status === 'fulfilled') {
      const r = objeto(ps.value)
      const arboles = lista(r.worktrees).filter((w) => w.isArchived !== true)
      const hostDe = (w: Crudo): string => cadena(w.hostId) ?? 'local'
      const agentes = (w: Crudo): string[] => lista(w.agents).map((a) => String(a.state ?? ''))
      const trabaja = (w: Crudo): boolean => w.status === 'working' || agentes(w).includes('working')
      const pide = (w: Crudo): boolean => w.status === 'permission' || agentes(w).some((s) => s === 'blocked' || s === 'waiting')
      const filas: FilaFlota[] = arboles.map((w, i) => {
        const crudo = pide(w) ? 'permission' : trabaja(w) ? 'working' : (cadena(w.status) ?? 'inactive')
        const id = limpio(w.worktreeId, 120) ?? `sin-id-${i}`
        return {
          id,
          host: etiquetaDeHost(hostDe(w)),
          proyecto: limpio(w.repo, 60) ?? '-',
          workspace: limpio(w.displayName, 60) ?? id,
          rama: limpio(w.branch, 60) ?? '-',
          estado: ESTADOS.includes(crudo) ? crudo : 'inactive',
          lastActivityAt: numero(w.lastActivityAt)
        }
      })
      filas.sort((a, b) => rango(a.estado) - rango(b.estado) || (b.lastActivityAt ?? 0) - (a.lastActivityAt ?? 0))
      const ambito = objeto(r.hostScope).hostIds
      const ids = Array.isArray(ambito) && ambito.length > 0 ? ambito.map(String) : arboles.map(hostDe)
      flota = {
        filas: filas.slice(0, maxFilas),
        ocultas: Math.max(0, filas.length - maxFilas),
        nodos: Math.max(1, new Set(ids).size),
        enEjecucion: arboles.filter(trabaja).length,
        piden: arboles.filter(pide).length,
        truncated: r.truncated === true,
        statusTruncated: false,
        soloLocal: filas.every((f) => f.host === 'local'),
        lecturaOk: true,
        avisos: []
      }
    }

    let plugin: PluginRemoto | null = null
    if (plugins.status === 'fulfilled') {
      const p = lista(objeto(plugins.value).plugins).find((x) => x.pluginKey === PLUGIN_CLAVE)
      plugin =
        p === undefined
          ? { instalado: false, estado: null, version: null, hooks: [] }
          : {
              instalado: true,
              estado: limpio(p.status, 20),
              version: limpio(p.version, 20),
              hooks: (Array.isArray(p.hooks) ? p.hooks : []).map((h) => limpio(typeof h === 'string' ? h : objeto(h).event, 40)).filter((h): h is string => h !== null)
            }
    }
    return { ...vacio, ciclos, ciclosLecturaOk: autos.status === 'fulfilled', ciclosTruncated, flota, plugin, avisos }
  })
}
