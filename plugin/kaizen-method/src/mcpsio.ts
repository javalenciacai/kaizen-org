// Lectura de la maquina para los MCP obligatorios: la lista curada del repo y los servidores MCP configurados.
import { constants, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join, sep } from 'node:path'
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
  /**
   * Acceso al historial local de Codex (`~/.codex/sessions` y las cuentas de Codex de Orca), de donde se lee el uso de Codex fuera de Orca (ver `historialcodex.ts`).
   * Sin valor (`undefined`) se usa el real, SALVO que se haya inyectado `historial` (las pruebas que inyectan el de Claude Code no leen el disco de Codex);
   * `null` lo desactiva.
   */
  historialCodex?: Omit<DepsHistorial, 'ahora'> | null
  /** Carpeta personal del usuario (por defecto la del sistema): un proyecto con ese nombre no es un proyecto. */
  casa?: () => string
  /**
   * Acceso al historial local de Antigravity lanzado por Orca (`<config>/orca/agy-sessions`, ver `historialantigravity.ts`). Mismas reglas que `historialCodex`:
   * sin valor se usa el real, salvo que se haya inyectado `historial`; `null` lo desactiva.
   */
  historialAntigravity?: Omit<DepsHistorial, 'ahora'> | null
  /** Nombre del equipo, como respaldo del alias. */
  equipo?: () => string
  /** Plataforma del plugin (`process.platform`); decide si las rutas de los workspaces se comparan sin distinguir mayusculas (solo `win32`). */
  plataforma?: () => string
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
  /** Ruta real del propio descriptor donde el sistema la da (Linux: `/proc/self/fd`); `null` donde Node no la ofrece (Windows, macOS). */
  rutaReal?: () => Promise<string | null>
}

/** Lo unico que se pide al disco para el historial; inyectable para probar el confinamiento sin tocar el sistema real. */
export type FsHistorial = {
  readdir: (dir: string) => Promise<{ name: string; enlace: boolean; directorio: boolean; archivo: boolean }[]>
  lstat: (ruta: string) => Promise<StatArchivo>
  realpath: (ruta: string) => Promise<string>
  /** Abre solo lectura SIN seguir enlaces (`O_NOFOLLOW` donde exista) y sin bloquear en archivos especiales (`O_NONBLOCK`). */
  abrir: (ruta: string) => Promise<DescriptorFs>
}

/** Gramatica de rutas de una plataforma: la que decide si un valor del entorno es una ruta absoluta. */
export type PlataformaRuta = 'posix' | 'win32'
/** Plataforma EN EJECUCION: `win32` en Windows y `posix` en Linux y macOS. Es la unica gramatica con la que se decide si una ruta es absoluta. */
export const plataformaDeEjecucion = (): PlataformaRuta => ((globalThis as { process?: { platform?: string } }).process?.platform === 'win32' ? 'win32' : 'posix')
/** Tope de largo de una ruta del entorno: algo mas largo no es una carpeta de configuracion. */
const MAX_RUTA = 4096

/**
 * La unica comprobacion de ruta absoluta: el valor es texto de a lo sumo `MAX_RUTA`, sin caracteres de control (NUL incluido) y absoluto SEGUN LA
 * GRAMATICA DE LA PLATAFORMA en ejecucion (`/...` en posix; `X:\...` o `X:/...` en Windows). Una ruta relativa, vacia o con formato de otra plataforma
 * es `null`: nunca se resuelve contra el directorio de trabajo.
 */
export function rutaAbsolutaDe(valor: unknown, plataforma: PlataformaRuta = plataformaDeEjecucion()): string | null {
  if (typeof valor !== 'string' || valor.length > MAX_RUTA || /[\u0000-\u001f\u007f]/.test(valor)) return null
  return (plataforma === 'win32' ? /^[A-Za-z]:[\\/]/ : /^\/(?!\/)/).test(valor) ? valor : null
}

/**
 * La unica resolucion de raiz de una fuente: la carpeta que da la variable de entorno SI es una ruta absoluta de la plataforma; si no (ausente, vacia,
 * relativa, con NUL o de otra plataforma), el fallback documentado bajo la carpeta personal `casa`, que tambien debe ser absoluta. Sin ninguna de las
 * dos es `null` y la fuente no lee nada.
 */
