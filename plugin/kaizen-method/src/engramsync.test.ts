import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import activar from './worker'
import { crearMedidorSync, ejecutarEngram, nombresDeProyecto, type Ejecutor } from './engramsync'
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
  const mcps = { leerConfig: () => CONFIG, servidores: () => new Set<string>(), equipo: () => 'equipo-uno', ahora: () => T0, sincronizacion: medir }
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

test('ejecutarEngram real: sin `engram` en el PATH rechaza con un mensaje generico y sin eco de la linea de comandos', async () => {
  const p = (globalThis as { process: { env: Record<string, string | undefined> } }).process
  const antes = p.env.PATH
  const casa = p.env.HOME
  p.env.PATH = ''
  p.env.HOME = '/nonexistent-kaizen-test'
  try {
    await assert.rejects(ejecutarEngram(['cloud', 'status']), (err: Error) => !/status|cloud|nonexistent/.test(err.message))
  } finally {
    p.env.PATH = antes
    p.env.HOME = casa
  }
})
