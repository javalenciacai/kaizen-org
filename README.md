# kaizen-org

Sistema organizativo multi-agente nativo sobre **Orca**, diseñado para operar como una empresa real de múltiples cerebros: combina rigor determinista, continuidad de contexto sin saturación y mejora continua por excepción mientras produce resultados reales.

## Visión ejecutiva

`kaizen-org` resuelve los tres modos de fallo típicos de las operaciones multi-agente:

1. **Pérdida de contexto y ruido operativo:** separa el manual corporativo, el estado vivo, los contratos de traspaso y la memoria destilada para que cada rol lea solo lo que necesita para ejecutar bien.
2. **Auto-validación y bloqueos burocráticos:** exige verificación determinista primero y revisión según el riesgo sobre el commit exacto (`head`), eliminando roles artificiales y bloqueos perpetuos mediante relevo formal y arbitraje acotado.
3. **Burocracia costosa sin impacto:** sustituye procesos en vacío por micro-retrospectivas al cierre de cada entrega real, telemetría estructurada liviana y ciclos de mejora activados únicamente por señal acumulada.

El sistema opera de forma homogénea en los entornos lógicos de referencia **`local`** (nodo Linux) y **`windows-local`** (nodo Windows), con higiene multiplataforma estricta (`UTF-8` + `LF`) y frontera de seguridad inviolable.

**Versión del manual:** `v0.5.18` · 2026-12-24 · Observabilidad externa de `dispatch_failed`, automatizaciones globales en carpeta neutra y verificación tras conflicto. Historial en [CHANGELOG.md](CHANGELOG.md) y notas de usuario final en [release-notes/README.md](release-notes/README.md).

## Novedades de `v0.5.0`

- **Vía Directa (`BAJO` y `MEDIO`):** el bot que recibe el encargo (incluido `bot:Director General`) lanza directamente un worker `claude`/`codex` en un worktree `new-child` con `--item`; el worker es dueño del PR hasta dejarlo listo. Sin traspaso a Subdirección; el merge lo autoriza `bot:Director General`.
- **Validación ciega independiente solo para `ALTO` y `MUY ALTO`.** En `BAJO`/`MEDIO`: checks deterministas + una revisión automática de otra familia de modelo (Línea Canónica simplificada).
- **Subdirecciones solo para iniciativas largas, multi-repo o multi-fase.**
- **SLA de traspaso:** acuse ≤2 h hábiles, espera/recordatorio en Orca, reintento a otro bot/harness o escalamiento al Owner, y detección de errores de cuota del receptor.
- **Worktree obligatorio** (prohibido trabajar sobre la rama principal del checkout) y **política de harness** (`claude`/`codex`; `antigravity` no como autor y juez a la vez).
- **Métricas:** lead time por entrega (inicio → PR listo) y tiempo de acuse, además de las 5 base.
- **Lo que no cambia:** `CONSTITUCION.md`, los `SOUL.md` reales, la Vía Completa, los cuatro niveles de riesgo y sus criterios (solo cambian la validación mínima y la autorización de `BAJO`/`MEDIO`), la Línea Canónica y la caducidad del `GO`.

## Novedades de `v0.4.0`

