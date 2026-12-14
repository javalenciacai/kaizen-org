import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import { conReglas, reglaQueDeniega } from './guard'
import {
  FILA_DEL_EJEMPLO,
  FUERA_GENERAL,
  MAX_MOTIVO,
  PATRONES_DEL_METODO,
  PERMITIDOS_GENERALES,
  REGLAS,
  bloqueFuera,
  bloqueMotivo,
  bloqueTabla,
  filasTabla,
  type Regla
} from './reglas'
import * as main from './worker'

// LA TABLA ES LA UNICA FUENTE DE VERDAD (`reglas.ts`). Aqui no hay una sola lista de comandos escrita
// a mano: las pruebas de las reglas se generan de los datos (una por fila), la estructural comprueba que
// lo que el guardia deniega es exactamente lo que dicen los datos, y el README, el manifiesto y el ajuste
// por defecto se comparan con los datos. Los casos de las rondas anteriores (tabla del brief, variantes
// F1-F3 y de las rondas 4-5) viven ahora como ejemplos o variantes de su fila.

const HOOKS = [
  { event: 'terminal.send', onError: 'deny' },
  { event: 'agent.tool.before', onError: 'deny' }
] as const
const send = (text: string) => ({ terminalId: 't1', text, enter: true, inputKind: 'driving' as const })
const tool = (input: unknown) => ({ agent: 'claude', workspaceId: null, tool: 'Bash', input: input as never })

/** Dispara un comando por las dos rutas y devuelve las dos decisiones. */
async function porLasDosRutas(worker: Awaited<ReturnType<typeof mountWorker>>, comando: string) {
  return {
    terminal: await worker.hooks.fire('terminal.send', send(comando)),
    agente: await worker.hooks.fire('agent.tool.before', tool({ command: comando }))
  }
}

// ---------------------------------------------------------------- una prueba POR FILA, generada

for (const regla of REGLAS) {
  test(`fila ${regla.id}: lo que deniega y lo que no, por terminal.send y agent.tool.before, con su motivo`, async () => {
    const worker = await mountWorker(main, { hooks: HOOKS })
    const denegar = [...regla.patrones, ...regla.ejemplosDenegar, ...regla.variantes.denegar]
    const permitir = [...regla.ejemplosPermitir, ...regla.ejemplosFuera, ...regla.variantes.permitir]
    assert.ok(regla.ejemplosDenegar.length > 0 && regla.ejemplosPermitir.length > 0, `${regla.id}: faltan ejemplos`)
    for (const comando of denegar) {
      const { terminal, agente } = await porLasDosRutas(worker, comando)
      for (const [ruta, d] of [['terminal.send', terminal], ['agent.tool.before', agente]] as const) {
        assert.equal(d.kind, 'deny', `${ruta}: debe denegar ${JSON.stringify(comando)}`)
        // El motivo es el de ESTA fila (lleva su id), no el de otra.
        if (d.kind === 'deny') assert.equal(d.reason, regla.motivo, `${ruta}: motivo de otra fila para ${JSON.stringify(comando)}`)
      }
      assert.equal(reglaQueDeniega(comando)?.id, regla.id, `la fila que deniega ${JSON.stringify(comando)}`)
    }
    for (const comando of permitir) {
      const { terminal, agente } = await porLasDosRutas(worker, comando)
      assert.equal(terminal.kind, 'continue', `terminal.send: debe pasar ${JSON.stringify(comando)}`)
      assert.equal(agente.kind, 'continue', `agent.tool.before: debe pasar ${JSON.stringify(comando)}`)
    }
    await worker.deactivate()
  })
}

test('lo que ninguna fila describe pasa por las dos rutas (permitidos generales y fuera de contrato)', async () => {
  const worker = await mountWorker(main, { hooks: HOOKS })
  for (const comando of [...PERMITIDOS_GENERALES, ...FUERA_GENERAL.map((f) => f.ejemplo)]) {
    const { terminal, agente } = await porLasDosRutas(worker, comando)
    assert.equal(terminal.kind, 'continue', `terminal.send: debe pasar ${JSON.stringify(comando)}`)
    assert.equal(agente.kind, 'continue', `agent.tool.before: debe pasar ${JSON.stringify(comando)}`)
  }
  await worker.deactivate()
})

