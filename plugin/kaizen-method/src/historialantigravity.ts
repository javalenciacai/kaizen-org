// Uso real de los MCP leido del historial local de Antigravity (`agy`) LANZADO POR ORCA: `<config>/orca/agy-sessions/<agente>/brain/<conversacion>/
// .system_generated/logs/transcript.jsonl`. Misma privacidad y mismos topes que `historial.ts` (que lee los bloques).
//
// Cada linea del transcript es un JSON `{ step_index, source, type, status, created_at, tool_calls? }`. Una llamada MCP es un paso del modelo
// con `tool_calls: [{ name: 'call_mcp_tool', args: { ServerName, ToolName, Arguments } }]`; `ServerName` y `ToolName` vienen como texto JSON
// (con comillas). De todo ello se extraen SOLO el nombre del servidor (para resolver el id canonico) y la hora (`created_at`, UTC); el
// transcript no trae directorio de trabajo, asi que el proyecto es siempre «sin proyecto». `Arguments`, prompts y resultados se descartan en el acto.
//
// Limites declarados: solo cubre el agy que lanza Orca (el que corre fuera de Orca guarda su historial bajo la carpeta de Gemini del usuario, que
// el plugin no lee) y el paso solo dice `DONE`: una llamada que fallo no se distingue de una que salio bien.
import { idDeServidor, nombreDeCwd, type McpDef } from './mcps'
import type { FuenteLineas, UsoLeido, VentanaTiempo } from './historial'

/** Valor de texto de un argumento del transcript: viene como texto JSON con comillas; si no lo es, se toma tal cual. `null` si no es texto. */
function textoDe(valor: unknown): string | null {
  if (typeof valor !== 'string') return null
  try {
    const t: unknown = JSON.parse(valor)
    return typeof t === 'string' ? t : valor
  } catch {
    return valor
  }
}

type Llamada = { name?: unknown; args?: { ServerName?: unknown; ToolName?: unknown } | null }
type Linea = { status?: unknown; created_at?: unknown; tool_calls?: unknown }

/** Usos de una linea del transcript: uno por cada `call_mcp_tool` de un paso `DONE` cuya hora cae en la ventana y cuyo servidor es de la lista. */
export function analizadorAntigravity(mcps: readonly McpDef[], ventana: VentanaTiempo): (linea: string) => UsoLeido[] {
  const proyecto = nombreDeCwd(undefined) // el transcript no trae directorio de trabajo: por la funcion unica da siempre «sin proyecto»
  return (texto) => {
    let o: unknown
    try {
      o = JSON.parse(texto)
    } catch {
      return []
    }
    const r = o as Linea | null
    if (r === null || typeof r !== 'object' || r.status !== 'DONE' || typeof r.created_at !== 'string' || !Array.isArray(r.tool_calls)) return []
    const at = Date.parse(r.created_at)
    if (!Number.isFinite(at) || at < ventana.desde || at > ventana.hasta) return []
    const salida: UsoLeido[] = []
    for (const llamada of r.tool_calls as unknown[]) {
      const c = llamada as Llamada | null
      if (c === null || typeof c !== 'object' || c.name !== 'call_mcp_tool' || c.args === null || typeof c.args !== 'object') continue
      const servidor = textoDe(c.args.ServerName)
      const herramienta = textoDe(c.args.ToolName)
      if (servidor === null || herramienta === null || herramienta === '') continue
      const id = idDeServidor(servidor, mcps)
      if (id !== null) salida.push({ id, at, proyecto })
    }
    return salida
  }
}

/** Fuente del historial de Antigravity: el prefiltro descarta toda linea que no mencione la herramienta de llamadas MCP. */
export const FUENTE_ANTIGRAVITY: FuenteLineas = {
  prefiltros: ['call_mcp_tool'],
  analizador: analizadorAntigravity
}
