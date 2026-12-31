import { assert, mockHost, mountWorker, test } from 'orca/testing'
import { readFileSync } from 'node:fs'
import activar from './worker'
import { BLOQUE, crearLectorHistorial, MAX_ARCHIVO, MAX_LINEA, MAX_LINEAS_ARCHIVO, MAX_TOTAL, PLAZO_BARRIDO_MS, TOLERANCIA_RELOJ_MS, usosDeLinea, VENTANA_DIAS, ventanaDe, type ArchivoHistorial, type DepsHistorial, type Omisiones } from './historial'
import { aStatArchivo, crearHistorialConfinado, estaDentro, MAX_ENTRADAS, nombreSeguro, raizHistorial, type FsHistorial, type StatArchivo } from './mcpsio'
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
function disco(archivos: Record<string, ArchivoFalso>, ahora: () => number = () => T0, omisionesListado: Omisiones = {}) {
  const lecturas: { ruta: string; desde: number; largo: number }[] = []
  const cierres: string[] = []
  const contenido = (a: ArchivoFalso): Uint8Array => a.bytes ?? codificar(a.texto ?? '')
  const deps: DepsHistorial = {
    listar: async () => ({ archivos: Object.entries(archivos).map(([r, a]): ArchivoHistorial => ({ ruta: r, tamano: a.tamano ?? contenido(a).length, modificado: a.modificado ?? T0 - DIA })), omisiones: omisionesListado }),
    abrir: async (r) => {
      const a = archivos[r]
      if (a === undefined) throw new Error(`no existe ${r} ${SECRETO}`)
      return {
        tamano: a.tamano ?? contenido(a).length,
        leer: async (desde, largo) => {
          lecturas.push({ ruta: r, desde, largo })
          return contenido(a).slice(desde, desde + largo)
        },
        cerrar: async () => {
          cierres.push(r)
        }
      }
    },
    ahora
  }
  return { deps, lecturas, cierres }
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

test('lectura acotada: de un archivo mayor que el tope solo se lee la cola, y el parcial por tope de bytes no vuelve a falso al reabrir', async () => {
  const GIB8 = 8 * 1024 * 1024 * 1024
  // Lector simulado: el archivo declara 8 GiB (no se escribe nada) y solo sirve su final, sin el evento inicial.
  const final = codificar(`${linea('mcp__engram__mem_save', { at: T0 - DIA })}\n`)
  const d = disco({ a: { bytes: final, tamano: GIB8 } })
  const leer = crearLectorHistorial(d.deps, MCPS)
  const r1 = await leer()
  assert.equal(r1.parcial, true)
  assert.equal(r1.omisiones.tope_bytes_archivo, 1)
  assert.equal(d.lecturas[0]!.desde, GIB8 - MAX_ARCHIVO, 'empieza a MAX_ARCHIVO bytes del final')
  for (let reapertura = 0; reapertura < 3; reapertura++) {
    const r = await leer()
    assert.equal(r.parcial, true, `reapertura ${reapertura + 1}: sigue parcial aunque no se recupero el evento inicial`)
    assert.deepEqual(r.omisiones, { tope_bytes_archivo: 1 })
  }
})

test('lectura acotada: el parcial solo baja a falso cuando de verdad se recupera lo omitido', async () => {
  const archivos: Record<string, ArchivoFalso> = { a: { bytes: codificar(`${linea('mcp__engram__mem_save')}\n`), tamano: 3 * MAX_ARCHIVO } }
  const d = disco(archivos)
  const leer = crearLectorHistorial(d.deps, MCPS)
  assert.equal((await leer()).parcial, true)
  archivos.a = { texto: linea('mcp__engram__mem_save'), modificado: T0 }
  const r = await leer()
  assert.deepEqual([r.parcial, Object.keys(r.usos)], [false, ['engram-local']], 'el archivo ya cabe entero y se leyo')
  delete archivos.a
  assert.equal((await leer()).parcial, false)
})

test('lectura acotada: una linea valida de 3 MB se descarta, marca parcial por linea_larga, no se pierde el resto y no se olvida al reabrir', async () => {
  const tres = linea('mcp__engram__mem_save', { cwd: 'x'.repeat(3 * 1024 * 1024) })
  assert.ok(tres.length > 3 * 1024 * 1024 && JSON.parse(tres).type === 'assistant', 'es una linea valida')
  const d = disco({ a: { texto: [linea('mcp__codebase-memory-mcp__search_graph', { at: T0 - 2 * DIA }), tres, tres, linea('mcp__engram__mem_save', { at: T0 - DIA })].join('\n') } })
  const leer = crearLectorHistorial(d.deps, MCPS)
  const r = await leer()
  assert.deepEqual(r.omisiones, { linea_larga: 2 })
  assert.deepEqual(Object.keys(r.usos).sort(), ['codebase', 'engram-local'])
  assert.deepEqual((await leer()).omisiones, { linea_larga: 2 }, 'al reabrir sin cambios el aviso persiste')
})

test('lectura acotada: lineas en el borde del tope, sin salto final y con caracteres multibyte partidos entre bloques', async () => {
  const cwdAcentuado = 'ñandú-ü'
  const base = linea('mcp__engram__mem_save', { cwd: cwdAcentuado })
  const relleno = BLOQUE - codificar(base).length - 3 // el caracter multibyte cae justo en la frontera de bloques
  const texto = `${'z'.repeat(Math.max(0, relleno))}\n${base}`
  const r = await crearLectorHistorial(disco({ a: { texto } }).deps, MCPS)()
  assert.equal(r.usos['engram-local']?.proyecto, cwdAcentuado)
  assert.equal(r.parcial, false)
  const exacta = 'y'.repeat(MAX_LINEA)
  const ok = await crearLectorHistorial(disco({ a: { texto: `${exacta}\n${linea('mcp__engram__mem_save')}` } }).deps, MCPS)()
  assert.deepEqual([ok.parcial, Object.keys(ok.usos)], [false, ['engram-local']], 'una linea justo en el tope no se descarta')
  const sobra = await crearLectorHistorial(disco({ a: { texto: `${exacta}y\n${linea('mcp__engram__mem_save')}` } }).deps, MCPS)()
  assert.deepEqual([sobra.omisiones, Object.keys(sobra.usos)], [{ linea_larga: 1 }, ['engram-local']], 'un byte de mas la descarta y marca')
  const crlf = await crearLectorHistorial(disco({ a: { texto: `${linea('mcp__engram__mem_save')}\r\n` } }).deps, MCPS)()
  assert.deepEqual(Object.keys(crlf.usos), ['engram-local'], 'CRLF')
})

test('lectura acotada: un tope de lineas por archivo y otro de bytes total dejan resultado parcial por categoria sin excepcion', async () => {
  const muchas = `${'\n'.repeat(MAX_LINEAS_ARCHIVO + 5)}${linea('mcp__engram__mem_save')}`
  const r1 = await crearLectorHistorial(disco({ a: { texto: muchas } }).deps, MCPS)()
  assert.deepEqual([r1.omisiones, r1.usos], [{ tope_lineas: 1 }, {}])

  const grande = { tamano: MAX_TOTAL, bytes: new Uint8Array(0) }
  const r2 = await crearLectorHistorial(disco({ a: { ...grande, modificado: T0 - DIA }, b: { texto: linea('mcp__engram__mem_save'), modificado: T0 - 2 * DIA } }).deps, MCPS)()
  assert.equal(r2.parcial, true)
  assert.ok((r2.omisiones.tope_bytes_archivo ?? 0) + (r2.omisiones.tope_bytes_total ?? 0) >= 1)
})

test('presupuesto de tiempo: el plazo cubre el listado y las lecturas con un solo reloj, y agotarlo en el listado marca parcial por tiempo', async () => {
  let t = T0
  const d = disco({}, () => t)
  const lento: DepsHistorial = { ...d.deps, listar: async () => { t += PLAZO_BARRIDO_MS + 1_000; return { archivos: [], omisiones: {} } } }
  const r = await crearLectorHistorial(lento, MCPS)()
  assert.deepEqual([r.parcial, r.omisiones.tiempo], [true, 1], 'el listado se llevo 21 s simulados y no queda nada marcado como completo')

  t = T0
  const dos = disco({ x: { texto: linea('mcp__engram__mem_save'), modificado: T0 - 1 * DIA }, y: { texto: linea('mcp__codebase-memory-mcp__search_graph'), modificado: T0 - 2 * DIA } }, () => (t += PLAZO_BARRIDO_MS / 4))
  const r2 = await crearLectorHistorial(dos.deps, MCPS)()
  assert.equal(r2.parcial, true)
  assert.ok((r2.omisiones.tiempo ?? 0) >= 1)
})

test('presupuesto de tiempo y tope de entradas del listado confinado: un directorio enorme o lento se corta y se marca', async () => {
  let t = T0
  const RAIZ = '/base/p'
  const nodos = new Map<string, NodoFalso>()
  for (let i = 0; i < MAX_ENTRADAS + 10; i++) nodos.set(`${RAIZ}/d${i % 50}/f${i}.txt`, archivoFalso('x', i + 1))
  const { fs } = fsFalso(RAIZ, nodos, () => (t += 0))
  const lista = await crearHistorialConfinado(fs, RAIZ).listar(() => false)
  assert.equal(lista.omisiones.listado, 1, 'el tope de entradas corta el listado y lo marca')

  const lento = fsFalso(RAIZ, new Map([[`${RAIZ}/a/a.jsonl`, archivoFalso('x', 1)], [`${RAIZ}/b/b.jsonl`, archivoFalso('x', 2)]]), () => (t += PLAZO_BARRIDO_MS))
  const r = await crearLectorHistorial({ ...crearHistorialConfinado(lento.fs, RAIZ), ahora: () => t }, MCPS)()
  assert.equal(r.parcial, true)
  assert.ok((r.omisiones.tiempo ?? 0) >= 1, 'cada lectura del disco consume reloj simulado y el listado se detiene al vencer el plazo')
})

test('robustez del historial: un archivo ilegible se cuenta como omision y su error no llega a ningun lado', async () => {
  const d = disco({ bueno: { texto: linea('mcp__engram__mem_save') } })
  const con: DepsHistorial = { ...d.deps, listar: async () => ({ archivos: [...(await d.deps.listar(() => false)).archivos, { ruta: 'fantasma', tamano: 5, modificado: T0 - DIA }], omisiones: {} }) }
  const r = await crearLectorHistorial(con, MCPS)()
  assert.deepEqual(Object.keys(r.usos), ['engram-local'])
  assert.deepEqual(r.omisiones, { ilegible: 1 })
  assert.equal(JSON.stringify(r).includes(SECRETO), false)
})

test('descriptores: cada archivo abierto se cierra, tambien cuando la lectura falla', async () => {
  const d = disco({ a: { texto: linea('mcp__engram__mem_save') } })
  const falla: DepsHistorial = { ...d.deps, abrir: async (r) => { const h = (await d.deps.abrir(r))!; return { ...h, leer: async () => { throw new Error(`falla ${SECRETO}`) } } } }
  const r = await crearLectorHistorial(falla, MCPS)()
  assert.deepEqual(r.omisiones, { ilegible: 1 })
  assert.deepEqual(d.cierres, ['a'])
})

// ---- confinamiento e identidad del archivo abierto ------------------------------------------------------------------------------------------------
type NodoFalso = { tipo: 'archivo' | 'enlace' | 'especial'; texto: string; dev: number; ino: number | bigint; nlink: number }
const archivoFalso = (texto: string, ino: number | bigint, extra: Partial<NodoFalso> = {}): NodoFalso => ({ tipo: 'archivo', texto, dev: 1, ino, nlink: 1, ...extra })

/** Sistema de archivos simulado y mutable: el mapa se puede cambiar entre el listado y la apertura para reproducir una carrera. `reloj` se llama en cada operacion de disco. */
type ModoFs = {
  /** Windows real: sin `O_NOFOLLOW` ni `O_NONBLOCK`, abrir una hoja que es un enlace la SIGUE (y no da `ELOOP`) y abrir un archivo especial no lo rechaza. */
  windows?: boolean
  /** Ruta real del descriptor (Linux, `/proc/self/fd`); sin valor el descriptor no la ofrece (Windows, macOS). */
  rutaDescriptor?: (ruta: string) => string | Promise<string>
}
const DESTINO_ENLACE = 555 // en modo Windows, el archivo al que lleva un enlace puesto en la hoja

function fsFalso(raiz: string, nodos: Map<string, NodoFalso>, reloj: () => number = () => 0, reales: Record<string, string> = {}, modo: ModoFs = {}) {
  const registro: string[] = [] // orden de las operaciones de disco por ruta, para comprobar "abrir primero"
  const lecturas: string[] = []
  const abiertos: string[] = []
  const cerrados: string[] = []
  const realpaths: string[] = []
  const gancho: { antesDeAbrir?: () => void; despuesDeAbrir?: () => void } = {}
  const stat = (n: NodoFalso): StatArchivo => ({ size: n.texto.length, mtimeMs: T0 - DIA, dev: BigInt(n.dev), ino: BigInt(n.ino), nlink: n.nlink, enlace: n.tipo === 'enlace', archivo: n.tipo === 'archivo' })
  const hijos = (dir: string): { name: string; nodo: NodoFalso | null }[] => {
    const prefijo = dir.endsWith('/') ? dir : `${dir}/`
    const vistos = new Map<string, NodoFalso | null>()
    for (const [r, n] of nodos) {
      if (!r.startsWith(prefijo)) continue
      const resto = r.slice(prefijo.length)
      const [primero, ...mas] = resto.split('/')
      if (primero === undefined) continue
      vistos.set(primero, mas.length === 0 ? n : null)
    }
    return [...vistos].map(([name, nodo]) => ({ name, nodo }))
  }
  const fs: FsHistorial = {
    readdir: async (dir) => {
      reloj()
      return hijos(dir).map(({ name, nodo }) => ({ name, enlace: nodo?.tipo === 'enlace', directorio: nodo === null, archivo: nodo?.tipo === 'archivo' }))
    },
    lstat: async (r) => {
      reloj()
      registro.push('lstat')
      const n = nodos.get(r)
      if (n === undefined) throw new Error('no existe')
      return stat(n)
    },
    realpath: async (r) => {
      reloj()
      registro.push('realpath')
      realpaths.push(r)
      return reales[r] ?? r
    },
    abrir: async (r) => {
      registro.push('abrir')
      gancho.antesDeAbrir?.()
      const n = nodos.get(r)
      if (n === undefined) throw new Error('no existe')
      // Con `O_NOFOLLOW` (Unix) abrir un enlace falla; en Windows no existe y `open` lo sigue hasta el destino.
      if (n.tipo === 'enlace' && modo.windows !== true) throw new Error('ELOOP')
      abiertos.push(r)
      const congelado: NodoFalso = n.tipo === 'enlace' ? archivoFalso('DESTINO-DEL-ENLACE', DESTINO_ENLACE) : { ...n }
      gancho.despuesDeAbrir?.()
      return {
        fstat: async () => {
          registro.push('fstat')
          return stat(congelado)
        },
        leer: async (desde, largo) => {
          lecturas.push(r)
          return codificar(congelado.texto).slice(desde, desde + largo)
        },
        cerrar: async () => {
          cerrados.push(r)
        },
        ...(modo.rutaDescriptor === undefined
          ? {}
          : {
              rutaReal: async () => {
                registro.push('rutaReal')
                return modo.rutaDescriptor!(r)
              }
            })
      }
    }
  }
  return { fs, abiertos, cerrados, realpaths, gancho, registro, lecturas, reales }
}

const RAIZ = '/base/.claude/projects'
const MCP = linea('mcp__engram__mem_save')
const montar = (extra: Record<string, NodoFalso> = {}) => {
  const nodos = new Map<string, NodoFalso>([[`${RAIZ}/proyecto/bueno.jsonl`, archivoFalso(MCP, 10)], ...Object.entries(extra)])
  const f = fsFalso(RAIZ, nodos)
  return { nodos, f, h: crearHistorialConfinado(f.fs, RAIZ) }
}

test('confinamiento: enlaces, archivos especiales, enlaces duros, nombres con separadores o .. y realpath fuera de la raiz no se listan', async () => {
  const nodos = new Map<string, NodoFalso>([
    [`${RAIZ}/proyecto/bueno.jsonl`, archivoFalso(MCP, 10)],
    [`${RAIZ}/proyecto/enlace.jsonl`, archivoFalso(MCP, 11, { tipo: 'enlace' })],
    [`${RAIZ}/proyecto/fifo.jsonl`, archivoFalso(MCP, 12, { tipo: 'especial' })],
    [`${RAIZ}/proyecto/duro.jsonl`, archivoFalso(MCP, 13, { nlink: 2 })],
    [`${RAIZ}/proyecto/escapa.jsonl`, archivoFalso(MCP, 14)],
    [`${RAIZ}/proyecto/a..b.jsonl`, archivoFalso(MCP, 15)],
    [`${RAIZ}/proyecto/..`, archivoFalso(MCP, 16)]
  ])
  const f = fsFalso(RAIZ, nodos, () => 0, { [`${RAIZ}/proyecto/escapa.jsonl`]: '/otra/ruta/fuera.jsonl' })
  const { archivos } = await crearHistorialConfinado(f.fs, RAIZ).listar(() => false)
  assert.deepEqual(archivos.map((a) => a.ruta).sort(), [`${RAIZ}/proyecto/a..b.jsonl`, `${RAIZ}/proyecto/bueno.jsonl`])
})

test('identidad del archivo abierto: sustituirlo por un enlace entre el listado y la apertura lo descarta y nunca se lee', async () => {
  const { nodos, f, h } = montar()
  const { archivos } = await h.listar(() => false)
  const ruta = archivos[0]!.ruta
  nodos.set(ruta, archivoFalso(linea('mcp__codebase-memory-mcp__search_graph'), 10, { tipo: 'enlace' }))
  assert.equal(await h.abrir(ruta), null)
  assert.deepEqual(f.abiertos, [], 'ni siquiera se intento abrir el enlace')
})

test('identidad del archivo abierto: otro archivo regular, un enlace duro o uno especial puestos despues del listado se descartan y se cierran', async () => {
  for (const [nombre, sustituto] of [['otro archivo regular', archivoFalso('externo', 99)], ['enlace duro', archivoFalso(MCP, 10, { nlink: 2 })], ['archivo especial', archivoFalso(MCP, 10, { tipo: 'especial' })], ['otro dispositivo', archivoFalso(MCP, 10, { dev: 7 })]] as const) {
    const { nodos, f, h } = montar()
    const ruta = (await h.listar(() => false)).archivos[0]!.ruta
    nodos.set(ruta, sustituto)
    assert.equal(await h.abrir(ruta), null, nombre)
    assert.deepEqual(f.cerrados, f.abiertos, `${nombre}: todo descriptor abierto se cierra`)
  }
})

test('identidad del archivo abierto: si el archivo cambia antes de abrirlo, o despues de abrirlo, el descriptor se cierra y se descarta', async () => {
  const casos: [string, (f: ReturnType<typeof fsFalso>, nodos: Map<string, NodoFalso>, ruta: string) => void, 'entre' | 'despues'][] = [
    ['sustituido por otro archivo antes de abrir', (_f, nodos, ruta) => nodos.set(ruta, archivoFalso(MCP, 77)), 'entre'],
    ['sustituido por un enlace tras abrir (reparse point en Windows)', (_f, nodos, ruta) => nodos.set(ruta, archivoFalso(MCP, 10, { tipo: 'enlace' })), 'despues']
  ]
  for (const [nombre, mutar, cuando] of casos) {
    const { nodos, f, h } = montar()
    const ruta = (await h.listar(() => false)).archivos[0]!.ruta
    const alerta = () => mutar(f, nodos, ruta)
    if (cuando === 'entre') f.gancho.antesDeAbrir = alerta
    else f.gancho.despuesDeAbrir = alerta
    assert.equal(await h.abrir(ruta), null, nombre)
    assert.deepEqual(f.cerrados, f.abiertos, `${nombre}: todo descriptor abierto se cierra`)
  }
})

test('identidad del archivo abierto: un archivo que crece entre el fstat del descriptor y el lstat de la ruta se vuelve a medir con tope de intentos y uno que no se estabiliza se descarta', async () => {
  const { nodos, f, h } = montar()
  const ruta = (await h.listar(() => false)).archivos[0]!.ruta
  let n = 0
  f.gancho.despuesDeAbrir = () => {
    if (n++ === 0) nodos.set(ruta, archivoFalso(`${MCP}\n${MCP}`, 10)) // crece una vez, entre el fstat y el lstat
  }
  const a = await h.abrir(ruta)
  assert.notEqual(a, null, 'tras una carrera de crecimiento el segundo intento coincide')
  await a!.cerrar()

  const { nodos: n2, f: f2, h: h2 } = montar()
  const ruta2 = (await h2.listar(() => false)).archivos[0]!.ruta
  let k = 0
  f2.gancho.despuesDeAbrir = () => n2.set(ruta2, archivoFalso(MCP.repeat(2 + k++), 10))
  assert.equal(await h2.abrir(ruta2), null, 'si nunca se estabiliza, tras tres intentos se descarta')
  assert.equal(k, 3)
  assert.deepEqual(f2.cerrados, f2.abiertos)
})

const EXTERNO = '/otra/ruta/fuera.jsonl'

test('apertura confinada: lstat y realpath antes de abrir, y con el descriptor abierto fstat, realpath, lstat y realpath simetricos', async () => {
  const { f, h } = montar()
  const ruta = (await h.listar(() => false)).archivos[0]!.ruta
  f.registro.length = 0
  const a = await h.abrir(ruta)
  assert.notEqual(a, null)
  assert.deepEqual(f.registro, ['lstat', 'realpath', 'abrir', 'fstat', 'realpath', 'lstat', 'realpath'])
  await a!.cerrar()
})

test('apertura confinada: en Linux la ruta del propio descriptor debe quedar dentro de la raiz y donde no existe no se exige', async () => {
  const casos: [string, ModoFs['rutaDescriptor'], boolean][] = [
    ['dentro de la raiz', (r) => r, true],
    ['fuera de la raiz', () => EXTERNO, false],
    ['un hermano con el mismo prefijo', () => `${RAIZ}x/proyecto/bueno.jsonl`, false],
    ['falla al resolverla', () => { throw new Error('falla') }, false]
  ]
  for (const [nombre, rutaDescriptor, acepta] of casos) {
    const nodos = new Map<string, NodoFalso>([[`${RAIZ}/proyecto/bueno.jsonl`, archivoFalso(MCP, 10)]])
    const f = fsFalso(RAIZ, nodos, () => 0, {}, { rutaDescriptor })
    const h = crearHistorialConfinado(f.fs, RAIZ)
    const ruta = (await h.listar(() => false)).archivos[0]!.ruta
    const a = await h.abrir(ruta)
    assert.equal(a !== null, acepta, nombre)
    if (a !== null) await a.cerrar()
    assert.deepEqual(f.cerrados, f.abiertos, `${nombre}: todo descriptor se cierra`)
    if (!acepta) assert.deepEqual(f.lecturas, [], `${nombre}: no se leyo`)
  }
})

test('apertura confinada: un cambio de la ruta real a mitad de la apertura, en cualquiera de las dos lecturas, descarta el archivo', async () => {
  for (const llamadaQueCambia of [2, 3]) {
    const nodos = new Map<string, NodoFalso>([[`${RAIZ}/proyecto/bueno.jsonl`, archivoFalso(MCP, 10)]])
    const f = fsFalso(RAIZ, nodos)
    let tras = false
    let n = 0
    const fs: FsHistorial = {
      ...f.fs,
      realpath: async (r) => {
        if (!tras || r === RAIZ) return f.fs.realpath(r)
        n += 1 // 1: antes de abrir; 2: tras abrir; 3: tras el lstat
        return n === llamadaQueCambia ? '/otra/ruta/fuera.jsonl' : r
      }
    }
    const h = crearHistorialConfinado(fs, RAIZ)
    const ruta = (await h.listar(() => false)).archivos[0]!.ruta
    tras = true
    assert.equal(await h.abrir(ruta), null, `cambia en la lectura ${llamadaQueCambia}`)
    assert.deepEqual(f.lecturas, [])
    assert.deepEqual(f.cerrados, f.abiertos)
  }
  // una ruta real distinta pero tambien dentro de la raiz (un padre sustituido por otro de la misma raiz) tampoco coincide con la de antes
  const nodos = new Map<string, NodoFalso>([[`${RAIZ}/proyecto/bueno.jsonl`, archivoFalso(MCP, 10)]])
  const f = fsFalso(RAIZ, nodos)
  let tras = false
  let n = 0
  const fs: FsHistorial = { ...f.fs, realpath: async (r) => (tras && r !== RAIZ && ++n === 2 ? `${RAIZ}/otro/bueno.jsonl` : f.fs.realpath(r)) }
  const h = crearHistorialConfinado(fs, RAIZ)
  const ruta = (await h.listar(() => false)).archivos[0]!.ruta
  tras = true
  assert.equal(await h.abrir(ruta), null)
})

test('apertura confinada: una ruta que ya resuelve fuera de la raiz antes de abrir no se abre aunque el listado hubiera anotado su identidad', async () => {
  const nodos = new Map<string, NodoFalso>([[`${RAIZ}/proyecto/bueno.jsonl`, archivoFalso(MCP, 10)]])
  const reales: Record<string, string> = {}
  const f = fsFalso(RAIZ, nodos, () => 0, reales, { windows: true })
  const h = crearHistorialConfinado(f.fs, RAIZ)
  const ruta = (await h.listar(() => false)).archivos[0]!.ruta
  reales[ruta] = EXTERNO // un padre pasa a ser un enlace hacia afuera y se queda asi; el listado envenenado tiene la misma identidad
  assert.equal(await h.abrir(ruta), null)
  assert.deepEqual(f.abiertos, [])
})

test('apertura confinada en Windows: un enlace, un archivo especial u otro archivo puesto en la hoja nunca llega a open', async () => {
  const casos: [string, NodoFalso][] = [
    ['enlace de archivo hacia una tuberia, un recurso de red o un archivo externo', archivoFalso(MCP, 10, { tipo: 'enlace' })],
    ['archivo especial', archivoFalso(MCP, 10, { tipo: 'especial' })],
    ['enlace duro', archivoFalso(MCP, 10, { nlink: 2 })],
    ['otro archivo regular', archivoFalso(MCP, 99)]
  ]
  for (const [nombre, sustituto] of casos) {
    const nodos = new Map<string, NodoFalso>([[`${RAIZ}/proyecto/bueno.jsonl`, archivoFalso(MCP, 10)]])
    const f = fsFalso(RAIZ, nodos, () => 0, {}, { windows: true })
    const h = crearHistorialConfinado(f.fs, RAIZ)
    const ruta = (await h.listar(() => false)).archivos[0]!.ruta
    nodos.set(ruta, sustituto)
    f.registro.length = 0
    assert.equal(await h.abrir(ruta), null, nombre)
    assert.deepEqual(f.abiertos, [], `${nombre}: no se llamo a open`)
    assert.equal(f.registro.includes('abrir'), false, `${nombre}: ninguna apertura intentada`)
  }
})

test('apertura confinada en Windows: un enlace puesto en la hoja entre el lstat previo y la apertura abre el destino y se descarta por identidad', async () => {
  const nodos = new Map<string, NodoFalso>([[`${RAIZ}/proyecto/bueno.jsonl`, archivoFalso(MCP, 10)]])
  const f = fsFalso(RAIZ, nodos, () => 0, {}, { windows: true })
  const h = crearHistorialConfinado(f.fs, RAIZ)
  const ruta = (await h.listar(() => false)).archivos[0]!.ruta
  f.gancho.antesDeAbrir = () => nodos.set(ruta, archivoFalso(MCP, 10, { tipo: 'enlace' }))
  assert.equal(await h.abrir(ruta), null)
  assert.deepEqual(f.abiertos, [ruta], 'esta carrera estrecha si llega a open (sin O_NOFOLLOW) pero el destino se descarta')
  assert.deepEqual(f.cerrados, f.abiertos)
  assert.deepEqual(f.lecturas, [])
})

test('identidad del archivo abierto: si el descriptor no es un archivo limpio aunque la ruta lo parezca antes y despues, se descarta', async () => {
  for (const [nombre, extra] of [['enlace duro', { nlink: 2 }], ['archivo especial', { tipo: 'especial' as const }]] as const) {
    const { nodos, f, h } = montar()
    const ruta = (await h.listar(() => false)).archivos[0]!.ruta
    f.gancho.antesDeAbrir = () => nodos.set(ruta, archivoFalso(MCP, 10, extra))
    f.gancho.despuesDeAbrir = () => nodos.set(ruta, archivoFalso(MCP, 10)) // la ruta vuelve a parecer limpia
    assert.equal(await h.abrir(ruta), null, nombre)
    assert.deepEqual(f.cerrados, f.abiertos, nombre)
  }
})

test('confinamiento: un nodo que a la vez es archivo y enlace no se lista y los enteros grandes de la identidad no se redondean', async () => {
  const nodos = new Map<string, NodoFalso>([[`${RAIZ}/proyecto/bueno.jsonl`, archivoFalso(MCP, 10)]])
  const f = fsFalso(RAIZ, nodos)
  const ambiguo: FsHistorial = { ...f.fs, lstat: async (r) => ({ ...(await f.fs.lstat(r)), enlace: true }) }
  assert.deepEqual((await crearHistorialConfinado(ambiguo, RAIZ).listar(() => false)).archivos, [])
  const grande = 9007199254740993n
  const st = aStatArchivo({ size: 3n, mtimeMs: 5n, dev: grande, ino: grande, nlink: 1n, isSymbolicLink: () => false, isFile: () => true })
  assert.equal(st.ino, grande)
  assert.equal(st.dev, grande)
  assert.equal(st.nlink, 1)
})

test('identidad del archivo abierto: sin listado previo no se llama a open', async () => {
  const { f, h } = montar()
  assert.equal(await h.abrir(`${RAIZ}/proyecto/bueno.jsonl`), null)
  assert.deepEqual(f.registro, [])
  assert.deepEqual(f.abiertos, [])
})

test('apertura confinada: un padre sustituido por un enlace antes de abrir da otro archivo y se descarta sin leerlo', async () => {
  const { nodos, f, h } = montar()
  const ruta = (await h.listar(() => false)).archivos[0]!.ruta
  f.gancho.antesDeAbrir = () => {
    nodos.set(ruta, archivoFalso('SECRETO-EXTERNO', 99)) // por el padre enlazado la ruta lleva a un archivo de afuera
    f.reales[ruta] = EXTERNO
  }
  assert.equal(await h.abrir(ruta), null)
  assert.deepEqual(f.lecturas, [])
  assert.deepEqual(f.cerrados, f.abiertos)
})

test('apertura confinada: un padre sustituido por un enlace despues de abrir, con la ruta fuera de la raiz o de otra identidad, se descarta', async () => {
  const casos: [string, (nodos: Map<string, NodoFalso>, reales: Record<string, string>, ruta: string) => void][] = [
    ['la ruta lleva a otro archivo de afuera', (nodos, reales, ruta) => { nodos.set(ruta, archivoFalso('SECRETO-EXTERNO', 99)); reales[ruta] = EXTERNO }],
    ['la ruta lleva a otro archivo pero aparenta estar dentro', (nodos, _r, ruta) => nodos.set(ruta, archivoFalso('SECRETO-EXTERNO', 99))],
    ['la ruta lleva a otro archivo del mismo tamano que aparenta estar dentro', (nodos, _r, ruta) => nodos.set(ruta, archivoFalso(MCP, 99))],
    ['el mismo archivo ya vive fuera de la raiz', (_n, reales, ruta) => { reales[ruta] = EXTERNO }],
    ['la ruta desaparece', (nodos, _r, ruta) => nodos.delete(ruta)]
  ]
  for (const [nombre, mutar] of casos) {
    const { nodos, f, h } = montar()
    const ruta = (await h.listar(() => false)).archivos[0]!.ruta
    f.gancho.despuesDeAbrir = () => mutar(nodos, f.reales, ruta)
    assert.equal(await h.abrir(ruta), null, nombre)
    assert.deepEqual(f.lecturas, [], `${nombre}: no se leyo`)
    assert.deepEqual(f.cerrados, f.abiertos, `${nombre}: el descriptor se cierra`)
  }
})

test('apertura confinada: si realpath, lstat o fstat fallan antes o con el descriptor abierto, el archivo se descarta y el descriptor se cierra', async () => {
  for (const operacion of ['realpath', 'lstat'] as const) {
    for (const llamada of [1, 2, 3]) {
      const nodos = new Map<string, NodoFalso>([[`${RAIZ}/proyecto/bueno.jsonl`, archivoFalso(MCP, 10)]])
      const f = fsFalso(RAIZ, nodos)
      let medir = false // el listado se hace con el disco sano; solo la apertura falla
      let n = 0
      const fs: FsHistorial = { ...f.fs, [operacion]: async (r: string) => (medir && r !== RAIZ && ++n === llamada ? Promise.reject(new Error('fallo')) : f.fs[operacion](r)) }
      const h = crearHistorialConfinado(fs, RAIZ)
      const ruta = (await h.listar(() => false)).archivos[0]!.ruta
      medir = true
      const nombre = `${operacion} #${llamada}`
      if (operacion === 'lstat' && llamada === 3) continue // el lstat solo se pide dos veces por intento
      assert.equal(await h.abrir(ruta), null, nombre)
      assert.deepEqual(f.cerrados, f.abiertos, `${nombre}: todo descriptor se cierra`)
      assert.deepEqual(f.lecturas, [], nombre)
    }
  }
})

test('identidad del archivo abierto: dev e ino se comparan sin perder precision y un ino cero no sirve como identidad', async () => {
  const grande = 9007199254740993n // 2^53 + 1: como number colapsaria con 2^53
  const { nodos, f, h } = montar({ [`${RAIZ}/proyecto/ntfs.jsonl`]: archivoFalso(MCP, grande) })
  const ruta = `${RAIZ}/proyecto/ntfs.jsonl`
  assert.equal((await h.listar(() => false)).archivos.some((a) => a.ruta === ruta), true)
  nodos.set(ruta, archivoFalso(MCP, 9007199254740992n)) // otro archivo cuyo ino coincidiria si se redondeara a number
  assert.equal(await h.abrir(ruta), null)
  nodos.set(ruta, archivoFalso(MCP, grande))
  const a = await h.abrir(ruta)
  assert.notEqual(a, null, 'la misma identidad exacta se acepta')
  await a!.cerrar()
  assert.deepEqual(f.cerrados, f.abiertos)

  const sinIdentidad = montar({ [`${RAIZ}/proyecto/cero.jsonl`]: archivoFalso(MCP, 0) })
  const listados = (await sinIdentidad.h.listar(() => false)).archivos.map((x) => x.ruta)
  assert.equal(listados.includes(`${RAIZ}/proyecto/cero.jsonl`), false, 'un archivo sin identidad no se lista')
})

test('confinamiento del listado: una ruta real que cambia entre el lstat y la segunda comprobacion no se lista', async () => {
  const nodos = new Map<string, NodoFalso>([[`${RAIZ}/proyecto/bueno.jsonl`, archivoFalso(MCP, 10)], [`${RAIZ}/proyecto/cambia.jsonl`, archivoFalso(MCP, 11)]])
  const f = fsFalso(RAIZ, nodos)
  const llamadas = new Map<string, number>()
  const fs: FsHistorial = {
    ...f.fs,
    realpath: async (r) => {
      const n = (llamadas.get(r) ?? 0) + 1
      llamadas.set(r, n)
      return r.endsWith('cambia.jsonl') && n === 2 ? '/otra/ruta/fuera.jsonl' : r // un padre pasa a ser un enlace entre las dos lecturas
    }
  }
  const { archivos } = await crearHistorialConfinado(fs, RAIZ).listar(() => false)
  assert.deepEqual(archivos.map((a) => a.ruta), [`${RAIZ}/proyecto/bueno.jsonl`])
})

test('identidad del archivo abierto: solo se abre lo que el listado aprobo, la raiz se resuelve una sola vez y se lee solo por el descriptor', async () => {
  const { f, h } = montar()
  assert.equal(await h.abrir(`${RAIZ}/proyecto/bueno.jsonl`), null, 'sin listar no hay aprobacion')
  const { archivos } = await h.listar(() => false)
  assert.equal(await h.abrir(`${RAIZ}/proyecto/../../otro.jsonl`), null)
  assert.equal(await h.abrir(archivos[0]!.ruta.replace('bueno', 'nuevo')), null)
  const a = await h.abrir(archivos[0]!.ruta)
  assert.equal(new TextDecoder().decode(await a!.leer(0, 5)), MCP.slice(0, 5))
  await a!.cerrar()
  await h.listar(() => false)
  assert.equal(f.realpaths.filter((r) => r === RAIZ).length, 1, 'el directorio base se resuelve con realpath una sola vez')
})

test('confinamiento: la raiz inexistente da un listado vacio y las reglas de nombre y de pertenencia son estrictas', async () => {
  const f = fsFalso('/x', new Map())
  const sinRaiz: FsHistorial = { ...f.fs, realpath: async () => { throw new Error('no existe') } }
  assert.deepEqual(await crearHistorialConfinado(sinRaiz, '/x').listar(() => false), { archivos: [], omisiones: {} })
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

async function montarWorker(archivos: Record<string, ArchivoFalso>, almacen: Record<string, unknown> = {}, envolver?: (orca: Parameters<typeof activar>[0]) => Parameters<typeof activar>[0], omisionesListado: Omisiones = {}) {
  const host = mockHost({
    capabilities: ['workspace:read', 'storage:own', 'settings:own'] as never,
    results: { 'workspace.list': { workspaces: [], truncated: false }, 'project.list': { projects: [], truncated: false } } as never,
    storage: almacen as never
  })
  const d = disco(archivos, () => T0, omisionesListado)
  const mcps = { leerConfig: () => CONFIG, servidores: () => new Set<string>(), equipo: () => 'equipo-uno', ahora: () => T0, sincronizacion: null, historial: { listar: d.deps.listar, abrir: d.deps.abrir } }
  const worker = await mountWorker({ default: (orca: Parameters<typeof activar>[0]) => activar(envolver === undefined ? orca : envolver(orca), { mcps }) }, { host, hooks: [{ event: 'agent.tool.after' }] })
  return { host, worker, lecturas: d.lecturas }
}

test('panel con agentes fuera de Orca: el uso de Claude Code sale del historial aunque el hook nunca se dispare', async () => {
  const { host, worker } = await montarWorker({ sesion: { texto: [linea('mcp__plugin_engram_engram__mem_save', { at: T0 - 2 * DIA }), linea('mcp__codebase-memory-mcp__search_graph', { at: T0 - 8 * DIA, cwd: ruta('x', 'kaizen-org') })].join('\n') } })
  const e = (await worker.request('kaizen.mcps', {})) as EstadoMcps
  assert.deepEqual(e.filas.map((f) => [f.id, f.estado, f.at, f.proyecto]), [['codebase', 'antiguo', T0 - 8 * DIA, 'kaizen-org'], ['engram-local', 'reciente', T0 - 2 * DIA, 'mi-proyecto']])
  assert.deepEqual([e.historialParcial, e.historialOmisiones], [false, []])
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

test('uso parcial visible: el estado del panel lleva las categorias de omision y no baja a falso al pedirlo otra vez', async () => {
  const { worker } = await montarWorker({ a: { texto: linea('mcp__engram__mem_save') } }, {}, undefined, { listado: 1 })
  for (let i = 0; i < 3; i++) {
    const e = (await worker.request('kaizen.mcps', {})) as EstadoMcps
    assert.deepEqual([e.historialParcial, e.historialOmisiones], [true, [{ motivo: 'listado', cantidad: 1 }]])
  }
  await worker.deactivate()
})

test('sin historial o con historial ilegible el panel sigue funcionando con lo que registro el hook y sin filtrar el error', async () => {
  const host = mockHost({ capabilities: ['workspace:read', 'storage:own', 'settings:own'] as never, results: { 'workspace.list': { workspaces: [], truncated: false }, 'project.list': { projects: [], truncated: false } } as never })
  const mcps = { leerConfig: () => CONFIG, servidores: () => new Set<string>(), equipo: () => 'equipo-uno', ahora: () => T0, sincronizacion: null, historial: { listar: async () => { throw new Error(`falla ${SECRETO}`) }, abrir: async () => null } }
  const worker = await mountWorker({ default: (orca: Parameters<typeof activar>[0]) => activar(orca, { mcps }) }, { host, hooks: [{ event: 'agent.tool.after' }] })
  const e = (await worker.request('kaizen.mcps', {})) as EstadoMcps
  assert.deepEqual(e.filas.map((f) => f.estado), ['sin-uso', 'sin-uso'])
  assert.deepEqual(e.historialOmisiones, [{ motivo: 'ilegible', cantidad: 1 }])
  assert.equal(JSON.stringify(worker.logs).includes(SECRETO) || JSON.stringify(e).includes(SECRETO), false)
  await worker.deactivate()
})

// ---- errores de almacenamiento: codigos fijos, sin texto de la excepcion ----------------------------------------------------------------------------
test('privacidad de errores de almacenamiento: una excepcion con ruta y valor centinela no llega al registro ni al estado del panel, en lectura ni en escritura', async () => {
  const CENTINELA = ['centinela', 'almacen', 'Q7w8e9'].join('-')
  const MENSAJE = `${ruta('Users', 'ana', 'secreto', 'almacen.json')} ${CENTINELA}`
  const rompe = (orca: Parameters<typeof activar>[0]): Parameters<typeof activar>[0] =>
    ({ ...orca, storage: { ...orca.storage, get: async (k: string) => { if (k === 'usoMcp') throw new Error(MENSAJE); return orca.storage.get(k as never) }, set: async (k: string, v: unknown) => { if (k === 'usoMcp') throw new Error(MENSAJE); return orca.storage.set(k as never, v as never) } } }) as never
  const { worker } = await montarWorker({ sesion: { texto: linea('mcp__engram__mem_save', { at: T0 - 2 * DIA }) } }, {}, rompe)
  await worker.hooks.fire('agent.tool.after', { agent: 'claude', workspaceId: null, tool: 'mcp__engram__mem_search', input: {} } as never)
  const e = (await worker.request('kaizen.mcps', {})) as EstadoMcps
  const todo = JSON.stringify([worker.logs, e])
  assert.equal(todo.includes(CENTINELA) || todo.includes('almacen.json') || todo.includes('secreto'), false)
  const registrados = worker.logs.filter((l) => l.includes('error de almacenamiento'))
  assert.ok(registrados.length >= 2, 'se registra la categoria fija de cada fallo (lectura y escrituras)')
  for (const l of registrados) assert.match(l, /^error de almacenamiento \(uso-mcp\): (lectura del registro|escritura del registro desde el (hook|historial))$/)
  await worker.deactivate()
})

test('privacidad de errores de configuracion: el mensaje de la lista curada ilegible es fijo y no repite contenido del archivo', async () => {
  const CENTINELA = ['centinela', 'config', 'K3j4h5'].join('-')
  const host = mockHost({ capabilities: ['workspace:read', 'storage:own', 'settings:own'] as never, results: { 'workspace.list': { workspaces: [], truncated: false }, 'project.list': { projects: [], truncated: false } } as never })
  const mcps = { leerConfig: () => JSON.stringify({ version: 1, mcps: [{ id: 'x', nombre: 'x', servidores: [`${CENTINELA}__malo`] }] }), servidores: () => new Set<string>(), equipo: () => 'equipo-uno', ahora: () => T0, sincronizacion: null, historial: null }
  const worker = await mountWorker({ default: (orca: Parameters<typeof activar>[0]) => activar(orca, { mcps }) }, { host, hooks: [{ event: 'agent.tool.after' }] })
  const e = (await worker.request('kaizen.mcps', {})) as EstadoMcps
  assert.match(e.error ?? '', /^No se pudo leer la lista de MCP obligatorios: revisa que mcps-obligatorios\.json exista y cumpla el formato documentado en el README\.$/)
  assert.equal(JSON.stringify([e, worker.logs]).includes(CENTINELA), false)
  await worker.deactivate()
})

// ---- el mismo contrato contra el sistema de archivos REAL (carpeta temporal propia; se borra al terminar) -------------------------------------------
test('sistema de archivos real: un enlace simbolico y un enlace duro a un archivo externo no se leen y un archivo propio si', async () => {
  const fsp = (await import('node:fs/promises')) as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>
  const os = (await import('node:os')) as unknown as { tmpdir(): string }
  const path = (await import('node:path')) as unknown as { join(...p: string[]): string }
  const base = (await fsp.mkdtemp(path.join(os.tmpdir(), 'kz-hist-'))) as string
  const proc = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process
  const previo = proc.env.CLAUDE_CONFIG_DIR
  try {
    const proyectos = path.join(base, 'cfg', 'projects', 'p')
    const fuera = path.join(base, 'fuera')
    await fsp.mkdir(proyectos, { recursive: true })
    await fsp.mkdir(fuera, { recursive: true })
    await fsp.writeFile(path.join(proyectos, 'propio.jsonl'), linea('mcp__engram__mem_save', { at: Date.now() - DIA }))
    await fsp.writeFile(path.join(fuera, 'externo.jsonl'), linea('mcp__codebase-memory-mcp__search_graph', { at: Date.now() - DIA }))
    await fsp.symlink(path.join(fuera, 'externo.jsonl'), path.join(proyectos, 'enlace.jsonl'))
    await fsp.link(path.join(fuera, 'externo.jsonl'), path.join(proyectos, 'duro.jsonl'))
    await fsp.symlink(fuera, path.join(proyectos, 'carpeta-enlace'))
    proc.env.CLAUDE_CONFIG_DIR = path.join(base, 'cfg')
    const { historialPorDefecto } = await import('./mcpsio')
    const r = await crearLectorHistorial({ ...historialPorDefecto(), ahora: () => Date.now() }, MCPS)()
    assert.deepEqual(Object.keys(r.usos), ['engram-local'], 'solo el archivo propio cuenta; el enlace, el enlace duro y la carpeta enlazada no')
    assert.equal(r.parcial, false)
  } finally {
    if (previo === undefined) delete proc.env.CLAUDE_CONFIG_DIR
    else proc.env.CLAUDE_CONFIG_DIR = previo
    await fsp.rm(base, { recursive: true, force: true })
  }
})

test('sistema de archivos real: la hoja o una carpeta padre sustituidas por enlaces despues del listado se descartan y el archivo propio se abre', async () => {
  const fsp = (await import('node:fs/promises')) as unknown as Record<string, (...a: unknown[]) => Promise<unknown>>
  const os = (await import('node:os')) as unknown as { tmpdir(): string }
  const path = (await import('node:path')) as unknown as { join(...p: string[]): string }
  const base = (await fsp.mkdtemp(path.join(os.tmpdir(), 'kz-hist-'))) as string
  const proc = (globalThis as unknown as { process: { env: Record<string, string | undefined> } }).process
  const previo = proc.env.CLAUDE_CONFIG_DIR
  try {
    const cfg = path.join(base, 'cfg')
    const fuera = path.join(base, 'fuera')
    await fsp.mkdir(path.join(cfg, 'projects', 'p'), { recursive: true })
    await fsp.mkdir(path.join(cfg, 'projects', 'q'), { recursive: true })
    await fsp.mkdir(fuera, { recursive: true })
    const texto = linea('mcp__engram__mem_save', { at: Date.now() - DIA })
    for (const n of ['p', 'q']) await fsp.writeFile(path.join(cfg, 'projects', n, 'a.jsonl'), texto)
    await fsp.writeFile(path.join(fuera, 'a.jsonl'), texto) // mismo nombre y contenido: solo la identidad lo distingue
    proc.env.CLAUDE_CONFIG_DIR = cfg
    const { historialPorDefecto } = await import('./mcpsio')
    const h = historialPorDefecto()
    const { archivos } = await h.listar(() => false)
    assert.equal(archivos.length, 2)
    const rutaP = path.join(cfg, 'projects', 'p', 'a.jsonl')
    const rutaQ = path.join(cfg, 'projects', 'q', 'a.jsonl')
    await fsp.rename(rutaP, `${rutaP}.x`)
    await fsp.symlink(path.join(fuera, 'a.jsonl'), rutaP) // hoja sustituida por un enlace
    assert.equal(await h.abrir(rutaP), null, 'hoja enlazada')
    await fsp.rename(path.join(cfg, 'projects', 'q'), path.join(cfg, 'projects', 'q.x'))
    await fsp.symlink(fuera, path.join(cfg, 'projects', 'q')) // carpeta padre sustituida por un enlace
    assert.equal(await h.abrir(rutaQ), null, 'carpeta padre enlazada')
    await fsp.rm(path.join(cfg, 'projects', 'q'))
    await fsp.rename(path.join(cfg, 'projects', 'q.x'), path.join(cfg, 'projects', 'q'))
    const a = await h.abrir(rutaQ)
    assert.notEqual(a, null, 'el archivo propio intacto se abre con la ruta del descriptor dentro de la raiz')
    assert.equal(new TextDecoder().decode(await a!.leer(0, 8)), texto.slice(0, 8))
    await a!.cerrar()
  } finally {
    if (previo === undefined) delete proc.env.CLAUDE_CONFIG_DIR
    else proc.env.CLAUDE_CONFIG_DIR = previo
    await fsp.rm(base, { recursive: true, force: true })
  }
})
