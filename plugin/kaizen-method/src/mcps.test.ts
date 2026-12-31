import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import activar from './worker'
import type { DepsMcps } from './mcpsio'
import { anotarUso, consolidar, estadoDeSync, estadoDeUso, idDeHerramienta, medidaDeLecturas, medidaValida, nombreDeCwd, proyectoDeCwd, parsearConfig, nombreDeProyectoValido, parsearSalidaStatus, proyectoDeWorkspace, registroValido, registroVacio, servidorDeHerramienta, soloVigentes } from './mcps'
import type { EstadoMcps } from './protocol'

// Las rutas privadas de prueba se arman por partes: el repo no puede contener ninguna literal.
const RAIZ = ['', 'home', 'alguien', 'privado'].join('/')
const WIN = ['C:', 'Users', 'Ana Perez', 'Proyectos', 'reportia'].join('\\')
const CONFIG = readFileSync(new URL('../mcps-obligatorios.json', import.meta.url), 'utf8')
const CAPS = ['workspace:read', 'storage:own', 'settings:own'] as never
const HOOK_USO = [{ event: 'agent.tool.after' }] as const
const WS = { workspaces: [{ id: 'w1', kind: 'worktree', name: 'rama-x', project: 'kaizen-org', projectId: 'p1', path: `${RAIZ}/kaizen-org`, branch: 'x', hostId: 'local' }], truncated: false }
const conMcps = (mcps: DepsMcps) => ({ default: (orca: Parameters<typeof activar>[0]) => activar(orca, { mcps }) })
const T0 = Date.UTC(2026, 11, 28, 15, 0)

const despues = (tool: string, extra: object = {}) => ({ agent: 'claude', workspaceId: 'w1', tool, input: { prompt: 'SECRETO-PROMPT', ruta: RAIZ } as never, output: 'SECRETO-SALIDA' as never, ...extra })

async function montar(opciones: { servidores?: string[] | null; storage?: Record<string, unknown>; ahora?: () => number; settings?: Record<string, unknown> } = {}) {
  const host = mockHost({ capabilities: CAPS, results: { 'workspace.list': WS, 'project.list': { projects: [], truncated: false } } as never, storage: (opciones.storage ?? {}) as never, settings: (opciones.settings ?? {}) as never })
  const mcps = { sincronizacion: null, historial: null, leerConfig: () => CONFIG, servidores: () => (opciones.servidores === null ? null : new Set(opciones.servidores ?? [])), equipo: () => 'equipo-uno.local', ahora: opciones.ahora ?? (() => T0) }
  const worker = await mountWorker(conMcps(mcps), { host, hooks: HOOK_USO })
  return { host, worker }
}
const leer = async (w: Awaited<ReturnType<typeof montar>>['worker']) => (await w.request('kaizen.mcps', {})) as EstadoMcps

test('la lista curada trae codebase, engram local y engram cloud, y es JSON valido y sin duplicados', () => {
  const c = parsearConfig(CONFIG)
  assert.deepEqual(c.mcps.map((m) => m.id), ['codebase', 'engram-local', 'engram-cloud'])
  assert.ok(c.mcps.every((m) => m.importante))
})

test('parsearConfig rechaza lo mal formado con un mensaje claro', () => {
  const base = JSON.parse(CONFIG) as { mcps: Record<string, unknown>[] }
  const con = (f: (o: typeof base) => void): string => {
    const o = structuredClone(base)
    f(o)
    try {
      parsearConfig(JSON.stringify(o))
    } catch (e) {
      return String((e as Error).message)
    }
    return ''
  }
  assert.match(con((o) => { o.mcps[1]!.id = 'codebase' }), /id repetido/)
  assert.match(con((o) => { o.mcps[0]!.herramientas = ['mcp__codebase__'] }), /ya no existe/)
  assert.match(con((o) => { o.mcps[0]!.servidores = ['mcp__codebase__'] }), /sin "__"/)
  assert.match(con((o) => { o.mcps[0]!.servidores = ['codebase', ''] }), /lista no vacia/)
  assert.match(con((o) => { o.mcps[0]!.servidores = ['engram'] }), /un solo MCP/)
  assert.match(con((o) => { o.mcps[0]!.servidores = [] }), /servidores/)
  assert.match(con((o) => { o.mcps = [] }), /lista no vacia/)
  assert.match(con((o) => { o.mcps[0]!.tipo = 'otro' }), /"tipo"/)
  assert.match(con((o) => { o.mcps[2]!.herramientas = ['mcp__engram-cloud__'] }), /sincronizacion/)
  assert.throws(() => parsearConfig('{no es json'), /JSON valido/)
})

test('la lista curada acepta los cuatro nombres de servidor: codebase = [codebase-memory-mcp, codebase] y engram = [engram, engram-bot]', () => {
  const { mcps } = parsearConfig(CONFIG)
  assert.deepEqual(mcps.find((m) => m.id === 'codebase')!.servidores, ['codebase-memory-mcp', 'codebase'])
  assert.deepEqual(mcps.find((m) => m.id === 'engram-local')!.servidores, ['engram', 'plugin_engram_engram', 'engram-bot'])
})

test('idDeHerramienta: coincidencia exacta del nombre de servidor con los cuatro nombres, y devuelve el id, nunca el alias', () => {
  const { mcps } = parsearConfig(CONFIG)
  assert.equal(idDeHerramienta('mcp__codebase-memory-mcp__search_graph', mcps), 'codebase')
  assert.equal(idDeHerramienta('mcp__codebase__search_graph', mcps), 'codebase')
  assert.equal(idDeHerramienta('mcp__engram__mem_save', mcps), 'engram-local')
  assert.equal(idDeHerramienta('mcp__engram-bot__mem_save', mcps), 'engram-local')
  assert.equal(idDeHerramienta('mcp__plugin_engram_engram__mem_search', mcps), 'engram-local')
  assert.equal(idDeHerramienta('mcp__railway__list-projects', mcps), null)
  assert.equal(idDeHerramienta('Bash', mcps), null)
  assert.equal(idDeHerramienta(undefined, mcps), null)
})

