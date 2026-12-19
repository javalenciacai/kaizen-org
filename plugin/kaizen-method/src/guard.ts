// Motor del guardia: sin reglas escritas a mano.
//
// Las reglas son DATOS (`reglas.ts`, la tabla del contrato). Este modulo solo sabe:
//   1. tokenizar el texto como lo haria un shell (comandos, comillas, redirecciones, sustituciones),
//   2. entrar en lo que un interprete ejecuta (`sh -c`, `eval`, `pwsh -Command`) o una sustitucion,
//   3. despachar cada orden contra las filas de la tabla con un unico algoritmo generico.
// Cada deniego devuelve la fila que lo produjo (`id` y `motivo` salen de ella). No hay ningun
// `switch` por orden ni por subcomando: una forma que la tabla no describe no puede denegarse.

import { CONSULTAS, MAX_MOTIVO, PATRONES_DEL_METODO, REGLAS, type Condicion, type Regla } from './reglas'

export { MAX_MOTIVO, PATRONES_DEL_METODO }

/** Lo que devuelve un deniego: la fila (o `local:<patron>`) y el texto exacto para el agente. */
export type Veredicto = { id: string; motivo: string; forma: string }

const CANONICAS = new Set(PATRONES_DEL_METODO.map(normaliza))

function normaliza(s: string): string {
  return s.trim().replace(/\s+/g, ' ').toLowerCase()
}

/** Patrones extra del usuario: una linea cada uno, texto literal; vacias, comentarios (#) y las del metodo se ignoran. */
export function extrasDelAjuste(valor: unknown): string[] {
  if (typeof valor !== 'string') return []
  return valor
    .split(/\r?\n/)
    .map(normaliza)
    .filter((l) => l !== '' && !l.startsWith('#') && !CANONICAS.has(l))
}

/** Motivo de un patron local del usuario (los del metodo llevan el suyo en la tabla). */
export function motivoLocal(patron: string): string {
  const id = patron.length > 60 ? `${patron.slice(0, 57)}...` : patron
  const texto =
    `Kaizen [local]: se denego \`${id}\` porque un ajuste local de esta maquina lo prohibe. ` +
    'En su lugar, reescribe el comando sin ese fragmento o pide al Owner que lo ejecute. ' +
    'No reintentes ni esperes aprobacion de una persona: reescribe el comando con esa alternativa y continua.'
  return texto.length <= MAX_MOTIVO ? texto : `${texto.slice(0, MAX_MOTIVO - 3)}...`
}

// ---------------------------------------------------------------- tokenizador

const MAX_PROFUNDIDAD = 6

/** Una orden: sus palabras ya sin comillas, y los trozos que hay que evaluar por ejecutarse (`$(...)`, comillas invertidas). */
type Orden = { palabras: string[]; sustituciones: string[] }

/**
 * Devuelve el contenido de `$(...)` que empieza en `i` (apunta a `$`) y la posicion tras el `)`.
 * Un parentesis entre comillas, escapado o dentro de una sustitucion anidada no cierra.
 */
function leerSustitucion(s: string, i: number): { texto: string; fin: number } {
  let prof = 0
  for (let j = i + 1; j < s.length; j++) {
    const c = s[j]!
    if (c === '\\') j++
    else if (c === "'") {
      const cierre = s.indexOf("'", j + 1)
      j = cierre === -1 ? s.length : cierre
    } else if (c === '"') {
      j = saltarDobles(s, j)
    } else if (c === '(') prof++
    else if (c === ')') {
      prof--
      if (prof === 0) return { texto: s.slice(i + 2, j), fin: j + 1 }
    }
  }
  return { texto: s.slice(i + 2), fin: s.length }
}

/** Dado `j` en una comilla doble de apertura, devuelve la posicion de la comilla de cierre (saltando `$(...)` y escapes). */
function saltarDobles(s: string, j: number): number {
  for (let k = j + 1; k < s.length; k++) {
    if (s[k] === '\\') k++
    else if (s[k] === '$' && s[k + 1] === '(') k = leerSustitucion(s, k).fin - 1
    else if (s[k] === '"') return k
  }
  return s.length
}

