# Roles y Organigrama de kaizen-org

`kaizen-org` adopta un organigrama sobrio de **3 capas escalables** sobre Orca nativo. Desde `v0.5.0` la ejecución de cambios individuales `BAJO`/`MEDIO` es **directa** (Vía Directa): la cadena Owner → Dirección → Subdirección → worker queda reservada a iniciativas largas, multi-repo o multi-fase y a riesgo `ALTO`/`MUY ALTO`. Cada capa tiene frontera clara de responsabilidad, horizonte de contexto y autoridad de decisión conforme a [MATRIZ-AUTONOMIA.md](MATRIZ-AUTONOMIA.md).

## Organigrama de 3 capas

```text
Capa 1 · C-Level (Dirección)
├── Owner (Humano · Dirección estratégica y decisiones MUY ALTO)
├── bot:Director General (Frente ejecutivo único ante el Owner)
└── Subdirectores de Área (bot:Subdirector 1 · COO operativo · bot:Subdirector 2: perfil propuesto, pendiente de aprobación Bloque C · solo iniciativas largas / multi-repo / multi-fase)
        │
        ├── Capa 2 · Especialistas Transversales Permanentes
        │   ├── Infra VM-Oracle            (entorno lógico: local)
        │   ├── Infra Local Windows        (entorno lógico: windows-local)
        │   ├── Pull request review        (auditoría ciega de PRs y riesgos)
        │   └── Workspace cleanup          (local y windows-local · higiene por eventos)
        │
        └── Capa 3 · Fuerza Operativa Efímera (Workers)
            └── Workers bajo demanda (`orca orchestration worker-start --worktree new-child`)
                (investigación, desarrollo TDD, validación ciega, documentación)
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
- **Vía Directa (`BAJO` y `MEDIO`):** lanza directamente un worker (`claude` o `codex`) en un worktree `new-child` del repositorio con `--item <n>`, sin traspaso a Subdirección. El worker es dueño del PR hasta dejarlo listo; el Director **autoriza el merge** (`gh pr merge --match-head-commit <sha40>`) tras checks verdes y revisión automática de otra familia.
- **Promoción automática desde Vía Directa:** cualquier encargo en Vía Directa que (a) requiere una migración mayor de dependencias con adaptación de código, (b) cambia la configuración de runtime entre varios destinos de despliegue o (c) acumula `>= 2` rondas `NO-GO` se promueve a `ALTO` con Subdirección ([FLUJO-Y-COMPUERTAS.md](FLUJO-Y-COMPUERTAS.md) §2). No crea roles nuevos: reparte la carga hacia la capa que ya valida `ALTO`.
- Delega a Subdirección mediante `--type handoff` vinculado a Items de Orca **solo** iniciativas largas, multi-repo o multi-fase, y encargos `ALTO`/`MUY ALTO`. Todo handoff exige acuse en ≤2 h hábiles y espera/recordatorio de Orca (§7 de [FLUJO-Y-COMPUERTAS.md](FLUJO-Y-COMPUERTAS.md)).
- Coordina prioridades entre Subdirecciones cuando existen múltiples frentes y participa en el Ciclo de Gobierno Kaizen.
- **Restricción estricta:** no edita código ni trabaja sobre la rama principal de ningún checkout; lanza workers y no los sustituye. En iniciativas largas no sustituye la coordinación táctica de Subdirección.

### Subdirectores de Área (`bot:Subdirector 1` como COO operativo; `bot:Subdirector 2` con perfil propuesto pendiente de aprobación del Owner, Bloque C)
- **Alcance desde `v0.5.0`:** las Subdirecciones coordinan **solo iniciativas largas, multi-repo o multi-fase** (y encargos `ALTO`/`MUY ALTO`), no cambios individuales `BAJO`/`MEDIO`, que se ejecutan por Vía Directa. Si un Subdirector recibe directamente un encargo `BAJO`/`MEDIO` individual, también lo ejecuta por Vía Directa.
- Desglosan encargos de Dirección en Items tácticos accionables (cada entrega individual puede seguir la Vía Directa) y seleccionan carril (*Vía Directa* o *Vía Completa*).
- **Vía Directa:** en un encargo `BAJO`/`MEDIO` acotado (1 repo, sin cambios destructivos) quien recibe el encargo **crea el Item y redacta el `brief` con las decisiones ya resueltas directamente**, sin el tramo Owner → DG → clasificación → handoff → Subdirección (secuencia de 4 pasos del §2 de [FLUJO-Y-COMPUERTAS.md](FLUJO-Y-COMPUERTAS.md)). El brief no vuelve a preguntar lo ya decidido.
- **Promoción desde Vía Directa:** reciben los encargos de Vía Directa promovidos a `ALTO` por (a) migración mayor de dependencias con adaptación de código, (b) cambio de configuración de runtime entre varios destinos de despliegue o (c) `>= 2` rondas `NO-GO`, y dirigen el corte de bucle por misma clase de defecto antes de autorizar otra ronda.
- **Lo que sigue exigiendo Owner y Dirección:** los encargos `MUY ALTO`, los cambios en `SOUL.md` reales, la creación o retiro de bots permanentes, los repositorios remotos o su visibilidad, las credenciales y la gobernanza siguen pasando por `bot:Director General` y, cuando procede, por aprobación explícita del Owner ([MATRIZ-AUTONOMIA.md](MATRIZ-AUTONOMIA.md)). La simplificación del carril `MEDIO` **no amplía ninguna autoridad**.
- Redactan contratos de entrada claros ([plantillas/brief.md](plantillas/brief.md)) y despachan workers efímeros o especialistas transversales.
- Garantizan la compuerta *"quien produce no valida"*, orquestan la **validación ciega independiente de `ALTO`/`MUY ALTO`** sobre el `head` exacto y resuelven bloqueos técnicos o relevos por cuota.
- Integran cambios `ALTO` autorizados (merge seguro sin roles artificiales; en `BAJO`/`MEDIO` el merge lo autoriza `bot:Director General`), cierran Items con micro-retrospectiva Kaizen y reportan resultados consolidados a `bot:Director General`.
- **Frontera de mensajería en salas grupales:** desde una sesión de sala grupal compartida (`C-Level`), Orca restringe `orca orchestration send --to bot:<nombre>` exclusivamente a miembros actuales de esa sala; cuando Subdirección deba mensajear directamente bots especialistas fuera de `C-Level`, la coordinación se ejecuta desde su Home Chat standalone (o sala operativa dedicada).
- **Despacho de workers remotos (`--on <host>`):** al despachar workers remotos con `orca orchestration worker-start --on <host>`, se omite `--item <n>` (y `--environment`) en el comando de arranque y se enlaza inmediatamente el `dispatch` devuelto en el nodo coordinador con `orca bot item link <n> dispatch:<id>`.
- **Balance de coordinación paralela:** si un coordinador acumula una carga alta simultánea (por ejemplo, al menos 10 worktrees activos en paralelo o escalaciones repetidas de workers detenidos sin reportar) y una Subdirección par está ociosa con cuota disponible, los frentes nuevos se delegan a esa Subdirección antes de abrir más hilos en el mismo coordinador. La delegación no amplía autoridad alguna. Detalle operativo en [FLUJO-Y-COMPUERTAS.md](FLUJO-Y-COMPUERTAS.md) §6. Rige aparte la norma de **un solo PR abierto por repositorio** ([FLUJO-Y-COMPUERTAS.md](FLUJO-Y-COMPUERTAS.md) §6): con un PR abierto no se abre otro, aunque haya una Subdirección ociosa.
- **Restricción estricta:** el Subdirector coordina y verifica evidencias; no lee ni edita código directamente salvo inspección mínima de metadatos/evidencias de cierre.

---

## Capa 2 · Especialistas Transversales Permanentes

Bots persistentes especializados en capacidades compartidas por toda la organización. Operan sobre contratos claros y mantienen memoria técnica acotada a su dominio.

| Especialista | Entorno lógico | Responsabilidades clave | Límites y salvaguardas |
| :--- | :--- | :--- | :--- |
| **`Infra VM-Oracle`** | `local` (Linux) | Salud del nodo Linux, disponibilidad de herramientas CLI, runtime de Orca, diagnóstico de dependencias y telemetría local. | No modifica repos de producto ni despliega cambios `MUY ALTO` sin autorización. |
| **`Infra Local Windows`** | `windows-local` (Windows) | Salud del nodo Windows, compatibilidad de herramientas **sin dependencias POSIX `/proc`**, cumplimiento de fin de línea `LF` y estabilidad del runtime Orca en Windows. | Reporta divergencias multiplataforma y no altera código de negocio sin encargo. |
| **`Pull request review`** | `local` / multi-repo | Auditoría ciega de PRs `ALTO`/`MUY ALTO` y revisión automática de otra familia en `BAJO`/`MEDIO` (cuando se le asigna), análisis de riesgos de contrato/seguridad, validación de checks estáticos y emisión de veredictos con Línea Canónica en GitHub y Azure DevOps. | Nunca aprueba código producido por sí mismo ni asume contexto no presente en el diff + brief. |
| **`Workspace cleanup`** | `local` y `windows-local` | Higiene orientada a eventos de ramas locales y worktrees huérfanos o cerrados tras fusiones y cierres de Items (`local` y `windows-local`). | Solo limpia cuando se cumplen **simultáneamente las 4 salvaguardas estrictas** detalladas abajo. |

#### Coordinación entre roles que operan automatizaciones e infraestructura
Cuando `Infra VM-Oracle`, `Infra Local Windows`, `Workspace cleanup` u otro rol modifican en secuencia el mismo script operativo compartido, rige la disciplina de **escritor único y diff mínimo** de [FLUJO-Y-COMPUERTAS.md](FLUJO-Y-COMPUERTAS.md) §6: un solo escritor por traspaso, relectura del archivo vivo antes de editar y re-ejecución de las invariantes activas antes de cerrar. La conciliación de worktrees en tres fuentes (mismo §6) es de solo lectura y `Workspace cleanup` solo elimina bajo las 4 salvaguardas.

### Las 4 salvaguardas estrictas de `Workspace cleanup`
Al integrarse o cerrarse el PR, el worktree efímero es elegible para limpieza inmediata por evento si cumple simultáneamente las cuatro salvaguardas. No se exige esperar 30 días. El cierre del PR por sí solo no acredita la integración de la rama.

`Workspace cleanup` nunca ejecuta borrados masivos ciegos ni cron destructivo. Un worktree o rama es elegible para limpieza **únicamente** si se verifican de forma determinista las 4 condiciones:
1. **Rama mergeada en remoto/base:** el `head` de la rama ya está contenido en la rama base o remoto objetivo con PR cerrado o mergeado. Para worktrees efímeros de solo lectura (jueces o auditoría) en ramas desechables sin commits propios, basta verificar que `git rev-list --count <base>..HEAD` devuelve `0`. Si también se cumplen las salvaguardas 2, 3 y 4, la limpieza es inmediata, sin esperar integración ni 30 días.
2. **Sin PR abierto:** no existe ningún Pull Request abierto asociado a esa rama. Un worktree efímero de solo lectura en `HEAD` desligado con `git rev-list --count <base>..HEAD` igual a `0` no tiene rama propia, por lo que los PRs abiertos de otras ramas del repositorio no lo retienen (siempre que cumpla las salvaguardas 1, 3 y 4).
3. **Sin Item activo vinculado:** ningún Item de Orca en estado `in-progress`, `waiting` o `needs-you` referencia esa rama o worktree.
4. **Árbol limpio y sin agente vivo:** `git status --porcelain` está vacío (sin cambios sin commitear ni untracked relevantes), `0` commits sin push y no hay ningún proceso de worker/agente activo o `idle` ejecutándose en ese worktree.

#### Política de artefactos efímeros descartables (`.atl/`)
Carpetas efímeras no versionadas generadas por herramientas de sesión (`.atl/`) pueden descartarse en una limpieza supervisada **únicamente** cuando se cumplan de forma verificada las demás condiciones: rama integrada en su rama base con PR cerrado/mergeado, `0` cambios locales fuera de `.atl/`, `0` commits sin push, `0` agentes abiertos o `idle` y `0` Items activos (además de verificar que el worktree no sea un checkout canónico de lectura de una automatización vigente).

---

## Capa 3 · Fuerza Operativa Efímera (Workers)

- Instanciados bajo demanda por quien recibe el encargo (Director General, Subdirección) con `orca orchestration worker-start --worktree new-child --item <n>` (harness preferido: `claude` o `codex`; `antigravity` nunca como autor y juez de la misma entrega, §8 de [FLUJO-Y-COMPUERTAS.md](FLUJO-Y-COMPUERTAS.md)) para ejecutar **una única tarea acotada**: investigación técnica, desarrollo TDD, validación ciega o documentación.
- Usan siempre engram y codebase: indexan su worktree con `index_repository` al empezar, recuperan contexto con `mem_context`, consultan el grafo (`search_graph`, `trace_path`) antes de explorar con `grep`, guardan con `mem_save`, y el `worker_done` lleva una línea de evidencia de uso. Sin código o sin contexto aplicable, anotan **no aplica con motivo** por herramienta; si un MCP no está disponible, lo declaran con el motivo ([FLUJO-Y-COMPUERTAS.md](FLUJO-Y-COMPUERTAS.md) §6).
- **Nombres de tests (autor y validador ciego):** los tests que escribe o toca el autor se nombran por la funcionalidad que prueban o, si prueban algo técnico o un atributo de calidad (seguridad, privacidad, rendimiento, robustez, accesibilidad u otro), por ese aspecto; nunca por número, orden, ronda de revisión ni por el nombre de la función interna. El validador ciego revisa los nombres de los tests del diff como parte de su veredicto: un nombre numerado, ordinal, de ronda o de función interna, o un título cuyo conteo o alcance no coincide con lo que el cuerpo prueba (por ejemplo, «los cuatro nombres» sobre un test que comprueba cinco), es un hallazgo del veredicto. Corregirlo cuesta un renombrado; no cambia riesgo, umbrales ni autonomía ([plantillas/brief.md](plantillas/brief.md) §6).
- Antes de emitir `worker_done`, cierran sus terminales auxiliares y eliminan los temporales y clones desechables que crearon.
- Nacen con contexto limpio a partir del `brief`, ejecutan con autonomía dentro de su worktree aislado y verifican su propio trabajo mediante checks deterministas antes de entregar.
- Al concluir emiten `worker_done` acompañado de su [plantillas/acta-entrega.md](plantillas/acta-entrega.md) (o [plantillas/veredicto.md](plantillas/veredicto.md) si actúan como jueces ciegos) y se liberan automáticamente al emitir `worker_done` (salvo que el brief los mantenga en `waiting` hasta la autorización del merge).
- En Vía Directa el worker autor **es dueño del PR hasta dejarlo listo** (checks verdes, revisiones atendidas, sin pedidos pendientes).
- **Worktree obligatorio:** todo cambio de código ocurre en su worktree aislado; está prohibido trabajar sobre la rama principal del checkout.
- No coordinan otros frentes ni inician sub-workers salvo indicación explícita del brief.

### Regla de responsable único por conjunto de archivos (Vía Directa)

- **Un único responsable por conjunto de archivos:** en un encargo `BAJO`/`MEDIO` cada conjunto de archivos tiene **un solo responsable** (el worker dueño del PR) durante todo el ciclo. No hay co-autores sobre el mismo conjunto ni cambios de propiedad silenciosos.
- **Corrección directa de hallazgos menores:** los hallazgos menores que detecte el revisor los corrige **directamente** ese mismo responsable, sin rebote al autor: el trabajo ya validado no se reabre por preferencias de estilo ni por observaciones no materiales.
- **Autor ≠ juez, siempre:** quien corrige no valida su propia corrección. El revisor sigue siendo un agente **distinto e independiente** (otra familia de modelo), y el `GO` se emite sobre el `head` exacto resultante.
- **Caducidad:** si la corrección de un hallazgo cambia el `head`, el `GO` previo queda **caducado** y se revalida de forma independiente sobre el nuevo `head` (§3 de [FLUJO-Y-COMPUERTAS.md](FLUJO-Y-COMPUERTAS.md)).
- **Escalada:** si el hallazgo resulta material, o exige tocar `SOUL.md` reales, `CONSTITUCION.md` o la gobernanza, se escala por la cadena obligatoria en lugar de resolverse dentro del carril.

---

## Criterios objetivos para escalar la estructura

`kaizen-org` arranca ligero (`bot:Director General` + `bot:Subdirector 1` + Especialistas; el perfil de `bot:Subdirector 2` está propuesto y pendiente de aprobación Bloque C) y solo añade nuevos Subdirectores o Especialistas cuando se cumpla al menos uno de estos **gatillos objetivos**:

1. **Concurrencia sostenida:** más de **3 iniciativas largas concurrentes activas** (los cambios individuales por Vía Directa no cuentan) durante al menos dos ciclos seguidos generando cola demostrable de coordinación o espera de despacho en `bot:Subdirector 1`.
2. **Separación natural de dominios:** convivencia sostenida de dominios con ritmos, stacks o repositorios disjuntos (por ejemplo, *Producto/Ingeniería* frente a *Plataforma/Automatización*).
3. **Saturación recurrente de contexto:** `bot:Subdirector 1` alcanza repetidamente el umbral preventivo de ventana (~45%) antes de poder cerrar hitos, incluso aplicando destilación correcta a `MEMORY.md`.
4. **Cuello de botella transversal repetido:** una necesidad especializada (seguridad avanzada, datos/ML, QA E2E) aparece como fricción recurrente (≥ 2 ciclos Kaizen) y justifica un especialista permanente frente a workers efímeros.

Toda creación, división o retiro de bots permanentes requiere propuesta justificada con evidencia y **autorización explícita del Owner** (`MUY ALTO`).

---

## Reglas de escalamiento de bloqueos y estados de Item

### Cadena obligatoria de escalamiento

En Vía Directa el worker escala directamente a quien lo lanzó (normalmente `bot:Director General`); la cadena completa aplica a iniciativas con Subdirección.

```text
Worker (ask / escalation)
  → Subdirector de Área (resuelve, reasigna, aplica relevo o arbitraje acotado)
    → bot:Director General (resuelve prioridad inter-área o evalúa impacto de negocio)
      → Owner (Item en Needs you únicamente si excede autoridad o es MUY ALTO)
