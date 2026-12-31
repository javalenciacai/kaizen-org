// Uso real de los MCP leido del historial local de Claude Code (`~/.claude/projects/**/*.jsonl`), para los agentes que NO emiten
// `agent.tool.after` (los lanzados fuera de una terminal de Orca: Claude Code en VS Code, en una terminal externa o en Claude Desktop).
//
// Privacidad: cada linea del historial trae prompts, rutas, argumentos y resultados. De ella se extraen SOLO tres datos: el nombre de la
// herramienta (para resolver el id canonico del MCP), la hora y el ultimo segmento del directorio de trabajo (nombre corto de proyecto).
// El resto de la linea se descarta en el acto: no se guarda, no se muestra, no se registra y ningun error lleva texto del archivo.
// Es un analisis estructurado (JSON), no una busqueda de patrones: una linea cuenta si y solo si es un mensaje del asistente con un
// bloque `tool_use` cuyo `name` es `mcp__<servidor>__<herramienta>` de un servidor de la lista curada.
import { idDeHerramienta, nombreCorto, type McpDef } from './mcps'

/** Cuanto hacia atras se mira: un evento anterior a esta ventana no cuenta, este en el archivo que este. Un uso mas antiguo sale como «Sin uso registrado». */
export const VENTANA_DIAS = 30
/** Tolerancia fija del reloj: un evento con hora posterior a «ahora» mas esto es invalido (no cuenta como uso reciente). */
export const TOLERANCIA_RELOJ_MS = 5 * 60_000
/** Bytes que se leen de un archivo: solo su cola (lo mas reciente); lo anterior se ignora. */
export const MAX_ARCHIVO = 64 * 1024 * 1024
/** Bytes que se leen en un barrido completo. */
export const MAX_TOTAL = 512 * 1024 * 1024
/** Longitud maxima de una linea: una mas larga se descarta (solo ella, no el archivo). */
export const MAX_LINEA = 2 * 1024 * 1024
/** Lineas que se analizan por archivo. */
export const MAX_LINEAS_ARCHIVO = 500_000
/** Tamano de cada bloque leido: el tiempo se comprueba entre bloques. */
export const BLOQUE = 1024 * 1024
/** Plazo total de un barrido: pasado el plazo se devuelve lo leido hasta ahi, marcado como parcial, y el resto se retoma en el siguiente. */
export const PLAZO_BARRIDO_MS = 20_000

export type UsoLeido = { id: string; at: number; proyecto: string }

export type ArchivoHistorial = { ruta: string; tamano: number; modificado: number }

/**
 * Por que algo no se leyo, solo como categoria (nunca contenido ni rutas):
 * `tope_bytes_archivo` (de un archivo mayor que el tope solo se lee su cola), `tope_bytes_total` (se agoto el presupuesto del barrido),
 * `tope_lineas`, `linea_larga` (una linea mayor que el tope se descarta), `tiempo` (se agoto el plazo, listado incluido), `listado`
 * (tope de entradas, archivos o profundidad al listar), `identidad` (el archivo abierto no es el listado, o no es un archivo regular
 * sin enlaces) e `ilegible` (error al leer).
 */
export type MotivoOmision = 'tope_bytes_archivo' | 'tope_bytes_total' | 'tope_lineas' | 'linea_larga' | 'tiempo' | 'listado' | 'identidad' | 'ilegible'
export const MOTIVOS_OMISION: readonly MotivoOmision[] = ['tope_bytes_archivo', 'tope_bytes_total', 'tope_lineas', 'linea_larga', 'tiempo', 'listado', 'identidad', 'ilegible']
/** Cantidad de omisiones por categoria (archivos o lineas segun la categoria). */
export type Omisiones = Partial<Record<MotivoOmision, number>>

/** Resultado de un barrido. `parcial` es verdadero si hay alguna omision y es MONOTONO: una omision de un archivo ya leido se recuerda mientras el archivo siga en el listado. */
export type ResultadoHistorial = { usos: Record<string, UsoLeido>; omisiones: Omisiones; parcial: boolean }

/** Un archivo abierto sin seguir enlaces y ya comprobado: se lee SOLO por este descriptor. `tamano` es el del propio descriptor. */
export type ArchivoAbierto = {
  tamano: number
  /** Hasta `largo` bytes desde `desde`, por el descriptor abierto. */
  leer: (desde: number, largo: number) => Promise<Uint8Array>
  cerrar: () => Promise<void>
}

/** Acceso al disco, inyectable. Solo nombres de archivo y metadatos; el contenido se lee por bloques de bytes y solo vive en memoria. */
export type DepsHistorial = {
  /** Archivos `.jsonl` bajo la raiz, confinados a ella. `vencido` dice si el plazo del barrido (que cubre el listado) se agoto. */
  listar: (vencido: () => boolean) => Promise<{ archivos: ArchivoHistorial[]; omisiones: Omisiones }>
  /** Abre un archivo previamente listado comprobando su identidad; `null` si no coincide con lo listado o no es un archivo regular sin enlaces. */
  abrir: (ruta: string) => Promise<ArchivoAbierto | null>
  ahora: () => number
}

