// Contrato entre el panel y el worker del plugin (se declara una vez y lo incluyen los dos).

export type CicloVista = {
  name: string
  enabled: boolean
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

export type EstadoPanel = {
  ciclos: CicloVista[]
  truncated: boolean
  vetos: VetoVista[]
}

declare module 'orca' {
  interface PluginRequests {
    'kaizen.estado': { input: Record<string, never>; output: EstadoPanel }
    'kaizen.activar': { input: Record<string, never>; output: { mensaje: string } }
  }
}
