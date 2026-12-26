// Acceso al CLI de Orca para observar otras maquinas conectadas (solo lectura). Todo lo que toca el sistema
// (procesos, ficheros, entorno) entra por `DepsCli`, asi que las pruebas nunca lanzan un proceso real.

/** Un `environmentId` remoto solo puede llevar estos caracteres: se valida antes de lanzar nada. */
export const ID_ENTORNO = /^[A-Za-z0-9._-]+$/
export const TIEMPO_LOCAL_FRIO_MS = 12000
export const TIEMPO_LOCAL_MS = 6000
export const TIEMPO_REMOTO_MS = 15000
export const MAX_SALIDA = 4 * 1024 * 1024
/** Variables que desviarian el destino del CLI o su relevo: el subproceso no las hereda. */
/** Variables heredadas que condicionan al lanzador del CLI: se quitan siempre y solo despues se asignan las validadas. */
const VARIABLES_LANZADOR = [
  'ELECTRON_RUN_AS_NODE',
  'BUN_BE_BUN',
  'BUN_OPTIONS',
  'NODE_OPTIONS',
  'NODE_REPL_EXTERNAL_MODULE',
  'ORCA_NODE_OPTIONS',
  'ORCA_NODE_REPL_EXTERNAL_MODULE',
  'ORCA_APP_EXECUTABLE',
  'ORCA_APP_EXECUTABLE_NEEDS_APP_ROOT',
  'ORCA_CLI_HANDOFF',
  'ORCA_CLI_ELECTRON_EXECUTABLE',
  'ORCA_CLI_APP_ROOT',
  'ORCA_APP_RESOURCES_PATH',
  'ORCA_WINDOWS_PACKAGED_CLI_LAUNCHER',
  'ORCA_ENVIRONMENT',
  'ORCA_PAIRING_CODE'
]
const ERRORES_DE_LANZAMIENTO = ['ENOENT', 'EINVAL', 'EACCES', 'EPERM']

export type EntornoCli = {
  plataforma: string
  env: Record<string, string | undefined>
  execPath: string
  resourcesPath: string | undefined
  /** Carpeta de trabajo del proceso: en Windows el host de plugins corre con ella en la carpeta de la app. */
  cwd?: string
  existe(ruta: string): boolean
}

export type OpcionesEjecucion = { timeout: number; maxBuffer: number; env: Record<string, string>; windowsVerbatimArguments?: boolean }
export type Ejecutor = (comando: string, args: string[], opciones: OpcionesEjecucion) => Promise<string>

export type DepsCli = {
  entorno?: EntornoCli
  ejecutar?: Ejecutor
  /** Nombre de este equipo (en pruebas, fijo). */
  hostname?: () => string | Promise<string>
  /** Una linea compacta por intento, sin rutas ni datos privados. */
  log?: (linea: string) => void
}

/** Como invocar el CLI: `via` etiqueta el metodo (solo para el diagnostico). `script`: un `.cmd`/`.bat` que `comando` (ComSpec) ejecuta. */
export type Lanzador = { via: string; comando: string; prefijo: string[]; env: Record<string, string>; script?: string }
type Candidato = Lanzador & { requiere: string[] }

/** Fallo de una invocacion: `fin` es el codigo compacto del diagnostico (`timeout`, `codigo:N`, `no-json`, `spawn-error`, `ok-false`). */
export class ErrorCli extends Error {
  constructor(mensaje: string, readonly fin: string) {
    super(sanearMotivo(mensaje))
  }
}

/**
 * Quita de un mensaje de error todo lo que podria ser privado antes de mostrarlo o registrarlo: URLs con esquema, asignaciones
 * `CLAVE=valor` (pares de emparejamiento, variables), rutas de Windows y rutas Unix. Acota ademas la longitud.
 */
