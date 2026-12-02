# Flujo de Trabajo y Compuertas de Calidad

Este documento regula cómo entra, se clasifica, se ejecuta, se valida, se integra y se desbloquea todo encargo en `kaizen-org`.

## 1. Clasificación de riesgo canónica

Todo encargo recibe un nivel de riesgo explícito antes de despacharse. Si un cambio eleva su impacto durante la ejecución, el nivel se promueve de inmediato.

| Nivel | Criterio y ejemplos concretos | Validación mínima | Autorización de cierre / integración |
| :--- | :--- | :--- | :--- |
| **`BAJO`** | Documentación interna, correcciones tipográficas, ajustes acotados en scripts/tests sin cambiar contratos ni datos. | Checks deterministas + 1 validación ciega independiente. | Subdirector responsable (conforme a Matriz de Autonomía). |
| **`MEDIO`** | Nueva funcionalidad acotada en 1 repo, refactor localizado, ajuste de plantillas/workflows o bugfix con impacto funcional controlado. | Checks deterministas + 1 validación ciega independiente sobre `head` exacto. | Subdirector responsable (Bloque B activo conforme a [MATRIZ-AUTONOMIA.md](MATRIZ-AUTONOMIA.md)). |
| **`ALTO`** | Cambios multi-repo, contratos públicos/API, seguridad, migraciones reversibles, automatizaciones críticas o cambios de gobernanza. | Checks deterministas + validación ciega reforzada (1 validador fuerte independiente + especialista `Pull request review`). | Subdirección + conocimiento de Dirección; escalamiento al Owner si hay excepción o disenso. |
| **`MUY ALTO`** | Operaciones destructivas o irreversibles, producción crítica, creación de repos remotos/visibilidad, cambios en `SOUL.md` reales, creación/retiro de bots permanentes, credenciales o infra crítica. | Checks deterministas + validación ciega reforzada + plan de reversión o contingencia explícito. | **Aprobación explícita obligatoria del Owner** (`Needs you`). |

---

## 2. Dos carriles de ejecución

### Carril A · Vía Ligera
- **Cuándo aplica:** riesgo `BAJO` o `MEDIO`, **1 solo repositorio**, sin cambios destructivos y sin ruptura de contratos externos.
- **Secuencia del tramo `MEDIO` (4 pasos directos):**
  1. **`brief` con decisiones ya resueltas.** El Item lo crea **directamente quien coordina** (el Subdirector responsable): en este carril no hay rutina Owner → DG → clasificación → handoff → Subdirección. El brief llega con las decisiones materiales ya tomadas y las preguntas agrupadas ([plantillas/brief.md](plantillas/brief.md)).
  2. **Autor en worktree hijo** (`orca orchestration worker-start --worktree new-child`), con criterios verificables y referencias `ruta:línea@sha`.
  3. **Checks deterministas + juez ciego.** Checks locales sobre el `head` exacto (tests, lint, frontera de seguridad, `LF`, [scripts/check_kaizen.py](scripts/check_kaizen.py), [scripts/check_evidencia.py](scripts/check_evidencia.py)) y después **1 Validación Ciega independiente** con la Línea Canónica `veredicto: GO|NO-GO · juez: <identidad/familia> · head: <sha40|sha256:64hex>` en la **línea 1** ([plantillas/veredicto.md](plantillas/veredicto.md)).
  4. **Integración segura + cierre del Item.** `git merge --ff-only <sha40>` en integración local o `gh pr merge --match-head-commit <sha40>` en PR remoto, y cierre del Item con micro-retrospectiva Kaizen ([plantillas/kaizen-friccion.md](plantillas/kaizen-friccion.md)).