test('idDeHerramienta: nombres parecidos NO cuentan (engram-cloud, engramx, codebase2, prefijos parciales y mayusculas)', () => {
  const { mcps } = parsearConfig(CONFIG)
  const noCuentan = [
    'mcp__engram-cloud__mem_save', 'mcp__engramx__mem_save', 'mcp__engram-bot2__mem_save', 'mcp__engram_bot__mem_save', 'mcp__engram-__mem_save',
    'mcp__codebase2__search_graph', 'mcp__codebase-memory__search_graph', 'mcp__codebase-memory-mcp-x__search_graph', 'mcp__Codebase__search_graph', 'mcp__ENGRAM__mem_save',
    'mcp__xcodebase__search_graph', 'mcp__plugin_engram__mem_save', 'mcp__codebase_search_graph', 'mcp__codebase', 'mcp__codebase__', 'mcp____mem_save', 'mcp__', 'codebase__search_graph',
    'xmcp__codebase__search_graph', 'mcp_codebase__search_graph'
  ]
  for (const t of noCuentan) assert.equal(idDeHerramienta(t, mcps), null, t)
  assert.equal(idDeHerramienta('mcp__engram-cloud__mem_save', mcps), null, 'engram cloud no es un MCP: se mide como sincronizacion')
})

test('servidorDeHerramienta: el texto entre mcp__ y el siguiente __', () => {
  assert.equal(servidorDeHerramienta('mcp__engram-bot__mem_save'), 'engram-bot')
  assert.equal(servidorDeHerramienta('mcp__a__b__c'), 'a')
  assert.equal(servidorDeHerramienta('mcp__sin-herramienta'), null)
  assert.equal(servidorDeHerramienta('mcp__engram__'), null, 'sin nombre de herramienta')
  assert.equal(servidorDeHerramienta(7), null)
})

test('proyecto de una carpeta de trabajo: el ultimo segmento de una ruta absoluta valida y nada mas', () => {
  assert.equal(proyectoDeCwd(`${RAIZ}/kaizen-org`), 'kaizen-org')
  assert.equal(proyectoDeCwd(['C:', 'src', 'reportia'].join('\\')), 'reportia')
  assert.equal(proyectoDeCwd(['C:', 'src', 'reportia'].join('/')), 'reportia')
  assert.equal(proyectoDeCwd(WIN), null, 'un segmento con espacio invalida la ruta entera')
  for (const v of ['  ', '', '/', 42, null, undefined, {}, ['/a/b']]) assert.equal(proyectoDeCwd(v), null)
  assert.equal(proyectoDeCwd(`/base/${'a'.repeat(40)}`), 'a'.repeat(40))
  assert.equal(proyectoDeCwd(`/base/${'a'.repeat(41)}`), null, 'un nombre largo se rechaza, no se corta')
  assert.equal(nombreDeCwd('x'), 'sin proyecto')
  assert.equal(nombreDeCwd('/base/mi-app'), 'mi-app')
})

test('anotarUso y consolidar: gana el uso mas reciente, solo hay cuatro datos y no se muta la entrada', () => {
  const a = anotarUso(registroVacio('pc-a'), 'codebase', 100, 'kaizen-org')
  const a2 = anotarUso(a, 'codebase', 50, 'viejo')
  assert.deepEqual(a2.mcps.codebase, { at: 100, proyecto: 'kaizen-org' }, 'un uso anterior no pisa al mas reciente')
  assert.deepEqual(a.mcps.codebase, { at: 100, proyecto: 'kaizen-org' })
  const b = anotarUso(registroVacio('pc-b'), 'codebase', 200, 'reportia')
  const c = consolidar([a2, b, anotarUso(registroVacio('pc-b'), 'engram-local', 10, 'x')])
  assert.deepEqual(c.codebase, { at: 200, proyecto: 'reportia', maquina: 'pc-b' })
  assert.equal(c['engram-local']!.maquina, 'pc-b')
  assert.equal(c['engram-cloud'], undefined)
})

test('registroValido descarta lo ajeno al esquema y limpia los nombres', () => {
  assert.equal(registroValido({ esquema: 'otro', mcps: {} }), null)
  const r = registroValido({ esquema: 'kaizen.uso-mcp/1', maquina: ['', 'home', 'x', 'pc'].join('/'), mcps: { codebase: { at: 5, proyecto: '/a/b/proy', usos: 3, extra: 'x' }, 'MAL ID': { at: 1 }, roto: { at: 'x' } } })!
  assert.equal(r.maquina, 'maquina', 'un alias con forma de ruta no es un nombre: se descarta entero')
  assert.deepEqual(Object.keys(r.mcps), ['codebase'])
  assert.deepEqual(r.mcps.codebase, { at: 5, proyecto: 'sin proyecto' }, 'solo at y proyecto: lo demas se descarta y una ruta no es un nombre')
  assert.equal(registroValido({ esquema: 'kaizen.uso-mcp/1', maquina: 'pc', mcps: { codebase: { at: 5, proyecto: 'proy' } } })!.mcps.codebase!.proyecto, 'proy')
})

test('estadoDeUso: sin dato es sin-uso; pasado el plazo es antiguo', () => {
  assert.equal(estadoDeUso(undefined, T0, 7), 'sin-uso')
  assert.equal(estadoDeUso({ at: T0 - 6 * 86_400_000 }, T0, 7), 'reciente')
  assert.equal(estadoDeUso({ at: T0 - 8 * 86_400_000 }, T0, 7), 'antiguo')
})

test('sin ningun uso, las dos filas de MCP salen sin uso registrado y su disponibilidad sale de la configuracion', async () => {
  const { worker } = await montar({ servidores: ['engram'] })
  const e = await leer(worker)
  assert.deepEqual(e.filas.map((f) => [f.id, f.estado, f.at, f.proyecto, f.disponible]), [
    ['codebase', 'sin-uso', null, null, false],
    ['engram-local', 'sin-uso', null, null, true]
  ])
  assert.equal(e.maquina, 'equipo-uno')
  await worker.deactivate()
})

test('si no se puede leer la configuracion de la maquina, la disponibilidad es desconocida y no inventada', async () => {
  const { worker } = await montar({ servidores: null })
  assert.ok((await leer(worker)).filas.every((f) => f.disponible === null))
  await worker.deactivate()
})

