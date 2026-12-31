import type { OrcaWorkerApi } from 'orca/worker'
import { CICLO_AGENTE, CICLO_CLAVE, CICLO_HORARIO, CICLO_NOMBRE, CICLO_PREFIJO, CICLO_PROMPT, CICLO_ZONA } from './ciclo'
import { comandosDeHerramienta, evaluar, extrasDelAjuste } from './guard'
import { resumenDeReglas } from './reglas'
import { crearCli, type DepsCli } from './cli'
import { MENSAJES_ERROR, categoriaDe, textoDeFallo } from './errores'
import { registrarRemoto } from './remoto'
import { homedir, hostname, userInfo } from 'node:os'
import type { CausaSync, CicloVista, EstadoFlota, EstadoMcps, EstadoPanel, FilaFlota, FilaMcp, FilaSync, VetoVista } from './protocol'
import { ESQUEMA_REGISTRO, SIN_PROYECTO, anotarUso, estadoDeSync, estadoDeUso, idDeHerramienta, esReservado, medidaValida, nombrePersistible, parsearConfig, proyectoDeWorkspace, registroValido, registroVacio, soloVigentes, type ConfigMcps, type RegistroUso } from './mcps'
import { crearMedidorSync, ejecutarEngram, nombresDeProyecto } from './engramsync'
import { crearLectorHistorial, FUENTE_CLAUDE, MOTIVOS_OMISION, type Omisiones, type UsoLeido } from './historial'
import { FUENTE_ANTIGRAVITY } from './historialantigravity'
import { FUENTE_CODEX } from './historialcodex'
import { historialAntigravityPorDefecto, historialCodexPorDefecto, historialPorDefecto, leerConfigPorDefecto, servidoresPorDefecto, type DepsMcps } from './mcpsio'

const PROYECTO_POR_DEFECTO = 'kaizen-org'

// Historial acotado de vetos en el almacenamiento del plugin: solo los ultimos.
const CLAVE_VETOS = 'vetos'
const MAX_VETOS = 20
const MAX_TEXTO_VETO = 160
const MAX_MOTIVO_VETO = 240

// Contadores del guardia: se vuelcan al almacenamiento por lotes para no gastar el presupuesto de 2 s de los hooks.
// Un veto se vuelca al instante; una inspeccion permitida, cada LOTE_INSPECCIONES o si pasaron ESPERA_VOLCADO_MS desde el ultimo volcado.
const CLAVE_USO_MCP = 'usoMcp'
const CLAVE_CONTADORES = 'contadores'
const LOTE_INSPECCIONES = 25
const ESPERA_VOLCADO_MS = 5000

// Flota: filas visibles como maximo (el esquema de paneles admite 5000 nodos por render).
const MAX_FILAS_FLOTA = 40
const RANGO_ESTADO: Record<string, number> = { permission: 0, working: 1, active: 2, done: 3, inactive: 4 }

const SIN_CICLO =
  'No hay ciclo Kaizen activado en este Orca. Para activarlo usa el comando "Kaizen: activar el ciclo semanal" de la paleta.'

// Un ciclo del metodo se reconoce por el prefijo `Kaizen ·` de su nombre (el diario del bot y el semanal del plugin),
// el mismo criterio en el comando de estado, en "activar" y en el panel. Nunca por posicion en la lista.
function esKaizen(a: { name: string }): boolean {
  return a.name.trim().startsWith(CICLO_PREFIJO)
}

// El ciclo semanal del plugin en concreto (el que "activar" puede activar o crear).
function esElSemanal(a: { name: string }): boolean {
  return a.name === CICLO_NOMBRE
}