export type VentanaTiempo = { desde: number; hasta: number }

/**
 * Forma de las lineas de un agente: `prefiltros` descarta barato (sin analizar JSON) toda linea que no lleve ninguno de esos textos y
 * `analizador` crea, por cada archivo, la funcion que extrae los usos de una linea (puede recordar el directorio de trabajo del archivo).
 */
export type FuenteLineas = {
  prefiltros: readonly string[]
  analizador: (mcps: readonly McpDef[], ventana: VentanaTiempo) => (linea: string) => UsoLeido[]
}

/** Ventana valida de un evento respecto de «ahora»: desde hace `VENTANA_DIAS` hasta «ahora» mas la tolerancia del reloj. */
export const ventanaDe = (ahora: number): VentanaTiempo => ({ desde: ahora - VENTANA_DIAS * 86_400_000, hasta: ahora + TOLERANCIA_RELOJ_MS })

/** Usos de una linea del historial: uno por cada bloque `tool_use` de un MCP vigente, solo si la hora DEL EVENTO cae en la ventana. Una linea que no cumple la forma da `[]`. */
export function usosDeLinea(linea: string, mcps: readonly McpDef[], ventana: VentanaTiempo): UsoLeido[] {
  let o: unknown
  try {
    o = JSON.parse(linea)
  } catch {
    return []
  }
  const r = o as { type?: unknown; timestamp?: unknown; cwd?: unknown; message?: { content?: unknown } } | null
  if (r === null || typeof r !== 'object' || r.type !== 'assistant' || typeof r.timestamp !== 'string') return []
  const content = r.message?.content
  if (!Array.isArray(content)) return []
  const at = Date.parse(r.timestamp)
  if (!Number.isFinite(at) || at < ventana.desde || at > ventana.hasta) return []
  const salida: UsoLeido[] = []
  for (const bloque of content) {
    const b = bloque as { type?: unknown; name?: unknown } | null
    if (b === null || typeof b !== 'object' || b.type !== 'tool_use') continue
    const id = idDeHerramienta(b.name, mcps)
    if (id !== null) salida.push({ id, at, proyecto: nombreCorto(r.cwd) })
  }
  return salida
}

/** Fuente del historial de Claude Code (`~/.claude/projects`): mensajes del asistente con un bloque `tool_use` de un MCP. */
export const FUENTE_CLAUDE: FuenteLineas = {
  // El nombre de una herramienta MCP lleva siempre el prefijo `mcp__` en el texto de la linea.
  prefiltros: ['mcp__'],
  analizador: (mcps, ventana) => (linea) => usosDeLinea(linea, mcps, ventana)
}

const unir = (a: Uint8Array, b: Uint8Array): Uint8Array => {
  const u = new Uint8Array(a.length + b.length)
  u.set(a)
  u.set(b, a.length)
  return u
}

const sumar = (total: Omisiones, otras: Omisiones): void => {
  for (const m of MOTIVOS_OMISION) if ((otras[m] ?? 0) > 0) total[m] = (total[m] ?? 0) + (otras[m] ?? 0)
}

/**
 * Crea el lector del historial: cada llamada devuelve el uso mas reciente por MCP de los archivos nuevos o cambiados desde la llamada
 * anterior (en memoria, por ruta, tamano y fecha de modificacion; nada de eso se guarda). Lee cada archivo por bloques desde su cola, SOLO
 * por el descriptor que `abrir` comprobo, con topes de bytes (por archivo y total), de lineas, de longitud de linea y de tiempo (un unico
 * reloj para el listado y las lecturas). Todo lo que no se lee se cuenta por categoria; las omisiones de un archivo ya leido se recuerdan
 * mientras siga en el listado, asi que el resultado parcial no vuelve a falso al reabrir sin haber recuperado lo omitido.
 */