test('agent.tool.after registra el uso del MCP con hora, proyecto corto y maquina, y nada del contenido', async () => {
  const { host, worker } = await montar({ servidores: [] })
  assert.equal((await worker.hooks.fire('agent.tool.after', despues('mcp__codebase-memory-mcp__search_graph'))).kind, 'continue')
  await worker.hooks.fire('agent.tool.after', despues('mcp__engram__mem_save'))
  await worker.hooks.fire('agent.tool.after', despues('mcp__railway__list-projects'))
  await worker.hooks.fire('agent.tool.after', despues('Bash'))
  const e = await leer(worker)
  const cb = e.filas.find((f) => f.id === 'codebase')!
  assert.deepEqual([cb.estado, cb.at, cb.proyecto, cb.disponible], ['reciente', T0, 'kaizen-org', true])
  assert.deepEqual(Object.keys(cb).sort(), ['at', 'disponible', 'estado', 'id', 'importante', 'nombre', 'proyecto'])
  assert.equal(e.filas.find((f) => f.id === 'engram-local')!.estado, 'reciente')
  assert.equal(e.filas.find((f) => f.id === 'engram-cloud'), undefined, 'engram cloud no es un MCP: no tiene fila de uso')
  const ultimo = ((await host.callsOf('storage.set')) as { key: string; value: { esquema: string; maquina: string; mcps: Record<string, object> } }[]).filter((c) => c.key === 'usoMcp').at(-1)!.value
  assert.deepEqual(Object.keys(ultimo).sort(), ['esquema', 'maquina', 'mcps'])
  for (const u of Object.values(ultimo.mcps)) assert.deepEqual(Object.keys(u).sort(), ['at', 'proyecto'], 'solo hora y proyecto por MCP')
  assert.equal(ultimo.maquina, 'equipo-uno')
  const guardado = JSON.stringify(((await host.callsOf('storage.set')) as { value: unknown }[]).map((c) => c.value))
  for (const prohibido of ['SECRETO-PROMPT', 'SECRETO-SALIDA', RAIZ, 'privado']) {
    assert.equal(guardado.includes(prohibido), false, `no debe guardarse ${prohibido}`)
    assert.equal(JSON.stringify(e).includes(prohibido), false, `no debe mostrarse ${prohibido}`)
  }
  await worker.deactivate()
})

test('agent.tool.after con los alias nuevos registra el id canonico: ni el alias ni el contenido llegan al registro, al almacenamiento ni al panel', async () => {
  const { host, worker } = await montar({ servidores: [] })
  await worker.hooks.fire('agent.tool.after', despues('mcp__engram-bot__mem_save'))
  await worker.hooks.fire('agent.tool.after', despues('mcp__codebase__search_graph'))
  for (const t of ['mcp__engram-cloud__mem_save', 'mcp__codebase2__x', 'mcp__engramx__mem_save']) await worker.hooks.fire('agent.tool.after', despues(t))
  const e = await leer(worker)
  assert.deepEqual(e.filas.map((f) => [f.id, f.estado, f.at, f.proyecto]), [['codebase', 'reciente', T0, 'kaizen-org'], ['engram-local', 'reciente', T0, 'kaizen-org']])
  const guardado = JSON.stringify(await host.callsOf('storage.set'))
  const total = guardado + e.registro + JSON.stringify(e)
  for (const prohibido of ['engram-bot', 'codebase2', 'engramx', 'SECRETO-PROMPT', 'SECRETO-SALIDA', RAIZ]) assert.equal(total.includes(prohibido), false, prohibido)
  assert.deepEqual(Object.keys(JSON.parse(e.registro).mcps).sort(), ['codebase', 'engram-local'])
  await worker.deactivate()
})

test('solo con nombres parecidos no se registra ningun uso y el MCP sigue en rojo', async () => {
  const { host, worker } = await montar({ servidores: [] })
  for (const t of ['mcp__engram-cloud__mem_save', 'mcp__codebase2__search_graph', 'mcp__engramx__mem_save']) await worker.hooks.fire('agent.tool.after', despues(t))
  const e = await leer(worker)
  assert.deepEqual(e.filas.map((f) => f.estado), ['sin-uso', 'sin-uso'])
  assert.equal(JSON.stringify(await host.callsOf('storage.set')).includes('usoMcp'), false)
  await worker.deactivate()
})

test('la disponibilidad reconoce el servidor configurado con un alias nuevo (engram-bot, codebase)', async () => {
  const { worker } = await montar({ servidores: ['engram-bot', 'codebase'] })
  assert.deepEqual((await leer(worker)).filas.map((f) => [f.id, f.disponible]), [['codebase', true], ['engram-local', true]])
  await worker.deactivate()
  const otro = await montar({ servidores: ['engram-cloud', 'codebase2', 'engramx'] })
  assert.deepEqual((await leer(otro.worker)).filas.map((f) => [f.id, f.disponible]), [['codebase', false], ['engram-local', false]])
  await otro.worker.deactivate()
})

test('el alias de la maquina del ajuste manda sobre el nombre del equipo y uno con forma de ruta, URL o correo no se acepta', async () => {
  const { worker } = await montar({ settings: { maquina: 'portatil-ana' } })
  assert.equal((await leer(worker)).maquina, 'portatil-ana')
  await worker.deactivate()
  for (const hostil of [['', 'home', 'ana', 'portatil-ana'].join('/'), 'https://x.invalido/portatil-ana', ['ana', 'corp.invalido'].join(String.fromCharCode(64))]) {
    const w = await montar({ settings: { maquina: hostil } })
    const m = (await leer(w.worker)).maquina
    assert.equal(m.includes('portatil-ana') || m.includes('@') || m.includes('/'), false, hostil)
    await w.worker.deactivate()
  }
})

test('un workspace desconocido o sin workspace da proyecto "sin proyecto" y el uso se registra igual', async () => {
  const { worker } = await montar()
  await worker.hooks.fire('agent.tool.after', despues('mcp__engram__mem_save', { workspaceId: null }))
  await worker.hooks.fire('agent.tool.after', despues('mcp__codebase-memory-mcp__x', { workspaceId: 'no-existe' }))
  const e = await leer(worker)
  assert.equal(e.filas.find((f) => f.id === 'engram-local')!.proyecto, 'sin proyecto')
  assert.equal(e.filas.find((f) => f.id === 'codebase')!.proyecto, 'sin proyecto')
  await worker.deactivate()
})

