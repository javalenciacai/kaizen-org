# Kaizen: Mejora Continua por Excepción

En `kaizen-org`, la mejora continua no es un teatro burocrático ni una flota de crons caros corriendo en vacío. Es un mecanismo ligero, basado en **evidencia empírica**, activado **por excepción** y con **convergencia obligatoria** hacia mejoras concretas y medibles.

## Principios Kaizen de la organización

1. **Cero crons costosos en vacío:** no se ejecutan modelos caros en horarios fijos para *"buscar qué mejorar"* cuando no hay entregas ni fricciones reales.
2. **Evidencia antes que opinión:** toda fricción registrada debe citar un hecho verificable (Item, `head`, comando fallido, retrabajo `NO-GO` o bloqueo real).
3. **Convergencia obligatoria:** un diagnóstico no se repite indefinidamente; o se convierte en una acción acotada con criterio de verificación, o se descarta explícitamente por falta de impacto.
4. **Cambios mínimos de alto retorno:** priorizamos ajustes concretos en manuales, plantillas, scripts deterministas o propuestas de `SOUL.md` que eliminen causas raíz recurrentes.

---

## Paso 1 · Micro-retrospectiva al cierre de cada entrega real

Cada cierre de Item o entregable relevante (incluyendo [plantillas/acta-entrega.md](plantillas/acta-entrega.md)) incorpora obligatoriamente un bloque Kaizen breve usando [plantillas/kaizen-friccion.md](plantillas/kaizen-friccion.md):

- Si el flujo funcionó limpio y sin fricciones relevantes: registrar explícitamente **`sin_hallazgos`** (cero relleno artificial).
- Si hubo fricción real: registrar como máximo **1 a 2 fricciones verificables** indicando:
  1. **Hecho concreto:** qué ocurrió y referencia verificable (`Item`, `head`, log o veredicto).
  2. **Impacto:** tiempo perdido, retrabajo, bloqueo o riesgo introducido.
  3. **Propuesta puntual:** cambio mínimo sugerido (manual, plantilla, check determinista o tooling).

---

## Paso 2 · Telemetría determinista liviana

La observación de salud del sistema se obtiene con consultas estructuradas baratas sobre **JSON nativo de Orca + Git**, sin LLMs leyendo pantallas de terminal ni scripts de *screen-scraping*.

### Indicadores clave medidos de forma determinista

| Indicador | Fuente determinista | Qué señal detecta |
| :--- | :--- | :--- |
| **Tasa de retrabajo (`NO-GO`)** | Veredictos canónicos y conteo de rondas por Item | Briefs ambiguos, criterios incompletos o ausencia de check determinista previo. |
| **Bloqueos y escalaciones (`Needs you`)** | Transiciones de estado en Items de Orca | Vacíos en la Matriz de Autonomía o dependencias externas no declaradas. |
| **Relevos por cuota / interrupción** | Actas en `plantillas/relevo.md` y fallos de despacho | Cuellos de botella de cuota o mala estimación de tamaño de tarea. |
| **Salud multiplataforma (`local` / `windows-local`)** | Checks de `LF`, ausencia de dependencias `/proc`, estado de especialistas de infra | Regresiones de portabilidad antes de que bloqueen entregas reales. |
| **Higiene de worktrees y ramas** | Reportes por evento de `Workspace cleanup` y conciliación de tres fuentes (registro del orquestador, `git worktree list` y directorios en disco, solo lectura) | Acumulación de ramas huérfanas, worktrees no registrados en disco o fallos en las 4 salvaguardas de limpieza. |

### Captura y verificación de la evidencia de entrega

La telemetría solo vale si los hechos que registra están **probados**. Toda entrega con `done-means` verificable deja un **fichero de evidencia en JSON** con el esquema cerrado de [scripts/check_evidencia.py](scripts/check_evidencia.py):

| Campo | Regla |
| :--- | :--- |
| `head` | `sha40` del entregable auditado. |
| `fecha` | Marca de tiempo ISO 8601. |
| `checks[]` | Un objeto por check ejecutado: `nombre`, `estado` ∈ {`pasado`, `fallido`, `no_aplicable`, `pendiente`}, `motivo` **obligatorio** cuando el estado no es `pasado` y `salida` **obligatoria** cuando el estado es `pasado` (resultado real del check: no puede faltar, no puede ser solo espacios ni un placeholder como el propio estado, `ok`, `pass` o `error`; en los demás estados es opcional). |

La evidencia se **verifica**, no se declara:

    python3 scripts/check_evidencia.py [--json] <ruta-evidencia.json>

`exit 0` = evidencia existente y consistente con el esquema; `exit 1` = falta, no parsea o incumple el esquema. El verificador es Python 3.8 con solo biblioteca estándar, sin red y sin APIs exclusivas de POSIX, por lo que corre igual en `local` y en `windows-local`. Como complemento, [scripts/check_kaizen.py](scripts/check_kaizen.py) puede invocarlo con `--evidencia <ruta>` (sin ese flag su semántica por defecto no cambia) y además **rechaza el BOM UTF-8** en cualquier archivo rastreado, de modo que la higiene `UTF-8`/`LF` queda verificada y no declarada.

### Paso 2.b · Métricas base por entrega `BAJO` y `MEDIO`

