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

/** Resultado de un barrido: `parcial` es verdadero si un tope (listado, bytes, lineas, tiempo) dejo algo sin leer. Nunca lleva contenido. */
export type ResultadoHistorial = { usos: Record<string, UsoLeido>; parcial: boolean }

/** Acceso al disco, inyectable. Solo nombres de archivo y metadatos; el contenido se pide por bloques de bytes y solo vive en memoria. */
export type DepsHistorial = {
  /** Archivos `.jsonl` bajo la raiz del historial, confinados a ella. `parcial`: el listado se corto por un tope. Vacio si la raiz no existe. */
  listar: () => Promise<{ archivos: ArchivoHistorial[]; parcial: boolean }>
  /** Hasta `largo` bytes de un archivo previamente listado, desde `desde`. */
  leerBloque: (ruta: string, desde: number, largo: number) => Promise<Uint8Array>
  ahora: () => number
}

export type VentanaTiempo = { desde: number; hasta: number }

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

const unir = (a: Uint8Array, b: Uint8Array): Uint8Array => {
  const u = new Uint8Array(a.length + b.length)
  u.set(a)
  u.set(b, a.length)
  return u
}

/**
 * Crea el lector del historial: cada llamada devuelve el uso mas reciente por MCP de los archivos nuevos o cambiados desde la llamada
 * anterior (en memoria, por ruta, tamano y fecha de modificacion; nada de eso se guarda). Lee cada archivo por bloques desde su cola, con
 * topes de bytes (por archivo y total), de lineas, de longitud de linea y de tiempo; al excederse devuelve lo leido marcado como parcial.
 */
export function crearLectorHistorial(deps: DepsHistorial, mcps: readonly McpDef[]): () => Promise<ResultadoHistorial> {
  const vistos = new Map<string, string>()
  let enCurso: Promise<ResultadoHistorial> | null = null
  const Decodificador = (globalThis as { TextDecoder?: new () => { decode(b: Uint8Array): string } }).TextDecoder
  const barrer = async (): Promise<ResultadoHistorial> => {
    const inicio = deps.ahora()
    const ventana = ventanaDe(inicio)
    const mejores: Record<string, UsoLeido> = {}
    let parcial = false
    if (Decodificador === undefined) return { usos: mejores, parcial: true }
    const decodificador = new Decodificador()
    const vencido = (): boolean => deps.ahora() - inicio > PLAZO_BARRIDO_MS
    const listado = await deps.listar()
    parcial = listado.parcial
    const archivos = listado.archivos.filter((a) => a.modificado >= ventana.desde).sort((a, b) => b.modificado - a.modificado)
    let bytesTotal = 0
    for (const a of archivos) {
      const marca = `${a.tamano}:${a.modificado}`
      if (vistos.get(a.ruta) === marca) continue
      if (vencido() || bytesTotal >= MAX_TOTAL) {
        parcial = true
        break
      }
      const presupuesto = Math.min(MAX_ARCHIVO, MAX_TOTAL - bytesTotal)
      const desde = Math.max(0, a.tamano - presupuesto)
      let posicion = desde
      let resto: Uint8Array = new Uint8Array(0)
      let saltando = desde > 0 // empieza a mitad de una linea: se descarta hasta el primer salto
      let lineas = 0
      let completo = true
      const procesar = (bytes: Uint8Array): void => {
        lineas += 1
        const linea = decodificador.decode(bytes)
        // Descarte barato antes de analizar el JSON: el nombre de una herramienta MCP lleva siempre el prefijo `mcp__` en el texto de la linea.
        if (!linea.includes('mcp__')) return
        for (const u of usosDeLinea(linea, mcps, ventana)) {
          const p = mejores[u.id]
          if (p === undefined || u.at >= p.at) mejores[u.id] = u
        }
      }
      try {
        while (posicion < a.tamano) {
          if (vencido()) {
            completo = false
            break
          }
          const bloque = await deps.leerBloque(a.ruta, posicion, Math.min(BLOQUE, a.tamano - posicion))
          if (bloque.length === 0) break
          posicion += bloque.length
          bytesTotal += bloque.length
          let i = 0
          while (i < bloque.length) {
            const salto = bloque.indexOf(10, i)
            const fin = salto === -1 ? bloque.length : salto
            const trozo = bloque.subarray(i, fin)
            if (saltando) {
              if (salto !== -1) saltando = false
            } else if (resto.length + trozo.length > MAX_LINEA) {
              resto = new Uint8Array(0)
              saltando = salto === -1 // la linea demasiado larga se descarta; si ya termino, se sigue con la proxima
            } else if (salto === -1) {
              resto = unir(resto, trozo)
            } else {
              procesar(resto.length === 0 ? trozo : unir(resto, trozo))
              resto = new Uint8Array(0)
            }
            if (lineas >= MAX_LINEAS_ARCHIVO) break
            i = fin + 1
          }
          if (lineas >= MAX_LINEAS_ARCHIVO) {
            parcial = true
            break
          }
        }
        if (completo && !saltando && resto.length > 0 && lineas < MAX_LINEAS_ARCHIVO) procesar(resto)
        if (desde > 0 || lineas >= MAX_LINEAS_ARCHIVO) parcial = true
        if (completo) vistos.set(a.ruta, marca)
        else parcial = true
      } catch {
        // Un archivo ilegible se salta sin mensaje (el error podria llevar su ruta) y se reintenta en el siguiente barrido.
        parcial = true
      }
      if (!completo) break
    }
    return { usos: mejores, parcial }
  }
  return () => {
    if (enCurso === null) enCurso = barrer().finally(() => (enCurso = null))
    return enCurso
  }
}