test('el registro sobrevive a un reinicio del worker y el ultimo uso sustituye al anterior', async () => {
  let t = T0
  const uno = await montar({ ahora: () => t })
  await uno.worker.hooks.fire('agent.tool.after', despues('mcp__engram__mem_save'))
  await leer(uno.worker)
  const guardado = ((await uno.host.callsOf('storage.set')) as { key: string; value: unknown }[]).at(-1)!
  assert.equal(guardado.key, 'usoMcp')
  await uno.worker.deactivate()
  t = T0 + 3_600_000
  const dos = await montar({ ahora: () => t, storage: { usoMcp: guardado.value } })
  await dos.worker.hooks.fire('agent.tool.after', despues('mcp__engram__mem_search'))
  const f = (await leer(dos.worker)).filas.find((x) => x.id === 'engram-local')!
  assert.deepEqual([f.at, f.proyecto], [T0 + 3_600_000, 'kaizen-org'])
  await dos.worker.deactivate()
})

test('un uso viejo marca antiguo', async () => {
  const viejo = { esquema: 'kaizen.uso-mcp/1', maquina: 'pc', mcps: { codebase: { at: T0 - 10 * 86_400_000, proyecto: 'kaizen-org' } } }
  const { worker } = await montar({ storage: { usoMcp: viejo } })
  assert.equal((await leer(worker)).filas.find((f) => f.id === 'codebase')!.estado, 'antiguo')
  await worker.deactivate()
})

test('el hook responde continuar y el uso queda en memoria', async () => {
  const { worker } = await montar()
  await worker.hooks.fire('agent.tool.after', despues('mcp__engram__mem_save'))
  assert.equal((await leer(worker)).filas.find((f) => f.id === 'engram-local')!.estado, 'reciente')
  await worker.deactivate()
})

test('un workspace sin nombre de proyecto no guarda su titulo libre: queda "sin proyecto"', async () => {
  const host = mockHost({ capabilities: CAPS, results: { 'workspace.list': { workspaces: [{ id: 'w9', kind: 'worktree', name: 'TITULO-LIBRE-AJENO', project: null, projectId: 'pz', path: 'x', branch: 'b', hostId: 'local' }], truncated: false }, 'project.list': { projects: [], truncated: false } } as never })
  const worker = await mountWorker(conMcps({ leerConfig: () => CONFIG, servidores: () => new Set(), equipo: () => 'pc', ahora: () => T0 }), { host, hooks: HOOK_USO })
  await worker.hooks.fire('agent.tool.after', despues('mcp__engram__mem_save', { workspaceId: 'w9' }))
  const e = await leer(worker)
  assert.equal(e.filas.find((f) => f.id === 'engram-local')!.proyecto, 'sin proyecto')
  assert.equal(JSON.stringify(await host.callsOf('storage.set')).includes('TITULO-LIBRE-AJENO'), false)
  assert.equal(e.registro.includes('TITULO-LIBRE-AJENO'), false)
  await worker.deactivate()
})

test('una lista ilegible no inventa filas: da un error visible', async () => {
  const host = mockHost({ capabilities: CAPS })
  const worker = await mountWorker(conMcps({ leerConfig: () => '{roto', servidores: () => null }), { host, hooks: HOOK_USO })
  const e = (await worker.request('kaizen.mcps', {})) as EstadoMcps
  assert.equal(e.filas.length, 0)
  assert.match(e.error ?? '', /MCP obligatorios/)
  await worker.deactivate()
})

test('el registro exportado no lleva MCP retirados de la lista aunque sigan en el almacenamiento', async () => {
  const guardado = { esquema: 'kaizen.uso-mcp/1', maquina: 'pc', mcps: { codebase: { at: T0, proyecto: 'kaizen-org' }, 'mcp-retirado': { at: T0, proyecto: 'viejo' } } }
  const { worker } = await montar({ storage: { usoMcp: guardado } })
  const e = await leer(worker)
  const exportado = JSON.parse(e.registro) as { mcps: Record<string, unknown> }
  assert.deepEqual(Object.keys(exportado.mcps), ['codebase'])
  assert.equal(e.registro.includes('mcp-retirado'), false)
  assert.equal(e.registro.includes('viejo'), false)
  await worker.deactivate()
})

test('con la lista ilegible no se exporta ningun MCP', async () => {
  const guardado = { esquema: 'kaizen.uso-mcp/1', maquina: 'pc', mcps: { codebase: { at: T0, proyecto: 'kaizen-org' } } }
  const host = mockHost({ capabilities: CAPS, storage: { usoMcp: guardado } as never })
  const worker = await mountWorker(conMcps({ leerConfig: () => '{roto', servidores: () => null }), { host, hooks: HOOK_USO })
  const e = (await worker.request('kaizen.mcps', {})) as EstadoMcps
  assert.deepEqual(Object.keys((JSON.parse(e.registro) as { mcps: object }).mcps), [])
  await worker.deactivate()
})

test('soloVigentes filtra sin mutar la entrada', () => {
  const r = anotarUso(anotarUso(registroVacio('pc'), 'a', 1, 'p'), 'b', 2, 'q')
  assert.deepEqual(Object.keys(soloVigentes(r, new Set(['a'])).mcps), ['a'])
  assert.deepEqual(Object.keys(r.mcps).sort(), ['a', 'b'])
})

test('consolidar normaliza los registros externos: descarta basura, campos extra y rutas, y filtra no vigentes', () => {
  const ruta = ['', 'home', 'x', 'proy'].join('/')
  const c = consolidar(
    [
      { esquema: 'kaizen.uso-mcp/1', maquina: 'pc-a', mcps: { codebase: { at: 10, proyecto: ruta, prompt: 'SECRETO', usos: 99 }, 'mcp-retirado': { at: 5, proyecto: 'x' } } },
      { esquema: 'otro', maquina: 'pc-b', mcps: { codebase: { at: 999, proyecto: 'ajeno' } } },
      null,
      'texto',
      { esquema: 'kaizen.uso-mcp/1', maquina: 'pc-c', mcps: { codebase: { at: 'ayer' } } }
    ],
    new Set(['codebase'])
  )
  assert.deepEqual(c, { codebase: { at: 10, proyecto: 'sin proyecto', maquina: 'pc-a' } })
  assert.equal(JSON.stringify(c).includes('SECRETO'), false)
})

