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
  opciones: { timeout: number; maxBuffer: number; env: Record<string, string>; windowsVerbatimArguments?: boolean }
) => Promise<string>

export type DepsCli = {
  entorno?: EntornoCli
  ejecutar?: Ejecutor
}

/** `script`: un `.cmd`/`.bat` de Windows que `comando` (ComSpec) ejecuta con `prefijo` (`/d /s /c`). */
export type Lanzador = { comando: string; prefijo: string[]; env: Record<string, string>; script?: string }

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

  const win = entorno.plataforma === 'win32'
  // En Windows un `.cmd` o `.bat` no se puede lanzar con `execFile` (Node 20.12+ lo rechaza con EINVAL): va siempre por ComSpec.
  const esGuion = (ruta: string): boolean => win && /\.(cmd|bat)$/i.test(ruta)
  const interprete = env.ComSpec ?? ['C:', 'Windows', 'System32', 'cmd.exe'].join('\\')
  const porComSpec = (guion: string): Lanzador & { requiere: string[] } => ({ comando: interprete, prefijo: ['/d', '/s', '/c'], env, script: guion, requiere: [guion] })
  // Los ejecutables nativos que cuelgan de la carpeta de recursos de la app.
  const nativos = (res: string): (Lanzador & { requiere: string[] })[] => {
    if (res === '') return []
    const exe = win ? '.exe' : ''
    const cli = `${res}${sep}app.asar.unpacked${sep}out${sep}cli${sep}index.js`
    const runtime = `${res}${sep}runtime${sep}bun-aot${sep}orca-runtime${exe}`
    const lista: (Lanzador & { requiere: string[] })[] = []
    if (entorno.execPath !== '') lista.push({ comando: entorno.execPath, prefijo: [cli], env: { ...env, ELECTRON_RUN_AS_NODE: '1' }, requiere: [entorno.execPath, cli] })
    lista.push({ comando: runtime, prefijo: ['--orca-internal-child', 'cli'], env, requiere: [runtime] })
    return lista
  }
  const primero = (c: (Lanzador & { requiere: string[] })[]): Lanzador | null => {
    const e = c.find((x) => x.requiere.every((r) => entorno.existe(r)))
    return e === undefined ? null : { comando: e.comando, prefijo: e.prefijo, env: e.env, ...(e.script === undefined ? {} : { script: e.script }) }
  }

  const indicado = entorno.env.ORCA_CLI_COMMAND
  if (typeof indicado === 'string' && valido(indicado)) {
    if (!esGuion(indicado)) return { comando: indicado, prefijo: [], env }
    // `<APP>\resources\bin\orca.cmd`: primero el nativo del mismo arbol de recursos; solo si no esta, el guion por ComSpec.
    const res = directorioDe(directorioDe(indicado))
    return primero([...nativos(res), porComSpec(indicado)])
  }

  // Cada candidato dice que ficheros deben existir para usarlo.
  const candidatos: (Lanzador & { requiere: string[] })[] = []
  if (entorno.plataforma === 'linux') {
    for (const ruta of [recursos === '' ? '' : `${recursos}/bin/orca-ide`, '/opt/Orca/resources/bin/orca-ide', '/usr/bin/orca-ide']) {
      if (ruta !== '') candidatos.push({ comando: ruta, prefijo: [], env, requiere: [ruta] })
    }
  } else if (recursos !== '') {
    candidatos.push(...nativos(recursos))
    const guion = `${recursos}${sep}bin${sep}${win ? 'orca.cmd' : 'orca'}`
    candidatos.push(win ? porComSpec(guion) : { comando: guion, prefijo: [], env, requiere: [guion] })
  }
  return primero(candidatos)
}

async function ejecutorReal(comando: string, args: string[], opciones: { timeout: number; maxBuffer: number; env: Record<string, string>; windowsVerbatimArguments?: boolean }): Promise<string> {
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

/**
 * Linea para `cmd.exe /d /s /c`: con `/s` cmd quita la primera y la ultima comilla, asi que la ruta del guion (con espacios)
 * va entre comillas y todo el conjunto entre otro par. Solo se admiten argumentos simples ya validados y rutas sin
 * caracteres que cmd interprete dentro de las comillas.
 */
export function lineaDeGuion(guion: string, args: readonly string[]): string {
  if (/["%!&|<>^]/.test(guion) || !sinControl(guion)) throw new Error('la ruta del CLI de Orca no es segura para cmd.exe')
  for (const a of args) if (!/^[A-Za-z0-9._=:-]+$/.test(a)) throw new Error('argumento no válido para el CLI de Orca')
  return `""${guion}" ${args.join(' ')}"`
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
      const propios = [...args, ...(environmentId === undefined ? [] : ['--environment', environmentId]), '--json']
      const guion = l.script !== undefined
      const completos = guion ? [...l.prefijo, lineaDeGuion(l.script!, propios)] : [...l.prefijo, ...propios]
      const salida = await ejecutar(l.comando, completos, {
        timeout: environmentId === undefined ? TIEMPO_LOCAL_MS : TIEMPO_REMOTO_MS,
        maxBuffer: MAX_SALIDA,
        env: l.env,
        ...(guion ? { windowsVerbatimArguments: true } : {})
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