test('el contenido de una herramienta que no ejecuta (Write, Edit) no se examina', async () => {
  const worker = await mountWorker(main, { hooks: HOOKS })
  const r = await worker.hooks.fire(
    'agent.tool.before',
    tool({ file_path: 'README.md', content: 'rm -rf build\ngit push -f' })
  )
  assert.equal(r.kind, 'continue')
  await worker.deactivate()
})

test('el motivo dice por que se denego y que hacer en su lugar', async () => {
  const worker = await mountWorker(main, { hooks: HOOKS })
  const r = await worker.hooks.fire('terminal.send', send('git reset --hard'))
  assert.equal(r.kind, 'deny')
  if (r.kind === 'deny') {
    assert.equal(r.reason, REGLAS.find((x) => x.id === 'git-reset-hard')!.motivo)
    assert.match(r.reason, /^Kaizen \[git-reset-hard\]: se denego `git reset --hard` porque esa forma esta en la lista de comandos prohibidos del metodo Kaizen/)
    assert.match(r.reason, /En su lugar, .*git restore/)
  }
  await worker.deactivate()
})

test('el ajuste anade patrones locales y nunca quita los del metodo', async () => {
  const host = mockHost({
    capabilities: ['settings:own'],
    settings: { patronesProhibidos: 'rm -rf\n# comentario\n\nkubectl delete\n' }
  })
  const worker = await mountWorker(main, { host, hooks: HOOKS })
  await new Promise((r) => setTimeout(r, 50)) // el ajuste se lee al activar, fuera del hook
  assert.equal((await worker.hooks.fire('terminal.send', send('kubectl DELETE pod x'))).kind, 'deny')
  assert.equal((await worker.hooks.fire('terminal.send', send('rm -rf x'))).kind, 'deny')
  assert.equal((await worker.hooks.fire('terminal.send', send('echo "dir"'))).kind, 'continue')
  await worker.deactivate()
})

test('con el ajuste vacio manda la lista del metodo', async () => {
  const host = mockHost({ capabilities: ['settings:own'], settings: { patronesProhibidos: '' } })
  const worker = await mountWorker(main, { host, hooks: HOOKS })
  assert.equal((await worker.hooks.fire('terminal.send', send('git push -f'))).kind, 'deny')
  await worker.deactivate()
})

test('sin acceso al ajuste el guardia sigue denegando', async () => {
  const host = mockHost({ capabilities: [] })
  const worker = await mountWorker(main, { host, hooks: HOOKS })
  assert.equal((await worker.hooks.fire('terminal.send', send('rm -rf x'))).kind, 'deny')
  await worker.deactivate()
})

const COMANDOS = ['kaizen.activarCiclo', 'kaizen.estadoCiclo']
const CAPS = ['workspace:read', 'automation:read', 'automation:write', 'settings:own', 'notifications:show']
const AUTO = {
  id: 'a0',
  name: 'Kaizen · Ciclo de Gobierno semanal',
  agent: 'antigravity',
  prompt: 'p',
  promptTruncated: false,
  projectId: 'p1',
  hostId: 'local',
  workspaceId: null,
  workspaceMode: 'new-per-run',
  schedule: '0 8 * * 1',
  timezone: 'America/Bogota',
  enabled: true,
  nextRunAt: null,
  lastRunAt: null,
  createdByThisPlugin: true
}
const PROYECTO = { id: 'p1', name: 'kaizen-org', kind: 'git', hostId: 'local', path: '/x' }

test('activar el ciclo crea la automatizacion con los parametros del metodo', async () => {
  const host = mockHost({
    capabilities: CAPS,
    results: {
      'automation.list': { automations: [], truncated: false },
      'project.list': { projects: [PROYECTO], truncated: false },
      'automation.create': { automationId: 'a1' }
    }
  })
  const worker = await mountWorker(main, { host, commands: COMANDOS })
  const salida = await worker.command('kaizen.activarCiclo')
  const llamadas = host.callsOf('automation.create')
  assert.equal(llamadas.length, 1, String(salida))
  const p = llamadas[0] as Record<string, unknown>
  assert.equal(p.agent, 'antigravity')
  assert.equal(p.schedule, '0 8 * * 1')
  assert.equal(p.timezone, 'America/Bogota')
  assert.equal(p.projectId, 'p1')
  assert.equal(p.workspaceId, undefined)
  assert.equal(p.creationKey, 'kaizen-method:ciclo-semanal:v1')
  await worker.deactivate()
})

