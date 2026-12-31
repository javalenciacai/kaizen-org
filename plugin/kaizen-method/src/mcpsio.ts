// Lectura de la maquina para los MCP obligatorios: la lista curada del repo y los servidores MCP configurados.
import { constants, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, sep } from 'node:path'
import { lstat, open, readdir, realpath, type StatNodeBig } from 'node:fs/promises'
import type { ArchivoAbierto, ArchivoHistorial, DepsHistorial, Omisiones } from './historial'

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

export const MAX_PROFUNDIDAD = 6
export const MAX_ARCHIVOS = 20_000
export const MAX_ENTRADAS = 100_000

/**
 * Metadatos de un archivo: identidad (`dev` e `ino`, enteros grandes para no perder precision: un `ino` de 64 bits no cabe en un `number`),
 * tamano y si es un enlace, un archivo regular y con cuantos nombres.
 */
export type StatArchivo = { size: number; mtimeMs: number; dev: bigint; ino: bigint; nlink: number; enlace: boolean; archivo: boolean }

/** Descriptor ya abierto: se lee y se mide SOLO por el. */
export type DescriptorFs = {
  fstat: () => Promise<StatArchivo>
  leer: (desde: number, largo: number) => Promise<Uint8Array>
  cerrar: () => Promise<void>
}

