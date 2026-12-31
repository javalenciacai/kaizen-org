import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import activar from './worker'
import { BLOQUE, crearLectorHistorial, MAX_ARCHIVO, MAX_LINEA, MAX_LINEAS_ARCHIVO, MAX_TOTAL, PLAZO_BARRIDO_MS, TOLERANCIA_RELOJ_MS, usosDeLinea, VENTANA_DIAS, ventanaDe, type ArchivoHistorial, type DepsHistorial } from './historial'
import { crearHistorialConfinado, estaDentro, nombreSeguro, raizHistorial, type FsHistorial } from './mcpsio'
import { parsearConfig } from './mcps'
import type { EstadoMcps } from './protocol'

const T0 = Date.UTC(2026, 11, 31, 12, 0)
const DIA = 86_400_000
const CONFIG = readFileSync(new URL('../mcps-obligatorios.json', import.meta.url), 'utf8')
const MCPS = parsearConfig(CONFIG).mcps
const VENTANA = ventanaDe(T0)
// Datos privados FALSOS, armados por partes: el repo no debe contener ninguna ruta, credencial ni prompt literal.
const SECRETO = ['sk', 'FALSO', '0123456789'].join('-')
const PROMPT = ['frase', 'privada', 'del', 'usuario'].join(' ')
const ruta = (...partes: string[]): string => ['C:', ...partes].join('\\')
const CARPETA = ruta('Users', 'ana', 'privado', 'mi-proyecto')
const codificar = (t: string): Uint8Array => new TextEncoder().encode(t)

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

