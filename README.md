# kaizen-org

Sistema organizativo multi-agente nativo sobre **Orca**, diseñado para operar como una empresa real de múltiples cerebros: combina rigor determinista, continuidad de contexto sin saturación y mejora continua por excepción mientras produce resultados reales.

## Visión ejecutiva

`kaizen-org` resuelve los tres modos de fallo típicos de las operaciones multi-agente:

1. **Pérdida de contexto y ruido operativo:** separa el manual corporativo, el estado vivo, los contratos de traspaso y la memoria destilada para que cada rol lea solo lo que necesita para ejecutar bien.
2. **Auto-validación y bloqueos burocráticos:** exige verificación determinista primero y revisión independiente sobre el commit exacto (`head`; validación ciega en `ALTO`/`MUY ALTO`), eliminando roles artificiales y bloqueos perpetuos mediante relevo formal y arbitraje acotado.
3. **Burocracia costosa sin impacto:** sustituye procesos en vacío por micro-retrospectivas al cierre de cada entrega real, telemetría estructurada liviana y ciclos de mejora activados únicamente por señal acumulada.

El sistema opera de forma homogénea en los entornos lógicos de referencia **`local`** (nodo Linux) y **`windows-local`** (nodo Windows), con higiene multiplataforma estricta (`UTF-8` + `LF`) y frontera de seguridad inviolable.

**Versión del manual:** `v0.5.0` · 2026-12-10 · [ADR 0005](decisiones/0005-via-directa-v05.md) — Vía Directa para `BAJO`/`MEDIO`, SLA de traspaso y worktree obligatorio. Historial en [CHANGELOG.md](CHANGELOG.md).

## Novedades de `v0.5.0`

- **Vía Directa (`BAJO`/`MEDIO`):** el bot que recibe el encargo —`bot:Director General` incluido— lanza directamente un worker `claude` o `codex` en un worktree `new-child` con `--item`. El worker es dueño del PR hasta dejarlo listo (checks verdes, revisiones atendidas). Sin traspaso a Subdirección.
- **Validación ciega independiente solo para `ALTO` y `MUY ALTO`.** En `BAJO`/`MEDIO`: verificación determinista (CI, `check_kaizen`, `check_evidencia`) + una revisión automática de otra familia de modelo, con Línea Canónica simplificada.
- **Subdirecciones solo para iniciativas largas, multi-repo o multi-fase.**
- **SLA de traspaso:** acuse en ≤2 horas hábiles, espera y recordatorio en Orca, reintento a otro bot/harness y escalamiento al Owner; los errores de cuota del harness receptor cuentan como «sin acuse».
- **Worktree obligatorio** (prohibida la rama principal del checkout) y **harness**: preferir `claude`/`codex`; no usar `antigravity` a la vez para autores y jueces.
- **Métricas:** lead time por entrega (inicio → PR listo), latencia de arranque y acuses fuera de SLA (Paso 2.c de [KAIZEN.md](KAIZEN.md)).
- **Perfiles propuestos** de `bot:Director General`, `bot:Subdirector 1` y `bot:Subdirector 2` listos para aplicar tras aprobación del Owner (Bloque C).

## Novedades de `v0.4.0`

- **Vía Ligera `MEDIO` en 4 pasos directos:** el Subdirector responsable crea el Item y el `brief` **con las decisiones ya resueltas** (sin la rutina Owner → DG → clasificación → handoff → Subdirección), el autor trabaja en worktree hijo, se ejecutan checks deterministas + juez ciego con `GO`/`NO-GO` en la línea 1, y se cierra con integración segura (`git merge --ff-only <sha40>` local o `--match-head-commit` en PR remoto) + micro-retrospectiva Kaizen.
- **Responsable único por conjunto de archivos:** los hallazgos menores los corrige directamente ese responsable, sin rebote al autor, **manteniendo autor ≠ juez**.
- **Tope de 3 rondas de validación por entregable:** la tercera ronda sin `GO` deja el entregable en `NO-GO` por agotamiento y activa el arbitraje acotado; si la familia del juez se queda sin cuota, se activa el relevo formal.
- **Plantillas operativa:** `plantillas/brief.md` (≤ 45 líneas, con decisiones resueltas y preguntas agrupadas) y `plantillas/veredicto.md` (informe de mínimos: tabla criterio → evidencia, hallazgos materiales y hasta 3 recomendaciones).
- **Evidencia verificada, no declarada:** nuevo [scripts/check_evidencia.py](scripts/check_evidencia.py) que valida el JSON de evidencia de entrega (`head`, `fecha`, `checks[]`) y [scripts/check_kaizen.py](scripts/check_kaizen.py) ahora **rechaza el BOM UTF-8** en cualquier archivo rastreado.
- **Métricas base por entrega `MEDIO`** en [KAIZEN.md](KAIZEN.md) (Paso 2.b): dispatches, rondas por evidencia incompleta, workers perdidos, escalaciones al Owner y tiempo hasta el criterio real de cierre.
- **Lo que no cambia:** `CONSTITUCION.md`, los `SOUL.md` reales, `MATRIZ-AUTONOMIA.md`, la Vía Completa, la tabla de riesgo, la Línea Canónica y la caducidad del `GO`.