- **Vía Ligera `MEDIO` en 4 pasos directos** (renombrada *Vía Directa* en `v0.5.0`): el Subdirector responsable crea el Item y el `brief` **con las decisiones ya resueltas** (sin la rutina Owner → DG → clasificación → handoff → Subdirección), el autor trabaja en worktree hijo, se ejecutan checks deterministas + juez ciego con `GO`/`NO-GO` en la línea 1, y se cierra con integración segura (`git merge --ff-only <sha40>` local o `--match-head-commit` en PR remoto) + micro-retrospectiva Kaizen.
- **Responsable único por conjunto de archivos:** los hallazgos menores los corrige directamente ese responsable, sin rebote al autor, **manteniendo autor ≠ juez**.
- **Tope de 3 rondas de validación por entregable:** la tercera ronda sin `GO` deja el entregable en `NO-GO` por agotamiento y activa el arbitraje acotado; si la familia del juez se queda sin cuota, se activa el relevo formal.
- **Plantillas operativa:** `plantillas/brief.md` (≤ 45 líneas, con decisiones resueltas y preguntas agrupadas) y `plantillas/veredicto.md` (informe de mínimos: tabla criterio → evidencia, hallazgos materiales y hasta 3 recomendaciones).
- **Evidencia verificada, no declarada:** nuevo [scripts/check_evidencia.py](scripts/check_evidencia.py) que valida el JSON de evidencia de entrega (`head`, `fecha`, `checks[]`) y [scripts/check_kaizen.py](scripts/check_kaizen.py) ahora **rechaza el BOM UTF-8** en cualquier archivo rastreado.
- **Métricas base por entrega `MEDIO`** en [KAIZEN.md](KAIZEN.md) (Paso 2.b): dispatches, rondas por evidencia incompleta, workers perdidos, escalaciones al Owner y tiempo hasta el criterio real de cierre.
- **Lo que no cambia:** `CONSTITUCION.md`, los `SOUL.md` reales, `MATRIZ-AUTONOMIA.md`, la Vía Completa, los cuatro niveles de riesgo y sus criterios (solo cambian la validación mínima y la autorización de `BAJO`/`MEDIO`), la Línea Canónica y la caducidad del `GO`.

## Resumen arquitectónico

### 1. Organización en 3 capas escalables

| Capa | Integrantes | Responsabilidad principal |
| :--- | :--- | :--- |
| **Capa 1 · C-Level (Dirección)** | Owner, `bot:Director General`, Subdirectores de Área (`bot:Subdirector 1`; `bot:Subdirector 2` con perfil propuesto pendiente de aprobación del Owner, Bloque C) | Visión, apetito de riesgo, conversión de metas en encargos con `done-means`, coordinación operativa y síntesis ejecutiva. |
| **Capa 2 · Especialistas Transversales** | `Infra VM-Oracle`, `Infra Local Windows`, `Pull request review`, `Workspace cleanup` (`local` y `windows-local`) | Operación continua de infraestructura, auditoría independiente de PRs e higiene segura de ramas y worktrees orientada a eventos. |
| **Capa 3 · Fuerza Operativa Efímera** | Workers bajo demanda (`orca orchestration worker-start --worktree new-child`) | Ejecución aislada de una sola tarea acotada (investigación, desarrollo TDD, validación ciega, documentación) y cierre limpio. |

### 2. Memoria corporativa en 4 capas

| Capa | Fuente de verdad | Qué preserva |
| :--- | :--- | :--- |
| **Capa 1 · Manual Corporativo** | Repositorio `kaizen-org` y documentación de cada proyecto | Constitución, roles, matriz de autonomía, compuertas, plantillas y ADRs (`decisiones/`). |
| **Capa 2 · Estado Vivo Operativo** | Items de Orca + Git / PRs | Responsable actual, estado (`in-progress`, `waiting`, `needs-you`, `done`), ramas, SHAs y resultados de CI. |
| **Capa 3 · Contratos de Traspaso** | `Brief`, `Acta de entrega` y `Acta de relevo` | Alcance explícito, referencias verificables `ruta:línea@sha` y evidencias reproducibles sin arrastrar historiales de chat. |
| **Capa 4 · Memoria Destilada** | `MEMORY.md` y `memory/<tema>.md` por bot persistente | Lecciones y reglas de trabajo, decisiones organizativas vigentes y punteros a las fuentes. Se destilan antes de superar ~45% de contexto. |

### 3. Flujo por nivel de riesgo y bucle Kaizen