/** Sustituciones ejecutables dentro de un texto entre comillas dobles. */
function sustitucionesEnDobles(s: string): string[] {
  const salida: string[] = []
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\') i++
    else if (s[i] === '$' && s[i + 1] === '(') {
      const { texto, fin } = leerSustitucion(s, i)
      salida.push(texto)
      i = fin - 1
    } else if (s[i] === '`') {
      const cierre = s.indexOf('`', i + 1)
      salida.push(s.slice(i + 1, cierre === -1 ? s.length : cierre))
      if (cierre === -1) break
      i = cierre
    }
  }
  return salida
}

const ESCAPABLES = new Set(['"', "'", '\\', ' ', ';', '&', '|', '(', ')', '$', '`', '<', '>', '#'])

export function tokenizar(texto: string): Orden[] {
  const ordenes: Orden[] = []
  let palabras: string[] = []
  let sustituciones: string[] = []
  let palabra = ''
  let hayPalabra = false
  let descartarSiguiente = false // el objetivo de una redireccion no es un argumento
  const cerrarPalabra = (): void => {
    if (hayPalabra) {
      if (descartarSiguiente) descartarSiguiente = false
      else palabras.push(palabra)
    }
    palabra = ''
    hayPalabra = false
  }
  const cerrarOrden = (): void => {
    cerrarPalabra()
    descartarSiguiente = false
    if (palabras.length > 0 || sustituciones.length > 0) ordenes.push({ palabras, sustituciones })
    palabras = []
    sustituciones = []
  }
  let i = 0
  while (i < texto.length) {
    const c = texto[i]!
    if (c === "'") {
      const fin = texto.indexOf("'", i + 1)
      palabra += texto.slice(i + 1, fin === -1 ? texto.length : fin)
      hayPalabra = true
      i = fin === -1 ? texto.length : fin + 1
    } else if (c === '"') {
      const j = saltarDobles(texto, i)
      const cuerpo = texto.slice(i + 1, j)
      sustituciones.push(...sustitucionesEnDobles(cuerpo))
      palabra += cuerpo.replace(/\\(["\\$`])/g, '$1')
      hayPalabra = true
      i = j + 1
    } else if (c === '\\') {
      const sig = texto[i + 1]
      if (sig === '\n') i += 2
      else if (sig !== undefined && ESCAPABLES.has(sig)) {
        palabra += sig
        hayPalabra = true
        i += 2
      } else {
        palabra += c
        hayPalabra = true
        i++
      }
    } else if (c === '$' && texto[i + 1] === '(') {
      // `$(...)` fuera de comillas: su contenido es un comando mas.
      const { texto: dentro, fin } = leerSustitucion(texto, i)
      cerrarPalabra()
      sustituciones.push(dentro)
      i = fin
    } else if (c === '<' || c === '>') {
      // Redireccion: `>`, `>>`, `2>`, `2>&1`, `<`, `<<`: se separa del argumento al que va pegada.
      if (hayPalabra && /^\d+$/.test(palabra)) {
        palabra = ''
        hayPalabra = false // el descriptor (`2` en `2>`) es parte de la redireccion
      } else cerrarPalabra()
      i++
      while (i < texto.length && (texto[i] === c || texto[i] === '&' || texto[i] === '|')) i++
      descartarSiguiente = true
    } else if (c === ' ' || c === '\t') {
      cerrarPalabra()
      i++
    } else if (c === '#' && !hayPalabra) {
      const fin = texto.indexOf('\n', i)
      i = fin === -1 ? texto.length : fin
    } else if (';&|()\n\r`'.includes(c)) {
      if (c === '&' && texto[i + 1] === '>') {
        // `&>` y `&>>`: redireccion de salida y error, no un separador de comandos.
        cerrarPalabra()
        i += 2
        while (texto[i] === '>') i++
        descartarSiguiente = true
        continue
      }
      cerrarOrden()
      i++
    } else {
      palabra += c
      hayPalabra = true
      i++
    }
  }
  cerrarOrden()
  return ordenes
}

// ------------------------------------------------------------ posicion de comando

const BASH_LIKE = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'ash', 'fish'])
// Opciones del interprete que toman el argumento siguiente como valor (no son la cadena a ejecutar).
const BASH_OPCION_CON_VALOR = new Set(['--rcfile', '--init-file'])
const POWERSHELL = new Set(['pwsh', 'powershell', 'pwsh.exe', 'powershell.exe'])
// Envoltorios que ejecutan lo que va detras: se pelan hasta llegar a la orden real.
const ENVOLTORIOS = new Set(['sudo', 'doas', 'nohup', 'time', 'exec', 'command', 'builtin', 'xargs', 'env', 'nice', 'ionice', 'stdbuf', 'timeout', 'setsid', 'then', 'do', 'else', 'elif', 'if', 'while', 'until', '!', '{', '}'])
const FLAG_CON_VALOR: Record<string, Set<string>> = {
  sudo: new Set(['-u', '-g', '-h', '-p', '-C', '-T', '-r', '-t', '-U']),
  doas: new Set(['-u', '-C']),
  env: new Set(['-u', '-C', '-S']),
  nice: new Set(['-n']),
  ionice: new Set(['-c', '-n', '-p']),
  timeout: new Set(['-s', '-k']),
  xargs: new Set(['-I', '-n', '-P', '-L', '-d', '-E', '-s', '-a'])
}

const base = (p: string): string => p.replace(/^.*[\\/]/, '')

/** Una opcion del envoltorio es de consulta si lleva alguna de sus letras (`-v`, `-lU`...) o es una de sus largas (`--list`). */
function esOpcionDeConsulta(e: { letras: string; largas?: readonly string[] }, opcion: string): boolean {
  if (e.largas?.includes(opcion)) return true
  return /^-[A-Za-z]+$/.test(opcion) && [...e.letras].some((l) => opcion.includes(l))
}

/** Quita envoltorios y asignaciones `VAR=valor`; devuelve las palabras desde la orden real. */
function pelar(palabras: string[]): string[] {
  let i = 0
  while (i < palabras.length) {
    const p = palabras[i]!
    if (/^[A-Za-z_]\w*=/.test(p)) {
      i++
      continue
    }
    const nombre = base(p).toLowerCase()
    if (!ENVOLTORIOS.has(nombre)) break
    i++
    const conValor = FLAG_CON_VALOR[nombre]
    const consulta = CONSULTAS.envoltorios.find((e) => e.orden === nombre)
    while (i < palabras.length && palabras[i]!.startsWith('-') && palabras[i] !== '--') {
      // `command -v mkfs`: una consulta; lo que sigue es un nombre que se busca y no se promueve a orden.
      // Igual `sudo -l mkfs` / `sudo --list mkfs`: preguntar que se puede ejecutar no ejecuta nada.
      if (consulta !== undefined && esOpcionDeConsulta(consulta, palabras[i]!)) return []
      i += conValor?.has(palabras[i]!) ? 2 : 1
    }
    if (palabras[i] === '--') i++
    if (nombre === 'timeout') i++ // duracion
    while (i < palabras.length && /^[A-Za-z_]\w*=/.test(palabras[i]!)) i++
  }
  return palabras.slice(i)
}

type Opciones = { letras: string; largas: string[]; dobleGuion: boolean; consulta: boolean }

/**
 * Lee las opciones de una orden distinguiendo banderas de valores. El valor de una opcion
 * (`-ofoo`, `-o foo`, `--push-option foo`) se consume ANTES de decidir si `--` cierra la lista:
 * en `-o -- origin main -f` el valor de `-o` es `--` y el `-f` sigue siendo una bandera.
 * Tras un `--` que cierra las opciones todo son rutas y no se analiza mas.
 * Devuelve las letras de banderas sueltas, los nombres de las largas (sin `=valor` cuando la fila declara que la opcion lo admite), si hubo `--`
 * y si es una CONSULTA (`--help`, `-h`...): eso se decide SOLO sobre las opciones propias de la orden, nunca sobre el valor de una opcion
 * (en `git push -o --help origin main -f` el `--help` es el valor de `-o`: ni convierte la orden en consulta ni oculta el `-f`).
 */
function leerOpciones(
  args: string[],
  cortaConValor: ReadonlySet<string>,
  largaConValor: ReadonlySet<string>,
  largaConIgual: ReadonlySet<string>
): Opciones {
  let letras = ''
  let consulta = false
  const largas: string[] = []
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!
    if (a === '--') return { letras, largas, dobleGuion: true, consulta }
    if (CONSULTAS.opciones.includes(a)) consulta = true
    if (a.startsWith('--')) {
      // `--x=valor` es la opcion `--x` solo si la fila declara que `--x` admite valor; si no, es OTRA opcion
      // (`--force=false` no es `--force`) y se guarda entera, sin coincidir con ninguna condicion de la fila.
      const igual = a.indexOf('=')
      const nombre = igual === -1 ? a : a.slice(0, igual)
      const admiteValor = largaConValor.has(nombre) || largaConIgual.has(nombre)
      largas.push(igual === -1 || admiteValor ? nombre : a)
      if (largaConValor.has(nombre) && igual === -1) i++ // su valor es el argumento siguiente, sea cual sea
    } else if (/^-[0-9A-Za-z]/.test(a)) {
      // Un grupo de banderas cortas que empieza por digito (`-4f`) sigue siendo un grupo de banderas.
      // Solo las letras ANTERIORES a un `=` son banderas: en `-u=false` o `-r=foo` lo que sigue al `=` es un valor.
      const igual = a.indexOf('=')
      const grupo = igual === -1 ? a : a.slice(0, igual)
      for (let k = 1; k < grupo.length; k++) {
        const l = grupo[k]!
        if (cortaConValor.has(l)) {
          if (k === grupo.length - 1 && igual === -1) i++ // el valor es el argumento siguiente, aunque sea `--`
          break
        }
        letras += l
      }
    }
  }
  return { letras, largas, dobleGuion: false, consulta }
}