test('registroValido rechaza `mcps` como arreglo y consolidar no inventa ids numericos', () => {
  const conArreglo = { esquema: 'kaizen.uso-mcp/1', maquina: 'pc', mcps: [{ at: 1, proyecto: 'p' }] }
  assert.equal(registroValido(conArreglo), null)
  assert.deepEqual(consolidar([conArreglo]), {})
  assert.deepEqual(consolidar([conArreglo, { esquema: 'kaizen.uso-mcp/1', maquina: 'pc', mcps: { codebase: { at: 2, proyecto: 'p' } } }]), { codebase: { at: 2, proyecto: 'p', maquina: 'pc' } })
})

// ---- engram cloud como salud de sincronizacion --------------------------------------------------------------------------
const URL_SECRETA = ['https:', '', 'servidor-secreto', 'ejemplo', 'invalid'].join('/')
const SALIDA = (enrolamiento: string, auth = 'ready (token provided via ENGRAM_CLOUD_TOKEN)') =>
  `Cloud status: configured (target=cloud)\nServer: ${URL_SECRETA}\nServer source: ENGRAM_CLOUD_SERVER\nAuth status: ${auth}\nProject enrollment: ${enrolamiento}\nLocal daemon: running on port 7437\n`

test('la lista curada declara engram cloud como tipo sincronizacion, sin prefijo de herramienta MCP', () => {
  const c = parsearConfig(CONFIG).mcps.find((m) => m.id === 'engram-cloud')!
  assert.deepEqual([c.sincronizacion, c.servidores], [true, []])
  assert.equal(idDeHerramienta('mcp__engram-cloud__mem_save', parsearConfig(CONFIG).mcps), null)
})

test('parsearSalidaStatus extrae solo tres booleanos y nunca copia la URL ni el token', () => {
  const l = parsearSalidaStatus(SALIDA('enrolled (kaizen-org)'))
  assert.deepEqual(l, { configurado: true, tokenListo: true, enrolado: true })
  assert.equal(JSON.stringify(l).includes('servidor-secreto'), false)
  assert.deepEqual(parsearSalidaStatus(SALIDA('not enrolled (kaizen-org)')).enrolado, false)
  assert.deepEqual(parsearSalidaStatus(SALIDA('not checked (use --project <name>)')).enrolado, null)
  assert.deepEqual(parsearSalidaStatus(SALIDA('x', 'missing (set ENGRAM_CLOUD_TOKEN)')).tokenListo, false)
  assert.deepEqual(parsearSalidaStatus('Cloud status: not configured'), { configurado: false, tokenListo: false, enrolado: null })
  assert.deepEqual(parsearSalidaStatus(undefined), { configurado: false, tokenListo: false, enrolado: null })
})

test('medidaDeLecturas cuenta proyectos enrolados y estadoDeSync pone rojo sin configurar, sin token o sin enrolados', () => {
  const ok = { configurado: true, tokenListo: true }
  const m = medidaDeLecturas([{ ...ok, enrolado: true }, { ...ok, enrolado: false }, { ...ok, enrolado: true }])
  assert.deepEqual(m, { configurado: true, tokenListo: true, enrolados: 2, ultimoSync: null })
  assert.equal(estadoDeSync(m), 'ok')
  assert.equal(estadoDeSync({ ...m, enrolados: 0 }), 'alerta')
  assert.equal(estadoDeSync({ ...m, tokenListo: false }), 'alerta')
  assert.equal(estadoDeSync({ ...m, configurado: false }), 'alerta')
  assert.equal(estadoDeSync(null), 'sin-medir')
  assert.equal(medidaDeLecturas([]).configurado, false)
})

test('medidaValida descarta cualquier campo que no sea booleano, conteo o fecha', () => {
  const m = medidaValida({ configurado: true, tokenListo: true, enrolados: 3, ultimoSync: 5, servidor: URL_SECRETA, token: 'SECRETO-TOKEN' })
  assert.deepEqual(m, { configurado: true, tokenListo: true, enrolados: 3, ultimoSync: 5 })
  assert.equal(JSON.stringify(m).includes('SECRETO'), false)
  assert.equal(medidaValida({ configurado: 'si', tokenListo: true }), null)
  assert.equal(medidaValida(null), null)
  assert.deepEqual(medidaValida({ configurado: true, tokenListo: true, enrolados: -1, ultimoSync: 'ayer' }), { configurado: true, tokenListo: true, enrolados: 0, ultimoSync: null })
})

async function montarSync(sincronizacion?: () => Promise<unknown>) {
  const host = mockHost({ capabilities: CAPS, results: { 'workspace.list': WS, 'project.list': { projects: [], truncated: false } } as never })
  const mcps: DepsMcps = { leerConfig: () => CONFIG, servidores: () => new Set(), equipo: () => 'equipo-uno', ahora: () => T0, sincronizacion: sincronizacion ?? null, historial: null }
  return { host, worker: await mountWorker(conMcps(mcps), { host, hooks: HOOK_USO }) }
}

test('sin fuente de medida (permiso pendiente) engram cloud sale sin medir, no sano', async () => {
  const { worker } = await montarSync()
  const e = await leer(worker)
  assert.deepEqual(e.sincronizacion.map((f) => [f.id, f.estado, f.configurado, f.enrolados, f.comprobadoEn]), [['engram-cloud', 'sin-medir', null, null, null]])
  await worker.deactivate()
})

test('con medida: muestra configurado, token, enrolados y hora de comprobacion, y no persiste nada', async () => {
  const { host, worker } = await montarSync(async () => ({ configurado: true, tokenListo: true, enrolados: 2, ultimoSync: null, servidor: URL_SECRETA }))
  const e = await leer(worker)
  const f = e.sincronizacion[0]!
  assert.deepEqual([f.estado, f.configurado, f.tokenListo, f.enrolados, f.ultimoSync, f.comprobadoEn], ['ok', true, true, 2, null, T0])
  assert.equal(JSON.stringify(e).includes('servidor-secreto'), false)
  assert.equal(((await host.callsOf('storage.set')) as { key: string }[]).length, 0, 'la medida de sincronizacion no se guarda')
  await worker.deactivate()
})

