import { afterEach, assert, mockHost, mount, test, type TestPanel } from 'orca/testing'
import { readFileSync } from 'node:fs'
import * as panelModule from './panel'
import { INSTRUCCION_IMPORTAR, VERSION_PLUGIN } from './panel'

let panel: TestPanel | undefined
afterEach(() => panel?.unmount())

const DIARIO = { name: 'Kaizen · Mejora Continua diaria', enabled: true, proxima: '23/12, 21:00 (America/Bogota)', ultima: '22/12, 21:00 (America/Bogota)', nextRunAt: 1, lastRunAt: 2 }
const SEMANAL = { name: 'Kaizen · Ciclo de Gobierno semanal', enabled: false, proxima: null, ultima: null, nextRunAt: null, lastRunAt: null }
const VETO = { at: Date.UTC(2026, 11, 18, 15, 30), via: 'terminal.send', forma: 'rm -rf / rm -fr', motivo: 'Kaizen [rm-rf]: se denego.' }
const GUARDIA = {
  reglas: [
    { id: 'rm-rf', nombre: 'rm -rf', formas: 'rm -rf / rm -fr' },
    { id: 'mkfs', nombre: 'mkfs', formas: 'mkfs' }
  ],
  locales: 1,
  inspeccionados: 148,
  vetosTotal: 0
}
const estadoDe = (ciclos: unknown[] = [], vetos: unknown[] = [], extra: object = {}) => ({
  leidoEn: '23/12, 10:32 (America/Bogota)',
  ciclos,
  truncated: false,
  vetos,
  guardia: GUARDIA,
  ...extra
})
const FLOTA = {
  filas: [
    { id: 'w2', host: 'runtime · vm', proyecto: 'Reportia', workspace: 'reportia-main', rama: 'main', estado: 'permission', lastActivityAt: 1000 },
    { id: 'w1', host: 'local', proyecto: 'kaizen-org', workspace: 'diag-panel', rama: 'feat', estado: 'working', lastActivityAt: 2000 }
  ],
  ocultas: 0,
  nodos: 2,
  enEjecucion: 1,
  piden: 1,
  truncated: false,
  statusTruncated: false,
  soloLocal: false,
  lecturaOk: true,
  avisos: [] as string[]
}
const montar = (e: unknown, f: unknown = FLOTA, extras: Record<string, unknown> = {}, persisted?: { plugin: Record<string, unknown> }) => {
  const host = mockHost({
    requests: { 'kaizen.estado': () => e, 'kaizen.flota': () => f, 'kaizen.activar': () => ({ mensaje: 'Ciclo activado.' }), 'kaizen.abrir': () => ({ mensaje: 'Workspace abierto.' }), ...extras } as never
  })
  return mount(panelModule, { host, persisted })
}
const texto = (p: TestPanel): string => JSON.stringify(p.tree())

test('la version del panel es la del manifiesto', () => {
  const m = JSON.parse(readFileSync(new URL('../orca-plugin.json', import.meta.url), 'utf8')) as { version: string }
  assert.equal(VERSION_PLUGIN, m.version)
})

test('la instruccion de importacion apunta al paquete del repo y no promete crear el bot sin el Owner', () => {
  assert.match(INSTRUCCION_IMPORTAR, /export-bot\/kaizen/)
  assert.match(INSTRUCCION_IMPORTAR, /Crear bot/)
  assert.match(INSTRUCCION_IMPORTAR, /No escribas nada hasta que yo apruebe/)
})

test('cabecera: Nodo activo con un ciclo Kaizen habilitado, hora en Bogota y cuatro pestanas', async () => {
  panel = await montar(estadoDe([DIARIO]))
  const t = texto(panel)
  assert.match(t, /Nodo activo/)
  assert.ok(!/Nodo cliente|Ciclo pausado/.test(t))
  assert.match(t, /0\.5\.1/)
  assert.match(t, /Leído 23\/12, 10:32 \(America\/Bogota\)/)
  for (const pestana of ['Resumen', 'Flota', 'Método', 'MCP', 'Guardia']) assert.match(t, new RegExp(pestana))
  assert.match(t, /Mejora Continua diaria/)
  assert.match(t, /23\/12, 21:00 \(America\/Bogota\)/)
  assert.deepEqual(panel.warnings, [])
})

test('cabecera: Ciclo pausado si todos los ciclos Kaizen estan deshabilitados', async () => {
  panel = await montar(estadoDe([{ ...SEMANAL }]))
  assert.match(texto(panel), /Ciclo pausado/)
})

const CONFIG = 'Configuración e importación del bot'

