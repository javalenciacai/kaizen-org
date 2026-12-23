// Acceso al CLI de Orca para observar otras maquinas conectadas (solo lectura). Todo lo que toca el sistema
// (procesos, ficheros, entorno) entra por `DepsCli`, asi que las pruebas nunca lanzan un proceso real.

/** Un `environmentId` remoto solo puede llevar estos caracteres: se valida antes de lanzar nada. */
export const ID_ENTORNO = /^[A-Za-z0-9._-]+$/
export const TIEMPO_LOCAL_MS = 4000
export const TIEMPO_REMOTO_MS = 8000
export const MAX_SALIDA = 4 * 1024 * 1024
/** Variables que desviarian el destino del CLI: el subproceso no las hereda. */
const VARIABLES_FUERA = ['ORCA_ENVIRONMENT', 'ORCA_PAIRING_CODE']

export type EntornoCli = {
  plataforma: string
  env: Record<string, string | undefined>
  execPath: string
  resourcesPath: string | undefined
  existe(ruta: string): boolean
}

export type Ejecutor = (
  comando: string,
  args: string[],
  opciones: { timeout: number; maxBuffer: number; env: Record<string, string> }
) => Promise<string>

export type DepsCli = {
  entorno?: EntornoCli
  ejecutar?: Ejecutor
}

export type Lanzador = { comando: string; prefijo: string[]; env: Record<string, string> }

function esAbsoluta(ruta: string): boolean {
  return ruta.startsWith('/') || /^[A-Za-z]:[\\/]/.test(ruta) || ruta.startsWith('\\\\')
}

function sinControl(texto: string): boolean {
  for (let i = 0; i < texto.length; i++) if (texto.charCodeAt(i) < 32) return false
  return texto !== ''
}

function directorioDe(ruta: string): string {
  const i = Math.max(ruta.lastIndexOf('/'), ruta.lastIndexOf('\\'))
  return i <= 0 ? ruta : ruta.slice(0, i)
}

/** El entorno real del proceso (se lee tarde y por `globalThis`: el modulo se importa tambien en pruebas). */
export function entornoReal(): EntornoCli | null {
  const p = (globalThis as { process?: { platform?: string; env?: Record<string, string | undefined>; execPath?: string; resourcesPath?: string } }).process
  if (p === undefined || typeof p.platform !== 'string' || p.env === undefined) return null
  return {
    plataforma: p.platform,
    env: p.env,
    execPath: p.execPath ?? '',
    resourcesPath: p.resourcesPath,
    existe: () => false
  }
}

/**
 * Elige COMO invocar el CLI de Orca sin pasar nunca por el PATH: en Linux `orca` a secas suele ser el lector de
 * pantalla de GNOME. Orden: `ORCA_CLI_COMMAND` (ruta absoluta que existe) y luego lo que cuelga de los recursos de la app.
 */
export function resolverCli(entorno: EntornoCli): Lanzador | null {
  const sep = entorno.plataforma === 'win32' ? '\\' : '/'
  const recursos =
    entorno.resourcesPath !== undefined && entorno.resourcesPath !== ''
      ? entorno.resourcesPath
      : entorno.execPath === ''
        ? ''
        : entorno.plataforma === 'darwin'
          ? `${directorioDe(directorioDe(entorno.execPath))}/Resources`
          : `${directorioDe(entorno.execPath)}${sep}resources`
  const env: Record<string, string> = {}
  for (const [k, v] of Object.entries(entorno.env)) if (typeof v === 'string' && !VARIABLES_FUERA.includes(k)) env[k] = v
  const valido = (ruta: string): boolean => esAbsoluta(ruta) && sinControl(ruta) && ruta !== '/usr/bin/orca' && entorno.existe(ruta)

  const indicado = entorno.env.ORCA_CLI_COMMAND
  if (typeof indicado === 'string' && valido(indicado)) return { comando: indicado, prefijo: [], env }

  // Cada candidato dice que ficheros deben existir para usarlo.
  const candidatos: (Lanzador & { requiere: string[] })[] = []
  if (entorno.plataforma === 'linux') {
    for (const ruta of [recursos === '' ? '' : `${recursos}/bin/orca-ide`, '/opt/Orca/resources/bin/orca-ide', '/usr/bin/orca-ide']) {
      if (ruta !== '') candidatos.push({ comando: ruta, prefijo: [], env, requiere: [ruta] })
    }
  } else if (recursos !== '') {
    const exe = entorno.plataforma === 'win32' ? '.exe' : ''
    const cli = `${recursos}${sep}app.asar.unpacked${sep}out${sep}cli${sep}index.js`
    const runtime = `${recursos}${sep}runtime${sep}bun-aot${sep}orca-runtime${exe}`
    const guion = `${recursos}${sep}bin${sep}${entorno.plataforma === 'win32' ? 'orca.cmd' : 'orca'}`
    candidatos.push({ comando: entorno.execPath, prefijo: [cli], env: { ...env, ELECTRON_RUN_AS_NODE: '1' }, requiere: [entorno.execPath, cli] })
    candidatos.push({ comando: runtime, prefijo: ['--orca-internal-child', 'cli'], env, requiere: [runtime] })
    if (entorno.plataforma !== 'win32') candidatos.push({ comando: guion, prefijo: [], env, requiere: [guion] })
    // Solo Windows: el guion `.cmd` necesita el interprete que Windows declara en ComSpec (nunca una ruta inventada).
    else if (env.ComSpec !== undefined) candidatos.push({ comando: env.ComSpec, prefijo: ['/d', '/c', guion], env, requiere: [guion] })
  }
  const elegido = candidatos.find((c) => c.requiere.every((r) => entorno.existe(r)))
  return elegido === undefined ? null : { comando: elegido.comando, prefijo: elegido.prefijo, env: elegido.env }
}

