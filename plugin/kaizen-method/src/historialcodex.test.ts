import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import activar from './worker'
import { crearLectorHistorial, usosDeLinea, ventanaDe, type ArchivoHistorial, type DepsHistorial } from './historial'
import { analizadorCodex, FUENTE_CODEX } from './historialcodex'
import { crearHistorialCodex, crearHistorialConfinado, fsReal, MAX_ARCHIVOS, MAX_CUENTAS, raizCodex, raizCuentasCodexOrca, type FsHistorial, type StatArchivo } from './mcpsio'
import { anotarUso, esReservado, idDeServidor, nombreDeCwd, nombreDeProyectoValido, parsearConfig, proyectoDeCwd, registroValido, registroVacio } from './mcps'
import type { EstadoMcps } from './protocol'

const T0 = Date.UTC(2026, 11, 31, 12, 0)
const DIA = 86_400_000
const CONFIG = readFileSync(new URL('../mcps-obligatorios.json', import.meta.url), 'utf8')
const MCPS = parsearConfig(CONFIG).mcps
const VENTANA = ventanaDe(T0)
// Datos privados FALSOS, armados por partes: el repo no debe contener ninguna ruta, credencial ni prompt literal.
const SECRETO = ['sk', 'FALSO', 'codex', '0123456789'].join('-')
const PROMPT = ['frase', 'privada', 'del', 'usuario', 'de', 'codex'].join(' ')
const CARPETA = ['', 'home', 'ana', 'privado', 'mi-proyecto-codex'].join('/')
const PERFIL = 'home'
const codificar = (t: string): Uint8Array => new TextEncoder().encode(t)

/** Linea de sesion de Codex: llamada MCP terminada, con argumentos y resultado privados que NO deben salir. */
function llamada(servidor: unknown, opciones: { at?: number; status?: unknown; tipo?: unknown; timestamp?: unknown; herramienta?: string } = {}): string {
  return JSON.stringify({
    timestamp: opciones.timestamp ?? new Date(opciones.at ?? T0 - DIA).toISOString(),
    ordinal: 7,
    type: 'event_msg',
    payload: {
      type: 'item_completed',
      thread_id: 'hilo-falso',
      item: {
        type: opciones.tipo ?? 'McpToolCall',
        id: 'x',
        server: servidor,
        tool: opciones.herramienta ?? 'mem_save',
        status: opciones.status ?? 'completed',
        arguments: { query: PROMPT, token: SECRETO, archivo: `${CARPETA}/secreto.txt` },
        result: { content: [{ type: 'text', text: PROMPT }] },
        duration: { secs: 0, nanos: 5 }
      }
    }
  })
}
const contexto = (tipo: 'session_meta' | 'turn_context', cwd: unknown = CARPETA): string => JSON.stringify({ timestamp: new Date(T0 - DIA).toISOString(), type: tipo, payload: { cwd, base_instructions: { text: PROMPT } } })
const analizar = (lineas: string[]) => {
  const f = analizadorCodex(MCPS, VENTANA)
  return lineas.flatMap((l) => f(l))
}

test('nombres con que Codex expone los MCP: el servidor configurado y su forma con guiones bajos dan el id canonico y los parecidos no cuentan', () => {
  const cuentan: [string, string][] = [
    ['codebase-memory-mcp', 'codebase'],
    ['codebase_memory_mcp', 'codebase'],
    ['codebase', 'codebase'],
    ['engram', 'engram-local'],
    ['plugin_engram_engram', 'engram-local'],
    ['plugin-engram-engram', 'engram-local'],
    ['engram-bot', 'engram-local'],
    ['engram_bot', 'engram-local']
  ]
  for (const [servidor, id] of cuentan) assert.equal(idDeServidor(servidor, MCPS), id, servidor)
  for (const servidor of ['engram-cloud', 'engram_cloud', 'engramx', 'codebase2', 'Engram', 'codebase_memory', 'codebase-memory-mcp-2', 'mcp__engram', 'engram__x', '', 'a b']) assert.equal(idDeServidor(servidor, MCPS), null, servidor)
  for (const raro of [undefined, null, 7, {}, ['engram']]) assert.equal(idDeServidor(raro, MCPS), null)
})

test('nombres con que Codex expone los MCP: si dos MCP solo difieren en guiones y guiones bajos, la forma normalizada no se atribuye a ninguno', () => {
  const dos = parsearConfig(JSON.stringify({ version: 1, mcps: [{ id: 'uno', nombre: 'uno', servidores: ['mi-mcp'] }, { id: 'dos', nombre: 'dos', servidores: ['mi_mcp'] }] })).mcps
  assert.equal(idDeServidor('mi-mcp', dos), 'uno')
  assert.equal(idDeServidor('mi_mcp', dos), 'dos')
  assert.equal(idDeServidor('mi-mcp'.replace('-', '_'), dos), 'dos')
  assert.equal(idDeServidor('Mi-mcp', dos), null)
})

test('forma de la linea de Codex: solo cuenta una llamada MCP completada con hora legible', () => {
  assert.deepEqual(analizar([llamada('engram')]).map((u) => [u.id, u.at]), [['engram-local', T0 - DIA]])
  assert.deepEqual(analizar([llamada('engram', { status: 'failed' })]), [], 'una llamada fallida no demuestra uso')
  assert.deepEqual(analizar([llamada('engram', { status: undefined }).replace('"completed"', '"inProgress"')]), [])
  assert.deepEqual(analizar([llamada('engram', { tipo: 'CommandExecution' }), llamada('engram', { tipo: 'mcptoolcall' })]), [])
  assert.deepEqual(analizar([llamada('servidor-ajeno')]), [])
  assert.deepEqual(analizar([llamada('engram').replace('"event_msg"', '"response_item"'), llamada('engram').replace('"item_completed"', '"item_started"')]), [])
  assert.deepEqual(analizar([llamada('engram', { timestamp: 'ayer' }), llamada('engram', { timestamp: 12345 })]), [])
})

test('ventana de tiempo por evento de Codex: cada llamada se filtra por su propia hora, con tolerancia fija para el reloj', () => {
  const r = analizar([llamada('engram', { at: T0 - 31 * DIA }), llamada('codebase-memory-mcp', { at: T0 - 29 * DIA }), llamada('engram', { at: T0 + 4 * 60_000 }), llamada('engram', { at: T0 + 6 * 60_000 })])
  assert.deepEqual(r.map((u) => [u.id, u.at]), [['codebase', T0 - 29 * DIA], ['engram-local', T0 + 4 * 60_000]])
})

test('privacidad del historial de Codex: de una llamada con prompt, ruta, argumentos, resultado y token solo salen id, hora y nombre corto del proyecto', () => {
  const r = analizar([contexto('session_meta'), llamada('engram')])
  assert.deepEqual(r, [{ id: 'engram-local', at: T0 - DIA, proyecto: 'mi-proyecto-codex' }])
  const texto = JSON.stringify(r)
  for (const privado of [PROMPT, SECRETO, 'ana', 'secreto.txt', 'hilo-falso', 'privado', 'mem_save']) assert.equal(texto.includes(privado), false, privado)
})

