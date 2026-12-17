# Brief: <Título corto y accionable>

- **Item:** `<referencia-del-item-en-orca>`
- **Repositorio / Rama base:** `<nombre-repo>` · `<rama-base>` (`<sha40-base>`)
- **Riesgo:** `BAJO` | `MEDIO` | `ALTO` | `MUY ALTO` · **Carril:** `Vía Directa` | `Vía Completa` · **Rol:** `Worker Autor` | `Worker Validador Ciego` | `<Especialista>`
- **Coordinación:** `<quien coordina>` — en `Vía Directa` (`BAJO`/`MEDIO`) quien recibe el encargo lanza el worker, que es dueño del PR (sin handoff); en `Vía Completa` el Item llega por handoff con acuse ≤2 h hábiles.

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
- Antes de escribir un límite, pregunta «¿En qué unidad cuenta esto?» y exprésalo en la unidad natural del cambio. Una entrada de `CHANGELOG.md` partida en dos líneas cuenta como «una entrada», no como «dos líneas».
- **Dentro:** <entregable verificable; si toca lógica o datos, listar rutas/capas que atraviesa el dato>
- **Fuera:** <qué no se toca>

## 5. Referencias verificables (`ruta:línea@sha`)
- `<ruta/relativa.ext>:L10-L45@<sha40>` — <motivo de la referencia>

## 6. Restricciones inviolables
- Solo el worktree hijo asignado (obligatorio); nunca en el checkout canónico ni en la rama principal.
- Nada de `SOUL.md` reales ni de `CONSTITUCION.md`: si el encargo lo exigiera, detenerse y reportar el bloqueo.
- Frontera de seguridad (archivos, commits y cuerpo del PR): 0 secretos, 0 tokens, 0 UUIDs internos, 0 identificadores privados, 0 rutas absolutas privadas y 0 correos personales (usar `<ORCA_HOME>` / `<PROJECTS_ROOT>`).
- Higiene: `UTF-8` sin BOM, saltos `LF`; código compatible con Python 3.8 en Windows y Linux. Usar comandos directos en sandbox compatibles con auto-approve por prefijo y borrar los temporales propios (`trap`) también al salir por error, antes de `worker_done`. Las automatizaciones periódicas corren en modo no interactivo o terminan su propio proceso al concluir.
- Cero comandos destructivos o con prompt interactivo (`rm -rf`, `git reset --hard`, `git checkout --`, `Remove-Item -Recurse`, `push --force`); si la base avanza, reconciliar por unión (nunca `-X ours` ni `-X theirs`).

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