type ArchivoFalso = { texto?: string; bytes?: Uint8Array; modificado?: number; tamano?: number }
function disco(archivos: Record<string, ArchivoFalso>, ahora: () => number = () => T0, parcialListado = false) {
  const lecturas: { ruta: string; desde: number; largo: number }[] = []
  const contenido = (a: ArchivoFalso): Uint8Array => a.bytes ?? codificar(a.texto ?? '')
  const deps: DepsHistorial = {
    listar: async () => ({ archivos: Object.entries(archivos).map(([r, a]): ArchivoHistorial => ({ ruta: r, tamano: a.tamano ?? contenido(a).length, modificado: a.modificado ?? T0 - DIA })), parcial: parcialListado }),
    leerBloque: async (r, desde, largo) => {
      lecturas.push({ ruta: r, desde, largo })
      const a = archivos[r]
      if (a === undefined) throw new Error(`no existe ${r} ${SECRETO}`)
      return contenido(a).slice(desde, desde + largo)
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
  for (const [tool, id] of cuentan) assert.deepEqual(usosDeLinea(linea(tool), MCPS, VENTANA).map((u) => u.id), [id], tool)
  const noCuentan = ['mcp__engram-cloud__mem_save', 'mcp__engramx__x', 'mcp__claude_ai_Mcphub-James__fetch-fetch', 'mcp__railway__list-projects', 'Bash', 'mcp__engram', 'mcp__engram__', 'engram', 'mcp_engram_mem_save']
  for (const tool of noCuentan) assert.deepEqual(usosDeLinea(linea(tool), MCPS, VENTANA), [], tool)
})

test('forma de la linea: solo cuenta un mensaje del asistente con un bloque tool_use y hora legible', () => {
  assert.deepEqual(usosDeLinea(linea('mcp__engram__mem_save', { type: 'user' }), MCPS, VENTANA), [], 'un mensaje del usuario que menciona la herramienta no cuenta')
  for (const ilegible of ['no es una hora', '', '2026-13-45T99:99:99Z']) assert.deepEqual(usosDeLinea(linea('mcp__engram__mem_save', { timestamp: ilegible }), MCPS, VENTANA), [], `hora ilegible: ${ilegible}`)
  for (const basura of ['', 'no es json', '{"type":"assistant"}', '{"type":"assistant","timestamp":"2026-12-30T00:00:00Z","message":{"content":"mcp__engram__x"}}', 'null', '[]', '5']) assert.deepEqual(usosDeLinea(basura, MCPS, VENTANA), [], basura)
  const dos = JSON.stringify({ type: 'assistant', timestamp: new Date(T0 - DIA).toISOString(), cwd: CARPETA, message: { content: [{ type: 'tool_use', name: 'mcp__engram__mem_save' }, { type: 'tool_use', name: 'mcp__codebase-memory-mcp__search_graph' }, { type: 'tool_result', name: 'mcp__engram__x' }] } })
  assert.deepEqual(usosDeLinea(dos, MCPS, VENTANA).map((u) => u.id), ['engram-local', 'codebase'])
})

test('ventana de tiempo por evento: cada evento se filtra por su propia hora, con tolerancia fija para el reloj', () => {
  const en = (at: number) => usosDeLinea(linea('mcp__engram__mem_save', { at }), MCPS, VENTANA).length
  assert.equal(en(T0 - DIA), 1)
  assert.equal(en(T0 - VENTANA_DIAS * DIA), 1, 'justo en el borde de la ventana')
  assert.equal(en(T0 - VENTANA_DIAS * DIA - 1), 0, 'un evento de hace mas de 30 dias no cuenta aunque su archivo sea reciente')
  assert.equal(en(T0 - 45 * DIA), 0)
  assert.equal(en(T0 + TOLERANCIA_RELOJ_MS), 1, 'dentro de la tolerancia del reloj')
  assert.equal(en(T0 + TOLERANCIA_RELOJ_MS + 1), 0)
  assert.equal(en(T0 + 2 * DIA), 0, 'un evento de dos dias en el futuro no es valido')
})

test('privacidad del historial: de una linea con prompt, ruta, argumentos y token solo salen id, hora y nombre corto del proyecto', () => {
  const [u] = usosDeLinea(linea('mcp__engram__mem_save', { at: T0 - 5 * DIA }), MCPS, VENTANA)
  assert.deepEqual(u, { id: 'engram-local', at: T0 - 5 * DIA, proyecto: 'mi-proyecto' })
  for (const privado of [PROMPT, SECRETO, 'ana', 'privado', 'secreto.txt', 'sesion-falsa', 'query']) assert.equal(JSON.stringify(u).includes(privado), false, privado)
})

test('lector del historial: queda el uso mas reciente por MCP entre todos los archivos y los eventos viejos o futuros de un archivo reciente no cuentan', async () => {
  const { deps } = disco({
    a: { texto: [linea('mcp__engram__mem_save', { at: T0 - 9 * DIA }), linea('mcp__plugin_engram_engram__mem_search', { at: T0 - 2 * DIA, cwd: ruta('x', 'nuevo') }), linea('mcp__engram__mem_save', { at: T0 - 45 * DIA }), linea('mcp__engram__mem_save', { at: T0 + 2 * DIA })].join('\n') },
    b: { texto: [linea('mcp__engram__mem_save', { at: T0 - 4 * DIA }), linea('mcp__codebase-memory-mcp__search_graph', { at: T0 - 3 * DIA, cwd: ruta('x', 'otro') })].join('\n') }
  })
  const r = await crearLectorHistorial(deps, MCPS)()
  assert.deepEqual(r.usos, { 'engram-local': { id: 'engram-local', at: T0 - 2 * DIA, proyecto: 'nuevo' }, codebase: { id: 'codebase', at: T0 - 3 * DIA, proyecto: 'otro' } })
  assert.equal(r.parcial, false)
})

test('rendimiento del historial: respeta la ventana de archivos y no vuelve a leer un archivo que no cambio', async () => {
  const mcp = linea('mcp__engram__mem_save')
  const { deps, lecturas } = disco({ reciente: { texto: mcp }, viejo: { texto: mcp, modificado: T0 - (VENTANA_DIAS + 1) * DIA } })
  const leer = crearLectorHistorial(deps, MCPS)
  assert.deepEqual(Object.keys((await leer()).usos), ['engram-local'])
  assert.deepEqual([...new Set(lecturas.map((l) => l.ruta))], ['reciente'])
  const n = lecturas.length
  assert.deepEqual((await leer()).usos, {}, 'sin cambios no hay nada nuevo que anotar')
  assert.equal(lecturas.length, n, 'no se relee')
})

test('rendimiento del historial: un archivo que crece se relee', async () => {
  const archivos: Record<string, ArchivoFalso> = { a: { texto: linea('mcp__engram__mem_save', { at: T0 - 3 * DIA }) } }
  const { deps } = disco(archivos)
  const leer = crearLectorHistorial(deps, MCPS)
  await leer()
  archivos.a = { texto: `${archivos.a!.texto}\n${linea('mcp__engram__mem_save', { at: T0 - DIA })}`, modificado: T0 }
  assert.equal((await leer()).usos['engram-local']!.at, T0 - DIA)
})

test('lectura acotada: se lee por bloques, no un archivo entero de una vez', async () => {
  const relleno = 'x'.repeat(BLOQUE * 2 + 10)
  const { deps, lecturas } = disco({ a: { texto: `${relleno}\n${linea('mcp__engram__mem_save')}` } })
  const r = await crearLectorHistorial(deps, MCPS)()
  assert.deepEqual(Object.keys(r.usos), ['engram-local'])
  assert.ok(lecturas.length >= 3 && lecturas.every((l) => l.largo <= BLOQUE), 'ningun bloque pasa del tamano fijado')
})

test('lectura acotada: una linea mas larga que el tope se descarta sola y el archivo sigue', async () => {
  const gigante = linea('mcp__engram__mem_save', { cwd: 'x'.repeat(MAX_LINEA + 10) })
  const { deps } = disco({ a: { texto: [linea('mcp__codebase-memory-mcp__search_graph', { at: T0 - 2 * DIA }), gigante, linea('mcp__engram__mem_save', { at: T0 - DIA })].join('\n') } })
  const r = await crearLectorHistorial(deps, MCPS)()
  assert.deepEqual(Object.keys(r.usos).sort(), ['codebase', 'engram-local'], 'las lineas normales de antes y despues se leen')
  assert.equal(r.usos['engram-local']!.at, T0 - DIA, 'la linea gigante no cuenta')
})

test('lectura acotada: de un archivo mayor que el tope solo se lee la cola (desde tamano menos el tope), marcado como parcial', async () => {
  const cola = linea('mcp__engram__mem_save', { at: T0 - DIA })
  const bytes = codificar(`${linea('mcp__codebase-memory-mcp__search_graph', { at: T0 - 2 * DIA })}\n${cola}\n`)
  const { deps, lecturas } = disco({ a: { bytes, tamano: MAX_ARCHIVO + bytes.length } })
  // Con tamano declarado mayor que el contenido, la lectura empieza en `tamano - MAX_ARCHIVO`; el falso devuelve lo que queda desde ahi.
  const r = await crearLectorHistorial(deps, MCPS)()
  assert.equal(r.parcial, true)
  assert.equal(lecturas[0]!.desde, bytes.length, 'empieza a MAX_ARCHIVO bytes del final')
})

test('lectura acotada: un tope de lineas por archivo y otro de bytes total dejan resultado parcial sin excepcion', async () => {
  const muchas = `${'\n'.repeat(MAX_LINEAS_ARCHIVO + 5)}${linea('mcp__engram__mem_save')}`
  const r1 = await crearLectorHistorial(disco({ a: { texto: muchas } }).deps, MCPS)()
  assert.equal(r1.parcial, true)
  assert.deepEqual(r1.usos, {}, 'pasado el tope de lineas no se sigue leyendo')

  const grande = { tamano: MAX_TOTAL, bytes: new Uint8Array(0) }
  const r2 = await crearLectorHistorial(disco({ a: { ...grande, modificado: T0 - DIA }, b: { texto: linea('mcp__engram__mem_save'), modificado: T0 - 2 * DIA } }).deps, MCPS)()
  assert.equal(r2.parcial, true, 'el archivo de tamano declarado enorme agota el presupuesto total y el siguiente queda para despues')
})

test('lectura acotada: tope de archivos listados y presupuesto de tiempo dan resultado parcial', async () => {
  const listado = await crearLectorHistorial(disco({ a: { texto: linea('mcp__engram__mem_save') } }, () => T0, true).deps, MCPS)()
  assert.equal(listado.parcial, true, 'un listado cortado por su tope se marca')
  assert.deepEqual(Object.keys(listado.usos), ['engram-local'], 'y lo leido se conserva')

  let t = T0
  const lento = disco({ x: { texto: linea('mcp__engram__mem_save'), modificado: T0 - 1 * DIA }, y: { texto: linea('mcp__codebase-memory-mcp__search_graph'), modificado: T0 - 2 * DIA } }, () => (t += PLAZO_BARRIDO_MS + 1))
  const r = await crearLectorHistorial(lento.deps, MCPS)()
  assert.deepEqual([r.parcial, r.usos], [true, {}], 'el plazo vencio antes del primer bloque')
})

test('robustez del historial: un archivo ilegible se salta sin romper el barrido y su error no llega a ningun lado', async () => {
  const { deps } = disco({ bueno: { texto: linea('mcp__engram__mem_save') } })
  const listar = deps.listar
  const con: DepsHistorial = { ...deps, listar: async () => ({ archivos: [...(await listar()).archivos, { ruta: 'fantasma', tamano: 5, modificado: T0 - DIA }], parcial: false }) }
  const r = await crearLectorHistorial(con, MCPS)()
  assert.deepEqual(Object.keys(r.usos), ['engram-local'])
  assert.equal(r.parcial, true)
})

// ---- confinamiento de rutas: sin enlaces simbolicos ni nombres con `..` ----------------------------------------------------------------------
type Nodo = { tipo: 'dir'; hijos: Record<string, Nodo> } | { tipo: 'archivo'; texto: string } | { tipo: 'enlace'; destino: string }
function fsFalso(raiz: string, arbol: Nodo, reales: Record<string, string> = {}) {
  const leidos: string[] = []
  const buscar = (r: string): Nodo | undefined => {
    const partes = r.split('/').filter(Boolean)
    let n: Nodo | undefined = arbol
    for (const p of partes.slice(raiz.split('/').filter(Boolean).length)) n = n !== undefined && n.tipo === 'dir' ? n.hijos[p] : undefined
    return n
  }
  const fs: FsHistorial = {
    readdir: async (dir) => {
      const n = buscar(dir)
      if (n === undefined || n.tipo !== 'dir') throw new Error('no es carpeta')
      return Object.entries(n.hijos).map(([name, h]) => ({ name, enlace: h.tipo === 'enlace', directorio: h.tipo === 'dir', archivo: h.tipo === 'archivo' }))
    },
    lstat: async (r) => {
      const n = buscar(r)
      if (n === undefined) throw new Error('no existe')
      return { size: n.tipo === 'archivo' ? n.texto.length : 0, mtimeMs: T0 - DIA, enlace: n.tipo === 'enlace', archivo: n.tipo === 'archivo' }
    },
    realpath: async (r) => reales[r] ?? r,
    leerBloque: async (r, desde, largo) => {
      leidos.push(r)
      const n = buscar(r)
      return n !== undefined && n.tipo === 'archivo' ? codificar(n.texto).slice(desde, desde + largo) : new Uint8Array(0)
    }
  }
  return { fs, leidos }
}

test('confinamiento: un enlace simbolico a otra ruta, un nombre con separadores o .. y un realpath fuera de la raiz no se leen', async () => {
  const RAIZ = '/base/.claude/projects'
  const mcp = linea('mcp__engram__mem_save')
  const arbol: Nodo = {
    tipo: 'dir',
    hijos: {
      proyecto: { tipo: 'dir', hijos: { 'bueno.jsonl': { tipo: 'archivo', texto: mcp }, 'enlace.jsonl': { tipo: 'enlace', destino: '/otra/ruta/secreto.jsonl' }, 'escapa.jsonl': { tipo: 'archivo', texto: mcp }, '..': { tipo: 'archivo', texto: mcp }, 'a..b.jsonl': { tipo: 'archivo', texto: mcp }, 'x/y.jsonl': { tipo: 'archivo', texto: mcp } } },
      carpetaEnlace: { tipo: 'enlace', destino: '/otra/carpeta' }
    }
  }
  const { fs, leidos } = fsFalso(RAIZ, arbol, { [RAIZ]: RAIZ, [`${RAIZ}/proyecto/escapa.jsonl`]: '/otra/ruta/fuera.jsonl' })
  const h = crearHistorialConfinado(fs, RAIZ)
  const { archivos } = await h.listar()
  assert.deepEqual(archivos.map((a) => a.ruta).sort(), [`${RAIZ}/proyecto/a..b.jsonl`, `${RAIZ}/proyecto/bueno.jsonl`], 'solo los archivos regulares cuyo realpath esta dentro de la raiz')
  await assert.rejects(h.leerBloque(`${RAIZ}/proyecto/enlace.jsonl`, 0, 10), /no listado/)
  await assert.rejects(h.leerBloque(`${RAIZ}/proyecto/../../otro.jsonl`, 0, 10), /no listado/)
  await h.leerBloque(`${RAIZ}/proyecto/bueno.jsonl`, 0, 10)
  assert.deepEqual(leidos, [`${RAIZ}/proyecto/bueno.jsonl`], 'nada fuera de lo listado llega a la lectura')
})

test('confinamiento: la raiz inexistente da un listado vacio y las reglas de nombre y de pertenencia son estrictas', async () => {
  const { fs } = fsFalso('/x', { tipo: 'dir', hijos: {} })
  const sinRaiz: FsHistorial = { ...fs, realpath: async () => { throw new Error('no existe') } }
  assert.deepEqual(await crearHistorialConfinado(sinRaiz, '/x').listar(), { archivos: [], parcial: false })
  for (const mal of ['', '.', '..', 'a/b', 'a\\b', 'a\u0000b', 'a\nb']) assert.equal(nombreSeguro(mal), false, JSON.stringify(mal))
  for (const bien of ['a.jsonl', 'a..b', 'proyecto-1']) assert.equal(nombreSeguro(bien), true, bien)
  assert.equal(estaDentro('/r', '/r/a.jsonl'), true)
  assert.equal(estaDentro('/r', '/r'), false)
  assert.equal(estaDentro('/r', '/rx/a.jsonl'), false, 'un hermano con el mismo prefijo no esta dentro')
  assert.equal(estaDentro('/r', '/otra/r/a.jsonl'), false)
})

test('resolucion determinista del directorio del historial: variable absoluta o carpeta del perfil, nunca una ruta relativa', () => {
  assert.equal(raizHistorial({}, '/u/a'), '/u/a/.claude/projects')
  assert.equal(raizHistorial({ CLAUDE_CONFIG_DIR: '/cfg' }, '/u/a'), '/cfg/projects')
  assert.equal(raizHistorial({ CLAUDE_CONFIG_DIR: 'relativa/x' }, '/u/a'), '/u/a/.claude/projects')
  assert.equal(raizHistorial({ CLAUDE_CONFIG_DIR: '' }, '/u/a'), '/u/a/.claude/projects')
})

async function montarWorker(archivos: Record<string, ArchivoFalso>, almacen: Record<string, unknown> = {}) {
  const host = mockHost({
    capabilities: ['workspace:read', 'storage:own', 'settings:own'] as never,
    results: { 'workspace.list': { workspaces: [], truncated: false }, 'project.list': { projects: [], truncated: false } } as never,
    storage: almacen as never
  })
  const d = disco(archivos)
  const mcps = { leerConfig: () => CONFIG, servidores: () => new Set<string>(), equipo: () => 'equipo-uno', ahora: () => T0, sincronizacion: null, historial: { listar: d.deps.listar, leerBloque: d.deps.leerBloque } }
  const worker = await mountWorker({ default: (orca: Parameters<typeof activar>[0]) => activar(orca, { mcps }) }, { host, hooks: [{ event: 'agent.tool.after' }] })
  return { host, worker, lecturas: d.lecturas }
}

test('panel con agentes fuera de Orca: el uso de Claude Code sale del historial aunque el hook nunca se dispare', async () => {
  const { host, worker } = await montarWorker({ sesion: { texto: [linea('mcp__plugin_engram_engram__mem_save', { at: T0 - 2 * DIA }), linea('mcp__codebase-memory-mcp__search_graph', { at: T0 - 8 * DIA, cwd: ruta('x', 'kaizen-org') })].join('\n') } })
  const e = (await worker.request('kaizen.mcps', {})) as EstadoMcps
  assert.deepEqual(e.filas.map((f) => [f.id, f.estado, f.at, f.proyecto]), [['codebase', 'antiguo', T0 - 8 * DIA, 'kaizen-org'], ['engram-local', 'reciente', T0 - 2 * DIA, 'mi-proyecto']])
  assert.equal(e.historialParcial, false)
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
  const n = lecturas.length
  await worker.request('kaizen.mcps', {})
  assert.equal(lecturas.length, n)
  assert.equal((await host.callsOf('storage.set')).length, escrituras)
  await worker.deactivate()
})

test('uso parcial visible: cuando un tope corta la lectura el estado del panel lo marca', async () => {
  const host = mockHost({ capabilities: ['workspace:read', 'storage:own', 'settings:own'] as never, results: { 'workspace.list': { workspaces: [], truncated: false }, 'project.list': { projects: [], truncated: false } } as never })
  const d = disco({ a: { texto: linea('mcp__engram__mem_save') } }, () => T0, true)
  const mcps = { leerConfig: () => CONFIG, servidores: () => new Set<string>(), equipo: () => 'equipo-uno', ahora: () => T0, sincronizacion: null, historial: { listar: d.deps.listar, leerBloque: d.deps.leerBloque } }
  const worker = await mountWorker({ default: (orca: Parameters<typeof activar>[0]) => activar(orca, { mcps }) }, { host, hooks: [{ event: 'agent.tool.after' }] })
  assert.equal(((await worker.request('kaizen.mcps', {})) as EstadoMcps).historialParcial, true)
  await worker.deactivate()
})

test('sin historial o con historial ilegible el panel sigue funcionando con lo que registro el hook y sin filtrar el error', async () => {
  const host = mockHost({ capabilities: ['workspace:read', 'storage:own', 'settings:own'] as never, results: { 'workspace.list': { workspaces: [], truncated: false }, 'project.list': { projects: [], truncated: false } } as never })
  const mcps = { leerConfig: () => CONFIG, servidores: () => new Set<string>(), equipo: () => 'equipo-uno', ahora: () => T0, sincronizacion: null, historial: { listar: async () => { throw new Error(`falla ${SECRETO}`) }, leerBloque: async () => new Uint8Array(0) } }
  const worker = await mountWorker({ default: (orca: Parameters<typeof activar>[0]) => activar(orca, { mcps }) }, { host, hooks: [{ event: 'agent.tool.after' }] })
  const e = (await worker.request('kaizen.mcps', {})) as EstadoMcps
  assert.deepEqual(e.filas.map((f) => f.estado), ['sin-uso', 'sin-uso'])
  assert.equal(e.historialParcial, true)
  assert.equal(JSON.stringify(worker.logs).includes(SECRETO) || JSON.stringify(e).includes(SECRETO), false)
  await worker.deactivate()
})
