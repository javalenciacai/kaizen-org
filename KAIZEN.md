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
| **Lead time y acuses fuera de SLA** | Marcas de tiempo de Items, despachos y PR (JSON de Orca + Git), Paso 2.c | Traspasos lentos o mudos (SLA de ≤2 horas hábiles, §7 de [FLUJO-Y-COMPUERTAS.md](FLUJO-Y-COMPUERTAS.md)). |
| **Salud multiplataforma (`local` / `windows-local`)** | Checks de `LF`, ausencia de dependencias `/proc`, estado de especialistas de infra | Regresiones de portabilidad antes de que bloqueen entregas reales. |
| **Higiene de worktrees y ramas** | Reportes por evento de `Workspace cleanup` | Acumulación de ramas huérfanas o fallos en las 4 salvaguardas de limpieza. |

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

### Paso 2.b · Métricas base por entrega `MEDIO`

A partir de `v0.4.0` (ADR [0004](decisiones/0004-simplificacion-hibrida-v04.md)) cada entrega `MEDIO` (y, desde `v0.5.0`, `BAJO`) cerrada registra **5 métricas base**, siempre con fuente determinista (**JSON nativo de Orca + Git**), sin lectura de pantallas ni *screen-scraping*:

**Ventana de medición (convención única para las 5 métricas):** la ventana de cada entrega va del evento de **creación del Item** (apertura) al evento de **cierre del Item** (transición a `done`, una vez cumplido el `done-means`). Las 5 métricas se cuentan **dentro de esa misma ventana**, sin intervalos distintos por métrica.

**Eventos distinguidos dentro de la ventana:** el **primer despacho** es un evento **distinto** de la creación del Item —ocurre después— y por tanto **no abre la ventana**: se cuenta dentro de ella y se identifica con su **propia marca de tiempo** (JSON de Orca), sin atribuirle al Item un instante que no le corresponde.

| Métrica | Fuente determinista | Qué mide |
| :--- | :--- | :--- |
| **Dispatches** | Conteo de despachos del Item emitidos dentro de la ventana (JSON de Orca; el primer despacho se identifica con su propia marca de tiempo, sin abrir la ventana) | Volumen real de trabajo que una entrega exige de verdad. |
| **Rondas por evidencia incompleta** | Rondas de validación abiertas dentro de la ventana (JSON de Orca + veredictos canónicos en Git) | Cuántas vueltas hacen falta para que la evidencia quede completa. |
| **Workers perdidos** | Despachos sin cierre frente a despachos totales dentro de la ventana (JSON de Orca) | Entregas que hubo que retomar o relevar. |
| **Escalaciones al Owner** | Transiciones de Item a `needs-you` dentro de la ventana (JSON de Orca) | Vacíos de autoridad que llegan al Owner. |
| **Tiempo hasta el criterio real de cierre** | Marca de tiempo del cierre del Item menos la marca de tiempo de la **creación** del Item (JSON de Orca) | Cuánto se tarda, **desde la creación del Item**, hasta cumplir el `done-means` real. |

**Criterio de verificación:** en las **próximas 3 entregas** `MEDIO`, estas 5 métricas se registran y se comparan entre sí; el ciclo produce la primera línea base comparable y, a partir de ahí, cualquier retroceso se detecta.

> **Línea base inexistente:** el **Piloto A (Item 10)** no dejó línea base de tiempos por fase, por lo que **no existe un baseline histórico** con el que comparar: el primer ciclo de métricas **establece** la línea base desde cero.

### Paso 2.c · Lead time y SLA de traspaso (Vía Directa, `v0.5.0`)

A partir de `v0.5.0` ([ADR 0005](decisiones/0005-via-directa-v05.md)) cada entrega `BAJO`/`MEDIO` cerrada por la Vía Directa registra, con la misma ventana y las mismas fuentes deterministas (JSON de Orca + Git/PR, sin *screen-scraping*), estas métricas adicionales:

