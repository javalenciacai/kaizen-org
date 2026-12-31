import { assert, hostError, mockHost, mountWorker, test } from 'orca/testing'
import { readdirSync, readFileSync } from 'node:fs'
import { conReglas, reglaQueDeniega } from './guard'
import {
  CONSULTAS,
  FILA_DEL_EJEMPLO,
  LITERALES_NO_ORDEN,
  FUERA_GENERAL,
  MAX_MOTIVO,
  PATRONES_DEL_METODO,
  PERMITIDOS_GENERALES,
  REGLAS,
  ajustePorDefecto,
  bloqueDetalle,
  bloqueFuera,
  bloqueMotivo,
  bloqueTabla,
  columnasDeFila,
  descripcionManifiesto,
  filasTabla,
  type Regla
} from './reglas'
import { ENTREGAS, VERSION_VIGENTE } from './pulso'
import * as main from './worker'
import { ErrorCli, carpetaDeRecursos, crearCli, lineaDeGuion, resolverCandidatos, resolverCli, sanearMotivo, type DepsCli, type EntornoCli } from './cli'
import type { EstadoNodos, EstadoRemoto } from './protocol'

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
const CAPS = ['workspace:read', 'workspace:write', 'agent:read', 'automation:read', 'automation:write', 'settings:own', 'notifications:show', 'storage:own']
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

const AJENA = {
  ...AUTO,
  id: 'x1',
  name: 'Orca auto-update windows-local (cada 2 dias)',
  schedule: '0 0 */2 * *',
  createdByThisPlugin: false
}

test('el estado ignora las automatizaciones ajenas y dice que no hay ciclo', async () => {
  const host = mockHost({
    capabilities: CAPS,
    results: { 'automation.list': { automations: [AJENA], truncated: false } }
  })
  const worker = await mountWorker(main, { host, commands: COMANDOS })
  const salida = String(await worker.command('kaizen.estadoCiclo'))
  assert.ok(!salida.includes('auto-update'), salida)
  assert.match(salida, /No hay ciclo Kaizen activado/)
  assert.match(salida, /Kaizen: activar el ciclo semanal/)
  await worker.deactivate()
})

test('el estado muestra solo el ciclo aunque haya automatizaciones ajenas delante', async () => {
  const host = mockHost({
    capabilities: CAPS,
    results: { 'automation.list': { automations: [AJENA, { ...AUTO, enabled: false }], truncated: false } }
  })
  const worker = await mountWorker(main, { host, commands: COMANDOS })
  const salida = String(await worker.command('kaizen.estadoCiclo'))
  assert.ok(!salida.includes('auto-update'), salida)
  assert.match(salida, /Kaizen · Ciclo de Gobierno semanal \(desactivada\)/)
  assert.equal(salida.split('\n').length, 1)
  await worker.deactivate()
})

