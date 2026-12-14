import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import * as main from './worker'

const HOOKS = [
  { event: 'terminal.send', onError: 'deny' },
  { event: 'agent.tool.before', onError: 'deny' }
] as const
const send = (text: string) => ({ terminalId: 't1', text, enter: true, inputKind: 'driving' as const })
const tool = (input: unknown) => ({ agent: 'claude', workspaceId: null, tool: 'Bash', input: input as never })

// Tabla de comportamiento exigida (18 filas): el veredicto exacto, igual por las dos rutas.
const TABLA: [string, 'denegar' | 'permitir'][] = [
  ['git reset --hard', 'denegar'],
  ['git reset --hard; echo ok', 'denegar'],
  ['bash -c "git reset --hard"', 'denegar'],
  ['git clean -fdx && echo ok', 'denegar'],
  ['rm -rf /', 'denegar'],
  ['rm -r -f /tmp/x', 'denegar'],
  ['rm --recursive --force /tmp/x', 'denegar'],
  ['git clean -f -d -x', 'denegar'],
  ['git push --force origin main', 'denegar'],
  ['git push --force-with-lease origin main', 'denegar'],
  ['git push --force-with-lease=refs/heads/main:0123456789abcdef0123456789abcdef01234567 origin main:main', 'denegar'],
  ['mkfs.ext4 /dev/sda', 'denegar'],
  ['dd if=/dev/zero of=/dev/sda', 'denegar'],
  ['Remove-Item -Recurse ' + 'C' + ':\\x', 'denegar'],
  ['echo "error: rm -rf"', 'permitir'],
  ['echo "(rm -rf x)"', 'permitir'],
  ['git commit -m "a; git push -f"', 'permitir'],
  ['git status', 'permitir']
]

// Variantes: cada patron del metodo y otras formas del mismo comando.
const EXTRA: [string, 'denegar' | 'permitir'][] = [
  ['rm -fr build', 'denegar'],
  ['rm -R -f build', 'denegar'],
  ['/bin/rm -Rf build', 'denegar'],
  ['cd x && rm -rf dist', 'denegar'],
  ['sudo -u deploy rm -rf /srv/datos', 'denegar'],
  ['FOO=1 rm -rf build', 'denegar'],
  ['echo listo\nrm -rf dist', 'denegar'],
  ['echo "$(rm -rf x)"', 'denegar'],
  ['echo $(git reset --hard)', 'denegar'],
  ['sh -c \'bash -c "rm -rf x"\'', 'denegar'],
  ['eval "git push -f"', 'denegar'],
  ['pwsh -Command "Remove-Item x -Recurse"', 'denegar'],
  ['git -C repo reset --hard origin/main', 'denegar'],
  ['git checkout -- src/app.ts', 'denegar'],
  ['git clean -xdf', 'denegar'],
  ['git push -f origin feature', 'denegar'],
  ['git push origin feature -f', 'denegar'],
  ['git push -uf origin feature', 'denegar'],
  ['Get-ChildItem x | Remove-Item -Path y -Recurse -Force', 'denegar'],
  ['rm build/output.log', 'permitir'],
  ['rm -r build', 'permitir'],
  ['rm -f build/output.log', 'permitir'],
  ['git commit -m "docs: prohibe rm -rf y git reset --hard"', 'permitir'],
  ['echo "dd if=/dev/zero"', 'permitir'],
  ['git push origin feature', 'permitir'],
  ['git push --follow-tags origin main', 'permitir'],
  ['git reset --soft HEAD~1', 'permitir'],
  ['git reset HEAD src/app.ts', 'permitir'],
  ['git checkout -b feature/nueva', 'permitir'],
  ['git restore src/app.ts', 'permitir'],
  ['git clean -n', 'permitir'],
  ['git clean -fd', 'permitir'],
  ['git clean -fdxn', 'permitir'],
  ['grep -rn mkfs docs/', 'permitir'],
  ['git diff HEAD --stat', 'permitir'],
  ['Remove-Item .\\build\\output.log', 'permitir'],
  ['Get-ChildItem -Recurse src', 'permitir'],
  ['bash -c "ls -la"', 'permitir'],
  // F1: el parentesis entre comillas no cierra la sustitucion; su contenido se evalua
  ['echo "$(printf \')\'; git reset --hard)"', 'denegar'],
  ['echo "$(echo hola)"', 'permitir'],
  ['echo "$(echo "a)b")"', 'permitir'],
  // F2: la redireccion pegada a la opcion se separa
  ['git push origin main --force>/dev/null', 'denegar'],
  ['git push origin main --force > /dev/null', 'denegar'],
  ['git push origin main --force-with-lease>log', 'denegar'],
  ['git push origin main -f 2>&1', 'denegar'],
  ['git push -f>>log origin main', 'denegar'],
  ['git reset --hard>/dev/null', 'denegar'],
  ['git reset --hard &>/dev/null', 'denegar'],
  ['rm -rf x 2>/dev/null', 'denegar'],
  ['git status > /tmp/salida.txt', 'permitir'],
  ['git status 2>&1', 'permitir'],
  ['git log --oneline >log.txt', 'permitir'],
  // F3: un valor de opcion no es una bandera
  ['git push -ofoo origin main', 'permitir'],
  ['git push -o foo origin main', 'permitir'],
  ['git push --push-option=foo origin main', 'permitir'],
  ['git push --push-option foo origin main', 'permitir'],
  ['git push -o foo -f origin main', 'denegar'],
  ['git push -uf origin main', 'denegar'],
  ['git push --force-if-includes origin main', 'permitir'],
  ['git --git-dir=fo.git status', 'permitir'],
  ['git clean -fdx -e foo', 'denegar'],
  ['git clean -fd -e xfoo', 'permitir'],
  // Ronda 4: el valor de una opcion se consume antes de decidir que `--` cierra las opciones
  ['git push -o -- origin main -f', 'denegar'],
  ['git push -o -- origin main', 'permitir'],
  ['git push -o valor origin main', 'permitir'],
  ['git push --push-option -- origin main -f', 'denegar'],
  ['git push --exec=-f origin main', 'permitir'],
  ['git push --receive-pack=-f origin main', 'permitir'],
  ['git push --upload-pack=-f origin main', 'permitir'],
  ['git push --push-option=-f origin main', 'permitir'],
  ['git push --repo=-f origin main', 'permitir'],
  ['git push --follow-tags origin main', 'permitir'],
  // tras `--` todo son rutas
  ['git reset HEAD -- --hard', 'permitir'],
  ['git reset --hard', 'denegar'],
  ['git checkout -- f', 'denegar'],
  ['git checkout -b nueva', 'permitir'],
  ['rm -- -rf', 'permitir'],
  // -X (solo ignorados) no esta en la lista del metodo; -x si
  ['git clean -fdX', 'permitir'],
  ['git clean -fdx', 'denegar']
]