| Métrica | Fuente determinista | Qué mide |
| :--- | :--- | :--- |
| **Lead time por entrega (inicio → PR listo)** | Creación del Item (inicio) y marca de tiempo en que el PR cumple las condiciones de «listo»: abierto, checks verdes sobre el `head`, `GO` de la revisión cruzada vigente y revisiones atendidas (JSON de Orca + estado del PR) | Cuánto tarda de verdad una entrega hasta quedar lista para integrar, sin contar la espera de la integración. |
| **Latencia de arranque** | Creación del Item → primer acuse o primer despacho en ejecución (JSON de Orca) | Cuánto se pierde antes de que alguien trabaje. |
| **Acuses fuera de SLA** | Handoffs y despachos cuyo acuse supera 2 horas hábiles, o con error de cuota del harness receptor (JSON de Orca) | Traspasos mudos; cada caso es señal Kaizen inmediata. |

**Criterio de verificación:** en las **próximas 3 entregas** de Vía Directa se registran estas tres métricas junto a las 5 del Paso 2.b y se comparan; el primer ciclo **establece** la línea base (no existe histórica de lead time). **Convergencia:** si el lead time no baja frente al flujo previo —cuyo único dato disponible es el handoff del piloto de la Fase 3, que estuvo 15 días sin atender— o aparece algún traspaso sin acuse, la regla se ajusta en un nuevo ADR.

---

## Paso 3 · Ciclo de Gobierno Kaizen por Señal Acumulada

El Ciclo de Gobierno Kaizen **no se dispara por calendario ciego**, sino únicamente cuando se cumple al menos un **disparador de señal real**:

- Se completa un lote de entregas reales cerradas con registros Kaizen acumulados (por defecto, cada **5 a 10 entregas** con al menos 1 fricción registrada).
- Una misma **causa raíz se repite ≥ 2 veces** en entregas distintas.
- Ocurre un **incidente bloqueante**, fallo de frontera de seguridad o escalación crítica (incluidos un traspaso sin acuse tras el reintento o un cambio detectado en la rama principal de un checkout).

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
2. **Auditoría determinista de frontera sobre `git ls-files` + `git log`:** toda verificación automática de higiene (`UTF-8` + `LF`), integridad documental y frontera de publicación pública opera **exclusivamente** sobre `git ls-files` y `git log` —nunca recorriendo `.git` con `os.walk` ni dependiendo de `/proc` o módulos exclusivos de POSIX como `pwd`—. El verificador estándar de referencia es [scripts/check_kaizen.py](scripts/check_kaizen.py) (`python3 scripts/check_kaizen.py`).

### Micro-retrospectiva Fase 2 → v0.3.0

Como ejemplo real de convergencia del bucle Kaizen durante la ejecución de Fase 2 ([decisiones/0003-ejecucion-fase2-especialistas-y-reglas-orca.md](decisiones/0003-ejecucion-fase2-especialistas-y-reglas-orca.md)), se institucionalizan las siguientes reglas técnicas:

3. **Frontera de mensajería en salas grupales y enlace de workers remotos (`--on <host>`):**
   - Desde salas grupales compartidas (`C-Level`), Orca restringe la mensajería directa `orca orchestration send --to bot:<nombre>` exclusivamente a los miembros de dicha sala; la coordinación con especialistas externos se realiza desde el Home Chat standalone de Subdirección (o sala operativa dedicada).
   - Al despachar workers remotos (`worker-start --on <host>`), se omite `--item` y `--environment`, enlazando el despacho devuelto inmediatamente en el nodo local con `orca bot item link <n> dispatch:<id>`.
4. **Política de artefactos efímeros descartables (`.atl/`) en limpieza de worktrees:**
   - La eliminación de directorios efímeros de sesión (`.atl/`) en limpiezas supervisadas queda estrictamente condicionada al cumplimiento simultáneo de las salvaguardas de [ROLES.md](ROLES.md): rama integrada en base con PR cerrado/mergeado, `0` cambios locales fuera de `.atl/`, `0` commits pendientes de push, `0` agentes abiertos o `idle`, `0` Items activos y comprobación de que el worktree no corresponde a un checkout canónico de lectura de una automatización vigente.
5. **Auditoría profunda de parches históricos y handles de workers estructurados en `check_kaizen.py`:**
   - [scripts/check_kaizen.py](scripts/check_kaizen.py) se refuerza con la inspección obligatoria de parches completos (`git log -p --full-history`) para detectar cualquier fuga histórica intermedia antes de publicación pública, y se amplía el patrón `orca_internal_handle` para interceptar identificadores de workers estructurados.