| Nivel de riesgo | Carril habitual | Compuerta mínima antes de integrar | Intervención del Owner |
| :--- | :--- | :--- | :--- |
| `BAJO` | Vía Directa | Checks deterministas + 1 revisión automática de otra familia (`GO` vigente) | Excepción o informe de cierre |
| `MEDIO` | Vía Directa | Checks deterministas + 1 revisión automática de otra familia (`GO` vigente); merge autorizado por `bot:Director General` | Excepción o informe (Bloque B activo) |
| `ALTO` | Vía Completa | Checks deterministas + validación ciega independiente reforzada (validador fuerte + especialista PR) | Excepción, arbitraje si aplica o aviso |
| `MUY ALTO` | Vía Completa | Checks deterministas + validación ciega independiente reforzada + aprobación explícita | **Obligatoria** (`Needs you` · Bloque C) |

Cada entrega cerrada alimenta el bucle **Kaizen por excepción**: micro-retrospectiva al cierre → telemetría determinista (JSON de Orca + Git) → ciclo de gobierno únicamente cuando existe señal acumulada o causa raíz repetida.

## Índice navegable del repositorio

### Documentación fundacional y gobernanza vigente

- [CONSTITUCION.md](CONSTITUCION.md) — Las 7 reglas invariantes de recarga rápida (<1 página).
- [MATRIZ-AUTONOMIA.md](MATRIZ-AUTONOMIA.md) — Matriz de autonomía vigente (Bloques A y B ACTIVOS; Bloque C 100% bajo aprobación explícita del Owner).
- [ROLES.md](ROLES.md) — Organigrama de 3 capas, criterios de escalamiento de estructura y cadena de bloqueos.
- [MEMORIA-Y-CONTEXTO.md](MEMORIA-Y-CONTEXTO.md) — Protocolo de memoria en 4 capas e higiene preventiva de ventana (~45%).
- [FLUJO-Y-COMPUERTAS.md](FLUJO-Y-COMPUERTAS.md) — Niveles de riesgo, Vía Directa/Completa, Línea Canónica de Veredicto, validación ciega, merge seguro, relevo, arbitraje acotado, SLA de traspaso, worktree obligatorio y política de harness.
- [CHANGELOG.md](CHANGELOG.md) — Historial de versiones del manual (`v0.5.18` vigente).
- [release-notes/README.md](release-notes/README.md) — Convención y notas de versión para usuario final (Owner y operadores).
- [KAIZEN.md](KAIZEN.md) — Mejora continua por excepción, micro-retrospectivas, telemetría liviana, convergencia obligatoria y reglas técnicas institucionalizadas.

### Verificación determinista (`scripts/`)

- [scripts/check_kaizen.py](scripts/check_kaizen.py) — Verificador determinista multiplataforma (`python3 scripts/check_kaizen.py`) que por defecto opera exclusivamente sobre `git ls-files`, los parches de `git log -p --full-history` y `refs/tags` (taggers de tags anotados): valida `UTF-8`/`LF`, **rechaza el BOM UTF-8** en cualquier archivo rastreado, limita [CONSTITUCION.md](CONSTITUCION.md), verifica la Línea Canónica de [plantillas/veredicto.md](plantillas/veredicto.md), aplica la frontera estricta de repositorio público, rechaza letras no latinas, comprueba que `## Sin publicar` de [CHANGELOG.md](CHANGELOG.md) no quede debajo de una versión y valida el 100% de enlaces Markdown relativos. Flags opcionales (sin cambiar la semántica por defecto): `--check-refs` (autores, committers y mensajes de los commits alcanzables desde `refs/heads`, `refs/remotes` y `refs/tags` presentes en el clon, más taggers de tags anotados), `--evidencia <ruta>`, `--repo <ruta>` (con `--check-refs` o `--check-ff`, comprueba otro repositorio), `--check-ff <base> <head>` (fast-forward estricto, historia lineal y frontera del rango), `--check-text <ruta>` (frontera, higiene y letras no latinas sobre un texto externo, p. ej. cuerpo de PR) y `--check-workflow <ruta>` (preflight de un workflow de CI: UTF-8/LF/sin BOM, disparador `on:` y al menos un job con `runs-on:` o `uses:`; modo excluyente, sin `--repo`).
- [scripts/check_evidencia.py](scripts/check_evidencia.py) — Verificador complementario de la **evidencia realmente probada** (`python3 scripts/check_evidencia.py [--json] <ruta-evidencia.json>`): valida el JSON de evidencia de entrega contra un esquema cerrado (`head` `sha40`, `fecha` ISO 8601 y `checks[]` con `nombre`, `estado` ∈ {`pasado`, `fallido`, `no_aplicable`, `pendiente`} y `motivo` obligatorio cuando el estado no es `pasado`). Solo biblioteca estándar de Python 3.8, sin red, sin dependencias externas y sin APIs exclusivas de POSIX: corre igual en `local` y en `windows-local`. `python3 scripts/check_evidencia.py --test` ejecuta 18 casos sintéticos (1 válido con exit `0` y 17 inválidos con exit `1`).

