import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import activar from './worker'
import { crearEjecutor, crearMedidorSync, entornoDelHijo, nombresDeProyecto, rutasDeEngram, VARIABLES_PERMITIDAS, VARIABLES_PERMITIDAS_WINDOWS, type Ejecutor, type Lanzador } from './engramsync'
import type { EstadoMcps } from './protocol'

const T0 = Date.UTC(2026, 11, 29, 12, 0)
// URL y token FALSOS, armados por partes: el repo no debe contener ninguna URL ni credencial literal.
const URL_FALSA = ['https:', '', 'servidor-falso', 'ejemplo', 'invalid'].join('/')
const TOKEN_FALSO = ['tok', 'FALSO', '0123456789abcdef'].join('-')
const SALIDA = (estado = 'configured (target=cloud)', auth = 'ready (token provided via ENGRAM_CLOUD_TOKEN)', enrol = 'not checked (use --project <name>)') =>
  `Cloud status: ${estado}\nServer: ${URL_FALSA}\nServer source: ENGRAM_CLOUD_SERVER\nAuth status: ${auth}\nToken: ${TOKEN_FALSO}\nProject enrollment: ${enrol}\nLocal daemon: running on port 7437\n`
const CONFIG = readFileSync(new URL('../mcps-obligatorios.json', import.meta.url), 'utf8')
const contiene = (v: unknown): boolean => JSON.stringify(v).includes('servidor-falso') || JSON.stringify(v).includes('FALSO-0123')

test('nombresDeProyecto solo deja nombres estrictos, sin repetir y con tope', () => {
  const malos = ['-rf', '--help', 'a b', '../x', 'a/b', '', 'x'.repeat(65), 'a;b', 'a$(b)', 'a\nb', 5, null, undefined, { a: 1 }]
  assert.deepEqual(nombresDeProyecto(['kaizen-org', ...malos, 'kaizen-org', 'proy_2.v1']), ['kaizen-org', 'proy_2.v1'])
  assert.equal(nombresDeProyecto(Array.from({ length: 50 }, (_, i) => `p${i}`)).length, 20)
})

function medidor(salidas: (args: readonly string[]) => string | Error, proyectos: string[], ahora = () => T0) {
  const llamadas: string[][] = []
  const ejecutar: Ejecutor = async (args) => {
    llamadas.push([...args])
    const r = salidas(args)
    if (r instanceof Error) throw r
    return r
  }
  return { llamadas, medir: crearMedidorSync({ ejecutar, proyectos: async () => proyectos, ahora }) }
}

test('argv fijo: solo `cloud status` y `cloud status --project <nombre valido>`, nunca un comando que escriba o transmita', async () => {
  const { llamadas, medir } = medidor((a) => SALIDA(undefined, undefined, a.includes('--project') ? `enrolled (${a.at(-1)})` : undefined), ['kaizen-org', '--evil', 'otro', 'a b'])
  const m = await medir()
  assert.deepEqual(llamadas, [['cloud', 'status'], ['cloud', 'status', '--project', 'kaizen-org'], ['cloud', 'status', '--project', 'otro']])
  assert.deepEqual(m, { configurado: true, tokenListo: true, enrolados: 2, ultimoSync: null })
  for (const l of llamadas) for (const prohibido of ['enroll', 'unenroll', 'config', 'repair', 'serve', 'upgrade', 'bootstrap']) assert.equal(l.includes(prohibido), false)
})

test('cuenta solo los enrolados y no inventa la ultima sincronizacion', async () => {
  const { medir } = medidor((a) => SALIDA(undefined, undefined, a.at(-1) === 'b' ? 'enrolled (b)' : 'not enrolled (x)'), ['a', 'b', 'c'])
  assert.deepEqual(await medir(), { configurado: true, tokenListo: true, enrolados: 1, ultimoSync: null })
})

test('sin configurar: medida con configurado=false y no consulta proyectos', async () => {
  const { llamadas, medir } = medidor(() => SALIDA('not configured', 'missing (set ENGRAM_CLOUD_TOKEN)'), ['a'])
  assert.deepEqual(await medir(), { configurado: false, tokenListo: false, enrolados: 0, ultimoSync: null })
  assert.equal(llamadas.length, 1)
})

