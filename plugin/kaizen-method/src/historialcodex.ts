// Uso real de los MCP leido del historial local de Codex (`~/.codex/sessions/**/rollout-*.jsonl` y los `sessions` de las cuentas de Codex
// de Orca), para el Codex que se usa FUERA de una terminal de Orca. Misma privacidad y mismos topes que `historial.ts` (que lee los bloques).
//
// Cada linea de una sesion de Codex es un JSON `{ timestamp, type, payload }`. Una llamada a una herramienta MCP termina en una linea
// `event_msg` cuyo `payload` es `{ type: 'item_completed', item: { type: 'McpToolCall', server, tool, status, arguments, result, ... } }`.
// El directorio de trabajo viene en `session_meta` (primera linea) y en `turn_context` (una por turno). De todo ello se extraen SOLO el
// nombre del servidor (para resolver el id canonico), la hora de la linea y el ultimo segmento del directorio de trabajo; `tool`,
// `arguments`, `result`, prompts y rutas se descartan en el acto. Es un analisis estructurado (JSON), no una busqueda de patrones.
import { idDeServidor, nombreDeCwd, SIN_PROYECTO, type McpDef } from './mcps'
import type { FuenteLineas, UsoLeido, VentanaTiempo } from './historial'

type Linea = { type?: unknown; timestamp?: unknown; payload?: { type?: unknown; cwd?: unknown; item?: { type?: unknown; server?: unknown; status?: unknown } | null } | null }

/**
 * Analizador de UN archivo de sesion: recuerda el proyecto corto de la ultima linea de contexto vista y da un uso por cada llamada MCP
 * COMPLETADA (`status: 'completed'`; una llamada fallida no demuestra que el MCP se use) cuya hora cae en la ventana.
 * Si la lectura empezo a mitad del archivo y aun no se vio ningun contexto, el proyecto es «sin proyecto».
 */
export function analizadorCodex(mcps: readonly McpDef[], ventana: VentanaTiempo): (linea: string) => UsoLeido[] {
  let proyecto = SIN_PROYECTO
  return (texto) => {
    let o: unknown
    try {
      o = JSON.parse(texto)
    } catch {
      return []
    }
    const r = o as Linea | null
    if (r === null || typeof r !== 'object') return []
    const p = r.payload
    if (p === null || p === undefined || typeof p !== 'object') return []
    if (r.type === 'session_meta' || r.type === 'turn_context') {
      if (typeof p.cwd === 'string') proyecto = nombreDeCwd(p.cwd)
      return []
    }
    if (r.type !== 'event_msg' || p.type !== 'item_completed' || typeof r.timestamp !== 'string') return []
    const item = p.item
    if (item === null || item === undefined || typeof item !== 'object' || item.type !== 'McpToolCall' || item.status !== 'completed') return []
    const at = Date.parse(r.timestamp)
    if (!Number.isFinite(at) || at < ventana.desde || at > ventana.hasta) return []
    const id = idDeServidor(item.server, mcps)
    return id === null ? [] : [{ id, at, proyecto }]
  }
}

/** Fuente del historial de Codex. Los prefiltros son los tres tipos de linea que importan; el resto del archivo ni se analiza. */
export const FUENTE_CODEX: FuenteLineas = {
  prefiltros: ['"McpToolCall"', '"turn_context"', '"session_meta"'],
  analizador: analizadorCodex
}