### Plantillas operativas (`plantillas/`)

- [plantillas/brief.md](plantillas/brief.md) — Contrato de encargo corto y operativo (≤ 45 líneas) con decisiones ya resueltas, preguntas agrupadas, alcance, `ruta:línea@sha` y `done-means`.
- [plantillas/acta-entrega.md](plantillas/acta-entrega.md) — Reporte de cierre con `head`, evidencias deterministas y micro-retrospectiva Kaizen.
- [plantillas/veredicto.md](plantillas/veredicto.md) — Informe de mínimos de validación ciega encabezado por la Línea Canónica de Veredicto (tabla criterio → evidencia, hallazgos materiales y hasta 3 recomendaciones).
- [plantillas/relevo.md](plantillas/relevo.md) — Traspaso limpio ante corte de cuota o interrupción sin pérdida de estado.
- [plantillas/kaizen-friccion.md](plantillas/kaizen-friccion.md) — Registro conciso de `sin_hallazgos` o hasta 2 fricciones verificables.

### Decisiones de arquitectura (`decisiones/`)

- [decisiones/INDICE.md](decisiones/INDICE.md) — Tabla índice de registros de decisión (ADRs).
- [decisiones/0001-fundacion-kaizen-org.md](decisiones/0001-fundacion-kaizen-org.md) — ADR 0001: Fundación de `kaizen-org`, herencia metodológica y descartes de raíz.
- [decisiones/0002-activacion-perfiles-bloque-b-y-fase2.md](decisiones/0002-activacion-perfiles-bloque-b-y-fase2.md) — ADR 0002: Ratificación de perfiles directivos, Bloque B activo, publicación pública, `scripts/check_kaizen.py` e inicio de Fase 2.
- [decisiones/0003-ejecucion-fase2-especialistas-y-reglas-orca.md](decisiones/0003-ejecucion-fase2-especialistas-y-reglas-orca.md) — ADR 0003: Ejecución de Fase 2, activación de especialistas bajo Bloque C, reglas de Orca (salas grupales, workers remotos), política `.atl/` y endurecimiento de `check_kaizen.py`.
- [decisiones/0004-simplificacion-hibrida-v04.md](decisiones/0004-simplificacion-hibrida-v04.md) — ADR 0004: Simplificación híbrida (Opción B) del carril `MEDIO`, responsable único por conjunto de archivos, tope de 3 rondas y verificación de la evidencia realmente probada.
- [decisiones/0005-via-directa-v05.md](decisiones/0005-via-directa-v05.md) — ADR 0005: Vía Directa para `BAJO`/`MEDIO`, validación ciega independiente solo en `ALTO`/`MUY ALTO`, SLA de traspaso, worktree obligatorio y política de harness.

### Perfiles `SOUL.md` (`perfiles-propuestos/`)

