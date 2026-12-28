// MCP obligatorios: lista curada (mcps-obligatorios.json), registro de uso por maquina y su consolidacion.
// Privacidad: del uso solo se conserva el id del MCP, la fecha-hora, un nombre corto de proyecto y el alias de la maquina.
// Nunca el input ni el output de la herramienta, ni prompts, ni rutas.

export type McpDef = {
  id: string
  nombre: string
  importante: boolean
  /** Prefijos de nombre de herramienta que cuentan como uso: `mcp__<servidor>__`. */
  herramientas: string[]
  /** Nombres con los que el MCP suele estar configurado en la maquina (para el aviso de disponibilidad). */
  servidores: string[]
}

export type ConfigMcps = { diasAviso: number; mcps: McpDef[] }

export const ESQUEMA_REGISTRO = 'kaizen.uso-mcp/1'
export const MAX_NOMBRE = 40
export const SIN_PROYECTO = 'sin proyecto'

const ID_RE = /^[a-z0-9][a-z0-9-]*$/
const PREFIJO_RE = /^mcp__[A-Za-z0-9_-]+__$/

function lista(v: unknown, campo: string, id: string): string[] {
  if (!Array.isArray(v) || v.length === 0 || v.some((x) => typeof x !== 'string' || x.trim() === '')) {
    throw new Error(`mcps-obligatorios.json: "${campo}" de "${id}" debe ser una lista no vacia de textos`)
  }
  return (v as string[]).map((x) => x.trim())
}

/** Valida y normaliza el contenido de mcps-obligatorios.json. Lanza con un mensaje claro si esta mal formado. */
export function parsearConfig(texto: string): ConfigMcps {
  let crudo: unknown
  try {
    crudo = JSON.parse(texto)
  } catch {
    throw new Error('mcps-obligatorios.json no es JSON valido')
  }
  const o = crudo as { version?: unknown; diasAviso?: unknown; mcps?: unknown }
  if (o === null || typeof o !== 'object' || o.version !== 1) throw new Error('mcps-obligatorios.json: version debe ser 1')
  if (!Array.isArray(o.mcps) || o.mcps.length === 0) throw new Error('mcps-obligatorios.json: "mcps" debe ser una lista no vacia')
  const dias = o.diasAviso === undefined ? 7 : o.diasAviso
  if (typeof dias !== 'number' || !Number.isFinite(dias) || dias < 1 || dias > 365) throw new Error('mcps-obligatorios.json: "diasAviso" debe estar entre 1 y 365')
  const vistos = new Set<string>()
  const mcps = o.mcps.map((m): McpDef => {
    const r = m as Record<string, unknown>
    const id = typeof r?.id === 'string' ? r.id : ''
    if (!ID_RE.test(id)) throw new Error(`mcps-obligatorios.json: id invalido ${JSON.stringify(r?.id)} (minusculas, digitos y guiones)`)
    if (vistos.has(id)) throw new Error(`mcps-obligatorios.json: id repetido "${id}"`)
    vistos.add(id)
    if (typeof r.nombre !== 'string' || r.nombre.trim() === '') throw new Error(`mcps-obligatorios.json: falta "nombre" en "${id}"`)
    const herramientas = lista(r.herramientas, 'herramientas', id)
    for (const p of herramientas) if (!PREFIJO_RE.test(p)) throw new Error(`mcps-obligatorios.json: el prefijo ${JSON.stringify(p)} de "${id}" debe ser mcp__<servidor>__`)
    return { id, nombre: r.nombre.trim().slice(0, MAX_NOMBRE), importante: r.importante === true, herramientas, servidores: lista(r.servidores, 'servidores', id) }
  })
  return { diasAviso: dias, mcps }
}

/** Id del MCP al que pertenece una herramienta (`mcp__servidor__herramienta`), o `null`. Gana el prefijo mas largo. */
export function idDeHerramienta(tool: unknown, mcps: readonly McpDef[]): string | null {
  if (typeof tool !== 'string') return null
  let mejor: { id: string; largo: number } | null = null
  for (const m of mcps) {
    for (const p of m.herramientas) {
      if (tool.startsWith(p) && (mejor === null || p.length > mejor.largo)) mejor = { id: m.id, largo: p.length }
    }
  }
  return mejor === null ? null : mejor.id
}

