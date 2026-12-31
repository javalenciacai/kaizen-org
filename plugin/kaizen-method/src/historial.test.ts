import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import activar from './worker'
import { crearLectorHistorial, MAX_ARCHIVO, PLAZO_BARRIDO_MS, usosDeLinea, VENTANA_DIAS, type ArchivoHistorial, type DepsHistorial } from './historial'
import { parsearConfig } from './mcps'
import type { EstadoMcps } from './protocol'

const T0 = Date.UTC(2026, 11, 31, 12, 0)
const DIA = 86_400_000
const CONFIG = readFileSync(new URL('../mcps-obligatorios.json', import.meta.url), 'utf8')
const MCPS = parsearConfig(CONFIG).mcps
// Datos privados FALSOS, armados por partes: el repo no debe contener ninguna ruta, credencial ni prompt literal.
const SECRETO = ['sk', 'FALSO', '0123456789'].join('-')
const PROMPT = ['frase', 'privada', 'del', 'usuario'].join(' ')
const ruta = (...partes: string[]): string => ['C:', ...partes].join('\\')
const CARPETA = ruta('Users', 'ana', 'privado', 'mi-proyecto')

/** Linea de historial de Claude Code con un bloque `tool_use` de la herramienta dada, mas datos privados que NO deben salir. */
function linea(herramienta: string, opciones: { at?: number; cwd?: string; type?: string; timestamp?: string } = {}): string {
  return JSON.stringify({
    type: opciones.type ?? 'assistant',
    timestamp: opciones.timestamp ?? new Date(opciones.at ?? T0 - DIA).toISOString(),
    cwd: opciones.cwd ?? CARPETA,
    sessionId: 'sesion-falsa',
    message: { role: 'assistant', content: [{ type: 'text', text: PROMPT }, { type: 'tool_use', id: 'x', name: herramienta, input: { query: PROMPT, token: SECRETO, archivo: `${CARPETA}\\secreto.txt` } }] }
  })
}

function disco(archivos: Record<string, { texto: string; modificado?: number; tamano?: number }>, ahora: () => number = () => T0) {
  const lecturas: string[] = []
  const deps: DepsHistorial = {
    listar: async (): Promise<ArchivoHistorial[]> => Object.entries(archivos).map(([ruta, a]) => ({ ruta, tamano: a.tamano ?? a.texto.length, modificado: a.modificado ?? T0 - DIA })),
    leer: async (ruta) => {
      lecturas.push(ruta)
      const a = archivos[ruta]
      if (a === undefined) throw new Error(`no existe ${ruta} ${SECRETO}`)
      return a.texto
    },
    ahora
  }
  return { deps, lecturas }
}

test('nombres reales de herramienta de cada agente: los que cuentan dan el id canonico y los demas nada', () => {
  const cuentan: [string, string][] = [
    ['mcp__codebase-memory-mcp__search_graph', 'codebase'], // Claude Code y Codex con el servidor instalado por el usuario
    ['mcp__codebase__trace_path', 'codebase'], // MCP propio del bot
    ['mcp__engram__mem_save', 'engram-local'], // servidor de usuario
    ['mcp__plugin_engram_engram__mem_search', 'engram-local'], // servidor aportado por el plugin de Claude Code
    ['mcp__engram-bot__mem_context', 'engram-local']
  ]
  for (const [tool, id] of cuentan) assert.deepEqual(usosDeLinea(linea(tool), MCPS).map((u) => u.id), [id], tool)
  const noCuentan = ['mcp__engram-cloud__mem_save', 'mcp__engramx__x', 'mcp__claude_ai_Mcphub-James__fetch-fetch', 'mcp__railway__list-projects', 'Bash', 'mcp__engram', 'mcp__engram__', 'engram', 'mcp_engram_mem_save']
  for (const tool of noCuentan) assert.deepEqual(usosDeLinea(linea(tool), MCPS), [], tool)
})

test('forma de la linea: solo cuenta un mensaje del asistente con un bloque tool_use y hora valida', () => {
  assert.deepEqual(usosDeLinea(linea('mcp__engram__mem_save', { type: 'user' }), MCPS), [], 'un mensaje del usuario que menciona la herramienta no cuenta')
  assert.deepEqual(usosDeLinea(linea('mcp__engram__mem_save', { timestamp: 'no es una hora' }), MCPS), [], 'hora invalida')
  for (const basura of ['', 'no es json', '{"type":"assistant"}', '{"type":"assistant","timestamp":"2026-12-30T00:00:00Z","message":{"content":"mcp__engram__x"}}', 'null', '[]', '5']) assert.deepEqual(usosDeLinea(basura, MCPS), [], basura)
  const dos = JSON.stringify({ type: 'assistant', timestamp: new Date(T0).toISOString(), cwd: CARPETA, message: { content: [{ type: 'tool_use', name: 'mcp__engram__mem_save' }, { type: 'tool_use', name: 'mcp__codebase-memory-mcp__search_graph' }, { type: 'tool_result', name: 'mcp__engram__x' }] } })
  assert.deepEqual(usosDeLinea(dos, MCPS).map((u) => u.id), ['engram-local', 'codebase'])
})

