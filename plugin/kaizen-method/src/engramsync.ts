// Medida de la salud de sincronizacion de engram cloud: ejecuta SOLO `engram cloud status` y `engram cloud status --project <nombre>`.
//
// Superficie (Bloque C, aprobada por el Owner): un unico ejecutable (`engram`), argv fijo y sin shell, sin entrada externa en la linea
// de comandos salvo un nombre de proyecto validado con una expresion estricta, un proceso a la vez, tiempo y salida acotados.
// Privacidad: el proceso hijo recibe un entorno minimo (lista de permitidos, que incluye ENGRAM_CLOUD_TOKEN), asi que la salida se parsea con `parsearSalidaStatus`
// (tres booleanos) y se descarta en el acto. Nunca se registra, se guarda, se muestra ni viaja en un error: los fallos son genericos.
import { medidaDeLecturas, parsearSalidaStatus, type LecturaStatus, type MedidaSync } from './mcps'
import type { CausaSync } from './protocol'

export const MAX_PROYECTOS = 20
export const MAX_SALIDA = 16_384
export const PLAZO_MS = 5_000
export const VIGENCIA_MS = 60_000

const NOMBRE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/
const RECONOCIDA_RE = /^\s*Cloud status:/im

/** Ejecuta `engram` con esos argumentos y devuelve su salida estandar. Rechaza sin ningun texto de la salida. */
export type Ejecutor = (args: readonly string[]) => Promise<string>

/** Fallo del ejecutor con su causa como codigo cerrado: el mensaje es generico y jamas lleva texto de la salida, de stderr ni del entorno. */
export class ErrorEngram extends Error {
  constructor(
    readonly causa: Exclude<CausaSync, 'salida'>,
    mensaje: string
  ) {
    super(mensaje)
    this.name = 'ErrorEngram'
  }
}

/** Medidor: la funcion que entrega la medida y, tras un fallo, la causa como codigo cerrado (`null` si la ultima medicion fue sana). */
export type MedidorSync = (() => Promise<MedidaSync | null>) & { causa: () => CausaSync | null }

export type DepsSync = {
  ejecutar: Ejecutor
  /** Nombres de proyecto candidatos (solo nombres). */
  proyectos: () => Promise<readonly string[]>
  ahora: () => number
}

/** Nombres validos, sin repetir y acotados. Lo que no cumple la expresion estricta se descarta y nunca llega a una linea de comandos. */
export function nombresDeProyecto(candidatos: readonly unknown[]): string[] {
  const vistos = new Set<string>()
  for (const c of candidatos) if (typeof c === 'string' && NOMBRE_RE.test(c)) vistos.add(c)
  return [...vistos].slice(0, MAX_PROYECTOS)
}

/**
 * Crea la funcion que entrega la medida. Cualquier fallo (CLI ausente, tiempo agotado, salida que no es de `engram cloud status`)
 * da `null` («Sin medir»), nunca una medida sana. Un solo proceso a la vez; la ultima medida se reutiliza `VIGENCIA_MS` en memoria.
 */
export function crearMedidorSync(deps: DepsSync): MedidorSync {
  let reciente: { en: number; medida: MedidaSync | null } | null = null
  let enCurso: Promise<MedidaSync | null> | null = null
  let causa: CausaSync | null = null
  const leer = async (args: readonly string[]): Promise<LecturaStatus> => {
    const salida = await deps.ejecutar(args)
    if (!RECONOCIDA_RE.test(salida)) throw new ErrorSalida()
    return parsearSalidaStatus(salida)
  }
  const medir = async (): Promise<MedidaSync | null> => {
    try {
      const base = await leer(['cloud', 'status'])
      if (!base.configurado) {
        causa = null
        return { configurado: false, tokenListo: base.tokenListo, enrolados: 0, ultimoSync: null }
      }
      const lecturas: LecturaStatus[] = []
      for (const nombre of nombresDeProyecto(await deps.proyectos())) lecturas.push(await leer(['cloud', 'status', '--project', nombre]))
      causa = null
      return { ...medidaDeLecturas([base, ...lecturas]) }
    } catch (error) {
      // Solo el codigo cerrado de la causa; el mensaje del error no se usa.
      causa = error instanceof ErrorSalida ? 'salida' : error instanceof ErrorEngram ? error.causa : 'fallo'
      return null
    }
  }
  const entregar = (): Promise<MedidaSync | null> => {
    const t = deps.ahora()
    if (reciente !== null && t - reciente.en < VIGENCIA_MS && reciente.medida !== null) return Promise.resolve(reciente.medida)
    if (enCurso === null) {
      enCurso = medir().then((medida) => {
        reciente = { en: deps.ahora(), medida }
        enCurso = null
        return medida
      })
    }
    return enCurso
  }
  return Object.assign(entregar, { causa: () => causa })
}

