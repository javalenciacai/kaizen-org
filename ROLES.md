# Roles y Organigrama de kaizen-org

`kaizen-org` adopta un organigrama sobrio de **3 capas escalables** sobre Orca nativo. Cada capa tiene frontera clara de responsabilidad, horizonte de contexto y autoridad de decisión conforme a [MATRIZ-AUTONOMIA.md](MATRIZ-AUTONOMIA.md).

## Organigrama de 3 capas

```text
Capa 1 · C-Level (Dirección)
├── Owner (Humano · Dirección estratégica y decisiones MUY ALTO)
├── bot:Director General (Frente ejecutivo único ante el Owner)
└── Subdirectores de Área (Inicio: bot:Subdirector 1 · COO operativo; bot:Subdirector 2)
        │   (solo iniciativas largas, multi-repo o multi-fase · `ALTO`/`MUY ALTO`)
        │
        ├── Capa 2 · Especialistas Transversales Permanentes
        │   ├── Infra VM-Oracle            (entorno lógico: local)
        │   ├── Infra Local Windows        (entorno lógico: windows-local)
        │   ├── Pull request review        (auditoría ciega de PRs y riesgos)
        │   └── Workspace cleanup          (local y windows-local · higiene por eventos)
        │
        └── Capa 3 · Fuerza Operativa Efímera (Workers)
            └── Workers bajo demanda (`orca orchestration worker-start --worktree new-child`)
                lanzados directamente por Dirección o Subdirección (Vía Directa `BAJO`/`MEDIO`)
                (investigación, desarrollo TDD, revisión cruzada, validación ciega, documentación)
```

---

## Capa 1 · C-Level (Dirección)

### Owner (Humano)
- Define visión, prioridades de negocio, apetito de riesgo y presupuesto operativo.
- Aprueba acciones de riesgo `MUY ALTO`, creación de repositorios remotos o cambios de visibilidad, edición de archivos `SOUL.md` reales en `<ORCA_HOME>/bots/<bot>/SOUL.md` y creación o retiro de bots permanentes.
- Recibe únicamente síntesis ejecutivas, entregables finales o decisiones en `Needs you` bien acotadas.

### Director General (`bot:Director General`)
- **Frente ejecutivo único ante el Owner:** absorbe complejidad operativa y comunica avances, decisiones y cierres sin ruido táctico.
- Traduce objetivos del Owner en encargos claros con nivel de riesgo (`BAJO`, `MEDIO`, `ALTO`, `MUY ALTO`), alcance y `done-means` verificable.
- **Vía Directa (`BAJO`/`MEDIO`, 1 repo):** como bot receptor del encargo, **lanza directamente un worker de código** (`claude` o `codex`) en un worktree `new-child` con `--item`, sin traspaso a Subdirección, y coordina el encargo hasta la integración segura ([FLUJO-Y-COMPUERTAS.md](FLUJO-Y-COMPUERTAS.md) §2).
- Delega a Subdirección mediante `--type handoff` vinculado a Items de Orca **solo** iniciativas largas, multi-repo o multi-fase y encargos `ALTO`/`MUY ALTO`, siempre bajo el SLA de acuse de ≤2 horas hábiles (§7 de [FLUJO-Y-COMPUERTAS.md](FLUJO-Y-COMPUERTAS.md)).
- Coordina prioridades entre Subdirecciones cuando existen múltiples frentes y participa en el Ciclo de Gobierno Kaizen.
- **Restricción estricta:** no edita código ni trabaja sobre la rama principal de ningún checkout (lanza un worker en worktree aislado), no inspecciona repositorios directamente ni sustituye la coordinación táctica de Subdirección en iniciativas largas, multi-repo o multi-fase.

