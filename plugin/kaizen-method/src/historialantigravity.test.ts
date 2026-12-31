import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import activar from './worker'
import { crearLectorHistorial, ventanaDe, type ArchivoHistorial, type DepsHistorial } from './historial'
import { analizadorAntigravity, FUENTE_ANTIGRAVITY } from './historialantigravity'
import { FUENTE_CODEX } from './historialcodex'
import { crearHistorialAntigravity, crearHistorialConfinado, FORMA_ANTIGRAVITY, historialAntigravityPorDefecto, historialCodexPorDefecto, historialPorDefecto, MAX_ENTRADAS, raizAntigravityOrca, raizCodex, raizCuentasCodexOrca, raizHistorial, rutaAbsolutaDe, type PlataformaRuta, type FsHistorial, type StatArchivo } from './mcpsio'
import { anotarUso, nombreDeCwd, parsearConfig, registroValido, registroVacio } from './mcps'
import type { EstadoMcps } from './protocol'

const T0 = Date.UTC(2026, 11, 31, 12, 0)
const DIA = 86_400_000
const CONFIG = readFileSync(new URL('../mcps-obligatorios.json', import.meta.url), 'utf8')
const MCPS = parsearConfig(CONFIG).mcps
const VENTANA = ventanaDe(T0)
// Datos privados FALSOS, armados por partes: el repo no debe contener ninguna ruta, credencial ni prompt literal.
const SECRETO = ['sk', 'FALSO', 'agy', '0123456789'].join('-')
const PROMPT = ['frase', 'privada', 'del', 'usuario', 'de', 'agy'].join(' ')
const codificar = (t: string): Uint8Array => new TextEncoder().encode(t)
const iso = (ms: number): string => new Date(ms).toISOString().replace('.000Z', 'Z')

type Args = { ServerName?: unknown; ToolName?: unknown; Arguments?: unknown }
/** Paso del modelo con una llamada MCP, con argumentos privados que NO deben salir. Los nombres vienen como texto JSON con comillas, como en el transcript real. */
function paso(servidor: string | null, opciones: { at?: number; status?: unknown; tool?: unknown; name?: unknown; created?: unknown; crudo?: boolean; extra?: Args } = {}): string {
  const q = (v: string): string => (opciones.crudo === true ? v : JSON.stringify(v))
  const args: Args = { ServerName: servidor === null ? undefined : q(servidor), ToolName: opciones.tool === undefined ? q('mem_save') : opciones.tool, Arguments: JSON.stringify({ query: PROMPT, token: SECRETO }), ...opciones.extra }
  return JSON.stringify({
    step_index: 3,
    source: 'MODEL',
    type: 'PLANNER_RESPONSE',
    status: opciones.status ?? 'DONE',
    created_at: opciones.created ?? iso(opciones.at ?? T0 - DIA),
    model: 'modelo-falso',
    thinking: PROMPT,
    tool_calls: [{ name: opciones.name ?? 'call_mcp_tool', args }]
  })
}
const analizar = (lineas: string[]) => {
  const f = analizadorAntigravity(MCPS, VENTANA)
  return lineas.flatMap((l) => f(l))
}

test('forma de la linea de Antigravity: solo cuenta un paso DONE con una llamada call_mcp_tool de un servidor de la lista y hora legible', () => {
  assert.deepEqual(analizar([paso('engram')]), [{ id: 'engram-local', at: T0 - DIA, proyecto: 'sin proyecto' }])
  assert.deepEqual(analizar([paso('engram', { status: 'RUNNING' }), paso('engram', { status: 'ERROR' }), paso('engram', { status: 'done' }), paso('engram').replace('"status":"DONE",', '')]), [])
  assert.deepEqual(analizar([paso('engram', { name: 'read_file' }), paso('engram', { name: 'Call_MCP_Tool' })]), [])
  assert.deepEqual(analizar([paso('servidor-ajeno'), paso(null)]), [])
  assert.deepEqual(analizar([paso('engram', { tool: undefined, extra: { ToolName: 7 } }), paso('engram', { extra: { ToolName: '""' } }), paso('engram', { extra: { ToolName: undefined } })]), [])
  assert.deepEqual(analizar([paso('engram', { created: 'ayer' }), paso('engram', { created: 12345 })]), [])
})

test('nombres con comillas del transcript de Antigravity: se quitan las comillas, las internas o de mas no atribuyen y un nombre sin comillas tambien vale', () => {
  assert.deepEqual(analizar([paso('codebase-memory-mcp'), paso('codebase_memory_mcp'), paso('plugin_engram_engram'), paso('engram-bot')]).map((u) => u.id), ['codebase', 'codebase', 'engram-local', 'engram-local'])
  assert.deepEqual(analizar([paso('engram', { crudo: true })]).map((u) => u.id), ['engram-local'])
  const comillasInternas = [JSON.stringify('en"gram'), JSON.stringify('"engram"'), JSON.stringify('engram" '), '"engram', 'engram"', JSON.stringify(JSON.stringify('engram'))]
  for (const raro of comillasInternas) assert.deepEqual(analizar([paso('x', { extra: { ServerName: raro } })]), [], raro)
  for (const parecido of ['engram-cloud', 'engramx', 'codebase2', 'Engram', 'engram__x', '']) assert.deepEqual(analizar([paso(parecido)]), [], parecido)
})

test('ventana de tiempo por evento de Antigravity: cada paso se filtra por su propia hora, con tolerancia fija para el reloj', () => {
  const r = analizar([paso('engram', { at: T0 - 31 * DIA }), paso('codebase-memory-mcp', { at: T0 - 29 * DIA }), paso('engram', { at: T0 + 4 * 60_000 }), paso('engram', { at: T0 + 6 * 60_000 })])
  assert.deepEqual(r.map((u) => [u.id, u.at]), [['codebase', T0 - 29 * DIA], ['engram-local', T0 + 4 * 60_000]])
})

test('varias llamadas en un mismo paso de Antigravity: cada una de la lista cuenta y las demas herramientas no', () => {
  const l = JSON.parse(paso('engram')) as { tool_calls: unknown[] }
  l.tool_calls.push({ name: 'read_file', args: { Path: PROMPT } }, { name: 'call_mcp_tool', args: { ServerName: '"codebase"', ToolName: '"search_graph"' } }, null, 7, { name: 'call_mcp_tool', args: null })
  assert.deepEqual(analizar([JSON.stringify(l)]).map((u) => u.id), ['engram-local', 'codebase'])
})

test('privacidad del historial de Antigravity: de un paso con prompt, argumentos y token solo salen id, hora y sin proyecto', () => {
  const r = analizar([paso('engram')])
  const texto = JSON.stringify(r)
  for (const privado of [PROMPT, SECRETO, 'mem_save', 'modelo-falso', 'PLANNER_RESPONSE']) assert.equal(texto.includes(privado), false, privado)
})

