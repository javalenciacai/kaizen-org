import { Badge, Button, Callout, Card, Code, EmptyState, Heading, KeyValue, RelativeTime, Row, Spinner, Stack, Table, Text, atom, plugin, read, set, storage } from 'orca'
import type { EstadoPanel } from './protocol'
import './protocol'

// Instruccion que se pega en el chat de cualquier bot para que proponga la tarjeta "Crear bot".
// Apunta al paquete de exportacion del repositorio y a su procedimiento documentado (LEEME.md).
export const INSTRUCCION_IMPORTAR = [
  'Importa el bot Kaizen en este Orca desde el paquete export-bot/kaizen del repositorio https://github.com/javalenciacai/kaizen-org (clonalo si no lo tienes y sigue su LEEME.md, apartado "Instalacion en otro Orca").',
  'Lee el paquete con `orca bot import read`, presenta el plan con `orca bot import plan` y propone el bot con `orca bot create --offer` para que yo pulse "Crear bot".',
  'No escribas nada hasta que yo apruebe el plan. El Ciclo de Gobierno semanal debe quedar desactivado.'
].join('\n')

const estado = atom<EstadoPanel | null>(null)
const cargando = atom(true)
const fallo = atom<string | null>(null)
const activando = atom(false)
const mensaje = atom<string | null>(null)

async function refrescar(): Promise<void> {
  try {
    set(estado, await plugin.request('kaizen.estado', {}))
    set(fallo, null)
  } catch (error) {
    set(fallo, `No se pudo leer el estado: ${String((error as Error).message ?? error)}`)
  } finally {
    set(cargando, false)
  }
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

export function setup(ctx: { subscriptions: { dispose(): void }[] }): void {
  void refrescar()
  ctx.subscriptions.push(storage.onDidChange(({ key }) => (key === 'vetos' ? void refrescar() : undefined)))
}

function Ciclo({ datos }: { datos: EstadoPanel }) {
  if (datos.ciclos.length === 0) {
    return (
      <Stack gap="sm">
        <Text>No hay ciclo Kaizen activado en este Orca.</Text>
        {datos.truncated ? <Text tone="warning" size="sm">La lista de automatizaciones viene truncada; puede haber copias que no se ven.</Text> : null}
      </Stack>
    )
  }
  return (
    <Stack gap="md">
      {datos.ciclos.map((c) => (
        <Stack gap="xs">
          <Row gap="sm" align="center">
            <Text weight="semibold">{c.name}</Text>
            <Badge tone={c.enabled ? 'success' : 'warning'}>{c.enabled ? 'activo' : 'desactivado'}</Badge>
          </Row>
          <KeyValue
            label="Corridas"
            items={[
              { label: 'Proxima', value: c.nextRunAt === null ? 'sin programar' : new Date(c.nextRunAt).toISOString().replace('T', ' ').slice(0, 16) + ' UTC' },
              { label: 'Ultima', value: c.lastRunAt === null ? 'nunca' : new Date(c.lastRunAt).toISOString().replace('T', ' ').slice(0, 16) + ' UTC' }
            ]}
          />
        </Stack>
      ))}
      {datos.truncated ? <Text tone="warning" size="sm">La lista de automatizaciones viene truncada; puede haber copias que no se ven.</Text> : null}
    </Stack>
  )
}

export default function Panel() {
  const datos = read(estado)
  const hayCiclo = datos !== null && datos.ciclos.length > 0
  return (
    <Stack gap="md">
      <Heading level={2}>Kaizen</Heading>
      {read(fallo) !== null ? <Callout tone="danger" title="Error">{read(fallo)}</Callout> : null}

      <Card title="Ciclo de Gobierno semanal">
        <Stack gap="md">
          {datos === null ? read(cargando) ? <Spinner label="Leyendo el estado" /> : null : <Ciclo datos={datos} />}
          <Row gap="sm">
            <Button icon="play" disabled={read(activando) || datos === null} onPress={() => void activar()}>
              Activar ciclo semanal
            </Button>
            <Button icon="refresh" variant="outline" tooltip="Vuelve a leer el estado del ciclo" onPress={() => void refrescar()}>
              Actualizar
            </Button>
          </Row>
          {read(mensaje) !== null ? <Callout tone="accent">{read(mensaje)}</Callout> : null}
        </Stack>
      </Card>

      <Card title="Ultimos vetos" description="Lo que el plugin ha denegado (maximo 20, el mas reciente primero).">
        {datos === null || datos.vetos.length === 0 ? (
          <EmptyState title="Sin vetos registrados" icon="check" />
        ) : (
          <Table
            label="Ultimos vetos"
            columns={[
              { key: 'hora', label: 'Hora' },
              { key: 'forma', label: 'Forma vetada' },
              { key: 'motivo', label: 'Motivo' }
            ]}
            rows={datos.vetos.map((v, i) => ({
              key: `${v.at}-${i}`,
              cells: { hora: { type: 'relative', at: v.at }, forma: v.forma, motivo: v.motivo }
            }))}
            maxHeight="md"
          />
        )}
      </Card>

      <Card title="Importar el bot Kaizen">
        <Stack gap="sm">
          <Text size="sm">
            Un plugin no puede crear bots: crear un bot siempre pasa por el boton Crear bot, que pulsa el Owner. Este panel no sabe si este Orca ya tiene el bot Kaizen, asi que la guia se muestra siempre.
          </Text>
          <Text size="sm">
            Si este Orca no lo tiene, pega la instruccion siguiente en el chat de cualquier bot: propondra la tarjeta Crear bot a partir del paquete de exportacion del repositorio. No se escribe nada hasta que apruebes el plan.
          </Text>
          <Code block>{INSTRUCCION_IMPORTAR}</Code>
          <Text size="sm" muted>
            Selecciona el texto y copialo (Ctrl+C o Cmd+C): la API de paneles de Orca no ofrece portapapeles.
          </Text>
        </Stack>
      </Card>
    </Stack>
  )
}