## Resumen arquitectónico

### 1. Organización en 3 capas escalables

| Capa | Integrantes | Responsabilidad principal |
| :--- | :--- | :--- |
| **Capa 1 · C-Level (Dirección)** | Owner, `bot:Director General`, Subdirectores de Área (inicio: `bot:Subdirector 1`) | Visión, apetito de riesgo, conversión de metas en encargos con `done-means`, coordinación operativa y síntesis ejecutiva. |
| **Capa 2 · Especialistas Transversales** | `Infra VM-Oracle`, `Infra Local Windows`, `Pull request review`, `Workspace cleanup` (`local` y `windows-local`) | Operación continua de infraestructura, auditoría independiente de PRs e higiene segura de ramas y worktrees orientada a eventos. |
| **Capa 3 · Fuerza Operativa Efímera** | Workers bajo demanda (`orca orchestration worker-start --worktree new-child`) | Ejecución aislada de una sola tarea acotada (investigación, desarrollo TDD, validación ciega, documentación) y cierre limpio. |

### 2. Memoria corporativa en 4 capas

| Capa | Fuente de verdad | Qué preserva |
| :--- | :--- | :--- |
| **Capa 1 · Manual Corporativo** | Repositorio `kaizen-org` y documentación de cada proyecto | Constitución, roles, matriz de autonomía, compuertas, plantillas y ADRs (`decisiones/`). |
| **Capa 2 · Estado Vivo Operativo** | Items de Orca + Git / PRs | Responsable actual, estado (`in-progress`, `waiting`, `needs-you`, `done`), ramas, SHAs y resultados de CI. |
| **Capa 3 · Contratos de Traspaso** | `Brief`, `Acta de entrega` y `Acta de relevo` | Alcance explícito, referencias verificables `ruta:línea@sha` y evidencias reproducibles sin arrastrar historiales de chat. |
| **Capa 4 · Memoria Destilada** | `MEMORY.md` y `memory/<tema>.md` por bot persistente | Hechos duraderos, decisiones estables y procedimientos verificados; destilados antes de superar ~45% de contexto. |

### 3. Flujo por nivel de riesgo y bucle Kaizen

| Nivel de riesgo | Carril habitual | Compuerta mínima antes de integrar | Intervención del Owner |
| :--- | :--- | :--- | :--- |
| `BAJO` | Vía Directa | Checks deterministas + revisión cruzada automática (otra familia, `GO` vigente) | Excepción o informe de cierre |
| `MEDIO` | Vía Directa (o Completa si es larga, multi-repo o multi-fase) | Checks deterministas + revisión cruzada automática (otra familia, `GO` vigente) | Excepción o informe (Bloque B activo) |
| `ALTO` | Vía Completa | Checks deterministas + validación ciega reforzada (validador fuerte + especialista PR) | Excepción, arbitraje si aplica o aviso |
| `MUY ALTO` | Vía Completa | Checks deterministas + validación ciega reforzada + aprobación explícita | **Obligatoria** (`Needs you` · Bloque C) |

Cada entrega cerrada alimenta el bucle **Kaizen por excepción**: micro-retrospectiva al cierre → telemetría determinista (JSON de Orca + Git) → ciclo de gobierno únicamente cuando existe señal acumulada o causa raíz repetida.

## Índice navegable del repositorio

### Documentación fundacional y gobernanza vigente

