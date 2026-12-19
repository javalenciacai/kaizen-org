import { defineCheck } from 'orca/testing'

const CICLO = {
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
const VETOS = [
  { at: Date.UTC(2026, 11, 18, 15, 30), via: 'terminal.send', forma: 'git push --force / git push -f', motivo: 'Kaizen [git-push-forzado]: se denego `git push --force / -f` porque el metodo Kaizen prohibe forzar la rama base.' },
  { at: Date.UTC(2026, 11, 18, 14, 5), via: 'agent.tool.before', forma: 'rm -rf / rm -fr', motivo: 'Kaizen [rm-rf]: se denego `rm -rf` porque esa forma esta en la lista de comandos prohibidos.' }
]

export default defineCheck({
  'con ciclo y con vetos': {
    results: { 'automation.list': { automations: [CICLO], truncated: false } },
    storage: { vetos: VETOS }
  },
  'ciclo desactivado': {
    results: { 'automation.list': { automations: [{ ...CICLO, enabled: false, nextRunAt: null, lastRunAt: null }], truncated: false } }
  },
  'sin ciclo y sin vetos': {
    results: { 'automation.list': { automations: [], truncated: false } }
  },
  'sin ciclo y con vetos': {
    results: { 'automation.list': { automations: [], truncated: false } },
    storage: { vetos: VETOS }
  },
  'con ciclo y sin vetos': {
    results: { 'automation.list': { automations: [CICLO], truncated: true } }
  }
})