export function sanearMotivo(texto: unknown): string {
  const t = String(texto)
    .replace(/\b[\p{L}_][\p{L}\p{N}_]*\s*=\s*(?:"[^"]*"|'[^']*'|[^\s;,)]+)/gu, '[valor]')
    .replace(/"[a-z][a-z0-9+.-]*:\/\/[^"]*"|'[a-z][a-z0-9+.-]*:\/\/[^']*'|[a-z][a-z0-9+.-]*:\/\/[^\s"';,)]+/giu, '[url]')
    .replace(/"(?:[A-Za-z]:[\\/]|\\\\|~?\/)[^"]*"|'(?:[A-Za-z]:[\\/]|\\\\|~?\/)[^']*'/gu, '[ruta]')
    .replace(/(?:[A-Za-z]:[\\/]|\\\\[^\s\\/]+[\\/])[^\r\n"';,)]*/gu, '[ruta]')
    .replace(/(?:^|(?<=[\s(:,[~]))~?\/(?![/\s])[^\r\n"';,)]*/gu, '[ruta]')
    .replace(/[^\s"';,)]*\\[^\r\n"';,)]*/gu, '[ruta]')
  let limpio = ''
  for (const ch of t) limpio += ch.charCodeAt(0) < 32 ? ' ' : ch
  return limpio.trim().slice(0, 160)
}

/** Motivo seguro de una respuesta `ok: false` del CLI: por su codigo, nunca por su mensaje (puede llevar rutas o secretos). */
function motivoDeRechazo(error: { code?: unknown } | undefined): string {
  const codigo = typeof error?.code === 'string' && /^[a-z0-9_.-]{1,48}$/i.test(error.code) ? error.code.toLowerCase() : null
  if (codigo === null) return 'consulta rechazada por el CLI'
  if (codigo === 'runtime_unavailable') return 'Orca no está disponible'
  if (codigo === 'unreachable' || codigo === 'connection_failed') return 'nodo no alcanzable'
  if (codigo === 'unauthorized') return 'acceso no autorizado'
  if (codigo === 'invalid_argument') return 'argumento rechazado por el CLI'
  return `consulta rechazada por el CLI (${codigo})`
}

function esAbsoluta(ruta: string): boolean {
  return ruta.startsWith('/') || /^[A-Za-z]:[\\/]/.test(ruta) || ruta.startsWith('\\\\')
}

function sinControl(texto: string): boolean {
  for (let i = 0; i < texto.length; i++) if (texto.charCodeAt(i) < 32) return false
  return texto !== ''
}

/** Ruta Unix sin `//`, `/./` ni `..` para comparar con la lista de prohibidas. */
function normalizar(ruta: string): string {
  const partes: string[] = []
  for (const p of ruta.split('/')) {
    if (p === '' || p === '.') continue
    if (p === '..') partes.pop()
    else partes.push(p)
  }
  return `/${partes.join('/')}`
}
const RUTAS_PROHIBIDAS = ['/usr/bin/orca', '/bin/orca']

function directorioDe(ruta: string): string {
  const i = Math.max(ruta.lastIndexOf('/'), ruta.lastIndexOf('\\'))
  return i <= 0 ? ruta : ruta.slice(0, i)
}

function nombreDe(ruta: string): string {
  return ruta.slice(Math.max(ruta.lastIndexOf('/'), ruta.lastIndexOf('\\')) + 1)
}

/** El entorno real del proceso (se lee tarde y por `globalThis`: el modulo se importa tambien en pruebas). */
export function entornoReal(): EntornoCli | null {
  const p = (globalThis as { process?: { platform?: string; env?: Record<string, string | undefined>; execPath?: string; resourcesPath?: string; cwd?: () => string } }).process
  if (p === undefined || typeof p.platform !== 'string' || p.env === undefined) return null
  let cwd: string | undefined
  try {
    cwd = typeof p.cwd === 'function' ? p.cwd() : undefined
  } catch {
    cwd = undefined
  }
  return {
    plataforma: p.platform,
    env: p.env,
    execPath: p.execPath ?? '',
    resourcesPath: p.resourcesPath,
    cwd,
    existe: () => false
  }
}

/** Copia del entorno sin las variables de `quitar` (en Windows sin distinguir mayusculas) y con las de `poner`. */
function limpiarEntorno(origen: Record<string, string | undefined>, win: boolean, quitar: readonly string[], poner: Record<string, string> = {}): Record<string, string> {
  const fuera = new Set(quitar.map((q) => (win ? q.toUpperCase() : q)))
  const salida: Record<string, string> = {}
  for (const [k, v] of Object.entries(origen)) if (typeof v === 'string' && !fuera.has(win ? k.toUpperCase() : k)) salida[k] = v
  return { ...salida, ...poner }
}

/** `execPath` es ya el `orca-runtime` (en Windows el host de plugins puede correr bajo el, aunque este reubicado fuera de la app). */
function esRuntime(ruta: string): boolean {
  return ruta !== '' && /^orca-runtime(\.exe)?$/i.test(nombreDe(ruta))
}

/**
 * Carpeta `resources` de la app: ORCA_APP_RESOURCES_PATH (absoluta y existente), `process.resourcesPath` (existente) y, si no,
 * la primera que de verdad parezca la carpeta de la app (contiene `app.asar.unpacked`, `app.asar`, `runtime` o `bin`) entre
 * tres niveles sobre un `orca-runtime` dentro de `runtime/bun-aot`, `resources` junto al ejecutable y `<cwd>/resources`.
 * Sin ninguna comprobada se devuelve la suposicion de antes (`resources` junto al ejecutable).
 */
export function carpetaDeRecursos(entorno: EntornoCli): string {
  const sep = entorno.plataforma === 'win32' ? '\\' : '/'
  const indicada = entorno.env.ORCA_APP_RESOURCES_PATH
  if (typeof indicada === 'string' && esAbsoluta(indicada) && sinControl(indicada) && entorno.existe(indicada)) return indicada
  if (entorno.resourcesPath !== undefined && entorno.resourcesPath !== '' && entorno.existe(entorno.resourcesPath)) return entorno.resourcesPath
  const derivadas: string[] = []
  let suposicion = ''
  if (entorno.execPath !== '') {
    if (esRuntime(entorno.execPath)) {
      const bun = directorioDe(entorno.execPath)
      if (nombreDe(bun) === 'bun-aot') derivadas.push(directorioDe(directorioDe(bun)))
    }
    suposicion = entorno.plataforma === 'darwin' ? `${directorioDe(directorioDe(entorno.execPath))}/Resources` : `${directorioDe(entorno.execPath)}${sep}resources`
    derivadas.push(suposicion)
  }
  if (entorno.cwd !== undefined && esAbsoluta(entorno.cwd) && sinControl(entorno.cwd)) derivadas.push(`${entorno.cwd}${sep}resources`)
  const parece = (c: string): boolean => ['app.asar.unpacked', 'app.asar', 'runtime', 'bin'].some((m) => entorno.existe(`${c}${sep}${m}`))
  const buena = derivadas.find(parece)
  if (buena !== undefined) return buena
  // Compatibilidad: un runtime en `bun-aot` y los ficheros de la app indicados por ruta completa, sin carpetas intermedias.
  const viejo = derivadas[0]
  if (viejo !== undefined && esRuntime(entorno.execPath) && viejo !== suposicion) return viejo
  return suposicion
}

/** Binario Electron de la app: el propio `execPath` si no es el runtime, o el hermano de `resources` si existe. */
function ejecutableElectron(entorno: EntornoCli, recursos: string): string | null {
  const sep = entorno.plataforma === 'win32' ? '\\' : '/'
  if (entorno.execPath !== '' && !esRuntime(entorno.execPath)) return entorno.execPath
  if (recursos === '') return null
  const app = directorioDe(recursos)
  const nombres = entorno.plataforma === 'win32' ? ['Orca.exe'] : entorno.plataforma === 'darwin' ? [`${directorioDe(recursos)}/MacOS/Orca`] : ['orca-ide', 'orca', 'Orca']
  for (const n of nombres) {
    const ruta = entorno.plataforma === 'darwin' ? n : `${app}${sep}${n}`
    if (entorno.existe(ruta)) return ruta
  }
  return null
}

/**
 * Candidatos ordenados para invocar el CLI de Orca, sin pasar nunca por el PATH (en Linux `orca` a secas suele ser el lector
 * de pantalla de GNOME). Solo salen los que existen en disco. Orden: `ORCA_CLI_COMMAND` valido; en Linux `orca-ide` y despues
 * `runtime` y `electron-node`; en Windows y macOS `runtime`, `electron-node` y por ultimo el guion (`cmd` o `bin`).
 */
export function resolverCandidatos(entorno: EntornoCli): Lanzador[] {
  const win = entorno.plataforma === 'win32'
  const sep = win ? '\\' : '/'
  const recursos = carpetaDeRecursos(entorno)
  const base = limpiarEntorno(entorno.env, win, VARIABLES_LANZADOR)
  // En Linux `/usr/bin/orca` y `/bin/orca` suelen ser el lector de pantalla de GNOME: ningun candidato puede ser ese binario.
  const prohibido = (ruta: string): boolean => entorno.plataforma === 'linux' && RUTAS_PROHIBIDAS.includes(normalizar(ruta))
  const valido = (ruta: string): boolean => esAbsoluta(ruta) && sinControl(ruta) && !prohibido(ruta) && entorno.existe(ruta)
  const esGuion = (ruta: string): boolean => win && /\.(cmd|bat)$/i.test(ruta)
  const interprete = base.ComSpec ?? Object.entries(base).find(([k]) => win && k.toUpperCase() === 'COMSPEC')?.[1] ?? ['C:', 'Windows', 'System32', 'cmd.exe'].join('\\')
  const porComSpec = (via: string, guion: string): Candidato => ({ via, comando: interprete, prefijo: ['/d', '/s', '/c'], env: base, script: guion, requiere: [guion] })

  const nativos = (res: string): Candidato[] => {
    const exe = win ? '.exe' : ''
    const propio = esRuntime(entorno.execPath) ? entorno.execPath : ''
    if (res === '' && propio === '') return []
    const hallado = res === '' ? null : ejecutableElectron(entorno, res)
    const electron = hallado !== null && prohibido(hallado) ? null : hallado
    const raiz = `${res}${sep}app.asar.unpacked`
    const cli = `${raiz}${sep}out${sep}cli${sep}index.js`
    const variables: Record<string, string> = res === '' ? {} : { ORCA_APP_RESOURCES_PATH: res, ORCA_CLI_APP_ROOT: raiz, ...(electron === null ? {} : { ORCA_CLI_ELECTRON_EXECUTABLE: electron }) }
    const lista: Candidato[] = []
    // El `orca-runtime` que ya ejecuta este host (puede estar reubicado fuera de la app) va antes que el de `<resources>`.
    for (const runtime of [propio, res === '' ? '' : `${res}${sep}runtime${sep}bun-aot${sep}orca-runtime${exe}`]) {
      if (runtime === '') continue
      lista.push({ via: 'runtime', comando: runtime, prefijo: ['--orca-internal-child', 'cli'], env: limpiarEntorno(entorno.env, win, VARIABLES_LANZADOR, variables), requiere: [runtime] })
    }
    if (electron !== null) {
      lista.push({ via: 'electron-node', comando: electron, prefijo: [cli], env: limpiarEntorno(entorno.env, win, VARIABLES_LANZADOR, { ELECTRON_RUN_AS_NODE: '1' }), requiere: [electron, cli] })
    }
    return lista
  }

  const candidatos: Candidato[] = []
  const indicado = entorno.env.ORCA_CLI_COMMAND
  if (typeof indicado === 'string' && valido(indicado)) {
    // Un `.cmd`/`.bat` indicado en Windows nunca va directo a execFile: primero lo nativo de su arbol y el guion por ComSpec al final.
    if (esGuion(indicado)) candidatos.push(...nativos(directorioDe(directorioDe(indicado))), porComSpec('env', indicado))
    else candidatos.push({ via: 'env', comando: indicado, prefijo: [], env: base, requiere: [indicado] })
  }
  if (entorno.plataforma === 'linux') {
    for (const ruta of [recursos === '' ? '' : `${recursos}/bin/orca-ide`, '/opt/Orca/resources/bin/orca-ide', '/usr/bin/orca-ide']) {
      if (ruta !== '') candidatos.push({ via: 'orca-ide', comando: ruta, prefijo: [], env: base, requiere: [ruta] })
    }
    candidatos.push(...nativos(recursos))
  } else if (recursos !== '' || esRuntime(entorno.execPath)) {
    candidatos.push(...nativos(recursos))
  }
  if (entorno.plataforma !== 'linux' && recursos !== '') {
    // El ejecutable nativo de `bin` (sin ComSpec) va antes que el guion.
    if (win) {
      const nativo = `${recursos}${sep}bin${sep}orca.exe`
      candidatos.push({ via: 'bin', comando: nativo, prefijo: [], env: base, requiere: [nativo] })
    }
    const guion = `${recursos}${sep}bin${sep}${win ? 'orca.cmd' : 'orca'}`
    candidatos.push(win ? porComSpec('cmd', guion) : { via: 'cmd', comando: guion, prefijo: [], env: base, requiere: [guion] })
  }
  const vistos = new Set<string>()
  return candidatos
    .filter((c) => c.requiere.every((r) => entorno.existe(r)))
    .filter((c) => !prohibido(c.comando))
    .filter((c) => {
      // El guion envuelto por ComSpec es parte de la identidad: dos `.cmd` distintos comparten interprete y `/d /s /c`.
      const clave = JSON.stringify([win ? c.comando.toLowerCase() : c.comando, c.prefijo, c.script === undefined ? null : c.script.toLowerCase().replace(/\//g, '\\')])
      if (vistos.has(clave)) return false
      vistos.add(clave)
      return true
    })
    .map(({ requiere: _r, ...l }) => (l.via === 'cmd' && !win ? { ...l, via: 'bin' } : l))
}

/** El primer candidato disponible (o `null`): lo que usaba la 0.5.0. */
export function resolverCli(entorno: EntornoCli): Lanzador | null {
  return resolverCandidatos(entorno)[0] ?? null
}

async function ejecutorReal(comando: string, args: string[], opciones: OpcionesEjecucion): Promise<string> {
  const { execFile } = await import('node:child_process')
  return new Promise<string>((resolve, reject) => {
    const hijo = execFile(comando, args, { ...opciones, windowsHide: true, encoding: 'utf8' }, (error, stdout) => {
      if (error === null) return resolve(stdout)
      const e = error as Error & { killed?: boolean; code?: unknown }
      // El CLI sale con codigo distinto de cero al responder `ok: false` por stdout: esa respuesta es legitima y la lee quien llama.
      if (e.killed !== true && String(stdout).trim() !== '') return resolve(stdout)
      // Nunca el texto del error de Node ni stderr: llevan la linea de comandos y rutas del equipo.
      if (e.killed === true) return reject(new ErrorCli('tiempo de espera agotado', 'timeout'))
      if (typeof e.code === 'string' && ERRORES_DE_LANZAMIENTO.includes(e.code)) return reject(new ErrorCli('no se pudo lanzar el CLI de Orca', 'spawn-error'))
      reject(new ErrorCli('el CLI de Orca terminó con error', `codigo:${typeof e.code === 'number' ? e.code : 1}`))
    }) as { stdin?: { end(): void } | null }
    // Ningun CLI debe quedarse esperando entrada.
    try {
      hijo.stdin?.end()
    } catch {
      // el hijo ya se cerro
    }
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
  /** Nombre de este equipo, o `null`. */
  nombreLocal(): Promise<string | null>
}

/** Subcomando para el diagnostico: solo las dos primeras palabras si son minusculas simples (nunca rutas ni ids). */
function subcomando(args: readonly string[]): string {
  const palabras = args.slice(0, 2).filter((a) => /^[a-z][a-z-]*$/.test(a))
  return palabras.length === 0 ? '?' : palabras.join(' ')
}

export function crearCli(deps: DepsCli = {}): ClienteCli {
  const ejecutar = deps.ejecutar ?? ejecutorReal
  const log = deps.log ?? ((): void => undefined)
  let candidatos: Promise<Lanzador[]> | undefined
  let verificado: Lanzador | null = null
  const obtener = (): Promise<Lanzador[]> => {
    candidatos ??= (deps.entorno !== undefined ? Promise.resolve(deps.entorno) : entornoConExistencia()).then((e) => (e === null ? [] : resolverCandidatos(e)))
    return candidatos
  }
  return {
    async nombreLocal() {
      try {
        const nombre = deps.hostname !== undefined ? await deps.hostname() : (await import('node:os')).hostname()
        return nombre.trim() === '' ? null : nombre.trim()
      } catch {
        return null
      }
    },
    async leer(args, environmentId) {
      if (environmentId !== undefined && (environmentId === 'local' || !ID_ENTORNO.test(environmentId))) throw new Error('identificador de servidor no válido')
      const todos = await obtener()
      if (todos.length === 0) throw new Error('el CLI de Orca no está disponible en este equipo')
      const propios = [...args, ...(environmentId === undefined ? [] : ['--environment', environmentId]), '--json']
      const sub = subcomando(args)
      const orden = verificado === null ? todos : [verificado, ...todos.filter((c) => c !== verificado)]
      const timeout = propios.includes('--environment') ? TIEMPO_REMOTO_MS : verificado === null ? TIEMPO_LOCAL_FRIO_MS : TIEMPO_LOCAL_MS
      let intentos = 0
      let ultimo = new ErrorCli('el CLI de Orca no respondió', 'spawn-error')
      for (const l of orden) {
        intentos++
        const inicio = Date.now()
        const cerrar = (fin: string): void => log(`cli via=${l.via} cmd=${sub} ms=${Date.now() - inicio} fin=${fin}`)
        let salida: string
        try {
          const guion = l.script !== undefined
          const completos = guion ? [...l.prefijo, lineaDeGuion(l.script!, propios)] : [...l.prefijo, ...propios]
          salida = await ejecutar(l.comando, completos, { timeout, maxBuffer: MAX_SALIDA, env: l.env, ...(guion ? { windowsVerbatimArguments: true } : {}) })
        } catch (error) {
          const e = error instanceof ErrorCli ? error : new ErrorCli('no se pudo lanzar el CLI de Orca', 'spawn-error')
          cerrar(e.fin)
          // Un lanzador verificado que deja de arrancar (ENOENT, EINVAL) pierde la cache.
          if (e.fin === 'spawn-error' && verificado === l) verificado = null
          ultimo = e
          continue
        }
        let datos: { ok?: unknown; result?: unknown; error?: { code?: unknown } }
        try {
          datos = JSON.parse(salida) as typeof datos
          if (datos === null || typeof datos !== 'object') throw new Error('no es un objeto')
        } catch {
          cerrar('no-json')
          ultimo = new ErrorCli('el CLI de Orca devolvió una respuesta que no es JSON', 'no-json')
          continue
        }
        // Respondio JSON de Orca: este metodo funciona, y un `ok: false` es respuesta legitima (no se prueba otro binario).
        cerrar('ok')
        verificado = l
        if (datos.ok === false) throw new ErrorCli(motivoDeRechazo(datos.error), 'ok-false')
        return datos.result
      }
      throw new ErrorCli(intentos > 1 ? `${ultimo.message} (tras probar ${intentos} métodos)` : ultimo.message, ultimo.fin)
    }
  }
}