- [CONSTITUCION.md](CONSTITUCION.md) — Las 7 reglas invariantes de recarga rápida (<1 página).
- [MATRIZ-AUTONOMIA.md](MATRIZ-AUTONOMIA.md) — Matriz de autonomía vigente (Bloques A y B ACTIVOS; Bloque C 100% bajo aprobación explícita del Owner).
- [ROLES.md](ROLES.md) — Organigrama de 3 capas, criterios de escalamiento de estructura y cadena de bloqueos.
- [MEMORIA-Y-CONTEXTO.md](MEMORIA-Y-CONTEXTO.md) — Protocolo de memoria en 4 capas e higiene preventiva de ventana (~45%).
- [FLUJO-Y-COMPUERTAS.md](FLUJO-Y-COMPUERTAS.md) — Niveles de riesgo, Vía Directa/Completa, Línea Canónica de Veredicto, validación ciega (`ALTO`/`MUY ALTO`), merge seguro, relevo, arbitraje acotado, SLA de traspaso, worktree obligatorio y elección de harness.
- [KAIZEN.md](KAIZEN.md) — Mejora continua por excepción, micro-retrospectivas, telemetría liviana (métricas base, lead time y SLA), convergencia obligatoria y reglas técnicas institucionalizadas.
- [CHANGELOG.md](CHANGELOG.md) — Historial de versiones del manual (`v0.1.0` a `v0.5.0`).

### Verificación determinista (`scripts/`)

- [scripts/check_kaizen.py](scripts/check_kaizen.py) — Verificador determinista multiplataforma (`python3 scripts/check_kaizen.py`) que opera exclusivamente sobre `git ls-files` y parches completos en `git log -p --full-history`: valida `UTF-8`/`LF`, **rechaza el BOM UTF-8** en cualquier archivo rastreado, limita [CONSTITUCION.md](CONSTITUCION.md), verifica la Línea Canónica de [plantillas/veredicto.md](plantillas/veredicto.md), aplica la frontera estricta de repositorio público y valida el 100% de enlaces Markdown relativos. Opcionalmente valida una evidencia de entrega con `--evidencia <ruta>` (sin ese flag, su semántica por defecto no cambia).
- [scripts/check_evidencia.py](scripts/check_evidencia.py) — Verificador complementario de la **evidencia realmente probada** (`python3 scripts/check_evidencia.py [--json] <ruta-evidencia.json>`): valida el JSON de evidencia de entrega contra un esquema cerrado (`head` `sha40`, `fecha` ISO 8601 y `checks[]` con `nombre`, `estado` ∈ {`pasado`, `fallido`, `no_aplicable`, `pendiente`} y `motivo` obligatorio cuando el estado no es `pasado`). Solo biblioteca estándar de Python 3.8, sin red, sin dependencias externas y sin APIs exclusivas de POSIX: corre igual en `local` y en `windows-local`. `python3 scripts/check_evidencia.py --test` ejecuta casos sintéticos (1 válido con exit `0` y 7 inválidos con exit `1`).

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
- [decisiones/0005-via-directa-v05.md](decisiones/0005-via-directa-v05.md) — ADR 0005: Vía Directa para `BAJO`/`MEDIO`, validación ciega solo en `ALTO`/`MUY ALTO`, SLA de traspaso, worktree obligatorio y métricas de lead time.

### Perfiles `SOUL.md` (`perfiles-propuestos/`)

> Ningún agente modifica archivos `SOUL.md` reales en `<ORCA_HOME>/bots/<bot>/SOUL.md` sin aprobación explícita del Owner (Bloque C de [MATRIZ-AUTONOMIA.md](MATRIZ-AUTONOMIA.md)).

#### Perfiles directivos (vigente `v0.3.0` aprobado el `2026-11-25`; texto `v0.5.0` propuesto, pendiente de aprobación del Owner)

- [perfiles-propuestos/director-general-SOUL.md](perfiles-propuestos/director-general-SOUL.md) — Perfil `SOUL.md` para `bot:Director General`.
- [perfiles-propuestos/subdirector-1-SOUL.md](perfiles-propuestos/subdirector-1-SOUL.md) — Perfil `SOUL.md` para `bot:Subdirector 1`.
- [perfiles-propuestos/subdirector-2-SOUL.md](perfiles-propuestos/subdirector-2-SOUL.md) — Perfil `SOUL.md` propuesto para `bot:Subdirector 2` (nuevo en el repositorio).

#### Perfiles vigentes de especialistas (ratificados bajo Bloque C el `2026-11-25`)

