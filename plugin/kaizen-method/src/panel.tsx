import { Badge, Box, Button, Callout, Card, CodeView, Collapsible, Grid, Heading, KeyValue, RelativeTime, Row, Select, Separator, Skeleton, Stack, Switch, Tab, Table, Tabs, Text, atom, on, plugin, read, set, shell, storage } from 'orca'
import type { CausaSync, CicloVista, EstadoFlota, EstadoMcps, FilaMcp, FilaSync, EstadoNodos, EstadoPanel, EstadoRemoto, PluginRemoto } from './protocol'
import { ENTREGAS, VERSION_VIGENTE } from './pulso'
import { MENSAJES_ERROR } from './errores'
import './protocol'

export const VERSION_PLUGIN = '0.6.10'
export const URL_NOTAS = 'https://github.com/javalenciacai/kaizen-org/releases'

// Instruccion que se pega en el chat de cualquier bot para que proponga la tarjeta "Crear bot".
// Apunta al paquete de exportacion del repositorio y a su procedimiento documentado (LEEME.md).
export const INSTRUCCION_IMPORTAR = [
  'Importa el bot Kaizen en este Orca desde el paquete export-bot/kaizen del repositorio https://github.com/javalenciacai/kaizen-org (clónalo si no lo tienes y sigue su LEEME.md, apartado "Instalación en otro Orca").',
  'Lee el paquete con `orca bot import read`, presenta el plan con `orca bot import plan` y propone el bot con `orca bot create --offer` para que yo pulse "Crear bot".',
  'No escribas nada hasta que yo apruebe el plan. El Ciclo de Gobierno semanal debe quedar desactivado.'
].join('\n')

const estado = atom<EstadoPanel | null>(null)
const flota = atom<EstadoFlota | null>(null)
const cargando = atom(true)
const fallo = atom<string | null>(null)
const falloFlota = atom<string | null>(null)
const leyendoFlota = atom(true)
const activando = atom(false)
const mensaje = atom<string | null>(null)
const mensajeFlota = atom<string | null>(null)
// La pestana abierta sobrevive a una recarga del panel; la guia oculta, al propio plugin (almacenamiento).
const pestana = atom('kaizen.pestana', 'resumen', { persist: 'plugin' })
const guiaOculta = atom('kaizen.guiaOculta', false, { persist: 'storage' })
// Maquina observada: `local` es este Orca; cualquier otro valor es el id de un servidor emparejado. Si ese id deja de existir, se vuelve a `local`.
const nodo = atom('kaizen.nodo', 'local', { persist: 'storage' })
const mcps = atom<EstadoMcps | null>(null)
const falloMcps = atom<string | null>(null)
const nodos = atom<EstadoNodos | null>(null)
const remoto = atom<EstadoRemoto | null>(null)
const leyendoRemoto = atom(false)
const falloRemoto = atom<string | null>(null)
const LOCAL = 'local'
const SIN_NODOS: EstadoNodos = { nodos: [{ id: LOCAL, etiqueta: 'Este Orca', plataforma: null }], cli: false, aviso: null }

/** Agrupa las lecturas: si llega otra peticion mientras una esta en vuelo, se repite UNA vez al terminar (sin temporizadores). */
function sinSolapar(tarea: () => Promise<void>): () => Promise<void> {
  let enVuelo = false
  let repetir = false
  return async () => {
    if (enVuelo) {
      repetir = true
      return
    }
    enVuelo = true
    try {
      do {
        repetir = false
        await tarea()
      } while (repetir)
    } finally {
      enVuelo = false
    }
  }
}

const leerEstado = sinSolapar(async () => {
  try {
    set(estado, await plugin.request('kaizen.estado', {}))
    set(fallo, null)
  } catch {
    set(fallo, `No se pudo leer el estado: ${MENSAJES_ERROR.consulta_fallida}`)
  } finally {
    set(cargando, false)
  }
})

const leerMcps = sinSolapar(async () => {
  try {
    set(mcps, await plugin.request('kaizen.mcps', {}))
    set(falloMcps, null)
  } catch {
    set(falloMcps, `No se pudo leer el uso de los MCP: ${MENSAJES_ERROR.consulta_fallida}`)
  }
})

const leerFlota = sinSolapar(async () => {
  set(leyendoFlota, true)
  try {
    set(flota, await plugin.request('kaizen.flota', {}))
    set(falloFlota, null)
  } catch {
    // Sin datos nuevos: se conserva la última lectura buena (si la hay) y el motivo se ve en Resumen y en Flota.
    set(falloFlota, `No se pudo leer la flota: ${MENSAJES_ERROR.consulta_fallida}`)
  } finally {
    set(leyendoFlota, false)
  }
})

const leerNodos = sinSolapar(async () => {
  try {
    const lectura = await plugin.request('kaizen.nodos', {})
    set(nodos, lectura)
    // El nodo guardado ya no existe (servidor desemparejado): se vuelve a este Orca.
    if (read(nodo) !== LOCAL && !lectura.nodos.some((n) => n.id === read(nodo))) set(nodo, LOCAL)
  } catch {
    set(nodos, { ...SIN_NODOS, aviso: `No se pudo listar las máquinas conectadas: ${MENSAJES_ERROR.consulta_fallida}` })
  }
})