class ErrorSalida extends Error {
  constructor() {
    super('salida no reconocida')
  }
}

/** PATH fijo y de sistema que recibe el hijo en Linux y macOS: nunca el del worker. */
const PATH_FIJO = '/usr/local/bin:/usr/bin:/bin'
/** Variables que se copian del entorno del worker al hijo, y solo estas. `ENGRAM_CLOUD_SERVER` y `ENGRAM_CLOUD_TOKEN` son las del destino cloud: el hijo las necesita y el plugin nunca las lee. */
export const VARIABLES_PERMITIDAS: readonly string[] = ['HOME', 'LANG', 'LC_ALL', 'ENGRAM_CLOUD_SERVER', 'ENGRAM_CLOUD_TOKEN', 'ENGRAM_DATA_DIR', 'ENGRAM_PORT']
/** Solo en Windows, ademas de las anteriores: donde un proceso de Windows busca su perfil, sus datos y el sistema. Ninguna lleva credenciales. */
export const VARIABLES_PERMITIDAS_WINDOWS: readonly string[] = ['USERPROFILE', 'APPDATA', 'LOCALAPPDATA', 'SystemRoot', 'TEMP', 'TMP']

export type Plataforma = 'posix' | 'win32'

const RAIZ_WINDOWS_RE = /^[A-Za-z]:[\\/]/

const UNIDAD = 'C:'
const BARRA = '\\'
const enSistema = (...partes: string[]): string => [UNIDAD, ...partes].join(BARRA)

/** PATH del hijo en Windows: solo los directorios del sistema, nunca el del worker. */
function pathDeWindows(origen: Readonly<Record<string, string | undefined>>): string {
  const raiz = origen.SystemRoot
  return typeof raiz === 'string' && RAIZ_WINDOWS_RE.test(raiz) ? `${raiz}${BARRA}System32;${raiz}` : `${enSistema('Windows', 'System32')};${enSistema('Windows')}`
}

/** Entorno del hijo: lista de permitidos, `PATH` fijo y sin comprobacion de actualizaciones. Todo lo demas del entorno del worker se queda fuera. */
export function entornoDelHijo(origen: Readonly<Record<string, string | undefined>>, plataforma: Plataforma = 'posix'): Record<string, string> {
  const win = plataforma === 'win32'
  const env: Record<string, string> = { PATH: win ? pathDeWindows(origen) : PATH_FIJO, ENGRAM_NO_UPDATE_CHECK: '1' }
  for (const k of win ? [...VARIABLES_PERMITIDAS, ...VARIABLES_PERMITIDAS_WINDOWS] : VARIABLES_PERMITIDAS) {
    const v = origen[k]
    if (typeof v === 'string' && v !== '') env[k] = v
  }
  return env
}

/**
 * Rutas absolutas fijas donde se busca el ejecutable, en este orden. Nunca se recorre el PATH.
 * Windows: el CLI de engram suele estar en `%USERPROFILE%\go\bin` (`go install`), `%USERPROFILE%\.local\bin`, scoop o `Program Files`.
 */
export function rutasDeEngram(casa: string | null, plataforma: Plataforma = 'posix', entorno: Readonly<Record<string, string | undefined>> = {}): string[] {
  if (plataforma === 'win32') {
    const base = (v: string | null | undefined): string | null => (typeof v === 'string' && RAIZ_WINDOWS_RE.test(v) ? v.replace(/[\\/]+$/, '') : null)
    const perfil = base(entorno.USERPROFILE) ?? base(casa)
    const local = base(entorno.LOCALAPPDATA)
    const programas = base(entorno.ProgramFiles) ?? enSistema('Program Files')
    return [
      ...(perfil === null ? [] : [`${perfil}\\go\\bin\\engram.exe`, `${perfil}\\.local\\bin\\engram.exe`, `${perfil}\\scoop\\shims\\engram.exe`]),
      ...(local === null ? [] : [`${local}\\Programs\\engram\\engram.exe`]),
      `${programas}\\engram\\engram.exe`
    ]
  }
  const rutas = ['/usr/local/bin/engram', '/usr/bin/engram', '/opt/homebrew/bin/engram']
  return casa !== null && casa.startsWith('/') ? [`${casa}/.local/bin/engram`, ...rutas] : rutas
}