test('activar el ciclo es idempotente: si ya existe, no crea un duplicado', async () => {
  const host = mockHost({
    capabilities: CAPS,
    results: {
      'automation.list': {
        automations: [AUTO],
        truncated: false
      },
      'project.list': { projects: [PROYECTO], truncated: false }
    }
  })
  const worker = await mountWorker(main, { host, commands: COMANDOS })
  const salida = await worker.command('kaizen.activarCiclo')
  assert.equal(host.callsOf('automation.create').length, 0)
  assert.match(String(salida), /ya existe/)
  await worker.deactivate()
})

test('el estado del ciclo muestra nombre, proxima y ultima corrida', async () => {
  const host = mockHost({
    capabilities: CAPS,
    results: {
      'automation.list': {
        automations: [{ ...AUTO, nextRunAt: 1797343800000 }],
        truncated: false
      }
    }
  })
  const worker = await mountWorker(main, { host, commands: COMANDOS })
  const salida = String(await worker.command('kaizen.estadoCiclo'))
  assert.match(salida, /Kaizen · Ciclo de Gobierno semanal \(activa\): proxima .*; ultima nunca/)
  assert.equal(host.callsOf('notifications.show').length, 1)
  await worker.deactivate()
})

test('el rechazo de un push forzado explica la regla de la rama base y ofrece alternativa', async () => {
  const worker = await mountWorker(main, { hooks: HOOKS })
  const r = await worker.hooks.fire('terminal.send', send('git push --force-with-lease origin main'))
  assert.equal(r.kind, 'deny')
  if (r.kind === 'deny') {
    assert.match(r.reason, /prohibe forzar la rama base/)
    assert.match(r.reason, /no sabe cual es la base: por eso niega esas opciones en cualquier rama/)
    assert.ok(!/todo push forzado/.test(r.reason), 'el motivo no promete mas que las opciones de la fila')
    assert.match(r.reason, /En su lugar, usa un `git push` normal.*git merge --ff-only/)
  }
  await worker.deactivate()
})

test('activar con la lista truncada no crea nada y lo avisa', async () => {
  const host = mockHost({
    capabilities: CAPS,
    results: {
      'automation.list': { automations: [], truncated: true },
      'project.list': { projects: [PROYECTO], truncated: false }
    }
  })
  const worker = await mountWorker(main, { host, commands: COMANDOS })
  const salida = String(await worker.command('kaizen.activarCiclo'))
  assert.equal(host.callsOf('automation.create').length, 0)
  assert.match(salida, /truncada/)
  assert.equal(host.callsOf('notifications.show').length, 1)
  await worker.deactivate()
})

test('el estado avisa cuando la lista viene truncada', async () => {
  const host = mockHost({
    capabilities: CAPS,
    results: { 'automation.list': { automations: [AUTO], truncated: true } }
  })
  const worker = await mountWorker(main, { host, commands: COMANDOS })
  assert.match(String(await worker.command('kaizen.estadoCiclo')), /truncada/)
  await worker.deactivate()
})

// F5 (entrega): el rechazo debe llegar al agente como una instruccion, no solo como un `deny`.
// `entregar` simula el callback del agente: recibe lo mismo que Orca le pasa (el motivo del deniego).
function entregar(decision: { kind: string; reason?: string }): string {
  assert.equal(decision.kind, 'deny')
  const recibido = decision.reason
  assert.equal(typeof recibido, 'string')
  return recibido as string
}

test('el rechazo se entrega al agente con el porque, la alternativa y la orden de no esperar', async () => {
  const worker = await mountWorker(main, { hooks: HOOKS })
  for (const comando of PROHIBIDOS_PARA_ENTREGA) {
    for (const decision of [
      await worker.hooks.fire('terminal.send', send(comando)),
      await worker.hooks.fire('agent.tool.before', tool({ command: comando }))
    ]) {
      const motivo = entregar(decision)
      assert.match(motivo, /se denego `.+` porque /, comando)
      assert.match(motivo, /En su lugar, /, comando)
      assert.match(motivo, /No reintentes ni esperes aprobacion de una persona/, comando)
      // Orca rechaza un motivo de mas de 500 caracteres (el agente veria solo un fallo opaco).
      assert.ok(motivo.length <= 480, `${motivo.length} caracteres: ${comando}`)
    }
  }
  await worker.deactivate()
})