function cumple(c: Condicion, opc: Opciones, args: readonly string[]): boolean {
  if (c.letras !== undefined && [...c.letras].some((l) => opc.letras.includes(l))) return true
  if (c.largas?.some((l) => opc.largas.includes(l))) return true
  if (c.dobleGuion && opc.dobleGuion) return true
  const prefijo = c.argumentoCon
  if (prefijo !== undefined && args.some((a) => a.startsWith(prefijo))) return true
  const p = c.parametro
  if (p !== undefined) {
    // Parametro de PowerShell o abreviatura suya, con o sin `:valor`, sin distinguir mayusculas.
    return args.some((a) => {
      if (!a.startsWith('-')) return false
      const [nombre, ...valor] = a.slice(1).split(':')
      if (valor.join(':').toLowerCase() === '$false') return false // `-Recurse:$false` apaga el parametro
      const n = nombre!.toLowerCase()
      return n.length >= p.minimo && p.nombre.startsWith(n)
    })
  }
  return false
}

/** Aplica UNA fila a una orden ya pelada: el mismo algoritmo para todas. */
function aplica(regla: Regla, nombre: string, args: string[]): boolean {
  const p = regla.patron
  const coincide = nombre === p.orden || (p.sufijoConPunto === true && nombre.startsWith(`${p.orden}.`))
  if (!coincide) return false
  let resto = args
  if (p.subcomando !== undefined) {
    let i = 0
    const globales = new Set(p.globalesConValor ?? [])
    while (i < args.length && args[i]!.startsWith('-')) i += globales.has(args[i]!) ? 2 : 1
    if (args[i] !== p.subcomando) return false
    resto = args.slice(i + 1)
  }
  const opc = leerOpciones(resto, new Set(p.cortaConValor ?? ''), new Set(p.largaConValor ?? []), new Set(p.largaConIgual ?? []))
  // `mkfs --help`, `mkfs -h`: pedir ayuda o version no ejecuta nada (las opciones de consulta salen de los datos).
  if (opc.consulta) return false
  if (p.salvo?.some((c) => cumple(c, opc, resto))) return false
  return p.requiere.every((c) => cumple(c, opc, resto))
}