test('entradas hostiles de Antigravity: lineas con otra forma, valores raros o texto que solo menciona la herramienta no cuentan ni lanzan', () => {
  const nombre = 'call_mcp_tool'
  const hostiles = [
    '',
    `no es json ${nombre}`,
    '{"status":"DONE","created_at":"2026-12-30T12:00:00Z","tool_calls":[{"name":"call_mcp_tool","args":{"ServerName":"\\"engram',
    'null',
    '[]',
    '7',
    JSON.stringify(nombre),
    // Un prompt o un resultado que cita la herramienta no es una llamada.
    JSON.stringify({ step_index: 0, source: 'USER_EXPLICIT', type: 'USER_INPUT', status: 'DONE', created_at: iso(T0 - DIA), content: paso('engram') }),
    JSON.stringify({ step_index: 1, source: 'MODEL', type: 'GENERIC', status: 'DONE', created_at: iso(T0 - DIA), content: `usa ${nombre} con ServerName engram` }),
    JSON.stringify({ status: 'DONE', created_at: iso(T0 - DIA), tool_calls: 'call_mcp_tool' }),
    JSON.stringify({ status: 'DONE', created_at: iso(T0 - DIA), tool_calls: { name: nombre } }),
    JSON.stringify({ status: 'DONE', created_at: iso(T0 - DIA), tool_calls: [{ name: nombre, args: [] }] }),
    JSON.stringify({ status: 'DONE', created_at: iso(T0 - DIA), tool_calls: [{ name: nombre, args: { ServerName: { toString: 'engram' }, ToolName: '"x"' } }] }),
    JSON.stringify({ status: 'DONE', created_at: iso(T0 - DIA), tool_calls: [{ name: [nombre], args: { ServerName: '"engram"', ToolName: '"x"' } }] }),
    paso('engram').replace('{"step_index"', '\uFEFF{"step_index"'),
    `{"__proto__":{"status":"DONE"},"tool_calls":[{"name":"${nombre}","args":{"__proto__":{"ServerName":"\\"engram\\"","ToolName":"\\"x\\""}}}]}`,
    `{"a":${'['.repeat(5000)}${']'.repeat(5000)},"b":"${nombre}"}`
  ]
  assert.deepEqual(analizar(hostiles), [])
})

// ---- lector con la fuente de Antigravity ------------------------------------------------------------------------------------------------------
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

test('lector del historial de Antigravity: queda el uso mas reciente por MCP de todos los archivos y una linea mas larga que el tope se descarta sola y se marca', async () => {
  const enorme = paso('engram').replace(PROMPT, 'x'.repeat(3 * 1024 * 1024))
  const deps = disco({
    a: { texto: [paso('engram', { at: T0 - 5 * DIA }), paso('codebase-memory-mcp', { at: T0 - 9 * DIA }), enorme].join('\n') },
    b: { texto: [paso('engram', { at: T0 - 2 * DIA }), JSON.stringify({ status: 'DONE', content: 'sin llamada' })].join('\n') },
    c: { texto: paso('engram', { at: T0 - 40 * DIA }), modificado: T0 - 40 * DIA }
  })
  const r = await crearLectorHistorial(deps, MCPS, FUENTE_ANTIGRAVITY)()
  assert.deepEqual(Object.values(r.usos).map((u) => [u.id, u.at, u.proyecto]).sort(), [['codebase', T0 - 9 * DIA, 'sin proyecto'], ['engram-local', T0 - 2 * DIA, 'sin proyecto']])
  assert.deepEqual([r.parcial, r.omisiones], [true, { linea_larga: 1 }])
})

// ---- listado confinado con forma fija -----------------------------------------------------------------------------------------------------------
test('resolucion determinista de la carpeta de Antigravity de Orca: variable absoluta o carpeta del perfil, nunca una ruta relativa', () => {
  assert.equal(raizAntigravityOrca({}, '/casa'), '/casa/.config/orca/agy-sessions')
  assert.equal(raizAntigravityOrca({ XDG_CONFIG_HOME: '/cfg' }, '/casa'), '/cfg/orca/agy-sessions')
  assert.equal(raizAntigravityOrca({ XDG_CONFIG_HOME: '../cfg' }, '/casa'), '/casa/.config/orca/agy-sessions')
  assert.equal(raizAntigravityOrca({ XDG_CONFIG_HOME: '' }, '/casa'), '/casa/.config/orca/agy-sessions')
})

type Nodo = { tipo: 'archivo' | 'enlace'; texto: string; ino: number; nlink?: number }
function fsFalso(nodos: Map<string, Nodo>, reales: Record<string, string> = {}) {
  const leidos: string[] = []
  const stat = (n: Nodo): StatArchivo => ({ size: n.texto.length, mtimeMs: T0 - DIA, dev: 1, ino: n.ino, nlink: n.nlink ?? 1, enlace: n.tipo === 'enlace', archivo: n.tipo === 'archivo' })
  const dirs = new Set<string>()
  for (const r of nodos.keys()) for (let i = r.indexOf('/', 1); i !== -1; i = r.indexOf('/', i + 1)) dirs.add(r.slice(0, i))
  const fs: FsHistorial = {
    readdir: async (dir) => {
      leidos.push(dir)
      const prefijo = `${dir}/`
      const vistos = new Map<string, Nodo | null>()
      for (const [r, n] of nodos) if (r.startsWith(prefijo)) vistos.set(r.slice(prefijo.length).split('/')[0]!, r.slice(prefijo.length).includes('/') ? null : n)
      for (const d of dirs) if (d.startsWith(prefijo) && !d.slice(prefijo.length).includes('/')) vistos.set(d.slice(prefijo.length), vistos.get(d.slice(prefijo.length)) ?? null)
      return [...vistos].map(([name, n]) => ({ name, enlace: n?.tipo === 'enlace', directorio: n === null, archivo: n?.tipo === 'archivo' }))
    },
    lstat: async (r) => {
      const n = nodos.get(r)
      if (n === undefined && dirs.has(r)) return { size: 0, mtimeMs: T0 - DIA, dev: 1, ino: 0, nlink: 1, enlace: false, archivo: false }
      if (n === undefined) throw new Error('no existe')
      return stat(n)
    },
    realpath: async (r) => {
      for (const [origen, destino] of Object.entries(reales)) if (r === origen || r.startsWith(`${origen}/`)) return destino + r.slice(origen.length)
      return r
    },
    abrir: async (r) => {
      const n = nodos.get(r)
      if (n === undefined || n.tipo === 'enlace') throw new Error('no se abre')
      return { fstat: async () => stat(n), leer: async (desde, largo) => codificar(n.texto).slice(desde, desde + largo), cerrar: async () => undefined }
    }
  }
  return { fs, leidos }
}
const RAIZ = '/casa/.config/orca/agy-sessions'
const LOGS = (agente: string, conversacion: string): string => `${RAIZ}/${agente}/brain/${conversacion}/.system_generated/logs`
const archivo = (texto: string, ino: number): Nodo => ({ tipo: 'archivo', texto, ino })