test('proyecto de una sesion de Codex: el ultimo contexto visto manda, y sin contexto es sin proyecto', () => {
  const otra = ['', 'x', 'otro-proyecto'].join('/')
  const r = analizar([llamada('engram'), contexto('session_meta'), llamada('engram'), contexto('turn_context', otra), llamada('codebase')])
  assert.deepEqual(r.map((u) => [u.id, u.proyecto]), [['engram-local', 'sin proyecto'], ['engram-local', 'mi-proyecto-codex'], ['codebase', 'otro-proyecto']])
  assert.equal(analizar([contexto('turn_context', 42), llamada('engram')])[0]!.proyecto, 'sin proyecto')
  const otroArchivo = analizadorCodex(MCPS, VENTANA)
  analizadorCodex(MCPS, VENTANA)(contexto('session_meta'))
  assert.equal(otroArchivo(llamada('engram'))[0]!.proyecto, 'sin proyecto', 'el proyecto no pasa de un archivo a otro')
})

test('entradas hostiles de Codex: lineas con otra forma, valores raros o texto que solo menciona la llamada no cuentan ni lanzan', () => {
  const hostiles = [
    '',
    'no es json "McpToolCall"',
    '{"type":"event_msg","payload":{"type":"item_completed","item":{"type":"McpToolCall"',
    'null',
    '[]',
    '7',
    '"McpToolCall"',
    JSON.stringify({ type: 'event_msg', timestamp: new Date(T0 - DIA).toISOString(), payload: null }),
    JSON.stringify({ type: 'event_msg', timestamp: new Date(T0 - DIA).toISOString(), payload: { type: 'item_completed', item: null } }),
    JSON.stringify({ type: 'event_msg', timestamp: new Date(T0 - DIA).toISOString(), payload: { type: 'item_completed', item: [] } }),
    JSON.stringify({ type: 'event_msg', timestamp: new Date(T0 - DIA).toISOString(), payload: { type: 'item_completed', item: { type: 'McpToolCall', status: 'completed', server: { toString: 'engram' } } } }),
    JSON.stringify({ type: 'event_msg', timestamp: new Date(T0 - DIA).toISOString(), payload: { type: 'item_completed', item: { type: 'McpToolCall', status: 'completed', server: ['engram'] } } }),
    JSON.stringify({ type: 'event_msg', timestamp: new Date(T0 - DIA).toISOString(), payload: { type: 'item_completed', item: { type: 'McpToolCall', status: 'completed' } } }),
    // El texto de un mensaje del usuario o del modelo que cita una llamada no es una llamada.
    JSON.stringify({ type: 'response_item', timestamp: new Date(T0 - DIA).toISOString(), payload: { type: 'message', content: [{ type: 'text', text: llamada('engram') }] } }),
    JSON.stringify({ type: 'event_msg', timestamp: new Date(T0 - DIA).toISOString(), payload: { type: 'agent_message', message: llamada('engram') } }),
    llamada('engram').replace('{"timestamp"', '\uFEFF{"timestamp"'),
    '{"__proto__":{"type":"event_msg"},"constructor":{"prototype":{"type":"event_msg"}}}',
    `{"a":${'['.repeat(5000)}${']'.repeat(5000)}}`
  ]
  assert.deepEqual(analizar(hostiles), [])
  // Un `__proto__` dentro del item no cambia lo que se entiende.
  assert.deepEqual(analizar(['{"type":"event_msg","timestamp":"2026-12-30T12:00:00.000Z","payload":{"type":"item_completed","item":{"__proto__":{"type":"McpToolCall","status":"completed","server":"engram"}}}}']), [])
})

// ---- lector con la fuente de Codex ------------------------------------------------------------------------------------------------------------
type ArchivoFalso = { texto: string; modificado?: number }
function disco(archivos: Record<string, ArchivoFalso>) {
  const deps: DepsHistorial = {
    listar: async () => ({ archivos: Object.entries(archivos).map(([r, a]): ArchivoHistorial => ({ ruta: r, tamano: codificar(a.texto).length, modificado: a.modificado ?? T0 - DIA })), omisiones: {} }),
    abrir: async (r) => {
      const a = archivos[r]
      if (a === undefined) return null
      const bytes = codificar(a.texto)
      return { tamano: bytes.length, leer: async (desde, largo) => bytes.slice(desde, desde + largo), cerrar: async () => undefined }
    },
    ahora: () => T0
  }
  return deps
}

test('lector del historial de Codex: queda el uso mas reciente por MCP de todos los archivos y cada archivo lleva su propio proyecto', async () => {
  const otro = ['', 'y', 'segundo-proyecto'].join('/')
  const deps = disco({
    a: { texto: [contexto('session_meta'), llamada('engram', { at: T0 - 5 * DIA }), llamada('codebase-memory-mcp', { at: T0 - 9 * DIA })].join('\n') },
    b: { texto: [contexto('session_meta', otro), llamada('engram', { at: T0 - 2 * DIA })].join('\n') },
    c: { texto: [llamada('engram', { at: T0 - 40 * DIA }), llamada('servidor-ajeno')].join('\n'), modificado: T0 - 40 * DIA }
  })
  const r = await crearLectorHistorial(deps, MCPS, FUENTE_CODEX)()
  assert.deepEqual(Object.values(r.usos).map((u) => [u.id, u.at, u.proyecto]).sort(), [['codebase', T0 - 9 * DIA, 'mi-proyecto-codex'], ['engram-local', T0 - 2 * DIA, 'segundo-proyecto']])
  assert.equal(r.parcial, false)
})

test('lector del historial de Codex: una linea mayor que el tope se descarta sola y se marca, y el resto del archivo sigue contando', async () => {
  const enorme = llamada('engram').replace(PROMPT, 'x'.repeat(3 * 1024 * 1024))
  const deps = disco({ a: { texto: [contexto('session_meta'), enorme, llamada('codebase-memory-mcp')].join('\n') } })
  const r = await crearLectorHistorial(deps, MCPS, FUENTE_CODEX)()
  assert.deepEqual(Object.keys(r.usos), ['codebase'])
  assert.deepEqual([r.parcial, r.omisiones], [true, { linea_larga: 1 }])
})

// ---- confinamiento de las raices de Codex ------------------------------------------------------------------------------------------------------
test('resolucion determinista de las carpetas de Codex: variable absoluta o carpeta del perfil, nunca una ruta relativa', () => {
  assert.equal(raizCodex({}, '/casa'), '/casa/.codex/sessions')
  assert.equal(raizCodex({ CODEX_HOME: '/datos/codex' }, '/casa'), '/datos/codex/sessions')
  assert.equal(raizCodex({ CODEX_HOME: 'relativa/codex' }, '/casa'), '/casa/.codex/sessions')
  assert.equal(raizCodex({ CODEX_HOME: '' }, '/casa'), '/casa/.codex/sessions')
  assert.equal(raizCuentasCodexOrca({}, '/casa'), '/casa/.config/orca/codex-accounts')
  assert.equal(raizCuentasCodexOrca({ XDG_CONFIG_HOME: '/cfg' }, '/casa'), '/cfg/orca/codex-accounts')
  assert.equal(raizCuentasCodexOrca({ XDG_CONFIG_HOME: '../cfg' }, '/casa'), '/casa/.config/orca/codex-accounts')
})

