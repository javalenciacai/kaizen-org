import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { readdirSync, readFileSync } from 'node:fs'
import * as main from './worker'
import { ErrorCli, crearCli, type DepsCli, type EntornoCli } from './cli'
import { ErrorCategoria, MENSAJES_ERROR, categoriaDe, textoDeFallo, type CategoriaError } from './errores'

// CONTRATO DE ERRORES: ningun registro, panel, retorno ni almacenamiento incluye el texto de una excepcion, su codigo externo,
// rutas, nombres de archivo ni valores. Dos garantias: (1) una auditoria determinista del CODIGO FUENTE de todos los puntos de
// captura, con su ensayo de mutacion; (2) una prueba con excepciones centinela en cada punto de captura del worker.

// ---------------------------------------------------------------- 1. auditoria del codigo fuente

const LEER = (ruta: string): string => readFileSync(new URL(ruta, import.meta.url), 'utf8')
function listar(dir: URL, prefijo = ''): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? listar(new URL(`${e.name}/`, dir), `${prefijo}${e.name}/`) : [`${prefijo}${e.name}`]))
}
type Fuente = { nombre: string; texto: string }
const FUENTES: Fuente[] = listar(new URL('./', import.meta.url))
  .filter((n) => /\.(ts|tsx)$/.test(n) && !/\.(test|check)\.[a-z]+$/.test(n) && !n.endsWith('.d.ts'))
  .sort()
  .map((nombre) => ({ nombre, texto: LEER(`./${nombre}`) }))

/**
 * Codigo de un fuente TypeScript SIN el contenido de cadenas, plantillas (se conservan sus `${...}`), expresiones regulares ni
 * comentarios: cada contenido se sustituye por espacios y las comillas se conservan. Asi las llaves y los nombres que se miran
 * son solo los del codigo.
 */
function enmascarar(src: string): string {
  let i = 0
  const ANTES_DE_REGEX = new Set(['', '(', ',', '=', ':', '[', '!', '&', '|', '?', '{', ';', '+', '-', '*', '%', '<', '>', '~', '^'])
  let salida = ''
  const blanco = (n: number): string => ' '.repeat(n)
  const plantilla = (): void => {
    salida += '`'
    i++
    while (i < src.length && src[i] !== '`') {
      if (src[i] === '\\') {
        salida += '  '
        i += 2
      } else if (src[i] === '$' && src[i + 1] === '{') {
        salida += '${'
        i += 2
        cuerpo(true)
        salida += '}'
      } else {
        salida += src[i] === '\n' ? '\n' : ' '
        i++
      }
    }
    salida += '`'
    i++
  }
  const cuerpo = (enInterpolacion: boolean): void => {
    let previo = ''
    let llaves = 0
    while (i < src.length) {
      const c = src[i]!
      if (c === '/' && src[i + 1] === '/') {
        while (i < src.length && src[i] !== '\n') {
          salida += ' '
          i++
        }
      } else if (c === '/' && src[i + 1] === '*') {
        const fin = src.indexOf('*/', i + 2)
        const hasta = fin === -1 ? src.length : fin + 2
        salida += src.slice(i, hasta).replace(/[^\n]/g, ' ')
        i = hasta
      } else if (c === "'" || c === '"') {
        salida += c
        i++
        while (i < src.length && src[i] !== c) {
          const n = src[i] === '\\' ? 2 : 1
          salida += blanco(n)
          i += n
        }
        salida += c
        i++
        previo = c
      } else if (c === '`') {
        plantilla()
        previo = '`'
      } else if (c === '/' && (ANTES_DE_REGEX.has(previo) || /(?:^|[^\w$])(?:return|typeof|case|of|in)\s*$/.test(src.slice(Math.max(0, i - 12), i)))) {
        const ini = i
        let clase = false
        i++
        while (i < src.length && (clase || src[i] !== '/')) {
          if (src[i] === '\\') i++
          else if (src[i] === '[') clase = true
          else if (src[i] === ']') clase = false
          i++
        }
        i++
        while (i < src.length && /[a-z]/.test(src[i]!)) i++
        salida += blanco(i - ini)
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
        salida += c
        i++
      }
    }
  }
  cuerpo(false)
  return salida
}