```

### Formato obligatorio al escalar al Owner (`Needs you`)
Cuando un bloqueo deba llegar al Owner, `bot:Director General` presenta un único bloque accionable con:
- **Contexto:** máximo **5 líneas** con hechos verificables (sin transcripciones de chat).
- **Pregunta clara:** la decisión concreta que se solicita.
- **Opciones con recomendación:** 2–3 alternativas viables marcando explícitamente la recomendada y su riesgo.
- **Autosuficiente en un solo turno:** adjunta antes las capturas o artefactos que el Owner necesita revisar y comprueba contra el código o el entorno real todo atajo, texto exacto a buscar y máquina o ventana destino. Nunca supongas pasos de interfaz. Tras cualquier cambio manual confirmado por el Owner, verifica empíricamente su efecto antes de cerrar el Item.

### Disciplina de estado en Items de Orca
- **`in-progress`:** reservado exclusivamente a Items con ejecución activa en curso (worker vivo o coordinador operando activamente). **Prohibido** dejar un Item `in-progress` ocioso. Cuando la ejecución se detenga, se releve o ya se haya integrado, pasar el Item de inmediato a `waiting` con evento despertador explícito o a `done` si se cumplió el objetivo. Una automatización recurrente ya operativa y verificada tampoco permanece ociosa en `in-progress`: se cierra en `done` al quedar verificada o pasa a `waiting` declarando su evento despertador.
- **`waiting`:** obligatorio cuando el Item depende de un evento externo (CI remota, respuesta de otro bot, ventana de cuota, evento de infraestructura). Debe declarar explícitamente **qué evento o automatización despertará al responsable** y qué acción seguirá. Ningún Item en `waiting` por coordinación inter-bot o por el cierre de otro Item depende solo de un aviso informal: enlaza siempre una espera o recordatorio de respaldo (`--once --by` más `--item <n>`). Si espera el acuse de un handoff, además existe una **espera/recordatorio de Orca a ≤2 h hábiles** y, sin acuse, reintento a otro bot/harness o escalamiento al Owner ([FLUJO-Y-COMPUERTAS.md](FLUJO-Y-COMPUERTAS.md) §7).
- **`needs-you`:** reservado a decisiones o desbloqueos que requieren al Owner.
- **`done`:** solo tras cumplir `done-means`, compuertas de validación y cierre de micro-retrospectiva Kaizen.