test('sin proyectos enrolados, sin token o sin configurar sale en alerta; si la fuente falla, sin medir sin mostrar su mensaje', async () => {
  for (const m of [{ configurado: true, tokenListo: true, enrolados: 0 }, { configurado: true, tokenListo: false, enrolados: 2 }, { configurado: false, tokenListo: false, enrolados: 0 }]) {
    const { worker } = await montarSync(async () => m)
    assert.equal((await leer(worker)).sincronizacion[0]!.estado, 'alerta')
    await worker.deactivate()
  }
  const { worker } = await montarSync(async () => {
    throw new Error(`fallo contra ${URL_SECRETA}`)
  })
  const e = await leer(worker)
  assert.equal(e.sincronizacion[0]!.estado, 'sin-medir')
  assert.equal(JSON.stringify(e).includes('servidor-secreto'), false)
  await worker.deactivate()
})

test('el registro exportable no incluye engram cloud', async () => {
  const { worker } = await montarSync(async () => ({ configurado: true, tokenListo: true, enrolados: 1 }))
  assert.equal((await leer(worker)).registro.includes('engram-cloud'), false)
  await worker.deactivate()
})

const IDS_REPO = 'repo-uno'
const proyectosOrca = [{ id: IDS_REPO, name: 'kaizen-org' }, { id: 'repo-dos', name: 'bolsillo' }]
const enTerminal = (ruta: string) => `${IDS_REPO}::${ruta}`
const LINUX = { windows: false }
const WINDOWS = { windows: true }

/** Todas las ordenaciones de una lista: las pruebas de atribucion exigen el mismo resultado en cada una. */
function permutaciones<T>(xs: readonly T[]): T[][] {
  if (xs.length <= 1) return [[...xs]]
  return xs.flatMap((x, i) => permutaciones([...xs.slice(0, i), ...xs.slice(i + 1)]).map((r) => [x, ...r]))
}
const mismoEnTodoOrden = (id: string, ws: readonly object[], proyectos: readonly object[], opciones: { windows: boolean }): (string | null)[] => {
  const resultados = new Set<string | null>()
  for (const w of permutaciones(ws)) for (const p of permutaciones(proyectos)) resultados.add(proyectoDeWorkspace(id, w, p, opciones))
  assert.equal(resultados.size, 1, `el resultado no debe depender del orden: ${[...resultados].join(' | ')}`)
  return [...resultados]
}

test('proyecto del agente: el id interno del hook se resuelve por la ruta del worktree aunque viva fuera del repo', () => {
  const ws = [{ id: 'lista-1', path: '/w/orca/kaizen-org/thornyhead', project: 'kaizen-org', projectId: IDS_REPO }]
  assert.equal(proyectoDeWorkspace(enTerminal('/w/orca/kaizen-org/thornyhead'), ws, proyectosOrca, LINUX), 'kaizen-org')
})

test('proyecto del agente: la ruta de Windows se compara sin importar separadores, mayusculas ni barra final', () => {
  const unidad = 'C'
  const barra = '\\'
  const ws = [{ id: 'lista-1', path: `${unidad}:${barra}Proyectos${barra}SMX${barra}`, project: 'SMX', projectId: 'repo-smx' }]
  assert.equal(proyectoDeWorkspace(`repo-smx::${unidad.toLowerCase()}:/proyectos/smx`, ws, [], WINDOWS), 'SMX')
})

test('proyecto del agente: en Linux y macOS las rutas distinguen mayusculas y la barra invertida no es separador', () => {
  const ws = [{ id: 'a', path: '/w/Proyecto', project: 'Uno' }]
  assert.equal(proyectoDeWorkspace(enTerminal('/w/proyecto'), ws, [], LINUX), null)
  assert.equal(proyectoDeWorkspace(enTerminal('/w/Proyecto/'), ws, [], LINUX), 'Uno', 'la barra final no cuenta')
  const raro = [{ id: 'a', path: '/w/a\\b', project: 'Uno' }]
  assert.equal(proyectoDeWorkspace(enTerminal('/w/a/b'), raro, [], LINUX), null)
  assert.equal(proyectoDeWorkspace(enTerminal('/w/a/b'), raro, [], WINDOWS), 'Uno')
})

test('proyecto del agente: rutas que difieren solo en mayusculas son distintas en Linux y la misma en Windows, en cualquier orden de filas', () => {
  const ws = [{ id: 'x', path: '/w/A', project: 'Uno' }, { id: 'y', path: '/w/a', project: 'Dos' }]
  assert.deepEqual(mismoEnTodoOrden(enTerminal('/w/a'), ws, [], LINUX), ['Dos'])
  assert.deepEqual(mismoEnTodoOrden(enTerminal('/w/A'), ws, [], LINUX), ['Uno'])
  assert.deepEqual(mismoEnTodoOrden(enTerminal('/w/a'), ws, [], WINDOWS), [null], 'en Windows son la misma ruta con dos proyectos: ambiguo')
})

test('proyecto del agente: una ruta que es prefijo de otra no se confunde con ella', () => {
  const ws = [{ id: 'x', path: '/w/app', project: 'Uno' }, { id: 'y', path: '/w/app-viejo', project: 'Dos' }, { id: 'z', path: '/w/app/sub', project: 'Tres' }]
  assert.deepEqual(mismoEnTodoOrden(enTerminal('/w/app'), ws, [], LINUX), ['Uno'])
  assert.deepEqual(mismoEnTodoOrden(enTerminal('/w/app-viejo'), ws, [], LINUX), ['Dos'])
  assert.deepEqual(mismoEnTodoOrden(enTerminal('/w/ap'), ws, [], LINUX), [null])
})

test('proyecto del agente: una ruta repetida con proyectos distintos da sin proyecto, y con el mismo proyecto da ese', () => {
  const distintos = [{ id: 'x', path: '/w/a', project: 'Uno' }, { id: 'y', path: '/w/a', project: 'Dos' }]
  assert.deepEqual(mismoEnTodoOrden(enTerminal('/w/a'), distintos, [], LINUX), [null])
  const iguales = [{ id: 'x', path: '/w/a', project: 'Uno' }, { id: 'y', path: '/w/a', project: 'Uno' }]
  assert.deepEqual(mismoEnTodoOrden(enTerminal('/w/a'), iguales, [], LINUX), ['Uno'])
  const mixtas = [{ id: 'x', path: '/w/a', project: 'Uno' }, { id: 'y', path: '/w/a', project: null, projectId: 'repo-dos' }]
  assert.deepEqual(mismoEnTodoOrden(enTerminal('/w/a'), mixtas, proyectosOrca, LINUX), [null], 'el nombre de la fila y el de project.list cuentan como dos proyectos')
})