/** Nombre corto y sin rutas: el ultimo segmento si parece una ruta, sin caracteres de control y acotado. */
export function nombreCorto(valor: unknown, vacio = SIN_PROYECTO): string {
  if (typeof valor !== 'string') return vacio
  // eslint-disable-next-line no-control-regex
  const limpio = valor.replace(/[\u0000-\u001f\u007f]/g, ' ').trim()
  const segmentos = limpio.split(/[\\/]+/).filter((s) => s.trim() !== '')
  const ultimo = (segmentos.at(-1) ?? '').replace(/^[A-Za-z]:$/, '').trim()
  return ultimo === '' ? vacio : ultimo.slice(0, MAX_NOMBRE)
}

export type UsoMcp = { at: number; proyecto: string }
export type RegistroUso = { esquema: typeof ESQUEMA_REGISTRO; maquina: string; mcps: Record<string, UsoMcp> }

export function registroVacio(maquina: string): RegistroUso {
  return { esquema: ESQUEMA_REGISTRO, maquina: nombreCorto(maquina, 'maquina'), mcps: {} }
}

/** Lee un registro guardado o recibido de otra maquina; lo que no cumple el esquema se descarta campo a campo. */
export function registroValido(v: unknown): RegistroUso | null {
  if (v === null || typeof v !== 'object') return null
  const o = v as { esquema?: unknown; maquina?: unknown; mcps?: unknown }
  if (o.esquema !== ESQUEMA_REGISTRO || o.mcps === null || typeof o.mcps !== 'object' || Array.isArray(o.mcps)) return null
  const mcps: Record<string, UsoMcp> = {}
  for (const [id, u] of Object.entries(o.mcps as Record<string, unknown>)) {
    const x = u as { at?: unknown; proyecto?: unknown } | null
    if (!ID_RE.test(id) || x === null || typeof x !== 'object' || typeof x.at !== 'number' || !Number.isFinite(x.at)) continue
    mcps[id] = { at: x.at, proyecto: nombreCorto(x.proyecto) }
  }
  return { esquema: ESQUEMA_REGISTRO, maquina: nombreCorto(o.maquina, 'maquina'), mcps }
}

/** Anota un uso: sustituye fecha y proyecto solo si es mas reciente (o igual). No muta la entrada. */
export function anotarUso(reg: RegistroUso, id: string, at: number, proyecto: string): RegistroUso {
  const previo = reg.mcps[id]
  if (previo !== undefined && previo.at > at) return reg
  return { ...reg, mcps: { ...reg.mcps, [id]: { at, proyecto: nombreCorto(proyecto) } } }
}

export type UsoConsolidado = UsoMcp & { maquina: string }

/** Copia del registro con solo los MCP vigentes de la lista curada: un MCP retirado no se exporta. */
export function soloVigentes(reg: RegistroUso, ids: ReadonlySet<string>): RegistroUso {
  return { ...reg, mcps: Object.fromEntries(Object.entries(reg.mcps).filter(([id]) => ids.has(id))) }
}

/**
 * Consolida registros de varias maquinas: por MCP, el uso mas reciente con su maquina y proyecto.
 * Los registros externos (JSON pegado, otra version) se normalizan con `registroValido` antes de usarse:
 * lo que no cumple el esquema se descarta y solo pasan los cuatro datos permitidos. Con `ids` solo se consolidan los MCP vigentes.
 */
export function consolidar(externos: readonly unknown[], ids?: ReadonlySet<string>): Record<string, UsoConsolidado> {
  const salida: Record<string, UsoConsolidado> = {}
  for (const crudo of externos) {
    const r = registroValido(crudo)
    if (r === null) continue
    for (const [id, u] of Object.entries(r.mcps)) {
      if (ids !== undefined && !ids.has(id)) continue
      const p = salida[id]
      if (p === undefined || u.at > p.at) salida[id] = { at: u.at, proyecto: u.proyecto, maquina: r.maquina }
    }
  }
  return salida
}

export type EstadoUso = 'sin-uso' | 'antiguo' | 'reciente'

export function estadoDeUso(uso: { at: number } | undefined, ahora: number, diasAviso: number): EstadoUso {
  if (uso === undefined) return 'sin-uso'
  return ahora - uso.at > diasAviso * 86_400_000 ? 'antiguo' : 'reciente'
}