type Nodo = { tipo: 'archivo' | 'enlace'; texto: string; ino: number }
/** Sistema de archivos simulado: directorios implicitos por prefijo, enlaces simbolicos de carpeta por `reales` (ruta -> destino real). */
function fsFalso(nodos: Map<string, Nodo>, reales: Record<string, string> = {}) {
  const stat = (n: Nodo): StatArchivo => ({ size: n.texto.length, mtimeMs: T0 - DIA, dev: 1, ino: n.ino, nlink: 1, enlace: n.tipo === 'enlace', archivo: n.tipo === 'archivo' })
  const dirs = new Set<string>()
  for (const r of nodos.keys()) for (let i = r.indexOf('/', 1); i !== -1; i = r.indexOf('/', i + 1)) dirs.add(r.slice(0, i))
  const fs: FsHistorial = {
    readdir: async (dir) => {
      const prefijo = `${dir}/`
      const vistos = new Map<string, Nodo | null>()
      for (const [r, n] of nodos) if (r.startsWith(prefijo)) vistos.set(r.slice(prefijo.length).split('/')[0]!, r.slice(prefijo.length).includes('/') ? null : n)
      for (const d of dirs) if (d.startsWith(prefijo) && !d.slice(prefijo.length).includes('/')) vistos.set(d.slice(prefijo.length), vistos.get(d.slice(prefijo.length)) ?? null)
      return [...vistos].map(([name, n]) => ({ name, enlace: n?.tipo === 'enlace', directorio: n === null, archivo: n?.tipo === 'archivo' }))
    },
    lstat: async (r) => {
      const n = nodos.get(r)
      if (n === undefined) {
        if (dirs.has(r)) return { size: 0, mtimeMs: T0 - DIA, dev: 1, ino: 0, nlink: 2, enlace: false, archivo: false } as unknown as StatArchivo
        throw new Error('no existe')
      }
      return stat(n)
    },
    realpath: async (r) => {
      for (const [origen, destino] of Object.entries(reales)) if (r === origen || r.startsWith(`${origen}/`)) return destino + r.slice(origen.length)
      if (!nodos.has(r) && !dirs.has(r)) throw new Error('no existe')
      return r
    },
    abrir: async (r) => {
      const n = nodos.get(r)
      if (n === undefined || n.tipo === 'enlace') throw new Error('no se abre')
      return { fstat: async () => stat(n), leer: async (desde, largo) => codificar(n.texto).slice(desde, desde + largo), cerrar: async () => undefined }
    }
  }
  return fs
}
const PROPIA = '/casa/.codex/sessions'
const CUENTAS = '/casa/.config/orca/codex-accounts'
const archivo = (texto: string, ino: number): Nodo => ({ tipo: 'archivo', texto, ino })
const dia = (raiz: string, nombre: string): string => `${raiz}/2026/12/31/${nombre}.jsonl`

test('historial de Codex confinado: lista la carpeta propia y las sesiones de cada cuenta de Orca, y solo abre lo que listo', async () => {
  const nodos = new Map<string, Nodo>([
    [dia(PROPIA, 'rollout-propio'), archivo(llamada('engram'), 1)],
    [dia(`${CUENTAS}/cuenta-a/${PERFIL}/sessions`, 'rollout-a'), archivo(llamada('codebase-memory-mcp'), 2)],
    [dia(`${CUENTAS}/cuenta-b/${PERFIL}/sessions`, 'rollout-b'), archivo(llamada('engram'), 3)],
    [`${CUENTAS}/cuenta-a/${PERFIL}/auth.json`, archivo(SECRETO, 4)],
    [`${CUENTAS}/cuenta-a/${PERFIL}/sessions/notas.txt`, archivo(SECRETO, 5)]
  ])
  const h = crearHistorialCodex(fsFalso(nodos), PROPIA, CUENTAS)
  const listado = await h.listar(() => false)
  assert.deepEqual(listado.archivos.map((a) => a.ruta).sort(), [dia(PROPIA, 'rollout-propio'), dia(`${CUENTAS}/cuenta-a/${PERFIL}/sessions`, 'rollout-a'), dia(`${CUENTAS}/cuenta-b/${PERFIL}/sessions`, 'rollout-b')].sort())
  assert.deepEqual(listado.omisiones, {})
  assert.notEqual(await h.abrir(dia(`${CUENTAS}/cuenta-a/${PERFIL}/sessions`, 'rollout-a')), null)
  assert.equal(await h.abrir(`${CUENTAS}/cuenta-a/${PERFIL}/auth.json`), null, 'lo que el listado no aprobo no se abre')
  assert.equal(await h.abrir('/otra/ruta.jsonl'), null)
  const r = await crearLectorHistorial({ ...h, ahora: () => T0 }, MCPS, FUENTE_CODEX)()
  assert.deepEqual(Object.keys(r.usos).sort(), ['codebase', 'engram-local'])
})

test('historial de Codex confinado: una cuenta cuya carpeta se alcanza por un enlace, o que es un enlace, no se lee', async () => {
  const nodos = new Map<string, Nodo>([
    [dia(`${CUENTAS}/buena/${PERFIL}/sessions`, 'rollout-b'), archivo(llamada('engram'), 1)],
    [dia(`${CUENTAS}/enlazada/${PERFIL}/sessions`, 'rollout-e'), archivo(llamada('engram'), 2)],
    [`${CUENTAS}/suelta`, { tipo: 'enlace', texto: '', ino: 3 }]
  ])
  const fs = fsFalso(nodos, { [`${CUENTAS}/enlazada/home`]: '/fuera/de/orca' })
  const h = crearHistorialCodex(fs, PROPIA, CUENTAS)
  const listado = await h.listar(() => false)
  assert.deepEqual(listado.archivos.map((a) => a.ruta), [dia(`${CUENTAS}/buena/${PERFIL}/sessions`, 'rollout-b')])
})

test('historial de Codex confinado: el tope de cuentas, el plazo y la ausencia de carpetas dan omisiones por categoria y nunca una excepcion', async () => {
  const nodos = new Map<string, Nodo>()
  for (let i = 0; i < MAX_CUENTAS + 3; i++) nodos.set(dia(`${CUENTAS}/c${String(i).padStart(3, '0')}/${PERFIL}/sessions`, `r${i}`), archivo(llamada('engram'), i + 1))
  const h = crearHistorialCodex(fsFalso(nodos), PROPIA, CUENTAS)
  const l = await h.listar(() => false)
  assert.equal(l.archivos.length, MAX_CUENTAS)
  assert.deepEqual(l.omisiones, { listado: 1 })
  assert.deepEqual((await h.listar(() => true)).omisiones, { tiempo: 1 })
  const vacio = await crearHistorialCodex(fsFalso(new Map()), PROPIA, CUENTAS).listar(() => false)
  assert.deepEqual([vacio.archivos, vacio.omisiones], [[], {}])
})

// ---- panel: el uso de Codex fuera de Orca ---------------------------------------------------------------------------------------------------
async function montarWorker(claude: Record<string, ArchivoFalso> | null, codex: Record<string, ArchivoFalso> | null, almacen: Record<string, unknown> = {}) {
  const host = mockHost({
    capabilities: ['workspace:read', 'storage:own', 'settings:own'] as never,
    results: { 'workspace.list': { workspaces: [], truncated: false }, 'project.list': { projects: [], truncated: false } } as never,
    storage: almacen as never
  })
  const sin = (d: DepsHistorial) => ({ listar: d.listar, abrir: d.abrir })
  const mcps = { leerConfig: () => CONFIG, servidores: () => new Set<string>(), equipo: () => 'equipo-uno', ahora: () => T0, sincronizacion: null, historial: claude === null ? null : sin(disco(claude)), historialCodex: codex === null ? null : sin(disco(codex)) }
  const worker = await mountWorker({ default: (orca: Parameters<typeof activar>[0]) => activar(orca, { mcps }) }, { host, hooks: [{ event: 'agent.tool.after' }] })
  return { host, worker }
}