test('privacidad del historial: de una linea con prompt, ruta, argumentos y token solo salen id, hora y nombre corto del proyecto', () => {
  const [u] = usosDeLinea(linea('mcp__engram__mem_save', { at: T0 - 5 * DIA }), MCPS)
  assert.deepEqual(u, { id: 'engram-local', at: T0 - 5 * DIA, proyecto: 'mi-proyecto' })
  for (const privado of [PROMPT, SECRETO, 'ana', 'privado', 'secreto.txt', 'sesion-falsa', 'query']) assert.equal(JSON.stringify(u).includes(privado), false, privado)
})

test('lector del historial: queda el uso mas reciente por MCP entre todos los archivos', async () => {
  const { deps } = disco({
    a: { texto: [linea('mcp__engram__mem_save', { at: T0 - 9 * DIA }), linea('mcp__plugin_engram_engram__mem_search', { at: T0 - 2 * DIA, cwd: ruta('x', 'nuevo') })].join('\n') },
    b: { texto: [linea('mcp__engram__mem_save', { at: T0 - 4 * DIA }), linea('mcp__codebase-memory-mcp__search_graph', { at: T0 - 3 * DIA, cwd: ruta('x', 'otro') })].join('\n') }
  })
  const usos = await crearLectorHistorial(deps, MCPS)()
  assert.deepEqual(usos, { 'engram-local': { id: 'engram-local', at: T0 - 2 * DIA, proyecto: 'nuevo' }, codebase: { id: 'codebase', at: T0 - 3 * DIA, proyecto: 'otro' } })
})

test('rendimiento del historial: respeta la ventana y el tamano maximo y no vuelve a leer un archivo que no cambio', async () => {
  const mcp = linea('mcp__engram__mem_save')
  const { deps, lecturas } = disco({
    reciente: { texto: mcp },
    viejo: { texto: mcp, modificado: T0 - (VENTANA_DIAS + 1) * DIA },
    enorme: { texto: mcp, tamano: MAX_ARCHIVO + 1 }
  })
  const leer = crearLectorHistorial(deps, MCPS)
  assert.deepEqual(Object.keys(await leer()), ['engram-local'])
  assert.deepEqual(lecturas, ['reciente'])
  assert.deepEqual(await leer(), {}, 'sin cambios no hay nada nuevo que anotar')
  assert.deepEqual(lecturas, ['reciente'], 'no se relee')
})

test('rendimiento del historial: un archivo que crece se relee y un barrido que se pasa del plazo devuelve lo leido y retoma despues', async () => {
  const archivos: Record<string, { texto: string; modificado?: number; tamano?: number }> = { a: { texto: linea('mcp__engram__mem_save', { at: T0 - 3 * DIA }) } }
  const { deps, lecturas } = disco(archivos)
  const leer = crearLectorHistorial(deps, MCPS)
  await leer()
  archivos.a = { texto: `${archivos.a!.texto}\n${linea('mcp__engram__mem_save', { at: T0 - DIA })}`, modificado: T0 }
  assert.equal((await leer())['engram-local']!.at, T0 - DIA)
  assert.equal(lecturas.length, 2)

  let t = T0
  const lento = disco({ x: { texto: linea('mcp__engram__mem_save'), modificado: T0 - 1 * DIA }, y: { texto: linea('mcp__codebase-memory-mcp__search_graph'), modificado: T0 - 2 * DIA } }, () => (t += PLAZO_BARRIDO_MS + 1))
  const l2 = crearLectorHistorial(lento.deps, MCPS)
  assert.deepEqual(Object.keys(await l2()), [], 'el plazo ya vencio antes de leer el primero')
  t = T0
  const normal = disco({ x: { texto: linea('mcp__engram__mem_save') } }, () => T0)
  assert.deepEqual(Object.keys(await crearLectorHistorial(normal.deps, MCPS)()), ['engram-local'])
})