/** Cuerpo (entre llaves) que empieza en `desde` (la posicion de la `{`), en el codigo ya enmascarado. */
function bloque(codigo: string, desde: number): string {
  let profundidad = 0
  for (let i = desde; i < codigo.length; i++) {
    if (codigo[i] === '{') profundidad++
    else if (codigo[i] === '}' && --profundidad === 0) return codigo.slice(desde + 1, i)
  }
  return codigo.slice(desde + 1)
}

/** Usos permitidos de un nombre capturado: clase del fallo, relanzarlo, o pasarlo a las dos funciones de categoria. */
function usosPermitidos(nombre: string): RegExp[] {
  const n = nombre.replace(/[$]/g, '\\$')
  return [
    new RegExp(`\\b${n} instanceof (?:ErrorCli|ErrorCategoria) \\? ${n} :`, 'g'),
    new RegExp(`\\b${n} instanceof [A-Za-z]+`, 'g'),
    new RegExp(`\\b${n}\\.(?:fin|categoria|causa)\\b`, 'g'),
    new RegExp(`\\bthrow ${n}\\b`, 'g'),
    new RegExp(`\\bcategoriaDe\\(${n},`, 'g'),
    new RegExp(`\\btextoDeFallo\\(\\s*(?:'\\s*'|"\\s*")\\s*,\\s*${n}\\s*,`, 'g')
  ]
}

/** Lo unico que se admite de `.message` y `.reason`: el campo `message` de una linea JSON del historial (no es una excepcion). */
const MESSAGE_PERMITIDOS: readonly { fuente: string; fragmento: string }[] = [{ fuente: 'historial.ts', fragmento: 'r.message?.content' }]

/**
 * Hallazgos del contrato en un fuente. `.ts`: por cada punto de captura (`catch (x)`, `.catch((x) =>` y `.reason` de
 * `allSettled`) la variable solo puede usarse para decidir la categoria por su clase; ninguna parte del codigo lee `.message`,
 * `.stack` ni `sanearMotivo`. `.tsx` (el escaner no entiende JSX): ningun `catch` con variable, ni `.message` ni `.reason`.
 */
