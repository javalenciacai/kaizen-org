# Brief: <Título corto y accionable>

- **Item:** `<referencia-del-item-en-orca>`
- **Repositorio / Rama base:** `<nombre-repo>` · `<rama-base>` (`<sha40-base>`)
- **Riesgo:** `BAJO` | `MEDIO` | `ALTO` | `MUY ALTO` · **Carril:** `Vía Directa` | `Vía Completa` · **Rol:** `Worker Autor` | `Worker Revisor Cruzado` | `Worker Validador Ciego` | `<Especialista>` · **Harness:** `claude` | `codex`
- **Coordinación:** `<quien coordina>` — en `Vía Directa` (`BAJO`/`MEDIO`) abre el Item y lanza el worker el bot que recibe el encargo, `bot:Director General` incluido (sin handoff); en `Vía Completa` el Item llega por handoff a Subdirección con acuse ≤2 h hábiles. Revisión cruzada (`Vía Directa`): `<harness de otra familia>`, lanzada por `worker` | `coordinador`; veredicto íntegro en el PR.

## 1. Contexto (2–5 líneas)
<Problema o necesidad real y objetivo del encargo. Sin transcripciones de chat.>

## 2. Decisiones ya resueltas (no se vuelven a preguntar)
- <Decisión material ya tomada>
- <Otra decisión ya resuelta>

## 3. Preguntas agrupadas (máximo 3 grupos)
1. **Alcance:** <pregunta puntual>
2. **Evidencia:** <pregunta puntual>
3. **<Tema>:** <pregunta puntual>

## 4. Alcance
- **Dentro:** <entregable verificable>
- **Fuera:** <qué no se toca>

## 5. Referencias (`ruta:línea@sha`)
- `<ruta/relativa.ext>:L10-L45@<sha40>` — <motivo de la referencia>

## 6. Restricciones inviolables
- Solo el worktree hijo asignado; **worktree obligatorio**: nunca en el checkout canónico ni en la rama principal.
- Nada de `SOUL.md` reales ni de `CONSTITUCION.md`: si el encargo lo exigiera, detenerse y reportar el bloqueo.
- Frontera de seguridad: 0 secretos, 0 tokens, 0 UUIDs internos, 0 identificadores privados de sesión o despacho, 0 rutas absolutas privadas (usar rutas relativas o `<ORCA_HOME>` / `<PROJECTS_ROOT>`).
- Higiene: `UTF-8` sin BOM, saltos `LF`; código compatible con Python 3.8 en Windows y Linux.
- <Restricción específica del encargo>

## 7. Evidencias deterministas exigidas
- [ ] `<comando>` → exit `0`
- [ ] `<comando>` → exit `0`
- [ ] `git status --porcelain` vacío y `git rev-parse HEAD` = `<sha40>`

## 8. Criterio de cierre (`done-means`)
1. Entregables comprometidos en un commit limpio en la rama del worktree (nunca en la rama principal) y, en `Vía Directa`, PR abierto: el worker es su dueño hasta dejarlo listo (checks verdes, revisiones atendidas) y nunca lo integra.
2. Todas las evidencias en verde, con la salida real pegada.
3. Cierre con [plantillas/acta-entrega.md](acta-entrega.md) (o [plantillas/veredicto.md](veredicto.md) si actúas como juez) y micro-retrospectiva Kaizen (`sin_hallazgos` o 1–2 fricciones).
4. `worker_done` con `sha40`, rama, lista de archivos y salida de los checks.

Placement: local | windows-local — <motivo del entorno asignado>