test('panel con Codex fuera de Orca: el uso sale del historial de Codex aunque el hook nunca se dispare y el estado nombra la fuente', async () => {
  const { host, worker } = await montarWorker(null, { s: { texto: [contexto('session_meta'), llamada('engram', { at: T0 - 2 * DIA }), llamada('codebase-memory-mcp', { at: T0 - 8 * DIA })].join('\n') } })
  const e = (await worker.request('kaizen.mcps', {})) as EstadoMcps
  assert.deepEqual(e.filas.map((f) => [f.id, f.estado, f.at, f.proyecto]), [['codebase', 'antiguo', T0 - 8 * DIA, 'mi-proyecto-codex'], ['engram-local', 'reciente', T0 - 2 * DIA, 'mi-proyecto-codex']])
  assert.deepEqual(e.fuentesHistorial, [{ fuente: 'codex', omisiones: [] }])
  const todo = JSON.stringify([await host.callsOf('storage.set'), e, worker.logs])
  for (const privado of [PROMPT, SECRETO, 'ana', 'secreto.txt', 'hilo-falso', 'privado', 'mem_save']) assert.equal(todo.includes(privado), false, privado)
  await worker.deactivate()
})

test('panel con Claude Code y Codex a la vez: gana el uso mas reciente de las dos fuentes y el estado lista ambas', async () => {
  const claude = JSON.stringify({ type: 'assistant', timestamp: new Date(T0 - 6 * DIA).toISOString(), cwd: '/a/del-claude', message: { content: [{ type: 'tool_use', name: 'mcp__engram__mem_save' }] } })
  const { worker } = await montarWorker({ c: { texto: claude } }, { s: { texto: [contexto('session_meta'), llamada('engram', { at: T0 - 1 * DIA })].join('\n') } })
  const e = (await worker.request('kaizen.mcps', {})) as EstadoMcps
  assert.deepEqual(e.filas.filter((f) => f.id === 'engram-local').map((f) => [f.at, f.proyecto]), [[T0 - DIA, 'mi-proyecto-codex']])
  assert.deepEqual(e.fuentesHistorial.map((f) => f.fuente), ['claude-code', 'codex'])
  await worker.deactivate()
})

test('panel con Codex parcial: las omisiones se informan por fuente y el parcial no baja a falso al pedirlo otra vez', async () => {
  const largo = llamada('engram').replace(PROMPT, 'x'.repeat(3 * 1024 * 1024))
  const { worker } = await montarWorker({ c: { texto: '' } }, { s: { texto: [contexto('session_meta'), largo, llamada('codebase-memory-mcp')].join('\n') } })
  for (let i = 0; i < 3; i++) {
    const e = (await worker.request('kaizen.mcps', {})) as EstadoMcps
    assert.deepEqual(e.fuentesHistorial, [{ fuente: 'claude-code', omisiones: [] }, { fuente: 'codex', omisiones: [{ motivo: 'linea_larga', cantidad: 1 }] }])
    assert.deepEqual([e.historialParcial, e.historialOmisiones], [true, [{ motivo: 'linea_larga', cantidad: 1 }]])
  }
  await worker.deactivate()
})

test('privacidad de errores de Codex: si el historial de Codex falla, su excepcion no llega al registro ni al estado y Claude Code sigue contando', async () => {
  const host = mockHost({
    capabilities: ['workspace:read', 'storage:own', 'settings:own'] as never,
    results: { 'workspace.list': { workspaces: [], truncated: false }, 'project.list': { projects: [], truncated: false } } as never
  })
  const claude = JSON.stringify({ type: 'assistant', timestamp: new Date(T0 - DIA).toISOString(), cwd: '/a/p', message: { content: [{ type: 'tool_use', name: 'mcp__engram__mem_save' }] } })
  const d = disco({ c: { texto: claude } })
  const mcps = { leerConfig: () => CONFIG, servidores: () => new Set<string>(), equipo: () => 'equipo-uno', ahora: () => T0, sincronizacion: null, historial: { listar: d.listar, abrir: d.abrir }, historialCodex: { listar: async () => { throw new Error(`falla ${SECRETO} ${CARPETA}`) }, abrir: async () => null } }
  const worker = await mountWorker({ default: (orca: Parameters<typeof activar>[0]) => activar(orca, { mcps }) }, { host, hooks: [{ event: 'agent.tool.after' }] })
  const e = (await worker.request('kaizen.mcps', {})) as EstadoMcps
  assert.equal(e.filas.find((f) => f.id === 'engram-local')!.estado, 'reciente')
  assert.deepEqual(e.fuentesHistorial.find((f) => f.fuente === 'codex'), { fuente: 'codex', omisiones: [{ motivo: 'ilegible', cantidad: 1 }] })
  const todo = JSON.stringify([e, worker.logs, await host.callsOf('storage.set')])
  for (const privado of [SECRETO, 'privado', 'ana', 'falla']) assert.equal(todo.includes(privado), false, privado)
  await worker.deactivate()
})

test('sistema de archivos real de Codex: carpeta propia y cuentas de Orca cuentan; enlaces, enlaces duros y cuentas enlazadas no', async () => {
  const fsp = (await import('node:fs/promises')) as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>
  const os = (await import('node:os')) as unknown as { tmpdir(): string }
  const path = (await import('node:path')) as unknown as { join(...p: string[]): string }
  const base = (await fsp.mkdtemp(path.join(os.tmpdir(), 'kz-codex-'))) as string
  const proc = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process
  const previo = { c: proc.env.CODEX_HOME, x: proc.env.XDG_CONFIG_HOME }
  const ahora = Date.now()
  const real = (servidor: string): string => llamada(servidor, { at: ahora - DIA })
  try {
    const propia = path.join(base, 'codex', 'sessions', '2026', '12', '31')
    const cuentas = path.join(base, 'cfg', 'orca', 'codex-accounts')
    const buena = path.join(cuentas, 'buena', 'home', 'sessions', '2026', '12', '31')
    const fuera = path.join(base, 'fuera')
    await fsp.mkdir(propia, { recursive: true })
    await fsp.mkdir(buena, { recursive: true })
    await fsp.mkdir(path.join(fuera, 'sessions'), { recursive: true })
    await fsp.mkdir(path.join(cuentas, 'enlazada'), { recursive: true })
    await fsp.writeFile(path.join(propia, 'rollout-propio.jsonl'), real('engram'))
    await fsp.writeFile(path.join(buena, 'rollout-cuenta.jsonl'), real('codebase-memory-mcp'))
    await fsp.writeFile(path.join(fuera, 'externo.jsonl'), real('engram'))
    await fsp.writeFile(path.join(fuera, 'sessions', 'otro.jsonl'), real('engram-bot'))
    await fsp.symlink(path.join(fuera, 'externo.jsonl'), path.join(propia, 'enlace.jsonl'))
    await fsp.link(path.join(fuera, 'externo.jsonl'), path.join(propia, 'duro.jsonl'))
    await fsp.symlink(fuera, path.join(cuentas, 'enlazada', 'home'))
    await fsp.symlink(path.join(cuentas, 'buena'), path.join(cuentas, 'alias'))
    proc.env.CODEX_HOME = path.join(base, 'codex')
    proc.env.XDG_CONFIG_HOME = path.join(base, 'cfg')
    const { historialCodexPorDefecto } = await import('./mcpsio')
    const h = historialCodexPorDefecto()
    const listado = await h.listar(() => false)
    assert.deepEqual(listado.archivos.map((a) => a.ruta.split('/').pop()).sort(), ['rollout-cuenta.jsonl', 'rollout-propio.jsonl'])
    const r = await crearLectorHistorial({ ...h, ahora: () => ahora }, MCPS, FUENTE_CODEX)()
    assert.deepEqual(Object.keys(r.usos).sort(), ['codebase', 'engram-local'])
    assert.equal(r.parcial, false)
  } finally {
    if (previo.c === undefined) delete proc.env.CODEX_HOME
    else proc.env.CODEX_HOME = previo.c
    if (previo.x === undefined) delete proc.env.XDG_CONFIG_HOME
    else proc.env.XDG_CONFIG_HOME = previo.x
    await fsp.rm(base, { recursive: true, force: true })
  }
})