async function ejecutorReal(comando: string, args: string[], opciones: { timeout: number; maxBuffer: number; env: Record<string, string> }): Promise<string> {
  const { execFile } = await import('node:child_process')
  return new Promise<string>((resolve, reject) => {
    execFile(comando, args, { ...opciones, windowsHide: true, encoding: 'utf8' }, (error, stdout, stderr) => {
      if (error === null) return resolve(stdout)
      const e = error as Error & { killed?: boolean; stderr?: unknown }
      const linea = String(stderr ?? e.stderr ?? '').split('\n').find((l) => l.trim() !== '')
      // Nunca el texto del error de Node: lleva la linea de comandos completa (rutas del equipo).
      reject(new Error(e.killed === true ? 'tiempo de espera agotado' : linea !== undefined ? linea.trim().slice(0, 160) : 'el CLI terminó con error'))
    })
  })
}

async function entornoConExistencia(): Promise<EntornoCli | null> {
  const base = entornoReal()
  if (base === null) return null
  const { existsSync } = await import('node:fs')
  return { ...base, existe: (r) => existsSync(r) }
}

export type ClienteCli = {
  /** `result` del JSON del CLI. Rechaza con un motivo legible; con `environmentId` apunta a ese servidor. */
  leer(args: readonly string[], environmentId?: string): Promise<unknown>
}

export function crearCli(deps: DepsCli = {}): ClienteCli {
  const ejecutar = deps.ejecutar ?? ejecutorReal
  let lanzador: Promise<Lanzador | null> | undefined
  const obtener = (): Promise<Lanzador | null> => {
    lanzador ??= (deps.entorno !== undefined ? Promise.resolve(deps.entorno) : entornoConExistencia()).then((e) => (e === null ? null : resolverCli(e)))
    return lanzador
  }
  return {
    async leer(args, environmentId) {
      if (environmentId !== undefined && (environmentId === 'local' || !ID_ENTORNO.test(environmentId))) throw new Error('identificador de servidor no válido')
      const l = await obtener()
      if (l === null) throw new Error('el CLI de Orca no está disponible en este equipo')
      const completos = [...l.prefijo, ...args, ...(environmentId === undefined ? [] : ['--environment', environmentId]), '--json']
      const salida = await ejecutar(l.comando, completos, {
        timeout: environmentId === undefined ? TIEMPO_LOCAL_MS : TIEMPO_REMOTO_MS,
        maxBuffer: MAX_SALIDA,
        env: l.env
      })
      let datos: { ok?: unknown; result?: unknown; error?: { message?: unknown } }
      try {
        datos = JSON.parse(salida) as typeof datos
      } catch {
        throw new Error('el CLI de Orca devolvió una respuesta que no es JSON')
      }
      if (datos.ok === false) throw new Error(String(datos.error?.message ?? 'el CLI de Orca rechazó la consulta').slice(0, 160))
      return datos.result
    }
  }
}