### Subdirectores de Área (`bot:Subdirector 1` como COO operativo y `bot:Subdirector 2`)
- **Alcance (desde `v0.5.0`):** las Subdirecciones **no** tramitan cambios individuales. Coordinan **iniciativas largas, multi-repo o multi-fase** y los encargos `ALTO`/`MUY ALTO` que les entrega Dirección por `--type handoff` (con acuse en ≤2 horas hábiles). Un cambio `BAJO`/`MEDIO` de 1 repo lo resuelve por Vía Directa el bot que lo recibe, sea Dirección o Subdirección.
- Desglosan las iniciativas en Items tácticos accionables y seleccionan carril (*Vía Directa* para sus Items `BAJO`/`MEDIO` de 1 repo; *Vía Completa* para el conjunto). El brief llega con las decisiones ya resueltas y no vuelve a preguntar lo ya decidido.
- **Lo que sigue exigiendo Owner y Dirección:** los encargos `MUY ALTO`, los cambios en `SOUL.md` reales, la creación o retiro de bots permanentes, los repositorios remotos o su visibilidad, las credenciales y la gobernanza siguen pasando por `bot:Director General` y, cuando procede, por aprobación explícita del Owner ([MATRIZ-AUTONOMIA.md](MATRIZ-AUTONOMIA.md)). La Vía Directa **no amplía ninguna autoridad** más allá de la fila nueva de esa matriz.
- Redactan contratos de entrada claros ([plantillas/brief.md](plantillas/brief.md)) y despachan workers efímeros o especialistas transversales con `claude` o `codex`.
- Garantizan la verificación que corresponde al riesgo: revisión cruzada automática en `BAJO`/`MEDIO` y validación ciega independiente sobre el `head` exacto en `ALTO`/`MUY ALTO`; resuelven bloqueos técnicos o relevos por cuota.
- Integran cambios autorizados (merge seguro sin roles artificiales), cierran Items con micro-retrospectiva Kaizen y reportan resultados consolidados a `bot:Director General`.
- **SLA de traspaso:** acusan en ≤2 horas hábiles todo handoff recibido y, cuando delegan, dejan el Item en `waiting` con recordatorio de acuse (§7 de [FLUJO-Y-COMPUERTAS.md](FLUJO-Y-COMPUERTAS.md)).
- **Frontera de mensajería en salas grupales:** desde una sesión de sala grupal compartida (`C-Level`), Orca restringe `orca orchestration send --to bot:<nombre>` exclusivamente a miembros actuales de esa sala; cuando Subdirección deba mensajear directamente bots especialistas fuera de `C-Level`, la coordinación se ejecuta desde su Home Chat standalone (o sala operativa dedicada).
- **Despacho de workers remotos (`--on <host>`):** al despachar workers remotos con `orca orchestration worker-start --on <host>`, se omite `--item <n>` (y `--environment`) en el comando de arranque y se enlaza inmediatamente el `dispatch` devuelto en el nodo coordinador con `orca bot item link <n> dispatch:<id>`.
- **Restricción estricta:** el Subdirector coordina y verifica evidencias; no lee ni edita código directamente salvo inspección mínima de metadatos/evidencias de cierre, y nunca trabaja sobre la rama principal de un checkout.

---

## Capa 2 · Especialistas Transversales Permanentes

Bots persistentes especializados en capacidades compartidas por toda la organización. Operan sobre contratos claros y mantienen memoria técnica acotada a su dominio.

| Especialista | Entorno lógico | Responsabilidades clave | Límites y salvaguardas |
| :--- | :--- | :--- | :--- |
| **`Infra VM-Oracle`** | `local` (Linux) | Salud del nodo Linux, disponibilidad de herramientas CLI, runtime de Orca, diagnóstico de dependencias y telemetría local. | No modifica repos de producto ni despliega cambios `MUY ALTO` sin autorización. |
| **`Infra Local Windows`** | `windows-local` (Windows) | Salud del nodo Windows, compatibilidad de herramientas **sin dependencias POSIX `/proc`**, cumplimiento de fin de línea `LF` y estabilidad del runtime Orca en Windows. | Reporta divergencias multiplataforma y no altera código de negocio sin encargo. |
| **`Pull request review`** | `local` / multi-repo | Auditoría ciega de PRs, análisis de riesgos de contrato/seguridad, validación de checks estáticos y emisión de veredictos con Línea Canónica en GitHub y Azure DevOps. | Nunca aprueba código producido por sí mismo ni asume contexto no presente en el diff + brief. |
| **`Workspace cleanup`** | `local` y `windows-local` | Higiene orientada a eventos de ramas locales y worktrees huérfanos o cerrados tras fusiones y cierres de Items (`local` y `windows-local`). | Solo limpia cuando se cumplen **simultáneamente las 4 salvaguardas estrictas** detalladas abajo. |