// Un ejemplo denegado de cada fila, mas todos los demas ejemplos de la tabla.
const PROHIBIDOS_PARA_ENTREGA = REGLAS.flatMap((r) => [...r.ejemplosDenegar])

test('el motivo de la ruta del agente es identico al del terminal', async () => {
  const worker = await mountWorker(main, { hooks: HOOKS })
  const a = entregar(await worker.hooks.fire('terminal.send', send('git push -f')))
  const b = entregar(await worker.hooks.fire('agent.tool.before', tool({ command: 'git push -f' })))
  assert.equal(a, b)
  await worker.deactivate()
})

// F4: un ciclo importado desactivado se activa de forma explicita.
test('activar un ciclo importado desactivado lo activa y avisa si la lista viene truncada', async () => {
  for (const truncated of [false, true]) {
    const host = mockHost({
      capabilities: CAPS,
      results: {
        'automation.list': { automations: [{ ...AUTO, enabled: false }], truncated },
        'automation.update': { updated: true }
      }
    })
    const worker = await mountWorker(main, { host, commands: COMANDOS })
    const salida = String(await worker.command('kaizen.activarCiclo'))
    const llamadas = host.callsOf('automation.update') as { automationId: string; enabled: boolean }[]
    assert.equal(llamadas.length, 1)
    assert.equal(llamadas[0]!.automationId, 'a0')
    assert.equal(llamadas[0]!.enabled, true)
    assert.equal(host.callsOf('automation.create').length, 0)
    assert.match(salida, /Ciclo activado/)
    assert.equal(/truncada/.test(salida), truncated)
    assert.equal(host.callsOf('notifications.show').length, 2) // antes y despues
    await worker.deactivate()
  }
})

test('si Orca no deja activar el ciclo, lo dice y no finge exito', async () => {
  const host = mockHost({
    capabilities: CAPS,
    results: {
      'automation.list': { automations: [{ ...AUTO, enabled: false }], truncated: false },
      'automation.update': { updated: false, reason: 'cancelled' }
    }
  })
  const worker = await mountWorker(main, { host, commands: COMANDOS })
  const salida = String(await worker.command('kaizen.activarCiclo'))
  assert.match(salida, /No se activo el ciclo \(cancelled\)/)
  await worker.deactivate()
})

test('el ciclo ya activo no se toca y sin truncamiento no hay aviso', async () => {
  const host = mockHost({ capabilities: CAPS, results: { 'automation.list': { automations: [AUTO], truncated: false } } })
  const worker = await mountWorker(main, { host, commands: COMANDOS })
  const salida = String(await worker.command('kaizen.activarCiclo'))
  assert.match(salida, /ya existe y esta activo/)
  assert.equal(/truncada/.test(salida), false)
  assert.equal(host.callsOf('automation.update').length, 0)
  await worker.deactivate()
})

test('un patron local muy largo tampoco produce un motivo que Orca rechace', async () => {
  const largo = 'kubectl delete ' + 'x'.repeat(900)
  const host = mockHost({ capabilities: ['settings:own'], settings: { patronesProhibidos: largo } })
  const worker = await mountWorker(main, { host, hooks: HOOKS })
  await new Promise((r) => setTimeout(r, 50))
  const motivo = entregar(await worker.hooks.fire('terminal.send', send(largo)))
  assert.ok(motivo.length <= 480)
  assert.match(motivo, /^Kaizen \[local\]: se denego /)
  await worker.deactivate()
})


// ---------------------------------------------------------------- estructura: datos == guardia == textos

/** Todo lo que los datos dicen sobre un comando: la fila que debe denegarlo (o ninguna). */
function corpus(reglas: readonly Regla[]): [string, string | undefined][] {
  const casos: [string, string | undefined][] = []
  for (const r of reglas) {
    for (const e of [...r.patrones, ...r.ejemplosDenegar, ...r.variantes.denegar]) casos.push([e, r.id])
    for (const e of [...r.ejemplosPermitir, ...r.ejemplosFuera, ...r.variantes.permitir]) casos.push([e, undefined])
  }
  for (const e of [...PERMITIDOS_GENERALES, ...FUERA_GENERAL.map((f) => f.ejemplo)]) casos.push([e, undefined])
  return casos
}

/**
 * Auditoria completa de una tabla de reglas y de un README: devuelve los fallos (vacio si todo coincide).
 * La prueba la aplica a los datos reales (debe dar vacio) y a datos o READMEs mutados (debe dar fallos).
 */
