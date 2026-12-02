# Brief: <Título corto y accionable>

- **Item:** `<referencia-del-item-en-orca>`
- **Repositorio / Rama base:** `<nombre-repo>` · `<rama-base>` (`<sha40-base>`)
- **Riesgo:** `BAJO` | `MEDIO` | `ALTO` | `MUY ALTO` · **Carril:** `Vía Ligera` | `Vía Completa` · **Rol:** `Worker Autor` | `Worker Validador Ciego` | `<Especialista>`
- **Coordinación:** `<quien coordina>` — en `Vía Ligera` `MEDIO` abre el Item directamente el Subdirector responsable (sin tramo rutinario de handoffs); en `Vía Completa` el Item llega por handoff de `bot:Director General` a Subdirección.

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

## 5. Referencias verificables (`ruta:línea@sha`)
- `<ruta/relativa.ext>:L10-L45@<sha40>` — <motivo de la referencia>

## 6. Restricciones inviolables
- Solo el worktree hijo asignado; nunca en el checkout canónico ni en `main`.
- Nada de `SOUL.md` reales ni de `CONSTITUCION.md`: si el encargo lo exigiera, detenerse y reportar el bloqueo.
- Frontera de seguridad: 0 secretos, 0 tokens, 0 UUIDs internos, 0 identificadores privados de sesión o despacho, 0 rutas absolutas privadas (usar rutas relativas o `<ORCA_HOME>` / `<PROJECTS_ROOT>`).
- Higiene: `UTF-8` sin BOM, saltos `LF`; código compatible con Python 3.8 en Windows y Linux.
- <Restricción específica del encargo>

## 7. Evidencias deterministas exigidas
- [ ] `<comando>` → exit `0`
- [ ] `<comando>` → exit `0`
- [ ] `git status --porcelain` vacío y `git rev-parse HEAD` = `<sha40>`

## 8. Criterio de cierre (`done-means`)
1. Entregables comprometidos en un commit limpio en la rama del worktree (nunca en `main`).
2. Todas las evidencias en verde, con la salida real pegada.
3. Cierre con [plantillas/acta-entrega.md](acta-entrega.md) (o [plantillas/veredicto.md](veredicto.md) si actúas como juez) y micro-retrospectiva Kaizen (`sin_hallazgos` o 1–2 fricciones).
4. `worker_done` con `sha40`, rama, lista de archivos y salida de los checks.

Placement: local | windows-local — <motivo del entorno asignado>
