# Flujo de Trabajo y Compuertas de Calidad

Este documento regula cómo entra, se clasifica, se ejecuta, se valida, se integra y se desbloquea todo encargo en `kaizen-org`.

## 1. Clasificación de riesgo canónica

Todo encargo recibe un nivel de riesgo explícito antes de despacharse. Si un cambio eleva su impacto durante la ejecución, el nivel se promueve de inmediato.

> **Desde `v0.5.0` ([ADR 0005](decisiones/0005-via-directa-v05.md)):** la *validación ciega independiente* (despacho de un juez que solo recibe el diff y el `brief`) se reserva a `ALTO` y `MUY ALTO`. En `BAJO` y `MEDIO` la compuerta es la verificación determinista más una revisión automática de otra familia de modelo.

| Nivel | Criterio y ejemplos concretos | Verificación / validación mínima | Autorización de cierre / integración |
| :--- | :--- | :--- | :--- |
| **`BAJO`** | Documentación interna, correcciones tipográficas, ajustes acotados en scripts/tests sin cambiar contratos ni datos. | Checks deterministas + **revisión cruzada automática** de otra familia de modelo (§2, Vía Directa). | Bot coordinador del encargo (`bot:Director General` o Subdirector, conforme a [MATRIZ-AUTONOMIA.md](MATRIZ-AUTONOMIA.md)). |
| **`MEDIO`** | Nueva funcionalidad acotada en 1 repo, refactor localizado, ajuste de plantillas/workflows o bugfix con impacto funcional controlado. | Checks deterministas + **revisión cruzada automática** de otra familia de modelo sobre `head` exacto (§2, Vía Directa). | Bot coordinador del encargo (Bloque B activo conforme a [MATRIZ-AUTONOMIA.md](MATRIZ-AUTONOMIA.md)). |
| **`ALTO`** | Cambios multi-repo, contratos públicos/API, seguridad, migraciones reversibles, automatizaciones críticas o cambios de gobernanza. | Checks deterministas + **validación ciega independiente** reforzada (1 validador fuerte independiente + especialista `Pull request review`). | Subdirección + conocimiento de Dirección; escalamiento al Owner si hay excepción o disenso. |
| **`MUY ALTO`** | Operaciones destructivas o irreversibles, producción crítica, creación de repos remotos/visibilidad, cambios en `SOUL.md` reales, creación/retiro de bots permanentes, credenciales o infra crítica. | Checks deterministas + **validación ciega independiente** reforzada + plan de reversión o contingencia explícito. | **Aprobación explícita obligatoria del Owner** (`Needs you`). |

---

## 2. Dos carriles de ejecución

### Carril A · Vía Directa (`BAJO` y `MEDIO`)
- **Cuándo aplica:** riesgo `BAJO` o `MEDIO`, **1 solo repositorio**, sin cambios destructivos y sin ruptura de contratos externos. Si durante la ejecución el riesgo sube a `ALTO`, o el cambio resulta multi-repo, se detiene y se promueve a Vía Completa (handoff a Subdirección con el SLA del §7).
- **Quién la ejecuta:** el bot que recibe el encargo —`bot:Director General` incluido— sin traspaso a Subdirección. El bot receptor es el **coordinador del encargo**.
- **Secuencia (4 pasos):**
  1. **Item y `brief` en el acto.** El coordinador clasifica el riesgo (ante duda, sube), crea el Item con `done-means` y redacta el `brief` con las decisiones ya resueltas ([plantillas/brief.md](plantillas/brief.md)). No hay handoff previo.
  2. **Worker autor en worktree hijo, dueño del PR.** El coordinador lanza directamente un worker `claude` o `codex` (§8) con `orca orchestration worker-start --agent <claude|codex> --worktree new-child --item <n>`. El worker implementa, corre los checks, abre el PR y **es dueño de ese PR hasta dejarlo listo**: checks verdes sobre el `head` y revisiones atendidas. El arranque del worker cuenta como acuse (§7).
  3. **Verificación determinista + revisión cruzada automática.** Sobre el `head` exacto se ejecutan los checks (CI, tests, lint, frontera de seguridad, `LF`, [scripts/check_kaizen.py](scripts/check_kaizen.py), [scripts/check_evidencia.py](scripts/check_evidencia.py)) y **una** revisión automática hecha por un agente de **otra familia de modelo** que la del autor (`claude` ↔ `codex`). Recibe diff/`head` + `brief` + salida de los checks, nunca la conversación del autor. Emite la **Línea Canónica simplificada** (abajo). El `brief` autoriza al worker a lanzar esa revisión, o la lanza el coordinador; en ambos casos el veredicto se adjunta **íntegro** al PR y el autor no lo edita.
  4. **Integración segura + cierre del Item.** Con las 4 condiciones del §4, el coordinador integra (`gh pr merge --match-head-commit <sha40>` en PR remoto o `git merge --ff-only <sha40>` en local), cierra el Item y registra la micro-retrospectiva Kaizen ([plantillas/kaizen-friccion.md](plantillas/kaizen-friccion.md)). El worker **nunca** integra su propio PR.