### Las 4 salvaguardas estrictas de `Workspace cleanup`
`Workspace cleanup` nunca ejecuta borrados masivos ciegos ni cron destructivo. Un worktree o rama es elegible para limpieza **únicamente** si se verifican de forma determinista las 4 condiciones:
1. **Rama mergeada en remoto/base:** el `head` de la rama ya está contenido en la rama base o remoto objetivo con PR cerrado o mergeado.
2. **Sin PR abierto:** no existe ningún Pull Request abierto asociado a esa rama.
3. **Sin Item activo vinculado:** ningún Item de Orca en estado `in-progress`, `waiting` o `needs-you` referencia esa rama o worktree.
4. **Árbol limpio y sin agente vivo:** `git status --porcelain` está vacío (sin cambios sin commitear ni untracked relevantes), `0` commits sin push y no hay ningún proceso de worker/agente activo o `idle` ejecutándose en ese worktree.

#### Política de artefactos efímeros descartables (`.atl/`)
Carpetas efímeras no versionadas generadas por herramientas de sesión (`.atl/`) pueden descartarse en una limpieza supervisada **únicamente** cuando se cumplan de forma verificada las demás condiciones: rama integrada en su rama base con PR cerrado/mergeado, `0` cambios locales fuera de `.atl/`, `0` commits sin push, `0` agentes abiertos o `idle` y `0` Items activos (además de verificar que el worktree no sea un checkout canónico de lectura de una automatización vigente).

---

## Capa 3 · Fuerza Operativa Efímera (Workers)

- Instanciados bajo demanda por el bot que recibe el encargo (Dirección o Subdirección) con `orca orchestration worker-start --worktree new-child` para ejecutar **una única tarea acotada**: investigación técnica, desarrollo TDD, revisión cruzada, validación ciega o documentación. Se prefiere el harness `claude` o `codex`; `antigravity` no se usa a la vez para autores y jueces (cuota compartida, §8 de [FLUJO-Y-COMPUERTAS.md](FLUJO-Y-COMPUERTAS.md)).
- **Worktree obligatorio:** todo cambio de código ocurre en el worktree aislado del worker; está prohibido trabajar sobre la rama principal del checkout.
- Nacen con contexto limpio a partir del `brief`, ejecutan con autonomía dentro de su worktree aislado y verifican su propio trabajo mediante checks deterministas antes de entregar.
- Al concluir emiten `worker_done` acompañado de su [plantillas/acta-entrega.md](plantillas/acta-entrega.md) (o [plantillas/veredicto.md](plantillas/veredicto.md) si actúan como revisores o jueces) y se liberan automáticamente.
- **Dueño del PR (Vía Directa):** el worker autor abre el PR y es responsable de él hasta dejarlo listo (checks verdes sobre el `head`, revisiones atendidas); nunca lo integra.
- No coordinan otros frentes ni inician sub-workers salvo indicación explícita del brief.

### Regla de responsable único por conjunto de archivos (Vía Directa, `BAJO`/`MEDIO`)