/**
 * Cadena que ejecuta un interprete tipo `sh`. Solo se leen las OPCIONES del interprete: se para en el
 * primer argumento que no es una opcion (el script) porque lo que sigue es del script, no del interprete.
 */
function cadenaDeShell(args: string[]): string | undefined {
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!
    if (a === '--' || !/^[-+]/.test(a)) return undefined // fin de opciones o nombre de script
    if (BASH_OPCION_CON_VALOR.has(a)) {
      i++
      continue
    }
    if (/^-[A-Za-z]+$/.test(a)) {
      if (a.includes('c')) return args[i + 1] // `-c`, `-lc`: la cadena que sigue se ejecuta
      if (/[oO]$/.test(a)) i++ // `-o nombre`, `-O opcion`: toman valor
    } else if (/^\+[oO]$/.test(a)) i++
  }
  return undefined
}

// Opciones de PowerShell que toman valor: su argumento no es la orden.
const PS_CON_VALOR = new Set(['-executionpolicy', '-ep', '-windowstyle', '-w', '-workingdirectory', '-wd', '-inputformat', '-outputformat', '-configurationname', '-version', '-psconsolefile'])

/** Cadena que ejecuta `pwsh -Command ...`; `-File` y cualquier argumento posicional son del script. */
function cadenaDePowerShell(args: string[]): string | undefined {
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!.toLowerCase()
    if (/^-(c|co|com|comm|comma|comman|command)$/.test(a)) return args.slice(i + 1).join(' ')
    if (!a.startsWith('-')) return undefined
    if (PS_CON_VALOR.has(a) || a === '-file' || a === '-f') {
      if (a === '-file' || a === '-f') return undefined
      i++
    }
  }
  return undefined
}

