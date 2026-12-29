// MCP obligatorios: lista curada (mcps-obligatorios.json), registro de uso por maquina y su consolidacion.
// Privacidad: del uso solo se conserva el id del MCP, la fecha-hora, un nombre corto de proyecto y el alias de la maquina.
// Nunca el input ni el output de la herramienta, ni prompts, ni rutas.

/** Valores de `tipo` en la lista curada: `false` es un MCP (se mide por el uso de sus herramientas); `true` es `sincronizacion` (no es un MCP, p. ej. engram cloud: se mide como salud de la sincronizacion). */
const TIPOS: Record<string, boolean> = { mcp: false, sincronizacion: true }

export type McpDef = {
  id: string
  nombre: string
  importante: boolean
  /** Entrada de `tipo: "sincronizacion"`: no es un MCP y no se mide por prefijo de herramienta. */
  sincronizacion: boolean
  /**
   * Nombres de servidor (alias) con los que el MCP esta configurado: una herramienta `mcp__<servidor>__<herramienta>` cuenta como uso
   * si `<servidor>` es EXACTAMENTE uno de estos nombres, y los mismos nombres sirven para el aviso de disponibilidad. Vacio en `sincronizacion`.
   */
  servidores: string[]
}

export type ConfigMcps = { diasAviso: number; mcps: McpDef[] }

export const ESQUEMA_REGISTRO = 'kaizen.uso-mcp/1'
export const MAX_NOMBRE = 40
export const SIN_PROYECTO = 'sin proyecto'

const ID_RE = /^[a-z0-9][a-z0-9-]*$/
/** Nombre de servidor: sin `__` (separa servidor y herramienta en `mcp__<servidor>__<herramienta>`), sin empezar ni acabar en `_`. */
const SERVIDOR_RE = /^[A-Za-z0-9](?:[A-Za-z0-9_-]*[A-Za-z0-9])?$/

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
  const servidorDe = new Map<string, string>()
  const mcps = o.mcps.map((m): McpDef => {
    const r = m as Record<string, unknown>
    const id = typeof r?.id === 'string' ? r.id : ''
    if (!ID_RE.test(id)) throw new Error(`mcps-obligatorios.json: id invalido ${JSON.stringify(r?.id)} (minusculas, digitos y guiones)`)
    if (vistos.has(id)) throw new Error(`mcps-obligatorios.json: id repetido "${id}"`)
    vistos.add(id)
    if (typeof r.nombre !== 'string' || r.nombre.trim() === '') throw new Error(`mcps-obligatorios.json: falta "nombre" en "${id}"`)
    const nombre = r.nombre.trim().slice(0, MAX_NOMBRE)
    const esSync = r.tipo === undefined ? false : typeof r.tipo === 'string' && Object.hasOwn(TIPOS, r.tipo) ? TIPOS[r.tipo] : null
    if (esSync === null) throw new Error(`mcps-obligatorios.json: "tipo" de "${id}" debe ser "mcp" o "sincronizacion"`)
    if (esSync) {
      if (r.herramientas !== undefined || r.servidores !== undefined) throw new Error(`mcps-obligatorios.json: "${id}" es de tipo "sincronizacion" y no lleva "herramientas" ni "servidores"`)
      return { id, nombre, importante: r.importante === true, sincronizacion: true, servidores: [] }
    }
    if (r.herramientas !== undefined) throw new Error(`mcps-obligatorios.json: "herramientas" de "${id}" ya no existe: los nombres de servidor (alias) van en "servidores"`)
    const servidores = lista(r.servidores, 'servidores', id)
    for (const n of servidores) {
      if (!SERVIDOR_RE.test(n) || n.includes('__')) throw new Error(`mcps-obligatorios.json: el servidor ${JSON.stringify(n)} de "${id}" debe ser un nombre sin "__" (el texto entre "mcp__" y el siguiente "__")`)
      const otro = servidorDe.get(n)
      if (otro !== undefined) throw new Error(`mcps-obligatorios.json: el servidor "${n}" esta en "${otro}" y en "${id}": un nombre de servidor pertenece a un solo MCP`)
      servidorDe.set(n, id)
    }
    return { id, nombre, importante: r.importante === true, sincronizacion: false, servidores }
  })
  return { diasAviso: dias, mcps }
}

/** Nombre del servidor de una herramienta `mcp__<servidor>__<herramienta>`: el texto entre `mcp__` y el siguiente `__`, o `null`. */
export function servidorDeHerramienta(tool: unknown): string | null {
  if (typeof tool !== 'string' || !tool.startsWith('mcp__')) return null
  const resto = tool.slice('mcp__'.length)
  const fin = resto.indexOf('__')
  return fin > 0 && resto.length > fin + 2 ? resto.slice(0, fin) : null
}

