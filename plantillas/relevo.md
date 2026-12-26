# Acta de Relevo: <Título del encargo>

- **Item:** `<referencia-del-item>`
- **Nivel de riesgo:** `BAJO` | `MEDIO` | `ALTO` | `MUY ALTO`
- **Motivo del relevo:** `agotamiento_de_cuota` | `interrupcion_entorno` | `cambio_de_nodo` | `reasignacion`
- **Rol saliente:** `<identidad/familia>`
- **Entorno lógico:** `local` | `windows-local`

## 1. Estado limpio en Git

- **Repositorio:** `<nombre-repo>`
- **Rama:** `<nombre-rama-worktree>`
- **Head actual (`sha40`):** `<sha40-completo>`
- **Árbol limpio (`git status --porcelain` vacío):** `sí` | `no` *(si es `no`, detallar qué quedó sin commitear y por qué)*

## 2. Qué quedó verificado (no repetir)

- [x] `<Hito o archivo verificado 1>` — Evidencia: `<comando o ruta:línea@sha>`
- [x] `<Hito o archivo verificado 2>` — Evidencia: `<comando o ruta:línea@sha>`

## 3. Qué falta exactamente para `done-means`

1. `<Paso pendiente 1, acotado y verificable>`
2. `<Paso pendiente 2, acotado y verificable>`
3. Ejecutar verificación determinista final y emitir [plantillas/acta-entrega.md](acta-entrega.md).

## 4. Comandos para retomar de inmediato

```bash
git checkout <nombre-rama-worktree>
git rev-parse HEAD   # Debe coincidir con <sha40-completo>
<comando-de-verificacion-o-prueba-actual>
```

## 5. Verificación de acuse y de conversación

- [ ] Si hay una pregunta abierta de otro bot, envié el `reply` explícito y factual (actualizar el Item no cuenta como respuesta).
- [ ] Si el relevo corresponde a una automatización periódica, confirmé que usa una conversación dedicada y que su última corrida dejó el resultado publicado.
- [ ] Si una automatización periódica semanal o de mayor intervalo falló por límite de uso o `dispatch_failed`, dejé una recuperación puntual (`--once`) o la escalé en el ciclo diario / `Needs you` sin esperar al siguiente ciclo largo.
- [ ] Si la automatización usa chat compartido (`runsIn: chat`), comprobé que su harness coincide con el efectivo del chat destino (o la migré a `runsIn: new`).
- [ ] Si la automatización es diaria y crítica, comprobé que sus corridas `dispatch_failed` se auditan desde fuera de ella (ciclo supervisor o diario), que los fallos consecutivos quedan registrados y que hay plan de relevo o escalonado si comparte harness con otras.
- [ ] Si la automatización es global de mantenimiento, comprobé que corre en una carpeta neutra (no en el worktree de una rama ajena) y que cierra su propio terminal tras emitir su salida.
- [ ] Si el relevo se debe a un corte de cuota con marca de recuperación conocida, registré la ventana compartida de la familia saliente (`cooldown_until`: `<marca-temporal>` | `sin marca conocida`) y agrupé los encargos no bloqueantes para reanudarlos al abrirse (§7 punto 17 de [FLUJO-Y-COMPUERTAS.md](../FLUJO-Y-COMPUERTAS.md)).

## 6. Regla de independencia en validación

Al reasignar el relevo, la regla *"quien produce no valida"* se evalúa sobre la identidad del autor activo del entregable actual, sin imponer bloqueos históricos innecesarios.