// ---- privacidad del proyecto: una sola gramatica positiva sobre la entrada completa, para Codex, Claude Code y el panel -------------------------------
const UNIDAD = ['C', ':'].join('')
const BARRA = String.fromCharCode(92)
const ARROBA = String.fromCharCode(64)
const NUL = String.fromCharCode(0)
const ESC = String.fromCharCode(27)
const CENTINELA = ['SENTINEL', 'TOK', 'q7Z2'].join('_')
/** Entradas hostiles; cada una lleva el centinela en el tramo que antes se filtraba (segmento final, consulta, fragmento, tras un control...). */
const CWD_HOSTILES = [
  `https://usuario:${CENTINELA}@api.invalido/v1/${CENTINELA}`,
  `https://hooks.invalido/services/T00/B00/${CENTINELA}`,
  `file:///etc/${CENTINELA}`,
  `/base/proj?redirect=https://evil.invalido/${CENTINELA}`,
  `/base/proj#sec/${CENTINELA}`,
  `/base/a\nb/${CENTINELA}`,
  `/base/a${NUL}b/${CENTINELA}`,
  `/base/${ESC}[31mred/${CENTINELA}`,
  `/base/a\tb/${CENTINELA}`,
  `git${ARROBA}github.invalido:org/${CENTINELA}`,
  `usuario${ARROBA}corp.invalido/${CENTINELA}`,
  `ssh://git${ARROBA}host.invalido/org/${CENTINELA}`,
  `${CENTINELA}${ARROBA}correo.invalido`,
  `sk-proj-${CENTINELA}`,
  CENTINELA,
  `eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJTRV9TRUNSRVQifQ.${CENTINELA}`,
  `Prompt privado ${CENTINELA} con mas de cuarenta caracteres`,
  `/base/${CENTINELA}%2Fx`,
  `/base/${CENTINELA}:x`,
  `/base//${CENTINELA}`,
  `//servidor/${CENTINELA}`,
  `/base/con espacio/${CENTINELA}`,
  `/base/..${'/'}${CENTINELA}x/..`,
  `/base/${CENTINELA}/..`,
  `/base/${'z'.repeat(60)}${CENTINELA}`,
  `/base/${CENTINELA}${NUL}`,
  `/base/${CENTINELA}\u202e`,
  `${UNIDAD}${BARRA}Users${BARRA}${CENTINELA}@x`,
  `${UNIDAD}${BARRA}Ana Perez${BARRA}${CENTINELA}`,
  `${UNIDAD}${BARRA}base${BARRA}${CENTINELA}?q=1`,
  `\\\\servidor${BARRA}${CENTINELA}`,
  `ñandú-${CENTINELA}`,
  '/base/niño',
  '..',
  '.',
  '   ',
  ''
]

test('proyecto de una carpeta de trabajo: solo una ruta absoluta de charset estricto da nombre y todo lo demas es sin proyecto sin recortar nada', () => {
  for (const hostil of CWD_HOSTILES) {
    assert.equal(proyectoDeCwd(hostil), null, JSON.stringify(hostil))
    assert.equal(nombreDeCwd(hostil), 'sin proyecto')
  }
  for (const valor of [null, undefined, 7, {}, [], ['/a/b'], true]) assert.equal(nombreDeCwd(valor), 'sin proyecto')
  const validos: [string, string][] = [['/base/mi-proyecto', 'mi-proyecto'], ['/base/proyecto_1.2', 'proyecto_1.2'], ['/mi-app', 'mi-app'], ['/base/proyecto/', 'proyecto'], [`${UNIDAD}${BARRA}src${BARRA}reportia`, 'reportia'], [`${UNIDAD}/src/reportia/`, 'reportia'], [`d:${BARRA}src/mixto`, 'mixto'], ['/base/' + 'a'.repeat(40), 'a'.repeat(40)]]
  for (const [cwd, esperado] of validos) assert.equal(proyectoDeCwd(cwd), esperado, cwd)
  assert.equal(proyectoDeCwd('/base/' + 'a'.repeat(41)), null, 'un nombre largo se rechaza y no se corta')
  assert.equal(proyectoDeCwd('/base/' + 'a'.repeat(2000)), null)
})

test('proyecto de una carpeta de trabajo: las cuentas del sistema y los nombres extra no son proyecto, sin distinguir mayusculas tambien en Linux', () => {
  for (const reservado of ['root', 'Administrator', 'USERS', 'Public', 'home', 'ubuntu', 'Default']) {
    assert.equal(proyectoDeCwd(`/base/${reservado}`), null, reservado)
    assert.equal(proyectoDeCwd(`${UNIDAD}${BARRA}${reservado}`), null, reservado)
  }
  assert.equal(proyectoDeCwd('/base/PersonaFalsa', ['personafalsa']), null)
  assert.equal(proyectoDeCwd('/base/personafalsa', ['PERSONAFALSA']), null)
  assert.equal(proyectoDeCwd('/base/otra', ['personafalsa']), 'otra')
  assert.equal(esReservado('ROOT'), true)
  assert.equal(esReservado('mi-proyecto'), false)
  assert.equal(esReservado('x', ['X']), true)
})

test('proyecto de una carpeta de trabajo: para cualquier cadena de entrada la salida es sin proyecto o cumple el charset estricto', () => {
  let semilla = 20_260_101
  const azar = (n: number): number => {
    semilla = (Math.imul(semilla, 1_103_515_245) + 12_345) >>> 0
    return semilla % n
  }
  const alfabeto = ['a', 'Z', '0', '9', '.', '_', '-', '/', '/', '/', BARRA, BARRA, ':', '@', '?', '#', '%', ' ', '\n', '\t', NUL, ESC, '=', '"', "'", '<', '>', '&', ';', '~', 'ñ', 'é', '\u202e', '\u200b', 'C:', 'http://', '..', '//']
  const esperado = /^[A-Za-z0-9._-]{1,40}$/
  for (let i = 0; i < 20_000; i++) {
    const largo = azar(30)
    let entrada = ''
    for (let j = 0; j < largo; j++) entrada += alfabeto[azar(alfabeto.length)]
    if (i % 3 === 0) entrada = (i % 2 === 0 ? '/' : `${UNIDAD}${BARRA}`) + entrada
    const salida = nombreDeCwd(entrada)
    assert.ok(salida === 'sin proyecto' || esperado.test(salida), JSON.stringify([entrada, salida]))
    assert.ok(salida === 'sin proyecto' || !/^[.]+$/.test(salida), JSON.stringify(entrada))
  }
})