const leerRemoto = sinSolapar(async () => {
  const id = read(nodo)
  if (id === LOCAL) return
  set(leyendoRemoto, true)
  try {
    const lectura = await plugin.request('kaizen.remoto', { environmentId: id })
    if (read(nodo) === id) {
      set(remoto, lectura)
      set(falloRemoto, null)
    }
  } catch {
    if (read(nodo) === id) {
      set(remoto, null)
      set(falloRemoto, `No se pudo leer el servidor: ${MENSAJES_ERROR.consulta_fallida}`)
    }
  } finally {
    set(leyendoRemoto, false)
  }
})

/** Lee lo que corresponde al nodo elegido: la vía rápida local (orca.host.call) o el servidor emparejado (CLI). */
async function leerNodoActual(): Promise<void> {
  if (read(nodo) === LOCAL) await Promise.all([leerEstado(), leerFlota()])
  else await leerRemoto()
}

async function refrescar(): Promise<void> {
  if (read(nodo) === LOCAL) {
    await Promise.all([leerNodos(), leerEstado(), leerFlota(), leerMcps()])
    return
  }
  await Promise.all([leerNodos(), leerMcps()])
  await leerNodoActual()
}

async function elegirNodo(id: string): Promise<void> {
  set(nodo, id)
  set(remoto, null)
  set(falloRemoto, null)
  set(mensajeFlota, null)
  await leerNodoActual()
}

async function activar(): Promise<void> {
  set(activando, true)
  try {
    const { mensaje: texto } = await plugin.request('kaizen.activar', {})
    set(mensaje, texto)
  } catch {
    set(mensaje, `No se pudo activar el ciclo: ${MENSAJES_ERROR.accion_fallida}`)
  } finally {
    set(activando, false)
  }
  await refrescar()
}

async function abrir(workspaceId: string): Promise<void> {
  try {
    const { mensaje: texto } = await plugin.request('kaizen.abrir', { workspaceId })
    set(mensajeFlota, texto)
  } catch {
    set(mensajeFlota, `No se pudo abrir el workspace: ${MENSAJES_ERROR.accion_fallida}`)
  }
}

export function setup(ctx: { subscriptions: { dispose(): void }[] }): void {
  void refrescar()
  // Vetos y contadores los escribe el worker; los workspaces y los agentes cambian solos: la flota se relee sin pulsar el boton.
  // Esos eventos y esos contadores son de ESTE Orca: viendo un servidor remoto no se releen.
  ctx.subscriptions.push(storage.onDidChange(({ key }) => (read(nodo) === LOCAL && (key === 'vetos' || key === 'contadores') ? void leerEstado() : undefined)))
  ctx.subscriptions.push(storage.onDidChange(({ key }) => (key === 'usoMcp' ? void leerMcps() : undefined)))
  for (const evento of ['workspace.created', 'workspace.removed', 'workspace.changed', 'agent.status.changed'] as const) {
    ctx.subscriptions.push(on(evento, () => (read(nodo) === LOCAL ? void leerFlota() : undefined)))
  }
}

const TONO_ESTADO = { working: 'accent', permission: 'warning', active: 'success', done: 'neutral', inactive: 'neutral' } as const
type EstadoWs = keyof typeof TONO_ESTADO

function Kpi({ valor, etiqueta, nota }: { valor: string; etiqueta: string; nota?: string }) {
  return (
    <Box border radius="md" padding="sm" background="muted" align="center">
      <Heading level={2}>{valor}</Heading>
      <Text size="xs" muted>{etiqueta}</Text>
      {nota !== undefined ? <Text size="xs" muted>{nota}</Text> : null}
    </Box>
  )
}

function Cabecera({ ciclos, leidoEn, esRemoto, ciclosSinLeer }: { ciclos: CicloVista[] | null; leidoEn: string | null; esRemoto: boolean; ciclosSinLeer: boolean }) {
  const rol =
    ciclosSinLeer ? (
      <Badge tone="warning">Ciclo sin leer</Badge>
    ) : ciclos === null ? null : ciclos.length === 0 ? (
      <Badge tone="accent">Nodo cliente</Badge>
    ) : ciclos.some((c) => c.enabled) ? (
      <Badge tone="success">Nodo activo</Badge>
    ) : (
      <Badge tone="warning">Ciclo pausado</Badge>
    )
  return (
    <Stack gap="xs">
      <Row gap="sm" align="center" wrap>
        <Heading level={2}>Kaizen</Heading>
        <Badge>{VERSION_PLUGIN}</Badge>
        {esRemoto ? <Badge tone="neutral">Nodo remoto</Badge> : null}
        {rol}
      </Row>
      <Row gap="sm" align="center" justify="between" wrap>
        <Text size="xs" muted>{leidoEn === null ? 'Leyendo…' : `Leído ${leidoEn}`}</Text>
        <Button icon="refresh" size="xs" variant="outline" tooltip="Vuelve a leer ciclos, flota y guardia" onPress={() => void refrescar()}>
          Actualizar
        </Button>
      </Row>
    </Stack>
  )
}