- **Línea Canónica simplificada (`BAJO`/`MEDIO`):** se conserva la **línea 1 canónica** (`veredicto: GO|NO-GO · juez: <identidad/familia> · head: <sha40>`), la `línea 2` `cierra:` al levantar un `NO-GO` y la **caducidad automática** del `GO` ante cualquier commit nuevo. Se simplifica el cuerpo: solo hallazgos materiales (bloqueantes) y hasta 3 recomendaciones (versión reducida de [plantillas/veredicto.md](plantillas/veredicto.md)); puede publicarse como revisión del PR o nota del Item en lugar de un fichero aparte. La familia del juez debe ser distinta a la del autor; si esa familia no tiene cuota, aplica el relevo del §5.
- **Hallazgos:** los corrige el **mismo worker dueño del PR** (responsable único del conjunto de archivos) y el `GO` previo caduca: se revalida sobre el `head` nuevo. **Autor ≠ juez, siempre.**
- **Tope de 3 rondas de revisión por entregable** (protocolo completo en el §5): agotada la tercera sin `GO`, `NO-GO` por agotamiento y arbitraje acotado del coordinador, sin re-emisión indefinida.
- **Lo que no se debilita:** Línea Canónica, caducidad del `GO`, independencia del revisor (otra familia), frontera de seguridad, worktree obligatorio (§8), Items con `done-means`, SLA de traspaso (§7) y Bloques A/B/C de [MATRIZ-AUTONOMIA.md](MATRIZ-AUTONOMIA.md).

### Carril B · Vía Completa (`ALTO`, `MUY ALTO` e iniciativas largas)
- **Cuándo aplica:** iniciativas **largas, multi-repo o multi-fase**, funcionalidades nuevas con superficie de usuario o API, cambios de arquitectura o riesgo `ALTO` / `MUY ALTO`. Es el **único** carril que pasa por Subdirección: el coordinador del encargo hace handoff a la Subdirección de Área con acuse en ≤2 h hábiles (§7).
- **Secuencia:**
  1. Definición previa de alcance, contratos (`ruta:línea@sha`) y criterios de prueba verificables.
  2. Descomposición en Items tácticos independientes (con dependencias explícitas en Orca). Cada Item táctico `BAJO`/`MEDIO` de 1 repo puede correr por la Vía Directa dentro de la iniciativa.
  3. Desarrollo orientado a pruebas (TDD cuando aplica) en worktrees hijo aislados, con worker dueño de su PR.
  4. Checks deterministas completos (suite de pruebas, análisis estático, compatibilidad `local` / `windows-local`, frontera de seguridad).
  5. **Validación ciega independiente reforzada:** 1 validador fuerte independiente + revisión de `Pull request review` en `ALTO`; y **aprobación explícita del Owner** en `MUY ALTO`.
  6. Integración segura sobre commit exacto + verificación post-entrega + cierre Kaizen.

---

## 3. Línea Canónica de Veredicto y Validación Ciega Real

### Línea Canónica de Veredicto (inviolable en línea 1)
Todo veredicto emitido por un validador o especialista inicia obligatoriamente en la **línea 1** con el formato exacto:

```text
veredicto: GO|NO-GO · juez: <identidad/familia> · head: <sha40|sha256:64hex>
```