function auditar(reglas: readonly Regla[], readme: string, fuenteDelGuardia: string): string[] {
  const fallos: string[] = []
  const ids = reglas.map((r) => r.id)
  if (new Set(ids).size !== ids.length) fallos.push('hay ids repetidos')
  conReglas(reglas, () => {
    // El conjunto que el guardia deniega es EXACTAMENTE el de los datos, y cada deniego identifica su fila.
    for (const [comando, esperada] of corpus(reglas)) {
      const real = reglaQueDeniega(comando)?.id
      if (real !== esperada) fallos.push(`${JSON.stringify(comando)}: lo deniega ${real ?? 'nadie'} y los datos dicen ${esperada ?? 'que pasa'}`)
    }
  })
  for (const r of reglas) {
    if (r.ejemplosDenegar.length === 0 || r.ejemplosPermitir.length === 0) fallos.push(`${r.id}: necesita ejemplos de las dos columnas`)
    if (r.motivo.length > MAX_MOTIVO) fallos.push(`${r.id}: el motivo tiene ${r.motivo.length} caracteres (maximo ${MAX_MOTIVO})`)
    if (!r.motivo.startsWith(`Kaizen [${r.id}]: se denego \`${r.nombre}\` porque `)) fallos.push(`${r.id}: el motivo no lleva su id ni su nombre`)
    if (!/ En su lugar, /.test(r.motivo) || !/No reintentes ni esperes aprobacion de una persona/.test(r.motivo)) fallos.push(`${r.id}: al motivo le faltan las tres partes`)
  }
  // El guardia no tiene reglas escritas a mano: ninguna orden ni subcomando de la tabla aparece como literal en su codigo.
  for (const r of reglas) {
    for (const palabra of [r.patron.orden, r.patron.subcomando]) {
      if (palabra !== undefined && new RegExp(`['"\`]${palabra}['"\`]`).test(fuenteDelGuardia)) fallos.push(`guard.ts tiene la orden "${palabra}" escrita a mano`)
    }
  }
  if (/\bcase\s+['"]/.test(fuenteDelGuardia)) fallos.push('guard.ts tiene un switch por texto')
  // Datos == README, fila a fila (patron, ejemplos y nota) y en los bloques de "Que NO bloqueamos" y del motivo.
  for (const linea of filasTabla(reglas)) if (!readme.includes(`${linea}\n`)) fallos.push(`el README no tiene la fila: ${linea.slice(0, 90)}…`)
  if (!readme.includes(bloqueTabla(reglas))) fallos.push('el bloque de la tabla del README no coincide con los datos')
  if (!readme.includes(bloqueFuera(reglas))) fallos.push('el bloque "Que NO bloqueamos" del README no coincide con los datos')
  const ejemplo = reglas.find((r) => r.id === FILA_DEL_EJEMPLO)
  if (ejemplo === undefined || !readme.includes(bloqueMotivo(FILA_DEL_EJEMPLO, reglas))) fallos.push('el motivo de ejemplo del README no es el de su fila')
  return fallos
}

const LEER = (ruta: string): string => readFileSync(new URL(ruta, import.meta.url), 'utf8')
const README = LEER('../README.md')
const GUARD = LEER('./guard.ts')
const MANIFIESTO = JSON.parse(LEER('../orca-plugin.json')) as {
  version: string
  description: string
  contributes: { settings: { key: string; default: string }[] }
}

test('estructura: el conjunto que el guardia deniega es exactamente el de los datos y cada deniego identifica su fila', () => {
  assert.deepEqual(auditar(REGLAS, README, GUARD), [])
})

test('el README, la description del manifiesto y el ajuste por defecto dicen lo mismo que los datos', () => {
  // La tabla del README y "Que NO bloqueamos" son los bloques generados de los datos (comparados arriba).
  assert.match(README, new RegExp(`^# Plugin de Orca · \`kaizen-method\` v${MANIFIESTO.version.replace(/\./g, '\\.')}\\n`), 'version del README distinta de la del manifiesto')
  const ajuste = MANIFIESTO.contributes.settings.find((s) => s.key === 'patronesProhibidos')!
  assert.equal(ajuste.default, PATRONES_DEL_METODO.join('\n'), 'el ajuste por defecto no es la lista de patrones de la tabla')
  for (const p of PATRONES_DEL_METODO) assert.ok(MANIFIESTO.description.includes(p), `la description no enumera ${p}`)
  assert.match(MANIFIESTO.description, /no se bloquea/i)
  assert.match(MANIFIESTO.description, /no un limite de seguridad/)
  assert.ok(!/todo push forzado/i.test(MANIFIESTO.description + README), 'no se promete "todo push forzado"')
  assert.match(README, /refspec con `\+`/, 'el README declara fuera de contrato el refspec con +')
  assert.equal(PATRONES_DEL_METODO.length, 10)
})

test('el contrato declarado fuera se mantiene: lo que el README dice que pasa, pasa', () => {
  const dichas = [...README.matchAll(/```text\n([\s\S]*?)```/g)].flatMap((m) => m[1]!.split('\n').filter((l) => l.trim() !== ''))
  assert.ok(dichas.length >= 10, `solo ${dichas.length} formas declaradas fuera`)
  for (const comando of dichas) assert.equal(reglaQueDeniega(comando), undefined, `${comando} esta declarado fuera de contrato y se deniega`)
})

// Ensayo de mutacion DENTRO de la prueba: la auditoria tiene que FALLAR ante cada mutacion.
test('mutaciones de los datos o del README hacen fallar la auditoria', () => {
  assert.deepEqual(auditar(REGLAS, README, GUARD), [], 'los datos reales deben pasar')
  const fila = (id: string): Regla => REGLAS.find((r) => r.id === id)!
  const sustituir = (id: string, cambio: Partial<Regla>): Regla[] => REGLAS.map((r) => (r.id === id ? { ...r, ...cambio } : r))
  const mutaciones: [string, () => string[]][] = [
    [
      '(a) una regla reutilizada para una forma fuera de la tabla (`git stash drop` con el motivo y el id del reset)',
      () => auditar([...REGLAS, { ...fila('git-reset-hard'), patron: { ...fila('git-reset-hard').patron, subcomando: 'stash', requiere: [] } }], README, GUARD)
    ],
    [
      '(b) un patron mutado: git clean exige `y` en lugar de `x`',
      () => auditar(sustituir('git-clean-fdx', { patron: { ...fila('git-clean-fdx').patron, requiere: [{ letras: 'f', largas: ['--force'] }, { letras: 'd' }, { letras: 'y' }] } }), README, GUARD)
    ],
    [
      '(b2) un patron mutado: rm deja de exigir el recursivo',
      () => auditar(sustituir('rm-rf', { patron: { ...fila('rm-rf').patron, requiere: [{ letras: 'f', largas: ['--force'] }] } }), README, GUARD)
    ],
    [
      '(c) un ejemplo eliminado de los datos',
      () => auditar(sustituir('git-push-forzado', { ejemplosDenegar: fila('git-push-forzado').ejemplosDenegar.slice(1) }), README, GUARD)
    ],
    [
      '(c2) un ejemplo permitido eliminado de los datos',
      () => auditar(sustituir('mkfs', { ejemplosPermitir: [] }), README, GUARD)
    ],
    [
      '(d) una fila del README mutada (un ejemplo cambiado)',
      () => auditar(REGLAS, README.replace('`git clean -fdX`, `git clean -fdxn`', '`git clean -fdX`, `git clean -fdxm`'), GUARD)
    ],
    [
      '(d2) la nota de una fila del README mutada',
      () => auditar(REGLAS, README.replace('`-X` (solo los ignorados) no se deniega.', '`-X` tambien se deniega.'), GUARD)
    ],
    [
      '(d3) un ejemplo declarado fuera de contrato que el guardia deniega',
      () => auditar(sustituir('git-checkout-doble-guion', { ejemplosFuera: ['git checkout -- f'] }), README, GUARD)
    ],
    [
      '(e) una regla escrita a mano en el guardia',
      () => auditar(REGLAS, README, GUARD + "\n  if (nombre === 'git') return R.reset\n")
    ]
  ]
  for (const [nombre, mutar] of mutaciones) assert.ok(mutar().length > 0, `la auditoria no detecto: ${nombre}`)
})

test('todos los motivos caben en lo que Orca acepta y las filas no se repiten', () => {
  for (const r of REGLAS) assert.ok(r.motivo.length <= MAX_MOTIVO, `${r.id}: ${r.motivo.length} caracteres`)
  assert.equal(new Set(REGLAS.map((r) => r.id)).size, REGLAS.length)
})
