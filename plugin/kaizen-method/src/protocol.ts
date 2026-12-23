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

declare module 'orca' {
  interface PluginRequests {
    'kaizen.estado': { input: Record<string, never>; output: EstadoPanel }
    'kaizen.activar': { input: Record<string, never>; output: { mensaje: string } }
    'kaizen.flota': { input: Record<string, never>; output: EstadoFlota }
    'kaizen.abrir': { input: { workspaceId: string }; output: { mensaje: string } }
  }
}