Reglas asociadas:
- **Caducidad automática:** cualquier nuevo commit, amend o rebase cambia el `head` e **invalida automáticamente** todo `GO` anterior. No existe la aprobación *"por casi el mismo commit"*.
- **Cierre trazable de `NO-GO`:** cuando un veredicto subsana un `NO-GO` previo, debe incluir obligatoriamente en la **línea 2**:
  ```text
  cierra: <referencia-veredicto-previo>
  ```
- **Tipo de huella (`head`):** `sha40` para commits Git (regla general); `sha256:64hex` únicamente para artefactos inmutables fuera de Git.

### Principio de Validación Ciega Real (`ALTO` y `MUY ALTO`; en `BAJO`/`MEDIO` rige la revisión cruzada del §2)
- El validador independiente recibe **únicamente**:
  1. El artefacto o `git diff` del `head` exacto a evaluar.
  2. Los criterios de aceptación y restricciones del `brief`.
  3. La salida reproducible de los checks deterministas (que puede y debe volver a ejecutar).
- **Nunca recibe** el historial de conversación del autor, sus excusas, sus notas de intención ni recomendaciones del coordinador sobre qué veredicto emitir.
- El validador debe pertenecer a una identidad/agente distinto al autor (y preferiblemente familia de modelo distinta cuando haya disponibilidad empírica).

---

## 4. Merge seguro sin roles artificiales

`kaizen-org` elimina el anti-patrón de crear workers efímeros cuyo único propósito sea ejecutar un merge.

Un entregable solo puede integrarse cuando se cumplen **simultáneamente** las 4 condiciones:
1. Checks deterministas en verde sobre el `head` exacto.
2. Veredicto canónico `GO` vigente emitido por un juez distinto al autor sobre ese mismo `head` (en `BAJO`/`MEDIO`, la revisión cruzada automática de otra familia de modelo; en `ALTO`/`MUY ALTO`, la validación ciega reforzada).
3. Permiso vigente según [MATRIZ-AUTONOMIA.md](MATRIZ-AUTONOMIA.md) (incluyendo aprobación del Owner si es Bloque C / `MUY ALTO`).
4. Árbol destino limpio y verificación exacta del commit al integrar:
   - En integración local: `git merge --ff-only <sha40>` (o rebase/fast-forward verificado con re-validación si cambia el SHA).
   - En Pull Request remoto: `gh pr merge --match-head-commit <sha40>` (nunca mergear un PR sin fijar el SHA exacto auditado).

Cumplidas las 4 condiciones, el coordinador del encargo (`bot:Director General`, Subdirector responsable o especialista habilitado) ejecuta la integración directamente y registra el SHA final en el Item.

---

## 5. Disponibilidad empírica, relevo formal y arbitraje acotado

### Sondeo de disponibilidad empírica
Antes de asignar cargas pesadas o validaciones críticas, el coordinador verifica la disponibilidad real de herramientas, nodos (`local` / `windows-local`) y agentes/cuotas en lugar de asumir disponibilidad teórica.

### Relevo formal ante corte de cuota o interrupción
Si un worker, validador o bot receptor se queda sin cuota o es interrumpido (la detección y el plazo están en el §7):
1. Se preserva el progreso limpio en Git y se redacta [plantillas/relevo.md](plantillas/relevo.md) con el `sha40` exacto, lo verificado y lo pendiente.
2. El coordinador reasigna a otro agente o harness disponible evaluando la independencia **únicamente respecto al autor activo del entregable actual**, evitando bloqueos matemáticos heredados de historiales antiguos.