test('privacidad del proyecto en cada punto de entrada y de persistencia: sesiones de Claude Code y Codex, anotacion y registro externo', () => {
  for (const hostil of CWD_HOSTILES) {
    const claude = JSON.stringify({ type: 'assistant', timestamp: new Date(T0 - DIA).toISOString(), cwd: hostil, message: { content: [{ type: 'tool_use', name: 'mcp__engram__mem_save' }] } })
    assert.deepEqual(usosDeLinea(claude, MCPS, VENTANA).map((u) => u.proyecto), ['sin proyecto'], JSON.stringify(hostil))
    for (const tipo of ['session_meta', 'turn_context'] as const) assert.deepEqual(analizar([contexto(tipo, hostil), llamada('engram')]).map((u) => u.proyecto), ['sin proyecto'], JSON.stringify(hostil))
  }
  // Un nombre ya derivado que se vuelve a guardar o se recibe de otra maquina: lo que sale del charset de nombres (URL, correo, ruta, control...) no pasa.
  for (const hostil of CWD_HOSTILES.filter((h) => !/^[\p{L}\p{M}\p{N} ._+()-]+$/u.test(h))) {
    assert.equal(anotarUso(registroVacio('equipo'), 'engram-local', T0, hostil).mcps['engram-local']!.proyecto, 'sin proyecto')
    const externo = registroValido({ esquema: 'kaizen.uso-mcp/1', maquina: hostil, mcps: { 'engram-local': { at: T0, proyecto: hostil } } })!
    assert.deepEqual([externo.maquina, externo.mcps['engram-local']!.proyecto], ['maquina', 'sin proyecto'])
  }
  for (const valido of ['/base/mi-proyecto']) {
    assert.deepEqual(analizar([contexto('turn_context', valido), llamada('engram')]).map((u) => u.proyecto), ['mi-proyecto'])
  }
  assert.equal(nombreDeProyectoValido('nombre largo con espacios ok'), 'nombre largo con espacios ok', 'un nombre ya derivado y legitimo se vuelve a guardar')
  assert.equal(nombreDeProyectoValido(`a${NUL}b`), null)
})

test('privacidad de una sesion hostil de punta a punta: el directorio de trabajo, la herramienta y los argumentos no llegan al almacen, al estado, al registro exportado ni al registro de eventos', async () => {
  const lineas: string[] = []
  for (const hostil of CWD_HOSTILES) lineas.push(contexto('turn_context', hostil), llamada('engram', { at: T0 - DIA }))
  const l = JSON.parse(llamada('engram')) as { payload: { thread_id: string; item: { id: string; tool: string; arguments: unknown; result: unknown } } }
  l.payload.thread_id = `hilo-${CENTINELA}`
  l.payload.item.id = `id-${CENTINELA}`
  l.payload.item.tool = `herramienta-${CENTINELA}`
  l.payload.item.arguments = { cmd: CENTINELA, url: `https://x:${CENTINELA}@y.invalido` }
  l.payload.item.result = { content: [{ text: CENTINELA }] }
  lineas.push(JSON.stringify(l))
  const claude = CWD_HOSTILES.map((cwd) => JSON.stringify({ type: 'assistant', timestamp: new Date(T0 - DIA).toISOString(), cwd, message: { content: [{ type: 'tool_use', name: 'mcp__codebase-memory-mcp__search_graph' }] } }))
  const { host, worker } = await montarWorker({ c: { texto: claude.join('\n') } }, { s: { texto: lineas.join('\n') } })
  const e = (await worker.request('kaizen.mcps', {})) as EstadoMcps
  assert.deepEqual(e.filas.filter((f) => f.estado !== 'sin-uso').map((f) => [f.id, f.proyecto]).sort(), [['codebase', 'sin proyecto'], ['engram-local', 'sin proyecto']])
  const todo = JSON.stringify([await host.callsOf('storage.set'), e, e.registro, worker.logs])
  for (const c of [CENTINELA, 'hilo-', 'servidor', 'invalido', 'api.', 'niño']) assert.equal(todo.includes(c), false, c)
  await worker.deactivate()
})

/** Worker con la carpeta personal y la plataforma inyectadas: la sesion de Codex y la de Claude Code trabajan en `cwd`. */
async function montarConCasa(casa: () => string, plataforma: string, cwd: string) {
  const host = mockHost({
    capabilities: ['workspace:read', 'storage:own', 'settings:own'] as never,
    results: { 'workspace.list': { workspaces: [], truncated: false }, 'project.list': { projects: [], truncated: false } } as never
  })
  const d = disco({ s: { texto: [contexto('turn_context', cwd), llamada('engram')].join('\n') } })
  const mcps = { leerConfig: () => CONFIG, servidores: () => new Set<string>(), equipo: () => 'equipo-uno', ahora: () => T0, sincronizacion: null, historial: null, historialCodex: { listar: d.listar, abrir: d.abrir }, casa, plataforma: () => plataforma }
  const worker = await mountWorker({ default: (orca: Parameters<typeof activar>[0]) => activar(orca, { mcps }) }, { host, hooks: [{ event: 'agent.tool.after' }] })
  return { host, worker }
}

test('privacidad de la carpeta personal: una sesion abierta en ella no deja el nombre del usuario como proyecto, con cualquier combinacion de mayusculas y en Windows y Linux', async () => {
  const usuario = ['persona', 'falsa'].join('')
  const casos: [() => string, string, string][] = [
    [() => `${UNIDAD}${BARRA}Users${BARRA}${usuario}`, 'win32', `${UNIDAD.toLowerCase()}${BARRA}users${BARRA}${usuario}`],
    [() => `${UNIDAD}${BARRA}Users${BARRA}${usuario.toUpperCase()}`, 'win32', `${UNIDAD}${BARRA}Users${BARRA}${usuario}`],
    [() => `/base/${usuario}`, 'linux', `/base/${usuario.toUpperCase()}`],
    [() => `/base/${usuario}/`, 'linux', `/otra/${usuario}`]
  ]
  for (const [casa, plataforma, cwd] of casos) {
    const { host, worker } = await montarConCasa(casa, plataforma, cwd)
    const e = (await worker.request('kaizen.mcps', {})) as EstadoMcps
    assert.equal(e.filas.find((f) => f.id === 'engram-local')!.proyecto, 'sin proyecto', cwd)
    const todo = JSON.stringify([e, await host.callsOf('storage.set'), worker.logs])
    assert.equal(todo.toLowerCase().includes(usuario), false, cwd)
    await worker.deactivate()
  }
  const { worker } = await montarConCasa(() => '/base/otra-persona', 'linux', '/base/mi-proyecto')
  const e = (await worker.request('kaizen.mcps', {})) as EstadoMcps
  assert.equal(e.filas.find((f) => f.id === 'engram-local')!.proyecto, 'mi-proyecto', 'un proyecto legitimo se conserva')
  await worker.deactivate()
})