test('nodo cliente: sin ciclos lo explica y la configuracion (con la guia y el boton) sale cerrada', async () => {
  panel = await montar(estadoDe([]))
  const t = texto(panel)
  assert.match(t, /Nodo cliente/)
  assert.match(t, /Este Orca es nodo cliente/)
  assert.match(t, /nodo principal/)
  assert.equal(panel.find({ text: 'Activar ciclo semanal' }), null, 'el boton de activar no esta en primer plano')
  assert.equal(panel.find({ type: 'CodeView' }), null, 'la guia no se ve hasta abrir Configuracion')
  await panel.toggle({ text: new RegExp(CONFIG) })
  assert.ok(panel.find({ text: 'Activar ciclo semanal' }) !== null)
  assert.ok(panel.find({ type: 'CodeView' }) !== null)
})

test('resumen: KPIs de la flota, linea de guardia y el pulso del metodo', async () => {
  panel = await montar(estadoDe([DIARIO]))
  const t = texto(panel)
  assert.match(t, /Nodos visibles/)
  assert.match(t, /En ejecución/)
  assert.match(t, /Piden persona/)
  assert.match(t, /3 reglas armadas · 148 inspeccionados · 0 vetos/)
  assert.match(t, /v0\.5\.17/)
})

test('resumen: avisa si los estados de la flota vienen truncados', async () => {
  panel = await montar(estadoDe([DIARIO]), { ...FLOTA, statusTruncated: true })
  assert.match(texto(panel), /estados vienen truncados/)
})

test('el boton Activar esta deshabilitado cuando existe cualquier ciclo Kaizen', async () => {
  panel = await montar(estadoDe([DIARIO]))
  await panel.toggle({ text: new RegExp(CONFIG) })
  assert.equal(panel.find({ text: 'Activar ciclo semanal' })!.disabled, true)
  await panel.unmount()
  panel = await montar(estadoDe([SEMANAL]))
  await panel.toggle({ text: new RegExp(CONFIG) })
  assert.equal(panel.find({ text: 'Activar ciclo semanal' })!.disabled, true, 'un ciclo configurado pero pausado tambien lo bloquea')
})

test('ocultar la guia la quita y el estado se guarda en el almacenamiento del plugin', async () => {
  panel = await montar(estadoDe([]))
  await panel.toggle({ text: new RegExp(CONFIG) })
  assert.ok(panel.find({ type: 'CodeView' }) !== null)
  await panel.toggle({ label: 'Mostrar la guía de importación del bot' })
  assert.equal(panel.find({ type: 'CodeView' }), null)
  assert.equal(panel.persisted.storage['kaizen.guiaOculta'], true)
})

test('sin ciclos el boton activa por el worker y refresca el estado', async () => {
  let activado = false
  panel = await montar(undefined, FLOTA, {
    'kaizen.estado': () => estadoDe(activado ? [DIARIO] : []),
    'kaizen.activar': () => {
      activado = true
      return { mensaje: 'Ciclo creado y ACTIVO.' }
    }
  })
  assert.match(texto(panel), /Nodo cliente/)
  await panel.toggle({ text: new RegExp(CONFIG) })
  await panel.press({ text: 'Activar ciclo semanal' })
  const t = texto(panel)
  assert.match(t, /Ciclo creado y ACTIVO/)
  assert.match(t, /Nodo activo/)
})

test('flota: filas con estado, host, proyecto y rama, y la accion Abrir workspace llama al worker', async () => {
  const abiertos: unknown[] = []
  panel = await montar(estadoDe([DIARIO]), FLOTA, { 'kaizen.abrir': (i: unknown) => (abiertos.push(i), { mensaje: 'Workspace abierto.' }) }, { plugin: { 'kaizen.pestana': 'flota' } })
  const t = texto(panel)
  assert.match(t, /permission/)
  assert.match(t, /runtime · vm · Reportia · main/)
  assert.deepEqual(panel.warnings, [])
  await panel.press({ text: 'Abrir workspace' })
  assert.equal(abiertos.length, 1)
  assert.match(texto(panel), /Workspace abierto/)
})

test('flota: solo local explica el alcance; con hosts emparejados no lo repite', async () => {
  panel = await montar(estadoDe([]), { ...FLOTA, soloLocal: true }, {}, { plugin: { 'kaizen.pestana': 'flota' } })
  assert.match(texto(panel), /hosts emparejados que Orca alcance/)
  await panel.unmount()
  panel = await montar(estadoDe([]), FLOTA, {}, { plugin: { 'kaizen.pestana': 'flota' } })
  assert.ok(!/hosts emparejados que Orca alcance/.test(texto(panel)))
})

test('flota: avisa cuando hay mas filas de las visibles', async () => {
  panel = await montar(estadoDe([]), { ...FLOTA, ocultas: 7 }, {}, { plugin: { 'kaizen.pestana': 'flota' } })
  assert.match(texto(panel), /hay 7 más/)
})

