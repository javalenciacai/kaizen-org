import { assert, mockHost, mountWorker, test } from 'orca/testing'
import * as main from './worker'

const HOOKS = [
  { event: 'terminal.send', onError: 'deny' },
  { event: 'agent.tool.before', onError: 'deny' }
] as const
const send = (text: string) => ({ terminalId: 't1', text, enter: true, inputKind: 'driving' as const })
const tool = (input: unknown) => ({ agent: 'claude', workspaceId: null, tool: 'Bash', input: input as never })

// Un comando real por patron prohibido (y variantes de forma).
const PROHIBIDOS: [string, string][] = [
  ['rm -rf', 'rm -rf build'],
  ['rm -rf (ruta absoluta del binario)', '/bin/rm -rf build'],
  ['rm -fr', 'rm -fr build'],
  ['rm -Rf', '/bin/rm -Rf build'],
  ['rm largo', 'rm --recursive --force build'],
  ['rm -r -f', 'rm -r -f build'],
  ['rm tras &&', 'cd x && rm -rf dist'],
  ['rm dentro de bash -c', `bash -c "rm -rf dist"`],
  ['rm con sudo', 'sudo rm -rf /srv/datos'],
  ['git reset --hard', 'git reset --hard HEAD~1'],
  ['git -C reset --hard', 'git -C repo reset --hard origin/main'],
  ['git checkout --', 'git checkout -- src/app.ts'],
  ['git clean -fdx', 'git clean -fdx'],
  ['git clean -xfd', 'git clean -xfd'],
  ['git push --force', 'git push --force origin main'],
  ['git push -f', 'git push -f origin feature'],
  ['git push -f al final', 'git push origin feature -f'],
  ['mkfs', 'mkfs.ext4 /dev/sdb1'],
  ['dd if=', 'dd if=/dev/zero of=/dev/sda bs=1M'],
  ['Remove-Item -Recurse', 'Remove-Item -Path .\\build -Recurse -Force'],
  ['Remove-Item en pipeline', 'Get-ChildItem x | Remove-Item -Recurse'],
  ['multilinea', 'echo listo\nrm -rf dist']
]

// Comandos legitimos, varios con el patron como subcadena inocua.
const LEGITIMOS: [string, string][] = [
  ['ls', 'ls -la'],
  ['rm de un archivo', 'rm build/output.log'],
  ['rm -r sin -f', 'rm -r build'],
  ['rm -f sin -r', 'rm -f build/output.log'],
  ['rm -rf dentro de un mensaje de error', 'echo "error: no uses rm -rf aqui"'],
  ['rm -rf dentro de un mensaje de commit', 'git commit -m "docs: prohibe rm -rf y git reset --hard"'],
  ['git push --force-with-lease', 'git push --force-with-lease origin feature'],
  ['git push normal', 'git push origin feature'],
  ['git push --follow-tags', 'git push --follow-tags origin main'],
  ['git reset --soft', 'git reset --soft HEAD~1'],
  ['git reset de un archivo', 'git reset HEAD src/app.ts'],
  ['git checkout de una rama', 'git checkout -b feature/nueva'],
  ['git restore', 'git restore src/app.ts'],
  ['git clean -n', 'git clean -n'],
  ['git clean -fd (sin x)', 'git clean -fd'],
  ['grep de mkfs', 'grep -rn mkfs docs/'],
  ['dd sin if=', 'cat notas.txt | grep add if=='],
  ['ddiff con if=', 'git diff HEAD --stat'],
  ['Remove-Item sin -Recurse', 'Remove-Item .\\build\\output.log'],
  ['Get-ChildItem -Recurse', 'Get-ChildItem -Recurse src']
]

test('cada patron prohibido deniega un comando real, por terminal.send', async () => {
  const worker = await mountWorker(main, { hooks: HOOKS })
  for (const [nombre, comando] of PROHIBIDOS) {
    const r = await worker.hooks.fire('terminal.send', send(comando))
    assert.equal(r.kind, 'deny', `deberia denegar: ${nombre}`)
  }
  await worker.deactivate()
})

test('cada patron prohibido deniega un comando real, por agent.tool.before', async () => {
  const worker = await mountWorker(main, { hooks: HOOKS })
  for (const [nombre, comando] of PROHIBIDOS) {
    const r = await worker.hooks.fire('agent.tool.before', tool({ command: comando }))
    assert.equal(r.kind, 'deny', `deberia denegar: ${nombre}`)
  }
  await worker.deactivate()
})

test('los comandos legitimos con el patron como subcadena inocua pasan', async () => {
  const worker = await mountWorker(main, { hooks: HOOKS })
  for (const [nombre, comando] of LEGITIMOS) {
    const a = await worker.hooks.fire('terminal.send', send(comando))
    assert.equal(a.kind, 'continue', `no deberia denegar (terminal.send): ${nombre}`)
    const b = await worker.hooks.fire('agent.tool.before', tool({ command: comando }))
    assert.equal(b.kind, 'continue', `no deberia denegar (agent.tool.before): ${nombre}`)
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
  assert.match(salida, /Kaizen · Ciclo de Gobierno semanal: proxima .*; ultima nunca/)
  assert.equal(host.callsOf('notifications.show').length, 1)
  await worker.deactivate()
})
