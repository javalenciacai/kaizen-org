// Uso real de los MCP leido del historial local de Claude Code (`~/.claude/projects/**/*.jsonl`), para los agentes que NO emiten
// `agent.tool.after` (los lanzados fuera de una terminal de Orca: Claude Code en VS Code, en una terminal externa o en Claude Desktop).
//
// Privacidad: cada linea del historial trae prompts, rutas, argumentos y resultados. De ella se extraen SOLO tres datos: el nombre de la
// herramienta (para resolver el id canonico del MCP), la hora y el ultimo segmento del directorio de trabajo (nombre corto de proyecto).
// El resto de la linea se descarta en el acto: no se guarda, no se muestra, no se registra y ningun error lleva texto del archivo.
// Es un analisis estructurado (JSON), no una busqueda de patrones: una linea cuenta si y solo si es un mensaje del asistente con un
// bloque `tool_use` cuyo `name` es `mcp__<servidor>__<herramienta>` de un servidor de la lista curada.
import { idDeHerramienta, nombreCorto, type McpDef } from './mcps'

/** Cuanto hacia atras se mira: un archivo no modificado en estos dias no se lee. Un uso mas antiguo sale como «Sin uso registrado». */
export const VENTANA_DIAS = 30
/** Un archivo mayor que esto no se lee (el mayor visto en una maquina real con 30 dias de uso fue de 26 MiB). */
export const MAX_ARCHIVO = 64 * 1024 * 1024
/** Plazo total de un barrido: pasado el plazo se devuelve lo leido hasta ahi y el resto se retoma en el siguiente. */
export const PLAZO_BARRIDO_MS = 20_000

export type UsoLeido = { id: string; at: number; proyecto: string }

export type ArchivoHistorial = { ruta: string; tamano: number; modificado: number }

/** Acceso al disco, inyectable. Solo nombres de archivo y metadatos; el contenido se pide por separado y solo en memoria. */
export type DepsHistorial = {
  /** Archivos `.jsonl` bajo la raiz del historial (recursivo). Vacio si la raiz no existe. */
  listar: () => Promise<ArchivoHistorial[]>
  leer: (ruta: string) => Promise<string>
  ahora: () => number
}

/** Usos de una linea del historial: uno por cada bloque `tool_use` de un MCP vigente. Una linea que no cumple la forma da `[]`. */
export function usosDeLinea(linea: string, mcps: readonly McpDef[]): UsoLeido[] {
  let o: unknown
  try {
    o = JSON.parse(linea)
  } catch {
    return []
  }
  const r = o as { type?: unknown; timestamp?: unknown; cwd?: unknown; message?: { content?: unknown } } | null
  if (r === null || typeof r !== 'object' || r.type !== 'assistant' || typeof r.timestamp !== 'string') return []
  const content = r.message?.content
  if (!Array.isArray(content)) return []
  const at = Date.parse(r.timestamp)
  if (!Number.isFinite(at)) return []
  const salida: UsoLeido[] = []
  for (const bloque of content) {
    const b = bloque as { type?: unknown; name?: unknown } | null
    if (b === null || typeof b !== 'object' || b.type !== 'tool_use') continue
    const id = idDeHerramienta(b.name, mcps)
    if (id !== null) salida.push({ id, at, proyecto: nombreCorto(r.cwd) })
  }
  return salida
}

/**
 * Crea el lector del historial: cada llamada devuelve el uso mas reciente por MCP de los archivos nuevos o cambiados desde la llamada
 * anterior (en memoria, por ruta, tamano y fecha de modificacion; nada de eso se guarda). El primer barrido lee todo lo que cae en la ventana.
 */
export function crearLectorHistorial(deps: DepsHistorial, mcps: readonly McpDef[]): () => Promise<Record<string, UsoLeido>> {
  const vistos = new Map<string, string>()
  let enCurso: Promise<Record<string, UsoLeido>> | null = null
  const barrer = async (): Promise<Record<string, UsoLeido>> => {
    const inicio = deps.ahora()
    const limite = inicio - VENTANA_DIAS * 86_400_000
    const mejores: Record<string, UsoLeido> = {}
    const archivos = (await deps.listar()).filter((a) => a.modificado >= limite && a.tamano <= MAX_ARCHIVO).sort((a, b) => b.modificado - a.modificado)
    for (const a of archivos) {
      if (deps.ahora() - inicio > PLAZO_BARRIDO_MS) break
      const marca = `${a.tamano}:${a.modificado}`
      if (vistos.get(a.ruta) === marca) continue
      try {
        const texto = await deps.leer(a.ruta)
        for (const linea of texto.split('\n')) {
          // Descarte barato antes de analizar el JSON: el nombre de una herramienta MCP lleva siempre el prefijo `mcp__` en el texto de la linea.
          if (!linea.includes('mcp__')) continue
          for (const u of usosDeLinea(linea, mcps)) {
            const p = mejores[u.id]
            if (p === undefined || u.at >= p.at) mejores[u.id] = u
          }
        }
        vistos.set(a.ruta, marca)
      } catch {
        // Un archivo ilegible se salta sin mensaje (el error podria llevar su ruta) y se reintenta en el siguiente barrido.
      }
    }
    return mejores
  }
  return () => {
    if (enCurso === null) enCurso = barrer().finally(() => (enCurso = null))
    return enCurso
  }
}