test('robustez de la carpeta personal: si no se puede conocer, el panel arranca y cuenta el uso', async () => {
  const { worker } = await montarConCasa(() => {
    throw new Error('sin carpeta personal')
  }, 'linux', '/base/mi-proyecto')
  const e = (await worker.request('kaizen.mcps', {})) as EstadoMcps
  assert.equal(e.filas.find((f) => f.id === 'engram-local')!.proyecto, 'mi-proyecto')
  await worker.deactivate()
})

// ---- confinamiento de las cuentas de Codex: la raiz queda anclada a la ruta real esperada --------------------------------------------------------------
type Barrido = { fs: FsHistorial; leidosFuera: string[]; reales: () => number }
/** Cuentas de Codex con un atacante que, tras `ataqueEn` llamadas a `realpath`, sustituye `home` por un enlace a una carpeta de afuera: todo `realpath` de debajo sale fuera. */
function cuentaAtacada(ataqueEn: number): Barrido {
  const dentro = `${CUENTAS}/acct1/${PERFIL}/sessions`
  const fuera = '/fuera/secreto/sessions'
  const archivoDentro = dia(dentro, 'rollout-evil')
  const nodos = new Map<string, Nodo>([[archivoDentro, archivo(llamada('engram'), 1)]])
  const base = fsFalso(nodos)
  let llamadas = 0
  const atacado = (): boolean => llamadas >= ataqueEn
  const leidosFuera: string[] = []
  const fs: FsHistorial = {
    ...base,
    realpath: async (r) => {
      llamadas += 1
      if (atacado() && r.startsWith(`${CUENTAS}/acct1`)) return fuera + r.slice(`${CUENTAS}/acct1/${PERFIL}/sessions`.length)
      return base.realpath(r)
    },
    abrir: async (r) => {
      const d = await base.abrir(r)
      return {
        ...d,
        leer: async (desde, largo) => {
          if (atacado()) leidosFuera.push(r)
          return d.leer(desde, largo)
        },
        rutaReal: async () => (atacado() ? fuera + r.slice(dentro.length) : r)
      }
    }
  }
  return { fs, leidosFuera, reales: () => llamadas }
}

test('cuentas de Codex: un enlace puesto en cualquier momento del barrido nunca ancla la raiz fuera de la carpeta de cuentas ni deja leer un archivo de afuera', async () => {
  for (let ataqueEn = 0; ataqueEn <= 40; ataqueEn++) {
    const b = cuentaAtacada(ataqueEn)
    const h = crearHistorialCodex(b.fs, PROPIA, CUENTAS)
    const r = await crearLectorHistorial({ ...h, ahora: () => T0 }, MCPS, FUENTE_CODEX)()
    assert.deepEqual(b.leidosFuera, [], `ataque en la llamada ${ataqueEn}`)
    if (ataqueEn < 8) assert.deepEqual(Object.keys(r.usos), [], `ataque temprano ${ataqueEn}`)
  }
})

test('cuentas de Codex: la carpeta de cuentas se resuelve una sola vez y una sustitucion posterior por un enlace no acepta cuentas nuevas', async () => {
  const nodos = new Map<string, Nodo>([[dia(`${CUENTAS}/a/${PERFIL}/sessions`, 'rollout-a'), archivo(llamada('engram'), 1)]])
  const base = fsFalso(nodos)
  let cuentasResueltas = 0
  let sustituida = false
  const fs: FsHistorial = {
    ...base,
    realpath: async (r) => {
      if (r === CUENTAS) {
        cuentasResueltas += 1
        return CUENTAS
      }
      if (sustituida && r.startsWith(`${CUENTAS}/`)) return `/fuera${r.slice(CUENTAS.length)}`
      return base.realpath(r)
    }
  }
  const h = crearHistorialCodex(fs, PROPIA, CUENTAS)
  assert.equal((await h.listar(() => false)).archivos.length, 1)
  sustituida = true
  assert.equal((await h.listar(() => false)).archivos.length, 0)
  assert.equal(cuentasResueltas, 1)
})

test('cuentas de Codex: la carpeta propia y una cuenta de Orca que son la misma carpeta se recorren una sola vez', async () => {
  const nodos = new Map<string, Nodo>([[dia(`${CUENTAS}/a/${PERFIL}/sessions`, 'rollout-a'), archivo(llamada('engram'), 1)]])
  const h = crearHistorialCodex(fsFalso(nodos), `${CUENTAS}/a/${PERFIL}/sessions`, CUENTAS)
  const l = await h.listar(() => false)
  assert.deepEqual([l.archivos.length, l.omisiones], [1, {}])
})

test('cuentas de Codex: los nombres de cuenta con separadores, puntos o caracteres de control no se recorren', async () => {
  const hostiles = ['..', '.', '', `a/${PERFIL}`, 'a\\b', 'c\nd', 'e\u0000f', `x${'/'}..`]
  const pedidos: string[] = []
  const fs: FsHistorial = {
    readdir: async (dir) => (dir === CUENTAS ? hostiles.map((name) => ({ name, enlace: false, directorio: true, archivo: false })) : []),
    lstat: async (r) => {
      pedidos.push(r)
      throw new Error('no existe')
    },
    realpath: async (r) => {
      pedidos.push(r)
      return r
    },
    abrir: async () => {
      throw new Error('no se abre')
    }
  }
  const l = await crearHistorialCodex(fs, PROPIA, CUENTAS).listar(() => false)
  assert.deepEqual(l.archivos, [])
  assert.deepEqual(pedidos.filter((r) => r.startsWith(`${CUENTAS}/`)), [])
})

test('cuentas de Codex: el tope de archivos cuenta la suma de todas las carpetas y lo que sobra se descarta y no se puede abrir', async () => {
  const nodos = new Map<string, Nodo>()
  const por = Math.floor(MAX_ARCHIVOS * 0.6)
  for (let i = 0; i < por; i++) nodos.set(`${PROPIA}/2026/12/31/p${i}.jsonl`, archivo('x', i + 1))
  for (let i = 0; i < por; i++) nodos.set(`${CUENTAS}/a/${PERFIL}/sessions/2026/12/31/c${i}.jsonl`, archivo('x', por + i + 1))
  const h = crearHistorialCodex(fsFalso(nodos), PROPIA, CUENTAS)
  const l = await h.listar(() => false)
  assert.deepEqual([l.archivos.length, l.omisiones], [MAX_ARCHIVOS, { listado: 1 }])
  const descartada = [...nodos.keys()].find((r) => !l.archivos.some((a) => a.ruta === r))!
  assert.equal(await h.abrir(descartada), null)
})

test('nombres con que Codex expone los MCP: dos MCP que solo difieren en guiones y guiones bajos no atribuyen un nombre que no es exactamente de ninguno', () => {
  const dos = parsearConfig(JSON.stringify({ version: 1, mcps: [{ id: 'uno', nombre: 'uno', servidores: ['a-b_c'] }, { id: 'dos', nombre: 'dos', servidores: ['a_b-c'] }] })).mcps
  assert.equal(idDeServidor('a-b_c', dos), 'uno')
  assert.equal(idDeServidor('a_b-c', dos), 'dos')
  assert.equal(idDeServidor('a-b-c', dos), null)
  assert.equal(idDeServidor('a_b_c', dos), null)
})