### Arbitraje acotado (cero deadlocks)
Ningún frente puede quedar congelado por un empate técnico o por indisponibilidad de una familia de modelos:
1. **Protocolo de rondas de validación (tope duro de 3 rondas por entregable).** Una *ronda* es una validación ciega completa sobre un `head` exacto que termina en un `GO` o en un `NO-GO` canónico. Este protocolo aplica el umbral de [MATRIZ-AUTONOMIA.md](MATRIZ-AUTONOMIA.md) (Bloque A), que es la norma superior: el **arbitraje acotado por desacuerdo solo se habilita con más de dos rondas** de desacuerdo, por lo que **ningún desacuerdo de la ronda 1 o de la ronda 2 puede abrir arbitraje**.
   - **Ronda 1 (siempre):** el juez independiente audita el `head` exacto y emite `GO` o `NO-GO`. Un `NO-GO` de la ronda 1 **no** agota por sí solo el entregable.
   - **Convergencia (condición para validar un `head` nuevo):** si el `NO-GO` deja **hallazgos materiales** ya **corregidos y verificables** en un `head` nuevo, hay **convergencia** y la ronda siguiente valida ese `head` corregido.
   - **Sin convergencia (parada del ping-pong):** si el autor mantiene el desacuerdo técnico o no subsana los hallazgos materiales, el mismo `head` **no** se reemite al mismo juez; el entregable queda en `NO-GO` y la ronda siguiente la emite **otro juez independiente** (se **prefiere** otra familia), con el objeto de acumular el umbral de más de dos rondas.
   - **Ronda 2 (admisible):** al agotarse la ronda 1. Con convergencia, la misma familia de juez revalida el `head` corregido (salvo que esté sin cuota, en cuyo caso se releva, punto 2 de este §5); sin convergencia, la emite otro juez independiente según el criterio anterior.
   - **Ronda 3 (última admisible):** al agotarse la ronda 2, con la misma lógica: con convergencia valida el `head` corregido; sin convergencia, otro juez independiente acumula el umbral de más de dos rondas.
   - **Agotamiento de la ronda 3 (fin del ping-pong y entrada al arbitraje):** si la ronda 3 tampoco emite `GO`, el entregable queda en **`NO-GO` por agotamiento** y pasa al **arbitraje acotado** de este §5: son **tres rondas de desacuerdo**, exactamente el umbral «más de dos rondas» de [MATRIZ-AUTONOMIA.md](MATRIZ-AUTONOMIA.md). **No existe ronda 4 ni re-emisión indefinida.**
   - **Relevo por cuota (vía prevista, no excepción):** si en cualquier momento la familia del juez objetivo se queda **sin cuota** o es interrumpida, se activa el **relevo formal** (punto 2 de este §5): otro validador independiente disponible audita el `head` nuevo y cierra el `NO-GO` previo (`cierra: <referencia-veredicto-previo>`) sin esperar indefinidamente el retorno de la familia original. La caída de cuota **no** es un `NO-GO` ni consume rondas.
2. **Caída de cuota de la familia que emitió `NO-GO`:** una vez subsanados los hallazgos en un nuevo `head`, otro validador independiente disponible puede auditar y cerrar el `NO-GO` previo (`cierra: <referencia-veredicto-previo>`), sin esperar indefinidamente el retorno de la familia original.
3. **Resolución vinculante:**
   - En riesgo `BAJO`, `MEDIO` y `ALTO`: decide el coordinador del encargo (`bot:Director General` o Subdirector responsable) o un tercer validador independiente designado por él, dejando justificación verificable en el Item.
   - En riesgo `MUY ALTO`: se escala al Owner vía `Needs you` (≤5 líneas de contexto, pregunta clara y opciones con recomendación).

---

## 6. Reglas de orquestación, mensajería y limpieza post-entrega

### Frontera de mensajería en salas grupales
Desde una sesión de sala grupal compartida (`C-Level`), Orca restringe `orca orchestration send --to bot:<nombre>` exclusivamente a miembros actuales de esa sala. Cuando Subdirección deba mensajear directamente a bots especialistas fuera de `C-Level`, la coordinación debe ejecutarse desde su Home Chat standalone (o sala operativa dedicada).

### Despacho y enlace de workers remotos (`--on <host>`)
Al despachar workers remotos sobre nodos secundarios con `orca orchestration worker-start --on <host>`, se debe omitir `--item <n>` (y `--environment`) en el comando de arranque. El vínculo con el Item se realiza inmediatamente después en el nodo coordinador ejecutando:
```text
orca bot item link <n> dispatch:<id>
```