/** Fila compacta de ancho completo para elegir que Orca se observa (este o un servidor emparejado). */
function SelectorNodo() {
  const lista = read(nodos) ?? SIN_NODOS
  const otros = lista.nodos.filter((n) => n.id !== LOCAL)
  const valor = lista.nodos.some((n) => n.id === read(nodo)) ? read(nodo) : LOCAL
  return (
    <Stack gap="xs">
      <Select
        label="Máquina observada"
        value={valor}
        options={lista.nodos.map((n) => ({ value: n.id, label: n.plataforma !== null && n.id !== LOCAL ? `${n.etiqueta} · ${n.plataforma}` : n.etiqueta }))}
        disabled={otros.length === 0}
        onChange={(v) => void elegirNodo(v)}
      />
      {otros.length === 0 ? (
        <Text size="xs" muted>{lista.aviso ?? 'No hay otros servidores Orca emparejados desde este equipo.'}</Text>
      ) : null}
    </Stack>
  )
}

function LineaGuardia({ datos }: { datos: EstadoPanel }) {
  const g = datos.guardia
  return <Text size="sm">{`${g.reglas.length + g.locales} reglas armadas · ${g.inspeccionados} inspeccionados · ${g.vetosTotal} vetos`}</Text>
}

function LineaGuardiaRemota({ p }: { p: PluginRemoto | null }) {
  if (p === null) return <Text size="sm" muted>No se pudo leer el estado del plugin en este servidor.</Text>
  if (!p.instalado) return <Text size="sm">Kaizen Method no está instalado en este servidor.</Text>
  return <Text size="sm">{`Guardia ${p.estado ?? 'sin estado'} · v${p.version ?? '?'} · ${p.hooks.length} hooks`}</Text>
}

function Ciclos({ datos, esRemoto }: { datos: { ciclos: CicloVista[]; truncated: boolean }; esRemoto: boolean }) {
  if (datos.ciclos.length === 0) {
    return (
      <Callout tone="accent" icon="info" title={esRemoto ? 'Este servidor es nodo cliente' : 'Este Orca es nodo cliente'}>
        {esRemoto
          ? 'Ese servidor no tiene ciclos Kaizen: la ejecución corre en el nodo principal.'
          : 'Aquí no hay ciclos Kaizen: la ejecución corre en el nodo principal. Este panel muestra el método, la flota que este Orca alcanza y los guardarraíles de este equipo.'}
      </Callout>
    )
  }
  return (
    <Stack gap="sm">
      {datos.ciclos.map((c, i) => (
        <Box key={`${i}-${c.name}`} border radius="md" padding="sm" background="muted">
          <Stack gap="xs">
            <Row gap="sm" align="center" justify="between" wrap>
              <Text weight="semibold">{c.name}</Text>
              <Badge tone={c.enabled ? 'success' : 'warning'}>{c.enabled ? 'Activa' : 'Pausada'}</Badge>
            </Row>
            <Text size="xs" muted>{`Próxima: ${c.proxima ?? 'sin programar'}`}</Text>
            <Text size="xs" muted>{`Última: ${c.ultima ?? 'nunca'}`}</Text>
          </Stack>
        </Box>
      ))}
      {datos.truncated ? <Text tone="warning" size="sm">La lista de automatizaciones viene truncada; puede haber ciclos que no se ven.</Text> : null}
    </Stack>
  )
}

/** Los indicadores de la flota: con datos, con aviso si alguna lectura falló, o mientras se leen; nunca una caja muda. */
function Kpis({ f, leyendo, fallo }: { f: EstadoFlota | null; leyendo: boolean; fallo: string | null }) {
  if (f === null) {
    if (leyendo) return <Skeleton shape="block" label="Leyendo la flota" />
    return (
      <Callout tone="warning" icon="warning" title="Flota no disponible">
        {fallo ?? 'La lectura de la flota no devolvió datos.'}
      </Callout>
    )
  }
  const ok = f.lecturaOk
  return (
    <Stack gap="xs">
      <Grid columns={3} gap="sm">
        <Kpi valor={ok ? String(f.nodos) : '-'} etiqueta="Nodos visibles" />
        <Kpi valor={ok ? String(f.enEjecucion) : '-'} etiqueta="En ejecución" />
        <Kpi valor={ok ? String(f.piden) : '-'} etiqueta="Piden persona" />
      </Grid>
      {f.avisos.length > 0 ? (
        <Callout tone="warning" icon="warning" title="Lectura parcial de la flota">
          {f.avisos.join(' · ')}
        </Callout>
      ) : null}
      {fallo !== null ? <Text tone="warning" size="xs">{`${fallo} Se muestra la última lectura buena.`}</Text> : null}
      {f.statusTruncated ? <Text tone="warning" size="xs">Los estados vienen truncados: los recuentos pueden quedarse cortos.</Text> : null}
      {f.truncated ? <Text tone="warning" size="xs">La lista de workspaces o proyectos viene truncada: puede haber nodos o filas que no se cuentan.</Text> : null}
    </Stack>
  )
}