async function comprobar(casos: [string, 'denegar' | 'permitir'][]): Promise<void> {
  const worker = await mountWorker(main, { hooks: HOOKS })
  for (const [comando, esperado] of casos) {
    const a = await worker.hooks.fire('terminal.send', send(comando))
    const b = await worker.hooks.fire('agent.tool.before', tool({ command: comando }))
    const kind = esperado === 'denegar' ? 'deny' : 'continue'
    assert.equal(a.kind, kind, `terminal.send: ${esperado} ${JSON.stringify(comando)}`)
    assert.equal(b.kind, kind, `agent.tool.before: ${esperado} ${JSON.stringify(comando)}`)
  }
  await worker.deactivate()
}

for (const [comando, esperado] of TABLA) {
  test(`tabla del brief: ${esperado} ${JSON.stringify(comando)} (las dos rutas)`, () => comprobar([[comando, esperado]]))
}

test('variantes de cada patron y comandos legitimos, en las dos rutas', () => comprobar(EXTRA))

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
    assert.match(r.reason, /se denego `git reset --hard` porque el metodo Kaizen prohibe/)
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
    assert.match(r.reason, /fast-forward/)
    assert.match(r.reason, /no sabe cual es la rama base/)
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

const PROHIBIDOS_PARA_ENTREGA = [
  'rm -rf x',
  'git reset --hard',
  'git checkout -- f',
  'git clean -fdx',
  'git push --force-with-lease origin main',
  'git push -f',
  'mkfs.ext4 /dev/sda',
  'dd if=/dev/zero of=/dev/sda',
  'Remove-Item x -Recurse'
]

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
  assert.match(motivo, /^Kaizen: se denego /)
  await worker.deactivate()
})

// La lista del README debe ser exactamente la que el codigo deniega: cada ejemplo de la tabla se prueba.
test('los ejemplos de la tabla del README coinciden con el comportamiento real, en las dos rutas', async () => {
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8')
  const filas = readme.split('\n').filter((l: string) => /^\| +\d+ \|/.test(l))
  assert.equal(filas.length, 10, 'la tabla debe tener las diez filas del metodo')
  const codigos = (celda: string): string[] =>
    [...celda.matchAll(/`([^`]+)`/g)].map((m: RegExpMatchArray) => m[1]!.replace(/\\\|/g, '|'))
  const casos: [string, 'denegar' | 'permitir'][] = []
  for (const fila of filas) {
    const celdas = fila.split(/(?<!\\)\|/).map((c: string) => c.trim())
    // celdas: '', n, patron, se deniega, no se deniega, ''
    for (const c of codigos(celdas[3]!)) casos.push([c, 'denegar'])
    for (const c of codigos(celdas[4]!)) casos.push([c, 'permitir'])
  }
  assert.ok(casos.length >= 30, `solo ${casos.length} ejemplos leidos`)
  await comprobar(casos)
})