/** Resultado de un lanzamiento: lo que entrega `execFile`, sin interpretar. */
export type ErrorLanzamiento = (Error & { killed?: boolean; code?: unknown; signal?: unknown }) | null
export type Lanzador = (archivo: string, args: string[], opciones: { cwd: string; env: Record<string, string> }, llamada: (error: ErrorLanzamiento, stdout: string) => void) => { stdin?: { end(): void } | null }

export type DepsEjecutor = {
  lanzar: Lanzador
  /** Entorno del worker (solo se copian las variables permitidas). */
  entorno: Readonly<Record<string, string | undefined>>
  /** Directorio de trabajo fijo y neutro (el tmp del sistema), nunca el de un proyecto. */
  cwd: string
  /** `win32` busca el ejecutable en las rutas fijas de Windows (`engram.exe`); por omision `posix`. */
  plataforma?: Plataforma
}

/** `execFile` mata al hijo al agotarse el plazo: `killed` sin un codigo de texto (el tope de salida excedido trae `ERR_CHILD_PROCESS_STDIO_MAXBUFFER`). */
const esPlazoAgotado = (e: NonNullable<ErrorLanzamiento>): boolean => e.killed === true && typeof e.code !== 'string'

/**
 * Ejecutor: prueba las rutas fijas una a una. SOLO una salida exitosa (sin error: codigo 0, sin senal, sin tiempo agotado, sin tope de
 * salida excedido) devuelve stdout; cualquier otro resultado rechaza con un `ErrorEngram` de mensaje generico y NUNCA usa stdout ni stderr.
 * Un ejecutable ausente (`ENOENT`) pasa a la ruta siguiente; cualquier otro fallo rechaza sin probar mas rutas.
 */
export function crearEjecutor(deps: DepsEjecutor): Ejecutor {
  const plataforma = deps.plataforma ?? 'posix'
  // Las rutas se resuelven con el entorno del WORKER (por nombre: HOME, USERPROFILE, LOCALAPPDATA, ProgramFiles), no con el del hijo,
  // que no lleva `ProgramFiles`. Solo se leen directorios; ningun valor de credencial interviene.
  const casa = deps.entorno.HOME ?? deps.entorno.USERPROFILE ?? null
  const rutas = rutasDeEngram(casa, plataforma, deps.entorno)
  const intentar = (archivo: string, args: readonly string[]): Promise<{ salida: string } | { ausente: true }> =>
    new Promise((resolve, reject) => {
      // El entorno del hijo (con el servidor y el token del cloud, por la lista de nombres permitidos) se arma para ESTA llamada y no se
      // conserva: no vive mas que el lanzamiento. Nunca se registra, se devuelve ni va en un error.
      const hijo = deps.lanzar(archivo, [...args], { cwd: deps.cwd, env: entornoDelHijo(deps.entorno, plataforma) }, (error, stdout) => {
        if (error === null) return resolve({ salida: stdout })
        if (typeof error.code === 'string' && error.code === 'ENOENT') return resolve({ ausente: true })
        reject(esPlazoAgotado(error) ? new ErrorEngram('plazo', 'engram tardo demasiado') : new ErrorEngram('fallo', 'no se pudo ejecutar engram'))
      })
      try {
        hijo.stdin?.end()
      } catch {
        // el hijo ya se cerro
      }
    })
  return async (args) => {
    for (const archivo of rutas) {
      const r = await intentar(archivo, args)
      if ('salida' in r) return r.salida
    }
    throw new ErrorEngram('no-instalado', 'engram no esta instalado')
  }
}

/** Ejecutor real: `execFile` sin shell, entrada cerrada, plazo y salida acotados, cwd neutro y entorno minimo. */
export const ejecutarEngram: Ejecutor = async (args) => {
  const { execFile } = await import('node:child_process')
  const { tmpdir } = await import('node:os')
  const p = (globalThis as { process?: { env?: Record<string, string | undefined>; platform?: string } }).process
  const lanzar: Lanzador = (archivo, a, o, llamada) =>
    execFile(archivo, a, { timeout: PLAZO_MS, maxBuffer: MAX_SALIDA, windowsHide: true, encoding: 'utf8', cwd: o.cwd, env: o.env }, (error, stdout) => llamada(error, stdout))
  return crearEjecutor({ lanzar, entorno: p?.env ?? {}, cwd: tmpdir(), plataforma: p?.platform === 'win32' ? 'win32' : 'posix' })(args)
}