function Resumen({ datos, f }: { datos: EstadoPanel | null; f: EstadoFlota | null }) {
  return (
    <Stack gap="md">
      <Kpis f={f} leyendo={read(leyendoFlota)} fallo={read(falloFlota)} />
      <Card title="Automatizaciones Kaizen aquí">{datos === null ? (
          read(cargando) ? <Skeleton shape="block" label="Leyendo ciclos" /> : <Text size="sm" muted>Sin datos de ciclos: revisa el aviso de error de arriba.</Text>
        ) : (
          <Ciclos datos={datos} esRemoto={false} />
        )}</Card>
      <Card title="Método" description={`kaizen-org ${VERSION_VIGENTE}`}>
        <Stack gap="xs">
          <Text size="sm">{ENTREGAS[0]}</Text>
          {datos === null ? null : <LineaGuardia datos={datos} />}
        </Stack>
      </Card>
    </Stack>
  )
}

function ResumenRemoto({ r }: { r: EstadoRemoto }) {
  return (
    <Stack gap="md">
      <Kpis f={r.flota} leyendo={false} fallo={r.avisos.find((a) => a.includes('worktree ps')) ?? null} />
      {r.avisos.length > 0 ? (
        <Callout tone="warning" icon="warning" title="Lectura parcial del servidor">
          {r.avisos.join(' · ')}
        </Callout>
      ) : null}
      <Card title="Automatizaciones Kaizen en ese servidor">
        {r.ciclosLecturaOk ? (
          <Ciclos datos={{ ciclos: r.ciclos, truncated: r.ciclosTruncated }} esRemoto />
        ) : (
          <Callout tone="warning" icon="warning" title="Ciclos sin leer">
            {r.avisos.find((a) => a.includes('automations list')) ?? 'No se pudo leer la lista de automatizaciones de ese servidor.'} Que no se vean ciclos no significa que no existan.
          </Callout>
        )}
      </Card>
      <Card title="Método" description={`kaizen-org ${VERSION_VIGENTE}`}>
        <Stack gap="xs">
          <Text size="sm">{ENTREGAS[0]}</Text>
          <LineaGuardiaRemota p={r.plugin} />
        </Stack>
      </Card>
    </Stack>
  )
}

function Flota({ f, esRemoto, leyendo, fallo }: { f: EstadoFlota | null; esRemoto: boolean; leyendo: boolean; fallo: string | null }) {
  if (f === null) {
    if (leyendo) return <Skeleton shape="block" lines={3} label="Leyendo la flota" />
    return (
      <Callout tone="warning" icon="warning" title="Flota no disponible">
        {fallo ?? 'La lectura de la flota no devolvió datos.'}
      </Callout>
    )
  }
  return (
    <Stack gap="sm">
      {f.avisos.length > 0 ? (
        <Callout tone="warning" icon="warning" title="Lectura parcial de la flota">
          {f.avisos.join(' · ')}
        </Callout>
      ) : null}
      {fallo !== null && !esRemoto ? <Text tone="warning" size="xs">{`${fallo} Se muestra la última lectura buena.`}</Text> : null}
      {f.soloLocal && !esRemoto ? (
        <Text size="xs" muted>Solo se ven los workspaces de este equipo y de los hosts emparejados que Orca alcance desde aquí.</Text>
      ) : null}
      {esRemoto ? <Text size="xs" muted>Solo lectura: Abrir workspace actúa sobre este Orca, no sobre el servidor observado.</Text> : null}
      {f.statusTruncated ? <Text tone="warning" size="xs">Los estados vienen truncados: algún workspace puede figurar como inactivo sin estarlo.</Text> : null}
      {f.truncated ? <Text tone="warning" size="xs">La lista viene truncada: puede haber workspaces que no se ven.</Text> : null}
      {f.lecturaOk && f.filas.length === 0 ? <Text size="sm" muted>{esRemoto ? 'Ese servidor no lista ningún workspace.' : 'Este Orca no lista ningún workspace.'}</Text> : null}
      {f.filas.map((w) => (
        <Box key={w.id} border radius="md" padding="sm" background="muted">
          <Stack gap="xs">
            <Row gap="sm" align="center" justify="between" wrap>
              <Row gap="sm" align="center">
                <Badge tone={TONO_ESTADO[w.estado as EstadoWs] ?? 'neutral'}>{w.estado}</Badge>
                <Text weight="semibold" truncate>{w.workspace}</Text>
              </Row>
              {w.lastActivityAt !== null ? <RelativeTime at={w.lastActivityAt} format="short" muted /> : null}
            </Row>
            <Text size="xs" muted truncate>{`${w.host} · ${w.proyecto} · ${w.rama}`}</Text>
            {esRemoto ? null : (
              <Row gap="sm">
                <Button size="xs" variant="outline" icon="open-external" tooltip="Abre este workspace en Orca" onPress={() => void abrir(w.id)}>
                  Abrir workspace
                </Button>
              </Row>
            )}
          </Stack>
        </Box>
      ))}
      {f.ocultas > 0 ? <Text size="xs" muted>{`Se muestran las ${f.filas.length} primeras; hay ${f.ocultas} más (por estado y actividad reciente).`}</Text> : null}
      {read(mensajeFlota) !== null && !esRemoto ? <Callout tone="accent">{read(mensajeFlota)}</Callout> : null}
    </Stack>
  )
}