function corta(ms: number | null): string | null {
  if (ms === null) return null
  const texto = new Date(ms).toLocaleString('es-CO', { timeZone: CICLO_ZONA, hour12: false, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
  return `${texto} (${CICLO_ZONA})`
}

function vistaDeCiclo(a: { name: string; enabled: boolean; nextRunAt: number | null; lastRunAt: number | null }): CicloVista {
  return { name: a.name, enabled: a.enabled, proxima: corta(a.nextRunAt), ultima: corta(a.lastRunAt), nextRunAt: a.nextRunAt, lastRunAt: a.lastRunAt }
}

/** `local`, `ssh:usuario@maquina` o `runtime:nombre` en una etiqueta corta; sin usuario. */
function etiquetaDeHost(hostId: string | null | undefined): string {
  if (typeof hostId !== 'string' || hostId === 'local') return 'local'
  const tipo = hostId.split(':')[0] ?? hostId
  const resto = hostId.slice(tipo.length + 1)
  const nombre = (resto.split('@').pop() ?? resto).slice(0, 24)
  return nombre === '' ? tipo : `${tipo} · ${nombre}`
}

function fecha(ms: number | null): string {
  if (ms === null) return 'nunca'
  return new Date(ms).toLocaleString('es-CO', { timeZone: CICLO_ZONA, hour12: false }) + ` (${CICLO_ZONA})`
}

function vetoValido(v: unknown): v is VetoVista {
  if (v === null || typeof v !== 'object') return false
  const o = v as Record<string, unknown>
  return typeof o.at === 'number' && typeof o.via === 'string' && typeof o.forma === 'string' && typeof o.motivo === 'string'
}

const CAUSAS_DEL_MEDIDOR: readonly string[] = ['no-instalado', 'plazo', 'salida', 'fallo']
/** Causa de un medidor real (`crearMedidorSync`) como codigo cerrado; una fuente sin `causa` o con un valor fuera de la lista da `no-medida`. */
function causaDe(fuente: unknown): CausaSync {
  try {
    const c = (fuente as { causa?: unknown }).causa
    const v = typeof c === 'function' ? (c as () => unknown)() : null
    return typeof v === 'string' && CAUSAS_DEL_MEDIDOR.includes(v) ? (v as CausaSync) : 'no-medida'
  } catch {
    return 'no-medida'
  }
}

export default function activate(orca: OrcaWorkerApi, deps: DepsCli & { mcps?: DepsMcps } = {}): void {
  // Registro: solo mensajes fijos del plugin (contrato de `errores.ts`); ninguna excepcion ni su texto llega aqui.
  const escribir = (m: string): void => orca.log(m)
  const cli = crearCli({ ...deps, log: deps.log ?? ((linea) => orca.log(linea)) })
  // Los patrones extra se leen fuera del hook y se guardan en memoria: el hook decide
  // sin esperar nada, asi que un fallo al leer el ajuste nunca convierte un deniego en un paso.
  let extras: string[] = []
  const cargarExtras = async (): Promise<void> => {
    try {
      extras = extrasDelAjuste(await orca.settings.get('patronesProhibidos'))
    } catch (error) {
      escribir(textoDeFallo('no se pudo leer patronesProhibidos; rige solo la lista del metodo', error, 'lectura_fallida'))
    }
  }
  void cargarExtras()
  orca.settings.onDidChange(() => void cargarExtras())

  // Historial de vetos: en memoria para que el hook no espere nada y copiado al almacenamiento despues
  // de decidir. Si el almacenamiento falla, el veto se aplica igual y solo se pierde el registro.
  let vetos: VetoVista[] = []
  let inspeccionados = 0
  let vetosTotal = 0
  let sinVolcar = 0
  let ultimoVolcado = Date.now()
  const cargados = (async (): Promise<void> => {
    try {
      const guardado = await orca.storage.get(CLAVE_VETOS)
      const previos = Array.isArray(guardado) ? guardado.filter(vetoValido) : []
      vetos = [...vetos, ...previos].slice(0, MAX_VETOS)
    } catch (error) {
      escribir(textoDeFallo('no se pudo leer el historial de vetos', error, 'almacenamiento_fallido'))
    }
    try {
      const c = (await orca.storage.get(CLAVE_CONTADORES)) as { inspeccionados?: unknown; vetos?: unknown } | null
      if (c !== null && typeof c === 'object') {
        if (typeof c.inspeccionados === 'number') inspeccionados += c.inspeccionados
        if (typeof c.vetos === 'number') vetosTotal += c.vetos
      }
    } catch (error) {
      escribir(textoDeFallo('no se pudieron leer los contadores', error, 'almacenamiento_fallido'))
    }
  })()
  // Copia los contadores al almacenamiento DESPUES de decidir: el hook no espera nada y un fallo solo pierde el registro.
  const volcar = (): void => {
    sinVolcar = 0
    ultimoVolcado = Date.now()
    void cargados.then(async () => {
      try {
        await orca.storage.set(CLAVE_CONTADORES, { inspeccionados, vetos: vetosTotal } as never)
      } catch (error) {
        escribir(textoDeFallo('no se pudieron guardar los contadores', error, 'almacenamiento_fallido'))
      }
    })
  }
  const inspeccion = (): void => {
    inspeccionados += 1
    sinVolcar += 1
    if (sinVolcar >= LOTE_INSPECCIONES || Date.now() - ultimoVolcado >= ESPERA_VOLCADO_MS) volcar()
  }
  const registrarVeto = (via: string, forma: string, motivo: string): void => {
    vetosTotal += 1
    vetos = [{ at: Date.now(), via, forma: forma.slice(0, MAX_TEXTO_VETO), motivo: motivo.slice(0, MAX_MOTIVO_VETO) }, ...vetos].slice(0, MAX_VETOS)
    volcar()
    void cargados.then(async () => {
      try {
        await orca.storage.set(CLAVE_VETOS, vetos as never)
      } catch (error) {
        escribir(textoDeFallo('no se pudo guardar el historial de vetos', error, 'almacenamiento_fallido'))
      }
    })
  }

  orca.hooks.on('terminal.send', (event) => {
    inspeccion()
    const veredicto = evaluar(event.text, extras)
    if (veredicto !== undefined) {
      escribir(`terminal.send denegado en ${event.terminalId} (regla ${veredicto.id})`)
      registrarVeto('terminal.send', veredicto.forma, veredicto.motivo)
      return { deny: veredicto.motivo }
    }
    return undefined
  })

  orca.hooks.on('agent.tool.before', (event) => {
    inspeccion()
    for (const comando of comandosDeHerramienta(event.input)) {
      const veredicto = evaluar(comando, extras)
      if (veredicto !== undefined) {
        escribir(`agent.tool.before denegado (${event.agent}, ${event.tool}; regla ${veredicto.id})`)
        registrarVeto('agent.tool.before', veredicto.forma, veredicto.motivo)
        return { deny: veredicto.motivo }
      }
    }
    return undefined
  })

  // MCP obligatorios: la lista curada vive en mcps-obligatorios.json. El hook `agent.tool.after` solo ve el NOMBRE de la herramienta
  // y el workspace; del uso se guarda el id del MCP, la hora y el nombre corto del proyecto. Nunca el input ni el output.
  const dm = deps.mcps ?? {}
  const ahora = dm.ahora ?? Date.now
  let configMcps: ConfigMcps | null = null
  let errorMcps: string | null = null
  try {
    configMcps = parsearConfig((dm.leerConfig ?? leerConfigPorDefecto)())
  } catch {
    // Mensaje fijo: el texto de la excepcion (que puede traer contenido del archivo) no se interpola ni se muestra.
    errorMcps = 'No se pudo leer la lista de MCP obligatorios: revisa que mcps-obligatorios.json exista y cumpla el formato documentado en el README.'
    escribir(errorMcps)
  }
  // engram cloud: medidor real (solo `engram cloud status [--project <nombre>]`); los nombres de proyecto salen de `project.list`.
  const medidorSync = crearMedidorSync({
    ejecutar: ejecutarEngram,
    proyectos: async () => {
      const { projects } = await orca.host.call('project.list', {})
      return nombresDeProyecto((Array.isArray(projects) ? projects : []).map((x) => x?.name))
    },
    ahora
  })
  const fuenteSync = dm.sincronizacion === undefined ? medidorSync : dm.sincronizacion
  let aliasMaquina = ''
  const cargarAlias = async (): Promise<void> => {
    let alias = ''
    try {
      alias = nombrePersistible(await orca.settings.get('maquina'), '')
    } catch {
      alias = ''
    }
    if (alias === '') {
      try {
        alias = nombrePersistible((dm.equipo ?? hostname)().split('.')[0], 'maquina')
      } catch {
        alias = 'maquina'
      }
    }
    aliasMaquina = alias
  }
  const aliasListo = cargarAlias()
  orca.settings.onDidChange(() => void cargarAlias())
  let usoMcp: RegistroUso = registroVacio('maquina')
  const usoCargado = (async (): Promise<void> => {
    try {
      const guardado = registroValido(await orca.storage.get(CLAVE_USO_MCP))
      if (guardado !== null) usoMcp = { ...usoMcp, mcps: { ...guardado.mcps, ...usoMcp.mcps } }
    } catch {
      escribir('error de almacenamiento (uso-mcp): lectura del registro')
    }
  })()
  let cola: Promise<void> = Promise.resolve()
  const plataformaPlugin = (): string => {
    try {
      return (dm.plataforma ?? (() => String((globalThis as { process?: { platform?: string } }).process?.platform ?? '')))()
    } catch {
      return ''
    }
  }
  const proyectoDe = async (workspaceId: string | null): Promise<string> => {
    if (workspaceId === null) return SIN_PROYECTO
    try {
      const { workspaces } = await orca.host.call('workspace.list', {})
      let proyectos: unknown[] = []
      try {
        proyectos = (await orca.host.call('project.list', {})).projects
      } catch {
        // sin lista de proyectos: solo cuenta el nombre que traiga la fila del workspace
      }
      // Sin nombre de proyecto no se usa el titulo del workspace (texto libre) ni la ruta: queda el literal.
      return proyectoDeWorkspace(workspaceId, Array.isArray(workspaces) ? workspaces : [], Array.isArray(proyectos) ? proyectos : [], { windows: plataformaPlugin() === 'win32' }) ?? SIN_PROYECTO
    } catch {
      return SIN_PROYECTO
    }
  }
  const registrarUsoMcp = (id: string, workspaceId: string | null): void => {
    const cuando = ahora()
    cola = cola.then(async () => {
      try {
        await Promise.all([usoCargado, aliasListo])
        const proyecto = await proyectoDe(workspaceId)
        usoMcp = anotarUso({ ...usoMcp, maquina: aliasMaquina }, id, cuando, proyecto)
        await orca.storage.set(CLAVE_USO_MCP, usoMcp as never)
      } catch {
        escribir('error de almacenamiento (uso-mcp): escritura del registro desde el hook')
      }
    })
  }
  orca.hooks.on('agent.tool.after', (event) => {
    const id = configMcps === null ? null : idDeHerramienta(event.tool, configMcps.mcps)
    if (id !== null) registrarUsoMcp(id, typeof event.workspaceId === 'string' ? event.workspaceId : null)
    return undefined
  })

  // Uso de los agentes que no emiten `agent.tool.after` (lanzados fuera de una terminal de Orca): se lee del historial local de Claude Code
  // al abrir el panel. Solo se conserva lo mismo que del hook (id del MCP, hora, proyecto corto); ver `historial.ts`.
  const fuenteHistorial = dm.historial === undefined ? historialPorDefecto() : dm.historial
  // Codex: el real solo si no se inyecto el de Claude Code (las pruebas que lo inyectan no leen el disco de Codex).
  const fuenteCodex = dm.historialCodex === undefined ? (dm.historial === undefined ? historialCodexPorDefecto() : null) : dm.historialCodex
  const fuenteAntigravity = dm.historialAntigravity === undefined ? (dm.historial === undefined ? historialAntigravityPorDefecto() : null) : dm.historialAntigravity
  const fuentes = (
    [
      { fuente: 'claude-code', deps: fuenteHistorial, lineas: FUENTE_CLAUDE },
      { fuente: 'codex', deps: fuenteCodex, lineas: FUENTE_CODEX },
      { fuente: 'antigravity', deps: fuenteAntigravity, lineas: FUENTE_ANTIGRAVITY }
    ] as const
  ).flatMap((f) => (configMcps === null || f.deps === null ? [] : [{ fuente: f.fuente, leer: crearLectorHistorial({ ...f.deps, ahora }, configMcps.mcps, f.lineas), omisiones: {} as Omisiones }]))
  // Nombres que no son un proyecto: la carpeta personal y el usuario del sistema (se comparan sin distinguir mayusculas).
  const reservados: string[] = []
  try {
    const ultimo = (dm.casa ?? homedir)().split(/[\\/]+/).filter((x) => x !== '').at(-1)
    if (ultimo !== undefined) reservados.push(ultimo.toLowerCase())
  } catch {
    // sin carpeta personal conocida: solo rigen los nombres reservados fijos
  }
  try {
    reservados.push(userInfo().username.toLowerCase())
  } catch {
    // sin usuario conocido
  }
  const incorporarHistorial = async (): Promise<void> => {
    if (fuentes.length === 0) return
    const todos: Record<string, UsoLeido> = {}
    for (const f of fuentes) {
      try {
        const r = await f.leer()
        f.omisiones = r.omisiones
        for (const u of Object.values(r.usos)) {
          const p = todos[u.id]
          if (p === undefined || u.at >= p.at) todos[u.id] = u
        }
      } catch {
        escribir(`error de lectura (historial ${f.fuente}): el barrido del historial fallo`)
        f.omisiones = { ilegible: 1 }
      }
    }
    if (Object.keys(todos).length === 0) return
    cola = cola.then(async () => {
      try {
        await Promise.all([usoCargado, aliasListo])
        let registro: RegistroUso = { ...usoMcp, maquina: aliasMaquina }
        // Una sesion abierta directamente en la carpeta personal dejaria el nombre del usuario como proyecto: no es un proyecto.
        for (const u of Object.values(todos)) registro = anotarUso(registro, u.id, u.at, esReservado(u.proyecto, reservados) ? SIN_PROYECTO : u.proyecto)
        if (JSON.stringify(registro.mcps) === JSON.stringify(usoMcp.mcps)) return
        usoMcp = registro
        await orca.storage.set(CLAVE_USO_MCP, usoMcp as never)
      } catch {
        escribir('error de almacenamiento (uso-mcp): escritura del registro desde el historial')
      }
    })
  }

  const vistaOmisiones = (o: Omisiones): { motivo: string; cantidad: number }[] => MOTIVOS_OMISION.filter((m) => (o[m] ?? 0) > 0).map((m) => ({ motivo: m as string, cantidad: o[m] ?? 0 }))
  const estadoHistorial = (): Pick<EstadoMcps, 'historialParcial' | 'historialOmisiones' | 'fuentesHistorial'> => {
    const porFuente = fuentes.map((f) => ({ fuente: f.fuente, omisiones: vistaOmisiones(f.omisiones) }))
    const total: Omisiones = {}
    for (const f of fuentes) for (const m of MOTIVOS_OMISION) if ((f.omisiones[m] ?? 0) > 0) total[m] = (total[m] ?? 0) + (f.omisiones[m] ?? 0)
    const vista = vistaOmisiones(total)
    return { historialParcial: vista.length > 0, historialOmisiones: vista, fuentesHistorial: porFuente }
  }

  orca.panels.handle('kaizen.mcps', async (): Promise<EstadoMcps> => {
    await incorporarHistorial()
    await Promise.all([usoCargado, aliasListo, cola])
    const completo: RegistroUso = { ...usoMcp, maquina: aliasMaquina, esquema: ESQUEMA_REGISTRO }
    // Lo exportado solo lleva los MCP vigentes de la lista curada; sin lista legible no se exporta ninguno.
    const registro = soloVigentes(completo, new Set(configMcps?.mcps.filter((m) => !m.sincronizacion).map((m) => m.id) ?? []))
    if (configMcps === null) return { maquina: aliasMaquina, diasAviso: 7, filas: [], sincronizacion: [], ...estadoHistorial(), registro: JSON.stringify(registro, null, 2), error: errorMcps }
    let servidores: ReadonlySet<string> | null = null
    try {
      servidores = (dm.servidores ?? servidoresPorDefecto)()
    } catch {
      servidores = null
    }
    const t = ahora()
    const filas: FilaMcp[] = configMcps.mcps.filter((m) => !m.sincronizacion).map((m) => {
      const uso = registro.mcps[m.id]
      const configurado = servidores === null ? null : m.servidores.some((n) => servidores.has(n))
      return {
        id: m.id,
        nombre: m.nombre,
        importante: m.importante,
        estado: estadoDeUso(uso, t, configMcps.diasAviso),
        at: uso?.at ?? null,
        proyecto: uso?.proyecto ?? null,
        disponible: uso !== undefined ? true : configurado
      }
    })
    // Sincronizacion (engram cloud): se mide al abrir el panel y no se guarda nada; solo booleanos, un conteo y la hora de la comprobacion.
    // Si la fuente falla no se usa su mensaje (podria llevar una URL): queda `sin-medir`.
    const sincronizacion: FilaSync[] = []
    for (const m of configMcps.mcps.filter((x) => x.sincronizacion)) {
      let medida = null
      let causa: CausaSync | null = null
      if (fuenteSync !== null) {
        try {
          medida = medidaValida(await fuenteSync())
        } catch {
          medida = null
        }
        // La causa solo sale como codigo cerrado del medidor real; una fuente inyectada sin causa queda `no-medida`.
        if (medida === null) causa = causaDe(fuenteSync)
      } else {
        causa = 'no-medida'
      }
      sincronizacion.push({
        id: m.id,
        nombre: m.nombre,
        importante: m.importante,
        estado: estadoDeSync(medida),
        configurado: medida?.configurado ?? null,
        tokenListo: medida?.tokenListo ?? null,
        enrolados: medida?.enrolados ?? null,
        ultimoSync: medida?.ultimoSync ?? null,
        comprobadoEn: medida === null ? null : t,
        causa: medida === null ? causa ?? 'no-medida' : null
      })
    }
    return { maquina: aliasMaquina, diasAviso: configMcps.diasAviso, filas, sincronizacion, ...estadoHistorial(), registro: JSON.stringify(registro, null, 2), error: null }
  })

  // Activacion explicita y posterior a la importacion del bot: esta via SI deja el ciclo activo.
  // La importacion (export-bot/kaizen/LEEME.md) crea la automatizacion desactivada.
  const activarCiclo = async (): Promise<string> => {
    const aviso = async (body: string): Promise<string> => {
      await orca.host.call('notifications.show', { title: 'Kaizen: ciclo semanal', body })
      return body
    }
    const { automations, truncated } = await orca.host.call('automation.list', {})
    const avisoLista = truncated
      ? ' Aviso: la lista de automatizaciones viene truncada; puede haber copias que no se ven.'
      : ''
    const existentes = automations.filter(esKaizen)
    if (existentes.some((a) => a.enabled)) {
      const nombres = existentes.filter((a) => a.enabled).map((a) => a.name).join(', ')
      return aviso(`El ciclo Kaizen (${nombres}) ya existe y esta activo; no se crea un duplicado.${avisoLista}`)
    }
    const desactivada = existentes.find(esElSemanal)
    if (desactivada) {
      // Ciclo semanal importado en pausa: esta activacion es la decision explicita del Owner.
      await orca.host.call('notifications.show', {
        title: 'Kaizen: ciclo semanal',
        body: 'El ciclo existe desactivado. Se va a ACTIVAR (lunes 08:00 America/Bogota); si no es lo que quieres, desactivalo en Automatizaciones.'
      })
      const { updated } = await orca.host.call('automation.update', {
        automationId: desactivada.id,
        enabled: true
      })
      return aviso(
        updated
          ? `Ciclo activado: corre los lunes a las 08:00 (${CICLO_ZONA}).${avisoLista}`
          : `No se activo el ciclo: la accion no se pudo completar; sigue desactivado. Habilitalo en Automatizaciones.${avisoLista}`
      )
    }
    if (existentes.length > 0) {
      return aviso(
        `Ya hay un ciclo Kaizen configurado en este Orca pero desactivado (${existentes.map((a) => a.name).join(', ')}); no se crea otro. Activalo en Automatizaciones.${avisoLista}`
      )
    }
    if (truncated) {
      return aviso(
        'La lista de automatizaciones viene truncada: no se puede asegurar que el ciclo no exista. No se crea nada; revisa Automatizaciones en Orca.'
      )
    }
    const nombreProyecto = String((await orca.settings.get('proyecto')) ?? PROYECTO_POR_DEFECTO)
    const { projects } = await orca.host.call('project.list', {})
    const proyecto = projects.find((p) => p.name === nombreProyecto && !p.hidden)
    if (!proyecto) {
      return aviso(`No hay un proyecto de Orca llamado "${nombreProyecto}"; ajusta "Proyecto del repo" (clave \`proyecto\`) en los ajustes del plugin Kaizen Method y repite el comando.`)
    }
    // Sin workspaceId la automatizacion crea un workspace nuevo en cada corrida.
    await orca.host.call('automation.create', {
      name: CICLO_NOMBRE,
      prompt: CICLO_PROMPT,
      agent: CICLO_AGENTE,
      projectId: proyecto.id,
      ...(proyecto.hostId ? { hostId: proyecto.hostId } : {}),
      schedule: CICLO_HORARIO,
      timezone: CICLO_ZONA,
      enabled: true,
      creationKey: CICLO_CLAVE
    })
    return aviso(`Ciclo creado y ACTIVO: lunes 08:00 (${CICLO_ZONA}), agente ${CICLO_AGENTE}, workspace nuevo por corrida.`)
  }

  orca.commands.register('kaizen.activarCiclo', activarCiclo)

  orca.commands.register('kaizen.estadoCiclo', async () => {
    const { automations, truncated } = await orca.host.call('automation.list', {})
    // Solo los ciclos `Kaizen ·` (diarios o semanales): las demas automatizaciones del Orca no son asunto del metodo.
    const ciclos = automations.filter(esKaizen)
    const lineas =
      ciclos.length === 0
        ? [SIN_CICLO]
        : ciclos.map(
            (a) => `${a.name} (${a.enabled ? 'activa' : 'desactivada'}): proxima ${fecha(a.nextRunAt)}; ultima ${fecha(a.lastRunAt)}`
          )
    if (truncated) lineas.push('Aviso: la lista viene truncada; puede haber copias del ciclo que no se ven.')
    const cuerpo = lineas.join('\n')
    await orca.host.call('notifications.show', { title: 'Kaizen: estado del ciclo', body: cuerpo })
    return cuerpo
  })

  // Panel lateral: mismo criterio de identificacion de ciclos que el comando de estado (esKaizen).
  orca.panels.handle('kaizen.estado', async (): Promise<EstadoPanel> => {
    await cargados
    const { automations, truncated } = await orca.host.call('automation.list', {})
    const ciclos = automations.filter(esKaizen).map(vistaDeCiclo)
    return {
      leidoEn: corta(Date.now()) ?? '',
      ciclos,
      truncated,
      vetos,
      guardia: { reglas: resumenDeReglas(), locales: extras.length, inspeccionados, vetosTotal }
    }
  })

  // Flota: workspaces de todos los hosts que este Orca alcanza, con su estado. Solo lectura.
  // Cada lectura se aisla (un fallo de una no tumba la otra) y los campos se normalizan: Orca puede devolver
  // carpetas sin rama ni proyecto, estados nulos o ausentes, ramas vacias o un hostId nulo.
  orca.panels.handle('kaizen.flota', async (): Promise<EstadoFlota> => {
    const [lecturaWs, lecturaPr] = await Promise.allSettled([
      orca.host.call('workspace.list', { includeStatus: true }),
      orca.host.call('project.list', {})
    ])
    const avisos: string[] = []
    const motivo = (e: unknown): string => MENSAJES_ERROR[categoriaDe(e, 'consulta_fallida')]
    const lecturaOk = lecturaWs.status === 'fulfilled'
    if (lecturaWs.status === 'rejected') {
      escribir(textoDeFallo('workspace.list no respondio', lecturaWs.reason, 'consulta_fallida'))
      avisos.push(`No se pudo leer workspace.list: ${motivo(lecturaWs.reason)}`)
    }
    if (lecturaPr.status === 'rejected') {
      escribir(textoDeFallo('project.list no respondio', lecturaPr.reason, 'consulta_fallida'))
      avisos.push(`No se pudo leer project.list: ${motivo(lecturaPr.reason)}`)
    }
    const lista = lecturaWs.status === 'fulfilled' ? lecturaWs.value : undefined
    const workspaces = Array.isArray(lista?.workspaces) ? lista.workspaces.filter((w) => w !== null && typeof w === 'object') : []
    const proyectosLeidos = lecturaPr.status === 'fulfilled' ? lecturaPr.value : undefined
    const proyectos = Array.isArray(proyectosLeidos?.projects) ? proyectosLeidos.projects.filter((p) => p !== null && typeof p === 'object') : []
    const texto = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null)
    const hostDe = (v: unknown): string => texto(v) ?? 'local'
    const nombreDe = (id: unknown): string | undefined => proyectos.find((p) => p.id === id)?.name
    const filas: FilaFlota[] = workspaces.map((w, i) => {
      const estadoCrudo = texto(w.status?.state)
      const id = texto(w.id) ?? `sin-id-${i}`
      return {
        id,
        host: etiquetaDeHost(hostDe(w.hostId)),
        proyecto: texto(w.project) ?? texto(nombreDe(w.projectId)) ?? texto(w.name) ?? '-',
        workspace: texto(w.name) ?? id,
        rama: texto(w.branch) ?? '-',
        estado: estadoCrudo !== null && estadoCrudo in RANGO_ESTADO ? estadoCrudo : 'inactive',
        lastActivityAt: typeof w.status?.lastActivityAt === 'number' ? w.status.lastActivityAt : null
      }
    })
    const rango = (e: string): number => RANGO_ESTADO[e] ?? 5
    filas.sort((a, b) => rango(a.estado) - rango(b.estado) || (b.lastActivityAt ?? 0) - (a.lastActivityAt ?? 0))
    // Nodos distintos por el hostId COMPLETO: la etiqueta se recorta a 24 caracteres y dos hosts largos con el mismo prefijo no deben colapsar en uno.
    const hosts = new Set<string>([...workspaces.map((w) => hostDe(w.hostId)), ...proyectos.map((p) => hostDe(p.hostId))])
    return {
      filas: filas.slice(0, MAX_FILAS_FLOTA),
      ocultas: Math.max(0, filas.length - MAX_FILAS_FLOTA),
      nodos: Math.max(1, hosts.size),
      enEjecucion: filas.filter((f) => f.estado === 'working').length,
      piden: filas.filter((f) => f.estado === 'permission').length,
      truncated: lista?.truncated === true || proyectosLeidos?.truncated === true || lecturaPr.status === 'rejected',
      statusTruncated: lista?.statusTruncated === true,
      soloLocal: filas.every((f) => f.host === 'local'),
      lecturaOk,
      avisos
    }
  })

  orca.panels.handle('kaizen.abrir', async ({ workspaceId }) => {
    try {
      await orca.host.call('workspace.open', { workspaceId })
      return { mensaje: 'Workspace abierto.' }
    } catch (error) {
      return { mensaje: textoDeFallo('No se pudo abrir el workspace', error, 'accion_fallida') }
    }
  })

  // El boton hace exactamente lo que el comando de paleta: misma funcion, mismas guardas y mismos mensajes.
  orca.panels.handle('kaizen.activar', async () => {
    try {
      return { mensaje: await activarCiclo() }
    } catch (error) {
      return { mensaje: textoDeFallo('No se pudo activar el ciclo', error, 'accion_fallida') }
    }
  })

  registrarRemoto(orca, cli, { esKaizen, vistaDeCiclo, corta, etiquetaDeHost, rango: (e) => RANGO_ESTADO[e] ?? 5, maxFilas: MAX_FILAS_FLOTA })
}