- **Tramo `BAJO`:** mantiene esta misma secuencia de 4 pasos; lo único que cambia es la carga de validación exigida por la tabla de riesgo del §1 (checks deterministas + 1 validación ciega), sin alterar ninguna compuerta.
- **Regla de responsable único:** en un encargo `MEDIO` hay **un único responsable por conjunto de archivos**. Los hallazgos menores los corrige **directamente** ese responsable, sin rebote al autor, **manteniendo autor ≠ juez**: el juez sigue siendo un agente distinto e independiente.
- **Tope de 3 rondas de validación por entregable:** el protocolo completo (qué es una ronda, cuándo se admite cada una, qué ocurre al agotar la tercera y cómo se releva por cuota) está definido de forma inequívoca en el §5. Tope **duro**: agotada la tercera ronda sin `GO`, el entregable queda en `NO-GO` por agotamiento y pasa al arbitraje acotado, sin re-emisión indefinida. El arbitraje por desacuerdo solo se abre a partir de la tercera ronda, porque [MATRIZ-AUTONOMIA.md](MATRIZ-AUTONOMIA.md) (Bloque A) solo lo habilita con **más de dos rondas** de desacuerdo.
- **Lo que no se debilita:** Línea Canónica, caducidad automática del `GO` ante cualquier commit nuevo, independencia del juez, frontera de seguridad, Items con `done-means` y Bloques A/B/C de [MATRIZ-AUTONOMIA.md](MATRIZ-AUTONOMIA.md) siguen siendo igual de obligatorios.

### Carril B · Vía Completa
- **Cuándo aplica:** iniciativas multi-repo, funcionalidades nuevas con superficie de usuario o API, cambios de arquitectura o riesgo `ALTO` / `MUY ALTO`.
- **Secuencia:**
  1. Definición previa de alcance, contratos (`ruta:línea@sha`) y criterios de prueba verificables.
  2. Descomposición en Items tácticos independientes (con dependencias explícitas en Orca).
  3. Desarrollo orientado a pruebas (TDD cuando aplica) en worktrees hijo aislados.
  4. Checks deterministas completos (suite de pruebas, análisis estático, compatibilidad `local` / `windows-local`, frontera de seguridad).
  5. **Validación Ciega reforzada:** 1 validador fuerte independiente + revisión de `Pull request review` en `ALTO`; y **aprobación explícita del Owner** en `MUY ALTO`.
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

### Principio de Validación Ciega Real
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
2. Veredicto canónico `GO` vigente emitido por un juez distinto al autor sobre ese mismo `head`.
3. Permiso vigente según [MATRIZ-AUTONOMIA.md](MATRIZ-AUTONOMIA.md) (incluyendo aprobación del Owner si es Bloque C / `MUY ALTO`).
4. Árbol destino limpio y verificación exacta del commit al integrar:
   - En integración local: `git merge --ff-only <sha40>` (o rebase/fast-forward verificado con re-validación si cambia el SHA).
   - En Pull Request remoto: `gh pr merge --match-head-commit <sha40>` (nunca mergear un PR sin fijar el SHA exacto auditado).

Cumplidas las 4 condiciones, el Subdirector responsable o el especialista habilitado ejecuta la integración directamente y registra el SHA final en el Item.

---

## 5. Disponibilidad empírica, relevo formal y arbitraje acotado

### Sondeo de disponibilidad empírica
Antes de asignar cargas pesadas o validaciones críticas, el coordinador verifica la disponibilidad real de herramientas, nodos (`local` / `windows-local`) y agentes/cuotas en lugar de asumir disponibilidad teórica.

### Relevo formal ante corte de cuota o interrupción
Si un worker o validador se queda sin cuota o es interrumpido:
1. Se preserva el progreso limpio en Git y se redacta [plantillas/relevo.md](plantillas/relevo.md) con el `sha40` exacto, lo verificado y lo pendiente.
2. El coordinador reasigna a otro agente disponible evaluando la independencia **únicamente respecto al autor activo del entregable actual**, evitando bloqueos matemáticos heredados de historiales antiguos.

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
   - En riesgo `BAJO`, `MEDIO` y `ALTO`: decide el Subdirector responsable o un tercer validador independiente designado por Subdirección, dejando justificación verificable en el Item.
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