A partir de `v0.4.0` (ADR [0004](decisiones/0004-simplificacion-hibrida-v04.md)) cada entrega `MEDIO` cerrada registra **5 métricas base**; desde `v0.5.0` (ADR [0005](decisiones/0005-via-directa-v05.md)) el registro cubre también `BAJO` y se amplía a **7 métricas** (se añaden el *lead time* por entrega y el tiempo de acuse),  siempre con fuente determinista (**JSON nativo de Orca + Git**), sin lectura de pantallas ni *screen-scraping*:

**Ventana de medición (convención única para las 5 métricas base):** la ventana de cada entrega va del evento de **creación del Item** (apertura) al evento de **cierre del Item** (transición a `done`, una vez cumplido el `done-means`). Las 5 métricas base se cuentan **dentro de esa misma ventana**, sin intervalos distintos por métrica. El *lead time* usa como inicio la creación del Item y como cierre *PR listo*; el tiempo de acuse tiene su propia ventana (inicio y fin definidos en su fila) y **no** comparte el inicio con las demás.

**Eventos distinguidos dentro de la ventana:** el **primer despacho** es un evento **distinto** de la creación del Item —ocurre después— y por tanto **no abre la ventana**: se cuenta dentro de ella y se identifica con su **propia marca de tiempo** (JSON de Orca), sin atribuirle al Item un instante que no le corresponde.

| Métrica | Fuente determinista | Qué mide |
| :--- | :--- | :--- |
| **Dispatches** | Conteo de despachos del Item emitidos dentro de la ventana (JSON de Orca; el primer despacho se identifica con su propia marca de tiempo, sin abrir la ventana) | Volumen real de trabajo que una entrega exige de verdad. |
| **Rondas por evidencia incompleta** | Rondas de validación abiertas dentro de la ventana (JSON de Orca + veredictos canónicos en Git) | Cuántas vueltas hacen falta para que la evidencia quede completa. |
| **Workers perdidos** | Despachos sin cierre frente a despachos totales dentro de la ventana (JSON de Orca) | Entregas que hubo que retomar o relevar. |
| **Escalaciones al Owner** | Transiciones de Item a `needs-you` dentro de la ventana (JSON de Orca) | Vacíos de autoridad que llegan al Owner. |
| **Tiempo hasta el criterio real de cierre** | Marca de tiempo del cierre del Item menos la marca de tiempo de la **creación** del Item (JSON de Orca) | Cuánto se tarda, **desde la creación del Item**, hasta cumplir el `done-means` real. |
| **Lead time por entrega (inicio → PR listo)** | Marca de tiempo de **PR listo** (último check/CI en verde sobre el `head` con revisión automática sin hallazgos materiales abiertos; JSON de Orca + `gh pr checks` y veredicto canónico en Git) menos la marca de tiempo de **inicio** (recepción del encargo, es decir, creación del Item) | Cuánto tarda de verdad el tramo de producción hasta un PR mergeable, aislado del tiempo de espera de autorización del merge. |
| **Tiempo de acuse de handoff** | Handoff: marca del `--type handoff` → marca del acuse del receptor. Vía Directa: marca de `worker-start` exitoso → primer avance verificable del worker en el Item (JSON de Orca); se cuentan aparte los handoffs sin acuse en ≤2 h hábiles y los errores de cuota detectados | Cumplimiento del SLA de traspaso ([FLUJO-Y-COMPUERTAS.md](FLUJO-Y-COMPUERTAS.md) §7). |

**Lectura de flujo de PR por repositorio (mapeada a las 7 métricas, sin métrica nueva por entrega).** El diagnóstico diario lee por repositorio, con `gh pr list` y `gh pr view` (consulta completa y exitosa): (a) **PR abiertos a la vez**, máximo y media de las lecturas del ciclo; (b) **tiempo de apertura a integración** (`createdAt` → `mergedAt`) y edad del PR abierto más antiguo. Extiende el *lead time*, que corta en *PR listo*, con el tramo hasta la integración. Los PR por excepción cuentan en el total y se desglosan. Alerta: más de un PR abierto sin excepción declarada en el Item.

**Criterio de verificación:** en las **próximas 3 entregas** `BAJO`/`MEDIO` por Vía Directa, estas 7 métricas se registran y se comparan entre sí; el ciclo produce la primera línea base comparable y, a partir de ahí, cualquier retroceso se detecta.

> **Línea base inexistente:** el **Piloto A (Item 10)** no dejó línea base de tiempos por fase, por lo que **no existe un baseline histórico** con el que comparar: el primer ciclo de métricas **establece** la línea base desde cero.

---

## Paso 3 · Ciclo de Gobierno Kaizen por Señal Acumulada

El Ciclo de Gobierno Kaizen **no se dispara por calendario ciego**, sino únicamente cuando se cumple al menos un **disparador de señal real**:

- Se completa un lote de entregas reales cerradas con registros Kaizen acumulados (por defecto, cada **5 a 10 entregas** con al menos 1 fricción registrada).
- Una misma **causa raíz se repite ≥ 2 veces** en entregas distintas.
- Ocurre un **incidente bloqueante**, fallo de frontera de seguridad o escalación crítica.

### Ejecución del ciclo (Subdirección + Dirección)