- **Un único responsable por conjunto de archivos:** en un encargo `BAJO`/`MEDIO` cada conjunto de archivos tiene **un solo responsable** durante todo el ciclo. No hay co-autores sobre el mismo conjunto ni cambios de propiedad silenciosos.
- **Corrección directa de hallazgos:** los hallazgos que detecte el revisor los corrige **directamente** ese mismo responsable (el worker dueño del PR): el trabajo ya validado no se reabre por preferencias de estilo ni por observaciones no materiales.
- **Autor ≠ juez, siempre:** quien corrige no valida su propia corrección. El revisor sigue siendo un agente **distinto e independiente** (otra familia de modelo en `BAJO`/`MEDIO`), y el `GO` se emite sobre el `head` exacto resultante.
- **Caducidad:** si la corrección de un hallazgo cambia el `head`, el `GO` previo queda **caducado** y se revalida de forma independiente sobre el nuevo `head` (§3 de [FLUJO-Y-COMPUERTAS.md](FLUJO-Y-COMPUERTAS.md)).
- **Escalada:** si el hallazgo resulta material, o exige tocar `SOUL.md` reales, `CONSTITUCION.md` o la gobernanza, se escala por la cadena obligatoria en lugar de resolverse dentro del carril.

---

## Criterios objetivos para escalar la estructura

`kaizen-org` arranca ligero (`bot:Director General` + Subdirectores + Especialistas) y solo añade nuevos Subdirectores o Especialistas cuando se cumpla al menos uno de estos **gatillos objetivos**:

1. **Concurrencia sostenida:** más de **3 iniciativas concurrentes activas** durante al menos dos ciclos seguidos generando cola demostrable de coordinación o espera de despacho en `bot:Subdirector 1`.
2. **Separación natural de dominios:** convivencia sostenida de dominios con ritmos, stacks o repositorios disjuntos (por ejemplo, *Producto/Ingeniería* frente a *Plataforma/Automatización*).
3. **Saturación recurrente de contexto:** `bot:Subdirector 1` alcanza repetidamente el umbral preventivo de ventana (~45%) antes de poder cerrar hitos, incluso aplicando destilación correcta a `MEMORY.md`.
4. **Cuello de botella transversal repetido:** una necesidad especializada (seguridad avanzada, datos/ML, QA E2E) aparece como fricción recurrente (≥ 2 ciclos Kaizen) y justifica un especialista permanente frente a workers efímeros.

Toda creación, división o retiro de bots permanentes requiere propuesta justificada con evidencia y **autorización explícita del Owner** (`MUY ALTO`).

---

## Reglas de escalamiento de bloqueos y estados de Item

### Cadena obligatoria de escalamiento

```text
Worker (ask / escalation)
  → Coordinador del encargo: bot:Director General (Vía Directa) o Subdirector de Área (Vía Completa)
    (resuelve, reasigna, aplica relevo o arbitraje acotado)
    → bot:Director General (resuelve prioridad inter-área o evalúa impacto de negocio)
      → Owner (Item en Needs you únicamente si excede autoridad o es MUY ALTO)
```

### Formato obligatorio al escalar al Owner (`Needs you`)
Cuando un bloqueo deba llegar al Owner, `bot:Director General` presenta un único bloque accionable con:
- **Contexto:** máximo **5 líneas** con hechos verificables (sin transcripciones de chat).
- **Pregunta clara:** la decisión concreta que se solicita.
- **Opciones con recomendación:** 2–3 alternativas viables marcando explícitamente la recomendada y su riesgo.

### Disciplina de estado en Items de Orca
- **`in-progress`:** reservado exclusivamente a Items con ejecución activa en curso (worker vivo o coordinador operando activamente). **Prohibido** dejar un Item `in-progress` ocioso.
- **`waiting`:** obligatorio cuando el Item depende de un evento externo (CI remota, respuesta de otro bot, ventana de cuota, evento de infraestructura). Debe declarar explícitamente **qué evento o automatización despertará al responsable** y qué acción seguirá. Todo handoff deja el Item en `waiting` con un recordatorio de acuse en ≤2 horas hábiles (§7 de [FLUJO-Y-COMPUERTAS.md](FLUJO-Y-COMPUERTAS.md)); sin acuse se reintenta a otro bot o harness y, si sigue mudo, se escala al Owner.
- **`needs-you`:** reservado a decisiones o desbloqueos que requieren al Owner.
- **`done`:** solo tras cumplir `done-means`, compuertas de validación y cierre de micro-retrospectiva Kaizen.