test('flota: un evento de workspace o de agente relee la flota sin pulsar Actualizar', async () => {
  let lecturas = 0
  panel = await montar(estadoDe([]), undefined, { 'kaizen.flota': () => (lecturas++, FLOTA) })
  const antes = lecturas
  await panel.emit('agent.status.changed', { workspaceId: null, paneKey: 'p', state: 'blocked', receivedAt: 0 } as never)
  await panel.emit('workspace.created', { workspaceId: 'x', kind: 'worktree', path: '/x', branch: 'b' } as never)
  assert.ok(lecturas > antes, 'la flota no se releyo')
})

test('metodo: lista las entregas y el boton abre las releases por shell.openExternal', async () => {
  panel = await montar(estadoDe([]), FLOTA, {}, { plugin: { 'kaizen.pestana': 'metodo' } })
  const t = texto(panel)
  assert.match(t, /v0\.5\.16/)
  assert.match(t, /Ver notas en GitHub/)
  await panel.press({ text: 'Ver notas en GitHub' })
  assert.ok(panel.host.callsOf('shell.openExternal').some((c) => JSON.stringify(c).includes('https://github.com/javalenciacai/kaizen-org/releases')))
})

test('guardia sin vetos: KPIs, cobertura declarada y reglas en un desplegable; no hay tabla de vetos', async () => {
  panel = await montar(estadoDe([DIARIO]), FLOTA, {}, { plugin: { 'kaizen.pestana': 'guardia' } })
  const t = texto(panel)
  assert.match(t, /Reglas armadas/)
  assert.match(t, /Inspeccionados/)
  assert.match(t, /Guardia armada/)
  assert.match(t, /Vinculante solo con Claude Code local/)
  assert.match(t, /No pasan por el hook/)
  assert.ok(!/Forma vetada/.test(t))
  assert.match(t, /rm -rf: rm -rf \/ rm -fr/)
})

test('guardia con vetos: muestra la tabla con hora, forma y motivo', async () => {
  panel = await montar(estadoDe([DIARIO], [VETO]), FLOTA, {}, { plugin: { 'kaizen.pestana': 'guardia' } })
  const t = texto(panel)
  assert.match(t, /Forma vetada/)
  assert.match(t, /rm -rf/)
  assert.deepEqual(panel.warnings, [])
})

test('si el worker falla, el panel lo muestra y no finge estado', async () => {
  const host = mockHost({ requests: { 'kaizen.estado': () => { throw new Error('sin worker') }, 'kaizen.flota': () => FLOTA } as never })
  panel = await mount(panelModule, { host })
  assert.match(texto(panel), /No se pudo leer el estado/)
})

test('el boton Actualizar vuelve a leer ciclos y flota', async () => {
  let ciclos: unknown[] = []
  panel = await montar(undefined, FLOTA, { 'kaizen.estado': () => estadoDe(ciclos) })
  assert.match(texto(panel), /Nodo cliente/)
  ciclos = [DIARIO]
  await panel.press({ text: 'Actualizar' })
  assert.match(texto(panel), /Nodo activo/)
})

test('0.4.1: las cuatro pestañas no llevan icono (caben en 360 px) y llevan sus rótulos con tilde', async () => {
  panel = await montar(estadoDe([DIARIO]))
  const pestanas = panel.findAll({ type: 'Tab' })
  assert.deepEqual(pestanas.map((p) => p.props.label), ['Resumen', 'Flota', 'Método', 'MCP', 'Guardia'])
  for (const p of pestanas) assert.equal(p.props.icon, undefined, `la pestaña ${String(p.props.label)} lleva icono`)
})

test('0.4.1: los ciclos salen en filas apiladas con el nombre completo, el estado y las fechas completas (sin tabla de 4 columnas)', async () => {
  panel = await montar(estadoDe([DIARIO, SEMANAL]))
  assert.equal(panel.find({ type: 'Table' }), null, 'no hay tabla de ciclos')
  const t = texto(panel)
  assert.match(t, /Kaizen · Mejora Continua diaria/)
  assert.match(t, /Activa/)
  assert.match(t, /Pausada/)
  assert.match(t, /Próxima: 23\/12, 21:00 \(America\/Bogota\)/)
  assert.match(t, /Última: 22\/12, 21:00 \(America\/Bogota\)/)
  assert.match(t, /Próxima: sin programar/)
  assert.match(t, /Última: nunca/)
  const filas = panel.findAll({ type: 'Box' }).filter((b) => /Próxima:/.test(b.text))
  assert.equal(filas.length, 2, 'una fila apilada por ciclo')
  assert.deepEqual(panel.warnings, [])
})