// ---- errores cerrados en cada operacion del disco de Codex -----------------------------------------------------------------------------------------------
test('errores cerrados de Codex: una excepcion con valores centinela en cualquier operacion del disco no llega al estado, al registro de eventos ni al almacen', async () => {
  const operaciones = ['readdir', 'lstat', 'realpath', 'abrir', 'fstat', 'leer', 'cerrar', 'rutaReal'] as const
  for (const op of operaciones) {
    const centinela = `${CENTINELA}-${op}-${CARPETA}`
    const nodos = new Map<string, Nodo>([[dia(PROPIA, 'rollout-p'), archivo([contexto('session_meta'), llamada('engram')].join('\n'), 1)], [dia(`${CUENTAS}/a/${PERFIL}/sessions`, 'rollout-a'), archivo(llamada('codebase-memory-mcp'), 2)]])
    const base = fsFalso(nodos)
    const falla = (): never => {
      throw new Error(centinela)
    }
    const fs: FsHistorial = {
      readdir: async (d) => (op === 'readdir' ? falla() : base.readdir(d)),
      lstat: async (r) => (op === 'lstat' ? falla() : base.lstat(r)),
      realpath: async (r) => (op === 'realpath' ? falla() : base.realpath(r)),
      abrir: async (r) => {
        if (op === 'abrir') return falla()
        const d = await base.abrir(r)
        return { ...d, fstat: async () => (op === 'fstat' ? falla() : d.fstat()), leer: async (a, b) => (op === 'leer' ? falla() : d.leer(a, b)), cerrar: async () => (op === 'cerrar' ? falla() : d.cerrar()), rutaReal: async () => (op === 'rutaReal' ? falla() : r) }
      }
    }
    const host = mockHost({
      capabilities: ['workspace:read', 'storage:own', 'settings:own'] as never,
      results: { 'workspace.list': { workspaces: [], truncated: false }, 'project.list': { projects: [], truncated: false } } as never
    })
    const h = crearHistorialCodex(fs, PROPIA, CUENTAS)
    const mcps = { leerConfig: () => CONFIG, servidores: () => new Set<string>(), equipo: () => 'equipo-uno', ahora: () => T0, sincronizacion: null, historial: null, historialCodex: { listar: h.listar, abrir: h.abrir } }
    const worker = await mountWorker({ default: (orca: Parameters<typeof activar>[0]) => activar(orca, { mcps }) }, { host, hooks: [{ event: 'agent.tool.after' }] })
    const e = (await worker.request('kaizen.mcps', {})) as EstadoMcps
    const todo = JSON.stringify([e, worker.logs, await host.callsOf('storage.set')])
    for (const privado of [CENTINELA, 'privado', 'ana']) assert.equal(todo.includes(privado), false, `${op}: ${privado}`)
    await worker.deactivate()
  }
})

// ---- el ancla de las raices de Codex falla en cada comprobacion por separado: cada una la prueba SOLA, con las demas satisfechas -------------------------
test('cuentas de Codex: una carpeta home o sessions que es un enlace no se recorre aunque su ruta real sea la esperada', async () => {
  const cuenta = `${CUENTAS}/a`
  for (const enlace of [`${cuenta}/${PERFIL}`, `${cuenta}/${PERFIL}/sessions`]) {
    const nodos = new Map<string, Nodo>([[dia(`${cuenta}/${PERFIL}/sessions`, 'rollout-a'), archivo(llamada('engram'), 1)]])
    const base = fsFalso(nodos)
    const fs: FsHistorial = { ...base, lstat: async (r) => (r === enlace ? { ...(await base.lstat(r)), enlace: true, archivo: false } : base.lstat(r)) }
    const l = await crearHistorialCodex(fs, PROPIA, CUENTAS).listar(() => false)
    assert.deepEqual(l.archivos, [], enlace)
  }
})

test('cuentas de Codex: si la ruta real de la raiz de una cuenta cambia justo entre las dos mediciones del barrido, la cuenta no se lee', async () => {
  const candidata = `${CUENTAS}/a/${PERFIL}/sessions`
  const nodos = new Map<string, Nodo>([[dia(candidata, 'rollout-a'), archivo(llamada('engram'), 1)]])
  const base = fsFalso(nodos)
  let medidas = 0
  const fs: FsHistorial = {
    ...base,
    realpath: async (r) => {
      if (r !== candidata) return base.realpath(r)
      medidas += 1
      return medidas === 2 ? '/fuera/secreto/sessions' : base.realpath(r) // solo la segunda medicion del barrido; las demas ven la esperada
    }
  }
  const l = await crearHistorialCodex(fs, PROPIA, CUENTAS).listar(() => false)
  assert.deepEqual(l.archivos, [])
  assert.ok(medidas >= 2)
})

test('raiz anclada: una raiz que es un enlace, o cuya ruta real cambia entre mediciones, no se acepta aunque la primera medicion sea la esperada', async () => {
  const nodos = new Map<string, Nodo>([[dia(PROPIA, 'rollout-p'), archivo(llamada('engram'), 1)]])
  const base = fsFalso(nodos)
  const normal = await crearHistorialConfinado(base, PROPIA, PROPIA).listar(() => false)
  assert.equal(normal.archivos.length, 1, 'control: la raiz sana se lee')
  const enlace: FsHistorial = { ...base, lstat: async (r) => (r === PROPIA ? { ...(await base.lstat(r)), enlace: true, archivo: false } : base.lstat(r)) }
  assert.deepEqual((await crearHistorialConfinado(enlace, PROPIA, PROPIA).listar(() => false)).archivos, [])
  let medidas = 0
  const cambia: FsHistorial = {
    ...base,
    realpath: async (r) => {
      if (r !== PROPIA) return base.realpath(r)
      medidas += 1
      return medidas === 2 ? '/fuera/secreto/sessions' : base.realpath(r)
    }
  }
  assert.deepEqual((await crearHistorialConfinado(cambia, PROPIA, PROPIA).listar(() => false)).archivos, [])
  assert.deepEqual((await crearHistorialConfinado(base, PROPIA, '/otra/raiz').listar(() => false)).archivos, [], 'una raiz distinta de la esperada no se lee')
})

test('apertura sin seguir enlaces: el acceso real al disco rechaza una hoja que es un enlace simbolico, sin depender de las comprobaciones previas', async () => {
  const { constants } = await import('node:fs')
  if (constants.O_NOFOLLOW === undefined) return // Windows: ahi la hoja se protege con el lstat previo a abrir
  const fsp = (await import('node:fs/promises')) as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>
  const os = (await import('node:os')) as unknown as { tmpdir: () => string }
  const path = (await import('node:path')) as unknown as { join: (...p: string[]) => string }
  const base = (await fsp.mkdtemp(path.join(os.tmpdir(), 'kz-nofollow-'))) as string
  try {
    await fsp.writeFile(path.join(base, 'real.jsonl'), 'contenido sintetico')
    await fsp.symlink(path.join(base, 'real.jsonl'), path.join(base, 'enlace.jsonl'))
    const fs = fsReal()
    const d = await fs.abrir(path.join(base, 'real.jsonl'))
    await d.cerrar()
    await assert.rejects(() => fs.abrir(path.join(base, 'enlace.jsonl')))
  } finally {
    await fsp.rm(base, { recursive: true, force: true })
  }
})