test('listado de Antigravity: solo desciende por la ruta esperada y solo lista transcript.jsonl, sin recorrer builtin, mcp, conversations ni los duplicados', async () => {
  const nodos = new Map<string, Nodo>([
    [`${LOGS('ag1', 'c1')}/transcript.jsonl`, archivo(paso('engram'), 1)],
    [`${LOGS('ag1', 'c2')}/transcript.jsonl`, archivo(paso('codebase'), 2)],
    [`${LOGS('ag2', 'c3')}/transcript.jsonl`, archivo(paso('engram'), 3)],
    [`${LOGS('ag1', 'c1')}/transcript_full.jsonl`, archivo(PROMPT, 4)],
    [`${LOGS('ag1', 'c1')}/otro.jsonl`, archivo(PROMPT, 5)],
    [`${LOGS('ag1', 'c1')}/chunks/transcript/00000000.jsonl`, archivo(PROMPT, 6)],
    [`${RAIZ}/ag1/builtin/skills/uno/habilidad.jsonl`, archivo(PROMPT, 7)],
    [`${RAIZ}/ag1/mcp/servidor/herramienta.json`, archivo(PROMPT, 8)],
    [`${RAIZ}/ag1/conversations/x.db`, archivo(PROMPT, 9)],
    [`${RAIZ}/ag1/conversations/transcript.jsonl`, archivo(PROMPT, 10)],
    [`${RAIZ}/ag1/brain/c1/transcript.jsonl`, archivo(PROMPT, 11)],
    [`${RAIZ}/ag1/brain/c1/.system_generated/transcript.jsonl`, archivo(PROMPT, 12)],
    [`${RAIZ}/ag1/brain/c1/.system_generated/logs/mas/hondo/transcript.jsonl`, archivo(PROMPT, 13)],
    [`${RAIZ}/transcript.jsonl`, archivo(PROMPT, 14)],
    [`${RAIZ}/ag1/transcript.jsonl`, archivo(PROMPT, 15)]
  ])
  const f = fsFalso(nodos)
  const h = crearHistorialConfinado(f.fs, RAIZ, RAIZ, FORMA_ANTIGRAVITY)
  const l = await h.listar(() => false)
  assert.deepEqual(l.archivos.map((a) => a.ruta).sort(), [`${LOGS('ag1', 'c1')}/transcript.jsonl`, `${LOGS('ag1', 'c2')}/transcript.jsonl`, `${LOGS('ag2', 'c3')}/transcript.jsonl`])
  assert.deepEqual(l.omisiones, {})
  for (const prohibida of ['builtin', 'mcp', 'conversations', 'chunks', 'scratch']) assert.equal(f.leidos.some((d) => d.includes(`/${prohibida}`)), false, prohibida)
  assert.equal(await h.abrir(`${LOGS('ag1', 'c1')}/transcript_full.jsonl`), null, 'lo que el listado no aprobo no se abre')
  const r = await crearLectorHistorial({ ...h, ahora: () => T0 }, MCPS, FUENTE_ANTIGRAVITY)()
  assert.deepEqual(Object.keys(r.usos).sort(), ['codebase', 'engram-local'])
})

test('listado de Antigravity: enlaces, enlaces duros y carpetas enlazadas en la ruta no se listan', async () => {
  const nodos = new Map<string, Nodo>([
    [`${LOGS('bueno', 'c1')}/transcript.jsonl`, archivo(paso('engram'), 1)],
    [`${LOGS('bueno', 'c2')}/transcript.jsonl`, { tipo: 'enlace', texto: '', ino: 2 }],
    [`${LOGS('bueno', 'c3')}/transcript.jsonl`, { ...archivo(paso('engram'), 3), nlink: 2 }],
    [`${RAIZ}/enlazado`, { tipo: 'enlace', texto: '', ino: 4 }],
    [`${LOGS('fuera', 'c4')}/transcript.jsonl`, archivo(paso('engram'), 5)]
  ])
  const f = fsFalso(nodos, { [`${RAIZ}/fuera/brain`]: '/otro/sitio' })
  const l = await crearHistorialConfinado(f.fs, RAIZ, RAIZ, FORMA_ANTIGRAVITY).listar(() => false)
  assert.deepEqual(l.archivos.map((a) => a.ruta), [`${LOGS('bueno', 'c1')}/transcript.jsonl`])
})

test('listado de Antigravity: un arbol con mas entradas que el tope se corta por tope de entradas y un reloj agotado se marca, sin excepcion', async () => {
  const muchas = Array.from({ length: MAX_ENTRADAS + 1 }, (_, i) => ({ name: `ruido-${i}`, enlace: false, directorio: false, archivo: true }))
  const fs: FsHistorial = {
    readdir: async () => muchas,
    lstat: async () => ({ size: 0, mtimeMs: T0 - DIA, dev: 1, ino: 0, nlink: 1, enlace: false, archivo: false }),
    realpath: async (r) => r,
    abrir: async () => { throw new Error('no se abre') }
  }
  const l = await crearHistorialConfinado(fs, RAIZ, RAIZ, FORMA_ANTIGRAVITY).listar(() => false)
  assert.deepEqual([l.archivos.length, l.omisiones], [0, { listado: 1 }])
  assert.deepEqual((await crearHistorialConfinado(fs, RAIZ, RAIZ, FORMA_ANTIGRAVITY).listar(() => true)).omisiones, { tiempo: 1 })
  const sinRaiz = await crearHistorialConfinado(fsFalso(new Map()).fs, RAIZ, RAIZ, FORMA_ANTIGRAVITY).listar(() => false)
  assert.deepEqual([sinRaiz.archivos, sinRaiz.omisiones], [[], {}])
})

// ---- panel: el uso de Antigravity lanzado por Orca ----------------------------------------------------------------------------------------------
async function montarWorker(antigravity: Record<string, ArchivoFalso> | null, opciones: { fallar?: boolean } = {}) {
  const host = mockHost({
    capabilities: ['workspace:read', 'storage:own', 'settings:own'] as never,
    results: { 'workspace.list': { workspaces: [], truncated: false }, 'project.list': { projects: [], truncated: false } } as never
  })
  const sin = (d: DepsHistorial) => ({ listar: d.listar, abrir: d.abrir })
  const claude = JSON.stringify({ type: 'assistant', timestamp: new Date(T0 - 6 * DIA).toISOString(), cwd: '/a/del-claude', message: { content: [{ type: 'tool_use', name: 'mcp__engram__mem_save' }] } })
  const mcps = {
    leerConfig: () => CONFIG,
    servidores: () => new Set<string>(),
    equipo: () => 'equipo-uno',
    ahora: () => T0,
    sincronizacion: null,
    historial: sin(disco({ c: { texto: claude } })),
    historialCodex: null,
    historialAntigravity: opciones.fallar === true ? { listar: async () => { throw new Error(`falla ${SECRETO} ${PROMPT}`) }, abrir: async () => null } : antigravity === null ? null : sin(disco(antigravity))
  }
  const worker = await mountWorker({ default: (orca: Parameters<typeof activar>[0]) => activar(orca, { mcps }) }, { host, hooks: [{ event: 'agent.tool.after' }] })
  return { host, worker }
}