test('0.4.1: si la flota falla, Resumen muestra un aviso con el motivo y nunca una caja muda (Skeleton permanente)', async () => {
  panel = await montar(estadoDe([DIARIO]), undefined, { 'kaizen.flota': () => { throw new Error('workspace.list: timeout') } })
  assert.equal(panel.find({ type: 'Skeleton' }), null, 'no queda ningún Skeleton una vez terminada la lectura')
  const t = texto(panel)
  assert.match(t, /Flota no disponible/)
  assert.match(t, /No se pudo leer la flota: la consulta fallo/)
  assert.ok(!t.includes('workspace.list: timeout'), 'el texto de la excepción no llega al panel')
  await panel.unmount()
  panel = await montar(estadoDe([DIARIO]), undefined, { 'kaizen.flota': () => { throw new Error('boom') } }, { plugin: { 'kaizen.pestana': 'flota' } })
  assert.equal(panel.find({ type: 'Skeleton' }), null)
  assert.match(texto(panel), /Flota no disponible/)
})

test('0.4.1: una lectura parcial avisa con el motivo y no inventa recuentos', async () => {
  const parcial = { ...FLOTA, filas: [], nodos: 1, enEjecucion: 0, piden: 0, lecturaOk: false, avisos: ['No se pudo leer workspace.list: timeout'] }
  panel = await montar(estadoDe([DIARIO]), parcial)
  const t = texto(panel)
  assert.match(t, /Lectura parcial de la flota/)
  assert.match(t, /No se pudo leer workspace\.list: timeout/)
  assert.equal(panel.find({ type: 'Skeleton' }), null)
})

test('0.4.1: si el estado falla, la guardia avisa en vez de dejar una caja muda', async () => {
  const host = mockHost({ requests: { 'kaizen.estado': () => { throw new Error('sin worker') }, 'kaizen.flota': () => FLOTA } as never })
  panel = await mount(panelModule, { host, persisted: { plugin: { 'kaizen.pestana': 'guardia' } } })
  assert.equal(panel.find({ type: 'Skeleton' }), null)
  assert.match(texto(panel), /Guardia no disponible/)
})

test('0.4.1: los textos de la guardia y del ciclo semanal llevan tilde en «método»', async () => {
  panel = await montar(estadoDe([DIARIO]), FLOTA, {}, { plugin: { 'kaizen.pestana': 'guardia' } })
  let t = texto(panel)
  assert.match(t, /del método \+/)
  assert.doesNotMatch(t, /del metodo/)
  await panel.toggle({ text: new RegExp(CONFIG) })
  t = texto(panel)
  assert.match(t, /Instalación en otro Orca/)
  assert.match(t, /clónalo/)
  await panel.unmount()
  panel = await montar(estadoDe([]))
  await panel.toggle({ text: new RegExp(CONFIG) })
  t = texto(panel)
  assert.match(t, /Solo en el nodo que ejecuta el método\./)
  assert.doesNotMatch(t, /ejecuta el metodo/)
})

test('0.4.1: Flota distingue un rechazo de workspace.list de un éxito vacío', async () => {
  const VACIO = 'Este Orca no lista ningún workspace'
  const abrir = { plugin: { 'kaizen.pestana': 'flota' } }
  const rechazo = { ...FLOTA, filas: [], nodos: 1, enEjecucion: 0, piden: 0, lecturaOk: false, avisos: ['No se pudo leer workspace.list: timeout'] }
  panel = await montar(estadoDe([DIARIO]), rechazo, {}, abrir)
  assert.doesNotMatch(texto(panel), new RegExp(VACIO), 'un rechazo no se presenta como lista vacía')
  assert.match(texto(panel), /No se pudo leer workspace\.list: timeout/)
  await panel.unmount()
  const vacio = { ...FLOTA, filas: [], nodos: 1, enEjecucion: 0, piden: 0, lecturaOk: true, avisos: [] }
  panel = await montar(estadoDe([DIARIO]), vacio, {}, abrir)
  assert.match(texto(panel), new RegExp(VACIO), 'un éxito vacío sí lo declara')
})

// ---------------------------------------------------------------- 0.5.0: selector de maquina conectada

