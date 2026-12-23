import { Badge, Box, Button, Callout, Card, CodeView, Collapsible, Grid, Heading, KeyValue, RelativeTime, Row, Separator, Skeleton, Stack, Switch, Tab, Table, Tabs, Text, atom, on, plugin, read, set, shell, storage } from 'orca'
import type { EstadoFlota, EstadoPanel } from './protocol'
import { ENTREGAS, VERSION_VIGENTE } from './pulso'
import './protocol'

export const VERSION_PLUGIN = '0.4.1'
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
  } catch (error) {
    set(fallo, `No se pudo leer el estado: ${String((error as Error).message ?? error)}`)
  } finally {
    set(cargando, false)
  }
})

const leerFlota = sinSolapar(async () => {
  set(leyendoFlota, true)
  try {
    set(flota, await plugin.request('kaizen.flota', {}))
    set(falloFlota, null)
  } catch (error) {
    // Sin datos nuevos: se conserva la última lectura buena (si la hay) y el motivo se ve en Resumen y en Flota.
    set(falloFlota, `No se pudo leer la flota: ${String((error as Error).message ?? error)}`)
  } finally {
    set(leyendoFlota, false)
  }
})

async function refrescar(): Promise<void> {
  await Promise.all([leerEstado(), leerFlota()])
}

async function activar(): Promise<void> {
  set(activando, true)
  try {
    const { mensaje: texto } = await plugin.request('kaizen.activar', {})
    set(mensaje, texto)
  } catch (error) {
    set(mensaje, `No se pudo activar el ciclo: ${String((error as Error).message ?? error)}`)
  } finally {
    set(activando, false)
  }
  await refrescar()
}

async function abrir(workspaceId: string): Promise<void> {
  try {
    const { mensaje: texto } = await plugin.request('kaizen.abrir', { workspaceId })
    set(mensajeFlota, texto)
  } catch (error) {
    set(mensajeFlota, `No se pudo abrir el workspace: ${String((error as Error).message ?? error)}`)
  }
}