test('panel con Antigravity lanzado por Orca: el uso sale del historial, gana el mas reciente, el estado nombra la fuente y no se guarda ningun dato privado', async () => {
  const { host, worker } = await montarWorker({ s: { texto: [paso('engram', { at: T0 - 1 * DIA }), paso('codebase-memory-mcp', { at: T0 - 8 * DIA })].join('\n') } })
  const e = (await worker.request('kaizen.mcps', {})) as EstadoMcps
  assert.deepEqual(e.filas.map((f) => [f.id, f.estado, f.at, f.proyecto]), [['codebase', 'antiguo', T0 - 8 * DIA, 'sin proyecto'], ['engram-local', 'reciente', T0 - DIA, 'sin proyecto']])
  assert.deepEqual(e.fuentesHistorial.map((f) => f.fuente), ['claude-code', 'antigravity'])
  const todo = JSON.stringify([await host.callsOf('storage.set'), e, worker.logs])
  for (const privado of [PROMPT, SECRETO, 'mem_save', 'modelo-falso', 'PLANNER_RESPONSE', 'del-claude']) assert.equal(todo.includes(privado), false, privado)
  await worker.deactivate()
})

test('panel con Antigravity parcial: la omision se informa por fuente y no baja a falso al pedirlo otra vez', async () => {
  const enorme = paso('engram').replace(PROMPT, 'x'.repeat(3 * 1024 * 1024))
  const { worker } = await montarWorker({ s: { texto: [enorme, paso('codebase-memory-mcp')].join('\n') } })
  for (let i = 0; i < 3; i++) {
    const e = (await worker.request('kaizen.mcps', {})) as EstadoMcps
    assert.deepEqual(e.fuentesHistorial.find((f) => f.fuente === 'antigravity'), { fuente: 'antigravity', omisiones: [{ motivo: 'linea_larga', cantidad: 1 }] })
    assert.equal(e.historialParcial, true)
  }
  await worker.deactivate()
})

test('privacidad de errores de Antigravity: si su historial falla, la excepcion no llega al registro ni al estado y Claude Code sigue contando', async () => {
  const { host, worker } = await montarWorker(null, { fallar: true })
  const e = (await worker.request('kaizen.mcps', {})) as EstadoMcps
  assert.equal(e.filas.find((f) => f.id === 'engram-local')!.estado, 'reciente')
  assert.deepEqual(e.fuentesHistorial.find((f) => f.fuente === 'antigravity'), { fuente: 'antigravity', omisiones: [{ motivo: 'ilegible', cantidad: 1 }] })
  const todo = JSON.stringify([e, worker.logs, await host.callsOf('storage.set')])
  for (const privado of [SECRETO, PROMPT, 'falla']) assert.equal(todo.includes(privado), false, privado)
  await worker.deactivate()
})

test('sistema de archivos real de Antigravity: el transcript propio cuenta; enlaces, enlaces duros, duplicados y carpetas enlazadas no', async () => {
  const fsp = (await import('node:fs/promises')) as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>
  const os = (await import('node:os')) as unknown as { tmpdir(): string }
  const path = (await import('node:path')) as unknown as { join(...p: string[]): string }
  const base = (await fsp.mkdtemp(path.join(os.tmpdir(), 'kz-agy-'))) as string
  const proc = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process
  const previo = proc.env.XDG_CONFIG_HOME
  const ahora = Date.now()
  const real = (servidor: string): string => paso(servidor, { at: ahora - DIA })
  try {
    const raiz = path.join(base, 'cfg', 'orca', 'agy-sessions')
    const logs = (agente: string, conv: string): string => path.join(raiz, agente, 'brain', conv, '.system_generated', 'logs')
    const fuera = path.join(base, 'fuera')
    await fsp.mkdir(logs('a1', 'c1'), { recursive: true })
    await fsp.mkdir(logs('a1', 'c2'), { recursive: true })
    await fsp.mkdir(logs('a1', 'c3'), { recursive: true })
    await fsp.mkdir(path.join(fuera, 'brain'), { recursive: true })
    await fsp.mkdir(path.join(raiz, 'a1', 'builtin'), { recursive: true })
    await fsp.writeFile(path.join(logs('a1', 'c1'), 'transcript.jsonl'), real('engram'))
    await fsp.writeFile(path.join(logs('a1', 'c1'), 'transcript_full.jsonl'), real('codebase-memory-mcp'))
    await fsp.writeFile(path.join(raiz, 'a1', 'builtin', 'transcript.jsonl'), real('codebase-memory-mcp'))
    await fsp.writeFile(path.join(fuera, 'externo.jsonl'), real('codebase-memory-mcp'))
    await fsp.symlink(path.join(fuera, 'externo.jsonl'), path.join(logs('a1', 'c2'), 'transcript.jsonl'))
    await fsp.link(path.join(fuera, 'externo.jsonl'), path.join(logs('a1', 'c3'), 'transcript.jsonl'))
    await fsp.symlink(fuera, path.join(raiz, 'a2'))
    await fsp.symlink(path.join(fuera, 'brain'), path.join(raiz, 'a1', 'brain', 'enlace'))
    proc.env.XDG_CONFIG_HOME = path.join(base, 'cfg')
    const { historialAntigravityPorDefecto } = await import('./mcpsio')
    const h = historialAntigravityPorDefecto()
    const listado = await h.listar(() => false)
    assert.deepEqual(listado.archivos.map((a) => a.ruta.split('/').slice(-4, -3)[0] + '/' + a.ruta.split('/').pop()), ['c1/transcript.jsonl'])
    const r = await crearLectorHistorial({ ...h, ahora: () => ahora }, MCPS, FUENTE_ANTIGRAVITY)()
    assert.deepEqual(Object.keys(r.usos), ['engram-local'])
    assert.equal(r.parcial, false)
  } finally {
    if (previo === undefined) delete proc.env.XDG_CONFIG_HOME
    else proc.env.XDG_CONFIG_HOME = previo
    await fsp.rm(base, { recursive: true, force: true })
  }
})

// ---- privacidad: nada de lo que trae un transcript hostil llega al almacen, al estado, al registro exportado ni al registro de eventos ----------------
const CENTINELA = ['SENTINEL', 'AGY', 'w4K8'].join('_')
const ARROBA = String.fromCharCode(64)
const NUL = String.fromCharCode(0)
const ESC = String.fromCharCode(27)
/** Valores hostiles para cada campo textual del paso; cada uno lleva el centinela. */
const HOSTILES = [
  `https://usuario:${CENTINELA}${ARROBA}api.invalido/v1/${CENTINELA}`,
  `/base/proj?redirect=https://evil.invalido/${CENTINELA}`,
  `/base/a\nb/${CENTINELA}`,
  `/base/a${NUL}b/${CENTINELA}`,
  `/base/${ESC}[31m${CENTINELA}`,
  `usuario${ARROBA}corp.invalido/${CENTINELA}`,
  `sk-proj-${CENTINELA}`,
  `eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJTRV9TRUNSRVQifQ.${CENTINELA}`,
  `Prompt privado ${CENTINELA} con mas de cuarenta caracteres`,
  `${CENTINELA}`
]

test('privacidad de un transcript hostil de Antigravity: ningun campo del paso, sea servidor, herramienta, argumentos, estado, hora o texto suelto, sale en el uso', () => {
  for (const h of HOSTILES) {
    const lineas = [
      paso(h), // servidor hostil: no es de la lista
      paso('engram', { tool: JSON.stringify(h), extra: { Arguments: h } }),
      paso('engram', { extra: { Arguments: { cwd: h, workdir: h, token: h } as never } }),
      paso('engram', { created: h }),
      paso('engram', { status: h }),
      paso('engram', { name: h }),
      JSON.stringify({ ...JSON.parse(paso('engram')), cwd: h, workspace: h, thinking: h, user: h, output: h })
    ]
    const r = analizar(lineas)
    const texto = JSON.stringify(r)
    assert.equal(texto.includes(CENTINELA), false, JSON.stringify(h))
    for (const u of r) assert.deepEqual(Object.keys(u).sort(), ['at', 'id', 'proyecto'])
    for (const u of r) assert.equal(u.proyecto, 'sin proyecto')
  }
  assert.equal(nombreDeCwd(`/base/${CENTINELA}`), CENTINELA, 'control: una ruta valida si da nombre, el transcript simplemente no trae directorio')
})