const ID_VM = 'servidor-vm-2'
const NODOS = {
  cli: true,
  aviso: null,
  nodos: [
    { id: 'local', etiqueta: 'Este Orca · equipo-uno', plataforma: 'win32' },
    { id: ID_VM, etiqueta: 'VM Oracle 2', plataforma: 'linux' }
  ]
}
const SOLO_ESTE = { cli: true, aviso: null, nodos: [{ id: 'local', etiqueta: 'Este Orca', plataforma: null }] }
const REMOTO = {
  environmentId: ID_VM,
  leidoEn: '23/12, 11:00 (America/Bogota)',
  ciclos: [DIARIO],
  ciclosLecturaOk: true,
  ciclosTruncated: false,
  flota: {
    ...FLOTA,
    filas: [{ id: 'r1', host: 'local', proyecto: 'Reportia', workspace: 'reportia-main', rama: 'main', estado: 'working', lastActivityAt: 5000 }],
    nodos: 1,
    enEjecucion: 3,
    piden: 2,
    soloLocal: true
  },
  plugin: { instalado: true, estado: 'running', version: '0.4.1', hooks: ['terminal.send', 'agent.tool.before'] },
  avisos: [] as string[],
  error: null as string | null
}
const montarNodo = (opciones: { nodos?: unknown; remoto?: unknown; guardado?: string; estado?: unknown }) => {
  const host = mockHost({
    storage: opciones.guardado === undefined ? {} : { 'kaizen.nodo': opciones.guardado },
    requests: {
      'kaizen.estado': () => opciones.estado ?? estadoDe([DIARIO]),
      'kaizen.flota': () => FLOTA,
      'kaizen.nodos': () => opciones.nodos ?? NODOS,
      'kaizen.remoto': () => {
        const r = opciones.remoto ?? REMOTO
        if (r instanceof Error) throw r
        return r
      },
      'kaizen.activar': () => ({ mensaje: 'x' }),
      'kaizen.abrir': () => ({ mensaje: 'Workspace abierto.' })
    } as never
  })
  return mount(panelModule, { host })
}

test('0.5.0 selector: el Select va debajo de Actualizar y encima de las pestanas, con Este Orca por defecto', async () => {
  panel = await montarNodo({})
  const t = JSON.stringify(panel.tree())
  assert.ok(t.indexOf('Actualizar') < t.indexOf('Máquina observada') && t.indexOf('Máquina observada') < t.indexOf('Secciones'))
  const sel = panel.find({ type: 'Select' })!
  assert.equal(panel.valueOf({ type: 'Select' }), 'local')
  assert.equal(sel.disabled ?? false, false)
  assert.match(t, /Este Orca · equipo-uno/)
  assert.match(t, /VM Oracle 2/)
  assert.ok(!/Nodo remoto/.test(t))
  assert.deepEqual(panel.warnings, [])
})

test('0.5.0 selector: sin servidores emparejados queda deshabilitado con una nota de una linea', async () => {
  panel = await montarNodo({ nodos: SOLO_ESTE })
  assert.equal(panel.find({ type: 'Select' })!.disabled, true)
  assert.match(texto(panel), /No hay otros servidores Orca emparejados desde este equipo/)
  await panel.unmount()
  panel = await montarNodo({ nodos: { cli: false, aviso: 'No se pudo listar las máquinas conectadas: el CLI de Orca no está disponible en este equipo', nodos: SOLO_ESTE.nodos } })
  assert.equal(panel.find({ type: 'Select' })!.disabled, true)
  assert.match(texto(panel), /el CLI de Orca no está disponible/)
  assert.match(texto(panel), /Nodo activo/, 'la vista local sigue funcionando')
})

test('0.5.0 remoto: elegir un servidor muestra Nodo remoto, su rol, sus indicadores y la guardia sin Abrir workspace', async () => {
  panel = await montarNodo({})
  await panel.select({ type: 'Select' }, ID_VM)
  let t = texto(panel)
  assert.match(t, /Nodo remoto/)
  assert.match(t, /Nodo activo/)
  assert.match(t, /Leído 23\/12, 11:00/)
  assert.match(t, /Mejora Continua diaria/)
  assert.match(t, /"3"/)
  assert.match(t, /Guardia running · v0\.4\.1 · 2 hooks/)
  assert.equal(panel.persisted.storage['kaizen.nodo'], ID_VM)
  await panel.select({ type: 'Tabs' }, 'flota')
  t = texto(panel)
  assert.match(t, /reportia-main/)
  assert.equal(panel.find({ text: 'Abrir workspace' }), null)
  assert.match(t, /Solo lectura/)
  await panel.select({ type: 'Tabs' }, 'guardia')
  t = texto(panel)
  assert.match(t, /Guardia armada en ese servidor/)
  assert.match(t, /0\.4\.1/)
  assert.match(t, /almacenamiento privado de cada máquina/)
  assert.deepEqual(panel.warnings, [])
})

