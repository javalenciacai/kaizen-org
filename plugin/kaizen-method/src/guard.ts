// Logica pura del guardia: sin importar `orca`, para probarla sola.
//
// El texto se tokeniza como lo haria un shell antes de decidir: se separa en comandos
// (`;`, `&&`, `||`, `|`, `&`, salto de linea, parentesis), se respetan las comillas y se
// evalua cada comando en su posicion de comando. Una cadena entre comillas es un argumento,
// salvo cuando la ejecuta un interprete (`sh -c`, `eval`, `pwsh -Command`) o una sustitucion
// (`$(...)`, comillas invertidas): ahi se entra y se aplican las mismas reglas.

export type Regla = { id: string; porque: string; alternativa: string }

const PORQUE_GENERAL =
  'esa forma esta en la lista de comandos prohibidos del metodo Kaizen (plantillas/brief.md y FLUJO-Y-COMPUERTAS.md, seccion 4)'

const R = {
  rm: {
    id: 'rm -rf',
    porque: PORQUE_GENERAL,
    alternativa:
      'borra solo archivos concretos con `rm <ruta>` o mueve la carpeta fuera del repo, y si hace falta una eliminacion recursiva pidesela al Owner'
  },
  reset: {
    id: 'git reset --hard',
    porque: PORQUE_GENERAL,
    alternativa: 'descarta un archivo con `git restore <archivo>` o aparta los cambios con `git stash push -u -m <etiqueta>`'
  },
  checkout: {
    id: 'git checkout --',
    porque: PORQUE_GENERAL,
    alternativa: 'descarta un archivo con `git restore <archivo>` o aparta los cambios con `git stash push -u -m <etiqueta>`'
  },
  clean: {
    id: 'git clean -fdx',
    porque: PORQUE_GENERAL,
    alternativa: 'mira primero con `git clean -n` y borra solo los archivos concretos que sobran'
  },
  push: {
    id: 'git push --force / -f',
    porque:
      'esa forma esta en la lista de comandos prohibidos del metodo Kaizen (FLUJO-Y-COMPUERTAS.md, seccion 4: no se fuerza la rama base); el plugin no sabe cual es la base y niega todo push forzado',
    alternativa:
      'usa un `git push` normal (tras `git fetch` e integrar los cambios remotos) o integra en local con `git merge --ff-only`'
  },
  mkfs: {
    id: 'mkfs',
    porque: PORQUE_GENERAL,
    alternativa: 'no formatees dispositivos desde un agente: escala la tarea al Owner'
  },
  dd: {
    id: 'dd if=',
    porque: PORQUE_GENERAL,
    alternativa: 'no leas ni escribas dispositivos con `dd` desde un agente; para copiar archivos usa `cp`'
  },
  remove: {
    id: 'Remove-Item -Recurse',
    porque: PORQUE_GENERAL,
    alternativa: 'elimina elementos concretos con `Remove-Item <ruta>` sin `-Recurse` y pide al Owner cualquier borrado recursivo'
  }
} as const satisfies Record<string, Regla>

/** Identificadores de las reglas que el codigo puede aplicar: deben coincidir con las filas de la tabla del README. */
export const REGLAS_DEL_CODIGO: readonly string[] = Object.values(R).map((r) => r.id)

/** Identificador de la regla que deniega `comando`, o `undefined` si pasa (sin patrones locales). */
export function reglaQueDeniega(comando: string): string | undefined {
  return evaluarComando(comando, 0)?.id
}

/** Los diez patrones del metodo, tal como los lista el README (para documentacion y pruebas). */
export const PATRONES_DEL_METODO = [
  'rm -rf',
  'rm -fr',
  'git reset --hard',
  'git checkout --',
  'git clean -fdx',
  'git push --force',
  'git push -f',
  'mkfs',
  'dd if=',
  'Remove-Item -Recurse'
] as const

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

/** Orca rechaza un motivo de mas de 500 caracteres y entonces el agente solo ve un fallo opaco: se mantiene muy por debajo. */
export const MAX_MOTIVO = 480

export function motivo(id: string, porque: string, alternativa: string): string {
  const texto = textoMotivo(id.length > 60 ? `${id.slice(0, 57)}...` : id, porque, alternativa)
  return texto.length <= MAX_MOTIVO ? texto : `${texto.slice(0, MAX_MOTIVO - 3)}...`
}

function textoMotivo(id: string, porque: string, alternativa: string): string {
  return (
    `Kaizen: se denego \`${id}\` porque ${porque}. En su lugar, ${alternativa}. ` +
    'No reintentes ni esperes aprobacion de una persona: reescribe el comando con esa alternativa y continua.'
  )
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
    while (i < palabras.length && palabras[i]!.startsWith('-') && palabras[i] !== '--') {
      i += conValor?.has(palabras[i]!) ? 2 : 1
    }
    if (palabras[i] === '--') i++
    if (nombre === 'timeout') i++ // duracion
    while (i < palabras.length && /^[A-Za-z_]\w*=/.test(palabras[i]!)) i++
  }
  return palabras.slice(i)
}

/**
 * Lee las opciones de un subcomando distinguiendo banderas de valores. El valor de una opcion
 * (`-ofoo`, `-o foo`, `--push-option foo`) se consume ANTES de decidir si `--` cierra la lista:
 * en `-o -- origin main -f` el valor de `-o` es `--` y el `-f` sigue siendo una bandera.
 * Tras un `--` que cierra las opciones todo son rutas y no se analiza mas.
 * Devuelve las letras de banderas sueltas, los nombres de las largas (sin `=valor`) y si hubo `--`.
 */