function resolverRaiz(entorno: Readonly<Record<string, string | undefined>>, variable: string, casa: string, respaldo: string, resto: readonly string[], plataforma: PlataformaRuta): string | null {
  const base = rutaAbsolutaDe(entorno[variable], plataforma) ?? (rutaAbsolutaDe(casa, plataforma) === null ? null : join(casa, respaldo))
  return base === null ? null : join(base, ...resto)
}

type Entorno = Readonly<Record<string, string | undefined>>

/** Directorio de proyectos de Claude Code: `CLAUDE_CONFIG_DIR/projects` si esa variable es una ruta absoluta; si no, `~/.claude/projects`. */
export function raizHistorial(entorno: Entorno, casa: string, plataforma: PlataformaRuta = plataformaDeEjecucion()): string | null {
  return resolverRaiz(entorno, 'CLAUDE_CONFIG_DIR', casa, '.claude', ['projects'], plataforma)
}

/** Carpeta de sesiones de Codex: `CODEX_HOME/sessions` si esa variable es una ruta absoluta; si no, `~/.codex/sessions`. */
export function raizCodex(entorno: Entorno, casa: string, plataforma: PlataformaRuta = plataformaDeEjecucion()): string | null {
  return resolverRaiz(entorno, 'CODEX_HOME', casa, '.codex', ['sessions'], plataforma)
}

/** Carpeta de las cuentas de Codex de Orca (`<config>/orca/codex-accounts`): `XDG_CONFIG_HOME` si es una ruta absoluta; si no, `~/.config`. */
export function raizCuentasCodexOrca(entorno: Entorno, casa: string, plataforma: PlataformaRuta = plataformaDeEjecucion()): string | null {
  return resolverRaiz(entorno, 'XDG_CONFIG_HOME', casa, '.config', ['orca', 'codex-accounts'], plataforma)
}

/** Carpeta de las sesiones de los agy (Antigravity) que lanza Orca (`<config>/orca/agy-sessions`): `XDG_CONFIG_HOME` si es una ruta absoluta; si no, `~/.config`. */
export function raizAntigravityOrca(entorno: Entorno, casa: string, plataforma: PlataformaRuta = plataformaDeEjecucion()): string | null {
  return resolverRaiz(entorno, 'XDG_CONFIG_HOME', casa, '.config', ['orca', 'agy-sessions'], plataforma)
}

/** Forma del historial de Antigravity: `<agente>/brain/<conversacion>/.system_generated/logs/transcript.jsonl`; nada mas se recorre. */
export const FORMA_ANTIGRAVITY: FormaListado = { ruta: [null, 'brain', null, '.system_generated', 'logs'], archivo: 'transcript.jsonl' }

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
 * Forma fija del listado: por defecto se recorre todo el arbol y se listan los `*.jsonl`. Con una forma solo se desciende por la ruta esperada
 * (`ruta`: un nombre exacto por nivel, o `null` para cualquier carpeta de nombre seguro) y solo se lista el archivo de nombre exacto `archivo`
 * que esta justo debajo de esa ruta; ninguna otra carpeta ni archivo se recorre.
 */
export type FormaListado = { ruta: readonly (string | null)[]; archivo: string }

/**
 * Lector confinado del historial. Listado: no sigue enlaces simbolicos, descarta nombres con separadores o `..`, exige archivos regulares
 * de un solo nombre cuyo `realpath` (igual antes y despues del `lstat`) quede dentro del `realpath` de la raiz (resuelto UNA vez) y anota la identidad.
 * Apertura (`abrir`), solo de archivos del listado, en este orden: (1) ANTES de abrir, `lstat` limpio (archivo regular, ni enlace ni reparse point,
 * un solo nombre) y de la identidad listada, y `realpath` dentro de la raiz: asi un enlace puesto en la hoja nunca llega a `open` (donde no existe
 * `O_NOFOLLOW`, `open` lo seguiria y podria bloquearse en una tuberia o tocar un recurso de red); (2) apertura con `O_NOFOLLOW` y `O_NONBLOCK` donde
 * existen; (3) `fstat` del descriptor: archivo regular, un solo nombre y la identidad (`dev`, `ino`) del listado; (4) en Linux, la ruta del propio
 * descriptor (`/proc/self/fd`) debe quedar dentro de la raiz; (5) `realpath` igual al de antes y dentro de la raiz, `lstat` de la identidad del
 * descriptor y del mismo tamano, y `realpath` otra vez igual. Cualquier discrepancia descarta el archivo (`null`, que el lector cuenta como
 * omision `identidad` y deja el resultado parcial) sin ningun mensaje con contenido. La lectura es solo por el descriptor abierto.
 * Limite real: Node no ofrece en Windows la ruta final de un descriptor ni abrir sin seguir enlaces de las carpetas padre, y un descriptor abierto
 * en el destino de una union NO ancla la union (medido en `windows-local`). Quien escriba en la carpeta del propio usuario y alterne un padre
 * entre las comprobaciones puede, con suerte de sincronia, hacer que se lea un archivo de afuera cuya identidad ya habia envenenado el listado:
 * es deuda acotada, no una garantia (ver el README del plugin).
 */
