import { afterEach, assert, mockHost, mount, test, type TestPanel } from 'orca/testing'
import * as panelModule from './panel'
import { INSTRUCCION_IMPORTAR } from './panel'

let panel: TestPanel | undefined
afterEach(() => panel?.unmount())

const CICLO = { name: 'Kaizen · Ciclo de Gobierno semanal', enabled: true, nextRunAt: Date.UTC(2026, 11, 21, 13, 0), lastRunAt: null }
const VETO = { at: Date.UTC(2026, 11, 18, 15, 30), via: 'terminal.send', forma: 'rm -rf / rm -fr', motivo: 'Kaizen [rm-rf]: se denego.' }

const montar = (estado: unknown, activar: unknown = { mensaje: 'Ciclo activado.' }) => {
  const host = mockHost({ requests: { 'kaizen.estado': () => estado, 'kaizen.activar': () => activar } as never })
  return mount(panelModule, { host })
}
const texto = (p: TestPanel): string => JSON.stringify(p.tree())

test('la instruccion de importacion apunta al paquete del repo y no promete crear el bot sin el Owner', () => {
  assert.match(INSTRUCCION_IMPORTAR, /export-bot\/kaizen/)
  assert.match(INSTRUCCION_IMPORTAR, /Crear bot/)
  assert.match(INSTRUCCION_IMPORTAR, /No escribas nada hasta que yo apruebe/)
})

test('sin ciclo y sin vetos: lo dice, y la guia de importacion sale igual', async () => {
  panel = await montar({ ciclos: [], truncated: false, vetos: [] })
  const t = texto(panel)
  assert.match(t, /No hay ciclo Kaizen activado/)
  assert.match(t, /Sin vetos registrados/)
  assert.match(t, /Crear bot/)
  assert.match(t, /No se escribe nada hasta que apruebes el plan/)
})

test('con ciclo y con vetos: muestra nombre, estado, corridas y la tabla de vetos', async () => {
  panel = await montar({ ciclos: [CICLO], truncated: false, vetos: [VETO] })
  const t = texto(panel)
  assert.match(t, /Ciclo de Gobierno semanal/)
  assert.match(t, /activo/)
  assert.match(t, /2026-12-21 13:00 UTC/)
  assert.match(t, /nunca/)
  assert.deepEqual(panel.warnings, [])
  assert.match(t, /Forma vetada/)
  assert.match(t, /rm -rf/)
  assert.ok(!/Sin vetos registrados/.test(t))
})

test('el boton activa por el worker y refresca el estado', async () => {
  let activado = false
  const host = mockHost({
    requests: {
      'kaizen.estado': () => ({ ciclos: activado ? [CICLO] : [], truncated: false, vetos: [] }),
      'kaizen.activar': () => {
        activado = true
        return { mensaje: 'Ciclo creado y ACTIVO.' }
      }
    } as never
  })
  panel = await mount(panelModule, { host })
  assert.match(texto(panel), /No hay ciclo Kaizen activado/)
  await panel.press({ text: 'Activar ciclo semanal' })
  const t = texto(panel)
  assert.match(t, /Ciclo creado y ACTIVO/)
  assert.ok(!/No hay ciclo Kaizen activado/.test(t))
})

test('si el worker falla, el panel lo muestra y no finge estado', async () => {
  const host = mockHost({ requests: { 'kaizen.estado': () => { throw new Error('sin worker') } } as never })
  panel = await mount(panelModule, { host })
  assert.match(texto(panel), /No se pudo leer el estado/)
})

test('el boton Actualizar vuelve a leer el ciclo cuando cambia fuera del panel', async () => {
  let ciclos: unknown[] = []
  const host = mockHost({ requests: { 'kaizen.estado': () => ({ ciclos, truncated: false, vetos: [] }) } as never })
  panel = await mount(panelModule, { host })
  assert.match(texto(panel), /No hay ciclo Kaizen activado/)
  ciclos = [{ ...CICLO, enabled: false }]
  await panel.press({ text: 'Actualizar' })
  const t = texto(panel)
  assert.match(t, /desactivado/)
  assert.ok(!/No hay ciclo Kaizen activado/.test(t))
})
