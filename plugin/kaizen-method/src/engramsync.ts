// Medida de la salud de sincronizacion de engram cloud: ejecuta SOLO `engram cloud status` y `engram cloud status --project <nombre>`.
//
// Superficie (Bloque C, aprobada por el Owner): un unico ejecutable (`engram`), argv fijo y sin shell, sin entrada externa en la linea
// de comandos salvo un nombre de proyecto validado con una expresion estricta, un proceso a la vez, tiempo y salida acotados.
// Privacidad: el proceso hijo hereda el entorno (y con el, ENGRAM_CLOUD_TOKEN), asi que la salida se parsea con `parsearSalidaStatus`
// (tres booleanos) y se descarta en el acto. Nunca se registra, se guarda, se muestra ni viaja en un error: los fallos son genericos.
import { homedir } from 'node:os'
import { sep } from 'node:path'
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

/** Candidatos al ejecutable: `engram` por el PATH y, como respaldo, el de `~/.local/bin` (nunca se muestra ni se registra la ruta). */
function candidatos(): string[] {
  const lista = ['engram']
  try {
    lista.push(`${homedir()}${sep}.local${sep}bin${sep}engram`)
  } catch {
    // sin carpeta personal: solo el PATH
  }
  return lista
}

/** Ejecutor real: `execFile` sin shell, entrada cerrada, plazo y salida acotados. Los errores son genericos: ni stdout, ni stderr, ni la linea de comandos. */
export const ejecutarEngram: Ejecutor = async (args) => {
  const { execFile } = await import('node:child_process')
  const p = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process
  const env: Record<string, string> = {}
  for (const [k, v] of Object.entries(p?.env ?? {})) if (typeof v === 'string') env[k] = v
  const intentar = (archivo: string): Promise<{ salida: string } | { ausente: true }> =>
    new Promise((resolve, reject) => {
      const hijo = execFile(archivo, [...args], { timeout: PLAZO_MS, maxBuffer: MAX_SALIDA, env, windowsHide: true, encoding: 'utf8' }, (error, stdout) => {
        if (error === null) return resolve({ salida: stdout })
        const e = error as Error & { killed?: boolean; code?: unknown }
        if (typeof e.code === 'string' && e.code === 'ENOENT') return resolve({ ausente: true })
        // El CLI puede salir con codigo distinto de cero y aun asi informar: se lee su salida, que quien llama parsea y descarta.
        if (e.killed !== true && typeof e.code === 'number' && String(stdout).trim() !== '') return resolve({ salida: stdout })
        reject(new Error('no se pudo ejecutar engram'))
      }) as { stdin?: { end(): void } | null }
      try {
        hijo.stdin?.end()
      } catch {
        // el hijo ya se cerro
      }
    })
  for (const archivo of candidatos()) {
    const r = await intentar(archivo)
    if ('salida' in r) return r.salida
  }
  throw new Error('engram no esta instalado')
}