1. **Deduplicación por causa raíz:** `bot:Subdirector 1` agrupa los registros de [plantillas/kaizen-friccion.md](plantillas/kaizen-friccion.md) y la telemetría liviana, descartando síntomas duplicados y ruido puntual.
2. **Selección estricta (máximo 1 a 3 mejoras):** Subdirección y `bot:Director General` aprueban únicamente **1 a 3 acciones concretas** de mayor retorno (PR al manual `kaizen-org`, mejora de plantilla, nuevo check determinista o propuesta de actualización de perfil en `perfiles-propuestos/`).
3. **Criterio explícito de verificación:** cada mejora aprobada define cómo se comprobará en las **3 entregas siguientes** que la fricción dejó de repetirse.
4. **Regla anti-bucle (convergencia obligatoria):** está prohibido re-emitir diagnósticos previos sin haber cerrado, medido o descartado formalmente la acción anterior asociada a esa misma causa raíz.
5. **Aprobación cuando toque gobernanza:** si una mejora implica modificar un `SOUL.md` real, crear/retirar un bot o cambiar permisos `MUY ALTO`, se presenta como propuesta al Owner vía `Needs you`.

---

## Reglas técnicas institucionalizadas

### Micro-retrospectiva Fase 1 → v0.2.0

Las siguientes reglas nacen de fricciones reales verificadas en el cierre de Fase 1 ([decisiones/0002-activacion-perfiles-bloque-b-y-fase2.md](decisiones/0002-activacion-perfiles-bloque-b-y-fase2.md)) y son de aplicación obligatoria en `local` y `windows-local`:

1. **Bootstrap Git compatible con Git <2.28:** inicializar repositorios nuevos con `git init && git symbolic-ref HEAD refs/heads/main` (en lugar de `git init -b main`) para garantizar compatibilidad en nodos con versiones antiguas de Git.
2. **Auditoría determinista de frontera sobre tres fuentes.** Todo verificador de frontera debe declarar explícitamente las fuentes que barre. [scripts/check_kaizen.py](scripts/check_kaizen.py) audita `git ls-files`, los parches de `git log -p --full-history` y `refs/tags` (taggers de tags anotados). Verifica también higiene e integridad documental sin recorrer `.git` con `os.walk` ni depender de `/proc` o módulos exclusivos de POSIX como `pwd`.

### Micro-retrospectiva Fase 2 → v0.3.0

Como ejemplo real de convergencia del bucle Kaizen durante la ejecución de Fase 2 ([decisiones/0003-ejecucion-fase2-especialistas-y-reglas-orca.md](decisiones/0003-ejecucion-fase2-especialistas-y-reglas-orca.md)), se institucionalizan las siguientes reglas técnicas:

3. **Frontera de mensajería en salas grupales y enlace de workers remotos (`--on <host>`):**
   - Desde salas grupales compartidas (`C-Level`), Orca restringe la mensajería directa `orca orchestration send --to bot:<nombre>` exclusivamente a los miembros de dicha sala; la coordinación con especialistas externos se realiza desde el Home Chat standalone de Subdirección (o sala operativa dedicada).
   - Al despachar workers remotos (`worker-start --on <host>`), se omite `--item` y `--environment`, enlazando el despacho devuelto inmediatamente en el nodo local con `orca bot item link <n> dispatch:<id>`.
4. **Política de artefactos efímeros descartables (`.atl/`) en limpieza de worktrees:**
   - La eliminación de directorios efímeros de sesión (`.atl/`) en limpiezas supervisadas queda estrictamente condicionada al cumplimiento simultáneo de las salvaguardas de [ROLES.md](ROLES.md): rama integrada en base con PR cerrado/mergeado, `0` cambios locales fuera de `.atl/`, `0` commits pendientes de push, `0` agentes abiertos o `idle`, `0` Items activos y comprobación de que el worktree no corresponde a un checkout canónico de lectura de una automatización vigente.
5. **Auditoría profunda de parches históricos y handles de workers estructurados en `check_kaizen.py`:**
   - [scripts/check_kaizen.py](scripts/check_kaizen.py) se refuerza con la inspección obligatoria de parches completos (`git log -p --full-history`) para detectar cualquier fuga histórica intermedia antes de publicación pública, y se amplía el patrón `orca_internal_handle` para interceptar identificadores de workers estructurados.

### Ciclo de Gobierno Kaizen #1 → v0.5.1

