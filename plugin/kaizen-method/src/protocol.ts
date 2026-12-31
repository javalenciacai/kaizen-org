// Contrato entre el panel y el worker del plugin (se declara una vez y lo incluyen los dos).

export type CicloVista = {
  name: string
  enabled: boolean
  /** Fecha ya formateada en America/Bogota, o `null` si no esta programada. */
  proxima: string | null
  ultima: string | null
  nextRunAt: number | null
  lastRunAt: number | null
}

export type VetoVista = {
  /** Epoch en milisegundos del momento del veto. */
  at: number
  /** Via por la que se aplico: `terminal.send` o `agent.tool.before`. */
  via: string
  /** Forma vetada (los patrones de la fila o el patron local), nunca el comando completo. */
  forma: string
  /** Primera frase del motivo que recibio el agente. */
  motivo: string
}

export type ReglaVista = { id: string; nombre: string; formas: string }

export type GuardiaVista = {
  reglas: ReglaVista[]
  /** Patrones locales del ajuste `patronesProhibidos` (los que no son del metodo). */
  locales: number
  inspeccionados: number
  vetosTotal: number
}

export type EstadoPanel = {
  /** Lectura formateada en America/Bogota. */
  leidoEn: string
  /** Todas las automatizaciones `Kaizen ·` de ESTE Orca (diarias o semanales). */
  ciclos: CicloVista[]
  truncated: boolean
  vetos: VetoVista[]
  guardia: GuardiaVista
}

export type FilaFlota = {
  id: string
  host: string
  proyecto: string
  workspace: string
  rama: string
  estado: string
  lastActivityAt: number | null
}

export type EstadoFlota = {
  filas: FilaFlota[]
  /** Filas que existen y no caben en `filas` (tope de visibles). */
  ocultas: number
  nodos: number
  enEjecucion: number
  piden: number
  /** `workspace.list` o `project.list` vinieron truncados. */
  truncated: boolean
  /** Los estados vienen incompletos: los recuentos pueden quedarse cortos. */
  statusTruncated: boolean
  soloLocal: boolean
  /** `workspace.list` respondio: si es false, los recuentos no son datos reales. */
  lecturaOk: boolean
  /** Motivos legibles de las lecturas que fallaron (vacio si todo respondio). */
  avisos: string[]
}

/** Un Orca que este equipo alcanza: `local` es este Orca; los demas son servidores emparejados (`kind: environment`). */
export type NodoVista = { id: string; etiqueta: string; plataforma: string | null }

export type EstadoNodos = {
  nodos: NodoVista[]
  /** El CLI de Orca respondio: si es false solo hay `Este Orca` y no se pueden observar otros servidores. */
  cli: boolean
  aviso: string | null
}

/** El plugin Kaizen en el nodo observado, segun `plugin list` de ese nodo. */
export type PluginRemoto = { instalado: boolean; estado: string | null; version: string | null; hooks: string[] }

/** Lectura de un servidor emparejado. `error` != null: no se pudo leer nada (desconectado, CLI ausente, id invalido). */
export type EstadoRemoto = {
  environmentId: string
  leidoEn: string
  ciclos: CicloVista[]
  /** `automations list` respondio: si es false, una lista vacia NO significa que no haya ciclos (el motivo esta en `avisos`). */
  ciclosLecturaOk: boolean
  ciclosTruncated: boolean
  flota: EstadoFlota | null
  plugin: PluginRemoto | null
  avisos: string[]
  error: string | null
}

export type FilaMcp = {
  id: string
  nombre: string
  importante: boolean
  /** `sin-uso`: nunca se registro; `antiguo`: ultimo uso hace mas de `diasAviso`; `reciente`: dentro del plazo. */
  estado: 'sin-uso' | 'antiguo' | 'reciente'
  /** Epoch ms del ultimo uso real, o `null`. */
  at: number | null
  /** Nombre corto del ultimo proyecto, o `null`. */
  proyecto: string | null
  /** El servidor esta configurado en esta maquina (`null`: no se pudo comprobar). Un MCP con uso registrado cuenta como disponible. */
  disponible: boolean | null
}

/** Salud de la sincronizacion (engram cloud). Solo booleanos y conteos: nunca la URL del servidor ni el token. */
/** Por que no se pudo medir engram cloud, como codigo cerrado (nunca texto de la salida del CLI). `no-medida`: la fuente no entrego causa. */
export type CausaSync = 'no-instalado' | 'plazo' | 'salida' | 'fallo' | 'no-medida'

export type FilaSync = {
  id: string
  nombre: string
  importante: boolean
  /** `alerta`: sin configurar, sin token o sin proyectos enrolados; `sin-medir`: esta maquina no tiene fuente de medida. */
  estado: 'ok' | 'alerta' | 'sin-medir'
  configurado: boolean | null
  tokenListo: boolean | null
  enrolados: number | null
  /** Epoch ms de la ultima sincronizacion, solo si el CLI la expone. */
  ultimoSync: number | null
  /** Epoch ms de esta comprobacion (no se guarda), o `null` si no se midio. */
  comprobadoEn: number | null
  /** Solo con `estado: 'sin-medir'`: la causa exacta del fallo; `null` si se midio. */
  causa: CausaSync | null
}

export type EstadoMcps = {
  maquina: string
  diasAviso: number
  filas: FilaMcp[]
  /** Entradas de tipo `sincronizacion` de la lista curada (engram cloud). */
  sincronizacion: FilaSync[]
  /** Fuentes de historial local que se leen en esta maquina (ademas del hook de Orca), cada una con lo que su ultimo barrido dejo sin leer (solo categoria y cantidad). */
  fuentesHistorial: { fuente: 'claude-code' | 'codex' | 'antigravity'; omisiones: { motivo: string; cantidad: number }[] }[]
  /** Algun barrido del historial local (Claude Code o Codex) se corto por un tope (listado, bytes, lineas o tiempo) o solo vio la cola de un archivo grande: el uso puede estar incompleto. */
  historialParcial: boolean
  /** Por que quedo algo sin leer: solo categoria y cantidad, nunca contenido ni rutas. Vacio si `historialParcial` es falso. */
  historialOmisiones: { motivo: string; cantidad: number }[]
  /** Registro de esta maquina en el formato consolidable (sin contenido, sin rutas). */
  registro: string
  /** No se pudo leer o validar mcps-obligatorios.json: no hay lista y el motivo va aqui. */
  error: string | null
}

declare module 'orca' {
  interface PluginRequests {
    'kaizen.estado': { input: Record<string, never>; output: EstadoPanel }
    'kaizen.activar': { input: Record<string, never>; output: { mensaje: string } }
    'kaizen.flota': { input: Record<string, never>; output: EstadoFlota }
    'kaizen.nodos': { input: Record<string, never>; output: EstadoNodos }
    'kaizen.remoto': { input: { environmentId: string }; output: EstadoRemoto }
    'kaizen.mcps': { input: Record<string, never>; output: EstadoMcps }
    'kaizen.abrir': { input: { workspaceId: string }; output: { mensaje: string } }
  }
}