test('si el CLI falla, no esta o responde otra cosa, la medida es null (Sin medir), nunca sana', async () => {
  for (const r of [new Error(`fallo ${URL_FALSA} ${TOKEN_FALSO}`), 'command not found', '']) {
    assert.equal(await medidor(() => r, ['a']).medir(), null)
  }
  const falla2 = medidor((a) => (a.includes('--project') ? new Error('x') : SALIDA()), ['a'])
  assert.equal(await falla2.medir(), null, 'una consulta de proyecto fallida no da una medida parcial sana')
})

test('un solo proceso a la vez y la medida reciente se reutiliza en memoria', async () => {
  let activos = 0
  let maximo = 0
  let n = 0
  let ahora = T0
  const ejecutar: Ejecutor = async () => {
    n += 1
    activos += 1
    maximo = Math.max(maximo, activos)
    await new Promise((r) => setTimeout(r, 5))
    activos -= 1
    return SALIDA(undefined, undefined, 'enrolled (a)')
  }
  const medir = crearMedidorSync({ ejecutar, proyectos: async () => ['a', 'b'], ahora: () => ahora })
  const [x, y] = await Promise.all([medir(), medir()])
  assert.deepEqual(x, y)
  assert.equal(maximo, 1)
  assert.equal(n, 3, 'dos llamadas simultaneas comparten una sola medicion')
  await medir()
  assert.equal(n, 3, 'dentro de la vigencia no se vuelve a ejecutar')
  ahora = T0 + 61_000
  await medir()
  assert.equal(n, 6)
})

async function montarWorker(ejecutarTexto: Ejecutor) {
  const host = mockHost({
    capabilities: ['workspace:read', 'storage:own', 'settings:own'] as never,
    results: { 'workspace.list': { workspaces: [], truncated: false }, 'project.list': { projects: [{ id: 'p1', name: 'kaizen-org' }, { id: 'p2', name: '-rf' }], truncated: false } } as never
  })
  // El medidor real del worker se prueba con un ejecutor falso: el worker usa `ejecutarEngram` por defecto, asi que aqui se inyecta la fuente.
  const medir = crearMedidorSync({ ejecutar: ejecutarTexto, proyectos: async () => nombresDeProyecto(['kaizen-org', '-rf']), ahora: () => T0 })
  const mcps = { leerConfig: () => CONFIG, servidores: () => new Set<string>(), equipo: () => 'equipo-uno', ahora: () => T0, sincronizacion: medir, historial: null }
  const worker = await mountWorker({ default: (orca: Parameters<typeof activar>[0]) => activar(orca, { mcps }) }, { host, hooks: [{ event: 'agent.tool.after' }] })
  return { host, worker }
}

test('privacidad: con salida cruda que trae URL y token falsos, nada de eso llega al panel, al almacenamiento ni a los registros', async () => {
  const { host, worker } = await montarWorker(async (a) => SALIDA(undefined, undefined, a.includes('--project') ? 'enrolled (kaizen-org)' : undefined))
  const e = (await worker.request('kaizen.mcps', {})) as EstadoMcps
  assert.deepEqual(e.sincronizacion.map((f) => [f.estado, f.configurado, f.tokenListo, f.enrolados, f.ultimoSync, f.comprobadoEn]), [['ok', true, true, 1, null, T0]])
  assert.equal(contiene(e), false)
  assert.equal(contiene(await host.callsOf('storage.set')), false)
  assert.equal(contiene(worker.logs), false)
  await worker.deactivate()
})

test('privacidad: un fallo del CLI cuyo mensaje lleva URL y token no se muestra ni se registra', async () => {
  const { host, worker } = await montarWorker(async () => {
    throw new Error(`conexion a ${URL_FALSA} con ${TOKEN_FALSO}`)
  })
  const e = (await worker.request('kaizen.mcps', {})) as EstadoMcps
  assert.equal(e.sincronizacion[0]!.estado, 'sin-medir')
  assert.equal(contiene(e), false)
  assert.equal(contiene(await host.callsOf('storage.set')), false)
  assert.equal(contiene(worker.logs), false)
  await worker.deactivate()
})