test('privacidad de un transcript hostil de Antigravity de punta a punta: almacen, estado, registro exportado y registro de eventos no contienen ningun centinela', async () => {
  const lineas = HOSTILES.flatMap((h) => [paso('engram', { tool: JSON.stringify(h), extra: { Arguments: h } }), paso(h), JSON.stringify({ ...JSON.parse(paso('codebase-memory-mcp')), cwd: h, thinking: h })])
  const { host, worker } = await montarWorker({ s: { texto: lineas.join('\n') } })
  const e = (await worker.request('kaizen.mcps', {})) as EstadoMcps
  assert.deepEqual(e.filas.filter((f) => f.estado !== 'sin-uso').map((f) => [f.id, f.proyecto]).sort(), [['codebase', 'sin proyecto'], ['engram-local', 'sin proyecto']])
  const todo = JSON.stringify([await host.callsOf('storage.set'), e, e.registro, worker.logs])
  for (const privado of [CENTINELA, 'invalido', 'usuario', 'eyJ', 'Prompt privado']) assert.equal(todo.includes(privado), false, privado)
  await worker.deactivate()
})

test('privacidad del registro exportado desde Antigravity: lo que se guarda o se recibe de otra maquina con forma de ruta, URL, correo o control no pasa', () => {
  for (const h of HOSTILES.filter((x) => !/^[\p{L}\p{M}\p{N} ._+()-]+$/u.test(x))) {
    assert.equal(anotarUso(registroVacio('equipo'), 'engram-local', T0, h).mcps['engram-local']!.proyecto, 'sin proyecto')
    const externo = registroValido({ esquema: 'kaizen.uso-mcp/1', maquina: h, mcps: { 'engram-local': { at: T0, proyecto: h } } })!
    assert.deepEqual([externo.maquina, externo.mcps['engram-local']!.proyecto], ['maquina', 'sin proyecto'])
  }
})

test('robustez del analizador de Antigravity: para cualquier linea aleatoria no lanza y la salida solo tiene ids de la lista, horas de la ventana y sin proyecto', () => {
  let semilla = 20_260_102
  const azar = (n: number): number => {
    semilla = (Math.imul(semilla, 1_103_515_245) + 12_345) >>> 0
    return semilla % n
  }
  const trozos = ['{', '}', '[', ']', '"', ':', ',', 'tool_calls', 'call_mcp_tool', 'ServerName', 'ToolName', 'status', 'DONE', 'created_at', 'engram', 'codebase-memory-mcp', '\\"', '\\', NUL, '\n', ' ', iso(T0 - DIA), 'null', '7', '__proto__', 'args']
  const ids = new Set(MCPS.map((m) => m.id))
  const f = analizadorAntigravity(MCPS, VENTANA)
  for (let i = 0; i < 20_000; i++) {
    let linea = ''
    for (let j = azar(40); j > 0; j--) linea += trozos[azar(trozos.length)]
    const r = f(linea)
    for (const u of r) {
      assert.ok(ids.has(u.id) && u.at >= VENTANA.desde && u.at <= VENTANA.hasta && u.proyecto === 'sin proyecto', JSON.stringify(linea))
    }
  }
  const bien = f(paso('engram'))
  assert.equal(bien.length, 1, 'control: una linea bien formada si cuenta')
})

// ---- confinamiento: la raiz de Antigravity queda anclada a la ruta real esperada y cada comprobacion falla por separado ---------------------------
const unNodoTranscript = (): Map<string, Nodo> => new Map<string, Nodo>([[`${LOGS('a1', 'c1')}/transcript.jsonl`, archivo(paso('engram'), 1)]])

test('raiz de Antigravity anclada: sin trampa se lee el transcript, y una raiz que es un enlace, o cuya ruta real no es la esperada, no se lee', async () => {
  const f = fsFalso(unNodoTranscript())
  const sana = await crearHistorialAntigravity(f.fs, RAIZ).listar(() => false)
  assert.equal(sana.archivos.length, 1, 'control')
  const enlace: FsHistorial = { ...f.fs, lstat: async (r) => (r === RAIZ ? { ...(await f.fs.lstat(`${LOGS('a1', 'c1')}/transcript.jsonl`)), enlace: true, archivo: false } : f.fs.lstat(r)) }
  assert.deepEqual((await crearHistorialAntigravity(enlace, RAIZ).listar(() => false)).archivos, [])
  const desviada: FsHistorial = { ...f.fs, realpath: async (r) => (r === RAIZ || r.startsWith(`${RAIZ}/`) ? '/fuera/secreto' + r.slice(RAIZ.length) : f.fs.realpath(r)) }
  const h = crearHistorialAntigravity(desviada, RAIZ)
  assert.deepEqual((await h.listar(() => false)).archivos, [])
  assert.equal(await h.abrir(`${LOGS('a1', 'c1')}/transcript.jsonl`), null)
})

test('raiz de Antigravity anclada: un enlace puesto en cualquier momento del barrido nunca ancla la raiz fuera ni deja leer un archivo de afuera', async () => {
  for (let ataqueEn = 0; ataqueEn <= 40; ataqueEn++) {
    const base = fsFalso(unNodoTranscript()).fs
    let llamadas = 0
    const leidosFuera: string[] = []
    const fs: FsHistorial = {
      ...base,
      realpath: async (r) => {
        llamadas += 1
        return llamadas > ataqueEn && (r === RAIZ || r.startsWith(`${RAIZ}/`)) ? '/fuera/secreto' + r.slice(RAIZ.length) : base.realpath(r)
      },
      abrir: async (r) => {
        const d = await base.abrir(r)
        return { ...d, leer: async (desde, largo) => (llamadas > ataqueEn ? (leidosFuera.push(r), d.leer(desde, largo)) : d.leer(desde, largo)) }
      }
    }
    const h = crearHistorialAntigravity(fs, RAIZ)
    const l = await h.listar(() => false)
    for (const a of l.archivos) {
      const d = await h.abrir(a.ruta)
      if (d !== null) await d.leer(0, 8)
    }
    assert.deepEqual(leidosFuera, [], `ataque en la llamada ${ataqueEn}`)
  }
})

test('raiz de Antigravity anclada: la carpeta madre se resuelve una sola vez y una sustitucion posterior por un enlace no mueve el ancla', async () => {
  const base = fsFalso(unNodoTranscript()).fs
  const madre = RAIZ.slice(0, RAIZ.lastIndexOf('/'))
  let resueltas = 0
  let sustituida = false
  const fs: FsHistorial = {
    ...base,
    realpath: async (r) => {
      if (r === madre) {
        resueltas += 1
        return madre
      }
      return sustituida && r.startsWith(`${madre}/`) ? '/fuera/secreto' + r.slice(madre.length) : base.realpath(r)
    }
  }
  const h = crearHistorialAntigravity(fs, RAIZ)
  assert.equal((await h.listar(() => false)).archivos.length, 1)
  sustituida = true
  assert.equal((await h.listar(() => false)).archivos.length, 0)
  assert.equal(resueltas, 1)
})