test('proyecto del agente: workspaces con el mismo nombre corto de proyecto se atribuyen a ese nombre', () => {
  const ws = [{ id: 'x', path: '/w/a', project: 'kaizen-org' }, { id: 'y', path: '/w/a', project: null, projectId: IDS_REPO }]
  assert.deepEqual(mismoEnTodoOrden(enTerminal('/w/a'), ws, proyectosOrca, LINUX), ['kaizen-org'])
})

test('proyecto del agente: un id exacto unico gana a la ruta y al repo, y un id exacto duplicado con proyectos distintos da sin proyecto', () => {
  const ws = [{ id: 'w1', path: '/w/a', project: 'Exacto' }, { id: 'otro', path: '/w/b', project: 'PorRuta' }]
  assert.deepEqual(mismoEnTodoOrden('w1', ws, proyectosOrca, LINUX), ['Exacto'])
  const cruce = [{ id: `${IDS_REPO}::/w/b`, path: '/w/zzz', project: 'Exacto' }, { id: 'otro', path: '/w/b', project: 'PorRuta' }]
  assert.deepEqual(mismoEnTodoOrden(enTerminal('/w/b'), cruce, proyectosOrca, LINUX), ['Exacto'], 'el id exacto gana a la ruta y al repo')
  const duplicado = [{ id: 'w1', path: '/w/a', project: 'Uno' }, { id: 'w1', path: '/w/b', project: 'Dos' }]
  assert.deepEqual(mismoEnTodoOrden('w1', duplicado, proyectosOrca, LINUX), [null])
  const igual = [{ id: 'w1', path: '/w/a', project: 'Uno' }, { id: 'w1', path: '/w/b', project: 'Uno' }]
  assert.deepEqual(mismoEnTodoOrden('w1', igual, [], LINUX), ['Uno'])
})

test('proyecto del agente: la ruta gana al repo, y proyectos distintos con el mismo id de repo dan sin proyecto en cualquier orden', () => {
  const ws = [{ id: 'a', path: '/w/a', project: 'PorRuta' }]
  assert.deepEqual(mismoEnTodoOrden(enTerminal('/w/a'), ws, proyectosOrca, LINUX), ['PorRuta'])
  const repetidos = [{ id: IDS_REPO, name: 'Uno' }, { id: IDS_REPO, name: 'Dos' }, { id: 'repo-dos', name: 'bolsillo' }]
  assert.deepEqual(mismoEnTodoOrden(enTerminal('/w/libre'), [], repetidos, LINUX), [null])
  const mismoNombre = [{ id: IDS_REPO, name: 'Uno' }, { id: IDS_REPO, name: 'Uno' }]
  assert.deepEqual(mismoEnTodoOrden(enTerminal('/w/libre'), [], mismoNombre, LINUX), ['Uno'])
})

test('proyecto del agente: un id igual al de la lista se resuelve sin necesitar la ruta', () => {
  const ws = [{ id: 'w1', path: '/otra', project: 'bolsillo', projectId: 'repo-dos' }]
  assert.equal(proyectoDeWorkspace('w1', ws, proyectosOrca, LINUX), 'bolsillo')
})

test('proyecto del agente: una fila sin nombre de proyecto toma el de project.list por su projectId', () => {
  const ws = [{ id: 'lista-1', path: '/w/a', project: null, projectId: 'repo-dos' }]
  assert.equal(proyectoDeWorkspace(enTerminal('/w/a'), ws, proyectosOrca, LINUX), 'bolsillo')
})

test('proyecto del agente: sin fila del workspace el id del repo en el id interno da el proyecto', () => {
  assert.equal(proyectoDeWorkspace(enTerminal('/no/listado'), [], proyectosOrca, LINUX), 'kaizen-org')
})

test('proyecto del agente: worktrees de proyectos distintos no se confunden y el titulo libre nunca se usa', () => {
  const ws = [
    { id: 'a', name: 'TITULO-LIBRE', path: '/w/a', project: null, projectId: null },
    { id: 'b', name: 'otro', path: '/w/b', project: 'bolsillo', projectId: 'repo-dos' }
  ]
  assert.equal(proyectoDeWorkspace('repo-dos::/w/b', ws, proyectosOrca, LINUX), 'bolsillo')
  assert.equal(proyectoDeWorkspace('repo-zzz::/w/a', ws, proyectosOrca, LINUX), null, 'sin nombre de proyecto no se cae al titulo del workspace')
})

test('proyecto del agente: sin datos, sin id o con datos mal formados no inventa nada', () => {
  assert.equal(proyectoDeWorkspace(null, [], []), null)
  assert.equal(proyectoDeWorkspace('', [], []), null)
  assert.equal(proyectoDeWorkspace(enTerminal('/x'), [], []), null)
  assert.equal(proyectoDeWorkspace(enTerminal('/x'), [null as never, { id: 7 as never, path: 5 as never }], [null as never, { id: IDS_REPO, name: '   ' }]), null)
  assert.equal(proyectoDeWorkspace('sin-separador', [], proyectosOrca), null)
})

test('proyecto del agente: el nombre que se guarda nunca es una ruta, un correo, un texto largo ni lleva caracteres de control', () => {
  const ARROBA = String.fromCharCode(64)
  const ruta = ['', 'home', 'ana', 'repo'].join('/')
  const rutaWin = ['C:', 'Users', 'ana', 'repo'].join(String.fromCharCode(92))
  const sucios = [ruta, rutaWin, 'a/b', 'a' + String.fromCharCode(92) + 'b', ['ana', 'ejemplo.test'].join(ARROBA), ARROBA + 'ana', 'x'.repeat(41), 'con\ncontrol', 'con\u0000nulo', 'tab\tulador', '\u007f', '   ', '']
  for (const malo of sucios) {
    assert.equal(nombreDeProyectoValido(malo), null, `no es un nombre valido: ${JSON.stringify(malo).slice(0, 20)}`)
    assert.equal(proyectoDeWorkspace('w1', [{ id: 'w1', project: malo }], [], LINUX), null)
    assert.equal(proyectoDeWorkspace(enTerminal('/x'), [], [{ id: IDS_REPO, name: malo }], LINUX), null)
  }
  for (const bueno of ['kaizen-org', 'x'.repeat(40), 'Proyecto Uno', 'bolsillo_2.0', 'ñandú']) assert.equal(nombreDeProyectoValido(bueno), bueno)
  assert.equal(nombreDeProyectoValido('  kaizen-org  '), 'kaizen-org')
  for (const noTexto of [null, undefined, 42, {}, [], true]) assert.equal(nombreDeProyectoValido(noTexto), null)
})