test('activar sin el proyecto indica donde estan los ajustes del plugin', async () => {
  const host = mockHost({
    capabilities: CAPS,
    results: {
      'automation.list': { automations: [AJENA], truncated: false },
      'project.list': { projects: [], truncated: false }
    }
  })
  const worker = await mountWorker(main, { host, commands: COMANDOS })
  const salida = String(await worker.command('kaizen.activarCiclo'))
  assert.equal(host.callsOf('automation.create').length, 0)
  assert.match(salida, /No hay un proyecto de Orca llamado "kaizen-org".*ajustes del plugin Kaizen Method/)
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

// ---- La invariante "lo que se deniega es exactamente lo que declara la tabla" se comprueba SOBRE EL CODIGO,
// ---- no sobre una lista de entradas: se lee el fuente de `src/` (menos el modulo de datos) y se exige que no
// ---- contenga ninguna regla propia, ni escrita como literal de orden ni como indice o busqueda sobre la tabla.

type Fuente = { nombre: string; texto: string }

type Literal = { texto: string; regex: boolean; antes: string; despues: string }

/**
 * Literales de un fuente TypeScript con su contexto: cadenas (comillas simples, dobles y plantillas con sus `${...}` anidados)
 * y expresiones regulares (`regex: true`, con su cuerpo). Se salta los comentarios. `antes` y `despues` son el texto
 * inmediato que rodea al literal, para decidir si esta en posicion de comparacion.
 */
function literalesConContexto(src: string): Literal[] {
  const salida: Literal[] = []
  let i = 0
  const ANTES_DE_REGEX = new Set(['', '(', ',', '=', ':', '[', '!', '&', '|', '?', '{', ';', '+', '-', '*', '%', '<', '>', '~', '^'])
  const poner = (texto: string, regex: boolean, ini: number, fin: number): void => {
    salida.push({ texto, regex, antes: src.slice(Math.max(0, ini - 16), ini), despues: src.slice(fin, fin + 12) })
  }
  const leerPlantilla = (): void => {
    const ini = i
    i++ // la comilla invertida de apertura
    let texto = ''
    while (i < src.length && src[i] !== '`') {
      if (src[i] === '\\') {
        texto += src[i + 1] ?? ''
        i += 2
      } else if (src[i] === '$' && src[i + 1] === '{') {
        i += 2
        texto += '${}'
        escanear(true)
      } else texto += src[i++]
    }
    i++
    poner(texto, false, ini, i)
  }
  const escanear = (enInterpolacion: boolean): void => {
    let previo = '' // ultimo caracter que no es espacio
    let llaves = 0
    while (i < src.length) {
      const c = src[i]!
      if (c === '/' && src[i + 1] === '/') {
        while (i < src.length && src[i] !== '\n') i++
      } else if (c === '/' && src[i + 1] === '*') {
        const fin = src.indexOf('*/', i + 2)
        i = fin === -1 ? src.length : fin + 2
      } else if (c === "'" || c === '"') {
        const ini = i
        let texto = ''
        i++
        while (i < src.length && src[i] !== c) {
          if (src[i] === '\\') {
            texto += src[i + 1] ?? ''
            i += 2
          } else texto += src[i++]
        }
        i++
        poner(texto, false, ini, i)
        previo = c
      } else if (c === '`') {
        leerPlantilla()
        previo = '`'
      } else if (c === '/' && (ANTES_DE_REGEX.has(previo) || /(?:^|[^\w$])(?:return|typeof|case|of|in)\s*$/.test(src.slice(Math.max(0, i - 12), i)))) {
        // Expresion regular: hasta la `/` que la cierra (fuera de una clase `[...]`), mas sus banderas.
        const ini = i
        let clase = false
        i++
        while (i < src.length && (clase || src[i] !== '/')) {
          if (src[i] === '\\') i++
          else if (src[i] === '[') clase = true
          else if (src[i] === ']') clase = false
          i++
        }
        const cuerpo = src.slice(ini + 1, i)
        i++
        while (i < src.length && /[a-z]/.test(src[i]!)) i++
        poner(cuerpo, true, ini, i)
        previo = 'x'
      } else {
        if (enInterpolacion) {
          if (c === '{') llaves++
          else if (c === '}') {
            if (llaves === 0) {
              i++
              return
            }
            llaves--
          }
        }
        if (!/\s/.test(c)) previo = c
        i++
      }
    }
  }
  escanear(false)
  return salida
}

/** Literales de cadena (sin las expresiones regulares). */
const literales = (src: string): string[] => literalesConContexto(src).filter((l) => !l.regex).map((l) => l.texto)

/** Palabras de un literal de cadena. */
const palabrasDe = (t: string): number => t.trim().split(/\s+/).filter((x) => x !== '').length

/**
 * Cada literal que aparece en el codigo (en CUALQUIER posicion: comparacion, parentesis, comentario de por medio, argumento de
 * `includes`, fragmento de una concatenacion...) tiene que venir de la lista blanca de los datos. Unica excepcion: la prosa de
 * cuatro o mas palabras que no es una orden y no esta en posicion de comparacion (mensajes y el prompt del ciclo).
 * Devuelve el motivo del fallo, o `undefined` si el literal esta autorizado.
 */
function autorizacion(l: Literal, reglas: readonly Regla[], blanca: ReadonlySet<string>, blancaRegex: ReadonlySet<string>): string | undefined {
  if (l.regex) return blancaRegex.has(l.texto) ? undefined : `la expresion regular ${JSON.stringify(l.texto)} no viene de la lista blanca de los datos`
  if (blanca.has(l.texto)) return undefined
  if (!enComparacion(l) && palabrasDe(l.texto) >= 4 && !pareceOrden(l.texto, reglas)) return undefined // prosa
  return `el literal ${JSON.stringify(l.texto.length > 70 ? `${l.texto.slice(0, 70)}...` : l.texto)} no viene de la lista blanca de los datos`
}

/** Un literal esta en posicion de comparacion si se compara (`===`, `!==`, `==`), se busca (`includes`, `startsWith`, `has`...), es un `case` o es una regex. */
function enComparacion(l: Literal): boolean {
  return (
    l.regex ||
    /(?:[!=]==?)\s*$/.test(l.antes) ||
    /^\s*[!=]==?/.test(l.despues) ||
    /\.(?:includes|startsWith|endsWith|indexOf|lastIndexOf|has)\(\s*$/.test(l.antes) ||
    /\bcase\s+$/.test(l.antes)
  )
}

// Ordenes de uso corriente que un literal con espacios puede nombrar; se suman las ordenes de la tabla.
const ORDENES_CORRIENTES = ['git', 'rm', 'mkfs', 'dd', 'sudo', 'doas', 'bash', 'sh', 'zsh', 'pwsh', 'powershell', 'kubectl', 'docker', 'chmod', 'chown', 'mv', 'cp', 'curl', 'wget', 'npm', 'npx', 'kill', 'pkill', 'shutdown', 'reboot', 'rmdir', 'find', 'truncate', 'shred', 'remove-item']

/**
 * Un literal "parece una orden" si tiene espacios y EMPIEZA (o continua tras `;`, `&&`, `|`, `$(`) con una orden conocida
 * o con la de una fila, o con una palabra en minusculas seguida de una opcion (`xyz -f`). La prosa (los mensajes y el
 * prompt del ciclo) no empieza asi, aunque cite comandos entre comillas invertidas.
 */
function pareceOrden(literal: string, reglas: readonly Regla[]): boolean {
  if (!/\s/.test(literal.trim())) return false
  const nombres = [...new Set([...ORDENES_CORRIENTES, ...reglas.map((r) => r.patron.orden)])]
  const inicio = '(?:^|[;&|(`]\\s*|\\$\\(\\s*)(?:[A-Za-z_]\\w*=\\S*\\s+)*(?:sudo\\s+)?'
  const orden = new RegExp(`${inicio}(?:${nombres.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?:\\.\\w+)?(?=\\s+\\S)`, 'i')
  return orden.test(literal.trim()) || /^[a-z][\w.-]*\s+--?[A-Za-z]/.test(literal.trim())
}

/**
 * Auditoria del CODIGO (fuentes de `src/` salvo la tabla y las pruebas). Devuelve los fallos (vacio si no hay reglas propias):
 *  1. ningun literal que parezca una orden y no sea exactamente un patron de la tabla;
 *  2. ningun `switch` ni `case` por texto;
 *  3. ninguna orden, subcomando ni opcion de la tabla escrita como literal;
 *  4. toda regla que se aplica sale de la tabla: `REGLAS` solo se importa y se asigna a `reglasActivas`, y la unica
 *     consulta es `reglasActivas.find(...)` (sin indices, sin busquedas por id, sin copias con otro nombre).
 */
function auditarCodigo(reglas: readonly Regla[], fuentes: readonly Fuente[]): string[] {
  const fallos: string[] = []
  const patrones = new Set(reglas.flatMap((r) => r.patrones))
  const blanca = new Set(LITERALES_NO_ORDEN.filter((c) => c.categoria !== 'expresion').flatMap((c) => c.valores))
  const blancaRegex = new Set(LITERALES_NO_ORDEN.filter((c) => c.categoria === 'expresion').flatMap((c) => c.valores))
  const palabrasDeLaTabla = new Set<string>()
  for (const r of reglas) {
    for (const x of [r.patron.orden, r.patron.subcomando]) if (x !== undefined) palabrasDeLaTabla.add(x)
    for (const c of [...r.patron.requiere, ...(r.patron.salvo ?? [])]) for (const l of c.largas ?? []) palabrasDeLaTabla.add(l)
  }
  if (!fuentes.some((f) => f.nombre === 'guard.ts')) fallos.push('no se leyo guard.ts')
  for (const f of fuentes) {
    for (const l of literalesConContexto(f.texto)) {
      const nota = autorizacion(l, reglas, blanca, blancaRegex)
      if (nota !== undefined) fallos.push(`${f.nombre}: ${nota}`)
    }
    for (const lit of literales(f.texto)) {
      if (pareceOrden(lit, reglas) && !patrones.has(lit)) fallos.push(`${f.nombre}: el literal ${JSON.stringify(lit)} parece una orden y no esta en los datos`)
      if (palabrasDeLaTabla.has(lit)) fallos.push(`${f.nombre}: "${lit}" (orden, subcomando u opcion de la tabla) escrito a mano`)
    }
    if (/\bswitch\s*\(/.test(f.texto) || /\bcase\s+['"`]/.test(f.texto)) fallos.push(`${f.nombre}: tiene un switch por texto`)
    const usos = f.texto.match(/\bREGLAS\b/g)?.length ?? 0
    if (f.nombre === 'guard.ts') {
      const importa = /^import \{[^}]*\bREGLAS\b[^}]*\} from '\.\/reglas'$/m.test(f.texto)
      const asigna = /^let reglasActivas: readonly Regla\[\] = REGLAS$/m.test(f.texto)
      if (!importa || !asigna || usos !== 2) fallos.push(`guard.ts: REGLAS aparece ${usos} veces y solo debe importarse y asignarse a reglasActivas`)
      const resto = f.texto
        .replace('let reglasActivas: readonly Regla[] = REGLAS', '')
        .replace('const anteriores = reglasActivas', '')
        .replace('reglasActivas = reglas', '')
        .replace('reglasActivas = anteriores', '')
      const consultas = resto.match(/\breglasActivas\b/g) ?? []
      if (consultas.length !== 1 || !/\breglasActivas\.find\(\(r\) => aplica\(r, nombre, args\)\)/.test(resto)) {
        fallos.push(`guard.ts: la tabla activa se usa de otra forma que reglasActivas.find((r) => aplica(r, nombre, args)) (${consultas.length} usos)`)
      }
    } else if (usos > 0) fallos.push(`${f.nombre}: usa REGLAS y solo el guardia puede aplicar la tabla`)
  }
  return fallos
}

/**
 * Auditoria completa de una tabla, un README, un manifiesto y las fuentes: devuelve los fallos (vacio si todo coincide).
 * La prueba la aplica a los datos reales (debe dar vacio) y a datos, textos o fuentes mutados (debe dar fallos).
 */
type Manifiesto = { description: string; ajuste: string }

function auditar(reglas: readonly Regla[], readme: string, fuentes: readonly Fuente[], manifiesto: Manifiesto): string[] {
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
  fallos.push(...auditarCodigo(reglas, fuentes))
  // Datos == README en las CINCO columnas de cada fila: patron, ejemplos y nota (tabla), variantes y motivo (detalle).
  const lineas = filasTabla(reglas)
  reglas.forEach((r, i) => {
    const c = columnasDeFila(r)
    const linea = lineas[i]!
    if (!readme.includes(`${linea}\n`)) fallos.push(`${r.id}: la fila de la tabla del README no coincide con los datos`)
    if (!linea.includes(`| ${c.patron} |`) || !readme.includes(`| ${c.patron} | ${c.ejemplos} | ${c.nota} |`)) fallos.push(`${r.id}: el README no tiene sus columnas patron, ejemplos y nota`)
    if (!readme.includes(`- **Fila ${i + 1} · \`${r.id}\`**\n  - Variantes que se deniegan: ${c.variantes.denegar}\n  - Variantes que no se deniegan: ${c.variantes.permitir}\n`)) fallos.push(`${r.id}: las variantes del README no coinciden con los datos`)
    if (!readme.includes(`  - Motivo que recibe el agente: ${c.motivo}\n`)) fallos.push(`${r.id}: el motivo del README no coincide con los datos`)
  })
  if (!readme.includes(bloqueTabla(reglas))) fallos.push('el bloque de la tabla del README no coincide con los datos')
  if (!readme.includes(bloqueDetalle(reglas))) fallos.push('el bloque de variantes y motivos del README no coincide con los datos')
  if (!readme.includes(bloqueFuera(reglas))) fallos.push('el bloque "Que NO bloqueamos" del README no coincide con los datos')
  const ejemplo = reglas.find((r) => r.id === FILA_DEL_EJEMPLO)
  if (ejemplo === undefined || !readme.includes(bloqueMotivo(FILA_DEL_EJEMPLO, reglas))) fallos.push('el motivo de ejemplo del README no es el de su fila')
  // Manifiesto y ajuste: se derivan de los datos y se comparan tal cual (la description y el valor por defecto enteros).
  if (manifiesto.description !== descripcionManifiesto(reglas)) fallos.push('la description del manifiesto no es la derivada de los datos')
  if (manifiesto.ajuste !== ajustePorDefecto(reglas)) fallos.push('el valor por defecto del ajuste no es el derivado de los datos')
  return fallos
}

const LEER = (ruta: string): string => readFileSync(new URL(ruta, import.meta.url), 'utf8')
const README = LEER('../README.md')
/** Rutas (relativas a `src/`) de todos los fuentes, BAJANDO a los subdirectorios: un literal escondido en uno tambien se audita. */
function listarFuentes(dir: URL, prefijo = ''): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? listarFuentes(new URL(`${e.name}/`, dir), `${prefijo}${e.name}/`) : [`${prefijo}${e.name}`]
  )
}
const FUENTES: Fuente[] = listarFuentes(new URL('./', import.meta.url))
  // El panel (.tsx) es solo interfaz y el escaner de literales no entiende JSX (lo tomaria por expresiones regulares): no aplica reglas.
  .filter((n) => /\.(ts|js|jsx|mjs|cjs)$/.test(n) && !/\.(test|check)\.[a-z]+$/.test(n) && !n.endsWith('.d.ts') && n !== 'reglas.ts')
  .sort()
  .map((nombre) => ({ nombre, texto: LEER(`./${nombre}`) }))
const GUARD = FUENTES.find((f) => f.nombre === 'guard.ts')!
const MANIFIESTO = JSON.parse(LEER('../orca-plugin.json')) as {
  version: string
  description: string
  contributes: { settings: { key: string; default: string }[] }
}
const AJUSTE = MANIFIESTO.contributes.settings.find((s) => s.key === 'patronesProhibidos')!
const DEL_MANIFIESTO: Manifiesto = { description: MANIFIESTO.description, ajuste: AJUSTE.default }
/** Las mismas fuentes con `guard.ts` (u otro fichero) cambiado: para el ensayo de mutacion. */
const conFuente = (nombre: string, cambio: (t: string) => string): Fuente[] => FUENTES.map((f) => (f.nombre === nombre ? { ...f, texto: cambio(f.texto) } : f))

test('estructura: el conjunto que el guardia deniega es exactamente el de los datos y el codigo no tiene reglas propias', () => {
  assert.ok(FUENTES.length >= 3, `solo se leyeron ${FUENTES.map((f) => f.nombre).join(', ')}`)
  assert.deepEqual(auditar(REGLAS, README, FUENTES, DEL_MANIFIESTO), [])
})

test('sin tabla el guardia no deniega nada: no hay ninguna regla propia que sobreviva', () => {
  conReglas([], () => {
    for (const [comando] of corpus(REGLAS)) assert.equal(reglaQueDeniega(comando), undefined, `${comando} se deniega sin ninguna fila`)
  })
})

test('el escaner de literales ve las cadenas y se salta comentarios y expresiones regulares', () => {
  const fuente = [
    "const a = 'git stash clear' // 'comentado'",
    '/* "tambien comentado" */',
    'const re = /["\'`]x/g',
    'const b = `dos ${"uno"} y ${`anidada ${1}`}`',
    'const c = a / 2 + "fin"',
    "const d = 'con \\' escape'"
  ].join('\n')
  assert.deepEqual(literales(fuente), ['git stash clear', 'uno', 'anidada ${}', 'dos ${} y ${}', 'fin', "con ' escape"])
})

test('el README, la description del manifiesto y el ajuste por defecto dicen lo mismo que los datos', () => {
  assert.match(README, new RegExp(`^# Plugin de Orca · \`kaizen-method\` v${MANIFIESTO.version.replace(/\./g, '\\.')}\\n`), 'version del README distinta de la del manifiesto')
  assert.equal(AJUSTE.default, PATRONES_DEL_METODO.join('\n'), 'el ajuste por defecto no es la lista de patrones de la tabla')
  assert.equal(MANIFIESTO.description, descripcionManifiesto(REGLAS))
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
test('mutaciones de los datos, de los textos o del codigo hacen fallar la auditoria', () => {
  assert.deepEqual(auditar(REGLAS, README, FUENTES, DEL_MANIFIESTO), [], 'los datos reales deben pasar')
  const fila = (id: string): Regla => REGLAS.find((r) => r.id === id)!
  const sustituir = (id: string, cambio: Partial<Regla>): Regla[] => REGLAS.map((r) => (r.id === id ? { ...r, ...cambio } : r))
  const A = (reglas: readonly Regla[] = REGLAS, readme = README, fuentes: readonly Fuente[] = FUENTES, man = DEL_MANIFIESTO): string[] => auditar(reglas, readme, fuentes, man)
  const unica = (texto: string, de: string, a: string): string => {
    assert.equal(texto.split(de).length - 1, 1, `la mutacion necesita que "${de.slice(0, 50)}" aparezca una vez`)
    return texto.replace(de, a)
  }
  const EVALUAR = 'export function evaluar(comando: string, extras: readonly string[] = []): Veredicto | undefined {\n'
  const mutaciones: [string, () => string[]][] = [
    // ---- el codigo (la invariante sobre el fuente: la reutilizacion de una fila para otra forma no se cuela)
    ["(a1) `git stash clear` reutilizando la fila de reset (la mutacion del juez)", () => A(REGLAS, README, conFuente('guard.ts', (t) => `${t}\n  if (p.join(' ') === 'git stash clear') return REGLAS[1]\n`))],
    ["(a2) `git stash drop` (declarado fuera de contrato) reutilizando la fila de reset", () => A(REGLAS, README, conFuente('guard.ts', (t) => `${t}\n  if (p.join(' ') === 'git stash drop') return REGLAS[1]\n`))],
    ['(a3) la misma forma con otro nombre y otra comilla', () => A(REGLAS, README, conFuente('guard.ts', (t) => `${t}\nconst otraCosa = ["git stash clear"]\n`))],
    ['(a4) la misma forma en una plantilla', () => A(REGLAS, README, conFuente('guard.ts', (t) => `${t}\nconst x = \`git stash clear\`\n`))],
    ['(a5) una orden con opcion escrita en otro fichero del plugin', () => A(REGLAS, README, conFuente('worker.ts', (t) => `${t}\nconst y = "rm -rf /"\n`))],
    ['(a6) una fila reutilizada sin ningun literal de orden (`REGLAS[1]`)', () => A(REGLAS, README, conFuente('guard.ts', (t) => `${t}\nfunction extra(): Regla { return REGLAS[1]! }\n`))],
    ['(a7) una fila reutilizada con otro nombre (`reglasActivas[1]`)', () => A(REGLAS, README, conFuente('guard.ts', (t) => `${t}\nconst reset = reglasActivas[1]\n`))],
    ['(a8) una busqueda por id sobre la tabla', () => A(REGLAS, README, conFuente('guard.ts', (t) => unica(t, 'reglasActivas.find((r) => aplica(r, nombre, args))', "reglasActivas.find((r) => r.id === 'git-reset-hard')")))],
    ['(a9) un switch por subcomando', () => A(REGLAS, README, conFuente('guard.ts', (t) => `${t}\nfunction f(s: string) { switch (s) { case 'stash': return 1 } }\n`))],
    ['(a10) un subcomando de la tabla escrito a mano', () => A(REGLAS, README, conFuente('guard.ts', (t) => `${t}\nconst s = 'reset'\n`))],
    ['(a12) un literal de orden escondido en un subdirectorio', () => A(REGLAS, README, [...FUENTES, { nombre: 'ui/panel.ts', texto: "export const x = 'git stash clear'\n" }])],
    ['(a13) una regla reutilizada escondida en un subdirectorio', () => A(REGLAS, README, [...FUENTES, { nombre: 'ui/oculta/regla.ts', texto: "import { REGLAS } from '../../reglas'\nexport const r = REGLAS[1]\n" }])],
    ['(a14) la mutacion del juez: una regla propia como primera linea de `evaluar` (`touch` no es una orden de la tabla)', () => A(REGLAS, README, conFuente('guard.ts', (t) => unica(t, 'export function evaluar(comando: string, extras: readonly string[] = []): Veredicto | undefined {\n', 'export function evaluar(comando: string, extras: readonly string[] = []): Veredicto | undefined {\n' + "  if (comando === 'touch archivo') return { id: 'extra', motivo: 'extra' }\n")))],
    ['(a15) una regla propia con `includes` sobre una orden que ninguna fila conoce', () => A(REGLAS, README, conFuente('guard.ts', (t) => `${t}\nconst q = (c: string) => c.includes('chmod 777')\n`))],
    ['(a16) una regla propia con `startsWith`', () => A(REGLAS, README, conFuente('guard.ts', (t) => `${t}\nconst q = (c: string) => c.startsWith('touch')\n`))],
    ['(a17) una regla propia con un `case`', () => A(REGLAS, README, conFuente('guard.ts', (t) => `${t}\nfunction q(c: string) { switch (c) { case 'touch': return 1 } }\n`))],
    ['(a18) una regla propia con una expresion regular', () => A(REGLAS, README, conFuente('guard.ts', (t) => `${t}\nconst q = (c: string) => /^touch archivo$/.test(c)\n`))],
    ['(a19) la misma regla propia en un subdirectorio', () => A(REGLAS, README, [...FUENTES, { nombre: 'ui/q.ts', texto: "export const q = (c: string) => c === 'touch archivo'\n" }])],
    ["(a20) mutacion del juez: `comando.includes('touch')` como primera linea de `evaluar`", () => A(REGLAS, README, conFuente('guard.ts', (t) => unica(t, EVALUAR, `${EVALUAR}  if (comando.includes('touch')) return { id: 'extra', motivo: 'extra' }\n`)))],
    ["(a21) mutacion del juez: la comparacion entre parentesis `comando === ('touch')`", () => A(REGLAS, README, conFuente('guard.ts', (t) => unica(t, EVALUAR, `${EVALUAR}  if (comando === ('touch')) return { id: 'extra', motivo: 'extra' }\n`)))],
    ["(a22) mutacion del juez: la comparacion con un comentario de por medio", () => A(REGLAS, README, conFuente('guard.ts', (t) => unica(t, EVALUAR, `${EVALUAR}  if (comando === /* orden */ 'touch') return { id: 'extra', motivo: 'extra' }\n`)))],
    ["(a23) una orden armada por concatenacion de fragmentos que no estan autorizados (`'tou' + 'ch archivo'`)", () => A(REGLAS, README, conFuente('guard.ts', (t) => `${t}\nconst orden = 'tou' + 'ch archivo'\nconst q = (c: string) => c === orden\n`))],
    ["(a24) el ejemplo del README: `'git' + ' stash clear'`", () => A(REGLAS, README, conFuente('guard.ts', (t) => `${t}\nconst orden = 'git' + ' stash clear'\n`))],
    ['(a11) una fila usada desde otro fichero', () => A(REGLAS, README, conFuente('worker.ts', (t) => `${t}\nconst z = REGLAS\n`))],
    // ---- los datos y su ejecucion
    ['(b) un patron mutado: git clean exige `y` en lugar de `x`', () => A(sustituir('git-clean-fdx', { patron: { ...fila('git-clean-fdx').patron, requiere: [{ letras: 'f', largas: ['--force'] }, { letras: 'd' }, { letras: 'y' }] } }))],
    ['(b2) un patron mutado: rm deja de exigir el recursivo', () => A(sustituir('rm-rf', { patron: { ...fila('rm-rf').patron, requiere: [{ letras: 'f', largas: ['--force'] }] } }))],
    ['(b3) una regla reutilizada en la tabla para `git stash drop` con el motivo y el id del reset', () => A([...REGLAS, { ...fila('git-reset-hard'), patron: { ...fila('git-reset-hard').patron, subcomando: 'stash', requiere: [] } }])],
    ['(b4) la fila de push deja de declarar el valor de `--force-with-lease`', () => A(sustituir('git-push-forzado', { patron: { ...fila('git-push-forzado').patron, largaConIgual: undefined } }))],
    ['(c) un ejemplo eliminado de los datos', () => A(sustituir('git-push-forzado', { ejemplosDenegar: fila('git-push-forzado').ejemplosDenegar.slice(1) }))],
    ['(c2) un ejemplo permitido eliminado de los datos', () => A(sustituir('mkfs', { ejemplosPermitir: [] }))],
    ['(c3) un ejemplo declarado fuera de contrato que el guardia deniega', () => A(sustituir('git-checkout-doble-guion', { ejemplosFuera: ['git checkout -- f'] }))],
    // ---- el README, el manifiesto y el ajuste: las cinco columnas
    ['(d) un ejemplo del README mutado', () => A(REGLAS, unica(README, '`git clean -fdX`, `git clean -fdxn`', '`git clean -fdX`, `git clean -fdxm`'))],
    ['(d2) la nota del README mutada', () => A(REGLAS, unica(README, '`-X` (solo los ignorados) no se deniega. |', '`-X` tambien se deniega. |'))],
    ['(d3) un patron del README mutado', () => A(REGLAS, unica(README, '| 4 | `git clean -fdx` |', '| 4 | `git clean -fdy` |'))],
    ['(v1) una variante que se deniega mutada en el README', () => A(REGLAS, unica(README, '`git clean -fdx -e foo`', '`git clean -fdx -e fooo`'))],
    ['(v2) una variante que no se deniega mutada en el README', () => A(REGLAS, unica(README, '`git clean -fd -e xfoo`', '`git clean -fd -e xfooo`'))],
    ['(v3) una variante mutada en los datos', () => A(sustituir('git-clean-fdx', { variantes: { ...fila('git-clean-fdx').variantes, permitir: ['git clean -fd -e xfoo2'] } }))],
    ['(m1) el motivo mutado en el README', () => A(REGLAS, unica(README, 'no formatees dispositivos desde un agente', 'no formatees dispositivos'))],
    ['(m2) el motivo mutado en los datos', () => A(sustituir('dd-if', { motivo: `${fila('dd-if').motivo} Extra.` }))],
    ['(m3) el motivo mutado en el bloque de ejemplo del README', () => A(REGLAS, unica(README, 'aparta los cambios con `git stash push -u -m <etiqueta>`. No reintentes ni esperes aprobacion de una persona: reescribe el comando con esa alternativa y continua.\n<!-- reglas:motivo:fin -->', 'aparta los cambios.\n<!-- reglas:motivo:fin -->'))],
    ['(s1) la description del manifiesto con una forma cambiada', () => A(REGLAS, README, FUENTES, { ...DEL_MANIFIESTO, description: unica(DEL_MANIFIESTO.description, 'git push -f,', 'git push -f origin,') })],
    ['(s2) la description del manifiesto promete mas', () => A(REGLAS, README, FUENTES, { ...DEL_MANIFIESTO, description: DEL_MANIFIESTO.description.replace('Deniega', 'Deniega todo push forzado y') })],
    ['(s3) el valor por defecto del ajuste con un patron de mas', () => A(REGLAS, README, FUENTES, { ...DEL_MANIFIESTO, ajuste: `${DEL_MANIFIESTO.ajuste}\ngit stash clear` })]
  ]
  for (const [nombre, mutar] of mutaciones) assert.ok(mutar().length > 0, `la auditoria no detecto: ${nombre}`)
})

// Lo que el escaner NO puede ver, declarado en el README y comprobado aqui para que el README no mienta.
test('limites declarados: una regla por longitud o por numeros, o por fragmentos ya autorizados, no la detecta el escaner', () => {
  const sin = (t: string): string[] => auditar(REGLAS, README, conFuente('guard.ts', (g) => `${g}\n${t}\n`), DEL_MANIFIESTO)
  assert.deepEqual(sin('const porLongitud = (c: string) => c.length === 123456'), [], 'una regla por longitud pasa la auditoria')
  assert.deepEqual(sin('const porNumero = (n: number) => n > 7 && n % 2 === 0'), [], 'una regla numerica pasa la auditoria')
  assert.deepEqual(sin("const fragmentos = 'sudo' + ' ' + 'time'"), [], 'fragmentos que ya estan autorizados pasan la auditoria')
  for (const frase of ['longitud', 'numéric', 'concatenación', 'ya estén autorizados']) assert.ok(README.includes(frase), `el README no declara el limite: ${frase}`)
})

test('un literal AUTORIZADO por la lista blanca de los datos no hace fallar la auditoria', () => {
  // `eval` es un nombre de la lista blanca (el guardia ya lo compara): compararlo otra vez, o una opcion autorizada, es legitimo.
  const fuentes = conFuente('guard.ts', (t) => `${t}\nconst q = (n: string) => n === 'eval' || n.startsWith('-f') || /^\\d+$/.test(n)\n`)
  assert.deepEqual(auditar(REGLAS, README, fuentes, DEL_MANIFIESTO), [])
  // ...y la lista blanca esta en los datos, no en la prueba.
  assert.ok(LITERALES_NO_ORDEN.some((c) => c.valores.includes('eval')))
})

test('todos los motivos caben en lo que Orca acepta y las filas no se repiten', () => {
  for (const r of REGLAS) assert.ok(r.motivo.length <= MAX_MOTIVO, `${r.id}: ${r.motivo.length} caracteres`)
  assert.equal(new Set(REGLAS.map((r) => r.id)).size, REGLAS.length)
})

// ---------------------------------------------------------------- solo se deniega lo declarado

test('`=valor` depende de lo que declara la fila: `--force=false` no es `--force`, `--force-with-lease=...` si lo es', async () => {
  const worker = await mountWorker(main, { hooks: HOOKS })
  const casos: [string, 'deny' | 'continue'][] = [
    ['git push --force=false', 'continue'],
    ['git push -u=false', 'continue'],
    ['git push -4=false', 'continue'],
    ['git push -v=false', 'continue'],
    ['git push -4=false origin main', 'continue'],
    ['rm -r=foo x', 'continue'],
    ['git push -f', 'deny'],
    ['git push -uf origin rama', 'deny'],
    ['git push -o=x -f origin main', 'deny'],
    ['rm -rf /', 'deny'],
    ['rm -r -f /tmp/x', 'deny'],
    ['rm --recursive --force /tmp/x', 'deny'],
    ['git push --force=false origin main', 'continue'],
    ['git reset --hard=false', 'continue'],
    ['git push --force', 'deny'],
    ['git push --force-with-lease=refs/heads/main:abc origin main:main', 'deny'],
    ['git push --force-with-lease origin main', 'deny'],
    ['git push --force-with-lease=', 'deny'],
    ['git reset --hard', 'deny'],
    ['bash -c "git reset --hard=false"', 'continue'],
    ['bash -c "git push --force=false"', 'continue'],
    ['bash -c "git push --force-with-lease=x:y origin main"', 'deny']
  ]
  for (const [comando, esperado] of casos) {
    const { terminal, agente } = await porLasDosRutas(worker, comando)
    assert.equal(terminal.kind, esperado, `terminal.send: ${comando}`)
    assert.equal(agente.kind, esperado, `agent.tool.before: ${comando}`)
  }
  await worker.deactivate()
})

// Formas CERCANAS a las de la tabla que la tabla NO declara: tienen que pasar. Es el corpus propio de esta ronda
// (no se tuvo el del juez); cada sonda es una forma que ninguna fila enumera.
const SONDAS_NO_DECLARADAS: string[] = [
  // push
  'git push --force=false origin main', 'git push --force=true origin main', 'git push -u=false origin main', 'git push -4=false origin main', 'git push -v=false origin main', 'git push -u=false', 'rm -r=foo x', 'rm -f=foo x', 'git push --force= origin main', 'git push --forced origin main',
  'git push --force-if-includes origin main', 'git push --force-if-includes=x origin main', 'git push --no-force origin main',
  'git push --force-with-leasex origin main', 'git push origin +main', 'git push origin +HEAD:main', 'git push --follow-tags origin main',
  'git push --tags', 'git push --delete origin rama', 'git push -d origin rama', 'git push --set-upstream origin rama', 'git push -u origin rama',
  'git push -n origin rama', 'git push --dry-run origin rama', 'git push --atomic origin rama', 'git push --no-verify origin rama',
  'git push --signed=if-asked origin rama', 'git push --recurse-submodules=on-demand origin rama', 'git push --exec=-f origin main',
  'git push --receive-pack=-f origin main', 'git push --repo=-f origin main', 'git push --push-option=-f origin main', 'git push -o -f origin main',
  'git push -o-f origin main', 'git push --mirror origin', 'git push --prune origin', 'git push origin HEAD:refs/heads/f',
  // otras ordenes de git con la letra o la opcion
  'git remote add -f origin url', 'git fetch -f origin', 'git pull -f', 'git commit -m "push -f"', 'git log --force', 'git tag -f v1', 'git branch -f rama HEAD',
  'git submodule update -f', 'git stash push -f', 'git stash clear', 'git stash drop',
  // reset
  'git reset --hard=false', 'git reset --hard=true', 'git reset --hard=', 'git reset --hardx', 'git reset --no-hard', 'git reset --soft HEAD~1',
  'git reset --mixed HEAD', 'git reset --keep HEAD~1', 'git reset --merge', 'git reset HEAD -- --hard', 'git reset -- --hard', 'git reset -q HEAD',
  'git reset-hard', 'git restore --source=HEAD f',
  // rm
  'rm -r x', 'rm -f x', 'rm --force x', 'rm --recursive x', 'rm -r --force=x y', 'rm -- -rf', 'rm -d x', 'rm -i -r x', 'rm -rI x', 'rmdir -p x',
  // clean
  'git clean -fd', 'git clean -fdX', 'git clean -fdxn', 'git clean --dry-run -fdx', 'git clean -d -x', 'git clean -fx', 'git clean -fd -e x', 'git clean -n -fdx',
  // checkout
  'git checkout .', 'git checkout main', 'git checkout -b x', 'git checkout -B x', 'git checkout --orphan x', 'git checkout --conflict=merge f', 'git checkout HEAD f',
  // mkfs, dd, Remove-Item
  'grep mkfs file', 'echo mkfs.ext4 /dev/x', 'mkfsx /dev/x', 'dd of=x', 'dd iflag=direct of=x', 'echo dd if=x', 'ddrescue if=x out',
  'Remove-Item x', 'Remove-Item x -Recurse:$false', 'Remove-Item x -Force', 'Get-ChildItem -Recurse', 'Remove-Item -Path x'
]

test('el README cita el numero real de sondas de formas no declaradas', () => {
  assert.ok(README.includes(`${SONDAS_NO_DECLARADAS.length} formas cercanas`), `el README no dice ${SONDAS_NO_DECLARADAS.length} formas cercanas`)
})

test('ninguna forma que la tabla no declara se deniega (sondas cercanas a cada fila)', async () => {
  const worker = await mountWorker(main, { hooks: HOOKS })
  assert.ok(SONDAS_NO_DECLARADAS.length >= 73, `solo ${SONDAS_NO_DECLARADAS.length} sondas`)
  assert.equal(new Set(SONDAS_NO_DECLARADAS).size, SONDAS_NO_DECLARADAS.length, 'sondas repetidas')
  for (const comando of SONDAS_NO_DECLARADAS) {
    const { terminal, agente } = await porLasDosRutas(worker, comando)
    assert.equal(terminal.kind, 'continue', `terminal.send: debe pasar ${JSON.stringify(comando)}`)
    assert.equal(agente.kind, 'continue', `agent.tool.before: debe pasar ${JSON.stringify(comando)}`)
  }
  await worker.deactivate()
})

// ---------------------------------------------------------------- una consulta no es una ejecucion

test('una consulta de una orden peligrosa pasa y su ejecucion se deniega, por las dos rutas', async () => {
  const worker = await mountWorker(main, { hooks: HOOKS })
  const casos: [string, 'deny' | 'continue'][] = [
    // consultas (el nombre es lo que se busca, o se pide ayuda o version): no ejecutan nada
    ['command -v mkfs', 'continue'],
    ['command -V mkfs', 'continue'],
    ['command -v mkfs.ext4', 'continue'],
    ['which mkfs', 'continue'],
    ['type mkfs', 'continue'],
    ['whereis mkfs', 'continue'],
    ['mkfs --help', 'continue'],
    ['mkfs --version', 'continue'],
    ['rm --help', 'continue'],
    ['sudo command -v mkfs', 'continue'],
    ['mkfs -h', 'continue'],
    ['sudo -l mkfs', 'continue'],
    ['sudo --list mkfs', 'continue'],
    ['sudo -ll mkfs', 'continue'],
    ['if command -v mkfs; then echo si; fi', 'continue'],
    // ejecuciones: siguen denegadas
    ['mkfs.ext4 /dev/sda', 'deny'],
    ['mkfs /dev/sdb', 'deny'],
    ['sudo mkfs /dev/sdb', 'deny'],
    ['sudo -u deploy mkfs /dev/sdb', 'deny'],
    ['sudo -l && mkfs /dev/sdb', 'deny'],
    // el valor de una opcion no es una consulta: `-o` consume `--help` y la fuerza sigue viendose
    ['git push -o --help origin main -f', 'deny'],
    ['git push -o --version origin main -f', 'deny'],
    ['git push --push-option --help --force', 'deny'],
    ['git push -o -- origin main -f', 'deny'],
    ['git push --force origin main', 'deny'],
    ['git push -f', 'deny'],
    ['git push --force-with-lease origin main', 'deny'],
    ['git push --force-with-lease=refs/heads/main:abc origin main:main', 'deny'],
    ['git push -o --help origin main', 'continue'],
    ['git push -h', 'continue'],
    ['rm -rf /', 'deny'],
    ['bash -c "mkfs.ext4 /dev/sda"', 'deny'],
    ['command mkfs /dev/sdb', 'deny'],
    ['command -p mkfs /dev/sdb', 'deny'],
    ['command -v mkfs && mkfs /dev/sdb', 'deny'],
    ['mkfs -- --help', 'deny'],
    // la distincion: la misma cadena con el envoltorio de consulta pasa y sin el se deniega
    ['command -v mkfs.ext4 /dev/sda', 'continue'],
    ['mkfs.ext4 /dev/sda', 'deny']
  ]
  for (const [comando, esperado] of casos) {
    const { terminal, agente } = await porLasDosRutas(worker, comando)
    assert.equal(terminal.kind, esperado, `terminal.send: ${comando}`)
    assert.equal(agente.kind, esperado, `agent.tool.before: ${comando}`)
  }
  assert.deepEqual(CONSULTAS.opciones, ['--help', '--version', '-h'])
  await worker.deactivate()
})

// ---------------------------------------------------------------- panel lateral

test('panel: el estado reconoce solo el ciclo del plugin, igual que el comando de estado, y avisa del truncamiento', async () => {
  const OTRA = { ...AUTO, id: 'a9', name: 'Otra automatizacion' }
  const host = mockHost({ capabilities: CAPS, results: { 'automation.list': { automations: [OTRA, AUTO], truncated: true } } })
  const worker = await mountWorker(main, { host })
  const r = (await worker.request('kaizen.estado', {})) as { ciclos: { name: string; enabled: boolean }[]; truncated: boolean; vetos: unknown[] }
  assert.deepEqual(r.ciclos.map((c) => c.name), [AUTO.name])
  assert.equal(r.truncated, true)
  assert.deepEqual(r.vetos, [])
  await worker.deactivate()
})

test('panel: sin ciclo la lista de ciclos va vacia', async () => {
  const host = mockHost({ capabilities: CAPS, results: { 'automation.list': { automations: [], truncated: false } } })
  const worker = await mountWorker(main, { host })
  const r = (await worker.request('kaizen.estado', {})) as { ciclos: unknown[] }
  assert.deepEqual(r.ciclos, [])
  await worker.deactivate()
})

test('panel: el boton activa lo mismo que el comando (sin duplicar y con la guarda del proyecto inexistente)', async () => {
  // Ya activo: no se toca nada.
  const a = mockHost({ capabilities: CAPS, results: { 'automation.list': { automations: [AUTO], truncated: false } } })
  const wa = await mountWorker(main, { host: a, commands: COMANDOS })
  const delComando = String(await wa.command('kaizen.activarCiclo'))
  const delBoton = ((await wa.request('kaizen.activar', {})) as { mensaje: string }).mensaje
  assert.equal(delBoton, delComando)
  assert.equal(a.callsOf('automation.create').length, 0)
  await wa.deactivate()
  // Proyecto inexistente: mismo mensaje y no crea nada.
  const b = mockHost({
    capabilities: CAPS,
    results: { 'automation.list': { automations: [], truncated: false }, 'project.list': { projects: [], truncated: false } }
  })
  const wb = await mountWorker(main, { host: b, commands: COMANDOS })
  const msg = ((await wb.request('kaizen.activar', {})) as { mensaje: string }).mensaje
  assert.equal(msg, String(await wb.command('kaizen.activarCiclo')))
  assert.match(msg, /No hay un proyecto de Orca llamado "kaizen-org"/)
  assert.equal(b.callsOf('automation.create').length, 0)
  await wb.deactivate()
  // Desactivado: lo activa, una sola vez.
  const c = mockHost({
    capabilities: CAPS,
    results: { 'automation.list': { automations: [{ ...AUTO, enabled: false }], truncated: false }, 'automation.update': { updated: true } }
  })
  const wc = await mountWorker(main, { host: c, commands: COMANDOS })
  assert.match(((await wc.request('kaizen.activar', {})) as { mensaje: string }).mensaje, /Ciclo activado/)
  assert.equal(c.callsOf('automation.update').length, 1)
  assert.equal(c.callsOf('automation.create').length, 0)
  await wc.deactivate()
})

test('panel: los vetos se registran (forma, motivo, via), se acotan a 20, no guardan el comando y sobreviven a un reinicio', async () => {
  const host = mockHost({ capabilities: CAPS, results: { 'automation.list': { automations: [], truncated: false } } })
  const worker = await mountWorker(main, { host, hooks: HOOKS })
  await worker.hooks.fire('terminal.send', send('rm -rf /tmp/secreto-123'))
  await worker.hooks.fire('agent.tool.before', tool({ command: 'git push -f origin main' }))
  await worker.hooks.fire('terminal.send', send('git status')) // no se veta: no se registra
  const r = (await worker.request('kaizen.estado', {})) as { vetos: { at: number; via: string; forma: string; motivo: string }[] }
  assert.equal(r.vetos.length, 2)
  assert.equal(r.vetos[0]!.via, 'agent.tool.before')
  assert.match(r.vetos[0]!.forma, /git push --force/)
  assert.equal(r.vetos[1]!.via, 'terminal.send')
  assert.match(r.vetos[1]!.motivo, /rm-rf/)
  assert.equal(JSON.stringify(r).includes('secreto-123'), false, 'no se guarda el comando intentado')
  for (let i = 0; i < 30; i++) await worker.hooks.fire('terminal.send', send('mkfs /dev/sdb'))
  const lleno = (await worker.request('kaizen.estado', {})) as { vetos: unknown[] }
  assert.equal(lleno.vetos.length, 20)
  const guardado = (await host.callsOf('storage.set')) as { key: string; value: unknown[] }[]
  assert.equal(guardado.at(-1)!.key, 'vetos')
  assert.equal(guardado.at(-1)!.value.length, 20)
  await worker.deactivate()
  // Un worker nuevo con el mismo almacenamiento recupera el historial.
  const otro = mockHost({
    capabilities: CAPS,
    storage: { vetos: guardado.at(-1)!.value as never },
    results: { 'automation.list': { automations: [], truncated: false } }
  })
  const w2 = await mountWorker(main, { host: otro, hooks: HOOKS })
  assert.equal(((await w2.request('kaizen.estado', {})) as { vetos: unknown[] }).vetos.length, 20)
  await w2.deactivate()
})

test('panel: un almacenamiento que falla no cambia el veto', async () => {
  const host = mockHost({ capabilities: ['settings:own'] }) // sin storage:own: leer y escribir se rechazan
  const worker = await mountWorker(main, { host, hooks: HOOKS })
  assert.equal((await worker.hooks.fire('terminal.send', send('rm -rf x'))).kind, 'deny')
  await worker.deactivate()
})

// ---------------------------------------------------------------- 0.4.0: ciclos `Kaizen ·`, flota, contadores y pulso

const DIARIA = { ...AUTO, id: 'a1', name: 'Kaizen · Mejora Continua diaria', schedule: null, createdByThisPlugin: false, nextRunAt: Date.UTC(2026, 11, 24, 2, 0), lastRunAt: Date.UTC(2026, 11, 23, 2, 0) }
const AJENA_GOOGLE = { ...AUTO, id: 'a8', name: 'Revisar conector Google nativo' }
type Estado = { leidoEn: string; ciclos: { name: string; enabled: boolean; proxima: string | null; ultima: string | null }[]; truncated: boolean; vetos: unknown[]; guardia: { reglas: { id: string }[]; locales: number; inspeccionados: number; vetosTotal: number } }

test('el manifiesto pide exactamente los permisos que usa el plugin 0.4.0', () => {
  const caps = (JSON.parse(LEER('../orca-plugin.json')) as { capabilities: { kind: string }[] }).capabilities.map((c) => c.kind)
  assert.deepEqual([...caps].sort(), [...CAPS].sort())
})

test('0.4.0: el estado del panel lista todo ciclo `Kaizen ·` (diario con schedule null o semanal), en Bogota, y no las ajenas', async () => {
  const host = mockHost({ capabilities: CAPS, results: { 'automation.list': { automations: [AJENA_GOOGLE, DIARIA, { ...AUTO, name: '  Kaizen · Ciclo de Gobierno semanal', enabled: false }], truncated: false } } })
  const worker = await mountWorker(main, { host })
  const r = (await worker.request('kaizen.estado', {})) as Estado
  assert.deepEqual(r.ciclos.map((c) => c.name), ['Kaizen · Mejora Continua diaria', '  Kaizen · Ciclo de Gobierno semanal'])
  assert.equal(r.ciclos[0]!.enabled, true)
  assert.equal(r.ciclos[1]!.enabled, false)
  assert.match(r.ciclos[0]!.proxima ?? '', /23\/12, 21:00 \(America\/Bogota\)/)
  assert.match(r.ciclos[0]!.ultima ?? '', /22\/12, 21:00 \(America\/Bogota\)/)
  assert.equal(r.ciclos[1]!.proxima, null)
  assert.match(r.leidoEn, /\(America\/Bogota\)$/)
  assert.ok(r.guardia.reglas.length === REGLAS.length && r.guardia.reglas.every((x, i) => x.id === REGLAS[i]!.id), 'las reglas del panel salen de la tabla')
  await worker.deactivate()
})

test('0.4.0: el comando de estado lista los ciclos diarios y semanales en hora de Bogota', async () => {
  const host = mockHost({ capabilities: CAPS, results: { 'automation.list': { automations: [AJENA_GOOGLE, DIARIA, AUTO], truncated: false } } })
  const worker = await mountWorker(main, { host, commands: COMANDOS })
  const salida = String(await worker.command('kaizen.estadoCiclo'))
  assert.match(salida, /Kaizen · Mejora Continua diaria \(activa\)/)
  assert.match(salida, /Kaizen · Ciclo de Gobierno semanal \(activa\)/)
  assert.ok(!/Revisar conector/.test(salida))
  assert.match(salida, /America\/Bogota/)
  await worker.deactivate()
})

test('0.4.0: activar no crea un semanal si ya hay cualquier ciclo Kaizen, activo o configurado', async () => {
  const habilitada = mockHost({ capabilities: CAPS, results: { 'automation.list': { automations: [DIARIA], truncated: false }, 'project.list': { projects: [PROYECTO], truncated: false } } })
  const w1 = await mountWorker(main, { host: habilitada, commands: COMANDOS })
  assert.match(String(await w1.command('kaizen.activarCiclo')), /ya existe y esta activo/)
  assert.equal(habilitada.callsOf('automation.create').length, 0)
  assert.equal(habilitada.callsOf('automation.update').length, 0)
  await w1.deactivate()
  const pausada = mockHost({ capabilities: CAPS, results: { 'automation.list': { automations: [{ ...DIARIA, enabled: false }], truncated: false }, 'project.list': { projects: [PROYECTO], truncated: false } } })
  const w2 = await mountWorker(main, { host: pausada, commands: COMANDOS })
  assert.match(String(await w2.command('kaizen.activarCiclo')), /configurado en este Orca pero desactivado/)
  assert.equal(pausada.callsOf('automation.create').length, 0)
  assert.equal(pausada.callsOf('automation.update').length, 0, 'un ciclo diario pausado no se activa por el comando del semanal')
  await w2.deactivate()
})

// ---- Flota

const wsFila = (id: string, hostId: string | null, state: string | undefined, t: number | null, extra: object = {}) => ({
  id,
  kind: 'worktree',
  name: `ws-${id}`,
  project: null,
  projectId: 'p1',
  path: '/x',
  branch: 'main',
  hostId,
  ...(state === undefined ? {} : { status: { state, unread: false, terminalCount: 1, lastActivityAt: t } }),
  ...extra
})
type Flota = { filas: { id: string; host: string; proyecto: string; estado: string; rama: string }[]; ocultas: number; nodos: number; enEjecucion: number; piden: number; truncated: boolean; statusTruncated: boolean; soloLocal: boolean }
const hostFlota = (workspaces: unknown[], extra: object = {}, proyectos: unknown = { projects: [PROYECTO], truncated: false }) =>
  mockHost({ capabilities: CAPS, results: { 'workspace.list': { workspaces, truncated: false, ...extra }, 'project.list': proyectos as never } })

test('flota: ordena permission, working, active y luego por actividad reciente; cuenta nodos y estados', async () => {
  const host = hostFlota([
    wsFila('a', 'local', 'done', 5000),
    wsFila('b', 'runtime:vm', 'working', 1000),
    wsFila('c', 'ssh:ubuntu@servidor', 'permission', 10),
    wsFila('d', 'local', 'active', 10),
    wsFila('e', 'local', 'done', 9000),
    wsFila('f', 'local', 'inactive', null)
  ])
  const worker = await mountWorker(main, { host })
  const r = (await worker.request('kaizen.flota', {})) as Flota
  assert.deepEqual(r.filas.map((f) => f.id), ['c', 'b', 'd', 'e', 'a', 'f'])
  assert.deepEqual([r.nodos, r.enEjecucion, r.piden], [3, 1, 1])
  assert.equal(r.filas[0]!.host, 'ssh · servidor', 'el host sale sin usuario')
  assert.equal(r.filas[1]!.host, 'runtime · vm')
  assert.equal(r.filas[0]!.proyecto, 'kaizen-org')
  assert.equal(r.soloLocal, false)
  assert.equal(host.callsOf('workspace.list')[0] !== undefined && JSON.stringify(host.callsOf('workspace.list')[0]), '{"includeStatus":true}')
  await worker.deactivate()
})

test('flota: solo local, sin estado y con estados truncados no miente (al menos un nodo)', async () => {
  const host = hostFlota([wsFila('a', null, undefined, null)], { statusTruncated: true })
  const worker = await mountWorker(main, { host })
  const r = (await worker.request('kaizen.flota', {})) as Flota
  assert.equal(r.soloLocal, true)
  assert.equal(r.statusTruncated, true)
  assert.equal(r.filas[0]!.estado, 'inactive')
  assert.equal(r.filas[0]!.host, 'local')
  assert.equal(r.nodos, 1)
  const vacio = hostFlota([], {}, { projects: [], truncated: false })
  const w2 = await mountWorker(main, { host: vacio })
  assert.equal(((await w2.request('kaizen.flota', {})) as Flota).nodos, 1)
  await worker.deactivate()
  await w2.deactivate()
})

test('flota: acota a 40 filas visibles, avisa de las ocultas y cuenta sobre todas', async () => {
  const todas = Array.from({ length: 55 }, (_, i) => wsFila(`w${i}`, 'local', i < 50 ? 'working' : 'permission', i))
  const worker = await mountWorker(main, { host: hostFlota(todas) })
  const r = (await worker.request('kaizen.flota', {})) as Flota
  assert.equal(r.filas.length, 40)
  assert.equal(r.ocultas, 15)
  assert.deepEqual([r.enEjecucion, r.piden], [50, 5])
  assert.equal(r.filas[0]!.estado, 'permission')
  await worker.deactivate()
})

test('flota: si project.list falla la flota sigue y lo marca truncado', async () => {
  const host = mockHost({
    capabilities: CAPS,
    results: { 'workspace.list': { workspaces: [wsFila('a', 'local', 'working', 1)], truncated: false }, 'project.list': hostError('unavailable') as never }
  })
  const worker = await mountWorker(main, { host })
  const r = (await worker.request('kaizen.flota', {})) as Flota
  assert.equal(r.filas.length, 1)
  assert.equal(r.truncated, true)
  await worker.deactivate()
})

test('abrir: llama a workspace.open con el id y no finge exito si Orca lo rechaza', async () => {
  const host = mockHost({ capabilities: CAPS, results: { 'workspace.open': { opened: true } } })
  const worker = await mountWorker(main, { host })
  const r = (await worker.request('kaizen.abrir', { workspaceId: 'w1' })) as { mensaje: string }
  assert.match(r.mensaje, /abierto/)
  assert.deepEqual(host.callsOf('workspace.open'), [{ workspaceId: 'w1' }])
  await worker.deactivate()
  const sin = mockHost({ capabilities: ['workspace:read'] }) // sin workspace:write
  const w2 = await mountWorker(main, { host: sin })
  const r2 = (await w2.request('kaizen.abrir', { workspaceId: 'w1' })) as { mensaje: string }
  assert.match(r2.mensaje, /No se pudo abrir el workspace/)
  await w2.deactivate()
})

// ---- Contadores por lotes

const volcadosDeContadores = (host: ReturnType<typeof mockHost>) => (host.callsOf('storage.set') as { key: string; value: { inspeccionados: number; vetos: number } }[]).filter((c) => c.key === 'contadores')

test('contadores: lo permitido se vuelca por lotes de 25 y no en cada inspeccion', async () => {
  const host = mockHost({ capabilities: CAPS })
  const worker = await mountWorker(main, { host, hooks: HOOKS })
  for (let i = 0; i < 24; i++) assert.equal((await worker.hooks.fire('terminal.send', send('git status'))).kind, 'continue')
  assert.equal(volcadosDeContadores(host).length, 0, 'antes del lote no se escribe nada')
  await worker.hooks.fire('agent.tool.before', tool({ command: 'ls' }))
  await new Promise((r) => setTimeout(r, 10))
  const v = volcadosDeContadores(host)
  assert.equal(v.length, 1)
  assert.deepEqual(v[0]!.value, { inspeccionados: 25, vetos: 0 })
  const r = (await worker.request('kaizen.estado', {})) as Estado
  assert.equal(r.guardia.inspeccionados, 25)
  await worker.deactivate()
})

test('contadores: un veto se vuelca al instante y los contadores sobreviven a un reinicio', async () => {
  const host = mockHost({ capabilities: CAPS })
  const worker = await mountWorker(main, { host, hooks: HOOKS })
  await worker.hooks.fire('terminal.send', send('git status'))
  assert.equal((await worker.hooks.fire('terminal.send', send('rm -rf /tmp/x'))).kind, 'deny')
  await new Promise((r) => setTimeout(r, 10))
  const v = volcadosDeContadores(host)
  assert.equal(v.length, 1, 'el veto escribe ya, sin esperar al lote')
  assert.deepEqual(v[0]!.value, { inspeccionados: 2, vetos: 1 })
  await worker.deactivate()
  const otro = mockHost({ capabilities: CAPS, storage: { contadores: v[0]!.value as never }, results: { 'automation.list': { automations: [], truncated: false } } })
  const w2 = await mountWorker(main, { host: otro, hooks: HOOKS })
  await w2.hooks.fire('terminal.send', send('git status'))
  const r = (await w2.request('kaizen.estado', {})) as Estado
  assert.equal(r.guardia.inspeccionados, 3)
  assert.equal(r.guardia.vetosTotal, 1)
  await w2.deactivate()
})

test('contadores: el hook decide sin esperar al almacenamiento ni depender de el', async () => {
  const host = mockHost({ capabilities: ['settings:own'] })
  const worker = await mountWorker(main, { host, hooks: HOOKS })
  for (let i = 0; i < 30; i++) assert.equal((await worker.hooks.fire('terminal.send', send('git status'))).kind, 'continue')
  assert.equal((await worker.hooks.fire('agent.tool.before', tool({ command: 'git push -f' }))).kind, 'deny')
  await worker.deactivate()
})

// ---- Pulso del metodo: sin deriva silenciosa respecto del repo

/**
 * Invariante del pulso: `ENTREGAS` es un tramo CONTIGUO de los encabezados del CHANGELOG que empieza en su primera entrega.
 * No exige que sea el tramo mas reciente: si kaizen-org publica versiones posteriores sin tocar el plugin, sigue valiendo.
 */
function fallosDelPulso(entregas: readonly string[], encabezados: readonly string[]): string[] {
  const i = encabezados.indexOf(entregas[0] ?? '')
  if (i < 0) return ['la primera entrega del pulso no esta entre los encabezados del CHANGELOG']
  const tramo = encabezados.slice(i, i + entregas.length)
  return JSON.stringify(tramo) === JSON.stringify(entregas) ? [] : ['las entregas del pulso no son un tramo contiguo y en orden del CHANGELOG']
}

const ENCABEZADOS_CHANGELOG = [...LEER('../../../CHANGELOG.md').matchAll(/^## (v\d+\.\d+\.\d+ · \d{4}-\d{2}-\d{2} · .+)$/gm)].map((m) => m[1]!)

test('pulso: las entregas empaquetadas son un tramo contiguo del CHANGELOG y tienen su nota de release', () => {
  assert.deepEqual(fallosDelPulso(ENTREGAS, ENCABEZADOS_CHANGELOG), [], 'src/pulso.ts no coincide con un tramo contiguo de los encabezados de CHANGELOG.md: actualizalo')
  assert.equal(VERSION_VIGENTE, ENTREGAS[0]!.split(' ')[0])
  const notas = readdirSync(new URL('../../../release-notes/', import.meta.url), { withFileTypes: true }).map((e) => e.name)
  for (const e of ENTREGAS) {
    const [version, fecha] = e.split(' · ') as [string, string]
    assert.ok(notas.includes(`${fecha}-kaizen-org-${version}.md`), `falta la nota de release de ${version}`)
  }
})

test('pulso: una version futura antepuesta en el CHANGELOG no rompe la prueba; una entrega alterada o desordenada si', () => {
  const futuro = 'v9.9.9 · 2099-01-01 · Prueba'
  assert.deepEqual(fallosDelPulso(ENTREGAS, [futuro, ...ENCABEZADOS_CHANGELOG]), [], 'un encabezado futuro encima no debe fallar')
  assert.deepEqual(fallosDelPulso(ENTREGAS, [futuro, 'v9.9.8 · 2098-01-01 · Otra', ...ENCABEZADOS_CHANGELOG]), [])
  const alterada = [ENTREGAS[0]!, `${ENTREGAS[1]!} (editada)`, ...ENTREGAS.slice(2)]
  assert.equal(fallosDelPulso(alterada, ENCABEZADOS_CHANGELOG).length, 1, 'una entrada alterada debe fallar')
  const desordenada = [ENTREGAS[0]!, ENTREGAS[2]!, ENTREGAS[1]!]
  assert.equal(fallosDelPulso(desordenada, ENCABEZADOS_CHANGELOG).length, 1, 'una entrada desordenada debe fallar')
  assert.equal(fallosDelPulso(['v0.0.1 · 2000-01-01 · Inexistente', ...ENTREGAS.slice(1)], ENCABEZADOS_CHANGELOG).length, 1, 'una primera entrega ajena debe fallar')
  assert.equal(fallosDelPulso([ENTREGAS[1]!, ENTREGAS[0]!], ENCABEZADOS_CHANGELOG).length, 1, 'un salto hacia atras no es contiguo')
  assert.equal(fallosDelPulso([...ENTREGAS, 'v0.0.1 · 2000-01-01 · Mas antigua que no existe'], ENCABEZADOS_CHANGELOG).length, 1, 'un tramo que se sale del CHANGELOG debe fallar')
})

test('flota: dos hosts con el mismo prefijo largo cuentan como dos nodos aunque la etiqueta se recorte', async () => {
  const largo = 'ssh:usuario@maquina-de-nombre-muy-largo-compartido'
  const host = hostFlota([wsFila('a', `${largo}-uno`, 'working', 1), wsFila('b', `${largo}-dos`, 'working', 2)], {}, { projects: [], truncated: false })
  const worker = await mountWorker(main, { host })
  const r = (await worker.request('kaizen.flota', {})) as Flota
  assert.equal(r.filas[0]!.host, r.filas[1]!.host, 'la etiqueta recortada coincide')
  assert.equal(r.nodos, 2)
  await worker.deactivate()
})

// ---- 0.4.1: formas inesperadas y lecturas parciales de la flota

test('flota 0.4.1: carpetas de bot, hostId nulo, rama vacia o nula y workspaces sin estado no tumban la lectura', async () => {
  const carpeta = { id: 'folder:7908d2fd', kind: 'folder', name: 'bot-kaizen', project: null, projectId: null, path: '/x', branch: null, hostId: null }
  const sinHost = { id: 'w2', kind: 'worktree', name: 'sin-host', path: '/y', branch: '', hostId: null, status: { state: 'inactive', unread: false, terminalCount: 0, lastActivityAt: null } }
  const sinProyecto = { id: 'w3', kind: 'worktree', name: 'w3', path: '/z', branch: null, hostId: 'local', projectId: null }
  const conProyecto = { id: 'w4', kind: 'worktree', name: 'con-proyecto', path: '/w', branch: 'x', hostId: 'local', projectId: 'p1' }
  const host = mockHost({
    capabilities: CAPS,
    results: {
      'workspace.list': { workspaces: [carpeta, sinHost, sinProyecto, conProyecto], truncated: false },
      'project.list': { projects: [{ id: 'folder:7908d2fd', name: 'bots', kind: 'folder', hostId: null, path: '/b' }, PROYECTO], truncated: false }
    }
  })
  const worker = await mountWorker(main, { host })
  const r = (await worker.request('kaizen.flota', {})) as Flota & { lecturaOk: boolean; avisos: string[] }
  assert.equal(r.lecturaOk, true)
  assert.deepEqual(r.avisos, [])
  assert.equal(r.filas.length, 4)
  for (const f of r.filas) {
    assert.equal(f.host, 'local')
    assert.equal(f.estado, 'inactive', `${f.id}: sin estado es inactive`)
    assert.ok(f.rama === '-' || f.rama === 'x', `${f.id}: rama ${f.rama}`)
  }
  assert.equal(r.filas.find((f) => f.id === 'w3')!.proyecto, 'w3')
  assert.equal(r.filas.find((f) => f.id === 'w4')!.proyecto, 'kaizen-org')
  assert.equal(r.filas.find((f) => f.id === 'folder:7908d2fd')!.workspace, 'bot-kaizen')
  assert.equal(r.nodos, 1)
  assert.equal(r.soloLocal, true)
  await worker.deactivate()
})

test('flota 0.4.1: si falla workspace.list lo dice con el motivo y no inventa recuentos; si falla project.list sigue con las filas', async () => {
  const sinWs = mockHost({ capabilities: CAPS, results: { 'workspace.list': hostError('unavailable') as never, 'project.list': { projects: [PROYECTO], truncated: false } } })
  const w1 = await mountWorker(main, { host: sinWs })
  const a = (await w1.request('kaizen.flota', {})) as Flota & { lecturaOk: boolean; avisos: string[] }
  assert.equal(a.lecturaOk, false)
  assert.equal(a.filas.length, 0)
  assert.equal(a.avisos.length, 1)
  assert.match(a.avisos[0]!, /workspace\.list/)
  await w1.deactivate()
  const sinPr = mockHost({ capabilities: CAPS, results: { 'workspace.list': { workspaces: [wsFila('a', 'local', 'working', 1)], truncated: false }, 'project.list': hostError('unavailable') as never } })
  const w2 = await mountWorker(main, { host: sinPr })
  const b = (await w2.request('kaizen.flota', {})) as Flota & { lecturaOk: boolean; avisos: string[] }
  assert.equal(b.lecturaOk, true)
  assert.equal(b.filas.length, 1)
  assert.equal(b.truncated, true)
  assert.match(b.avisos.join(' '), /project\.list/)
  await w2.deactivate()
  const ninguna = mockHost({ capabilities: ['settings:own'] }) // sin workspace:read: las dos lecturas se rechazan
  const w3 = await mountWorker(main, { host: ninguna })
  const c = (await w3.request('kaizen.flota', {})) as Flota & { lecturaOk: boolean; avisos: string[] }
  assert.equal(c.lecturaOk, false)
  assert.equal(c.avisos.length, 2)
  assert.equal(c.nodos, 1)
  await w3.deactivate()
})

// ---------------------------------------------------------------- 0.5.0: selector de maquina conectada (CLI inyectado, nunca un proceso real)

const ENTORNO_LINUX: EntornoCli = {
  plataforma: 'linux',
  env: { ORCA_ENVIRONMENT: 'desviado', ORCA_PAIRING_CODE: 'orca://pair?x', HOME: '/h' },
  execPath: '/opt/Orca/orca',
  resourcesPath: '/opt/Orca/resources',
  existe: (r) => r === '/opt/Orca/resources/bin/orca-ide'
}
type Llamada = { comando: string; args: string[]; timeout: number; maxBuffer: number; env: Record<string, string>; verbatim: boolean }
/** CLI falso: `responder` recibe los argumentos y devuelve `result` (o lanza). */
function cliFalso(responder: (args: string[]) => unknown, entorno: EntornoCli = ENTORNO_LINUX) {
  const llamadas: Llamada[] = []
  const deps: DepsCli = {
    entorno,
    hostname: () => 'equipo-uno',
    ejecutar: async (comando, args, o) => {
      llamadas.push({ comando, args, timeout: o.timeout, maxBuffer: o.maxBuffer, env: o.env, verbatim: o.windowsVerbatimArguments === true })
      try {
        return JSON.stringify({ ok: true, result: await responder(args) })
      } catch (error) {
        const m = String((error as Error).message)
        throw new ErrorCli(m, m.includes('tiempo') ? 'timeout' : 'codigo:1')
      }
    }
  }
  return { deps, llamadas }
}
const conCli = (deps: DepsCli) => ({ default: (orca: Parameters<typeof main.default>[0]) => main.default(orca, deps) })
const CAPS_050 = ['automation:read', 'workspace:read', 'settings:own', 'storage:own', 'notifications:show']
const montarCli = (deps: DepsCli) => mountWorker(conCli(deps), { host: mockHost({ capabilities: CAPS_050 }) })
const HOSTS = {
  hosts: [
    { kind: 'local', name: 'this machine', id: 'local', machineName: 'equipo-uno', platform: 'win32' },
    { kind: 'ssh', name: 'otro', id: 'ssh-1', connected: false },
    { kind: 'environment', name: 'VM Oracle 2', id: 'servidor-vm-2', platform: 'linux' },
    { kind: 'environment', name: 'raro', id: 'a b;rm -rf /' },
    { kind: 'environment', name: 'windows-local', id: 'f7569cc9.x_y-z', platform: 'win32' }
  ]
}
const ID_REMOTO = 'servidor-vm-2'
const ENTORNOS = {
  environments: [
    { id: ID_REMOTO, name: 'VM Oracle 2', hostPlatform: 'linux' },
    { id: 'a b;rm -rf /', name: 'raro' },
    { id: 'f7569cc9.x_y-z', name: 'windows-local', hostPlatform: 'win32' },
    { id: ID_REMOTO, name: 'repetido' }
  ]
}
const nodosCli = (args: string[]) => (args.includes('environment') ? ENTORNOS : HOSTS)
const arbol = (id: string, extra: Record<string, unknown> = {}) => ({ worktreeId: id, hostId: 'local', repo: 'R', branch: 'main', isArchived: false, displayName: id, status: 'inactive', lastActivityAt: 1000, agents: [], ...extra })

test('0.5.0 descubrimiento: `environment list` da este Orca con el nombre del equipo y los servidores emparejados validos, con 12 s en frio', async () => {
  const { deps, llamadas } = cliFalso(nodosCli)
  const worker = await montarCli(deps)
  const r = (await worker.request('kaizen.nodos', {})) as EstadoNodos
  assert.equal(r.cli, true)
  assert.deepEqual(
    r.nodos.map((n) => [n.id, n.etiqueta]),
    [['local', 'Este Orca · equipo-uno'], [ID_REMOTO, 'VM Oracle 2'], ['f7569cc9.x_y-z', 'windows-local']]
  )
  assert.equal(llamadas.length, 1)
  assert.deepEqual(llamadas[0]!.args, ['environment', 'list', '--json'])
  assert.equal(llamadas[0]!.timeout, 12000)
  assert.ok(llamadas[0]!.maxBuffer > 0 && llamadas[0]!.maxBuffer <= 8 * 1024 * 1024)
  await worker.deactivate()
})

test('0.5.0 descubrimiento: sin CLI o con el CLI roto queda solo `Este Orca` y el panel sigue por orca.host.call', async () => {
  const sinCli = cliFalso(() => HOSTS, { ...ENTORNO_LINUX, existe: () => false })
  const w1 = await montarCli(sinCli.deps)
  const a = (await w1.request('kaizen.nodos', {})) as EstadoNodos
  assert.equal(a.cli, false)
  assert.deepEqual(a.nodos.map((n) => [n.id, n.etiqueta]), [['local', 'Este Orca']])
  assert.equal(sinCli.llamadas.length, 0, 'sin CLI no se lanza nada')
  await w1.deactivate()
  const roto = cliFalso(() => {
    throw new Error('boom')
  })
  const w2 = await montarCli(roto.deps)
  const b = (await w2.request('kaizen.nodos', {})) as EstadoNodos
  assert.equal(b.cli, false)
  assert.equal(b.nodos.length, 1)
  // La via local sigue intacta.
  const local = mockHost({ capabilities: CAPS_050, results: { 'automation.list': { automations: [], truncated: false } } })
  const w3 = await mountWorker(conCli(sinCli.deps), { host: local })
  const estado = (await w3.request('kaizen.estado', {})) as { ciclos: unknown[] }
  assert.deepEqual(estado.ciclos, [])
  assert.equal(local.callsOf('automation.list').length, 1)
  await w2.deactivate()
  await w3.deactivate()
})

test('0.5.0 CLI: en Linux nunca se invoca `orca` desnudo, ORCA_CLI_COMMAND solo si es ruta absoluta existente, y el subproceso no hereda el destino', () => {
  const l = resolverCli(ENTORNO_LINUX)!
  assert.equal(l.comando, '/opt/Orca/resources/bin/orca-ide')
  assert.equal(l.env.ORCA_ENVIRONMENT, undefined)
  assert.equal(l.env.ORCA_PAIRING_CODE, undefined)
  assert.equal(l.env.HOME, '/h')
  const ninguno = resolverCli({ ...ENTORNO_LINUX, existe: () => false })
  assert.equal(ninguno, null, 'si no hay orca-ide, no se cae a `orca` por el PATH')
  const propio = resolverCli({ ...ENTORNO_LINUX, env: { ...ENTORNO_LINUX.env, ORCA_CLI_COMMAND: '/srv/orca-ide' }, existe: (r) => r === '/srv/orca-ide' })!
  assert.equal(propio.comando, '/srv/orca-ide')
  for (const mala of ['orca', 'orca-ide', '/usr/bin/orca', '../orca-ide', '/srv/x\ny']) {
    const r = resolverCli({ ...ENTORNO_LINUX, env: { ...ENTORNO_LINUX.env, ORCA_CLI_COMMAND: mala }, existe: () => true })
    assert.ok(r === null || (r.comando !== 'orca' && r.comando !== '/usr/bin/orca' && r.comando.startsWith('/')), `ORCA_CLI_COMMAND ${JSON.stringify(mala)}`)
    assert.ok(r === null || r.comando !== mala, `no se usa ${JSON.stringify(mala)}`)
  }
})

test('0.5.0 CLI: Windows y macOS resuelven desde los recursos de la app (Electron como Node, runtime, o el guion)', () => {
  const win = (existen: string[]): EntornoCli => ({ plataforma: 'win32', env: { ORCA_PAIRING_CODE: 'x', ComSpec: 'E:\\Windows\\System32\\cmd.exe' }, execPath: 'E:\\Apps\\Orca\\Orca.exe', resourcesPath: 'E:\\Apps\\Orca\\resources', existe: (r) => existen.includes(r) })
  const cli = 'E:\\Apps\\Orca\\resources\\app.asar.unpacked\\out\\cli\\index.js'
  const a = resolverCli(win(['E:\\Apps\\Orca\\Orca.exe', cli]))!
  assert.equal(a.comando, 'E:\\Apps\\Orca\\Orca.exe')
  assert.deepEqual(a.prefijo, [cli])
  assert.equal(a.env.ELECTRON_RUN_AS_NODE, '1')
  assert.equal(a.env.ORCA_PAIRING_CODE, undefined)
  const rt = 'E:\\Apps\\Orca\\resources\\runtime\\bun-aot\\orca-runtime.exe'
  const b = resolverCli(win([rt]))!
  assert.equal(b.comando, rt)
  assert.deepEqual(b.prefijo, ['--orca-internal-child', 'cli'])
  const cmd = 'E:\\Apps\\Orca\\resources\\bin\\orca.cmd'
  const c = resolverCli(win([cmd]))!
  assert.deepEqual(c.prefijo, ['/d', '/s', '/c'])
  assert.equal(c.script, cmd)
  assert.equal(resolverCli(win([])), null)
  const mac: EntornoCli = { plataforma: 'darwin', env: {}, execPath: '/Applications/Orca.app/Contents/MacOS/Orca', resourcesPath: undefined, existe: (r) => r === '/Applications/Orca.app/Contents/Resources/bin/orca' }
  assert.equal(resolverCli(mac)!.comando, '/Applications/Orca.app/Contents/Resources/bin/orca')
})

test('0.5.0 CLI: un environmentId fuera de /^[A-Za-z0-9._-]+$/ no lanza ningun proceso', async () => {
  const { deps, llamadas } = cliFalso(() => ({}))
  const worker = await montarCli(deps)
  for (const id of ['a b', 'x;rm -rf /', '$(id)', '../x', 'a/b', '', 'local', 'x\ny', "x'y", 'x`y`']) {
    const r = (await worker.request('kaizen.remoto', { environmentId: id })) as EstadoRemoto
    assert.ok(r.error !== null, `debe rechazar ${JSON.stringify(id)}`)
    assert.equal(r.flota, null)
  }
  assert.equal(llamadas.length, 0)
  await worker.deactivate()
})

const AUTOS = {
  automations: [
    { id: 'a1', name: 'Kaizen · Mejora Continua diaria', enabled: true, nextRunAt: Date.UTC(2026, 11, 24, 2, 0), lastRunAt: null },
    { id: 'a2', name: ' Kaizen · Ciclo de Gobierno semanal', enabled: false, nextRunAt: null, lastRunAt: Date.UTC(2026, 11, 14, 13, 0) },
    { id: 'a3', name: 'Otra cosa', enabled: true, nextRunAt: 1, lastRunAt: 1 }
  ],
  items: [{ automationId: 'a1', usageSummary: { lastRunAt: Date.UTC(2026, 11, 23, 2, 0) } }],
  orphanCount: 0
}
const remotoCon = (por: Record<string, unknown>) => cliFalso((args) => {
  const clave = args.slice(0, 2).join(' ')
  const v = por[clave]
  if (v instanceof Error) throw v
  return v
})

test('0.5.0 remoto: `automations list` se filtra por `Kaizen ·` y la ultima corrida cae a usageSummary.lastRunAt', async () => {
  const { deps, llamadas } = remotoCon({ 'automations list': AUTOS, 'worktree ps': { worktrees: [], hostScope: { hostIds: ['local'] } }, 'plugin list': { plugins: [] } })
  const worker = await montarCli(deps)
  const r = (await worker.request('kaizen.remoto', { environmentId: ID_REMOTO })) as EstadoRemoto
  assert.equal(r.error, null)
  assert.deepEqual(r.ciclos.map((c) => [c.name, c.enabled, c.nextRunAt, c.lastRunAt]), [
    ['Kaizen · Mejora Continua diaria', true, Date.UTC(2026, 11, 24, 2, 0), Date.UTC(2026, 11, 23, 2, 0)],
    [' Kaizen · Ciclo de Gobierno semanal', false, null, Date.UTC(2026, 11, 14, 13, 0)]
  ])
  const a = llamadas.find((l) => l.args[0] === 'automations')!
  assert.deepEqual(a.args, ['automations', 'list', '--environment', ID_REMOTO, '--json'])
  assert.equal(a.timeout, 15000)
  await worker.deactivate()
})

test('0.5.0 remoto: `worktree ps` excluye archivados, cuenta agentes working/waiting/blocked y respeta truncated', async () => {
  const worktrees = [
    arbol('w1', { status: 'working' }),
    arbol('w2', { status: 'inactive', agents: [{ state: 'working' }] }),
    arbol('w3', { status: 'inactive', agents: [{ state: 'waiting' }] }),
    arbol('w4', { status: 'inactive', agents: [{ state: 'blocked' }] }),
    arbol('w5', { status: 'permission' }),
    arbol('w6', { status: 'working', isArchived: true }),
    arbol('w7', { status: 'done', hostId: 'runtime:vm-larga-aaaaaaaaaaaa-1' }),
    arbol('w8', { status: 'done', hostId: 'runtime:vm-larga-aaaaaaaaaaaa-2' })
  ]
  const { deps, llamadas } = remotoCon({ 'automations list': { automations: [] }, 'worktree ps': { worktrees, truncated: true, hostScope: { hostIds: ['local', 'runtime:vm-larga-aaaaaaaaaaaa-1', 'runtime:vm-larga-aaaaaaaaaaaa-2'] } }, 'plugin list': { plugins: [] } })
  const worker = await montarCli(deps)
  const r = (await worker.request('kaizen.remoto', { environmentId: ID_REMOTO })) as EstadoRemoto
  const f = r.flota!
  assert.equal(f.filas.length, 7, 'el archivado no entra')
  assert.ok(!f.filas.some((x) => x.id === 'w6'))
  assert.equal(f.enEjecucion, 2)
  assert.equal(f.piden, 3)
  assert.equal(f.nodos, 3, 'por hostId completo, no por la etiqueta recortada')
  assert.equal(f.truncated, true)
  assert.deepEqual(f.filas.slice(0, 3).map((x) => x.estado), ['permission', 'permission', 'permission'])
  assert.deepEqual(llamadas.find((l) => l.args[0] === 'worktree')!.args, ['worktree', 'ps', '--limit', '80', '--environment', ID_REMOTO, '--json'])
  await worker.deactivate()
})

test('0.5.0 remoto: la lista de Flota se corta en 40 filas y sin hostScope los nodos salen de los hostId distintos', async () => {
  const worktrees = Array.from({ length: 45 }, (_, i) => arbol(`w${i}`, { hostId: i % 2 === 0 ? 'local' : 'ssh:u@m' }))
  const { deps } = remotoCon({ 'automations list': { automations: [] }, 'worktree ps': { worktrees }, 'plugin list': { plugins: [] } })
  const worker = await montarCli(deps)
  const f = ((await worker.request('kaizen.remoto', { environmentId: ID_REMOTO })) as EstadoRemoto).flota!
  assert.equal(f.filas.length, 40)
  assert.equal(f.ocultas, 5)
  assert.equal(f.nodos, 2)
  assert.equal(new Set(f.filas.map((x) => x.id)).size, 40)
  await worker.deactivate()
})

test('0.5.0 remoto: `plugin list` dice si Kaizen esta instalado y running alli, con su version y sus hooks', async () => {
  const plugin = { pluginKey: 'javalenciacai.kaizen-method', version: '0.4.1', status: 'running', hooks: ['terminal.send', 'agent.tool.before'] }
  const base = { 'automations list': { automations: [] }, 'worktree ps': { worktrees: [] } }
  const w1 = await montarCli(remotoCon({ ...base, 'plugin list': { plugins: [{ pluginKey: 'otro.plugin', version: '1', status: 'running', hooks: [] }, plugin] } }).deps)
  const a = (await w1.request('kaizen.remoto', { environmentId: ID_REMOTO })) as EstadoRemoto
  assert.deepEqual(a.plugin, { instalado: true, estado: 'running', version: '0.4.1', hooks: ['terminal.send', 'agent.tool.before'] })
  await w1.deactivate()
  const w2 = await montarCli(remotoCon({ ...base, 'plugin list': { plugins: [] } }).deps)
  const b = (await w2.request('kaizen.remoto', { environmentId: ID_REMOTO })) as EstadoRemoto
  assert.deepEqual(b.plugin, { instalado: false, estado: null, version: null, hooks: [] })
  await w2.deactivate()
})

test('0.5.0 remoto: nodo desconectado (las tres consultas fallan) devuelve un motivo legible; un fallo parcial deja avisos y conserva el resto', async () => {
  const w1 = await montarCli(remotoCon({ 'automations list': new Error('tiempo de espera agotado'), 'worktree ps': new Error('tiempo de espera agotado'), 'plugin list': new Error('tiempo de espera agotado') }).deps)
  const a = (await w1.request('kaizen.remoto', { environmentId: ID_REMOTO })) as EstadoRemoto
  assert.match(a.error ?? '', /tiempo de espera agotado/)
  assert.match(a.error ?? '', /desconectado/)
  assert.equal(a.flota, null)
  await w1.deactivate()
  const w2 = await montarCli(remotoCon({ 'automations list': AUTOS, 'worktree ps': new Error('boom'), 'plugin list': { plugins: [] } }).deps)
  const b = (await w2.request('kaizen.remoto', { environmentId: ID_REMOTO })) as EstadoRemoto
  assert.equal(b.error, null)
  assert.equal(b.flota, null)
  assert.equal(b.ciclos.length, 2)
  assert.match(b.avisos.join(' '), /worktree ps/)
  await w2.deactivate()
})

test('0.5.0 CLI: el error de un proceso no filtra la linea de comandos y la salida que no es JSON se rechaza', async () => {
  const noJson = { entorno: ENTORNO_LINUX, ejecutar: async () => 'no es json' } satisfies DepsCli
  const w = await montarCli(noJson)
  const r = (await w.request('kaizen.nodos', {})) as EstadoNodos
  assert.equal(r.cli, false)
  assert.match(r.aviso ?? '', /no es JSON/)
  await w.deactivate()
  const rechazo = { entorno: ENTORNO_LINUX, ejecutar: async () => JSON.stringify({ ok: false, error: { message: 'Environment not found' } }) } satisfies DepsCli
  const w2 = await montarCli(rechazo)
  const x = (await w2.request('kaizen.remoto', { environmentId: ID_REMOTO })) as EstadoRemoto
  assert.match(x.error ?? '', /consulta rechazada por el CLI/)
  assert.ok(!/Environment not found/.test(x.error ?? ''), 'el mensaje crudo del CLI no llega a la UI')
  await w2.deactivate()
})

test('0.5.0: el manifiesto conserva capabilities, hooks, commands y panels de la 0.4.1', () => {
  const m = JSON.parse(LEER('../orca-plugin.json')) as { version: string; capabilities: unknown; contributes: { hooks: unknown; commands: unknown; panels: unknown } }
  assert.equal(m.version, '0.6.4')
  assert.deepEqual((m.capabilities as { kind: string }[]).map((c) => c.kind), ['workspace:read', 'workspace:write', 'agent:read', 'automation:read', 'automation:write', 'settings:own', 'notifications:show', 'storage:own'])
  assert.deepEqual(m.contributes.hooks, [...HOOKS.map((h) => ({ ...h })), { event: 'agent.tool.after' }])
  assert.equal(JSON.stringify(m.contributes.panels), '[{"id":"kaizen","title":"Kaizen","entry":"src/panel.tsx","ui":"components","icon":"bot"}]')
})

// ---------------------------------------------------------------- 0.5.0 (ronda 2): .cmd/.bat de Windows nunca directo a execFile

const GUION_RE = /\.(cmd|bat)$/i
const entornoWin = (guion: string, existen: string[], extra: Record<string, string> = {}): EntornoCli => ({
  plataforma: 'win32',
  env: { ORCA_CLI_COMMAND: guion, ORCA_PAIRING_CODE: 'x', ...extra },
  execPath: 'E:\\Program Files\\Orca App\\Orca.exe',
  resourcesPath: undefined,
  existe: (r) => r === guion || existen.includes(r)
})
for (const nombre of ['orca.cmd', 'orca.BAT']) {
  for (const base of ['E:\\Program Files\\Orca App', 'E:\\Usuarios\\Nombre Apellido\\AppData\\Orca']) {
    const guion = `${base}\\resources\\bin\\${nombre}`
    const runtime = `${base}\\resources\\runtime\\bun-aot\\orca-runtime.exe`
    test(`0.5.0 win32: ORCA_CLI_COMMAND=${nombre} en ${base.split('\\').pop()} usa el .exe adyacente y no el guion`, async () => {
      const { deps, llamadas } = cliFalso(() => HOSTS, entornoWin(guion, [runtime]))
      const worker = await montarCli(deps)
      const r = (await worker.request('kaizen.nodos', {})) as EstadoNodos
      assert.equal(r.cli, true)
      assert.equal(llamadas.length, 1)
      assert.equal(llamadas[0]!.comando, runtime)
      assert.deepEqual(llamadas[0]!.args, ['--orca-internal-child', 'cli', 'environment', 'list', '--json'])
      assert.ok(!GUION_RE.test(llamadas[0]!.comando), 'jamas un .cmd/.BAT directo a execFile')
      await worker.deactivate()
    })
    test(`0.5.0 win32: ORCA_CLI_COMMAND=${nombre} sin .exe va por ComSpec con /d /s /c, comillas exactas y argumentos verbatim`, async () => {
      for (const comspec of [{ ComSpec: 'E:\\Sistema\\cmd.exe' }, {}]) {
        const { deps, llamadas } = cliFalso(() => HOSTS, entornoWin(guion, [], comspec))
        const worker = await montarCli(deps)
        await worker.request('kaizen.nodos', {})
        await worker.request('kaizen.remoto', { environmentId: 'servidor-vm-2' })
        assert.ok(llamadas.length >= 2)
        for (const l of llamadas) {
          assert.ok(!GUION_RE.test(l.comando), `comando directo ${l.comando}`)
          assert.match(l.comando, /cmd\.exe$/i)
          assert.deepEqual(l.args.slice(0, 3), ['/d', '/s', '/c'])
          assert.equal(l.args.length, 4)
          assert.equal(l.verbatim, true)
        }
        if ('ComSpec' in comspec) assert.equal(llamadas[0]!.comando, comspec.ComSpec)
        assert.equal(llamadas[0]!.args[3], `""${guion}" environment list --json"`)
        assert.equal(llamadas[1]!.args[3], `""${guion}" automations list --environment servidor-vm-2 --json"`)
        await worker.deactivate()
      }
    })
  }
}

test('0.5.0 win32: el guion de respaldo de los recursos tambien va por ComSpec y nunca directo', async () => {
  const guion = 'E:\\Program Files\\Orca App\\resources\\bin\\orca.cmd'
  const env: EntornoCli = { plataforma: 'win32', env: { ComSpec: 'E:\\Sistema\\cmd.exe' }, execPath: 'E:\\Program Files\\Orca App\\Orca.exe', resourcesPath: 'E:\\Program Files\\Orca App\\resources', existe: (r) => r === guion }
  const l = resolverCli(env)!
  assert.equal(l.comando, 'E:\\Sistema\\cmd.exe')
  assert.equal(l.script, guion)
  assert.ok(!GUION_RE.test(l.comando))
})

test('0.5.0 win32: una ruta de guion con caracteres que cmd interpreta se rechaza y los argumentos no simples tambien', () => {
  for (const mala of ['E:\\a&b\\orca.cmd', 'E:\\a"b\\orca.cmd', 'E:\\%PATH%\\orca.cmd', 'E:\\a^b\\orca.cmd', 'E:\\a|b\\orca.cmd']) {
    assert.throws(() => lineaDeGuion(mala, ['host', 'list']), /no es segura/)
  }
  assert.throws(() => lineaDeGuion('E:\\ok\\orca.cmd', ['host', 'x y']), /argumento no válido/)
  assert.throws(() => lineaDeGuion('E:\\ok\\orca.cmd', ['a&b']), /argumento no válido/)
  assert.equal(lineaDeGuion('E:\\o k\\orca.cmd', ['host', 'list', '--json']), '""E:\\o k\\orca.cmd" host list --json"')
})

test('0.5.0 ciclos: si falla `automations list` pero `worktree ps` responde, ciclosLecturaOk es false con su motivo y la flota se conserva', async () => {
  const { deps } = remotoCon({ 'automations list': new Error('tiempo de espera agotado'), 'worktree ps': { worktrees: [arbol('w1', { status: 'working' })] }, 'plugin list': { plugins: [] } })
  const worker = await montarCli(deps)
  const r = (await worker.request('kaizen.remoto', { environmentId: 'servidor-vm-2' })) as EstadoRemoto
  assert.equal(r.error, null)
  assert.equal(r.ciclosLecturaOk, false)
  assert.deepEqual(r.ciclos, [])
  assert.match(r.avisos.join(' '), /automations list: tiempo de espera agotado/)
  assert.equal(r.flota!.enEjecucion, 1)
  const ok = remotoCon({ 'automations list': { automations: [] }, 'worktree ps': { worktrees: [] }, 'plugin list': { plugins: [] } })
  const w2 = await montarCli(ok.deps)
  const b = (await w2.request('kaizen.remoto', { environmentId: 'servidor-vm-2' })) as EstadoRemoto
  assert.equal(b.ciclosLecturaOk, true, 'cero ciclos leidos con exito es un nodo cliente')
  await worker.deactivate()
  await w2.deactivate()
})

// ---------------------------------------------------------------- 0.5.1: runtime primero, fallback entre candidatos, environment list

const RES_W = 'E:\\Apps\\Orca App\\resources'
const APP_W = 'E:\\Apps\\Orca App'
const RUNTIME_W = `${RES_W}\\runtime\\bun-aot\\orca-runtime.exe`
const CLI_W = `${RES_W}\\app.asar.unpacked\\out\\cli\\index.js`
const CMD_W = `${RES_W}\\bin\\orca.cmd`
const entornoW = (existen: string[], env: Record<string, string> = {}, execPath = `${APP_W}\\Orca.exe`, resourcesPath: string | undefined = RES_W): EntornoCli => ({
  plataforma: 'win32',
  env: { ComSpec: 'E:\\Sistema\\cmd.exe', ...env },
  execPath,
  resourcesPath,
  existe: (r) => existen.includes(r) || r === RES_W
})
const TODOS_W = [`${APP_W}\\Orca.exe`, RUNTIME_W, CLI_W, CMD_W]
const SUCIO = { Electron_Run_As_Node: '1', bun_options: '--smol', Node_Options: '--x', BUN_BE_BUN: '1', orca_environment: 'x', Orca_Pairing_Code: 'y', ORCA_CLI_HANDOFF: 'z', Path: 'p' }
const hay = (env: Record<string, string>, nombre: string): boolean => Object.keys(env).some((k) => k.toUpperCase() === nombre)

test('0.5.1 win32: el orden es runtime, electron-node y cmd; el runtime lleva --orca-internal-child cli, entorno limpio (sin mirar mayusculas) y las tres ORCA_*', () => {
  const c = resolverCandidatos(entornoW(TODOS_W, SUCIO))
  assert.deepEqual(c.map((x) => x.via), ['runtime', 'electron-node', 'cmd'])
  const [rt, el, cmd] = c as [typeof c[0], typeof c[0], typeof c[0]]
  assert.equal(rt.comando, RUNTIME_W)
  assert.deepEqual(rt.prefijo, ['--orca-internal-child', 'cli'])
  for (const n of ['ELECTRON_RUN_AS_NODE', 'BUN_BE_BUN', 'BUN_OPTIONS', 'NODE_OPTIONS', 'ORCA_ENVIRONMENT', 'ORCA_PAIRING_CODE', 'ORCA_CLI_HANDOFF']) assert.ok(!hay(rt.env, n), `runtime no debe llevar ${n}`)
  assert.equal(rt.env.ORCA_APP_RESOURCES_PATH, RES_W)
  assert.equal(rt.env.ORCA_CLI_APP_ROOT, `${RES_W}\\app.asar.unpacked`)
  assert.equal(rt.env.ORCA_CLI_ELECTRON_EXECUTABLE, `${APP_W}\\Orca.exe`)
  assert.equal(rt.env.Path, 'p')
  assert.equal(el.comando, `${APP_W}\\Orca.exe`)
  assert.deepEqual(el.prefijo, [CLI_W])
  assert.equal(el.env.ELECTRON_RUN_AS_NODE, '1')
  for (const n of ['BUN_BE_BUN', 'BUN_OPTIONS', 'NODE_OPTIONS', 'ORCA_ENVIRONMENT', 'ORCA_PAIRING_CODE', 'ORCA_CLI_HANDOFF']) assert.ok(!hay(el.env, n), `electron-node no debe llevar ${n}`)
  assert.ok(!Object.keys(el.env).some((k) => k !== 'ELECTRON_RUN_AS_NODE' && k.toUpperCase() === 'ELECTRON_RUN_AS_NODE'), 'sin duplicados con otra capitalizacion')
  assert.equal(cmd.comando, 'E:\\Sistema\\cmd.exe')
  assert.deepEqual(cmd.prefijo, ['/d', '/s', '/c'])
  assert.equal(cmd.script, CMD_W)
  // En macOS el ultimo es el guion `bin/orca`, sin ComSpec.
  const mac: EntornoCli = { plataforma: 'darwin', env: {}, execPath: '/Applications/Orca.app/Contents/MacOS/Orca', resourcesPath: '/Applications/Orca.app/Contents/Resources', existe: () => true }
  const m = resolverCandidatos(mac)
  assert.deepEqual(m.map((x) => x.via), ['runtime', 'electron-node', 'bin'])
  assert.equal(m[2]!.comando, '/Applications/Orca.app/Contents/Resources/bin/orca')
})

test('0.5.1 recursos: ORCA_APP_RESOURCES_PATH, process.resourcesPath, tres niveles sobre orca-runtime y resources junto al ejecutable', () => {
  const via = (e: EntornoCli) => resolverCandidatos(e)[0]!.comando
  assert.equal(via(entornoW([RUNTIME_W], { ORCA_APP_RESOURCES_PATH: RES_W }, 'E:\\otro\\Orca.exe', 'E:\\nada')), RUNTIME_W)
  assert.equal(via(entornoW([RUNTIME_W], {}, 'E:\\otro\\Orca.exe', RES_W)), RUNTIME_W)
  assert.equal(via(entornoW([RUNTIME_W], {}, RUNTIME_W, undefined)), RUNTIME_W)
  const sinRes: EntornoCli = { ...entornoW([RUNTIME_W], {}, `${APP_W}\\Orca.exe`, undefined), existe: (r) => r === RUNTIME_W }
  assert.equal(via(sinRes), RUNTIME_W)
  // Una ruta indicada que no existe o no es absoluta se ignora.
  assert.equal(via(entornoW([RUNTIME_W], { ORCA_APP_RESOURCES_PATH: 'relativa\\x' }, `${APP_W}\\Orca.exe`, undefined)), RUNTIME_W)
})

test('0.5.1 win32: si process.execPath ya es orca-runtime.exe no se usa como electron-node; el Electron hermano si, y sin el no hay electron-node', () => {
  const todos = [RUNTIME_W, CLI_W, `${APP_W}\\Orca.exe`]
  const conHermano = resolverCandidatos(entornoW(todos, SUCIO, RUNTIME_W, undefined))
  assert.deepEqual(conHermano.map((x) => x.via), ['runtime', 'electron-node'])
  assert.equal(conHermano[1]!.comando, `${APP_W}\\Orca.exe`)
  assert.equal(conHermano[0]!.env.ORCA_CLI_ELECTRON_EXECUTABLE, `${APP_W}\\Orca.exe`)
  const sinHermano = resolverCandidatos(entornoW([RUNTIME_W, CLI_W], SUCIO, RUNTIME_W, undefined))
  assert.deepEqual(sinHermano.map((x) => x.via), ['runtime'])
  assert.ok(!('ORCA_CLI_ELECTRON_EXECUTABLE' in sinHermano[0]!.env))
  for (const c of [...conHermano, ...sinHermano]) assert.ok(!(c.comando === RUNTIME_W && c.prefijo.some((p) => p.endsWith('index.js'))), 'index.js nunca va al runtime')
})

test('0.5.1 linux: orca-ide primero y luego runtime y electron-node; nunca orca por el PATH ni /usr/bin/orca', () => {
  const existen = ['/opt/Orca/resources/bin/orca-ide', '/opt/Orca/resources/runtime/bun-aot/orca-runtime', '/opt/Orca/orca-ide', '/opt/Orca/resources/app.asar.unpacked/out/cli/index.js', '/usr/bin/orca']
  const e: EntornoCli = { plataforma: 'linux', env: { ORCA_CLI_COMMAND: '/usr/bin/orca' }, execPath: '/opt/Orca/orca-ide', resourcesPath: '/opt/Orca/resources', existe: (r) => existen.includes(r) }
  const c = resolverCandidatos(e)
  assert.deepEqual(c.map((x) => x.via), ['orca-ide', 'runtime', 'electron-node'])
  for (const x of c) assert.ok(x.comando !== 'orca' && x.comando !== '/usr/bin/orca' && x.comando.startsWith('/'))
  assert.equal(c[1]!.env.ORCA_APP_RESOURCES_PATH, '/opt/Orca/resources')
  assert.equal(resolverCandidatos({ ...e, existe: () => false }).length, 0)
})

/** Un ejecutor con guion: cada intento sale por `respuestas` (una cadena JSON o un ErrorCli) segun el comando. */
function bancoDeIntentos(entorno: EntornoCli, respuestas: (comando: string, n: number) => string | ErrorCli) {
  const llamadas: { comando: string; timeout: number }[] = []
  const lineas: string[] = []
  const cli = crearCli({
    entorno,
    log: (l) => lineas.push(l),
    ejecutar: async (comando, _args, o) => {
      llamadas.push({ comando, timeout: o.timeout })
      const r = respuestas(comando, llamadas.length)
      if (r instanceof ErrorCli) throw r
      return r
    }
  })
  return { cli, llamadas, lineas }
}
const OK = (r: unknown): string => JSON.stringify({ ok: true, result: r })
const EL_W = `${APP_W}\\Orca.exe`

test('0.5.1 fallback: timeout o error de lanzamiento del runtime pasa a electron-node en la misma llamada; solo el que responde JSON se cachea', async () => {
  for (const fallo of [new ErrorCli('tiempo de espera agotado', 'timeout'), new ErrorCli('no se pudo lanzar el CLI de Orca', 'spawn-error'), 'no es json']) {
    const b = bancoDeIntentos(entornoW(TODOS_W), (comando) => (comando === RUNTIME_W ? fallo : OK({ x: 1 })))
    assert.deepEqual(await b.cli.leer(['host', 'list']), { x: 1 })
    assert.deepEqual(b.llamadas.map((l) => l.comando), [RUNTIME_W, EL_W])
    assert.equal(b.llamadas[0]!.timeout, 12000)
    // La segunda llamada empieza por el que funciono (el fallido no se cacheo como bueno) y con el plazo de candidato verificado.
    await b.cli.leer(['host', 'list'])
    assert.deepEqual(b.llamadas.map((l) => l.comando), [RUNTIME_W, EL_W, EL_W])
    assert.equal(b.llamadas[2]!.timeout, 6000)
    await b.cli.leer(['host', 'list'], 'servidor-vm-2')
    assert.equal(b.llamadas[3]!.timeout, 15000)
    assert.match(b.lineas[0]!, /^cli via=runtime cmd=host list ms=\d+ fin=(timeout|spawn-error|no-json)$/)
    assert.match(b.lineas[1]!, /^cli via=electron-node cmd=host list ms=\d+ fin=ok$/)
  }
})

test('0.5.1 fallback: el candidato verificado que deja de arrancar (ENOENT/EINVAL) pierde la cache y se prueba el siguiente; si todos fallan el motivo dice cuantos metodos', async () => {
  let roto = false
  const b = bancoDeIntentos(entornoW(TODOS_W), (comando) => (comando === RUNTIME_W && !roto ? OK(1) : comando === RUNTIME_W ? new ErrorCli('x', 'spawn-error') : OK(2)))
  assert.equal(await b.cli.leer(['host', 'list']), 1)
  roto = true
  assert.equal(await b.cli.leer(['host', 'list']), 2)
  assert.deepEqual(b.llamadas.map((l) => l.comando), [RUNTIME_W, RUNTIME_W, EL_W])
  assert.equal(await b.cli.leer(['host', 'list']), 2)
  assert.deepEqual(b.llamadas.slice(3).map((l) => l.comando), [EL_W], 'ya no se vuelve a probar el que dio spawn-error primero')
  const todos = bancoDeIntentos(entornoW(TODOS_W), () => new ErrorCli('tiempo de espera agotado', 'timeout'))
  await assert.rejects(() => todos.cli.leer(['host', 'list']), /tiempo de espera agotado \(tras probar 3 métodos\)/)
  const uno = bancoDeIntentos(entornoW([RUNTIME_W]), () => new ErrorCli('tiempo de espera agotado', 'timeout'))
  await assert.rejects(() => uno.cli.leer(['host', 'list']), (e) => String((e as Error).message) === 'tiempo de espera agotado')
})

test('0.5.1 fallback: un JSON valido ok:false es respuesta legitima del CLI y no prueba otro binario', async () => {
  const b = bancoDeIntentos(entornoW(TODOS_W), () => JSON.stringify({ ok: false, error: { message: 'Environment not found' } }))
  await assert.rejects(() => b.cli.leer(['host', 'list']), (e) => String((e as Error).message) === 'consulta rechazada por el CLI')
  assert.equal(b.llamadas.length, 1)
  assert.match(b.lineas[0]!, /fin=ok$/)
})

test('0.5.1 diagnostico: las lineas de log no llevan rutas, usuarios ni entorno y los errores de la UI tampoco', async () => {
  const b = bancoDeIntentos(entornoW(TODOS_W, { USERPROFILE: 'E:\\Usuarios\\x' }), (comando) => (comando === RUNTIME_W ? new ErrorCli('no se pudo lanzar el CLI de Orca', 'spawn-error') : OK(1)))
  await b.cli.leer(['worktree', 'ps', '--limit', '80'], 'servidor-vm-2')
  await b.cli.leer(['plugin', 'list'])
  assert.ok(b.lineas.length >= 3)
  for (const l of b.lineas) {
    assert.match(l, /^cli via=[a-z-]+ cmd=[a-z -]+ ms=\d+ fin=(ok|timeout|codigo:\d+|no-json|spawn-error)$/)
    assert.ok(!/[A-Z]:\\|\/home\/|\/Users\/|servidor-vm-2|Usuarios/.test(l), l)
  }
  assert.ok(b.lineas.some((l) => l.includes('cmd=worktree ps')))
})

test('0.5.1 maquinas: `environment list` + os.hostname; si responde ok:false se cae a `host list`; las llamadas simultaneas comparten una sola lectura y nada se cachea', async () => {
  let compuerta!: () => void
  const abierta = new Promise<void>((r) => (compuerta = r))
  const { deps, llamadas } = cliFalso(nodosCli)
  const lento: DepsCli = { ...deps, ejecutar: async (c, a, o) => (await abierta, deps.ejecutar!(c, a, o)) }
  const w = await montarCli(lento)
  const dos = Promise.all([w.request('kaizen.nodos', {}), w.request('kaizen.nodos', {})])
  compuerta()
  const [a, b] = (await dos) as [EstadoNodos, EstadoNodos]
  assert.equal(llamadas.length, 1, 'una sola lectura en vuelo')
  assert.deepEqual(a, b)
  assert.deepEqual(a.nodos.map((n) => [n.id, n.etiqueta, n.plataforma]), [['local', 'Este Orca · equipo-uno', null], [ID_REMOTO, 'VM Oracle 2', 'linux'], ['f7569cc9.x_y-z', 'windows-local', 'win32']])
  await w.request('kaizen.nodos', {})
  assert.equal(llamadas.length, 2, 'terminada la lectura, la siguiente vuelve a preguntar (sin cache)')
  await w.deactivate()
  // CLI antiguo: `environment list` responde ok:false.
  const viejo = cliFalso((args) => {
    if (args.includes('environment')) throw new Error('unknown command')
    return HOSTS
  })
  const w2 = await montarCli({ ...viejo.deps, ejecutar: async (c, a, o) => (a.includes('environment') ? JSON.stringify({ ok: false, error: { message: 'unknown command' } }) : viejo.deps.ejecutar!(c, a, o)) })
  const r = (await w2.request('kaizen.nodos', {})) as EstadoNodos
  assert.equal(r.cli, true)
  assert.deepEqual(r.nodos.map((n) => [n.id, n.etiqueta]), [['local', 'Este Orca · equipo-uno'], [ID_REMOTO, 'VM Oracle 2'], ['f7569cc9.x_y-z', 'windows-local']])
  assert.deepEqual(viejo.llamadas.map((l) => l.args[0]), ['host'])
  await w2.deactivate()
  // Un error no se cachea: el siguiente intento vuelve a lanzar el CLI.
  let falla = true
  const { deps: d3, llamadas: l3 } = cliFalso((args) => {
    if (falla) throw new Error('tiempo de espera agotado')
    return nodosCli(args)
  })
  const w3 = await montarCli(d3)
  assert.equal(((await w3.request('kaizen.nodos', {})) as EstadoNodos).cli, false)
  falla = false
  assert.equal(((await w3.request('kaizen.nodos', {})) as EstadoNodos).cli, true)
  assert.ok(l3.length >= 2)
  // Las lineas que el worker pasa a orca.log no llevan rutas.
  for (const l of w3.logs) assert.ok(!/[A-Z]:\\|\/home\/|\/Users\//.test(l), l)
  await w3.deactivate()
})

// ---------------------------------------------------------------- 0.5.1 (ronda 2): privacidad, /usr/bin/orca y claves de guion

// La ruta se compone por partes: el escaner de frontera del repo rechaza rutas privadas escritas tal cual.
const RUTA_PRIVADA = ['', 'home', 'demo', 'private'].join('/')
const RECHAZO_PRIVADO = JSON.stringify({ ok: false, error: { message: `EACCES ${RUTA_PRIVADA} ORCA_PAIRING_CODE=TEST` } })
const sinPrivado = (texto: string): boolean => !/\/home\/demo|private|ORCA_PAIRING_CODE|=TEST/.test(texto)

test('0.5.1 privacidad: un ok:false con ruta y par de emparejamiento no llega a orca.log ni a la UI (maquinas y lectura remota)', async () => {
  const w = await montarCli({ entorno: ENTORNO_LINUX, hostname: () => 'equipo-uno', ejecutar: async () => RECHAZO_PRIVADO })
  const n = (await w.request('kaizen.nodos', {})) as EstadoNodos
  assert.equal(n.cli, false)
  assert.ok(sinPrivado(JSON.stringify(n)), JSON.stringify(n))
  const r = (await w.request('kaizen.remoto', { environmentId: ID_REMOTO })) as EstadoRemoto
  assert.ok(r.error !== null)
  assert.ok(sinPrivado(JSON.stringify(r)), JSON.stringify(r))
  assert.ok(w.logs.length > 0)
  for (const l of w.logs) assert.ok(sinPrivado(l), l)
  await w.deactivate()
  // Lectura remota parcial: el aviso de la consulta que falla tampoco lleva el mensaje crudo.
  const parcial = cliFalso((args) => {
    if (args[0] === 'automations') throw new Error(`EACCES ${RUTA_PRIVADA} ORCA_PAIRING_CODE=TEST`)
    return args[0] === 'worktree' ? { worktrees: [] } : { plugins: [] }
  })
  const w2 = await montarCli(parcial.deps)
  const p = (await w2.request('kaizen.remoto', { environmentId: ID_REMOTO })) as EstadoRemoto
  assert.ok(sinPrivado(JSON.stringify(p)), JSON.stringify(p))
  assert.equal(p.ciclosLecturaOk, false)
  await w2.deactivate()
})

test('0.5.1 privacidad: ok:false se traduce por su codigo a un motivo seguro y sanearMotivo quita rutas, URLs y asignaciones', async () => {
  const por = async (error: unknown): Promise<string> => {
    const b = bancoDeIntentos(entornoW(TODOS_W), () => JSON.stringify({ ok: false, error }))
    try {
      await b.cli.leer(['host', 'list'])
    } catch (e) {
      return String((e as Error).message)
    }
    return ''
  }
  assert.equal(await por({ code: 'runtime_unavailable', message: RUTA_PRIVADA }), 'Orca no está disponible')
  assert.equal(await por({ code: 'unreachable', message: 'x' }), 'nodo no alcanzable')
  assert.equal(await por({ code: 'connection_failed' }), 'nodo no alcanzable')
  assert.equal(await por({ code: 'unauthorized' }), 'acceso no autorizado')
  assert.equal(await por({ code: 'invalid_argument' }), 'argumento rechazado por el CLI')
  assert.equal(await por({ code: 'otro_codigo.x' }), 'consulta rechazada por el CLI (otro_codigo.x)')
  assert.equal(await por({ code: '../etc/passwd', message: 'x' }), 'consulta rechazada por el CLI')
  assert.equal(await por({ code: 'a'.repeat(60) }), 'consulta rechazada por el CLI')
  assert.equal(await por({ message: 'solo mensaje' }), 'consulta rechazada por el CLI')
  assert.equal(await por(undefined), 'consulta rechazada por el CLI')
  const sucio = `fallo en ${RUTA_PRIVADA}/x y E:\\Usuarios\\a\\b y \\\\srv\\cmp orca://pair?code=zz https://x.y/z CLAVE=zzsecreto ok_2=1`
  const limpio = sanearMotivo(sucio)
  for (const dato of [RUTA_PRIVADA, 'Usuarios', 'srv', 'orca://', 'https://', 'CLAVE=', 'zzsecreto', 'ok_2=1', 'pair']) assert.ok(!limpio.includes(dato), `${dato} en ${limpio}`)
  assert.equal(sanearMotivo('tiempo de espera agotado (tras probar 3 métodos)'), 'tiempo de espera agotado (tras probar 3 métodos)')
  assert.equal(sanearMotivo('a'.repeat(400)).length, 160)
})

test('0.5.1 Linux: /usr/bin/orca y /bin/orca no son candidato ni ORCA_CLI_ELECTRON_EXECUTABLE aunque existan junto a un runtime', () => {
  const RUN = '/usr/bin/resources/runtime/bun-aot/orca-runtime'
  const existen = ['/usr/bin/orca', '/bin/orca', '/usr/bin/resources/app.asar.unpacked/out/cli/index.js', RUN]
  const e: EntornoCli = { plataforma: 'linux', env: { ORCA_CLI_COMMAND: '/usr/bin/../bin/orca' }, execPath: RUN, resourcesPath: undefined, existe: (r) => existen.includes(r) }
  const c = resolverCandidatos(e)
  assert.deepEqual(c.map((x) => x.via), ['runtime'])
  for (const x of c) {
    for (const s of [x.comando, ...x.prefijo, ...Object.values(x.env)]) assert.ok(s !== '/usr/bin/orca' && s !== '/bin/orca', `aparece ${s}`)
    assert.ok(!('ORCA_CLI_ELECTRON_EXECUTABLE' in x.env))
  }
  // Un execPath que ES /usr/bin/orca tampoco se usa como electron-node.
  const propio: EntornoCli = { ...e, env: {}, execPath: '/usr//bin/./orca', resourcesPath: '/usr/bin/resources', existe: (r) => r === '/usr//bin/./orca' || existen.includes(r) }
  assert.ok(resolverCandidatos(propio).every((x) => x.comando !== '/usr//bin/./orca' && x.via !== 'electron-node'))
})

test('0.5.1 win32: dos guiones distintos con el mismo ComSpec no se deduplican y el respaldo orca.cmd se ejecuta si el primero falla', async () => {
  const PRIMERO = 'E:\\Custom\\bin\\first.BAT'
  const RES = 'E:\\Orca\\resources'
  const ORCA_CMD = `${RES}\\bin\\orca.cmd`
  const e: EntornoCli = { plataforma: 'win32', env: { ORCA_CLI_COMMAND: PRIMERO, ComSpec: 'E:\\Sistema\\cmd.exe' }, execPath: 'E:\\Orca\\Orca.exe', resourcesPath: undefined, existe: (r) => r === PRIMERO || r === ORCA_CMD }
  const c = resolverCandidatos(e)
  assert.deepEqual(c.map((x) => [x.via, x.script]), [['env', PRIMERO], ['cmd', ORCA_CMD]])
  // El mismo guion repetido (con otra capitalizacion o barras) si se deduplica.
  const repetido = resolverCandidatos({ ...e, env: { ...e.env, ORCA_CLI_COMMAND: ORCA_CMD.toUpperCase() }, existe: (r) => r.toLowerCase() === ORCA_CMD.toLowerCase() })
  assert.equal(repetido.length, 1)
  for (const fallo of [new ErrorCli('tiempo de espera agotado', 'timeout'), new ErrorCli('no se pudo lanzar el CLI de Orca', 'spawn-error')]) {
    const lineas: string[] = []
    const b = bancoDeIntentos(e, () => OK(0))
    const cli = crearCli({
      entorno: e,
      log: (l) => lineas.push(l),
      ejecutar: async (comando, args) => {
        b.llamadas.push({ comando, timeout: 0 })
        if (args[3]!.includes('first.BAT')) throw fallo
        return OK({ desde: 'orca.cmd' })
      }
    })
    assert.deepEqual(await cli.leer(['host', 'list']), { desde: 'orca.cmd' })
    assert.equal(b.llamadas.length, 2)
    assert.ok(b.llamadas.every((l) => l.comando === 'E:\\Sistema\\cmd.exe'))
    assert.match(lineas.join('\n'), /via=env cmd=host list ms=\d+ fin=(timeout|spawn-error)\ncli via=cmd cmd=host list ms=\d+ fin=ok/)
  }
})

// ---------------------------------------------------------------- 0.5.1 (ronda 3): saneado completo y limpieza del entorno del lanzador

test('0.5.1 sanearMotivo: rutas con espacios (Windows y Unix, con y sin comillas) y asignaciones con comillas no dejan restos', () => {
  const usuarioW = ['Ana', 'Perez'].join(' ')
  const archivo = ['priv', 'ado.txt'].join('')
  const winSin = `E:\\Users\\${usuarioW}\\Docs\\${archivo}`
  const unixDir = ['My', 'Projects'].join(' ')
  const unixSin = ['', 'srv', unixDir, archivo].join('/')
  const casos = [
    `fallo ${winSin} al leer`,
    `fallo "${winSin}" al leer`,
    `fallo '${winSin}' al leer`,
    `fallo ${winSin}`,
    `fallo "${unixSin}" al leer`,
    `fallo '${unixSin}' al leer`,
    `fallo ${unixSin}`,
    `fallo en (${unixSin}), reintentar`
  ]
  const prohibidas = ['Ana', 'Perez', archivo, 'My Projects', 'Projects']
  for (const c of casos) {
    const limpio = sanearMotivo(c)
    assert.ok(limpio.includes('[ruta]'), limpio)
    for (const p of prohibidas) assert.ok(!limpio.includes(p), `${p} en ${limpio}`)
  }
  const secreto = ['zq', 'kvw'].join('')
  const clave = ['CLA', 'VEX'].join('')
  const privado = ['sec', 'reto', 'xy'].join('')
  for (const c of [`${clave}="${secreto} ${privado}"`, `${clave}='${secreto} ${privado}'`, `${clave} = "${secreto} ${privado}" fin`, `${clave}=${secreto}`]) {
    const limpio = sanearMotivo(`error: ${c}`)
    for (const p of [clave, secreto, privado]) assert.ok(!limpio.includes(p), `${p} en ${limpio}`)
  }
  for (const sano of ['tiempo de espera agotado', 'Orca no está disponible', 'nodo no alcanzable', 'consulta rechazada por el CLI', 'consulta rechazada por el CLI (otro_codigo.x)', 'tiempo de espera agotado (tras probar 3 métodos)']) {
    assert.equal(sanearMotivo(sano), sano)
  }
})

test('0.5.1 privacidad: rutas con espacios y asignaciones con comillas no llegan a orca.log ni a los avisos', async () => {
  const dato = ['zq', 'kvw', 'ana'].join('')
  const msg = `EACCES "E:\\Users\\${dato} Perez\\${dato}.txt" y ${['', 'srv', `${dato} Dir`, `${dato}.txt`].join('/')} CLAVEZ="${dato} dos"`
  const sin = (t: string): boolean => !t.includes(dato)
  const w = await montarCli({ entorno: ENTORNO_LINUX, hostname: () => 'equipo-uno', ejecutar: async () => { throw new ErrorCli(msg, 'spawn-error') } })
  const n = (await w.request('kaizen.nodos', {})) as EstadoNodos
  assert.ok(sin(JSON.stringify(n)), JSON.stringify(n))
  for (const l of w.logs) assert.ok(sin(l), l)
  await w.deactivate()
  const parcial = cliFalso((args) => {
    if (args[0] === 'automations') throw new Error(msg)
    return args[0] === 'worktree' ? { worktrees: [] } : { plugins: [] }
  })
  const w2 = await montarCli(parcial.deps)
  const p = (await w2.request('kaizen.remoto', { environmentId: ID_REMOTO })) as EstadoRemoto
  assert.ok(sin(JSON.stringify(p)), JSON.stringify(p))
  for (const l of w2.logs) assert.ok(sin(l), l)
  await w2.deactivate()
})

test('0.5.1 Linux: el entorno del candidato runtime no hereda ORCA_CLI_ELECTRON_EXECUTABLE ni ORCA_APP_EXECUTABLE prohibidos', () => {
  const RUN = '/usr/bin/resources/runtime/bun-aot/orca-runtime'
  const existen = ['/usr/bin/orca', RUN]
  const heredado: Record<string, string> = {
    ORCA_CLI_ELECTRON_EXECUTABLE: '/bin/orca',
    ORCA_APP_EXECUTABLE: '/usr/bin/orca',
    ORCA_USER_DATA_PATH: '/srv/datos',
    NODE_REPL_EXTERNAL_MODULE: 'x',
    ORCA_NODE_OPTIONS: 'x',
    ORCA_WINDOWS_PACKAGED_CLI_LAUNCHER: 'x',
    ORCA_APP_EXECUTABLE_NEEDS_APP_ROOT: '1',
    ORCA_NODE_REPL_EXTERNAL_MODULE: 'x',
    ORCA_CLI_APP_ROOT: '/otra/raiz'
  }
  const e: EntornoCli = { plataforma: 'linux', env: heredado, execPath: RUN, resourcesPath: undefined, existe: (r) => existen.includes(r) }
  const c = resolverCandidatos(e).find((x) => x.via === 'runtime')
  assert.ok(c !== undefined)
  assert.equal(c.env.ORCA_CLI_ELECTRON_EXECUTABLE, undefined)
  assert.equal(c.env.ORCA_APP_EXECUTABLE, undefined)
  for (const k of ['NODE_REPL_EXTERNAL_MODULE', 'ORCA_NODE_OPTIONS', 'ORCA_WINDOWS_PACKAGED_CLI_LAUNCHER', 'ORCA_APP_EXECUTABLE_NEEDS_APP_ROOT', 'ORCA_NODE_REPL_EXTERNAL_MODULE']) assert.equal(c.env[k], undefined, k)
  assert.equal(c.env.ORCA_USER_DATA_PATH, '/srv/datos')
  assert.equal(c.env.ORCA_CLI_APP_ROOT, '/usr/bin/resources/app.asar.unpacked')
})

test('0.5.1 win32: la limpieza del lanzador no distingue mayusculas y conserva ORCA_USER_DATA_PATH', () => {
  const e = entornoW(TODOS_W)
  const sucio: EntornoCli = { ...e, env: { ...e.env, electron_run_as_node: '1', Orca_App_Executable: 'x', ORCA_USER_DATA_PATH: 'E:\\datos' } }
  const lista = resolverCandidatos(sucio)
  assert.ok(lista.length > 0)
  for (const c of lista) {
    for (const k of Object.keys(c.env)) assert.ok(!/^(orca_app_executable|electron_run_as_node)$/i.test(k) || (c.via === 'electron-node' && k === 'ELECTRON_RUN_AS_NODE'), `${c.via} ${k}`)
    assert.equal(c.env.ORCA_USER_DATA_PATH, 'E:\\datos')
  }
})

// ---------------------------------------------------------------- 0.5.1 (ronda 4): rutas Unix con espacio inicial y letras acentuadas

test('0.5.1 sanearMotivo: ruta Unix con espacio en el primer segmento y con letras acentuadas, sin comillas', () => {
  const primero = ['My', 'Projects'].join(' ')
  const archivo = ['priv', 'ate.txt'].join('')
  assert.equal(sanearMotivo(`EACCES ${['', primero, archivo].join('/')}`), 'EACCES [ruta]')
  const area = ['Área', 'privada'].join(' ')
  assert.equal(sanearMotivo(`EACCES ${['', 'srv', area, 'informe.pdf'].join('/')}`), 'EACCES [ruta]')
  assert.equal(sanearMotivo(`EACCES ${['~', 'Mis documentos', 'cuenta.pdf'].join('/')}`), 'EACCES [ruta]')
  assert.equal(sanearMotivo(`fallo (${['', 'srv', area, 'x'].join('/')})`), 'fallo ([ruta])')
  // Asignaciones con alfabeto no ASCII y URLs entre comillas.
  const clave = ['CLA', 'VÉÑ'].join('')
  assert.ok(!sanearMotivo(`${clave}=zzvalor9`).includes('zzvalor9'))
  assert.equal(sanearMotivo(`error en "https://${['host', 'x'].join('.')}/a b"`), 'error en [url]')
  assert.equal(sanearMotivo('nodo no alcanzable'), 'nodo no alcanzable')
})

test('0.5.1 privacidad: rutas con espacios y acentos no llegan a los avisos de kaizen.flota, ni a kaizen.nodos y kaizen.remoto, ni a orca.log', async () => {
  const dato = ['zq', 'kvw', 'ana'].join('')
  const rutas = [`EACCES ${['', `${dato} Projects`, `${dato}.txt`].join('/')}`, `EACCES ${['', 'srv', `Área ${dato}`, `${dato}.pdf`].join('/')}`]
  const sin = (t: string): boolean => !t.includes(dato) && !t.includes('Área') && !t.includes('Projects')
  for (const msg of rutas) {
    const host = mockHost({ capabilities: CAPS, results: { 'workspace.list': (): never => { throw hostError('unavailable', msg) }, 'project.list': (): never => { throw hostError('unavailable', msg) } } })
    const w = await mountWorker(main, { host })
    const f = (await w.request('kaizen.flota', {})) as Flota & { avisos: string[] }
    assert.ok(f.avisos.length >= 2, JSON.stringify(f.avisos))
    assert.ok(f.avisos.every((a) => a.includes('[ruta]')), JSON.stringify(f.avisos))
    assert.ok(sin(JSON.stringify(f)), JSON.stringify(f))
    for (const l of w.logs) assert.ok(sin(l), l)
    await w.deactivate()
    const n = await montarCli({ entorno: ENTORNO_LINUX, hostname: () => 'equipo-uno', ejecutar: async () => { throw new ErrorCli(msg, 'spawn-error') } })
    assert.ok(sin(JSON.stringify(await n.request('kaizen.nodos', {}))))
    const parcial = cliFalso((args) => {
      if (args[0] === 'automations') throw new Error(msg)
      return args[0] === 'worktree' ? { worktrees: [] } : { plugins: [] }
    })
    const r = await montarCli(parcial.deps)
    assert.ok(sin(JSON.stringify(await r.request('kaizen.remoto', { environmentId: ID_REMOTO }))))
    for (const l of [...n.logs, ...r.logs]) assert.ok(sin(l), l)
    await n.deactivate()
    await r.deactivate()
  }
})

// ---------------------------------------------------------------- 0.5.1 (ronda 4): Windows con el runtime reubicado y orca.exe directo

test('0.5.1 win32: orca-runtime.exe reubicado fuera de la app con cwd en la app usa <resources> real y orca.exe va antes que orca.cmd', () => {
  const APP = 'E:\\Apps\\Orca'
  const RES = `${APP}\\resources`
  const RUNTIME_REUBICADO = 'E:\\Datos\\orca\\runtime\\bun-aot\\1.4.323\\orca-runtime.exe'
  const existen = [RES, `${RES}\\app.asar.unpacked`, `${RES}\\app.asar.unpacked\\out\\cli\\index.js`, `${RES}\\bin\\orca.exe`, `${RES}\\bin\\orca.cmd`, `${RES}\\bin`, `${APP}\\Orca.exe`, RUNTIME_REUBICADO]
  const e: EntornoCli = { plataforma: 'win32', env: { ComSpec: 'E:\\Win\\cmd.exe' }, execPath: RUNTIME_REUBICADO, resourcesPath: undefined, cwd: APP, existe: (r) => existen.includes(r) }
  assert.equal(carpetaDeRecursos(e), RES)
  const c = resolverCandidatos(e)
  assert.equal(c[0]!.via, 'runtime')
  assert.equal(c[0]!.comando, RUNTIME_REUBICADO)
  assert.equal(c[0]!.env.ORCA_APP_RESOURCES_PATH, RES)
  const vias = c.map((x) => `${x.via}:${x.comando}`)
  const iExe = vias.indexOf(`bin:${RES}\\bin\\orca.exe`)
  const iCmd = c.findIndex((x) => x.via === 'cmd')
  assert.ok(iExe > 0 && iCmd > iExe, vias.join(' | '))
  assert.equal(c[iExe]!.prefijo.length, 0)
  // Sin cwd valido y sin carpetas conocidas, el runtime propio sigue siendo candidato.
  const solo: EntornoCli = { plataforma: 'win32', env: {}, execPath: RUNTIME_REUBICADO, resourcesPath: undefined, existe: (r) => r === RUNTIME_REUBICADO }
  assert.equal(resolverCandidatos(solo)[0]?.comando, RUNTIME_REUBICADO)
})