test('raiz de Antigravity anclada: si la carpeta de Orca aun no existe se reintenta despues y no se cachea el fallo', async () => {
  const base = fsFalso(unNodoTranscript()).fs
  let existe = false
  const madre = RAIZ.slice(0, RAIZ.lastIndexOf('/'))
  const fs: FsHistorial = { ...base, realpath: async (r) => (r === madre && !existe ? Promise.reject(new Error(`no existe ${CENTINELA}`)) : base.realpath(r)) }
  const h = crearHistorialAntigravity(fs, RAIZ)
  assert.deepEqual(await h.listar(() => false), { archivos: [], omisiones: {} })
  existe = true
  assert.equal((await h.listar(() => false)).archivos.length, 1)
})

test('errores cerrados de Antigravity: una excepcion con centinela en cualquier operacion del disco no sale del lector', async () => {
  for (const op of ['readdir', 'lstat', 'realpath', 'abrir', 'fstat', 'leer'] as const) {
    const base = fsFalso(unNodoTranscript()).fs
    const falla = (): never => {
      throw new Error(`${CENTINELA}-${op}`)
    }
    const fs: FsHistorial = {
      readdir: async (d) => (op === 'readdir' ? falla() : base.readdir(d)),
      lstat: async (r) => (op === 'lstat' ? falla() : base.lstat(r)),
      realpath: async (r) => (op === 'realpath' ? falla() : base.realpath(r)),
      abrir: async (r) => {
        if (op === 'abrir') return falla()
        const d = await base.abrir(r)
        return { ...d, fstat: async () => (op === 'fstat' ? falla() : d.fstat()), leer: async (a, b) => (op === 'leer' ? falla() : d.leer(a, b)) }
      }
    }
    const h = crearHistorialAntigravity(fs, RAIZ)
    const r = await crearLectorHistorial({ ...h, ahora: () => T0 }, MCPS, FUENTE_ANTIGRAVITY)()
    assert.equal(JSON.stringify(r).includes(CENTINELA), false, op)
  }
})

// ---- resolucion de la raiz de cada fuente: una sola funcion, con la gramatica de la plataforma en ejecucion --------------------------------------
const DOSP = ':'
const UC = `C${DOSP}`
const UD = `D${DOSP}`
const CASA_POSIX = '/casa/persona'
const CASA_WIN = `C:${String.fromCharCode(92)}Users${String.fromCharCode(92)}persona`
const FUENTES: { nombre: string; variable: string; resolver: (e: Record<string, string | undefined>, casa: string, p: PlataformaRuta) => string | null; respaldo: string }[] = [
  { nombre: 'historial de Claude Code', variable: 'CLAUDE_CONFIG_DIR', resolver: raizHistorial, respaldo: '.claude/projects' },
  { nombre: 'sesiones de Codex', variable: 'CODEX_HOME', resolver: raizCodex, respaldo: '.codex/sessions' },
  { nombre: 'cuentas de Codex de Orca', variable: 'XDG_CONFIG_HOME', resolver: raizCuentasCodexOrca, respaldo: '.config/orca/codex-accounts' },
  { nombre: 'sesiones de Antigravity de Orca', variable: 'XDG_CONFIG_HOME', resolver: raizAntigravityOrca, respaldo: '.config/orca/agy-sessions' }
]

test('robustez de la raiz de cada fuente: una variable relativa, vacia, con formato de otra plataforma, con NUL o con control cae al respaldo documentado y nunca se resuelve contra el directorio de trabajo', () => {
  const invalidosPosix = ['config/relativa', './config', '../config', '', ' ', `${UC}/config`, `${UC}${String.fromCharCode(92)}config`, `${UC}config`, `/config${String.fromCharCode(0)}/x`, '/config\nx', `/config${String.fromCharCode(27)}`, 'x'.repeat(5000), `/${'a'.repeat(5000)}`]
  const invalidosWin = ['config/relativa', '', ' ', '/config', '//servidor/recurso', `${UC}config`, `${UC}${String.fromCharCode(0)}/x`, `${UC}/config\nx`]
  for (const f of FUENTES) {
    for (const v of invalidosPosix) {
      const r = f.resolver({ [f.variable]: v }, CASA_POSIX, 'posix')
      assert.equal(r, `${CASA_POSIX}/${f.respaldo}`, `${f.nombre} posix ${JSON.stringify(v).slice(0, 30)}`)
    }
    for (const v of invalidosWin) {
      const r = f.resolver({ [f.variable]: v }, CASA_WIN, 'win32')
      assert.ok(r !== null && r.startsWith(CASA_WIN) && r.includes(f.respaldo.split('/').at(-1)!), `${f.nombre} win32 ${JSON.stringify(v).slice(0, 30)}`)
    }
    assert.equal(f.resolver({}, CASA_POSIX, 'posix'), `${CASA_POSIX}/${f.respaldo}`, 'sin variable')
    assert.equal(f.resolver({ [f.variable]: undefined }, CASA_POSIX, 'posix'), `${CASA_POSIX}/${f.respaldo}`)
  }
})

test('robustez de la raiz de cada fuente: una variable que es ruta absoluta de la plataforma se usa, y sin carpeta personal absoluta ni variable valida la fuente no tiene raiz', () => {
  for (const f of FUENTES) {
    const sufijo = f.respaldo.split('/').slice(f.variable === 'XDG_CONFIG_HOME' ? 1 : 1).join('/')
    assert.equal(f.resolver({ [f.variable]: '/datos/cfg' }, CASA_POSIX, 'posix'), `/datos/cfg/${sufijo}`, f.nombre)
    const w = f.resolver({ [f.variable]: `${UD}/datos/cfg` }, CASA_WIN, 'win32')
    assert.ok(w !== null && w.startsWith(`${UD}/datos/cfg`) && w.includes(f.respaldo.split('/').at(-1)!), f.nombre)
    assert.equal(f.resolver({}, '', 'posix'), null, 'sin carpeta personal')
    assert.equal(f.resolver({}, 'casa/relativa', 'posix'), null, 'carpeta personal relativa')
    assert.equal(f.resolver({ [f.variable]: '/datos/cfg' }, '', 'posix') !== null, true, 'una variable valida basta sin carpeta personal')
  }
  assert.equal(rutaAbsolutaDe('/a', 'posix'), '/a')
  assert.equal(rutaAbsolutaDe(`${UC}/a`, 'win32'), `${UC}/a`)
  assert.equal(rutaAbsolutaDe(`c${DOSP}${String.fromCharCode(92)}a`, 'win32'), `c${DOSP}${String.fromCharCode(92)}a`)
  for (const v of [undefined, null, 5, {}, ['/a']]) assert.equal(rutaAbsolutaDe(v, 'posix'), null)
})