/** Lo unico que se pide al disco para el historial; inyectable para probar el confinamiento sin tocar el sistema real. */
export type FsHistorial = {
  readdir: (dir: string) => Promise<{ name: string; enlace: boolean; directorio: boolean; archivo: boolean }[]>
  lstat: (ruta: string) => Promise<StatArchivo>
  realpath: (ruta: string) => Promise<string>
  /** Abre solo lectura SIN seguir enlaces (`O_NOFOLLOW` donde exista) y sin bloquear en archivos especiales (`O_NONBLOCK`). */
  abrir: (ruta: string) => Promise<DescriptorFs>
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

/** Un archivo regular, que no es un enlace y con un solo nombre (un enlace duro podria apuntar fuera de la raiz). */
const esArchivoLimpio = (st: StatArchivo): boolean => st.archivo && !st.enlace && st.nlink === 1 && st.ino !== 0n // `ino` 0: el sistema no da identidad (algunos recursos de red), no se puede comparar
const mismaIdentidad = (a: StatArchivo, b: StatArchivo): boolean => a.dev === b.dev && a.ino === b.ino

/**
 * Lector confinado del historial. Listado: no sigue enlaces simbolicos, descarta nombres con separadores o `..`, exige archivos regulares
 * de un solo nombre cuyo `realpath` (igual antes y despues del `lstat`) quede dentro del `realpath` de la raiz (resuelto UNA vez) y anota la identidad.
 * Apertura (`abrir`), contrato "abrir primero, validar despues desde el descriptor": solo archivos del listado; se abre SIN comprobar nada por ruta
 * antes (con `O_NOFOLLOW` donde exista) y todo se valida con lo ya abierto: el `fstat` del descriptor debe ser un archivo regular de un solo nombre
 * con la identidad (`dev`, `ino`) que aprobo el listado; despues, con el descriptor aun abierto, la ruta debe resolverse (`realpath`) dentro de la
 * raiz y su `lstat` debe ser limpio, de la misma identidad y del mismo tamano que el descriptor. Un descriptor abierto impide en Windows renombrar o
 * reemplazar sus carpetas padre (verificado en `windows-local`: `EPERM`), asi que tras abrir ya no cabe sustituir un padre por un enlace; y antes
 * de abrir, un padre sustituido da otro archivo, de otra identidad, que se descarta. Con un solo nombre, la identidad del descriptor es la de un
 * archivo que vive dentro de la raiz. Si algo no coincide se descarta (`null`) sin ningun mensaje con contenido. La lectura es solo por el descriptor.
 */
export function crearHistorialConfinado(fs: FsHistorial, raiz: string): DepsHistorialSinReloj {
  const aprobados = new Map<string, StatArchivo>()
  let raizRealCache: Promise<string> | null = null
  const raizReal = (): Promise<string> => {
    if (raizRealCache === null) {
      raizRealCache = fs.realpath(raiz).catch((e: unknown) => {
        raizRealCache = null // una raiz que aun no existe se reintenta; una que existe se resuelve una sola vez
        throw e
      })
    }
    return raizRealCache
  }
  return {
    listar: async (vencido) => {
      aprobados.clear()
      const salida: ArchivoHistorial[] = []
      const omisiones: Omisiones = {}
      const marcar = (m: 'listado' | 'tiempo'): void => {
        omisiones[m] = (omisiones[m] ?? 0) + 1
      }
      let entradas = 0
      let real: string
      try {
        real = await raizReal()
      } catch {
        return { archivos: [], omisiones }
      }
      let detenido = false
      const recorrer = async (dir: string, nivel: number): Promise<void> => {
        if (detenido) return
        if (nivel > MAX_PROFUNDIDAD) return marcar('listado')
        if (vencido()) {
          detenido = true
          return marcar('tiempo')
        }
        let lista
        try {
          lista = await fs.readdir(dir)
        } catch {
          return
        }
        for (const e of lista) {
          if (detenido) return
          if (salida.length >= MAX_ARCHIVOS || entradas >= MAX_ENTRADAS) {
            detenido = true
            return marcar('listado')
          }
          if (vencido()) {
            detenido = true
            return marcar('tiempo')
          }
          entradas += 1
          if (!nombreSeguro(e.name) || e.enlace) continue
          const ruta = join(dir, e.name)
          if (e.directorio) {
            await recorrer(ruta, nivel + 1)
          } else if (e.archivo && e.name.endsWith('.jsonl')) {
            try {
              // La ruta real se mide antes y despues del `lstat`: un padre sustituido por un enlace a mitad no pasa con ambas dentro y distintas.
              const antes = await fs.realpath(ruta)
              const st = await fs.lstat(ruta)
              if (!esArchivoLimpio(st)) continue
              if (!estaDentro(real, antes) || (await fs.realpath(ruta)) !== antes) continue
              aprobados.set(ruta, st)
              salida.push({ ruta, tamano: st.size, modificado: st.mtimeMs })
            } catch {
              // archivo que desaparecio entre el listado y la lectura
            }
          }
        }
      }
      await recorrer(raiz, 0)
      return { archivos: salida, omisiones }
    },
    abrir: async (ruta): Promise<ArchivoAbierto | null> => {
      const listado = aprobados.get(ruta)
      if (listado === undefined) return null
      let descriptor: DescriptorFs | null = null
      try {
        const real = await raizReal()
        // Un archivo que crece entre el `fstat` y el `lstat` da un tamano distinto: se vuelve a medir, con un tope de intentos fijo.
        for (let intento = 0; intento < 3; intento++) {
          descriptor = await fs.abrir(ruta)
          const abierto = await descriptor.fstat()
          if (!esArchivoLimpio(abierto) || !mismaIdentidad(abierto, listado)) break
          // Con el descriptor abierto: la ruta aun lleva a ese mismo archivo y esta dentro de la raiz.
          if (!estaDentro(real, await fs.realpath(ruta))) break
          const despues = await fs.lstat(ruta)
          if (!esArchivoLimpio(despues) || !mismaIdentidad(despues, abierto)) break
          if (despues.size !== abierto.size) {
            await descriptor.cerrar()
            descriptor = null
            continue
          }
          const d = descriptor
          return { tamano: abierto.size, leer: (desde, largo) => d.leer(desde, largo), cerrar: () => d.cerrar() }
        }
      } catch {
        // cualquier fallo: el archivo se descarta, sin mensaje (podria llevar una ruta)
      }
      if (descriptor !== null) {
        try {
          await descriptor.cerrar()
        } catch {
          // ya cerrado
        }
      }
      return null
    }
  }
}

type DepsHistorialSinReloj = Omit<DepsHistorial, 'ahora'>

/** Acceso real al disco para el historial: `readdir` con tipos (un enlace no es ni archivo ni carpeta), `lstat`, `realpath` y apertura sin seguir enlaces. */
function fsReal(): FsHistorial {
  // Con `bigint: true` el `dev` y el `ino` llegan sin redondeo (un `ino` de NTFS o ReFS puede superar los 53 bits de un `number`).
  const aStat = (st: StatNodeBig): StatArchivo => ({ size: Number(st.size), mtimeMs: Number(st.mtimeMs), dev: st.dev, ino: st.ino, nlink: Number(st.nlink), enlace: st.isSymbolicLink(), archivo: st.isFile() })
  return {
    readdir: async (dir) => (await readdir(dir, { withFileTypes: true })).map((e) => ({ name: e.name, enlace: e.isSymbolicLink(), directorio: e.isDirectory(), archivo: e.isFile() })),
    lstat: async (ruta) => aStat(await lstat(ruta, { bigint: true })),
    realpath: (ruta) => realpath(ruta),
    abrir: async (ruta) => {
      // `O_NOFOLLOW` y `O_NONBLOCK` no existen en Windows: ahi la proteccion es la identidad del descriptor contra la del listado y la comprobacion
      // de la ruta con el descriptor abierto (que ademas ancla las carpetas padre).
      const banderas = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)
      const fh = await open(ruta, banderas)
      return {
        fstat: async () => aStat(await fh.stat({ bigint: true })),
        leer: async (desde, largo) => {
          const buffer = new Uint8Array(largo)
          const { bytesRead } = await fh.read(buffer, 0, largo, desde)
          return buffer.subarray(0, bytesRead)
        },
        cerrar: () => fh.close()
      }
    }
  }
}

/** Lector real del historial de Claude Code de esta maquina. */
export function historialPorDefecto(): DepsHistorialSinReloj {
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {}
  return crearHistorialConfinado(fsReal(), raizHistorial(env, homedir()))
}