// Las rutas de prueba se arman por partes: el repo no puede contener ninguna ruta privada literal.
const CASA = ['', 'home', 'alguien'].join('/')
const CASA2 = ['', 'home', 'ana'].join('/')

// ---- ejecutor: solo una salida exitosa cuenta, rutas fijas, cwd neutro y entorno minimo -----------------------------------------
type Intento = { archivo: string; args: string[]; cwd: string; env: Record<string, string> }
function ejecutorFalso(respuesta: (archivo: string) => { error: (Error & { killed?: boolean; code?: unknown; signal?: unknown }) | null; stdout: string }, entorno: Record<string, string | undefined> = { HOME: CASA }) {
  const intentos: Intento[] = []
  const lanzar: Lanzador = (archivo, args, o, llamada) => {
    intentos.push({ archivo, args, cwd: o.cwd, env: o.env })
    const r = respuesta(archivo)
    llamada(r.error, r.stdout)
    return { stdin: { end() {} } }
  }
  return { intentos, ejecutar: crearEjecutor({ lanzar, entorno, cwd: '/tmp' }) }
}
const falla = (extra: object) => Object.assign(new Error(`Command failed: engram cloud status ${URL_FALSA} ${TOKEN_FALSO}`), extra)

test('una salida NO exitosa nunca usa stdout: codigo 1, killed, tiempo agotado, tope excedido y error de lanzamiento dan Sin medir', async () => {
  const valida = SALIDA(undefined, undefined, 'enrolled (kaizen-org)')
  const casos: [string, object][] = [
    ['codigo 1 con stdout valido', { code: 1, killed: false }],
    ['killed', { code: null, killed: true, signal: 'SIGTERM' }],
    ['tiempo agotado', { code: null, killed: true, signal: 'SIGTERM' }],
    ['salida truncada por el tope', { code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER', killed: true }],
    ['error de lanzamiento', { code: 'EACCES' }],
    ['terminado por senal', { code: null, signal: 'SIGKILL' }]
  ]
  for (const [nombre, e] of casos) {
    const { ejecutar, intentos } = ejecutorFalso(() => ({ error: falla(e), stdout: valida }))
    await assert.rejects(ejecutar(['cloud', 'status']), (err: Error) => !/servidor-falso|FALSO|status|cloud/.test(err.message), nombre)
    assert.equal(intentos.length, 1, `${nombre}: un fallo que no es ENOENT no prueba mas rutas`)
    const medida = await crearMedidorSync({ ejecutar, proyectos: async () => ['kaizen-org'], ahora: () => T0 })()
    assert.equal(medida, null, `${nombre}: Sin medir`)
  }
})

test('solo el codigo 0 devuelve la salida; ENOENT pasa a la ruta siguiente y sin ejecutable en ninguna rechaza', async () => {
  const ok = ejecutorFalso((a) => (a.startsWith(`${CASA}/`) ? { error: falla({ code: 'ENOENT' }), stdout: '' } : { error: null, stdout: SALIDA() }))
  assert.equal(await ok.ejecutar(['cloud', 'status']), SALIDA())
  assert.deepEqual(ok.intentos.map((i) => i.archivo), [`${CASA}/.local/bin/engram`, '/usr/local/bin/engram'])
  const nada = ejecutorFalso(() => ({ error: falla({ code: 'ENOENT' }), stdout: '' }))
  await assert.rejects(nada.ejecutar(['cloud', 'status']), /no esta instalado/)
  assert.equal(nada.intentos.length, 4)
})

test('rutas fijas y absolutas, sin PATH; cwd neutro; argv tal cual', async () => {
  assert.deepEqual(rutasDeEngram(CASA2), [`${CASA2}/.local/bin/engram`, '/usr/local/bin/engram', '/usr/bin/engram', '/opt/homebrew/bin/engram'])
  assert.deepEqual(rutasDeEngram(null), ['/usr/local/bin/engram', '/usr/bin/engram', '/opt/homebrew/bin/engram'])
  assert.deepEqual(rutasDeEngram('relativa'), ['/usr/local/bin/engram', '/usr/bin/engram', '/opt/homebrew/bin/engram'])
  const { ejecutar, intentos } = ejecutorFalso(() => ({ error: null, stdout: SALIDA() }), { HOME: CASA2, PATH: '/ruta/rara:/otra' })
  await ejecutar(['cloud', 'status', '--project', 'kaizen-org'])
  assert.ok(intentos.every((i) => i.archivo.startsWith('/') && i.cwd === '/tmp'))
  assert.deepEqual(intentos[0]!.args, ['cloud', 'status', '--project', 'kaizen-org'])
  assert.equal(intentos[0]!.env.PATH, '/usr/local/bin:/usr/bin:/bin', 'PATH fijo, no el del worker')
})

test('entorno del hijo: solo la lista de permitidos; el resto del entorno del worker no pasa', () => {
  const origen = {
    HOME: CASA2, LANG: 'es_CO.UTF-8', LC_ALL: undefined, PATH: '/ruta/rara', USER: 'ana', SHELL: '/bin/zsh',
    ENGRAM_CLOUD_SERVER: URL_FALSA, ENGRAM_CLOUD_TOKEN: TOKEN_FALSO, ENGRAM_DATA_DIR: '/datos', ENGRAM_PORT: '7437',
    ENGRAM_JWT_SECRET: 'otro-secreto', ENGRAM_DATABASE_URL: 'postgres://x', ENGRAM_HTTP_TOKEN: 'otro', ENGRAM_TOKEN: 'otro',
    ANTHROPIC_API_KEY: 'sk-falso', GITHUB_TOKEN: 'gh-falso', AWS_SECRET_ACCESS_KEY: 'aws-falso', ORCA_PAIRING_CODE: 'par-falso'
  }
  const e = entornoDelHijo(origen)
  assert.deepEqual(Object.keys(e).sort(), ['ENGRAM_CLOUD_SERVER', 'ENGRAM_CLOUD_TOKEN', 'ENGRAM_DATA_DIR', 'ENGRAM_NO_UPDATE_CHECK', 'ENGRAM_PORT', 'HOME', 'LANG', 'PATH'])
  assert.equal(e.PATH, '/usr/local/bin:/usr/bin:/bin')
  assert.equal(e.ENGRAM_NO_UPDATE_CHECK, '1')
  assert.deepEqual([...VARIABLES_PERMITIDAS].sort(), ['ENGRAM_CLOUD_SERVER', 'ENGRAM_CLOUD_TOKEN', 'ENGRAM_DATA_DIR', 'ENGRAM_PORT', 'HOME', 'LANG', 'LC_ALL'])
  for (const prohibido of ['otro-secreto', 'postgres', 'sk-falso', 'gh-falso', 'aws-falso', 'par-falso', '/ruta/rara']) assert.equal(JSON.stringify(e).includes(prohibido), false, prohibido)
})

// ---- Windows: el CLI es `engram.exe` (p. ej. `go install` lo deja en `%USERPROFILE%\\go\\bin`) y la medida debe encontrarlo ---------------------------
// Las rutas de Windows se arman por partes: el repo no puede contener ninguna ruta de Windows literal.
const w = (...partes: string[]): string => ['C:', ...partes].join('\\')
const PERFIL = w('Users', 'ana')
const ENTORNO_WIN = { HOME: PERFIL, USERPROFILE: PERFIL, LOCALAPPDATA: `${PERFIL}\\AppData\\Local`, APPDATA: `${PERFIL}\\AppData\\Roaming`, SystemRoot: w('Windows'), TEMP: w('Temp'), PATH: w('ruta', 'rara'), ANTHROPIC_API_KEY: 'sk-falso', ENGRAM_CLOUD_TOKEN: TOKEN_FALSO }

test('compatibilidad con Windows: busca engram.exe en las rutas fijas del perfil y no en rutas de Linux', () => {
  assert.deepEqual(rutasDeEngram(PERFIL, 'win32', ENTORNO_WIN), [
    `${PERFIL}\\go\\bin\\engram.exe`,
    `${PERFIL}\\.local\\bin\\engram.exe`,
    `${PERFIL}\\scoop\\shims\\engram.exe`,
    `${PERFIL}\\AppData\\Local\\Programs\\engram\\engram.exe`,
    w('Program Files', 'engram', 'engram.exe')
  ])
  assert.deepEqual(rutasDeEngram(null, 'win32', {}), [w('Program Files', 'engram', 'engram.exe')])
  assert.deepEqual(rutasDeEngram('relativa', 'win32', { USERPROFILE: '..\\x' }), [w('Program Files', 'engram', 'engram.exe')], 'una ruta que no es absoluta no se usa')
})

test('seguridad del entorno en Windows: solo la lista de permitidos mas las variables del perfil, con PATH fijo de sistema', () => {
  const e = entornoDelHijo(ENTORNO_WIN, 'win32')
  assert.deepEqual(Object.keys(e).sort(), ['APPDATA', 'ENGRAM_CLOUD_TOKEN', 'ENGRAM_NO_UPDATE_CHECK', 'HOME', 'LOCALAPPDATA', 'PATH', 'SystemRoot', 'TEMP', 'USERPROFILE'])
  assert.equal(e.PATH, `${w('Windows', 'System32')};${w('Windows')}`)
  assert.equal(JSON.stringify(e).includes('sk-falso') || JSON.stringify(e).includes('ruta'), false)
  assert.deepEqual([...VARIABLES_PERMITIDAS_WINDOWS].sort(), ['APPDATA', 'LOCALAPPDATA', 'SystemRoot', 'TEMP', 'TMP', 'USERPROFILE'])
  assert.equal(entornoDelHijo({ SystemRoot: '..\\x' }, 'win32').PATH, `${w('Windows', 'System32')};${w('Windows')}`, 'un SystemRoot no absoluto no entra al PATH')
})

test('compatibilidad con Windows: con engram.exe solo en go\\bin la medida sale sana, no Sin medir', async () => {
  const win = ejecutorFalsoWin((archivo) => (archivo === `${PERFIL}\\go\\bin\\engram.exe` ? { error: null, stdout: SALIDA(undefined, undefined, 'enrolled (kaizen-org)') } : { error: falla({ code: 'ENOENT' }), stdout: '' }))
  const medida = await crearMedidorSync({ ejecutar: win.ejecutar, proyectos: async () => [], ahora: () => T0 })()
  assert.deepEqual(medida, { configurado: true, tokenListo: true, enrolados: 1, ultimoSync: null })
  assert.ok(win.intentos.every((i) => i.archivo.endsWith('engram.exe') && i.cwd === w('Temp') && i.env.PATH === `${w('Windows', 'System32')};${w('Windows')}`))
})

function ejecutorFalsoWin(respuesta: (archivo: string) => { error: (Error & { killed?: boolean; code?: unknown; signal?: unknown }) | null; stdout: string }, entorno: Record<string, string | undefined> = ENTORNO_WIN) {
  const intentos: Intento[] = []
  const lanzar: Lanzador = (archivo, args, o, llamada) => {
    intentos.push({ archivo, args, cwd: o.cwd, env: o.env })
    const r = respuesta(archivo)
    llamada(r.error, r.stdout)
    return { stdin: { end() {} } }
  }
  return { intentos, ejecutar: crearEjecutor({ lanzar, entorno, cwd: w('Temp'), plataforma: 'win32' }) }
}

// ---- causa exacta de «Sin medir»: codigo cerrado, nunca texto de la salida --------------------------------------------------------------------------
test('causa de Sin medir: CLI ausente, plazo agotado, salida distinta y error de ejecucion se distinguen sin usar la salida', async () => {
  const casos: [string, (archivo: string) => { error: (Error & { killed?: boolean; code?: unknown; signal?: unknown }) | null; stdout: string }, string][] = [
    ['no-instalado', () => ({ error: falla({ code: 'ENOENT' }), stdout: '' }), 'no-instalado'],
    ['plazo', () => ({ error: falla({ code: null, killed: true, signal: 'SIGTERM' }), stdout: '' }), 'plazo'],
    ['tope de salida', () => ({ error: falla({ code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER', killed: true }), stdout: '' }), 'fallo'],
    ['codigo de salida 1', () => ({ error: falla({ code: 1 }), stdout: '' }), 'fallo'],
    ['salida distinta', () => ({ error: null, stdout: 'command not found' }), 'salida']
  ]
  for (const [nombre, respuesta, causa] of casos) {
    const w = ejecutorFalsoWin(respuesta)
    const medir = crearMedidorSync({ ejecutar: w.ejecutar, proyectos: async () => [], ahora: () => T0 })
    assert.equal(medir.causa(), null, `${nombre}: antes de medir no hay causa`)
    assert.equal(await medir(), null, nombre)
    assert.equal(medir.causa(), causa, nombre)
  }
  const sana = crearMedidorSync({ ejecutar: async () => SALIDA(undefined, undefined, 'enrolled (a)'), proyectos: async () => ['a'], ahora: () => T0 })
  await sana()
  assert.equal(sana.causa(), null)
})

test('causa de Sin medir en el panel: llega como codigo cerrado y ni la URL ni el token del fallo salen en el estado', async () => {
  for (const [lanzado, esperada] of [[Object.assign(new Error(`${URL_FALSA} ${TOKEN_FALSO}`), { code: 'ENOENT' }), 'no-instalado'], [Object.assign(new Error(TOKEN_FALSO), { code: null, killed: true }), 'plazo']] as const) {
    const w = ejecutorFalsoWin(() => ({ error: lanzado, stdout: '' }))
    const { host, worker } = await montarWorker(w.ejecutar)
    const e = (await worker.request('kaizen.mcps', {})) as EstadoMcps
    assert.deepEqual([e.sincronizacion[0]!.estado, e.sincronizacion[0]!.causa], ['sin-medir', esperada])
    assert.equal(contiene(e), false)
    assert.equal(contiene(await host.callsOf('storage.set')), false)
    assert.equal(contiene(worker.logs), false)
    await worker.deactivate()
  }
})

// ---- resolucion de rutas de Windows con entornos simulados (por nombre de variable) -----------------------------------------------------------------
function rutasProbadas(entorno: Record<string, string | undefined>) {
  const w = ejecutorFalsoWin(() => ({ error: falla({ code: 'ENOENT' }), stdout: '' }), entorno)
  return w.ejecutar(['cloud', 'status']).then(
    () => w.intentos,
    () => w.intentos
  )
}

test('compatibilidad con Windows: ProgramFiles, USERPROFILE y LOCALAPPDATA del entorno del worker llegan al resolvedor de rutas', async () => {
  const otroDisco = ['D:', 'Programas'].join('\\')
  const completo = await rutasProbadas({ ...ENTORNO_WIN, ProgramFiles: otroDisco })
  assert.deepEqual(completo.map((i) => i.archivo), [
    `${PERFIL}\\go\\bin\\engram.exe`, `${PERFIL}\\.local\\bin\\engram.exe`, `${PERFIL}\\scoop\\shims\\engram.exe`,
    `${PERFIL}\\AppData\\Local\\Programs\\engram\\engram.exe`, `${otroDisco}\\engram\\engram.exe`
  ])
  assert.equal(completo.some((i) => 'ProgramFiles' in i.env), false, 'ProgramFiles sirve para resolver la ruta pero no se reenvia al hijo')
  const soloProgramas = await rutasProbadas({ ProgramFiles: otroDisco })
  assert.deepEqual(soloProgramas.map((i) => i.archivo), [`${otroDisco}\\engram\\engram.exe`])
  const soloPerfil = await rutasProbadas({ USERPROFILE: PERFIL })
  assert.deepEqual(soloPerfil.map((i) => i.archivo), [`${PERFIL}\\go\\bin\\engram.exe`, `${PERFIL}\\.local\\bin\\engram.exe`, `${PERFIL}\\scoop\\shims\\engram.exe`, w('Program Files', 'engram', 'engram.exe')])
  const soloLocal = await rutasProbadas({ LOCALAPPDATA: `${PERFIL}\\AppData\\Local` })
  assert.deepEqual(soloLocal.map((i) => i.archivo), [`${PERFIL}\\AppData\\Local\\Programs\\engram\\engram.exe`, w('Program Files', 'engram', 'engram.exe')])
})

test('compatibilidad con Windows: sin ninguna variable de entorno solo queda la ruta fija del sistema y el resultado es no instalado', async () => {
  const w2 = ejecutorFalsoWin(() => ({ error: falla({ code: 'ENOENT' }), stdout: '' }), {})
  await assert.rejects(w2.ejecutar(['cloud', 'status']), /no esta instalado/)
  assert.deepEqual(w2.intentos.map((i) => i.archivo), [w('Program Files', 'engram', 'engram.exe')])
  const roto = await rutasProbadas({ USERPROFILE: 'relativa', LOCALAPPDATA: '..\\x', ProgramFiles: 'tampoco' })
  assert.deepEqual(roto.map((i) => i.archivo), [w('Program Files', 'engram', 'engram.exe')], 'una variable que no es una ruta absoluta se ignora')
})

// ---- credenciales del cloud: se reenvian por nombre permitido y no salen por ningun otro lado ------------------------------------------------------
const CENTINELA_SERVIDOR = ['centinela', 'servidor', 'F1a2b3'].join('-')
const CENTINELA_TOKEN = ['centinela', 'token', 'Z9y8x7'].join('-')
const ENTORNO_CENTINELA = { ...ENTORNO_WIN, ENGRAM_CLOUD_SERVER: CENTINELA_SERVIDOR, ENGRAM_CLOUD_TOKEN: CENTINELA_TOKEN }
const con = (v: unknown): boolean => JSON.stringify(v).includes(CENTINELA_SERVIDOR) || JSON.stringify(v).includes(CENTINELA_TOKEN)

test('privacidad de credenciales: el servidor y el token llegan solo al entorno del hijo, nunca a los argumentos, y el entorno no se reutiliza entre llamadas', async () => {
  const w3 = ejecutorFalsoWin(() => ({ error: null, stdout: SALIDA() }), ENTORNO_CENTINELA)
  await w3.ejecutar(['cloud', 'status'])
  await w3.ejecutar(['cloud', 'status', '--project', 'kaizen-org'])
  assert.equal(w3.intentos[0]!.env.ENGRAM_CLOUD_TOKEN, CENTINELA_TOKEN, 'el CLI recibe el token para medir (decision vigente del Owner, PR 43)')
  assert.equal(con(w3.intentos.map((i) => [i.archivo, i.args, i.cwd])), false)
  assert.notEqual(w3.intentos[0]!.env, w3.intentos[1]!.env, 'cada llamada arma su propio entorno')
})

test('privacidad de credenciales: ni un error, ni stdout o stderr del CLI, ni el estado del panel, el almacenamiento o los registros contienen el servidor ni el token', async () => {
  const casos: [string, () => { error: (Error & { killed?: boolean; code?: unknown; signal?: unknown }) | null; stdout: string }][] = [
    ['ejecucion fallida con el token en el mensaje', () => ({ error: falla({ code: 1, message: `${CENTINELA_SERVIDOR} ${CENTINELA_TOKEN}` }), stdout: `${CENTINELA_SERVIDOR} ${CENTINELA_TOKEN}` })],
    ['plazo agotado con stdout que repite las credenciales', () => ({ error: falla({ code: null, killed: true, message: CENTINELA_TOKEN }), stdout: `Cloud status: configured ${CENTINELA_TOKEN}` })],
    ['salida distinta que las repite', () => ({ error: null, stdout: `otra cosa ${CENTINELA_SERVIDOR} ${CENTINELA_TOKEN}` })],
    ['salida sana que trae el servidor y el token', () => ({ error: null, stdout: `Cloud status: configured (target=cloud)\nServer: ${CENTINELA_SERVIDOR}\nAuth status: ready\nToken: ${CENTINELA_TOKEN}\nProject enrollment: enrolled (kaizen-org)\n` })]
  ]
  for (const [nombre, respuesta] of casos) {
    const w4 = ejecutorFalsoWin(respuesta, ENTORNO_CENTINELA)
    const errores: string[] = []
    try {
      await w4.ejecutar(['cloud', 'status'])
    } catch (e) {
      errores.push(String((e as Error).message), String((e as Error).stack ?? '').split('\n')[0] ?? '')
    }
    assert.equal(con(errores), false, `${nombre}: el error no lleva credenciales`)
    const { host, worker } = await montarWorker(w4.ejecutar)
    const e = (await worker.request('kaizen.mcps', {})) as EstadoMcps
    assert.equal(con(e), false, `${nombre}: estado del panel`)
    assert.equal(con(await host.callsOf('storage.set')), false, `${nombre}: almacenamiento`)
    assert.equal(con(worker.logs), false, `${nombre}: registros`)
    await worker.deactivate()
  }
})
