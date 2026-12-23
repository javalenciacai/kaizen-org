import { defineCheck } from 'orca/testing'

const AUTO = {
  id: 'a0',
  name: 'Kaizen · Ciclo de Gobierno semanal',
  agent: 'antigravity',
  prompt: 'p',
  promptTruncated: false,
  projectId: 'p1',
  hostId: 'local',
  workspaceId: null,
  workspaceMode: 'new-per-run',
  schedule: '0 8 * * 1',
  timezone: 'America/Bogota',
  enabled: true,
  nextRunAt: Date.UTC(2026, 11, 21, 13, 0),
  lastRunAt: Date.UTC(2026, 11, 14, 13, 0),
  createdByThisPlugin: true
}
// El ciclo diario del bot llega con `schedule: null` (usa rrule): el panel no debe fallar.
const DIARIA = { ...AUTO, id: 'a1', name: 'Kaizen · Mejora Continua diaria', schedule: null, nextRunAt: Date.UTC(2026, 11, 24, 2, 0), lastRunAt: Date.UTC(2026, 11, 23, 2, 0), createdByThisPlugin: false }
const AJENA = { ...AUTO, id: 'a9', name: 'Revisar conector', schedule: null }
const VETOS = [
  { at: Date.UTC(2026, 11, 18, 15, 30), via: 'terminal.send', forma: 'git push --force / git push -f', motivo: 'Kaizen [git-push-forzado]: se denego `git push --force / -f` porque el metodo Kaizen prohibe forzar la rama base.' },
  { at: Date.UTC(2026, 11, 18, 14, 5), via: 'agent.tool.before', forma: 'rm -rf / rm -fr', motivo: 'Kaizen [rm-rf]: se denego `rm -rf` porque esa forma esta en la lista de comandos prohibidos.' }
]
const ws = (id: string, name: string, hostId: string | null, state: string, branch: string | null = 'main', t = Date.UTC(2026, 11, 23, 15, 0)) => ({
  id,
  kind: 'worktree',
  name,
  project: null,
  projectId: hostId === 'runtime:vm' ? 'p2' : 'p1',
  path: '/x',
  branch,
  hostId,
  status: { state, unread: false, terminalCount: 1, lastActivityAt: t }
})
const PROYECTOS = {
  projects: [
    { id: 'p1', name: 'kaizen-org', kind: 'git', hostId: 'local', path: '/x' },
    { id: 'p2', name: 'Reportia', kind: 'git', hostId: 'runtime:vm', path: '/y' }
  ],
  truncated: false
}
const FLOTA = {
  workspaces: [
    ws('w1', 'diag-panel', 'local', 'working'),
    ws('w2', 'reportia-main', 'runtime:vm', 'permission'),
    ws('w3', 'docucobro', 'runtime:vm', 'done', 'feat/x', Date.UTC(2026, 11, 22, 9, 0)),
    ws('w4', 'viejo', 'local', 'inactive', null, Date.UTC(2026, 10, 1, 9, 0))
  ],
  truncated: false
}
const SOLO_LOCAL = { workspaces: [ws('w1', 'diag-panel', 'local', 'working'), ws('w4', 'viejo', null, 'inactive')], truncated: false, statusTruncated: true }
const base = (automations: unknown[], workspaceList: unknown = FLOTA) => ({
  'automation.list': { automations, truncated: false },
  'workspace.list': workspaceList,
  'project.list': PROYECTOS
})
const pestana = (nombre: string) => ({ plugin: { 'kaizen.pestana': nombre } })

export default defineCheck({
  'resumen nodo activo con ciclo diario': { results: base([AJENA, DIARIA]), storage: { contadores: { inspeccionados: 148, vetos: 0 } } },
  'resumen nodo cliente sin ciclos': { results: base([AJENA], SOLO_LOCAL), storage: { contadores: { inspeccionados: 12, vetos: 0 } } },
  'resumen ciclo pausado': { results: base([{ ...AUTO, enabled: false, nextRunAt: null, lastRunAt: null }]) },
  'resumen con diario y semanal, lista truncada': { results: { ...base([DIARIA, AUTO]), 'automation.list': { automations: [DIARIA, AUTO], truncated: true } } },
  'flota multinodo': { results: base([DIARIA]), persisted: pestana('flota') },
  'flota solo local con estados truncados': { results: base([], SOLO_LOCAL), persisted: pestana('flota') },
  'metodo': { results: base([DIARIA]), persisted: pestana('metodo') },
  'guardia sin vetos': { results: base([DIARIA]), storage: { contadores: { inspeccionados: 148, vetos: 0 } }, persisted: pestana('guardia') },
  'guardia con vetos': { results: base([DIARIA]), storage: { vetos: VETOS, contadores: { inspeccionados: 300, vetos: 2 } }, persisted: pestana('guardia') },
  'guia oculta': { results: base([DIARIA]), storage: { 'kaizen.guiaOculta': true } }
})