> Ningún agente modifica archivos `SOUL.md` reales en `<ORCA_HOME>/bots/<bot>/SOUL.md` sin aprobación explícita del Owner (Bloque C de [MATRIZ-AUTONOMIA.md](MATRIZ-AUTONOMIA.md)).

#### Perfiles directivos (vigentes `v0.3.0`; texto `v0.5.0` propuesto, pendiente de aprobación del Owner)

- [perfiles-propuestos/director-general-SOUL.md](perfiles-propuestos/director-general-SOUL.md) — Perfil `SOUL.md` para `bot:Director General`.
- [perfiles-propuestos/subdirector-1-SOUL.md](perfiles-propuestos/subdirector-1-SOUL.md) — Perfil `SOUL.md` para `bot:Subdirector 1`.
- [perfiles-propuestos/subdirector-2-SOUL.md](perfiles-propuestos/subdirector-2-SOUL.md) — Perfil `SOUL.md` propuesto para `bot:Subdirector 2`.
- [perfiles-propuestos/kaizen-SOUL.md](perfiles-propuestos/kaizen-SOUL.md) — Especificación completa propuesta del perfil `SOUL.md` para `bot:Kaizen` (Dirección de Mejora Continua).
- [perfiles-propuestos/kaizen-SOUL-tarjeta.md](perfiles-propuestos/kaizen-SOUL-tarjeta.md) — Texto condensado para la tarjeta de alta del bot `Kaizen` respetando límites por campo.
- [plugin/kaizen-method/README.md](plugin/kaizen-method/README.md) — Plugin de Orca: hooks que deniegan las formas enumeradas de comandos destructivos de su tabla (un veto contra accidentes, no un límite de seguridad) comandos de paleta del Ciclo de Gobierno y un panel lateral con su estado, los últimos vetos y la guía de importación del bot Kaizen.
- [export-bot/kaizen/LEEME.md](export-bot/kaizen/LEEME.md) — Paquete de exportación del bot `Kaizen` (alma, memoria base y ficha, sin datos de proyecto) y procedimiento para instalarlo en otro Orca.

#### Perfiles vigentes de especialistas (ratificados bajo Bloque C el `2026-11-25`)

- [perfiles-propuestos/especialistas-fase2/infra-linux-SOUL.md](perfiles-propuestos/especialistas-fase2/infra-linux-SOUL.md) — Perfil vigente para `Infra VM-Oracle` (`local`).
- [perfiles-propuestos/especialistas-fase2/infra-windows-SOUL.md](perfiles-propuestos/especialistas-fase2/infra-windows-SOUL.md) — Perfil vigente para `Infra Local Windows` (`windows-local`).
- [perfiles-propuestos/especialistas-fase2/pull-request-review-SOUL.md](perfiles-propuestos/especialistas-fase2/pull-request-review-SOUL.md) — Perfil vigente para `Pull request review` (GitHub y Azure DevOps).
- [perfiles-propuestos/especialistas-fase2/workspace-cleanup-SOUL.md](perfiles-propuestos/especialistas-fase2/workspace-cleanup-SOUL.md) — Perfil vigente para `Workspace cleanup` (`local` y `windows-local`).

## Reglas técnicas de repositorio y validación

- **Bootstrap compatible (Git <2.28):** inicializar repositorios nuevos con `git init && git symbolic-ref HEAD refs/heads/main`.
- **Fin de línea en Windows:** configurar `git config --global core.autocrlf input` en `windows-local` para garantizar normalización estricta a `LF` puro.
- **Verificación determinista obligatoria:** ejecutar `python3 scripts/check_kaizen.py` antes y después de cada commit; audita exclusivamente `git ls-files`, los parches de `git log -p --full-history` y `refs/tags` (taggers de tags anotados) sin dependencias POSIX, y rechaza el BOM UTF-8 en cualquier archivo rastreado. Con `--test` muestra en `PASS` el conteo exacto de comprobaciones en memoria superadas/ejecutadas.
- **Evidencia de entrega verificada:** la evidencia real de cada entrega se declara en un JSON con esquema cerrado y se valida con `python3 scripts/check_evidencia.py [--json] <ruta-evidencia.json>` (o como opción `python3 scripts/check_kaizen.py --evidencia <ruta>`). Sin ese fichero la evidencia queda *declarada*; con él, *verificada*.