export function setup(ctx: { subscriptions: { dispose(): void }[] }): void {
  void refrescar()
  // Vetos y contadores los escribe el worker; los workspaces y los agentes cambian solos: la flota se relee sin pulsar el boton.
  ctx.subscriptions.push(storage.onDidChange(({ key }) => (key === 'vetos' || key === 'contadores' ? void leerEstado() : undefined)))
  for (const evento of ['workspace.created', 'workspace.removed', 'workspace.changed', 'agent.status.changed'] as const) {
    ctx.subscriptions.push(on(evento, () => void leerFlota()))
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

function Cabecera({ datos }: { datos: EstadoPanel | null }) {
  const rol =
    datos === null ? null : datos.ciclos.length === 0 ? (
      <Badge tone="accent">Nodo cliente</Badge>
    ) : datos.ciclos.some((c) => c.enabled) ? (
      <Badge tone="success">Nodo activo</Badge>
    ) : (
      <Badge tone="warning">Ciclo pausado</Badge>
    )
  return (
    <Stack gap="xs">
      <Row gap="sm" align="center" wrap>
        <Heading level={2}>Kaizen</Heading>
        <Badge>{VERSION_PLUGIN}</Badge>
        {rol}
      </Row>
      <Row gap="sm" align="center" justify="between" wrap>
        <Text size="xs" muted>{datos === null ? 'Leyendo…' : `Leído ${datos.leidoEn}`}</Text>
        <Button icon="refresh" size="xs" variant="outline" tooltip="Vuelve a leer ciclos, flota y guardia" onPress={() => void refrescar()}>
          Actualizar
        </Button>
      </Row>
    </Stack>
  )
}

function LineaGuardia({ datos }: { datos: EstadoPanel }) {
  const g = datos.guardia
  return <Text size="sm">{`${g.reglas.length + g.locales} reglas armadas · ${g.inspeccionados} inspeccionados · ${g.vetosTotal} vetos`}</Text>
}

function Ciclos({ datos }: { datos: EstadoPanel }) {
  if (datos.ciclos.length === 0) {
    return (
      <Callout tone="accent" icon="info" title="Este Orca es nodo cliente">
        Aquí no hay ciclos Kaizen: la ejecución corre en el nodo principal. Este panel muestra el método, la flota que este Orca alcanza y los guardarraíles de este equipo.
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
function Kpis({ f }: { f: EstadoFlota | null }) {
  const fallo = read(falloFlota)
  if (f === null) {
    if (read(leyendoFlota)) return <Skeleton shape="block" label="Leyendo la flota" />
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
      <Kpis f={f} />
      <Card title="Automatizaciones Kaizen aquí">{datos === null ? (
          read(cargando) ? <Skeleton shape="block" label="Leyendo ciclos" /> : <Text size="sm" muted>Sin datos de ciclos: revisa el aviso de error de arriba.</Text>
        ) : (
          <Ciclos datos={datos} />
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

function Flota({ f }: { f: EstadoFlota | null }) {
  if (f === null) {
    if (read(leyendoFlota)) return <Skeleton shape="block" lines={3} label="Leyendo la flota" />
    return (
      <Callout tone="warning" icon="warning" title="Flota no disponible">
        {read(falloFlota) ?? 'La lectura de la flota no devolvió datos.'}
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
      {read(falloFlota) !== null ? <Text tone="warning" size="xs">{`${read(falloFlota)} Se muestra la última lectura buena.`}</Text> : null}
      {f.soloLocal ? (
        <Text size="xs" muted>Solo se ven los workspaces de este equipo y de los hosts emparejados que Orca alcance desde aquí.</Text>
      ) : null}
      {f.statusTruncated ? <Text tone="warning" size="xs">Los estados vienen truncados: algún workspace puede figurar como inactivo sin estarlo.</Text> : null}
      {f.truncated ? <Text tone="warning" size="xs">La lista viene truncada: puede haber workspaces que no se ven.</Text> : null}
      {f.lecturaOk && f.filas.length === 0 ? <Text size="sm" muted>Este Orca no lista ningún workspace.</Text> : null}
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
            <Row gap="sm">
              <Button size="xs" variant="outline" icon="open-external" tooltip="Abre este workspace en Orca" onPress={() => void abrir(w.id)}>
                Abrir workspace
              </Button>
            </Row>
          </Stack>
        </Box>
      ))}
      {f.ocultas > 0 ? <Text size="xs" muted>{`Se muestran las ${f.filas.length} primeras; hay ${f.ocultas} más (por estado y actividad reciente).`}</Text> : null}
      {read(mensajeFlota) !== null ? <Callout tone="accent">{read(mensajeFlota)}</Callout> : null}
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

function Configuracion({ datos }: { datos: EstadoPanel | null }) {
  const hayCiclo = datos !== null && datos.ciclos.length > 0
  return (
    <Collapsible title="Configuración e importación del bot" defaultOpen={false}>
      <Stack gap="md">
        <Stack gap="xs">
          <Text size="sm" weight="semibold">Ciclo de Gobierno semanal</Text>
          <Text size="sm" muted>
            {hayCiclo
              ? 'Este Orca ya tiene un ciclo Kaizen: no se crea otro. Gestiónalo en Automatizaciones.'
              : 'Solo en el nodo que ejecuta el método. Crea el ciclo semanal (lunes 08:00, America/Bogota).'}
          </Text>
          <Row gap="sm">
            <Button icon="play" disabled={read(activando) || datos === null || hayCiclo} onPress={() => void activar()}>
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
  const datos = read(estado)
  const f = read(flota)
  return (
    <Stack gap="md">
      <Cabecera datos={datos} />
      {read(fallo) !== null ? <Callout tone="danger" title="Error">{read(fallo)}</Callout> : null}
      {datos === null && read(cargando) ? <Skeleton shape="block" lines={2} label="Leyendo el estado" /> : null}
      <Tabs label="Secciones" value={read(pestana)} onChange={(v) => set(pestana, v)}>
        <Tab value="resumen" label="Resumen">
          <Resumen datos={datos} f={f} />
        </Tab>
        <Tab value="flota" label="Flota">
          <Flota f={f} />
        </Tab>
        <Tab value="metodo" label="Método">
          <Metodo />
        </Tab>
        <Tab value="guardia" label="Guardia">
          <Guardia datos={datos} />
        </Tab>
      </Tabs>
      <Configuracion datos={datos} />
    </Stack>
  )
}