function fechaMcp(ms: number): string {
  return new Date(ms).toLocaleString('es-CO', { timeZone: 'America/Bogota', hour12: false, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) + ' (America/Bogota)'
}

function FilaDeMcp({ f, dias }: { f: FilaMcp; dias: number }) {
  const tono = f.estado === 'sin-uso' ? 'danger' : f.estado === 'antiguo' ? 'warning' : 'success'
  const etiqueta = f.estado === 'sin-uso' ? 'Sin uso registrado' : f.estado === 'antiguo' ? `Sin uso en más de ${dias} días` : 'En uso'
  const conexion = f.disponible === null ? 'No se pudo comprobar' : f.disponible ? 'Conectado en esta máquina' : 'No configurado en esta máquina'
  return (
    <Card title={f.importante ? `${f.nombre} · muy importante` : f.nombre}>
      <Stack gap="xs">
        <Row gap="sm">
          <Badge tone={tono}>{etiqueta}</Badge>
          <Badge tone={f.disponible === false ? 'danger' : f.disponible === null ? 'warning' : 'neutral'}>{conexion}</Badge>
        </Row>
        {f.at === null ? (
          <Callout tone="danger" icon="warning" title="Sin uso registrado">
            Este MCP es obligatorio y todavía no consta ningún uso en esta máquina. Úsalo en la próxima sesión.
          </Callout>
        ) : (
          <KeyValue
            label={f.nombre}
            items={[
              { label: 'Último uso', value: fechaMcp(f.at) },
              { label: 'Último proyecto', value: f.proyecto ?? '-' }
            ]}
          />
        )}
        {f.at !== null ? <RelativeTime at={f.at} format="short" muted /> : null}
      </Stack>
    </Card>
  )
}

/** Categorías de omisión del historial (solo categoría, nunca contenido ni rutas). */
const MOTIVO_HISTORIAL: Record<string, string> = {
  tope_bytes_archivo: 'solo se leyó el final de un archivo grande',
  tope_bytes_total: 'tope de bytes del barrido',
  tope_lineas: 'tope de líneas de un archivo',
  linea_larga: 'líneas demasiado largas descartadas',
  tiempo: 'plazo agotado',
  listado: 'tope del listado de archivos',
  identidad: 'archivos descartados por no coincidir con lo listado',
  ilegible: 'archivos ilegibles'
}

/** Nombre legible de cada fuente de historial local. */
const NOMBRE_FUENTE: Record<string, string> = { 'claude-code': 'Claude Code', codex: 'Codex', antigravity: 'Antigravity (solo el lanzado por Orca)' }

/** Causa exacta de «Sin medir» y la acción que la resuelve. La causa es un código cerrado del medidor; nunca texto de la salida del CLI. */
function causaSinMedir(causa: CausaSync | null): string {
  switch (causa) {
    case 'no-instalado':
      return 'Causa: el CLI `engram` no está instalado en una de las rutas que el plugin revisa (en Windows `engram.exe` en `%USERPROFILE%\\go\\bin`, `%USERPROFILE%\\.local\\bin`, `%USERPROFILE%\\scoop\\shims`, `%LOCALAPPDATA%\\Programs\\engram` o `Program Files\\engram`; en Linux y macOS `~/.local/bin`, `/usr/local/bin`, `/usr/bin` o `/opt/homebrew/bin`). Acción: instala el CLI `engram` o cópialo a una de esas rutas y vuelve a abrir el panel.'
    case 'plazo':
      return 'Causa: `engram cloud status` tardó más de 5 segundos y se canceló. Acción: revisa la red y el estado de engram cloud, ejecuta `engram cloud status` a mano en una terminal y vuelve a abrir el panel.'
    case 'salida':
      return 'Causa: `engram` respondió algo que no es la salida de `engram cloud status`. Acción: actualiza el CLI `engram` y comprueba que `engram cloud status` funciona en una terminal.'
    case 'fallo':
      return 'Causa: `engram cloud status` terminó con error. Acción: ejecútalo a mano en una terminal para ver el motivo (el plugin nunca muestra su salida) y vuelve a abrir el panel.'
    default:
      return 'Causa: esta máquina no entregó una medida. Acción: comprueba que `engram cloud status` funciona en una terminal y vuelve a abrir el panel.'
  }
}

const si = (v: boolean | null): string => (v === null ? '-' : v ? 'sí' : 'no')

function FilaDeSync({ f }: { f: FilaSync }) {
  const tono = f.estado === 'ok' ? 'success' : f.estado === 'alerta' ? 'danger' : 'warning'
  const etiqueta = f.estado === 'ok' ? 'Sincronización sana' : f.estado === 'alerta' ? 'Sincronización con problemas' : 'Sin medir'
  return (
    <Card title={f.importante ? `${f.nombre} · muy importante` : f.nombre}>
      <Stack gap="xs">
        <Row gap="sm">
          <Badge tone={tono}>{etiqueta}</Badge>
        </Row>
        {f.estado === 'sin-medir' ? (
          <Callout tone="warning" icon="warning" title="Sin medir en esta máquina">
            engram cloud no es un MCP: es el destino de sincronización del engram local. {causaSinMedir(f.causa)} Mientras no se mida no se afirma que esté sano.
          </Callout>
        ) : (
          <KeyValue
            label={f.nombre}
            items={[
              { label: 'Configurado', value: si(f.configurado) },
              { label: 'Token listo', value: si(f.tokenListo) },
              { label: 'Proyectos enrolados', value: f.enrolados === null ? '-' : String(f.enrolados) },
              { label: 'Último sincronizado', value: f.ultimoSync === null ? 'no lo expone el CLI' : fechaMcp(f.ultimoSync) },
              { label: 'Comprobado', value: f.comprobadoEn === null ? '-' : fechaMcp(f.comprobadoEn) }
            ]}
          />
        )}
        {f.estado === 'alerta' ? (
          <Callout tone="danger" icon="warning" title="Revisar engram cloud">
            Rojo si no está configurado, no tiene token o no hay proyectos enrolados. Nunca se muestra la URL del servidor ni el token.
          </Callout>
        ) : null}
      </Stack>
    </Card>
  )
}

function McpObligatorios({ datos, esRemoto }: { datos: EstadoMcps | null; esRemoto: boolean }) {
  if (datos === null) {
    return read(falloMcps) !== null ? (
      <Callout tone="warning" icon="warning" title="MCP obligatorios no disponibles">
        {read(falloMcps)}
      </Callout>
    ) : (
      <Skeleton shape="block" lines={3} label="Leyendo el uso de los MCP" />
    )
  }
  if (datos.error !== null) {
    return (
      <Callout tone="danger" icon="warning" title="Lista de MCP obligatorios ilegible">
        {datos.error}
      </Callout>
    )
  }
  const sinUso = datos.filas.filter((f) => f.estado === 'sin-uso').length
  return (
    <Stack gap="md">
      {esRemoto ? (
        <Callout tone="neutral" icon="info" title="Solo esta máquina">
          El uso de los MCP se registra por máquina y no se puede leer de otro servidor: lo que ves es el de esta máquina.
        </Callout>
      ) : null}
      <Text size="sm" muted>{`Máquina: ${datos.maquina}. Solo se guarda el nombre del MCP, la fecha-hora, un nombre corto de proyecto y esta máquina; nunca prompts ni rutas.`}</Text>
      {sinUso > 0 ? (
        <Callout tone="danger" icon="warning" title={`${sinUso} sin uso registrado`}>
          Todo MCP obligatorio debe usarse. Los marcados en rojo no constan como usados en esta máquina.
        </Callout>
      ) : (
        <Callout tone="success" icon="check" title="Todos los MCP obligatorios constan como usados" />
      )}
      <Text size="sm" muted>
        {`Fuentes de uso: el hook de Orca (agentes lanzados por Orca)${datos.fuentesHistorial.map((f) => ` y el historial local de ${NOMBRE_FUENTE[f.fuente] ?? f.fuente}`).join('')}. Gemini CLI, Antigravity fuera de Orca y otros agentes fuera de Orca no se leen; de Antigravity no se distinguen las llamadas fallidas.`}
      </Text>
      {datos.historialParcial ? (
        <Callout tone="warning" icon="warning" title="Uso leído de forma parcial">
          {`El historial local no se leyó entero: un MCP puede constar como sin uso aunque se haya usado antes. Omitido por categoría: ${datos.fuentesHistorial
            .filter((f) => f.omisiones.length > 0)
            .map((f) => `${NOMBRE_FUENTE[f.fuente] ?? f.fuente}: ${f.omisiones.map((o) => `${MOTIVO_HISTORIAL[o.motivo] ?? o.motivo} (${o.cantidad})`).join(', ')}`)
            .join('; ')}.`}
        </Callout>
      ) : null}
      {datos.filas.map((f) => (
        <FilaDeMcp key={f.id} f={f} dias={datos.diasAviso} />
      ))}
      {datos.sincronizacion.map((f) => (
        <FilaDeSync key={f.id} f={f} />
      ))}
      <Collapsible title="Registro de esta máquina (para consolidar)" defaultOpen={false}>
        <CodeView label="Registro de uso de MCP" language="json" code={datos.registro} wrap maxHeight="md" />
      </Collapsible>
    </Stack>
  )
}

function Metodo() {
  return (
    <Stack gap="md">
      <Card title="Versión vigente" description={`kaizen-org ${VERSION_VIGENTE}`}>
        <Stack gap="sm">
          <Text size="xs" muted>Últimas entregas publicadas (empaquetadas con el plugin; una prueba las compara con el CHANGELOG del repo).</Text>
          {ENTREGAS.map((e) => (
            <Text key={e} size="sm">{e}</Text>
          ))}
          <Row gap="sm">
            <Button icon="open-external" variant="outline" size="sm" onPress={() => void shell.openExternal(URL_NOTAS)}>
              Ver notas en GitHub
            </Button>
          </Row>
        </Stack>
      </Card>
    </Stack>
  )
}

function Guardia({ datos }: { datos: EstadoPanel | null }) {
  if (datos === null) {
    return read(cargando) ? (
      <Skeleton shape="block" lines={3} label="Leyendo la guardia" />
    ) : (
      <Callout tone="warning" icon="warning" title="Guardia no disponible">
        {read(fallo) ?? 'La lectura del estado no devolvió datos.'}
      </Callout>
    )
  }
  const g = datos.guardia
  return (
    <Stack gap="md">
      <Grid columns={3} gap="sm">
        <Kpi valor={String(g.reglas.length + g.locales)} etiqueta="Reglas armadas" nota={`${g.reglas.length} del método + ${g.locales} locales`} />
        <Kpi valor={String(g.inspeccionados)} etiqueta="Inspeccionados" />
        <Kpi valor={String(g.vetosTotal)} etiqueta="Vetos" />
      </Grid>
      <Callout tone="success" icon="check" title="Guardia armada">
        El plugin inspecciona los comandos de este Orca. Un cero en vetos significa que no hubo nada que vetar entre los comandos que le llegan, no que cubra todo: revisa la cobertura.
      </Callout>
      <KeyValue
        label="Cobertura real"
        items={[
          { label: 'terminal.send', value: 'Sí: lo que Orca, el CLI o un plugin escriben en un terminal (no lo que teclea una persona)' },
          { label: 'agent.tool.before', value: 'Vinculante solo con Claude Code local; parcial en workers estructurados' },
          { label: 'SSH y WSL', value: 'No pasan por el hook' }
        ]}
      />
      {datos.vetos.length > 0 ? (
        <Card title="Últimos vetos" description="Máximo 20, el más reciente primero.">
          <Table
            label="Últimos vetos"
            columns={[
              { key: 'hora', label: 'Hora' },
              { key: 'forma', label: 'Forma vetada' },
              { key: 'motivo', label: 'Motivo' }
            ]}
            rows={datos.vetos.map((v, i) => ({ key: `${v.at}-${i}`, cells: { hora: { type: 'relative', at: v.at }, forma: v.forma, motivo: v.motivo } }))}
            maxHeight="md"
          />
        </Card>
      ) : null}
      <Collapsible title="Reglas armadas" defaultOpen={false}>
        <Stack gap="xs">
          {g.reglas.map((r) => (
            <Text key={r.id} size="sm">{`${r.nombre}: ${r.formas}`}</Text>
          ))}
          <Text size="xs" muted>{`Más ${g.locales} patrones locales del ajuste "Patrones prohibidos".`}</Text>
        </Stack>
      </Collapsible>
    </Stack>
  )
}

function GuardiaRemota({ r }: { r: EstadoRemoto }) {
  const p = r.plugin
  const activa = p !== null && p.instalado && p.estado === 'running'
  return (
    <Stack gap="md">
      {p === null ? (
        <Callout tone="warning" icon="warning" title="Guardia sin leer">
          No se pudo leer la lista de plugins de ese servidor.
        </Callout>
      ) : !p.instalado ? (
        <Callout tone="warning" icon="warning" title="Kaizen Method no está instalado">
          Ese servidor no tiene el plugin: sus comandos no pasan por la guardia Kaizen.
        </Callout>
      ) : activa ? (
        <Callout tone="success" icon="check" title="Guardia armada en ese servidor">
          El plugin está instalado y en ejecución allí.
        </Callout>
      ) : (
        <Callout tone="warning" icon="warning" title="Guardia no activa">
          {`El plugin está instalado pero su estado es ${p.estado ?? 'desconocido'}.`}
        </Callout>
      )}
      {p !== null && p.instalado ? (
        <KeyValue
          label="Plugin en ese servidor"
          items={[
            { label: 'Estado', value: p.estado ?? 'desconocido' },
            { label: 'Versión', value: p.version ?? 'desconocida' },
            { label: 'Hooks', value: p.hooks.length === 0 ? 'ninguno' : p.hooks.join(', ') }
          ]}
        />
      ) : null}
      <Text size="xs" muted>Los contadores de inspecciones y vetos viven en el almacenamiento privado de cada máquina: este panel no puede leer los de otro servidor. Míralos desde el Orca de esa máquina.</Text>
    </Stack>
  )
}

function Configuracion({ datos, esRemoto }: { datos: EstadoPanel | null; esRemoto: boolean }) {
  const hayCiclo = datos !== null && datos.ciclos.length > 0
  return (
    <Collapsible title="Configuración e importación del bot" defaultOpen={false}>
      <Stack gap="md">
        <Stack gap="xs">
          <Text size="sm" weight="semibold">Ciclo de Gobierno semanal</Text>
          <Text size="sm" muted>
            {esRemoto
              ? 'Solo actúa sobre el Orca local: para activar el ciclo en otro servidor, vuelve a este Orca y hazlo desde el Orca de esa máquina.'
              : hayCiclo
              ? 'Este Orca ya tiene un ciclo Kaizen: no se crea otro. Gestiónalo en Automatizaciones.'
              : 'Solo en el nodo que ejecuta el método. Crea el ciclo semanal (lunes 08:00, America/Bogota).'}
          </Text>
          <Row gap="sm">
            <Button icon="play" disabled={esRemoto || read(activando) || datos === null || hayCiclo} onPress={() => void activar()}>
              Activar ciclo semanal
            </Button>
          </Row>
          {read(mensaje) !== null ? <Callout tone="accent">{read(mensaje)}</Callout> : null}
        </Stack>
        <Separator />
        <Switch label="Mostrar la guía de importación del bot" checked={!read(guiaOculta)} onChange={(v) => set(guiaOculta, !v)} />
        {read(guiaOculta) ? null : (
          <Stack gap="sm">
            <Text size="sm">
              Un plugin no puede crear bots: crear un bot siempre pasa por el botón Crear bot, que pulsa el Owner. Este panel no sabe si este Orca ya tiene el bot Kaizen.
            </Text>
            <Text size="sm">
              Si este Orca no lo tiene, pega la instrucción siguiente en el chat de cualquier bot: propondrá la tarjeta Crear bot a partir del paquete de exportación del repositorio. No se escribe nada hasta que apruebes el plan.
            </Text>
            <CodeView code={INSTRUCCION_IMPORTAR} wrap label="Instrucción de importación" />
            <Text size="xs" muted>Selecciona el texto y cópialo (Ctrl+C o Cmd+C): la API de paneles de Orca no ofrece portapapeles.</Text>
          </Stack>
        )}
      </Stack>
    </Collapsible>
  )
}

export default function Panel() {
  const lista = read(nodos)
  const esRemoto = read(nodo) !== LOCAL && (lista === null || lista.nodos.some((n) => n.id === read(nodo)))
  const datos = read(estado)
  const f = read(flota)
  const r = read(remoto)
  const errorRemoto = esRemoto ? (read(falloRemoto) ?? r?.error ?? null) : null
  const ciclosSinLeer = esRemoto && r !== null && r.error === null && !r.ciclosLecturaOk
  const ciclos = esRemoto ? (r === null || r.error !== null || ciclosSinLeer ? null : r.ciclos) : (datos?.ciclos ?? null)
  const leidoEn = esRemoto ? (r === null || r.error !== null ? null : r.leidoEn) : (datos?.leidoEn ?? null)
  return (
    <Stack gap="md">
      <Cabecera ciclos={ciclos} leidoEn={leidoEn} esRemoto={esRemoto} ciclosSinLeer={ciclosSinLeer} />
      <SelectorNodo />
      {esRemoto ? null : read(fallo) !== null ? <Callout tone="danger" title="Error">{read(fallo)}</Callout> : null}
      {errorRemoto !== null ? (
        <Stack gap="sm">
          <Callout tone="warning" icon="warning" title="Servidor remoto no disponible">
            {errorRemoto}
          </Callout>
          <Row gap="sm">
            <Button icon="refresh" size="sm" onPress={() => void elegirNodo(LOCAL)}>
              Volver a este Orca
            </Button>
          </Row>
        </Stack>
      ) : esRemoto && r === null ? (
        <Skeleton shape="block" lines={3} label="Leyendo el servidor" />
      ) : (
        <>
          {!esRemoto && datos === null && read(cargando) ? <Skeleton shape="block" lines={2} label="Leyendo el estado" /> : null}
          <Tabs label="Secciones" value={read(pestana)} onChange={(v) => set(pestana, v)}>
            <Tab value="resumen" label="Resumen">
              {esRemoto && r !== null ? <ResumenRemoto r={r} /> : <Resumen datos={datos} f={f} />}
            </Tab>
            <Tab value="flota" label="Flota">
              {esRemoto ? <Flota f={r?.flota ?? null} esRemoto leyendo={false} fallo={r?.avisos.find((a) => a.includes('worktree ps')) ?? null} /> : <Flota f={f} esRemoto={false} leyendo={read(leyendoFlota)} fallo={read(falloFlota)} />}
            </Tab>
            <Tab value="metodo" label="Método">
              <Metodo />
            </Tab>
            <Tab value="mcps" label="MCP">
              <McpObligatorios datos={read(mcps)} esRemoto={esRemoto} />
            </Tab>
            <Tab value="guardia" label="Guardia">
              {esRemoto && r !== null ? <GuardiaRemota r={r} /> : <Guardia datos={datos} />}
            </Tab>
          </Tabs>
        </>
      )}
      <Configuracion datos={datos} esRemoto={esRemoto} />
    </Stack>
  )
}
