// Lectura de la maquina para los MCP obligatorios: la lista curada del repo y los servidores MCP configurados.
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, sep } from 'node:path'
import { readdir, readFile, stat } from 'node:fs/promises'
import type { ArchivoHistorial, DepsHistorial } from './historial'

export type DepsMcps = {
  /** Contenido de mcps-obligatorios.json. */
  leerConfig?: () => string
  /** Nombres de los servidores MCP configurados en esta maquina, o `null` si no se pudo leer. Solo nombres. */
  servidores?: () => ReadonlySet<string> | null
  /**
   * Medida de la sincronizacion de engram cloud (solo booleanos y conteos), o `null` si no se pudo medir.
   * Sin valor (`undefined`) se usa el medidor real (`engramsync.ts`: ejecuta `engram cloud status`, Bloque C aprobado). `null` lo desactiva
   * (las pruebas lo usan para no ejecutar nada). Ver el README.
   */
  sincronizacion?: (() => Promise<unknown>) | null
  /**
   * Acceso al historial local de Claude Code, de donde se lee el uso de los agentes que no emiten `agent.tool.after` (ver `historial.ts`).
   * Sin valor (`undefined`) se usa el real (`~/.claude/projects`); `null` lo desactiva (las pruebas lo usan para no leer el disco). Ver el README.
   */
  historial?: Omit<DepsHistorial, 'ahora'> | null
  /** Nombre del equipo, como respaldo del alias. */
  equipo?: () => string
  ahora?: () => number
}

export function leerConfigPorDefecto(): string {
  return readFileSync(new URL('../mcps-obligatorios.json', import.meta.url), 'utf8')
}

/** Nombres de los servidores MCP de la configuracion de Claude Code de esta maquina. Lee el archivo y conserva solo las claves. */
export function servidoresPorDefecto(): ReadonlySet<string> | null {
  try {
    const crudo = JSON.parse(readFileSync(`${homedir()}${sep}.claude.json`, 'utf8')) as { mcpServers?: unknown; projects?: unknown }
    const nombres = new Set<string>()
    const tomar = (v: unknown): void => {
      if (v !== null && typeof v === 'object') for (const k of Object.keys(v)) nombres.add(k)
    }
    tomar(crudo.mcpServers)
    if (crudo.projects !== null && typeof crudo.projects === 'object') {
      for (const p of Object.values(crudo.projects as Record<string, { mcpServers?: unknown } | null>)) tomar(p?.mcpServers)
    }
    return nombres
  } catch {
    return null
  }
}

const MAX_PROFUNDIDAD = 6
const MAX_ARCHIVOS = 20_000

/** Directorio de proyectos de Claude Code: `CLAUDE_CONFIG_DIR/projects` si esa variable es una ruta absoluta; si no, `~/.claude/projects`. */
function raizHistorial(): string {
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {}
  const configurado = env.CLAUDE_CONFIG_DIR
  const base = typeof configurado === 'string' && /^(?:[A-Za-z]:[\\/]|\/)/.test(configurado) ? configurado : join(homedir(), '.claude')
  return join(base, 'projects')
}

/** Lector real del historial: recorre `projects/` (acotado en profundidad y cantidad) y lee un archivo a la vez, de forma asincrona. */
export function historialPorDefecto(): Omit<DepsHistorial, 'ahora'> {
  const raiz = raizHistorial()
  return {
    listar: async () => {
      const salida: ArchivoHistorial[] = []
      const recorrer = async (dir: string, nivel: number): Promise<void> => {
        if (nivel > MAX_PROFUNDIDAD || salida.length >= MAX_ARCHIVOS) return
        let entradas
        try {
          entradas = await readdir(dir, { withFileTypes: true })
        } catch {
          return
        }
        for (const e of entradas) {
          const ruta = join(dir, e.name)
          if (e.isDirectory()) await recorrer(ruta, nivel + 1)
          else if (e.isFile() && e.name.endsWith('.jsonl') && salida.length < MAX_ARCHIVOS) {
            try {
              const st = await stat(ruta)
              salida.push({ ruta, tamano: st.size, modificado: st.mtimeMs })
            } catch {
              // archivo que desaparecio entre el listado y la lectura
            }
          }
        }
      }
      await recorrer(raiz, 0)
      return salida
    },
    leer: (ruta) => readFile(ruta, 'utf8')
  }
}