function leerOpciones(
  args: string[],
  cortaConValor: ReadonlySet<string>,
  largaConValor: ReadonlySet<string>
): { letras: string; largas: string[]; dobleGuion: boolean } {
  let letras = ''
  const largas: string[] = []
  for (let i = 0; i < args.length; i++) {
    const a = args[i]!
    if (a === '--') return { letras, largas, dobleGuion: true }
    if (a.startsWith('--')) {
      const nombre = a.split('=')[0]!
      largas.push(nombre)
      if (largaConValor.has(nombre) && !a.includes('=')) i++ // su valor es el argumento siguiente, sea cual sea
    } else if (/^-[0-9A-Za-z]/.test(a)) {
      // Un grupo de banderas cortas que empieza por digito (`-4f`) sigue siendo un grupo de banderas.
      for (let k = 1; k < a.length; k++) {
        const l = a[k]!
        if (cortaConValor.has(l)) {
          if (k === a.length - 1) i++ // el valor es el argumento siguiente, aunque sea `--`
          break
        }
        letras += l
      }
    }
  }
  return { letras, largas, dobleGuion: false }
}

function evaluarRm(args: string[]): Regla | undefined {
  const { letras, largas } = leerOpciones(args, new Set(), new Set())
  const recursivo = /[rR]/.test(letras) || largas.includes('--recursive')
  const forzado = /f/.test(letras) || largas.includes('--force')
  return recursivo && forzado ? R.rm : undefined
}

const PUSH_CORTA_VALOR = new Set(['o'])
const PUSH_LARGA_VALOR = new Set(['--push-option', '--repo', '--receive-pack', '--exec'])
const CHECKOUT_CORTA_VALOR = new Set(['b', 'B'])
const CHECKOUT_LARGA_VALOR = new Set(['--orphan', '--conflict', '--pathspec-from-file'])
const CLEAN_CORTA_VALOR = new Set(['e'])
const CLEAN_LARGA_VALOR = new Set(['--exclude'])

const GIT_FLAG_CON_VALOR = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--exec-path', '--super-prefix', '--config-env'])

function evaluarGit(args: string[]): Regla | undefined {
  let i = 0
  while (i < args.length && args[i]!.startsWith('-')) i += GIT_FLAG_CON_VALOR.has(args[i]!) ? 2 : 1
  const sub = args[i]
  const resto = args.slice(i + 1)
  switch (sub) {
    case 'reset':
      return leerOpciones(resto, new Set(), new Set()).largas.includes('--hard') ? R.reset : undefined
    case 'checkout':
      return leerOpciones(resto, CHECKOUT_CORTA_VALOR, CHECKOUT_LARGA_VALOR).dobleGuion ? R.checkout : undefined
    case 'clean': {
      const { letras, largas } = leerOpciones(resto, CLEAN_CORTA_VALOR, CLEAN_LARGA_VALOR)
      if (largas.includes('--dry-run') || /n/.test(letras)) return undefined
      const f = /f/.test(letras) || largas.includes('--force')
      return f && /d/.test(letras) && /x/.test(letras) ? R.clean : undefined
    }
    case 'push': {
      const { letras, largas } = leerOpciones(resto, PUSH_CORTA_VALOR, PUSH_LARGA_VALOR)
      return largas.includes('--force') || largas.includes('--force-with-lease') || /f/.test(letras) ? R.push : undefined
    }
    default:
      return undefined
  }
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
  if (nombre === 'rm') return evaluarRm(args)
  if (nombre === 'git') return evaluarGit(args)
  if (/^mkfs(\..+)?$/.test(nombre)) return R.mkfs
  if (nombre === 'dd') return args.some((a) => a.startsWith('if=')) ? R.dd : undefined
  if (nombre === 'remove-item') {
    return args.some((a) => /^-r(e(c(u(r(se?)?)?)?)?)?(:.*)?$/i.test(a)) ? R.remove : undefined
  }
  if (nombre === 'eval') return evaluarComando(args.join(' '), prof + 1)
  if (BASH_LIKE.has(nombre)) {
    // `sh -c "..."`, `bash -lc "..."`: la cadena que sigue a la opcion con `c` se ejecuta.
    for (let i = 0; i < args.length; i++) {
      const a = args[i]!
      if (/^-[A-Za-z]*c[A-Za-z]*$/.test(a) && args[i + 1] !== undefined) return evaluarComando(args[i + 1]!, prof + 1)
    }
    return undefined
  }
  if (POWERSHELL.has(nombre)) {
    for (let i = 0; i < args.length; i++) {
      if (/^-(c|co|com|comm|comma|comman|command)$/i.test(args[i]!)) return evaluarComando(args.slice(i + 1).join(' '), prof + 1)
    }
    return undefined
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

/** Devuelve el motivo de rechazo o `undefined` si el comando puede pasar. Sincrono: decide antes de cualquier espera. */
export function evaluar(comando: string, extras: readonly string[] = []): string | undefined {
  const regla = evaluarComando(comando, 0)
  if (regla) return motivo(regla.id, regla.porque, regla.alternativa)
  const bajo = comando.toLowerCase()
  for (const extra of extras) {
    if (bajo.includes(extra)) {
      return motivo(
        extra,
        'un ajuste local de esta maquina lo prohibe',
        'reescribe el comando sin ese fragmento o pide al Owner que lo ejecute'
      )
    }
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