- [perfiles-propuestos/especialistas-fase2/infra-linux-SOUL.md](perfiles-propuestos/especialistas-fase2/infra-linux-SOUL.md) — Perfil vigente para `Infra VM-Oracle` (`local`).
- [perfiles-propuestos/especialistas-fase2/infra-windows-SOUL.md](perfiles-propuestos/especialistas-fase2/infra-windows-SOUL.md) — Perfil vigente para `Infra Local Windows` (`windows-local`).
- [perfiles-propuestos/especialistas-fase2/pull-request-review-SOUL.md](perfiles-propuestos/especialistas-fase2/pull-request-review-SOUL.md) — Perfil vigente para `Pull request review` (GitHub y Azure DevOps).
- [perfiles-propuestos/especialistas-fase2/workspace-cleanup-SOUL.md](perfiles-propuestos/especialistas-fase2/workspace-cleanup-SOUL.md) — Perfil vigente para `Workspace cleanup` (`local` y `windows-local`).

## Reglas técnicas de repositorio y validación

- **Bootstrap compatible (Git <2.28):** inicializar repositorios nuevos con `git init && git symbolic-ref HEAD refs/heads/main`.
- **Fin de línea en Windows:** configurar `git config --global core.autocrlf input` en `windows-local` para garantizar normalización estricta a `LF` puro.
- **Verificación determinista obligatoria:** ejecutar `python3 scripts/check_kaizen.py` antes y después de cada commit; audita exclusivamente `git ls-files` y parches completos en `git log -p --full-history` sin dependencias POSIX, y rechaza el BOM UTF-8 en cualquier archivo rastreado.
- **Evidencia de entrega verificada:** la evidencia real de cada entrega se declara en un JSON con esquema cerrado y se valida con `python3 scripts/check_evidencia.py [--json] <ruta-evidencia.json>` (o como opción `python3 scripts/check_kaizen.py --evidencia <ruta>`). Sin ese fichero la evidencia queda *declarada*; con él, *verificada*.

## Guía rápida: ciclo de vida de un encargo

1. **Recepción y Item:** el bot que recibe el encargo (`bot:Director General` o un Subdirector) clasifica el riesgo (`BAJO`, `MEDIO`, `ALTO`, `MUY ALTO`; ante duda, sube) y crea el Item en Orca con `done-means` verificable. Si el encargo es `BAJO`/`MEDIO`, de 1 repo y sin cambios destructivos, sigue por la **Vía Directa**; si es largo, multi-repo, multi-fase o `ALTO`/`MUY ALTO`, hace handoff a Subdirección (Vía Completa) con acuse en ≤2 horas hábiles (§7 de [FLUJO-Y-COMPUERTAS.md](FLUJO-Y-COMPUERTAS.md)).
2. **Brief y worker autor:** quien coordina redacta el encargo con [plantillas/brief.md](plantillas/brief.md) —decisiones ya tomadas, preguntas agrupadas, alcance y `done-means`— y lanza directamente un worker `claude` o `codex` con `orca orchestration worker-start --agent <claude|codex> --worktree new-child --item <n>`. Todo cambio ocurre en el worktree aislado, nunca en la rama principal del checkout.
3. **Ejecución y PR:** el worker ejecuta, corre los checks deterministas (`python3 scripts/check_kaizen.py`, `python3 scripts/check_evidencia.py`, tests, linters, frontera de seguridad, `LF`), abre el PR y es su dueño hasta dejarlo listo: checks verdes sobre el `head` y revisiones atendidas. Cierra con [plantillas/acta-entrega.md](plantillas/acta-entrega.md) y `worker_done`.
4. **Revisión independiente según el riesgo:** en `BAJO`/`MEDIO`, una **revisión cruzada automática** de otra familia de modelo (`claude` ↔ `codex`) emite la Línea Canónica simplificada (`veredicto: GO|NO-GO · juez: <identidad/familia> · head: <sha40|sha256:64hex>` en la línea 1, [plantillas/veredicto.md](plantillas/veredicto.md) §6). En `ALTO`/`MUY ALTO`, **validación ciega independiente** reforzada sobre el diff/`head` exacto y los criterios del brief. Tope de **3 rondas** (§5 de [FLUJO-Y-COMPUERTAS.md](FLUJO-Y-COMPUERTAS.md)): la tercera sin `GO` deja el entregable en `NO-GO` por agotamiento y activa el arbitraje acotado.
5. **Integración y cierre Kaizen:** con checks en verde, `GO` canónico vigente sobre el `head` exacto y autorización conforme a [MATRIZ-AUTONOMIA.md](MATRIZ-AUTONOMIA.md), el coordinador o especialista habilitado integra el commit exacto (`git merge --ff-only <sha40>` local o `gh pr merge --match-head-commit <sha40>` en PR remoto), cierra el Item, registra la micro-retrospectiva en [plantillas/kaizen-friccion.md](plantillas/kaizen-friccion.md) y destila aprendizajes duraderos en `MEMORY.md` si aplica.
