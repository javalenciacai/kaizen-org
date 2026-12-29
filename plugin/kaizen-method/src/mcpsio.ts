// Lectura de la maquina para los MCP obligatorios: la lista curada del repo y los servidores MCP configurados.
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { sep } from 'node:path'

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
