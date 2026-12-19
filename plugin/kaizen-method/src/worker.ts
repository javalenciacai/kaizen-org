import type { OrcaWorkerApi } from 'orca/worker'
import { CICLO_AGENTE, CICLO_CLAVE, CICLO_HORARIO, CICLO_NOMBRE, CICLO_PROMPT, CICLO_ZONA } from './ciclo'
import { comandosDeHerramienta, evaluar, extrasDelAjuste } from './guard'

const PROYECTO_POR_DEFECTO = 'kaizen-org'

const SIN_CICLO =
  'No hay ciclo Kaizen activado en este Orca. Para activarlo usa el comando "Kaizen: activar el ciclo semanal" de la paleta.'

// El ciclo se reconoce por su nombre, el mismo criterio con el que lo busca "activar": el que importa
// el bot tambien lo lleva y no es obra del plugin. Nunca por posicion en la lista.
function esDelCiclo(a: { name: string }): boolean {
  return a.name === CICLO_NOMBRE
}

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
    const veredicto = evaluar(event.text, extras)
    if (veredicto !== undefined) {
      orca.log(`terminal.send denegado en ${event.terminalId} (regla ${veredicto.id})`)
      return { deny: veredicto.motivo }
    }
    return undefined
  })

  orca.hooks.on('agent.tool.before', (event) => {
    for (const comando of comandosDeHerramienta(event.input)) {
      const veredicto = evaluar(comando, extras)
      if (veredicto !== undefined) {
        orca.log(`agent.tool.before denegado (${event.agent}, ${event.tool}; regla ${veredicto.id})`)
        return { deny: veredicto.motivo }
      }
    }
    return undefined
  })

  // Activacion explicita y posterior a la importacion del bot: esta via SI deja el ciclo activo.
  // La importacion (export-bot/kaizen/LEEME.md) crea la automatizacion desactivada.
  orca.commands.register('kaizen.activarCiclo', async () => {
    const aviso = async (body: string): Promise<string> => {
      await orca.host.call('notifications.show', { title: 'Kaizen: ciclo semanal', body })
      return body
    }
    const { automations, truncated } = await orca.host.call('automation.list', {})
    const avisoLista = truncated
      ? ' Aviso: la lista de automatizaciones viene truncada; puede haber copias que no se ven.'
      : ''
    const iguales = automations.filter(esDelCiclo)
    if (iguales.some((a) => a.enabled)) {
      return aviso(`El ciclo ya existe y esta activo; no se crea un duplicado.${avisoLista}`)
    }
    const desactivada = iguales[0]
    if (desactivada) {
      // Ciclo importado en pausa: esta activacion es la decision explicita del Owner.
      await orca.host.call('notifications.show', {
        title: 'Kaizen: ciclo semanal',
        body: 'El ciclo existe desactivado. Se va a ACTIVAR (lunes 08:00 America/Bogota); si no es lo que quieres, desactivalo en Automatizaciones.'
      })
      const { updated, reason } = await orca.host.call('automation.update', {
        automationId: desactivada.id,
        enabled: true
      })
      return aviso(
        updated
          ? `Ciclo activado: corre los lunes a las 08:00 (${CICLO_ZONA}).${avisoLista}`
          : `No se activo el ciclo (${reason ?? 'sin motivo'}); sigue desactivado. Habilitalo en Automatizaciones.${avisoLista}`
      )
    }
    if (truncated) {
      return aviso(
        'La lista de automatizaciones viene truncada: no se puede asegurar que el ciclo no exista. No se crea nada; revisa Automatizaciones en Orca.'
      )
    }
    const nombreProyecto = String((await orca.settings.get('proyecto')) ?? PROYECTO_POR_DEFECTO)
    const { projects } = await orca.host.call('project.list', {})
    const proyecto = projects.find((p) => p.name === nombreProyecto && !p.hidden)
    if (!proyecto) {
      return aviso(`No hay un proyecto de Orca llamado "${nombreProyecto}"; ajusta "Proyecto del repo" (clave \`proyecto\`) en los ajustes del plugin Kaizen Method y repite el comando.`)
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
    return aviso(`Ciclo creado y ACTIVO: lunes 08:00 (${CICLO_ZONA}), agente ${CICLO_AGENTE}, workspace nuevo por corrida.`)
  })

  orca.commands.register('kaizen.estadoCiclo', async () => {
    const { automations, truncated } = await orca.host.call('automation.list', {})
    // Solo el ciclo del plugin: las demas automatizaciones del Orca no son asunto del metodo.
    const ciclos = automations.filter(esDelCiclo)
    const lineas =
      ciclos.length === 0
        ? [SIN_CICLO]
        : ciclos.map(
            (a) => `${a.name} (${a.enabled ? 'activa' : 'desactivada'}): proxima ${fecha(a.nextRunAt)}; ultima ${fecha(a.lastRunAt)}`
          )
    if (truncated) lineas.push('Aviso: la lista viene truncada; puede haber copias del ciclo que no se ven.')
    const cuerpo = lineas.join('\n')
    await orca.host.call('notifications.show', { title: 'Kaizen: estado del ciclo', body: cuerpo })
    return cuerpo
  })
}