test('confinamiento de la raiz de Antigravity en Linux y macOS: con XDG_CONFIG_HOME de formato Windows no se lee nada relativo al directorio de trabajo', async () => {
  const proc = (globalThis as unknown as { process: { env: Record<string, string | undefined>; platform: string; cwd(): string; chdir(d: string): void } }).process
  if (proc.platform === 'win32') return
  const fsp = (await import('node:fs/promises')) as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>
  const os = (await import('node:os')) as unknown as { tmpdir(): string }
  const path = (await import('node:path')) as unknown as { join(...p: string[]): string }
  const base = (await fsp.mkdtemp(path.join(os.tmpdir(), 'kz-cfg-'))) as string
  const cwdPrevio = proc.cwd()
  const previo = proc.env.XDG_CONFIG_HOME
  try {
    const señuelo = path.join(base, UC, 'config', 'orca', 'agy-sessions', 'a', 'brain', 'b', '.system_generated', 'logs')
    await fsp.mkdir(señuelo, { recursive: true })
    await fsp.writeFile(path.join(señuelo, 'transcript.jsonl'), paso('engram'))
    proc.chdir(base)
    for (const valor of [`${UC}/config`, 'config', '']) {
      proc.env.XDG_CONFIG_HOME = valor
      const h = historialAntigravityPorDefecto()
      const l = await h.listar(() => false)
      assert.equal(l.archivos.some((a) => a.ruta.includes(base) || !a.ruta.startsWith('/')), false, `listado con ${JSON.stringify(valor)}`)
      assert.equal(await h.abrir(path.join(señuelo, 'transcript.jsonl')), null, 'lo que el listado no aprobo no se abre')
    }
  } finally {
    proc.chdir(cwdPrevio)
    if (previo === undefined) delete proc.env.XDG_CONFIG_HOME
    else proc.env.XDG_CONFIG_HOME = previo
    await fsp.rm(base, { recursive: true, force: true })
  }
})

test('nombres de herramienta de Antigravity: un valor que es JSON valido pero no es texto (numero, booleano, nulo) se toma tal cual y cuenta', () => {
  for (const crudo of ['123', 'true', 'null', '1.5']) {
    const r = analizar([paso('engram', { tool: crudo })])
    assert.equal(r.length, 1, crudo)
  }
  assert.equal(analizar([paso('engram', { tool: '' })]).length, 0, 'una herramienta vacia no cuenta')
  assert.equal(analizar([paso('engram', { tool: 7 })]).length, 0, 'un valor que no es texto no cuenta')
})

// ---- tabla completa de resoluciones: cada raiz valida se conserva sola, y toda combinacion coincide con una especificacion declarativa -------------------
type Valor = { clase: string; posix: string | undefined; win32: string | undefined }
const BARRA_INV = String.fromCharCode(92)
const VALORES: Valor[] = [
  { clase: 'valida', posix: '/datos/cfg', win32: `${UD}/datos/cfg` },
  { clase: 'vacia', posix: '', win32: '' },
  { clase: 'relativa', posix: 'datos/cfg', win32: 'datos/cfg' },
  { clase: 'otra-plataforma', posix: `${UD}/datos/cfg`, win32: '/datos/cfg' },
  { clase: 'otra-plataforma-con-barra-invertida', posix: `${UD}${BARRA_INV}datos`, win32: `${BARRA_INV}datos` },
  { clase: 'con-nul', posix: `/datos${String.fromCharCode(0)}/cfg`, win32: `${UD}/datos${String.fromCharCode(0)}/cfg` },
  { clase: 'demasiado-larga', posix: `/${'a'.repeat(5000)}`, win32: `${UD}/${'a'.repeat(5000)}` },
  { clase: 'doble-barra-inicial', posix: '//servidor/recurso', win32: `${BARRA_INV}${BARRA_INV}servidor${BARRA_INV}recurso` },
  { clase: 'ausente', posix: undefined, win32: undefined }
]
const CASAS: Valor[] = VALORES.map((v) => (v.clase === 'valida' ? { clase: 'valida', posix: '/casa/persona', win32: `${UC}${BARRA_INV}Users${BARRA_INV}persona` } : v))
/** Especificacion declarativa, escrita sin usar el codigo probado: una ruta es absoluta si es texto de a lo sumo 4096 caracteres, sin controles, y empieza como una ruta de la plataforma. */
function especificadaAbsoluta(v: string | undefined, plataforma: PlataformaRuta): boolean {
  if (v === undefined || v.length > 4096) return false
  for (const c of v) if (c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127) return false
  if (plataforma === 'posix') return v.startsWith('/') && !v.startsWith('//')
  return /^[A-Za-z]:[\\/]/.test(v)
}

test('tabla completa de raices: para las cuatro fuentes, toda combinacion de carpeta personal y variable (valida, vacia, relativa, otra plataforma, con NUL, demasiado larga, con doble barra o ausente) en posix y win32 da la raiz especificada o ninguna', () => {
  let casos = 0
  for (const plataforma of ['posix', 'win32'] as const) {
    for (const f of FUENTES) {
      for (const casa of CASAS) {
        for (const variable of VALORES) {
          const entorno: Record<string, string | undefined> = {}
          if (variable[plataforma] !== undefined) entorno[f.variable] = variable[plataforma]
          const h = casa[plataforma] ?? ''
          const sufijo = f.variable === 'XDG_CONFIG_HOME' ? f.respaldo.split('/').slice(1).join('/') : f.respaldo.split('/').slice(1).join('/')
          const esperado = especificadaAbsoluta(variable[plataforma], plataforma) ? `${variable[plataforma]}/${sufijo}` : especificadaAbsoluta(h, plataforma) ? `${h}/${f.respaldo}` : null
          const real = f.resolver(entorno, h, plataforma)
          assert.equal(real, esperado, `${f.nombre} ${plataforma} casa=${casa.clase} variable=${variable.clase}`)
          // Sin regresion: lo que la resolucion anterior daba con una variable o una carpeta personal validas se sigue dando (la anterior aceptaba ademas valores relativos o de otra plataforma).
          if (plataforma === 'posix' && esperado !== null && ['valida', 'vacia', 'relativa', 'ausente'].includes(variable.clase)) {
            const v = entorno[f.variable]
            const base = typeof v === 'string' && /^(?:[A-Za-z]:[\\/]|\/)/.test(v) ? v : `${h}/${f.respaldo.split('/')[0]}`
            assert.equal(real, `${base}/${f.variable === 'XDG_CONFIG_HOME' ? f.respaldo.split('/').slice(1).join('/') : f.respaldo.split('/').slice(1).join('/')}`, `${f.nombre} sin regresion`)
          }
          casos += 1
        }
      }
    }
  }
  assert.equal(casos, 2 * 4 * 9 * 9)
})

