import type { OrcaWorkerApi } from 'orca/worker'
import { CICLO_AGENTE, CICLO_CLAVE, CICLO_HORARIO, CICLO_NOMBRE, CICLO_PROMPT, CICLO_ZONA } from './ciclo'
import { comandosDeHerramienta, evaluar, extrasDelAjuste } from './guard'

const PROYECTO_POR_DEFECTO = 'kaizen-org'

function fecha(ms: number | null): string {
  if (ms === null) return 'nunca'
  return new Date(ms).toLocaleString('es-CO', { timeZone: CICLO_ZONA, hour12: false }) + ` (${CICLO_ZONA})`
}

export default function activate(orca: OrcaWorkerApi): void {
  // Los patrones extra se leen fuera del hook y se guardan en memoria: el hook decide
  // sin esperar nada, asi que un fallo al leer el ajuste nunca convierte un deniego en un paso.
  let extras: string[] = []
  const cargarExtras = async (): Promise<void> => {
    try {
      extras = extrasDelAjuste(await orca.settings.get('patronesProhibidos'))
    } catch (error) {
      orca.log(`no se pudo leer patronesProhibidos; rige solo la lista del metodo: ${String(error)}`)
    }
  }
  void cargarExtras()
  orca.settings.onDidChange(() => void cargarExtras())

  orca.hooks.on('terminal.send', (event) => {
    const motivo = evaluar(event.text, extras)
    if (motivo !== undefined) {
      orca.log(`terminal.send denegado en ${event.terminalId}`)
      return { deny: motivo }
    }
    return undefined
  })

  orca.hooks.on('agent.tool.before', (event) => {
    for (const comando of comandosDeHerramienta(event.input)) {
      const motivo = evaluar(comando, extras)
      if (motivo !== undefined) {
        orca.log(`agent.tool.before denegado (${event.agent}, ${event.tool})`)
        return { deny: motivo }
      }
    }
    return undefined
  })

  orca.commands.register('kaizen.activarCiclo', async () => {
    const { automations } = await orca.host.call('automation.list', {})
    const existente = automations.find((a) => a.name === CICLO_NOMBRE)
    if (existente) {
      const msg = `El ciclo ya existe (${existente.enabled ? 'activo' : 'desactivado'}); no se crea un duplicado.`
      await orca.host.call('notifications.show', { title: 'Kaizen: ciclo semanal', body: msg })
      return msg
    }
    const nombreProyecto = String((await orca.settings.get('proyecto')) ?? PROYECTO_POR_DEFECTO)
    const { projects } = await orca.host.call('project.list', {})
    const proyecto = projects.find((p) => p.name === nombreProyecto && !p.hidden)
    if (!proyecto) {
      const msg = `No hay un proyecto de Orca llamado "${nombreProyecto}"; ajusta "Proyecto del repo" en los ajustes del plugin.`
      await orca.host.call('notifications.show', { title: 'Kaizen: ciclo semanal', body: msg })
      return msg
    }
    // Sin workspaceId la automatizacion crea un workspace nuevo en cada corrida.
    await orca.host.call('automation.create', {
      name: CICLO_NOMBRE,
      prompt: CICLO_PROMPT,
      agent: CICLO_AGENTE,
      projectId: proyecto.id,
      ...(proyecto.hostId ? { hostId: proyecto.hostId } : {}),
      schedule: CICLO_HORARIO,
      timezone: CICLO_ZONA,
      enabled: true,
      creationKey: CICLO_CLAVE
    })
    const msg = `Ciclo creado: lunes 08:00 (${CICLO_ZONA}), agente ${CICLO_AGENTE}, workspace nuevo por corrida.`
    await orca.host.call('notifications.show', { title: 'Kaizen: ciclo semanal', body: msg })
    return msg
  })

  orca.commands.register('kaizen.estadoCiclo', async () => {
    const { automations } = await orca.host.call('automation.list', {})
    const cuerpo =
      automations.length === 0
        ? 'No hay automatizaciones.'
        : automations
            .map((a) => `${a.name}: proxima ${fecha(a.nextRunAt)}; ultima ${fecha(a.lastRunAt)}`)
            .join('\n')
    await orca.host.call('notifications.show', { title: 'Kaizen: estado del ciclo', body: cuerpo })
    return cuerpo
  })
}