A partir de fricciones repetidas y verificadas en entregas cerradas (Items #11, #25, #27, #55, #58 y #59), se institucionalizan las siguientes reglas operativas con verificación explícita en las próximas 3 entregas:

6. **Precondición determinista de fast-forward y frontera en cuerpo de PR:**
   - Antes de integrar por fast-forward en un repositorio con frontera pública de identidad, verificar `python3 scripts/check_kaizen.py --check-ff origin/<rama-base> <sha40>` (`git merge-base --is-ancestor`, historia lineal sin commits de merge y frontera de commits limpia). Queda prohibido usar `--force` o `--force-with-lease` sobre la rama base: si la rama quedó desfasada, se rebasará y revalidará sobre el nuevo `head`.
   - Antes de crear o editar un PR público, auditar también el cuerpo del PR con `python3 scripts/check_kaizen.py --check-text <ruta-cuerpo-pr.md>` (0 correos personales, 0 UUIDs internos, 0 rutas privadas).
   - *Criterio de verificación (próximas 3 entregas):* `0` sobrescrituras accidentales de la rama base y `0` fugas de frontera en descripciones de PR.
7. **Brief con rutas del dato, prohibición de acciones destructivas/interactivas y reconciliación por unión:**
   - [plantillas/brief.md](plantillas/brief.md) incorpora en alcance las rutas/capas que atraviesa el dato cuando el cambio toca lógica o contratos, y en restricciones inviolables la prohibición de comandos destructivos o con prompt interactivo (`rm -rf`, `git reset --hard`, `git checkout --`, `Remove-Item -Recurse`, `push --force`), además de la reconciliación por unión si la rama base avanza (nunca `-X ours` ni `-X theirs`).
   - *Criterio de verificación (próximas 3 entregas):* `0` workers perdidos por prompts interactivos o comandos destructivos y `0` regresiones por resolución destructiva de conflictos.

### Ciclo diario Kaizen #2 → v0.5.3

8. **Higiene efímera.** Reutilizar worktrees por rol y encargo. Tras `worker_done` y el cierre o integración del PR, limpiar en cuanto se cumplan las cuatro salvaguardas de [ROLES.md](ROLES.md). Eliminar temporales propios antes de entregar. Toda automatización periódica comprueba primero si hay trabajo y cierra sesiones y terminales en toda salida.
   - *Criterio de verificación (próximas 3 entregas)* — revisar al cierre que no queden worktrees elegibles, temporales propios ni PTYs residuales y que las corridas sin señal terminen tras el precheck.
9. **Comandos y rondas de validación.** Ejecutar comandos directos en sandbox con argumentos literales compatibles con auto-approve por prefijo. Aislar cualquier excepción autorizada al mínimo indispensable. El coordinador corrige ambigüedades antes de relanzar y cuenta planes y revalidaciones dentro del tope de tres rondas por entregable.
   - *Criterio de verificación (próximas 3 entregas)* — revisar comandos y veredictos para confirmar cero bloques elevados en cadena, cero aprobaciones repetidas por wrappers evitables y cero cuartas rondas. Tras tres rondas sin `GO`, verificar el paso a arbitraje acotado.

### Ciclo diario Kaizen #3 → v0.5.4

10. **Cuotas y relevos.** Distribuir la coordinación larga entre cuotas independientes y abrir una conversación nueva al cambiar de harness.
    - *Criterio de verificación (próximas 3 entregas):* comprobar el harness efectivo de cada relevo y que ningún Item detenido siga en `in-progress`.
11. **Limpieza verificable.** Comprobar los temporales del autor y del juez y retirar los worktrees de lectura elegibles bajo las cuatro salvaguardas.
    - *Criterio de verificación (próximas 3 entregas):* acta y veredicto con limpieza confirmada, cero clones desechables, procesos residuales o worktrees elegibles pendientes.
12. **Base y frontera pública.** Vincular cada `GO` al par de SHAs evaluado, refrescar la base antes de empujar y auditar ramas y tags.
    - *Criterio de verificación (próximas 3 entregas):* comprobar que el par integrado conserva un `GO` vigente con CI verde y que `--check-refs` pasa en un clon completo actualizado del remoto público.

### Ciclo diario Kaizen #4 → v0.5.7

13. **Medición sana bajo CI co-ubicado.** Si el CI comparte host con los workers, limitar la concurrencia a 1 autor y 1 juez y medir con el host descargado. Un fallo inconclusivo (saturación o error de proveedor) ni aprueba, ni acusa, ni consume ronda.
    - *Criterio de verificación (próximas 3 entregas):* ningún `NO-GO` atribuido a un fallo no determinista en archivos distintos, ninguna ronda consumida por un error de proveedor y ninguna aprobación por agotamiento.
14. **Higiene garantizada y sin PTY ocioso.** Limpiar temporales y clones al salir por éxito o por fallo, retirar sin demora los worktrees de lectura en `HEAD` desligado con `0` commits sobre la base aunque haya otros PRs abiertos, y ejecutar las automatizaciones periódicas en modo no interactivo o terminando su propio proceso.
    - *Criterio de verificación (próximas 3 entregas):* cero temporales o clones tras una salida con error, cero worktrees de lectura elegibles retenidos por PRs ajenos y cero PTYs vivos ociosos tras una automatización periódica.
15. **Patrones de rutas privadas sin huecos.** La frontera pública detecta rutas con `/` y `\`, URIs `file:///`, rutas WSL y variaciones de mayúsculas, sin marcar rutas relativas.
    - *Criterio de verificación (próximas 3 entregas):* `check_kaizen.py --test` pasa con los casos positivos y negativos de rutas y ninguna ruta relativa legítima se marca como violación.

### Ciclo diario Kaizen #5 → v0.5.12

16. **Escaneo determinista de letras no latinas y orden del historial.** `check_kaizen.py` rechaza letras no latinas (por defecto y con `--check-text`) y un `## Sin publicar` ubicado debajo de una versión en `CHANGELOG.md`.
    - *Criterio de verificación (próximas 3 entregas):* `check_kaizen.py` y `--check-text` sobre el cuerpo del PR pasan con `0` letras no latinas y `CHANGELOG.md` conserva `## Sin publicar` solo arriba de las versiones o ausente.
17. **Estado vivo paginado y sin ocio.** Los Items con varias páginas de eventos llevan un puntero `--after <id>` al último evento, los identificadores efímeros se revalidan contra la fuente viva y una automatización recurrente verificada no queda en `in-progress`.
    - *Criterio de verificación (próximas 3 entregas):* ningún diagnóstico basado en la primera página de un Item paginado y ningún Item de automatización verificada ocioso en `in-progress`.
18. **Retención acotada, chat dedicado y preflight de CI.** Las automatizaciones conservan como máximo la versión vigente y una previa, usan conversación dedicada y no disparan turnos en vacío; antes de fusionar workflows se comprueba que cada `runs-on` exista y que la configuración local de herramientas esté excluida.
    - *Criterio de verificación (próximas 3 entregas):* ninguna ejecución encolada por una etiqueta de runner inexistente, ningún directorio local de herramientas rastreado y ningún artefacto de reversión por encima de dos versiones.

### Ciclo diario Kaizen #6 → v0.5.13

19. **Contrato binario de prechecks.** Todo precheck devuelve `exit 0` (hay trabajo ejecutable ahora o una condición que exige la intervención del turno: fallo indeterminado, fuente ilegible o bloqueo persistente que deba escalarse o reportarse) o `exit 1` (confirmado de forma determinista que no hay trabajo ejecutable en este ciclo: sin trabajo pendiente, o trabajo dependiente de un host remoto confirmado inaccesible con su espera ya registrada, sin exigir escalación todavía); cualquier otro código hace que el orquestador omita el turno. Fuera de sesión de bot, enumera y consulta cada bot de forma explícita y se prueba en entorno limpio antes de activarse.
    - *Criterio de verificación (próximas 3 entregas):* ningún precheck devuelve códigos distintos de `0` y `1`, ningún fallo de consulta queda oculto y ningún precheck depende de contexto de sesión implícito.
20. **Fast-forward, preflight de workflows y barrido de secretos.** En cualquier repositorio con identidad institucional se prefiere el fast-forward verificado frente al `squash` o `merge` de plataforma que reescribe el committer; los workflows se comprueban con `python3 scripts/check_kaizen.py --check-workflow <ruta>` antes de fusionarse; y la remediación de una credencial barre todo el repositorio sin imprimir valores antes de abrir el PR.
    - *Criterio de verificación (próximas 3 entregas):* ningún correo personal introducido por una integración de plataforma, ningún workflow sin disparador o sin job válido fusionado y ninguna remediación de credenciales con hallazgos pendientes tras la primera revisión.
21. **`Needs you` y `waiting` autosuficientes.** Cada escalación al Owner llega con su evidencia adjunta y sus pasos comprobados contra el entorno real, y el efecto de cualquier cambio manual se verifica antes de cerrar el Item; ningún Item en `waiting` por coordinación inter-bot o cierre de otro Item depende solo de un aviso informal.
    - *Criterio de verificación (próximas 3 entregas):* cada `Needs you` se resuelve en un solo turno con evidencia adjunta y todo Item en `waiting` por dependencia enlaza un recordatorio de respaldo `--once --by` con `--item <n>`.

### Ciclo diario Kaizen #7 → v0.5.14

22. **Prechecks idempotentes y fail-open por fuente parcial.** Evaluar la elegibilidad no muta marcas de aviso ni estado de deduplicación hasta que la corrida confirma el procesamiento, un fallo de lectura de una fuente degrada el barrido a `exit 0` indicando cuál, y el estado de rearmado se poda de entradas obsoletas ([FLUJO-Y-COMPUERTAS.md](FLUJO-Y-COMPUERTAS.md) §6).
    - *Criterio de verificación (próximas 3 entregas):* ninguna re-consulta de un precheck en la misma corrida cambia su resultado, ningún `continue` oculta una fuente ilegible y el archivo de estado no crece con entradas de candidatos inexistentes.
23. **`done-means` literal, mutación segura de PR y preflight tras actualizar CLIs.** Los briefs de cierre y medición copian el `done-means` sin añadir requisitos ajenos; las descripciones de PR y comentarios se editan desde fichero con destino explícito, respaldo y relectura; y tras actualizar una CLI o un gestor de paquetes se verifica `--version` y `command -v` en una shell nueva ([FLUJO-Y-COMPUERTAS.md](FLUJO-Y-COMPUERTAS.md) §8, [plantillas/brief.md](plantillas/brief.md) §8).
    - *Criterio de verificación (próximas 3 entregas):* ningún informe corregido por un criterio ajeno al `done-means`, ninguna descripción de PR vacía o truncada, ningún tráiler prohibido en un PR y ninguna CLI sin binario tras una actualización.
24. **Observabilidad de `dispatched`, `429`, `waiting` y sandbox.** Un `dispatched` sin salida tras más de 2× su duración esperada (o 2 h en wakes de respaldo) se verifica como anomalía, un `429` se registra como señal de capacidad, el ciclo diario audita los `waiting` huérfanos o vencidos y los comandos del runtime del orquestador se piden con ejecución autorizada sin rodear el sandbox ([FLUJO-Y-COMPUERTAS.md](FLUJO-Y-COMPUERTAS.md) §7 y §8).
    - *Criterio de verificación (próximas 3 entregas):* ningún `dispatched` sin salida asumido como espera, todo `429` presente en el diagnóstico de capacidad y ningún Item en `waiting` sin enlace activo o vencido tras el ciclo diario.

### Ciclo diario Kaizen #8 → v0.5.15

25. **Conciliación de tres fuentes, instaladores temporales y procesos zombi.** La higiene concilia en solo lectura el registro del orquestador, `git worktree list` y los directorios de worktrees en disco para detectar huérfanos no registrados sin borrar a ciegas, elimina los instaladores temporales y los directorios de QA vencidos una vez verificada la versión instalada, y cuenta los procesos zombi (`stat` `Z`) como señal de recursos ([FLUJO-Y-COMPUERTAS.md](FLUJO-Y-COMPUERTAS.md) §6).
    - *Criterio de verificación (próximas 3 entregas):* ningún directorio de worktree en disco ausente del registro sin reportar, ningún instalador temporal superado tras una actualización verificada y el recuento de procesos zombi presente en el diagnóstico de recursos.
26. **Escritor único y diff mínimo en scripts operativos compartidos.** Un solo escritor por traspaso relee el archivo vivo antes de editar, aplica un diff mínimo, conserva un respaldo acotado y re-ejecuta las invariantes activas (alcance, solo lectura, idempotencia y poda) antes de cerrar ([FLUJO-Y-COMPUERTAS.md](FLUJO-Y-COMPUERTAS.md) §6, [ROLES.md](ROLES.md)).
    - *Criterio de verificación (próximas 3 entregas):* ninguna corrección previa de un script operativo compartido revertida por una edición posterior y todas las invariantes activas re-ejecutadas antes del cierre.
27. **Acción ≠ acuse, integridad de salida y comandos amigables con auto-approve.** Actualizar un Item no responde una pregunta abierta de otro bot (siempre `reply` explícito), el ciclo diario audita `dispatch_failed` y salidas perdidas por agrupación de mensajes con una conversación dedicada por automatización, y las CLIs del runtime se invocan de forma directa, sin sustituciones de shell, separadas de los comandos puros de sandbox ([FLUJO-Y-COMPUERTAS.md](FLUJO-Y-COMPUERTAS.md) §7 y §8, [plantillas/relevo.md](plantillas/relevo.md)).
    - *Criterio de verificación (próximas 3 entregas):* ninguna pregunta inter-bot sin `reply` explícito con su Item ya resuelto, ninguna corrida programada sin salida publicada ni `dispatch_failed` sin diagnosticar y ninguna aprobación repetida causada por `$(...)` o por cadenas largas.

### Ciclo diario Kaizen #9 → v0.5.16

28. **Cuota en ciclos largos, balance de harness y rachas en vacío.** Una automatización periódica semanal o de mayor intervalo que falla por límite de uso o `dispatch_failed` no salta en silencio al siguiente ciclo largo (recuperación puntual `--once` o escalación), el diagnóstico de capacidad alerta cuando más del 50 % de las automatizaciones habilitadas comparten un harness y revisa las rachas de `skipped_precheck` de más de 7 días; el ciclo diario audita además los `firedWaits` retenidos más de 24 h y la coherencia de harness en `runsIn: chat` ([FLUJO-Y-COMPUERTAS.md](FLUJO-Y-COMPUERTAS.md) §7 puntos 12 y 13, [plantillas/relevo.md](plantillas/relevo.md)).
    - *Criterio de verificación (próximas 3 entregas):* ninguna automatización periódica larga con fallo de cuota sin recuperación puntual o escalación, ningún harness con más del 50 % de las automatizaciones habilitadas sin alerta, ninguna racha de `skipped_precheck` de más de 7 días sin revisar y ningún `firedWaits` retenido más de 24 h ni `runsIn: chat` con harness distinto al del chat destino.
29. **Higiene preventiva del directorio temporal.** El diagnóstico diario registra el total de entradas, su distribución por antigüedad (`<1d`, `1-7d`, `7-30d`, `>30d`) y los prefijos dominantes, verifica en disco la ausencia de lo declarado eliminado, los temporales propios usan subdirectorio con prefijo y TTL, y la poda del directorio compartido exige revisión explícita sin borrado masivo ciego ([FLUJO-Y-COMPUERTAS.md](FLUJO-Y-COMPUERTAS.md) §6).
    - *Criterio de verificación (próximas 3 entregas):* conteo, distribución por antigüedad y prefijos dominantes presentes en el diagnóstico de recursos, ningún directorio temporal de QA o clon declarado eliminado que siga en disco y ninguna poda masiva ciega del directorio compartido.
30. **Auditoría contra `origin/<base>` y compatibilidad en runners auto-alojados.** Las auditorías y los ciclos periódicos comparan el `HEAD` local con `origin/<base>` (o leen `origin/<base>:<ruta>`) antes de emitir hallazgos o citar reglas, y se verifica la arquitectura (`x86_64` o `arm64`) y las etiquetas antes de enviar actualizaciones de dependencias o workflows externos a runners auto-alojados, con runners hospedados si no son compatibles ([FLUJO-Y-COMPUERTAS.md](FLUJO-Y-COMPUERTAS.md) §4 y §8).
    - *Criterio de verificación (próximas 3 entregas):* ningún hallazgo de auditoría emitido desde un checkout atrasado sin comparar con `origin/<base>` y ninguna automatización de dependencias o workflow externo enviada a un runner auto-alojado sin comprobar arquitectura y etiquetas.

### Ciclo diario Kaizen #10 → v0.5.17

31. **Corte de bucle por misma clase de defecto y promoción desde Vía Directa.** Cualquier encargo en Vía Directa que (a) requiere una migración mayor de dependencias con adaptación de código, (b) cambia la configuración de runtime entre varios destinos de despliegue o (c) acumula `>= 2` rondas `NO-GO` se promueve a `ALTO` con Subdirección; si `>= 2` rondas consecutivas fallan por la misma clase de defecto, la siguiente corrección la elimina de forma determinista (contrato exacto, cálculo directo o lista blanca exacta), y agotada la ronda 3 el `Needs you` no recomienda una cuarta ronda sino el arbitraje acotado o el aplazamiento ([FLUJO-Y-COMPUERTAS.md](FLUJO-Y-COMPUERTAS.md) §2 y §5, [ROLES.md](ROLES.md)).
    - *Criterio de verificación (próximas 3 entregas):* ningún encargo con migración mayor, runtime multi-destino o `>= 2` rondas `NO-GO` que siga en Vía Directa, ninguna tercera ronda por la misma clase de defecto sin corrección determinista previa y ningún `Needs you` que recomiende una cuarta ronda.
32. **Prechecks de alcanzabilidad remota y diagnóstico sin falsos positivos.** Toda automatización dependiente de un entorno remoto emparejado comprueba su conectividad en el precheck (conforme a la regla 19: `exit 1` si no hay trabajo pendiente o si el trabajo depende de un host confirmado inaccesible y su espera ya quedó registrada sin turno LLM en vacío; `exit 0` si hay trabajo ejecutable ahora, si la alcanzabilidad es indeterminada o si el bloqueo persiste y debe escalarse o reportarse), el diagnóstico separa los vigías sanos de las automatizaciones inactivas o rotas, distingue los checks informativos o de facturación de las compuertas de CI bloqueantes y añade el almacenamiento de sesiones y scratch de `<ORCA_HOME>` al diagnóstico de recursos ([FLUJO-Y-COMPUERTAS.md](FLUJO-Y-COMPUERTAS.md) §6 y §7 punto 14).
    - *Criterio de verificación (próximas 3 entregas):* ningún turno LLM iniciado solo para descubrir un host remoto inaccesible, ninguna racha de `skipped_precheck` sana tratada como avería (ni una rota tratada como sana), ningún PR bloqueado por un check informativo y el volumen de sesiones y scratch presente en el diagnóstico de recursos.
33. **Evidencia de integración real, matriz de runtime y tiempo de ciclo medido.** Un encargo con salto mayor de dependencias o cambio de runtime exige un smoke de integración real y una matriz de alineación de runtime en todos los destinos (CI, contenedor o buildpack, descriptor del PaaS, `engines`, archivo de versión y tipos), y el tiempo de ciclo reportado se deriva de los timestamps reales del Item ([plantillas/brief.md](plantillas/brief.md) §7 y §8).
    - *Criterio de verificación (próximas 3 entregas):* ningún cierre de salto mayor basado solo en unitarios con mocks, ningún descriptor de despliegue con una versión de runtime distinta de la del resto de destinos y ningún tiempo de ciclo reportado que difiera de los timestamps de creación y cierre del Item.

### Ciclo diario Kaizen #11 → v0.5.18

34. **Observabilidad externa de `dispatch_failed` previo al turno 1 y checks externos opacos.** Una automatización que falla antes de arrancar no ejecuta las alertas de su propio prompt: el ciclo supervisor o diario audita desde fuera las corridas `dispatch_failed`, registra los fallos consecutivos (el umbral solo rige la escalación de cadencias diarias: en ciclos largos la recuperación se activa al primer fallo, punto 12) y no concentra las automatizaciones diarias críticas en un único harness sin plan de relevo o escalonado; un *commit status* opaco que declara bloqueantes sin anotaciones accesibles es `NO-GO` sin exención, mientras que un check informativo de cuota en `PENDING` se documenta y no bloquea si los checks funcionales están en verde ([FLUJO-Y-COMPUERTAS.md](FLUJO-Y-COMPUERTAS.md) §7 puntos 15 y 16, [plantillas/relevo.md](plantillas/relevo.md)).
    - *Criterio de verificación (próximas 3 entregas):* ninguna corrida `dispatch_failed` descubierta solo por la alerta de su propio prompt, ningún fallo consecutivo sin registrar, ningún PR aprobado con un check opaco bloqueante sin detalle y ningún PR bloqueado por un check de cuota en `PENDING` con los funcionales en verde.
35. **Automatizaciones globales en carpeta neutra, E2E sin nombres fijos y tasa de crecimiento de temporales.** Toda automatización global de mantenimiento corre en una carpeta neutra dedicada y cierra su propio terminal de forma diferida tras emitir su salida, los entornos E2E contenerizados no usan `container_name` estático y el diagnóstico de temporales registra también la tasa de crecimiento entre ciclos ([FLUJO-Y-COMPUERTAS.md](FLUJO-Y-COMPUERTAS.md) §6 y §8).
    - *Criterio de verificación (próximas 3 entregas):* ninguna automatización global anclada al worktree de una rama ajena o cerrada, ningún terminal ajeno cerrado por una automatización, ningún `container_name` fijo en entornos E2E nuevos y la tasa de crecimiento presente en el diagnóstico de temporales.
36. **Suites modulares y verificación sintáctica tras conflicto.** Se prefieren archivos de prueba por área frente a anexar a un monolito, tras resolver cualquier conflicto de `merge` o `rebase` se ejecuta de inmediato una verificación sintáctica o `lint` rápido antes de relanzar el CI completo, y los comandos son simples y reproducibles, compatibles con auto-approve ([FLUJO-Y-COMPUERTAS.md](FLUJO-Y-COMPUERTAS.md) §8, [plantillas/brief.md](plantillas/brief.md) §7).
    - *Criterio de verificación (próximas 3 entregas):* ningún conflicto resuelto sin verificación sintáctica previa al CI completo, ningún CI roto por cierres o llaves desplazados tras un conflicto y ninguna aprobación repetida por escapes o cadenas en línea frágiles.

### Ciclo diario Kaizen #12 → v0.5.19

37. **Ventana de enfriamiento por cuota y contención de cola en CI propio.** Ante un corte de cuota con marca de recuperación conocida, el coordinador registra una única ventana compartida por familia (`cooldown_until`) antes de despachar o apilar esperas, agrupa los encargos no bloqueantes para reanudarlos juntos y escalona las automatizaciones diarias críticas fuera de la franja pico; con runners propios pequeños y cola de al menos 3 veces su número se pausan los `rebase` y relanzamientos masivos, se prioriza el PR desbloqueador y los cambios solo de documentación o metadatos corren solo unitarios o reutilizan la ejecución completa del mismo árbol ([FLUJO-Y-COMPUERTAS.md](FLUJO-Y-COMPUERTAS.md) §7 punto 17 y §8, [plantillas/relevo.md](plantillas/relevo.md)).
    - *Criterio de verificación (próximas 3 entregas):* ninguna espera individual apilada sobre una familia con marca de recuperación conocida, ningún relevo por cuota sin su estado de `cooldown_until` y ningún rebase masivo lanzado con la cola de CI saturada.
38. **Cierre inmediato de PTYs de revisión y juez y saneamiento de registros huérfanos.** Todo worktree de revisión o de juez cierra su shell o PTY al emitir el veredicto final, la auditoría diaria reporta aparte los PTYs vivos sin agente, y tras retirar clones o worktrees temporales se ejecuta `git worktree prune` y se verifica con `git worktree list`, sin dejar tampoco instaladores temporales de versiones sustituidas ([FLUJO-Y-COMPUERTAS.md](FLUJO-Y-COMPUERTAS.md) §6, [plantillas/brief.md](plantillas/brief.md) §7).
    - *Criterio de verificación (próximas 3 entregas):* ningún PTY de revisión o juez vivo tras su veredicto, los PTYs sin agente contados aparte de los worktrees con rama viva y ningún registro de worktree huérfano hacia un directorio temporal.
39. **Balance de coordinación paralela, wakes vacíos e Items compuestos.** Con carga alta simultánea en un coordinador (por ejemplo, al menos 10 worktrees activos) y una Subdirección par ociosa con cuota, los frentes nuevos se delegan a esta; un wake con cola vacía se descarta con una línea de estado, sin reintentos ni escalaciones; y al integrarse la entrega principal de un Item con un seguimiento menor o diferido, se cierra el Item o se separa el seguimiento ([ROLES.md](ROLES.md), [FLUJO-Y-COMPUERTAS.md](FLUJO-Y-COMPUERTAS.md) §6).
    - *Criterio de verificación (próximas 3 entregas):* ningún frente nuevo abierto en un coordinador saturado habiendo una Subdirección par ociosa, ninguna escalación ruidosa por un wake con cola vacía y ningún Item en `in_progress` cuya entrega principal ya esté integrada.

### Ciclo diario Kaizen #13 → v0.5.20

40. **Un solo PR abierto por repositorio.** No se abre otro PR hasta que el abierto se integre o se descarte (salvo fallo grave de dinero, acceso o pérdida de datos, declarado en el Item); los hallazgos se corrigen en el mismo PR ([FLUJO-Y-COMPUERTAS.md](FLUJO-Y-COMPUERTAS.md) §6).
    - *Criterio de verificación (próximas 3 entregas):* ningún PR abierto con otro ya abierto en el repositorio salvo excepción declarada, y el máximo, la media y el tiempo de apertura a integración presentes en el diagnóstico.

### Ciclo diario Kaizen #14 → v0.5.21

41. **TTL por clase de temporal, registro de estado de la limpieza y cierre del ciclo de zombis.** Cada clase de temporal vence según su naturaleza (2 días los artefactos de verificación, 7 los marcadores de sesión, 30 como techo), toda limpieza automática periódica registra en cada corrida `exit_code`, `aborted`, `freed_mb` y fecha (una que aborta sin borrar es FALLIDA), los proyectos declaran el `trap ... EXIT` de sus suites y el diagnóstico cuenta como incumplimiento los directorios de prueba de más de 1 día, y 20 o más zombis son alerta con el padre identificado y, si el padre es un supervisor persistente que sigue sin recolectar a sus hijos tras avisar a su responsable, escalado a Bloque C para su reinicio controlado y programado ([FLUJO-Y-COMPUERTAS.md](FLUJO-Y-COMPUERTAS.md) §6).
    - *Criterio de verificación (próximas 3 entregas):* ningún directorio con prefijo de prueba de más de 1 día en el diagnóstico sin Item del proyecto dueño, ninguna limpieza periódica sin registro de estado de su última corrida ni con corrida abortada sin alarma, y ningún recuento de zombis de 20 o más sin alerta, y ningún supervisor persistente que siga sin recolectar tras el aviso sin escalado a Bloque C.

### Ciclo diario Kaizen #15 → v0.5.24

42. **La cadencia de una limpieza periódica no puede superar el TTL de su clase más corta.** Una limpieza semanal con una clase de 2 días de TTL no limita el pico, porque lo marca la cadencia (lo vencido se elimina tarde); el diagnóstico diario reporta todo incumplimiento de cadencia y lo escala a Bloque C para ajustar la frecuencia o añadir una pasada ligera diaria solo de la clase de QA, aunque el disco esté estable y nunca como borrado ciego; una proyección de superar el umbral de disco solo agrava la urgencia ([FLUJO-Y-COMPUERTAS.md](FLUJO-Y-COMPUERTAS.md) §6).
    - *Criterio de verificación (próximas 3 entregas):* ninguna limpieza periódica con cadencia mayor que el TTL de su clase más corta sin incumplimiento de cadencia reportado y escalado a Bloque C aunque el disco esté estable, y ningún incumplimiento resuelto con borrado ciego; la proyección de superar el umbral de disco no es condición para escalar.