test('0.5.0 remoto: Activar ciclo semanal queda deshabilitado y lo explica; Pausado y Nodo cliente salen del servidor observado', async () => {
  panel = await montarNodo({ guardado: ID_VM, remoto: { ...REMOTO, ciclos: [{ ...SEMANAL }] } })
  assert.match(texto(panel), /Ciclo pausado/)
  await panel.toggle({ text: new RegExp(CONFIG) })
  assert.equal(panel.find({ text: 'Activar ciclo semanal' })!.disabled, true)
  assert.match(texto(panel), /Solo actúa sobre el Orca local/)
  await panel.unmount()
  panel = await montarNodo({ guardado: ID_VM, remoto: { ...REMOTO, ciclos: [] } })
  assert.match(texto(panel), /Nodo cliente/)
  assert.match(texto(panel), /Este servidor es nodo cliente/)
})

test('0.5.0 remoto: un servidor desconectado muestra el motivo y «Volver a este Orca» devuelve a la vista local', async () => {
  panel = await montarNodo({ guardado: ID_VM, remoto: { ...REMOTO, ciclos: [], flota: null, plugin: null, error: 'No se pudo leer el servidor: tiempo de espera agotado. Puede estar desconectado.' } })
  let t = texto(panel)
  assert.match(t, /Servidor remoto no disponible/)
  assert.match(t, /tiempo de espera agotado/)
  assert.ok(!/Skeleton/.test(t), 'sin esqueleto fijo')
  assert.equal(panel.find({ type: 'Tabs' }), null)
  await panel.press({ text: 'Volver a este Orca' })
  t = texto(panel)
  assert.equal(panel.valueOf({ type: 'Select' }), 'local')
  assert.equal(panel.persisted.storage['kaizen.nodo'], 'local')
  assert.match(t, /Nodo activo/)
  assert.ok(!/Nodo remoto|Servidor remoto no disponible/.test(t))
  await panel.unmount()
  // Si la propia peticion al worker se rechaza ocurre lo mismo.
  panel = await montarNodo({ guardado: ID_VM, remoto: new Error('sin worker') })
  assert.match(texto(panel), /No se pudo leer el servidor: la consulta fallo/)
  assert.ok(!texto(panel).includes('sin worker'), 'el texto de la excepción no llega al panel')
  assert.ok(panel.find({ text: 'Volver a este Orca' }) !== null)
})

test('0.5.0 selector: si el servidor guardado ya no existe el panel vuelve solo a Este Orca', async () => {
  panel = await montarNodo({ guardado: 'ya-no-existe', nodos: NODOS })
  assert.equal(panel.valueOf({ type: 'Select' }), 'local')
  assert.equal(panel.persisted.storage['kaizen.nodo'], 'local')
  const t = texto(panel)
  assert.match(t, /Nodo activo/)
  assert.ok(!/Nodo remoto/.test(t))
})

test('0.5.0 remoto: la flota remota respeta el truncado y el tope de filas, con clave propia en cada fila', async () => {
  const filas = Array.from({ length: 40 }, (_, i) => ({ id: `r${i}`, host: 'local', proyecto: 'P', workspace: `ws-${i}`, rama: 'main', estado: 'active', lastActivityAt: i }))
  panel = await montarNodo({ guardado: ID_VM, remoto: { ...REMOTO, flota: { ...REMOTO.flota, filas, ocultas: 12, truncated: true } } })
  await panel.select({ type: 'Tabs' }, 'flota')
  const t = texto(panel)
  assert.match(t, /hay 12 más/)
  assert.match(t, /La lista viene truncada/)
  assert.deepEqual(panel.warnings, [])
})

test('0.5.0 panel: los textos nuevos llevan sus tildes', async () => {
  panel = await montarNodo({ guardado: ID_VM })
  const t = texto(panel)
  for (const palabra of ['Máquina observada', 'Leído']) assert.match(t, new RegExp(palabra))
  assert.ok(!/Maquina observada/.test(t))
})

test('0.5.0 remoto: si falla la lectura de ciclos no se dice «Nodo cliente», sino «Ciclo sin leer» con el motivo (la flota sigue)', async () => {
  const caido = { ...REMOTO, ciclos: [], ciclosLecturaOk: false, avisos: ['No se pudo leer automations list: tiempo de espera agotado'] }
  panel = await montarNodo({ guardado: ID_VM, remoto: caido })
  const t = texto(panel)
  assert.match(t, /Ciclo sin leer/)
  assert.match(t, /Ciclos sin leer/)
  assert.match(t, /tiempo de espera agotado/)
  assert.match(t, /no significa que no existan/)
  assert.ok(!/Nodo cliente|Este servidor es nodo cliente|Nodo activo|Ciclo pausado/.test(t))
  assert.match(t, /"3"/, 'los indicadores de la flota se conservan')
  assert.deepEqual(panel.warnings, [])
})