function evaluarOrden(orden: Orden, prof: number): Regla | undefined {
  for (const s of orden.sustituciones) {
    const r = evaluarComando(s, prof + 1)
    if (r) return r
  }
  const p = pelar(orden.palabras)
  if (p.length === 0) return undefined
  const nombre = base(p[0]!).toLowerCase()
  const args = p.slice(1)
  const regla = reglasActivas.find((r) => aplica(r, nombre, args))
  if (regla) return regla
  if (nombre === 'eval') return evaluarComando(args.join(' '), prof + 1)
  if (BASH_LIKE.has(nombre)) {
    const cadena = cadenaDeShell(args)
    return cadena === undefined ? undefined : evaluarComando(cadena, prof + 1)
  }
  if (POWERSHELL.has(nombre)) {
    const cadena = cadenaDePowerShell(args)
    return cadena === undefined ? undefined : evaluarComando(cadena, prof + 1)
  }
  return undefined
}

function evaluarComando(texto: string, prof: number): Regla | undefined {
  // Mas de MAX_PROFUNDIDAD niveles de anidamiento no se analizan: queda fuera del contrato (README).
  if (prof > MAX_PROFUNDIDAD) return undefined
  for (const orden of tokenizar(texto)) {
    const r = evaluarOrden(orden, prof)
    if (r) return r
  }
  return undefined
}

// El guardia usa las filas de la tabla; `conReglas` permite a las pruebas ensayar tablas mutadas.
let reglasActivas: readonly Regla[] = REGLAS

/** Ejecuta `fn` con otra tabla de reglas (solo para pruebas de mutacion). */
export function conReglas<T>(reglas: readonly Regla[], fn: () => T): T {
  const anteriores = reglasActivas
  reglasActivas = reglas
  try {
    return fn()
  } finally {
    reglasActivas = anteriores
  }
}

/** Fila de la tabla que deniega `comando`, o `undefined` si pasa (sin patrones locales). */
export function reglaQueDeniega(comando: string): Regla | undefined {
  return evaluarComando(comando, 0)
}

/** Veredicto de rechazo (fila + motivo) o `undefined` si el comando puede pasar. Sincrono: decide antes de cualquier espera. */
export function evaluar(comando: string, extras: readonly string[] = []): Veredicto | undefined {
  const regla = evaluarComando(comando, 0)
  if (regla) return { id: regla.id, motivo: regla.motivo, forma: regla.patrones.join(' / ') }
  const bajo = comando.toLowerCase()
  for (const extra of extras) {
    if (bajo.includes(extra)) return { id: `local:${extra}`, motivo: motivoLocal(extra), forma: extra }
  }
  return undefined
}

/** Textos ejecutables de la entrada de una herramienta del agente (Bash y equivalentes). */
export function comandosDeHerramienta(input: unknown): string[] {
  if (typeof input === 'string') return [input]
  if (input === null || typeof input !== 'object' || Array.isArray(input)) return []
  const salida: string[] = []
  for (const clave of ['command', 'cmd', 'script', 'commands']) {
    const v = (input as Record<string, unknown>)[clave]
    if (typeof v === 'string') salida.push(v)
    else if (Array.isArray(v)) salida.push(...v.filter((x): x is string => typeof x === 'string'))
  }
  return salida
}