test('tabla completa de raices: las variables de una fuente no invalidan la raiz ni el respaldo de otra, y toda raiz que se leia con variables validas se sigue leyendo', () => {
  for (const plataforma of ['posix', 'win32'] as const) {
    for (const casa of CASAS) {
      for (const claude of VALORES) {
        for (const codex of VALORES) {
          for (const xdg of VALORES) {
            const entorno: Record<string, string | undefined> = {}
            for (const [k, v] of [['CLAUDE_CONFIG_DIR', claude], ['CODEX_HOME', codex], ['XDG_CONFIG_HOME', xdg]] as const) if (v[plataforma] !== undefined) entorno[k] = v[plataforma]
            const h = casa[plataforma] ?? ''
            const solas = FUENTES.map((f) => f.resolver(f.variable === 'CLAUDE_CONFIG_DIR' ? { CLAUDE_CONFIG_DIR: entorno.CLAUDE_CONFIG_DIR } : f.variable === 'CODEX_HOME' ? { CODEX_HOME: entorno.CODEX_HOME } : { XDG_CONFIG_HOME: entorno.XDG_CONFIG_HOME }, h, plataforma))
            const juntas = FUENTES.map((f) => f.resolver(entorno, h, plataforma))
            assert.deepEqual(juntas, solas, `${plataforma} casa=${casa.clase} claude=${claude.clase} codex=${codex.clase} xdg=${xdg.clase}`)
            // Con variables validas la raiz es la que la variable dicta, sea cual sea la carpeta personal y el resto del entorno.
            if (codex.clase === 'valida') assert.equal(juntas[1], `${codex[plataforma]}/sessions`)
            if (xdg.clase === 'valida') assert.deepEqual([juntas[2], juntas[3]], [`${xdg[plataforma]}/orca/codex-accounts`, `${xdg[plataforma]}/orca/agy-sessions`])
            if (claude.clase === 'valida') assert.equal(juntas[0], `${claude[plataforma]}/projects`)
          }
        }
      }
    }
  }
})

// ---- disco real: cada raiz valida se lee sola aunque la otra variable y la carpeta personal esten vacias ------------------------------------------------
const llamadaCodex = (ms: number): string => JSON.stringify({ timestamp: new Date(ms).toISOString(), type: 'event_msg', payload: { type: 'item_completed', item: { type: 'McpToolCall', server: 'engram', tool: 'mem_save', status: 'completed' } } })

async function conEntorno(valores: Record<string, string | undefined>, f: (base: string) => Promise<void>): Promise<void> {
  const proc = (globalThis as unknown as { process: { env: Record<string, string | undefined>; platform: string } }).process
  const fsp = (await import('node:fs/promises')) as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>
  const os = (await import('node:os')) as unknown as { tmpdir(): string }
  const path = (await import('node:path')) as unknown as { join(...p: string[]): string }
  const base = (await fsp.mkdtemp(path.join(os.tmpdir(), 'kz-env-'))) as string
  const previo: Record<string, string | undefined> = {}
  for (const k of ['HOME', 'CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'XDG_CONFIG_HOME']) previo[k] = proc.env[k]
  try {
    for (const [k, v] of Object.entries(valores)) {
      const resuelto = v?.replace('<base>', base)
      if (resuelto === undefined) delete proc.env[k]
      else proc.env[k] = resuelto
    }
    await f(base)
  } finally {
    for (const [k, v] of Object.entries(previo)) {
      if (v === undefined) delete proc.env[k]
      else proc.env[k] = v
    }
    await fsp.rm(base, { recursive: true, force: true })
  }
}
async function escribirRollout(dir: string, texto: string): Promise<void> {
  const fsp = (await import('node:fs/promises')) as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>
  const path = (await import('node:path')) as unknown as { join(...p: string[]): string }
  await fsp.mkdir(dir, { recursive: true })
  await fsp.writeFile(path.join(dir, 'rollout-test.jsonl'), texto)
}
const usosDe = async (h: { listar: DepsHistorial['listar']; abrir: DepsHistorial['abrir'] }) => (await crearLectorHistorial({ ...h, ahora: () => Date.now() }, MCPS, FUENTE_CODEX)()).usos

test('disco real de Codex: solo CODEX_HOME absoluto, con la carpeta personal y XDG_CONFIG_HOME vacios, lee sus sesiones', async () => {
  const proc = (globalThis as unknown as { process: { platform: string } }).process
  if (proc.platform === 'win32') return
  await conEntorno({ HOME: '', CODEX_HOME: '<base>/codex', XDG_CONFIG_HOME: '' }, async (base) => {
    await escribirRollout(`${base}/codex/sessions/2026/12/31`, llamadaCodex(Date.now() - 1000))
    const usos = await usosDe(historialCodexPorDefecto())
    assert.deepEqual(Object.keys(usos), ['engram-local'])
  })
})

test('disco real de Codex: solo XDG_CONFIG_HOME absoluto, con la carpeta personal y CODEX_HOME vacios, lee las cuentas de Codex de Orca', async () => {
  const proc = (globalThis as unknown as { process: { platform: string } }).process
  if (proc.platform === 'win32') return
  await conEntorno({ HOME: '', CODEX_HOME: '', XDG_CONFIG_HOME: '<base>/cfg' }, async (base) => {
    await escribirRollout(`${base}/cfg/orca/codex-accounts/a/home/sessions/2026/12/31`, llamadaCodex(Date.now() - 1000))
    const usos = await usosDe(historialCodexPorDefecto())
    assert.deepEqual(Object.keys(usos), ['engram-local'])
  })
})

test('disco real de Codex: con ambas variables relativas o de otra plataforma y sin carpeta personal no se lee nada relativo al directorio de trabajo', async () => {
  const proc = (globalThis as unknown as { process: { platform: string; cwd(): string; chdir(d: string): void } }).process
  if (proc.platform === 'win32') return
  await conEntorno({ HOME: '', CODEX_HOME: 'codex', XDG_CONFIG_HOME: `${UC}/cfg` }, async (base) => {
    await escribirRollout(`${base}/codex/sessions/2026/12/31`, llamadaCodex(Date.now() - 1000))
    await escribirRollout(`${base}/${UC}/cfg/orca/codex-accounts/a/home/sessions/2026/12/31`, llamadaCodex(Date.now() - 1000))
    const previo = proc.cwd()
    proc.chdir(base)
    try {
      const h = historialCodexPorDefecto()
      assert.deepEqual((await h.listar(() => false)).archivos, [])
    } finally {
      proc.chdir(previo)
    }
  })
})

test('robustez de las fuentes reales sin raiz: con la carpeta personal vacia y ninguna variable valida, ni Claude Code, ni Codex, ni Antigravity listan nada ni lanzan', async () => {
  const proc = (globalThis as unknown as { process: { platform: string } }).process
  if (proc.platform === 'win32') return
  await conEntorno({ HOME: '', CLAUDE_CONFIG_DIR: '', CODEX_HOME: '', XDG_CONFIG_HOME: '' }, async () => {
    for (const h of [historialPorDefecto(), historialCodexPorDefecto(), historialAntigravityPorDefecto()]) {
      assert.deepEqual(await h.listar(() => false), { archivos: [], omisiones: {} })
      assert.equal(await h.abrir('/cualquier/ruta.jsonl'), null)
    }
  })
})

test('proyecto en un transcript de Antigravity con directorio de trabajo valido: el transcript no aporta proyecto, siempre sin proyecto', () => {
  const linea = JSON.stringify({ ...JSON.parse(paso('engram')), cwd: '/base/proyecto-falso', workspace: '/base/otro-falso' })
  assert.deepEqual(analizar([linea]).map((u) => u.proyecto), ['sin proyecto'])
})