const MCPS = {
  maquina: 'equipo-uno',
  diasAviso: 7,
  filas: [
    { id: 'codebase', nombre: 'codebase-memory-mcp', importante: true, estado: 'reciente', at: Date.UTC(2026, 11, 28, 15, 0), proyecto: 'kaizen-org', disponible: true },
    { id: 'engram-local', nombre: 'engram (local)', importante: true, estado: 'sin-uso', at: null, proyecto: null, disponible: false }
  ],
  sincronizacion: [
    { id: 'engram-cloud', nombre: 'engram cloud (sincronizacion)', importante: true, estado: 'alerta', configurado: true, tokenListo: true, enrolados: 0, ultimoSync: null, comprobadoEn: Date.UTC(2026, 11, 28, 15, 0), causa: null }
  ],
  fuentesHistorial: [{ fuente: 'claude-code' as const, omisiones: [] as { motivo: string; cantidad: number }[] }, { fuente: 'codex' as const, omisiones: [] as { motivo: string; cantidad: number }[] }],
  historialParcial: false,
  historialOmisiones: [] as { motivo: string; cantidad: number }[],
  registro: '{"esquema":"kaizen.uso-mcp/1"}',
  error: null
}

test('MCP obligatorios: muestra ultimo uso y proyecto, y marca en rojo el que no tiene uso registrado', async () => {
  panel = await montar(estadoDe(), FLOTA, { 'kaizen.mcps': () => MCPS }, { plugin: { 'kaizen.pestana': 'mcps' } })
  const t = texto(panel)
  assert.match(t, /codebase-memory-mcp/)
  assert.match(t, /kaizen-org/)
  assert.match(t, /Último uso/)
  assert.match(t, /Sin uso registrado/)
  assert.match(t, /1 sin uso registrado/)
  const rojos = panel.findAll({ type: 'Badge' }).filter((b) => b.props.tone === 'danger')
  assert.ok(rojos.length >= 1, 'el MCP sin uso lleva una insignia roja')
})

test('MCP obligatorios: una lista ilegible se muestra como error, no como lista vacia', async () => {
  panel = await montar(estadoDe(), FLOTA, { 'kaizen.mcps': () => ({ ...MCPS, filas: [], error: 'No se pudo leer la lista de MCP obligatorios: x' }) }, { plugin: { 'kaizen.pestana': 'mcps' } })
  assert.match(texto(panel), /Lista de MCP obligatorios ilegible/)
})

test('MCP obligatorios: engram cloud se muestra como salud de sincronizacion, en rojo sin proyectos enrolados, sin URL ni token', async () => {
  panel = await montar(estadoDe(), FLOTA, { 'kaizen.mcps': () => MCPS }, { plugin: { 'kaizen.pestana': 'mcps' } })
  const t = texto(panel)
  assert.match(t, /engram cloud \(sincronizacion\)/)
  assert.match(t, /Sincronización con problemas/)
  assert.match(t, /Proyectos enrolados/)
  assert.match(t, /Token listo/)
  assert.match(t, /no lo expone el CLI/)
  assert.equal(/ENGRAM_CLOUD/.test(t), false)
})

test('MCP obligatorios: engram cloud sin medir muestra la causa exacta y la acción que la resuelve, sin URL ni token', async () => {
  const esperado: Record<string, RegExp> = {
    'no-instalado': /no está instalado[\s\S]*Acción: instala el CLI `engram`/,
    plazo: /tardó más de 5 segundos[\s\S]*Acción: revisa la red/,
    salida: /no es la salida de `engram cloud status`[\s\S]*Acción: actualiza el CLI/,
    fallo: /terminó con error[\s\S]*Acción: ejecútalo a mano/,
    'no-medida': /no entregó una medida[\s\S]*Acción: comprueba/
  }
  for (const [causa, re] of Object.entries(esperado)) {
    const sync = { ...MCPS.sincronizacion[0]!, estado: 'sin-medir', configurado: null, tokenListo: null, enrolados: null, comprobadoEn: null, causa }
    panel = await montar(estadoDe(), FLOTA, { 'kaizen.mcps': () => ({ ...MCPS, sincronizacion: [sync] }) }, { plugin: { 'kaizen.pestana': 'mcps' } })
    const t = texto(panel)
    assert.match(t, /Sin medir en esta máquina/, causa)
    assert.match(t, re, causa)
    const aviso = t.slice(t.indexOf('Sin medir en esta máquina'), t.indexOf('Sin medir en esta máquina') + 900)
    assert.equal(/ENGRAM_CLOUD|https?:/.test(aviso), false, causa)
    panel.unmount()
  }
})

