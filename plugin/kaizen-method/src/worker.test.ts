import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import { REGLAS_DEL_CODIGO, reglaQueDeniega } from './guard'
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
  ['git push -4f origin main', 'denegar'],
  ['git push -6f origin main', 'denegar'],
  ['git push -4 origin main', 'permitir'],
  ['git log -4', 'permitir'],
  ['git log -4 --oneline', 'permitir'],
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
    assert.match(r.reason, /se denego `git reset --hard` porque esa forma esta en la lista de comandos prohibidos del metodo Kaizen/)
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
    assert.match(r.reason, /no se fuerza la rama base/)
    assert.match(r.reason, /no sabe cual es la base y niega todo push forzado/)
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

// El README es el CONTRATO: la tabla de "Que bloqueamos" lista las formas que se bloquean y nada mas.
// Esta prueba lo comprueba en las dos columnas, por las dos rutas, y que el conjunto de reglas del codigo
// sea EXACTAMENTE el de las filas de la tabla (ni una mas ni una menos).
type Fila = { patron: string; denegar: string[]; permitir: string[] }

function leerContrato(): { filas: Fila[]; fueraDeContrato: string[] } {
  const readme = readFileSync(new URL('../README.md', import.meta.url), 'utf8')
  const codigos = (celda: string): string[] =>
    [...celda.matchAll(/`([^`]+)`/g)].map((m: RegExpMatchArray) => m[1]!.replace(/\\\|/g, '|'))
  const filas: Fila[] = readme
    .split('\n')
    .filter((l: string) => /^\| +\d+ \|/.test(l))
    .map((fila: string) => {
      const c = fila.split(/(?<!\\)\|/).map((x: string) => x.trim()) // '', n, patron, deniega, permite, ''
      return { patron: codigos(c[2]!)[0]!, denegar: codigos(c[3]!), permitir: codigos(c[4]!) }
    })
  const seccion = readme.split('### Qué NO bloqueamos')[1]!.split('\n### ')[0]!
  const bloque = /```text\n([\s\S]*?)```/.exec(seccion)![1]!
  return { filas, fueraDeContrato: bloque.split('\n').filter((l: string) => l.trim() !== '') }
}

// Regla del codigo que corresponde a cada patron de la tabla.
const REGLA_DE_PATRON: Record<string, string> = {
  'rm -rf': 'rm -rf',
  'rm -fr': 'rm -rf',
  'git reset --hard': 'git reset --hard',
  'git checkout --': 'git checkout --',
  'git clean -fdx': 'git clean -fdx',
  'git push --force': 'git push --force / -f',
  'git push -f': 'git push --force / -f',
  mkfs: 'mkfs',
  'dd if=': 'dd if=',
  'Remove-Item -Recurse': 'Remove-Item -Recurse'
}

// Contrato esperado: el README debe listar exactamente estas formas (quitar o cambiar un ejemplo falla).
const CONTRATO_ESPERADO: Fila[] = [
  { patron: "rm -rf", denegar: ["rm -rf /", "rm -r -f x", "rm -R -f x", "rm --recursive --force x", "sudo rm -rf x", "bash -c \"rm -rf x\""], permitir: ["rm x", "rm -r x", "rm -f x", "echo \"(rm -rf x)\""] },
  { patron: "rm -fr", denegar: ["rm -fr build"], permitir: ["rm -f x"] },
  { patron: "git reset --hard", denegar: ["git reset --hard; echo ok", "git -C repo reset --hard", "bash -c \"git reset --hard\""], permitir: ["git reset --soft HEAD~1", "git reset HEAD f", "git reset HEAD -- --hard"] },
  { patron: "git checkout --", denegar: ["git checkout -- src/app.ts"], permitir: ["git checkout -b rama", "git restore f"] },
  { patron: "git clean -fdx", denegar: ["git clean -fdx", "git clean -xdf", "git clean -f -d -x"], permitir: ["git clean -n", "git clean -fd", "git clean -fdX", "git clean -fdxn"] },
  { patron: "git push --force", denegar: ["git push --force origin main", "git push --force-with-lease origin main", "git push --force-with-lease=<ref>:<sha> origin main:main"], permitir: ["git push origin rama", "git push --follow-tags", "git push -o -- origin main"] },
  { patron: "git push -f", denegar: ["git push -f origin rama", "git push origin rama -f", "git push -uf origin rama", "git push -4f origin rama", "git push -6f origin rama", "git push -o -- origin main -f"], permitir: ["git push origin rama", "git push -ofoo origin rama", "git log -4", "git log -4 --oneline"] },
  { patron: "mkfs", denegar: ["mkfs.ext4 /dev/sda", "mkfs /dev/sdb1"], permitir: ["grep -rn mkfs docs/"] },
  { patron: "dd if=", denegar: ["dd if=/dev/zero of=/dev/sda"], permitir: ["echo \"dd if=/dev/zero\"", "git diff HEAD --stat"] },
  { patron: "Remove-Item -Recurse", denegar: ["Remove-Item -Recurse .\\x", "Get-ChildItem | Remove-Item -Path x -Recurse -Force"], permitir: ["Remove-Item x", "Get-ChildItem -Recurse"] },
]

function comprobarContrato(contrato: { filas: Fila[]; fueraDeContrato: string[] }): string[] {
  const fallos: string[] = []
  const { filas, fueraDeContrato } = contrato
  if (filas.length !== 10) fallos.push(`la tabla debe tener 10 filas y tiene ${filas.length}`)
  if (JSON.stringify(filas) !== JSON.stringify(CONTRATO_ESPERADO)) fallos.push('la tabla del README no coincide con el contrato esperado de la prueba')
  // Columna Patron: cada patron se deniega tal cual, con la regla de su fila, y es uno de los diez del metodo.
  for (const f of filas) {
    const regla = REGLA_DE_PATRON[f.patron]
    if (regla === undefined) fallos.push(`patron desconocido en la tabla: ${f.patron}`)
    else if (reglaQueDeniega(f.patron) !== regla) fallos.push(`el patron "${f.patron}" no se deniega con la regla "${regla}"`)
    if (f.denegar.length === 0 || f.permitir.length === 0) fallos.push(`la fila "${f.patron}" necesita ejemplos de las dos columnas`)
    // Columnas de ejemplos: cada ejemplo se comporta como dice y su regla es la de la fila.
    for (const e of f.denegar) {
      const id = reglaQueDeniega(e)
      if (id === undefined) fallos.push(`"${e}" (fila "${f.patron}") deberia denegarse y pasa`)
      else if (REGLA_DE_PATRON[f.patron] !== undefined && id !== REGLA_DE_PATRON[f.patron]) fallos.push(`"${e}" lo deniega otra regla (${id}), no la de la fila "${f.patron}"`)
    }
    for (const e of f.permitir) if (reglaQueDeniega(e) !== undefined) fallos.push(`"${e}" (fila "${f.patron}") deberia pasar y se deniega`)
  }
  // Conjunto exacto: las reglas del codigo son exactamente las de las filas (ni una mas, ni una menos).
  const delCodigo = [...new Set(REGLAS_DEL_CODIGO)].sort().join(' | ')
  const delaTabla = [...new Set(filas.map((f) => REGLA_DE_PATRON[f.patron]))].filter((x) => x !== undefined).sort().join(' | ')
  if (delCodigo !== delaTabla) fallos.push(`reglas del codigo [${delCodigo}] distintas de las de la tabla [${delaTabla}]`)
  // Fuera de contrato: lo que el README dice que pasa, pasa.
  if (fueraDeContrato.length < 8) fallos.push('la seccion "Que NO bloqueamos" perdio ejemplos')
  for (const e of fueraDeContrato) if (reglaQueDeniega(e) !== undefined) fallos.push(`"${e}" esta declarado fuera de contrato y se deniega`)
  return fallos
}

test('el README es el contrato: la tabla coincide con el codigo, en las dos columnas y en el conjunto de reglas', () => {
  const contrato = leerContrato()
  assert.deepEqual(comprobarContrato(contrato), [])
})

test('los ejemplos de la tabla del README se comportan igual por terminal.send y agent.tool.before', async () => {
  const { filas, fueraDeContrato } = leerContrato()
  const casos: [string, 'denegar' | 'permitir'][] = []
  for (const f of filas) {
    casos.push([f.patron, 'denegar'])
    for (const e of f.denegar) casos.push([e, 'denegar'])
    for (const e of f.permitir) casos.push([e, 'permitir'])
  }
  for (const e of fueraDeContrato) casos.push([e, 'permitir'])
  assert.ok(casos.length >= 50, `solo ${casos.length} casos leidos`)
  await comprobar(casos)
})

// Ensayo de mutacion: la prueba del contrato tiene que FALLAR ante cada mutacion.
test('mutaciones del README o del codigo hacen fallar la prueba del contrato', () => {
  const base = leerContrato()
  const clon = (): { filas: Fila[]; fueraDeContrato: string[] } => JSON.parse(JSON.stringify(base))
  const fila = (c: { filas: Fila[] }, patron: string): Fila => c.filas.find((f) => f.patron === patron)!
  assert.deepEqual(comprobarContrato(base), [], 'el contrato real debe pasar')
  const mutaciones: [string, (c: { filas: Fila[]; fueraDeContrato: string[] }) => void][] = [
    ['mutar el patron git clean -fdx por -fdd', (c) => (fila(c, 'git clean -fdx').patron = 'git clean -fdd')],
    ['mutar el patron mkfs por mkfs2', (c) => (fila(c, 'mkfs').patron = 'mkfs2')],
    ['poner un ejemplo denegado en la columna de permitidos', (c) => fila(c, 'rm -rf').permitir.push('rm -rf x')],
    ['poner un ejemplo permitido en la columna de denegados', (c) => fila(c, 'git push -f').denegar.push('git log -4')],
    ['quitar todos los ejemplos denegados de una fila', (c) => (fila(c, 'mkfs').denegar = [])],
    ['quitar una fila de la tabla (la tabla promete menos que el codigo)', (c) => c.filas.splice(c.filas.findIndex((f) => f.patron === 'dd if='), 1)],
    ['anadir un ejemplo fuera de contrato que el codigo deniega', (c) => c.fueraDeContrato.push('git push -f origin main')]
  ]
  for (const [nombre, mutar] of mutaciones) {
    const c = clon()
    mutar(c)
    assert.ok(comprobarContrato(c).length > 0, `la prueba no detecto: ${nombre}`)
  }
  // Una regla de mas en el codigo (no esta en la tabla) tambien se detecta.
  const conExtra = (): string[] => {
    const original = REGLAS_DEL_CODIGO as string[]
    original.push('git stash drop')
    try {
      return comprobarContrato(clon())
    } finally {
      original.pop()
    }
  }
  assert.ok(conExtra().length > 0, 'la prueba no detecto una regla extra del codigo')
})