test('robustez del historial: un archivo ilegible se salta sin romper el barrido y su error no llega a ningun lado', async () => {
  const { deps } = disco({ bueno: { texto: linea('mcp__engram__mem_save') } })
  const listar = deps.listar
  const con: DepsHistorial = { ...deps, listar: async () => [...(await listar()), { ruta: 'fantasma', tamano: 1, modificado: T0 - DIA }] }
  assert.deepEqual(Object.keys(await crearLectorHistorial(con, MCPS)()), ['engram-local'])
})

async function montarWorker(archivos: Record<string, { texto: string; modificado?: number }>, almacen: Record<string, unknown> = {}) {
  const host = mockHost({
    capabilities: ['workspace:read', 'storage:own', 'settings:own'] as never,
    results: { 'workspace.list': { workspaces: [], truncated: false }, 'project.list': { projects: [], truncated: false } } as never,
    storage: almacen as never
  })
  const d = disco(archivos)
  const mcps = { leerConfig: () => CONFIG, servidores: () => new Set<string>(), equipo: () => 'equipo-uno', ahora: () => T0, sincronizacion: null, historial: { listar: d.deps.listar, leer: d.deps.leer } }
  const worker = await mountWorker({ default: (orca: Parameters<typeof activar>[0]) => activar(orca, { mcps }) }, { host, hooks: [{ event: 'agent.tool.after' }] })
  return { host, worker, lecturas: d.lecturas }
}

test('panel con agentes fuera de Orca: el uso de Claude Code sale del historial aunque el hook nunca se dispare', async () => {
  const { host, worker } = await montarWorker({ sesion: { texto: [linea('mcp__plugin_engram_engram__mem_save', { at: T0 - 2 * DIA }), linea('mcp__codebase-memory-mcp__search_graph', { at: T0 - 8 * DIA, cwd: ruta('x', 'kaizen-org') })].join('\n') } })
  const e = (await worker.request('kaizen.mcps', {})) as EstadoMcps
  assert.deepEqual(e.filas.map((f) => [f.id, f.estado, f.at, f.proyecto]), [['codebase', 'antiguo', T0 - 8 * DIA, 'kaizen-org'], ['engram-local', 'reciente', T0 - 2 * DIA, 'mi-proyecto']])
  const guardado = JSON.stringify(await host.callsOf('storage.set'))
  const registro = JSON.stringify(e)
  for (const privado of [PROMPT, SECRETO, 'ana', 'secreto.txt', 'sesion-falsa', 'privado']) {
    assert.equal(guardado.includes(privado) || registro.includes(privado) || JSON.stringify(worker.logs).includes(privado), false, privado)
  }
  await worker.deactivate()
})

test('el hook y el historial se unen: gana el uso mas reciente y un segundo panel no relee ni reescribe', async () => {
  const { host, worker, lecturas } = await montarWorker({ sesion: { texto: linea('mcp__engram__mem_save', { at: T0 - 3 * DIA }) } })
  await worker.hooks.fire('agent.tool.after', { agent: 'claude', workspaceId: null, tool: 'mcp__engram__mem_search', input: {} } as never)
  const primero = (await worker.request('kaizen.mcps', {})) as EstadoMcps
  assert.equal(primero.filas.find((f) => f.id === 'engram-local')!.at, T0, 'el hook de ahora es mas reciente que el historial de hace 3 dias')
  const escrituras = (await host.callsOf('storage.set')).length
  await worker.request('kaizen.mcps', {})
  assert.equal(lecturas.length, 1)
  assert.equal((await host.callsOf('storage.set')).length, escrituras)
  await worker.deactivate()
})

test('sin historial o con historial ilegible el panel sigue funcionando con lo que registro el hook', async () => {
  const host = mockHost({ capabilities: ['workspace:read', 'storage:own', 'settings:own'] as never, results: { 'workspace.list': { workspaces: [], truncated: false }, 'project.list': { projects: [], truncated: false } } as never })
  const mcps = { leerConfig: () => CONFIG, servidores: () => new Set<string>(), equipo: () => 'equipo-uno', ahora: () => T0, sincronizacion: null, historial: { listar: async () => { throw new Error(`falla ${SECRETO}`) }, leer: async () => '' } }
  const worker = await mountWorker({ default: (orca: Parameters<typeof activar>[0]) => activar(orca, { mcps }) }, { host, hooks: [{ event: 'agent.tool.after' }] })
  const e = (await worker.request('kaizen.mcps', {})) as EstadoMcps
  assert.deepEqual(e.filas.map((f) => f.estado), ['sin-uso', 'sin-uso'])
  assert.equal(JSON.stringify(worker.logs).includes(SECRETO), false)
  await worker.deactivate()
})