test('MCP obligatorios: un historial leido de forma parcial avisa que el uso puede estar incompleto', async () => {
  panel = await montar(estadoDe(), FLOTA, { 'kaizen.mcps': () => ({ ...MCPS, historialParcial: true, historialOmisiones: [{ motivo: 'linea_larga', cantidad: 3 }, { motivo: 'tiempo', cantidad: 1 }], fuentesHistorial: [{ fuente: 'claude-code' as const, omisiones: [{ motivo: 'linea_larga', cantidad: 2 }, { motivo: 'tiempo', cantidad: 1 }] }, { fuente: 'codex' as const, omisiones: [{ motivo: 'linea_larga', cantidad: 1 }] }] }) }, { plugin: { 'kaizen.pestana': 'mcps' } })
  assert.match(texto(panel), /Uso leído de forma parcial/)
  assert.match(texto(panel), /Claude Code: líneas demasiado largas descartadas \(2\), plazo agotado \(1\); Codex: líneas demasiado largas descartadas \(1\)/)
  assert.match(texto(panel), /Fuentes de uso: el hook de Orca .* historial local de Claude Code .* historial local de Codex\. Gemini/)
  panel.unmount()
  panel = await montar(estadoDe(), FLOTA, { 'kaizen.mcps': () => MCPS }, { plugin: { 'kaizen.pestana': 'mcps' } })
  assert.equal(/Uso leído de forma parcial/.test(texto(panel)), false)
})

// ---- contrato de errores: la excepcion de cualquier lectura o accion del panel no llega a la pantalla con su texto ni su codigo
const EXC_MENSAJE = ['centinela', 'panel', 'M1n2B3'].join('-')
const EXC_CODIGO = ['centinela', 'codigo', 'V4c5X6'].join('-')
const EXC_RUTA = ['', 'u', 'ana', ['centinela', 'ruta', 'Z7a8S9'].join('-')].join('/')
const excepcionDePanel = (): Error => Object.assign(new Error(`${EXC_MENSAJE} ${EXC_RUTA}`), { code: EXC_CODIGO, path: EXC_RUTA })
const sinCentinelas = (p: TestPanel, donde: string): void => {
  const t = texto(p)
  for (const c of [EXC_MENSAJE, EXC_CODIGO, EXC_RUTA, 'centinela']) assert.ok(!t.includes(c), `${donde}: aparece ${c}`)
}

test('contrato de errores: una excepcion centinela en cada lectura del panel (estado, flota, MCP, maquinas y servidor) se muestra solo como mensaje fijo', async () => {
  const falla = (): never => { throw excepcionDePanel() }
  panel = await montar(estadoDe([DIARIO]), FLOTA, { 'kaizen.estado': falla, 'kaizen.flota': falla, 'kaizen.mcps': falla, 'kaizen.nodos': falla })
  let t = texto(panel)
  sinCentinelas(panel, 'lecturas locales')
  assert.match(t, /No se pudo leer la flota: la consulta fallo/)
  assert.match(t, /No se pudo listar las máquinas conectadas: la consulta fallo/)
  await panel.unmount()
  panel = await montar(estadoDe([DIARIO]), FLOTA, { 'kaizen.mcps': falla }, { plugin: { 'kaizen.pestana': 'mcps' } })
  sinCentinelas(panel, 'mcp')
  assert.match(texto(panel), /No se pudo leer el uso de los MCP: la consulta fallo/)
  await panel.unmount()
  panel = await montarNodo({ guardado: ID_VM, remoto: excepcionDePanel() })
  sinCentinelas(panel, 'servidor remoto')
  assert.match(texto(panel), /No se pudo leer el servidor: la consulta fallo/)
  await panel.unmount()
  panel = await montar(estadoDe([DIARIO]), FLOTA, { 'kaizen.estado': falla }, { plugin: { 'kaizen.pestana': 'guardia' } })
  sinCentinelas(panel, 'estado')
  assert.match(texto(panel), /Guardia no disponible/)
  assert.match(texto(panel), /No se pudo leer el estado: la consulta fallo/)
})

test('contrato de errores: una excepcion centinela al activar el ciclo o abrir un workspace se muestra solo como mensaje fijo', async () => {
  const falla = (): never => { throw excepcionDePanel() }
  panel = await montar(estadoDe([]), FLOTA, { 'kaizen.activar': falla })
  await panel.toggle({ text: new RegExp(CONFIG) })
  await panel.press({ text: 'Activar ciclo semanal' })
  sinCentinelas(panel, 'activar')
  assert.match(texto(panel), /No se pudo activar el ciclo: la accion fallo/)
  await panel.unmount()
  panel = await montar(estadoDe([DIARIO]), FLOTA, { 'kaizen.abrir': falla }, { plugin: { 'kaizen.pestana': 'flota' } })
  await panel.press({ text: 'Abrir workspace' })
  sinCentinelas(panel, 'abrir')
  assert.match(texto(panel), /No se pudo abrir el workspace: la accion fallo/)
})
