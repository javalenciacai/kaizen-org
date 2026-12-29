// Medida de la salud de sincronizacion de engram cloud: ejecuta SOLO `engram cloud status` y `engram cloud status --project <nombre>`.
//
// Superficie (Bloque C, aprobada por el Owner): un unico ejecutable (`engram`), argv fijo y sin shell, sin entrada externa en la linea
// de comandos salvo un nombre de proyecto validado con una expresion estricta, un proceso a la vez, tiempo y salida acotados.
// Privacidad: el proceso hijo recibe un entorno minimo (lista de permitidos, que incluye ENGRAM_CLOUD_TOKEN), asi que la salida se parsea con `parsearSalidaStatus`
// (tres booleanos) y se descarta en el acto. Nunca se registra, se guarda, se muestra ni viaja en un error: los fallos son genericos.
import { medidaDeLecturas, parsearSalidaStatus, type LecturaStatus, type MedidaSync } from './mcps'

export const MAX_PROYECTOS = 20
export const MAX_SALIDA = 16_384
export const PLAZO_MS = 5_000
export const VIGENCIA_MS = 60_000

const NOMBRE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/
const RECONOCIDA_RE = /^\s*Cloud status:/im

/** Ejecuta `engram` con esos argumentos y devuelve su salida estandar. Rechaza sin ningun texto de la salida. */
export type Ejecutor = (args: readonly string[]) => Promise<string>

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
export function crearMedidorSync(deps: DepsSync): () => Promise<MedidaSync | null> {
  let reciente: { en: number; medida: MedidaSync | null } | null = null
  let enCurso: Promise<MedidaSync | null> | null = null
  const leer = async (args: readonly string[]): Promise<LecturaStatus> => {
    const salida = await deps.ejecutar(args)
    if (!RECONOCIDA_RE.test(salida)) throw new Error('salida no reconocida')
    return parsearSalidaStatus(salida)
  }
  const medir = async (): Promise<MedidaSync | null> => {
    try {
      const base = await leer(['cloud', 'status'])
      if (!base.configurado) return { configurado: false, tokenListo: base.tokenListo, enrolados: 0, ultimoSync: null }
      const lecturas: LecturaStatus[] = []
      for (const nombre of nombresDeProyecto(await deps.proyectos())) lecturas.push(await leer(['cloud', 'status', '--project', nombre]))
      return { ...medidaDeLecturas([base, ...lecturas]) }
    } catch {
      return null
    }
  }
  return () => {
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
}

/** PATH fijo y de sistema que recibe el hijo: nunca el del worker. */
const PATH_FIJO = '/usr/local/bin:/usr/bin:/bin'
/** Variables que se copian del entorno del worker al hijo, y solo estas. `ENGRAM_CLOUD_SERVER` y `ENGRAM_CLOUD_TOKEN` son las del destino cloud: el hijo las necesita y el plugin nunca las lee. */
export const VARIABLES_PERMITIDAS: readonly string[] = ['HOME', 'LANG', 'LC_ALL', 'ENGRAM_CLOUD_SERVER', 'ENGRAM_CLOUD_TOKEN', 'ENGRAM_DATA_DIR', 'ENGRAM_PORT']

/** Entorno del hijo: lista de permitidos, `PATH` fijo y sin comprobacion de actualizaciones. Todo lo demas del entorno del worker se queda fuera. */
export function entornoDelHijo(origen: Readonly<Record<string, string | undefined>>): Record<string, string> {
  const env: Record<string, string> = { PATH: PATH_FIJO, ENGRAM_NO_UPDATE_CHECK: '1' }
  for (const k of VARIABLES_PERMITIDAS) {
    const v = origen[k]
    if (typeof v === 'string' && v !== '') env[k] = v
  }
  return env
}

/** Rutas absolutas fijas donde se busca el ejecutable, en este orden. Nunca se recorre el PATH. */
export function rutasDeEngram(casa: string | null): string[] {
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
}

/**
 * Ejecutor: prueba las rutas fijas una a una. SOLO una salida exitosa (sin error: codigo 0, sin senal, sin tiempo agotado, sin tope de
 * salida excedido) devuelve stdout; cualquier otro resultado rechaza con un mensaje generico y NUNCA usa stdout ni stderr.
 * Un ejecutable ausente (`ENOENT`) pasa a la ruta siguiente; cualquier otro fallo rechaza sin probar mas rutas.
 */
export function crearEjecutor(deps: DepsEjecutor): Ejecutor {
  const env = entornoDelHijo(deps.entorno)
  const casa = env.HOME ?? null
  const intentar = (archivo: string, args: readonly string[]): Promise<{ salida: string } | { ausente: true }> =>
    new Promise((resolve, reject) => {
      const hijo = deps.lanzar(archivo, [...args], { cwd: deps.cwd, env }, (error, stdout) => {
        if (error === null) return resolve({ salida: stdout })
        if (typeof error.code === 'string' && error.code === 'ENOENT') return resolve({ ausente: true })
        reject(new Error('no se pudo ejecutar engram'))
      })
      try {
        hijo.stdin?.end()
      } catch {
        // el hijo ya se cerro
      }
    })
  return async (args) => {
    for (const archivo of rutasDeEngram(casa)) {
      const r = await intentar(archivo, args)
      if ('salida' in r) return r.salida
    }
    throw new Error('engram no esta instalado')
  }
}

/** Ejecutor real: `execFile` sin shell, entrada cerrada, plazo y salida acotados, cwd neutro y entorno minimo. */
export const ejecutarEngram: Ejecutor = async (args) => {
  const { execFile } = await import('node:child_process')
  const { tmpdir } = await import('node:os')
  const p = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
  const lanzar: Lanzador = (archivo, a, o, llamada) =>
    execFile(archivo, a, { timeout: PLAZO_MS, maxBuffer: MAX_SALIDA, windowsHide: true, encoding: 'utf8', cwd: o.cwd, env: o.env }, (error, stdout) => llamada(error, stdout))
  return crearEjecutor({ lanzar, entorno: p?.env ?? {}, cwd: tmpdir() })(args)
}