/**
 * Id canonico del MCP al que pertenece una herramienta (`mcp__servidor__herramienta`), o `null`.
 * Coincidencia EXACTA del nombre de servidor con alguno de los `servidores` de un MCP, nunca por prefijo parcial
 * (`engram-cloud`, `engramx` o `codebase2` no cuentan como `engram` ni `codebase`). Lo que sale es el id, jamas el alias.
 */
export function idDeHerramienta(tool: unknown, mcps: readonly McpDef[]): string | null {
  const servidor = servidorDeHerramienta(tool)
  if (servidor === null) return null
  return mcps.find((m) => !m.sincronizacion && m.servidores.includes(servidor))?.id ?? null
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

// ---- Salud de la sincronizacion (engram cloud) -------------------------------------------------------------------------
// engram cloud no es un MCP: es el destino de sincronizacion del engram local (`engram cloud status`). De esa salida solo se
// conservan booleanos y conteos. Jamas se lee, guarda, muestra ni registra la URL del servidor ni el token: el parser solo busca
// tres lineas por su rotulo y descarta el resto del texto.

export type MedidaSync = {
  /** El destino cloud esta configurado. */
  configurado: boolean
  /** El token esta listo (solo el booleano). */
  tokenListo: boolean
  /** Cantidad de proyectos enrolados. */
  enrolados: number
  /** Epoch ms de la ultima sincronizacion, si el CLI la expone; `null` si no. */
  ultimoSync: number | null
}

export type EstadoSync = 'ok' | 'alerta' | 'sin-medir'

/** Lo unico que se extrae de una salida de `engram cloud status [--project X]`. `enrolado`: `null` si esa salida no lo dice. */
export type LecturaStatus = { configurado: boolean; tokenListo: boolean; enrolado: boolean | null }

/** Parsea una salida de `engram cloud status` y la descarta: devuelve solo tres booleanos, sin copiar ninguna otra parte del texto. */
export function parsearSalidaStatus(salida: unknown): LecturaStatus {
  const t = typeof salida === 'string' ? salida : ''
  const configurado = /^\s*Cloud status:\s*configured\b/im.test(t)
  const tokenListo = /^\s*Auth status:\s*ready\b/im.test(t)
  const linea = /^\s*Project enrollment:\s*(.*)$/im.exec(t)?.[1] ?? ''
  const enrolado = /^not enrolled\b/i.test(linea) ? false : /^enrolled\b/i.test(linea) ? true : null
  return { configurado, tokenListo, enrolado }
}

/** Une las lecturas (una por proyecto consultado) en la medida minima. `ultimoSync` es `null`: el CLI actual no lo expone. */
export function medidaDeLecturas(lecturas: readonly LecturaStatus[]): MedidaSync {
  return {
    configurado: lecturas.length > 0 && lecturas.every((l) => l.configurado),
    tokenListo: lecturas.length > 0 && lecturas.every((l) => l.tokenListo),
    enrolados: lecturas.filter((l) => l.enrolado === true).length,
    ultimoSync: null
  }
}

/** Normaliza lo que entregue una fuente de medida: solo dos booleanos, un entero >= 0 y una fecha o `null`; cualquier otro campo se descarta. */
export function medidaValida(v: unknown): MedidaSync | null {
  if (v === null || typeof v !== 'object') return null
  const o = v as { configurado?: unknown; tokenListo?: unknown; enrolados?: unknown; ultimoSync?: unknown }
  if (typeof o.configurado !== 'boolean' || typeof o.tokenListo !== 'boolean') return null
  const enrolados = typeof o.enrolados === 'number' && Number.isInteger(o.enrolados) && o.enrolados >= 0 ? o.enrolados : 0
  const ultimoSync = typeof o.ultimoSync === 'number' && Number.isFinite(o.ultimoSync) ? o.ultimoSync : null
  return { configurado: o.configurado, tokenListo: o.tokenListo, enrolados, ultimoSync }
}

/** Rojo (`alerta`) si no esta configurado, no hay token o no hay proyectos enrolados; `sin-medir` si no hay medida. */
export function estadoDeSync(m: MedidaSync | null): EstadoSync {
  if (m === null) return 'sin-medir'
  return m.configurado && m.tokenListo && m.enrolados > 0 ? 'ok' : 'alerta'
}