export function auditarErrores(f: Fuente): string[] {
  const hallazgos: string[] = []
  if (/\bsanearMotivo\b/.test(f.texto)) hallazgos.push(`${f.nombre}: usa sanearMotivo (el texto libre no entra)`)
  if (f.nombre.endsWith('.tsx')) {
    const sinComentarios = f.texto.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/[^\n]*/g, '$1')
    for (const m of sinComentarios.matchAll(/\bcatch\s*\(\s*([A-Za-z_$][\w$]*)/g)) hallazgos.push(`${f.nombre}: catch con variable (${m[1]})`)
    for (const m of sinComentarios.matchAll(/\.(message|reason|stack)\b/g)) hallazgos.push(`${f.nombre}: lee .${m[1]}`)
    return hallazgos
  }
  const codigo = enmascarar(f.texto)
  const nombres: { nombre: string; cuerpo: string }[] = []
  for (const m of codigo.matchAll(/\bcatch\s*\(\s*([A-Za-z_$][\w$]*)[^)]*\)\s*\{/g)) {
    nombres.push({ nombre: m[1]!, cuerpo: bloque(codigo, m.index! + m[0].length - 1) })
  }
  for (const m of codigo.matchAll(/\.catch\(\s*\(?\s*([A-Za-z_$][\w$]*)[^)=]*\)?\s*=>\s*\{/g)) {
    nombres.push({ nombre: m[1]!, cuerpo: bloque(codigo, m.index! + m[0].length - 1) })
  }
  for (const { nombre, cuerpo } of nombres) {
    let resto = cuerpo
    for (const u of usosPermitidos(nombre)) resto = resto.replace(u, ' ')
    if (new RegExp(`\\b${nombre.replace(/[$]/g, '\\$')}\\b`).test(resto)) hallazgos.push(`${f.nombre}: la variable capturada ${nombre} se usa de una forma que puede llevar su texto`)
  }
  for (const m of codigo.matchAll(/\.(message|stack)\b/g)) {
    const alrededor = f.texto.slice(Math.max(0, m.index! - 8), m.index! + 24)
    if (!MESSAGE_PERMITIDOS.some((p) => p.fuente === f.nombre && alrededor.includes(p.fragmento.slice(p.fragmento.indexOf('.'))))) hallazgos.push(`${f.nombre}: lee .${m[1]}`)
  }
  for (const m of codigo.matchAll(/(\w+)\.reason\b/g)) {
    // Anclado a la posicion exacta: lo que precede y lo que sigue a `x.reason`.
    const antes = codigo.slice(Math.max(0, m.index! - 160), m.index!)
    const despues = codigo.slice(m.index! + m[0].length, m.index! + m[0].length + 2)
    const permitido = (/\btextoDeFallo\(\s*(?:'\s*'|"\s*")\s*,\s*$/.test(antes) && /^\s*,/.test(despues)) || (/\bmotivo\($/.test(antes) && despues.startsWith(')'))
    if (!permitido) hallazgos.push(`${f.nombre}: lee ${m[0]} fuera de textoDeFallo o motivo`)
  }
  return hallazgos
}

test('contrato de errores: ningun punto de captura del plugin interpola ni expone el texto de una excepcion', () => {
  assert.ok(FUENTES.some((f) => f.nombre === 'worker.ts') && FUENTES.some((f) => f.nombre === 'panel.tsx') && FUENTES.some((f) => f.nombre === 'cli.ts'))
  const hallazgos = FUENTES.flatMap(auditarErrores)
  assert.deepEqual(hallazgos, [])
  // El escaner de verdad encuentra puntos de captura (no pasa por vacio).
  const capturas = FUENTES.filter((f) => f.nombre.endsWith('.ts')).reduce((n, f) => n + (enmascarar(f.texto).match(/\bcatch\s*\(\s*[A-Za-z_$]/g)?.length ?? 0), 0)
  assert.ok(capturas >= 8, `solo ${capturas} capturas con variable`)
})

test('contrato de errores: la auditoria detecta una interpolacion reintroducida en CADA punto de captura (ensayo de mutacion)', () => {
  const MUTACIONES: [string, (t: string) => string][] = []
  for (const f of FUENTES) {
    if (f.nombre.endsWith('.tsx')) {
      const n = f.texto.match(/\} catch \{/g)?.length ?? 0
      for (let k = 0; k < n; k++) {
        MUTACIONES.push([`${f.nombre} captura ${k}`, (t) => {
          let visto = -1
          return t.replace(/\} catch \{/g, (m) => (++visto === k ? '} catch (error) { void String((error as Error).message ?? error);' : m))
        }])
      }
      continue
    }
    const codigo = enmascarar(f.texto)
    const capturas = [...codigo.matchAll(/\bcatch\s*\(\s*([A-Za-z_$][\w$]*)[^)]*\)\s*\{/g)]
    capturas.forEach((m, k) => {
      MUTACIONES.push([`${f.nombre} catch ${k} (${m[1]})`, (t) => {
        const c = [...enmascarar(t).matchAll(/\bcatch\s*\(\s*([A-Za-z_$][\w$]*)[^)]*\)\s*\{/g)][k]!
        const fin = c.index! + c[0].length
        return `${t.slice(0, fin)} void \`\${String(${c[1]})}\`;${t.slice(fin)}`
      }])
    })
    const razones = [...codigo.matchAll(/(\w+)\.reason\b/g)]
    razones.forEach((m, k) => {
      MUTACIONES.push([`${f.nombre} reason ${k}`, (t) => {
        let visto = -1
        return t.replace(/(\w+)\.reason\b/g, (x) => (++visto === k ? `String(${x})` : x))
      }])
    })
  }
  assert.ok(MUTACIONES.length >= 20, `solo ${MUTACIONES.length} mutaciones`)
  for (const [nombre, cambiar] of MUTACIONES) {
    const f = FUENTES.find((x) => nombre.startsWith(`${x.nombre} `))!
    const mutada = { ...f, texto: cambiar(f.texto) }
    assert.notEqual(mutada.texto, f.texto, `${nombre}: la mutacion no cambio nada`)
    assert.ok(auditarErrores(mutada).length > 0, `${nombre}: la auditoria no detecto la interpolacion`)
  }
  // Mutaciones de forma: leer .message, volver a sanearMotivo, o pasar el error a otra funcion.
  const w = FUENTES.find((x) => x.nombre === 'worker.ts')!
  for (const [nombre, cambio] of [
    ['leer .message', (t: string) => `${t}\nconst z = (e: unknown): unknown => (e as Error).message\n`],
    ['texto libre', (t: string) => `${t}\nconst x = (e: unknown): string => String((e as Error).message)\n`],
    ['sanearMotivo', (t: string) => `${t}\nconst y = sanearMotivo\n`]
  ] as const) {
    assert.ok(auditarErrores({ ...w, texto: cambio(w.texto) }).length > 0, nombre)
  }
})

// ---------------------------------------------------------------- 2. centinelas en cada punto de captura

const MENSAJE = ['centinela', 'mensaje', 'A1b2C3'].join('-')
const CODIGO = ['centinela', 'codigo', 'D4e5F6'].join('-')
const RUTA = ['', 'u', 'ana', ['centinela', 'ruta', 'G7h8I9'].join('-'), 'datos.json'].join('/')
const VALOR = ['centinela', 'valor', 'J1k2L3'].join('-')
const TODOS = [MENSAJE, CODIGO, RUTA, VALOR, 'datos.json', 'ana']
const excepcion = (): Error => Object.assign(new Error(`${MENSAJE} ${RUTA} ${VALOR}`), { code: CODIGO, path: RUTA, value: VALOR })
const limpio = (v: unknown, donde: string): void => {
  const t = JSON.stringify(v) ?? ''
  for (const c of TODOS) assert.ok(!t.includes(c), `${donde}: aparece ${c} en ${t.slice(0, 300)}`)
}
const CAPS = ['workspace:read', 'workspace:write', 'agent:read', 'automation:read', 'automation:write', 'settings:own', 'notifications:show', 'storage:own']
type Orca = Parameters<typeof main.default>[0]

test('contrato de errores: una excepcion centinela en cada lectura y escritura de ajustes y almacenamiento no llega al registro ni a lo que se guarda', async () => {
  const escrito: unknown[] = []
  const rompe = (orca: Orca): Orca =>
    ({
      ...orca,
      settings: { ...orca.settings, get: async () => { throw excepcion() } },
      storage: {
        ...orca.storage,
        get: async () => { throw excepcion() },
        set: async (k: string, v: unknown) => {
          escrito.push([k, v])
          throw excepcion()
        }
      }
    }) as never
  const host = mockHost({ capabilities: CAPS, results: { 'automation.list': { automations: [], truncated: false } } })
  const w = await mountWorker({ default: (orca: Orca) => main.default(rompe(orca)) }, { host })
  // El hook decide igual (deniega) y el registro intenta guardar el veto y los contadores: ambas escrituras fallan.
  const d = await w.hooks.fire('terminal.send', { terminalId: 't1', text: 'git reset --hard', enter: true, inputKind: 'driving' as const })
  assert.equal((d as { kind?: string })?.kind, 'deny')
  await w.request('kaizen.estado', {})
  const logs = w.logs.join('\n')
  for (const esperado of ['no se pudo leer patronesProhibidos; rige solo la lista del metodo', 'no se pudo leer el historial de vetos', 'no se pudieron leer los contadores', 'no se pudo guardar el historial de vetos']) {
    assert.ok(logs.includes(`${esperado}: ${MENSAJES_ERROR.lectura_fallida}`) || logs.includes(`${esperado}: ${MENSAJES_ERROR.almacenamiento_fallido}`), `falta el registro fijo de «${esperado}»`)
  }
  limpio(w.logs, 'registro')
  limpio(escrito, 'almacenamiento')
  await w.deactivate()
})

test('contrato de errores: una excepcion centinela de cada llamada al host no llega a la flota, al abrir ni al activar, ni al registro', async () => {
  const falla = (): never => { throw excepcion() }
  const host = mockHost({
    capabilities: CAPS,
    results: { 'workspace.list': falla, 'project.list': falla, 'workspace.open': falla, 'automation.list': falla } as never
  })
  const w = await mountWorker(main, { host })
  const flota = (await w.request('kaizen.flota', {})) as { avisos: string[]; lecturaOk: boolean }
  assert.equal(flota.lecturaOk, false)
  assert.equal(flota.avisos.length, 2)
  for (const a of flota.avisos) assert.ok(a.endsWith(MENSAJES_ERROR.consulta_fallida), a)
  const abrir = await w.request('kaizen.abrir', { workspaceId: 'w1' })
  assert.deepEqual(abrir, { mensaje: `No se pudo abrir el workspace: ${MENSAJES_ERROR.accion_fallida}` })
  const activar = await w.request('kaizen.activar', {})
  assert.deepEqual(activar, { mensaje: `No se pudo activar el ciclo: ${MENSAJES_ERROR.accion_fallida}` })
  limpio([flota, abrir, activar, w.logs], 'host')
  assert.ok(w.logs.some((l) => l === `workspace.list no respondio: ${MENSAJES_ERROR.consulta_fallida}`))
  await w.deactivate()
})

const ENTORNO_LINUX: EntornoCli = { plataforma: 'linux', env: {}, execPath: '/usr/lib/orca/orca', resourcesPath: '/usr/lib/orca/resources', existe: () => true }

test('contrato de errores: una excepcion centinela del lanzamiento del CLI y de cada consulta remota no llega a los avisos, a los estados ni al registro', async () => {
  const lineas: string[] = []
  const cli = (ejecutar: DepsCli['ejecutar']): Promise<Awaited<ReturnType<typeof mountWorker>>> =>
    mountWorker({ default: (orca: Orca) => main.default(orca, { entorno: ENTORNO_LINUX, hostname: () => 'equipo-uno', ejecutar, log: (l) => lineas.push(l) }) }, { host: mockHost({ capabilities: CAPS }) })
  // Una excepcion cualquiera al lanzar (no es ErrorCli): categoria fija del sitio de captura.
  const a = await cli(async () => { throw excepcion() })
  const nodos = await a.request('kaizen.nodos', {})
  const remoto = (await a.request('kaizen.remoto', { environmentId: 'servidor-vm-2' })) as { error: string | null; avisos: string[] }
  limpio([nodos, remoto, a.logs, lineas], 'cli lanzamiento')
  assert.match(String((nodos as { aviso: string }).aviso), new RegExp(`${MENSAJES_ERROR.cli_lanzamiento}$`))
  await a.deactivate()
  // Una respuesta que no es JSON, con el centinela dentro, tampoco.
  const b = await cli(async () => `${MENSAJE} ${RUTA} ${VALOR}`)
  const nodosB = await b.request('kaizen.nodos', {})
  limpio([nodosB, b.logs, lineas], 'cli salida no json')
  await b.deactivate()
  // Un `ok: false` con mensaje y codigo centinela.
  const c = await cli(async () => JSON.stringify({ ok: false, error: { code: CODIGO, message: `${MENSAJE} ${RUTA}` } }))
  const nodosC = await c.request('kaizen.nodos', {})
  const remotoC = await c.request('kaizen.remoto', { environmentId: 'servidor-vm-2' })
  limpio([nodosC, remotoC, c.logs, lineas], 'cli ok:false')
  await c.deactivate()
  // Una consulta remota que falla y las otras no: el aviso lleva la categoria fija y nada mas.
  const d = await cli(async (_c, args) => {
    if (args.includes('automations')) throw excepcion()
    return JSON.stringify({ ok: true, result: args.includes('worktree') ? { worktrees: [] } : { plugins: [] } })
  })
  const parcial = (await d.request('kaizen.remoto', { environmentId: 'servidor-vm-2' })) as { avisos: string[] }
  assert.ok(parcial.avisos.some((x) => x.endsWith(MENSAJES_ERROR.cli_lanzamiento)), JSON.stringify(parcial.avisos))
  limpio([parcial, d.logs, lineas], 'consulta remota')
  await d.deactivate()
})

test('contrato de errores: el cliente del CLI solo lanza errores de categoria cerrada, sin texto ni codigo externos', async () => {
  const cli = crearCli({ entorno: ENTORNO_LINUX, ejecutar: async () => { throw excepcion() } })
  await assert.rejects(
    () => cli.leer(['host', 'list']),
    (e) => e instanceof ErrorCli && e.message === MENSAJES_ERROR.cli_lanzamiento && e.fin === 'spawn-error'
  )
  await assert.rejects(
    () => cli.leer(['host', 'list'], `${VALOR}/x y`),
    (e) => e instanceof ErrorCategoria && e.categoria === 'cli_identificador' && e.message === MENSAJES_ERROR.cli_identificador
  )
  assert.equal(categoriaDe(excepcion(), 'lectura_fallida'), 'lectura_fallida', 'una excepcion ajena cae en la categoria del sitio, nunca en lo que diga su mensaje')
  assert.equal(categoriaDe(new ErrorCategoria('tiempo_agotado'), 'lectura_fallida'), 'tiempo_agotado')
  for (const categoria of Object.keys(MENSAJES_ERROR) as CategoriaError[]) {
    const t = textoDeFallo('contexto fijo', new ErrorCategoria(categoria), 'consulta_fallida')
    assert.equal(t, `contexto fijo: ${MENSAJES_ERROR[categoria]}`)
  }
})