export function crearLectorHistorial(deps: DepsHistorial, mcps: readonly McpDef[], fuente: FuenteLineas = FUENTE_CLAUDE): () => Promise<ResultadoHistorial> {
  const leidos = new Map<string, { marca: string; omisiones: Omisiones }>()
  let enCurso: Promise<ResultadoHistorial> | null = null
  const Decodificador = (globalThis as { TextDecoder?: new () => { decode(b: Uint8Array): string } }).TextDecoder
  const barrer = async (): Promise<ResultadoHistorial> => {
    const inicio = deps.ahora()
    const ventana = ventanaDe(inicio)
    const mejores: Record<string, UsoLeido> = {}
    const omisiones: Omisiones = {}
    const cerrar = (): ResultadoHistorial => ({ usos: mejores, omisiones, parcial: MOTIVOS_OMISION.some((m) => (omisiones[m] ?? 0) > 0) })
    if (Decodificador === undefined) {
      omisiones.ilegible = 1
      return cerrar()
    }
    const decodificador = new Decodificador()
    const vencido = (): boolean => deps.ahora() - inicio > PLAZO_BARRIDO_MS
    const listado = await deps.listar(vencido)
    sumar(omisiones, listado.omisiones)
    const archivos = listado.archivos.filter((a) => a.modificado >= ventana.desde).sort((a, b) => b.modificado - a.modificado)
    const presentes = new Set(listado.archivos.map((a) => a.ruta))
    for (const ruta of [...leidos.keys()]) if (!presentes.has(ruta)) leidos.delete(ruta)
    // El plazo cubre listado y lecturas: si el listado ya lo agoto, se marca aunque no quede nada por leer.
    if (vencido()) omisiones.tiempo = (omisiones.tiempo ?? 0) + 1
    let bytesTotal = 0
    let cortado = vencido()
    for (const a of archivos) {
      const marca = `${a.tamano}:${a.modificado}`
      const previo = leidos.get(a.ruta)
      if (previo !== undefined && previo.marca === marca) {
        sumar(omisiones, previo.omisiones)
        continue
      }
      if (cortado || vencido() || bytesTotal >= MAX_TOTAL) {
        cortado = true
        const motivo: MotivoOmision = bytesTotal >= MAX_TOTAL ? 'tope_bytes_total' : 'tiempo'
        omisiones[motivo] = (omisiones[motivo] ?? 0) + 1
        continue
      }
      const locales: Omisiones = {}
      let completo = true
      let abierto: ArchivoAbierto | null = null
      try {
        abierto = await deps.abrir(a.ruta)
        if (abierto === null) {
          omisiones.identidad = (omisiones.identidad ?? 0) + 1
          continue
        }
        const presupuesto = Math.min(MAX_ARCHIVO, MAX_TOTAL - bytesTotal)
        const desde = Math.max(0, abierto.tamano - presupuesto)
        if (desde > 0) {
          const motivo: MotivoOmision = presupuesto < MAX_ARCHIVO ? 'tope_bytes_total' : 'tope_bytes_archivo'
          locales[motivo] = 1
        }
        let posicion = desde
        let resto: Uint8Array = new Uint8Array(0)
        let saltando = desde > 0 // empieza a mitad de una linea: se descarta hasta el primer salto
        let lineas = 0
        const analizar = fuente.analizador(mcps, ventana)
        const procesar = (bytes: Uint8Array): void => {
          lineas += 1
          const linea = decodificador.decode(bytes)
          // Descarte barato antes de analizar el JSON.
          if (!fuente.prefiltros.some((f) => linea.includes(f))) return
          for (const u of analizar(linea)) {
            const p = mejores[u.id]
            if (p === undefined || u.at >= p.at) mejores[u.id] = u
          }
        }
        while (posicion < abierto.tamano) {
          if (vencido()) {
            completo = false
            break
          }
          const bloque = await abierto.leer(posicion, Math.min(BLOQUE, abierto.tamano - posicion))
          if (bloque.length === 0) break
          posicion += bloque.length
          bytesTotal += bloque.length
          let i = 0
          while (i < bloque.length && lineas < MAX_LINEAS_ARCHIVO) {
            const salto = bloque.indexOf(10, i)
            const fin = salto === -1 ? bloque.length : salto
            const trozo = bloque.subarray(i, fin)
            if (saltando) {
              if (salto !== -1) saltando = false
            } else if (resto.length + trozo.length > MAX_LINEA) {
              locales.linea_larga = (locales.linea_larga ?? 0) + 1
              resto = new Uint8Array(0)
              saltando = salto === -1 // la linea demasiado larga se descarta; si ya termino, se sigue con la proxima
            } else if (salto === -1) {
              resto = unir(resto, trozo)
            } else {
              procesar(resto.length === 0 ? trozo : unir(resto, trozo))
              resto = new Uint8Array(0)
            }
            i = fin + 1
          }
          if (lineas >= MAX_LINEAS_ARCHIVO) {
            locales.tope_lineas = 1
            break
          }
        }
        if (completo && !saltando && resto.length > 0 && lineas < MAX_LINEAS_ARCHIVO) procesar(resto)
      } catch {
        // Un archivo ilegible se salta sin mensaje (el error podria llevar su ruta) y se reintenta en el siguiente barrido.
        locales.ilegible = 1
        completo = false
      } finally {
        if (abierto !== null) {
          try {
            await abierto.cerrar()
          } catch {
            // cerrar no puede cambiar el resultado
          }
        }
      }
      sumar(omisiones, locales)
      if (!completo) {
        cortado = true
        if (locales.ilegible === undefined) omisiones.tiempo = (omisiones.tiempo ?? 0) + 1
        continue
      }
      leidos.set(a.ruta, { marca, omisiones: locales })
    }
    return cerrar()
  }
  return () => {
    if (enCurso === null) enCurso = barrer().finally(() => (enCurso = null))
    return enCurso
  }
}