export function crearHistorialConfinado(fs: FsHistorial, raiz: string, raizEsperada?: string, forma?: FormaListado): DepsHistorialSinReloj {
  const aprobados = new Map<string, StatArchivo>()
  let raizRealCache: Promise<string> | null = null
  const resolverRaiz = async (): Promise<string> => {
    const real = await fs.realpath(raiz)
    if (raizEsperada === undefined) return real
    // Raiz anclada: debe ser EXACTAMENTE la ruta real esperada, sin ser un enlace, y asi antes y despues del `lstat`. La raiz que se cachea es la
    // esperada, nunca una que un enlace puesto entre dos comprobaciones haya llevado fuera.
    const st = await fs.lstat(raiz)
    if (real !== raizEsperada || st.enlace || (await fs.realpath(raiz)) !== raizEsperada) throw new Error('raiz fuera de lo esperado')
    return raizEsperada
  }
  const raizReal = (): Promise<string> => {
    if (raizRealCache === null) {
      raizRealCache = resolverRaiz().catch((e: unknown) => {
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
            if (forma !== undefined) {
              const esperado = nivel < forma.ruta.length ? forma.ruta[nivel] : undefined
              if (esperado === undefined || (esperado !== null && esperado !== e.name)) continue
            }
            await recorrer(ruta, nivel + 1)
          } else if (e.archivo && (forma === undefined ? e.name.endsWith('.jsonl') : nivel === forma.ruta.length && e.name === forma.archivo)) {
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
          // Antes de abrir: nunca se llama a `open` sobre un enlace, un reparse point, un archivo especial ni algo que no sea el archivo listado.
          const previo = await fs.lstat(ruta)
          if (!esArchivoLimpio(previo) || !mismaIdentidad(previo, listado)) break
          const rutaReal = await fs.realpath(ruta)
          if (!estaDentro(real, rutaReal)) break
          descriptor = await fs.abrir(ruta)
          const abierto = await descriptor.fstat()
          if (!esArchivoLimpio(abierto) || !mismaIdentidad(abierto, listado)) break
          if (descriptor.rutaReal !== undefined) {
            const delDescriptor = await descriptor.rutaReal()
            if (delDescriptor !== null && !estaDentro(real, delDescriptor)) break
          }
          if ((await fs.realpath(ruta)) !== rutaReal) break
          const despues = await fs.lstat(ruta)
          if (!esArchivoLimpio(despues) || !mismaIdentidad(despues, abierto)) break
          if ((await fs.realpath(ruta)) !== rutaReal) break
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

/** Tope de cuentas de Codex de Orca que se recorren; las demas se cuentan como omision del listado. */
export const MAX_CUENTAS = 64

/**
 * Historial de Codex: la carpeta de sesiones propia mas la de cada cuenta de Codex de Orca (la subcarpeta `sessions` de la carpeta `home` de cada cuenta).
 * Cada carpeta es una raiz confinada con `crearHistorialConfinado` (mismos contratos: sin enlaces, identidad del descriptor, topes).
 * Una cuenta solo cuenta si su carpeta de sesiones se alcanza SIN pasar por un enlace simbolico (su `realpath` es exactamente la ruta
 * esperada bajo el `realpath` de la carpeta de cuentas); si no, se descarta. El plazo y los topes de archivos son los de un solo barrido.
 */
export function crearHistorialCodex(fs: FsHistorial, propia: string | null, cuentas: string | null): DepsHistorialSinReloj {
  const instancias = new Map<string, DepsHistorialSinReloj>()
  const duenos = new Map<string, DepsHistorialSinReloj>()
  const de = (raiz: string, esperada?: string): DepsHistorialSinReloj => {
    let i = instancias.get(raiz)
    if (i === undefined) {
      i = crearHistorialConfinado(fs, raiz, esperada)
      instancias.set(raiz, i)
    }
    return i
  }
  // El `realpath` de la carpeta de cuentas se resuelve UNA vez (como el de cada raiz): una sustitucion posterior por un enlace no mueve el ancla.
  let cuentasRealCache: Promise<string> | null = null
  const cuentasReal = (): Promise<string> => {
    if (cuentasRealCache === null) {
      cuentasRealCache = (cuentas === null ? Promise.reject(new Error('sin carpeta de cuentas')) : fs.realpath(cuentas)).catch((e: unknown) => {
        cuentasRealCache = null
        throw e
      })
    }
    return cuentasRealCache
  }
  return {
    listar: async (vencido) => {
      duenos.clear()
      const omisiones: Omisiones = {}
      const marcar = (m: 'listado' | 'tiempo'): void => {
        omisiones[m] = (omisiones[m] ?? 0) + 1
      }
      const raices: { raiz: string; esperada?: string }[] = propia === null ? [] : [{ raiz: propia }]
      try {
        const base = await cuentasReal()
        let propiaReal: string | null = null
        try {
          propiaReal = propia === null ? null : await fs.realpath(propia)
        } catch {
          // sin carpeta propia de Codex
        }
        let n = 0
        for (const e of await fs.readdir(cuentas as string)) {
          if (!nombreSeguro(e.name) || e.enlace || !e.directorio) continue
          if (vencido()) break // el plazo se marca una sola vez, al recorrer las raices
          if (n >= MAX_CUENTAS) {
            marcar('listado')
            break
          }
          n += 1
          const candidata = join(cuentas as string, e.name, 'home', 'sessions')
          const esperada = join(base, e.name, 'home', 'sessions')
          try {
            // Ni `home` ni `sessions` pueden ser enlaces, y la ruta real tiene que ser exactamente la esperada antes y despues de medir.
            const antes = await fs.realpath(candidata)
            const home = await fs.lstat(join(cuentas as string, e.name, 'home'))
            const sesiones = await fs.lstat(candidata)
            if (antes !== esperada || home.enlace || sesiones.enlace || (await fs.realpath(candidata)) !== esperada) continue
            if (esperada === propiaReal) continue // la carpeta propia de Codex ya es esta cuenta: no se recorre dos veces
            raices.push({ raiz: candidata, esperada })
          } catch {
            // una cuenta sin carpeta de sesiones no aporta nada
          }
        }
      } catch {
        // sin carpeta de cuentas de Orca: solo la carpeta propia de Codex
      }
      for (const k of [...instancias.keys()]) if (!raices.some((r) => r.raiz === k)) instancias.delete(k) // una cuenta que ya no esta no se recuerda
      const archivos: ArchivoHistorial[] = []
      for (const { raiz, esperada } of raices) {
        if (vencido()) {
          marcar('tiempo')
          break
        }
        if (archivos.length >= MAX_ARCHIVOS) {
          marcar('listado')
          break
        }
        const i = de(raiz, esperada)
        const r = await i.listar(vencido)
        for (const m of Object.keys(r.omisiones) as (keyof Omisiones)[]) omisiones[m] = (omisiones[m] ?? 0) + (r.omisiones[m] ?? 0)
        for (const a of r.archivos) {
          duenos.set(a.ruta, i)
          archivos.push(a)
        }
      }
      if (archivos.length > MAX_ARCHIVOS) {
        archivos.sort((a, b) => b.modificado - a.modificado)
        for (const a of archivos.splice(MAX_ARCHIVOS)) duenos.delete(a.ruta)
        marcar('listado')
      }
      return { archivos, omisiones }
    },
    abrir: async (ruta) => duenos.get(ruta)?.abrir(ruta) ?? null
  }
}

type DepsHistorialSinReloj = Omit<DepsHistorial, 'ahora'>

/** Con `bigint: true` el `dev` y el `ino` llegan sin redondeo (un `ino` de NTFS o ReFS puede superar los 53 bits de un `number`) y asi se conservan. */
export const aStatArchivo = (st: StatNodeBig): StatArchivo => ({ size: Number(st.size), mtimeMs: Number(st.mtimeMs), dev: st.dev, ino: st.ino, nlink: Number(st.nlink), enlace: st.isSymbolicLink(), archivo: st.isFile() })

/** Acceso real al disco para el historial: `readdir` con tipos (un enlace no es ni archivo ni carpeta), `lstat`, `realpath` y apertura sin seguir enlaces. */
export function fsReal(): FsHistorial {
  const aStat = aStatArchivo
  return {
    readdir: async (dir) => (await readdir(dir, { withFileTypes: true })).map((e) => ({ name: e.name, enlace: e.isSymbolicLink(), directorio: e.isDirectory(), archivo: e.isFile() })),
    lstat: async (ruta) => aStat(await lstat(ruta, { bigint: true })),
    realpath: (ruta) => realpath(ruta),
    abrir: async (ruta) => {
      // `O_NOFOLLOW` y `O_NONBLOCK` no existen en Windows: ahi la hoja se protege con el `lstat` previo a abrir (`abrir` del lector) y la identidad del descriptor.
      const banderas = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)
      const fh = await open(ruta, banderas)
      return {
        fstat: async () => aStat(await fh.stat({ bigint: true })),
        leer: async (desde, largo) => {
          const buffer = new Uint8Array(largo)
          const { bytesRead } = await fh.read(buffer, 0, largo, desde)
          return buffer.subarray(0, bytesRead)
        },
        cerrar: () => fh.close(),
        rutaReal: async () => {
          const plataforma = (globalThis as { process?: { platform?: string } }).process?.platform
          return plataforma === 'linux' ? realpath(['', 'proc', 'self', 'fd', String(fh.fd)].join('/')) : null
        }
      }
    }
  }
}

/** Carpeta personal del sistema; si no se puede saber es vacia y ninguna fuente que dependa de ella lee nada. */
const casaDelSistema = (): string => {
  try {
    return homedir()
  } catch {
    return ''
  }
}

/** Fuente sin raiz utilizable (carpeta personal desconocida o no absoluta): no lista nada ni abre nada. */
const HISTORIAL_VACIO: DepsHistorialSinReloj = { listar: async () => ({ archivos: [], omisiones: {} }), abrir: async () => null }

/** Lector real del historial de Claude Code de esta maquina. */
export function historialPorDefecto(): DepsHistorialSinReloj {
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {}
  const raiz = raizHistorial(env, casaDelSistema())
  return raiz === null ? HISTORIAL_VACIO : crearHistorialConfinado(fsReal(), raiz)
}

/** Lector real del historial de Codex de esta maquina (carpeta propia y cuentas de Codex de Orca). */
export function historialCodexPorDefecto(): DepsHistorialSinReloj {
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {}
  const propia = raizCodex(env, casaDelSistema())
  const cuentas = raizCuentasCodexOrca(env, casaDelSistema())
  return propia === null && cuentas === null ? HISTORIAL_VACIO : crearHistorialCodex(fsReal(), propia, cuentas) // cada raiz valida se conserva sola
}

/**
 * Historial de Antigravity lanzado por Orca: una sola raiz (`<config>/orca/agy-sessions`) anclada a la ruta real esperada, que es el `realpath` de su
 * carpeta madre (resuelto UNA vez) mas su nombre. Si la raiz es un enlace o su ruta real no es exactamente esa, no se lee nada: un enlace puesto en
 * cualquier momento no mueve el ancla. Dentro se aplican los mismos contratos que al resto (forma fija, sin enlaces, identidad del descriptor, topes).
 */
export function crearHistorialAntigravity(fs: FsHistorial, raiz: string): DepsHistorialSinReloj {
  const madre = dirname(raiz)
  let instancia: Promise<DepsHistorialSinReloj> | null = null
  const resolver = (): Promise<DepsHistorialSinReloj> => {
    if (instancia === null) {
      instancia = fs.realpath(madre).then(
        (real) => crearHistorialConfinado(fs, raiz, join(real, basename(raiz)), FORMA_ANTIGRAVITY),
        (e: unknown) => {
          instancia = null // una carpeta que aun no existe se reintenta; una que existe se resuelve una sola vez
          throw e
        }
      )
    }
    return instancia
  }
  return {
    listar: async (vencido) => {
      try {
        return await (await resolver()).listar(vencido)
      } catch {
        return { archivos: [], omisiones: {} }
      }
    },
    abrir: async (ruta) => {
      try {
        return await (await resolver()).abrir(ruta)
      } catch {
        return null
      }
    }
  }
}

/** Lector real del historial de Antigravity lanzado por Orca (solo el `transcript.jsonl` de cada conversacion). */
export function historialAntigravityPorDefecto(): DepsHistorialSinReloj {
  const env = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env ?? {}
  const raiz = raizAntigravityOrca(env, casaDelSistema())
  return raiz === null ? HISTORIAL_VACIO : crearHistorialAntigravity(fsReal(), raiz)
}
