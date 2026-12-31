// Lectura de la maquina para los MCP obligatorios: la lista curada del repo y los servidores MCP configurados.
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, sep } from 'node:path'
import { lstat, open, readdir, realpath } from 'node:fs/promises'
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
const MAX_ENTRADAS = 100_000

/** Lo unico que se pide al disco para el historial; inyectable para probar el confinamiento sin tocar el sistema real. */
export type FsHistorial = {
  readdir: (dir: string) => Promise<{ name: string; enlace: boolean; directorio: boolean; archivo: boolean }[]>
  lstat: (ruta: string) => Promise<{ size: number; mtimeMs: number; enlace: boolean; archivo: boolean }>
  realpath: (ruta: string) => Promise<string>
  leerBloque: (ruta: string, desde: number, largo: number) => Promise<Uint8Array>
}

/** Directorio de proyectos de Claude Code, de forma determinista: `CLAUDE_CONFIG_DIR/projects` si esa variable es una ruta absoluta; si no, `~/.claude/projects`. */
export function raizHistorial(entorno: Readonly<Record<string, string | undefined>>, casa: string): string {
  const configurado = entorno.CLAUDE_CONFIG_DIR
  const base = typeof configurado === 'string' && /^(?:[A-Za-z]:[\\/]|\/)/.test(configurado) ? configurado : join(casa, '.claude')
  return join(base, 'projects')
}

/** Un nombre de entrada valido es un solo segmento: sin separadores, sin `.` ni `..` y sin caracteres de control. */
export function nombreSeguro(nombre: string): boolean {
  // eslint-disable-next-line no-control-regex
  return nombre !== '' && nombre !== '.' && nombre !== '..' && !/[\\/\u0000-\u001f]/.test(nombre)
}

/** `real` esta estrictamente dentro de `raizReal` (ya resueltas ambas con `realpath`). */
export function estaDentro(raizReal: string, real: string): boolean {
  return real.startsWith(raizReal.endsWith(sep) ? raizReal : `${raizReal}${sep}`)
}

/**
 * Lector confinado del historial: recorre `raiz` sin seguir enlaces simbolicos (ni de archivos ni de carpetas), descarta nombres con
 * separadores o `..`, exige que el `realpath` de cada archivo quede dentro del `realpath` de la raiz y solo deja leer los archivos que listo.
 * Acotado en profundidad, en entradas y en archivos; si un tope corta el listado lo marca como parcial.
 */
export function crearHistorialConfinado(fs: FsHistorial, raiz: string): Omit<DepsHistorial, 'ahora'> {
  const aprobados = new Set<string>()
  return {
    listar: async () => {
      aprobados.clear()
      const salida: ArchivoHistorial[] = []
      let parcial = false
      let entradas = 0
      let raizReal: string
      try {
        raizReal = await fs.realpath(raiz)
      } catch {
        return { archivos: [], parcial: false }
      }
      const recorrer = async (dir: string, nivel: number): Promise<void> => {
        if (nivel > MAX_PROFUNDIDAD) {
          parcial = true
          return
        }
        let lista
        try {
          lista = await fs.readdir(dir)
        } catch {
          return
        }
        for (const e of lista) {
          if (salida.length >= MAX_ARCHIVOS || entradas >= MAX_ENTRADAS) {
            parcial = true
            return
          }
          entradas += 1
          if (!nombreSeguro(e.name) || e.enlace) continue
          const ruta = join(dir, e.name)
          if (e.directorio) {
            await recorrer(ruta, nivel + 1)
          } else if (e.archivo && e.name.endsWith('.jsonl')) {
            try {
              const st = await fs.lstat(ruta)
              if (st.enlace || !st.archivo) continue
              if (!estaDentro(raizReal, await fs.realpath(ruta))) continue
              aprobados.add(ruta)
              salida.push({ ruta, tamano: st.size, modificado: st.mtimeMs })
            } catch {
              // archivo que desaparecio entre el listado y la lectura
            }
          }
        }
      }
      await recorrer(raiz, 0)
      return { archivos: salida, parcial }
    },
    leerBloque: async (ruta, desde, largo) => {
      if (!aprobados.has(ruta)) throw new Error('archivo no listado')
      return fs.leerBloque(ruta, desde, largo)
    }
  }
}

/** Acceso real al disco para el historial: `readdir` con tipos (un enlace no es ni archivo ni carpeta), `lstat`, `realpath` y lectura por bloques. */
function fsReal(): FsHistorial {
  return {
    readdir: async (dir) => (await readdir(dir, { withFileTypes: true })).map((e) => ({ name: e.name, enlace: e.isSymbolicLink(), directorio: e.isDirectory(), archivo: e.isFile() })),
    lstat: async (ruta) => {
      const st = await lstat(ruta)
      return { size: st.size, mtimeMs: st.mtimeMs, enlace: st.isSymbolicLink(), archivo: st.isFile() }
    },
    realpath: (ruta) => realpath(ruta),
    leerBloque: async (ruta, desde, largo) => {
      const fh = await open(ruta, 'r')
      try {
        const buffer = new Uint8Array(largo)
        const { bytesRead } = await fh.read(buffer, 0, largo, desde)
        return buffer.subarray(0, bytesRead)
      } finally {
        await fh.close()
      }
    }
  }
}

/** Lector real del historial de Claude Code de esta maquina. */
export function historialPorDefecto(): Omit<DepsHistorial, 'ahora'> {
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {}
  return crearHistorialConfinado(fsReal(), raizHistorial(env, homedir()))
}