test('proyecto del agente: un nombre invalido en la fila no se recorta ni se interpreta y deja pasar al nombre valido del proyecto', () => {
  const ws = [{ id: 'a', path: '/w/a', project: ['dueno', 'ejemplo.test'].join(String.fromCharCode(64)), projectId: 'repo-dos' }]
  assert.equal(proyectoDeWorkspace(enTerminal('/w/a'), ws, proyectosOrca, LINUX), 'bolsillo')
})

test('proyecto del agente: ids vacios, nulos, enormes o con caracteres raros dan sin proyecto sin lanzar', () => {
  const ws = [{ id: 'w1', path: '/w/a', project: 'Uno' }]
  const raros = ['', '::', '::/w/a', 'a::', '\u0000', '\u0000::\u0000', '💥::/no/existe', 'x'.repeat(100_000), `repo::${'/'.repeat(5000)}`, enTerminal('x'.repeat(2000))]
  for (const id of raros) assert.doesNotThrow(() => assert.equal(proyectoDeWorkspace(id, ws, proyectosOrca, LINUX), null, `id raro: ${id.length} caracteres`))
  for (const noTexto of [null, undefined, 0, NaN, {}, [], () => 'x', Symbol('s')]) assert.doesNotThrow(() => assert.equal(proyectoDeWorkspace(noTexto, ws, proyectosOrca, LINUX), null))
  for (const lista of [[null, undefined, 3, 'x', [], { id: {}, path: {}, project: {}, projectId: {} }]]) {
    assert.doesNotThrow(() => assert.equal(proyectoDeWorkspace('w1', lista as never, lista as never, LINUX), null))
  }
})

test('agent.tool.after con el id interno del terminal registra el nombre corto del proyecto y no guarda la ruta del worktree', async () => {
  const RUTA = `${RAIZ}/privado/worktrees/rama-x`
  const ws = { workspaces: [{ id: 'lista-1', kind: 'worktree', name: 'TITULO-AJENO', project: null, projectId: IDS_REPO, path: RUTA, branch: 'x', hostId: 'local' }], truncated: false }
  const host = mockHost({ capabilities: CAPS, results: { 'workspace.list': ws, 'project.list': { projects: [{ id: IDS_REPO, name: 'kaizen-org', kind: 'git', hostId: 'local', path: `${RAIZ}/privado/repo` }], truncated: false } } as never })
  const mcps = { sincronizacion: null, historial: null, leerConfig: () => CONFIG, servidores: () => new Set<string>(), equipo: () => 'equipo-uno', ahora: () => T0 }
  const worker = await mountWorker(conMcps(mcps), { host, hooks: HOOK_USO })
  await worker.hooks.fire('agent.tool.after', despues('mcp__engram__mem_current_project', { workspaceId: enTerminal(RUTA) }))
  const e = await leer(worker)
  assert.equal(e.filas.find((f) => f.id === 'engram-local')!.proyecto, 'kaizen-org')
  const guardado = JSON.stringify(((await host.callsOf('storage.set')) as { value: unknown }[]).map((c) => c.value))
  for (const prohibido of [RUTA, 'privado', 'TITULO-AJENO', 'rama-x', 'SECRETO-PROMPT']) assert.equal(guardado.includes(prohibido), false, `no debe guardarse ${prohibido}`)
  await worker.deactivate()
})

async function registrarDesdeTerminal(plataforma: string, workspaces: object[], id: string): Promise<string> {
  const host = mockHost({ capabilities: CAPS, results: { 'workspace.list': { workspaces, truncated: false }, 'project.list': { projects: [], truncated: false } } as never })
  const mcps = { sincronizacion: null, historial: null, leerConfig: () => CONFIG, servidores: () => new Set<string>(), equipo: () => 'equipo-uno', ahora: () => T0, plataforma: () => plataforma }
  const worker = await mountWorker(conMcps(mcps), { host, hooks: HOOK_USO })
  await worker.hooks.fire('agent.tool.after', despues('mcp__engram__mem_save', { workspaceId: id }))
  const proyecto = (await leer(worker)).filas.find((f) => f.id === 'engram-local')!.proyecto
  await worker.deactivate()
  return proyecto ?? ''
}

test('agent.tool.after atribuye el proyecto segun la plataforma real del plugin y no la primera de varias rutas que solo difieren en mayusculas', async () => {
  const fila = (id: string, path: string, project: string) => ({ id, kind: 'worktree', name: id, project, projectId: null, path, branch: 'x', hostId: 'local' })
  const ws = [fila('a', '/w/A', 'Uno'), fila('b', '/w/a', 'Dos')]
  assert.equal(await registrarDesdeTerminal('linux', ws, enTerminal('/w/a')), 'Dos')
  assert.equal(await registrarDesdeTerminal('linux', [...ws].reverse(), enTerminal('/w/a')), 'Dos')
  assert.equal(await registrarDesdeTerminal('win32', ws, enTerminal('/w/a')), 'sin proyecto')
  assert.equal(await registrarDesdeTerminal('win32', [...ws].reverse(), enTerminal('/w/a')), 'sin proyecto')
})

test('proyecto de una carpeta de trabajo: una ruta valida mas larga que el tope no da proyecto aunque su ultimo segmento sea corto', () => {
  const larga = `/${'a'.repeat(600)}/${'b'.repeat(600)}/proyecto`
  assert.equal(larga.length > 1024, true)
  assert.equal(proyectoDeCwd(larga), null)
  assert.equal(proyectoDeCwd('/a/proyecto'), 'proyecto')
})