### Higiene y política de artefactos efímeros (`.atl/`)
Tras la integración y cierre del Item, la higiene del worktree (`Workspace cleanup`) se ejecuta bajo las 4 salvaguardas estrictas ([ROLES.md](ROLES.md)). Si existen carpetas efímeras no versionadas generadas por herramientas de sesión (`.atl/`), pueden descartarse **únicamente** cuando se verifiquen simultáneamente: rama integrada en base con PR cerrado/mergeado, `0` cambios locales fuera de `.atl/`, `0` commits pendientes de push, `0` agentes abiertos o `idle`, `0` Items activos y confirmación de que el worktree no corresponde a un checkout canónico de lectura de una automatización vigente.

---

## 7. SLA de traspaso: acuse en ≤2 horas hábiles

Evidencia: en el piloto de la Fase 3 un handoff quedó **15 días** sin atender porque el bot receptor agotó la cuota de su modelo y nadie lo detectó. Ningún traspaso puede quedar mudo.

1. **Acuse obligatorio en ≤2 horas hábiles.** Todo handoff entre bots y todo despacho de worker exige un **acuse** del receptor: una respuesta explícita vinculada al Item o la transición del despacho a ejecución con una primera señal verificable (commit, nota de Item o estado de Orca). *Horas hábiles:* lunes a viernes dentro de la ventana laboral del Owner declarada en la memoria de Dirección.
2. **Quien delega crea la espera.** Al enviar el handoff, el emisor deja el Item en `waiting` declarando como evento despertador *«acuse de `<receptor>` antes de `<plazo>`»* y crea en Orca un recordatorio nativo con ese plazo. No existe handoff sin esa espera registrada. El emisor no hace sondeo activo (regla 5 de [CONSTITUCION.md](CONSTITUCION.md)): el recordatorio lo despierta.
3. **Sin acuse al vencer el plazo → escalamiento acotado.** Primero **un reintento** a otro bot o harness equivalente (por ejemplo, `claude` ↔ `codex`, o el Subdirector homólogo) con el mismo `brief`; si el reintento tampoco se acusa en otro plazo de 2 horas hábiles, se **escala al Owner** en `Needs you` (≤5 líneas de contexto, pregunta clara y opciones con recomendación) vía `bot:Director General`.
4. **Errores de cuota del harness receptor.** Un fallo de cuota, límite de uso o rechazo de modelo del receptor se detecta por **señales estructuradas** de Orca (estado y error del despacho, JSON del Item) —nunca por *screen-scraping*— y cuenta como **«sin acuse» inmediato**, sin esperar el plazo: se aplica el reintento del punto 3 y, si hace falta, el relevo formal del §5 ([plantillas/relevo.md](plantillas/relevo.md)). Si dos harness o bots seguidos fallan por cuota, se escala al Owner de inmediato. Cada caso se registra como señal Kaizen (`Relevos por cuota` y `acuses fuera de SLA` de [KAIZEN.md](KAIZEN.md)).
5. **Quien recibe también cumple.** El receptor acusa aunque no pueda empezar; si no puede aceptar el encargo lo devuelve con motivo en lugar de dejarlo en silencio.

---

## 8. Worktree obligatorio y elección de harness

### Worktree obligatorio
- **Todo cambio de código** (y todo cambio en un repositorio, manual incluido) se realiza en un **worktree aislado**: `orca orchestration worker-start --worktree new-child` o un worktree dedicado equivalente.
- **Está prohibido** editar, commitear o probar cambios sobre la rama principal del checkout canónico. El coordinador (Dirección o Subdirección) **no** edita en ningún checkout: lanza un worker.
- Una violación (cambio detectado en la rama principal del checkout fuera de una integración autorizada) es un incidente bloqueante y una señal Kaizen inmediata (Paso 3 de [KAIZEN.md](KAIZEN.md)).

### Elección de harness
- **Para workers de código se prefiere `claude` o `codex`.**
- **Autor y juez de familias distintas** en `BAJO`/`MEDIO` (revisión cruzada) y, siempre que haya disponibilidad empírica, también en `ALTO`/`MUY ALTO`.
- **No se usa `antigravity` simultáneamente como harness de autores y de jueces:** comparten cuota y un corte tumbaría ambos roles a la vez. Si se usa, es solo para uno de los dos roles y el otro se cubre con `claude` o `codex`.