## Guía rápida: ciclo de vida de un encargo

1. **Arranque:** el Owner plantea un objetivo a `bot:Director General`, quien evalúa impacto y riesgo (`BAJO`, `MEDIO`, `ALTO`, `MUY ALTO`) y crea o actualiza el Item en Orca con `done-means` verificable. En un encargo `BAJO`/`MEDIO` acotado (1 repo, sin cambios destructivos) quien recibe el encargo —`bot:Director General` incluido— abre el Item y lanza el worker directamente (Vía Directa), sin handoffs a Subdirección (§2 de [FLUJO-Y-COMPUERTAS.md](FLUJO-Y-COMPUERTAS.md)).
2. **Brief con decisiones ya resueltas y despacho del autor:** quien coordina redacta el encargo con [plantillas/brief.md](plantillas/brief.md) —decisiones materiales ya tomadas, preguntas agrupadas, alcance dentro/fuera y `done-means`— y lanza el worker autor (`claude` o `codex`) en worktree hijo aislado obligatorio con `orca orchestration worker-start --worktree new-child --item <n>`; el worker es dueño del PR hasta dejarlo listo. En `ALTO`, `MUY ALTO` e iniciativas largas, multi-repo o multi-fase se mantiene el handoff de Dirección a Subdirección, con acuse en ≤2 h hábiles y espera/recordatorio en Orca (§7 de [FLUJO-Y-COMPUERTAS.md](FLUJO-Y-COMPUERTAS.md)).
3. **Ejecución y verificación determinista:** el worker ejecuta dentro de su worktree, corre checks deterministas (`python3 scripts/check_kaizen.py`, `python3 scripts/check_evidencia.py`, tests, linters, frontera de seguridad, formato `LF`), deja un commit limpio, documenta su cierre con [plantillas/acta-entrega.md](plantillas/acta-entrega.md) y emite `worker_done`.
4. **Validación independiente:** en `BAJO`/`MEDIO` una revisión automática de otra familia de modelo asignada por quien lanzó el worker o disparada sobre el PR (nunca pedida ni elegida por el worker autor); en `ALTO`/`MUY ALTO` Subdirección despacha una validación ciega independiente (o `Pull request review`). En ambos casos el revisor recibe únicamente el diff/`head` exacto y los criterios del brief, y emite [plantillas/veredicto.md](plantillas/veredicto.md) iniciando en línea 1 con:
   `veredicto: GO|NO-GO · juez: <identidad/familia> · head: <sha40|sha256:64hex>`

   En `BAJO`/`MEDIO` el tope es de **3 rondas** (protocolo completo en el §5 de [FLUJO-Y-COMPUERTAS.md](FLUJO-Y-COMPUERTAS.md)): la tercera sin `GO` deja el entregable en `NO-GO` por agotamiento y activa el arbitraje acotado; los hallazgos menores los corrige el responsable único de los archivos (el worker dueño del PR) y **manteniendo autor ≠ juez**.
5. **Integración y cierre Kaizen:** con checks en verde, `GO` canónico vigente sobre el `head` exacto y autorización conforme a [MATRIZ-AUTONOMIA.md](MATRIZ-AUTONOMIA.md), el merge lo autoriza `bot:Director General` (en `BAJO`/`MEDIO`) y se integra el commit exacto (`git merge --ff-only <sha40>` local o `gh pr merge --match-head-commit <sha40>` en PR remoto), cierra el Item, registra la micro-retrospectiva en [plantillas/kaizen-friccion.md](plantillas/kaizen-friccion.md) y destila aprendizajes duraderos en `MEMORY.md` si aplica.
