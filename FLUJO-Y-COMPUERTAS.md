# Flujo de Trabajo y Compuertas de Calidad

Este documento regula cómo entra, se clasifica, se ejecuta, se valida, se integra y se desbloquea todo encargo en `kaizen-org`.

## 1. Clasificación de riesgo canónica

Todo encargo recibe un nivel de riesgo explícito antes de despacharse. Si un cambio eleva su impacto durante la ejecución, el nivel se promueve de inmediato: pasar de `BAJO` a `MEDIO` mantiene la Vía Directa (1 repo); pasar a `ALTO`/`MUY ALTO`, o volverse multi-repo/multi-fase, lo lleva a Vía Completa con validación ciega independiente.

> **Desde `v0.5.0` (ADR [0005](decisiones/0005-via-directa-v05.md)):** la **validación ciega independiente** dedicada (juez despachado por Subdirección con Línea Canónica completa) rige solo para `ALTO` y `MUY ALTO`. En `BAJO` y `MEDIO` la independencia se cubre con verificación determinista + una revisión automática de otra familia de modelo.

| Nivel | Criterio y ejemplos concretos | Validación mínima | Autorización de cierre / integración |
| :--- | :--- | :--- | :--- |
| **`BAJO`** | Documentación interna, correcciones tipográficas, ajustes acotados en scripts/tests sin cambiar contratos ni datos. | Checks deterministas (CI, `check_kaizen`/`check_evidencia`) + 1 revisión automática de otra familia de modelo (Vía Directa, §2). | `bot:Director General` autoriza el merge (Matriz de Autonomía, Bloque B). |
| **`MEDIO`** | Nueva funcionalidad acotada en 1 repo, refactor localizado, ajuste de plantillas/workflows o bugfix con impacto funcional controlado. | Checks deterministas + 1 revisión automática de otra familia de modelo sobre el `head` exacto (Vía Directa, §2). | `bot:Director General` autoriza el merge (Bloque B activo conforme a [MATRIZ-AUTONOMIA.md](MATRIZ-AUTONOMIA.md)). |
| **`ALTO`** | Cambios multi-repo, contratos públicos/API, seguridad, migraciones reversibles, automatizaciones críticas o cambios de gobernanza. | Checks deterministas + **validación ciega independiente** reforzada (1 validador fuerte independiente + especialista `Pull request review`). | Subdirección + conocimiento de Dirección; escalamiento al Owner si hay excepción o disenso. |
| **`MUY ALTO`** | Operaciones destructivas o irreversibles, producción crítica, creación de repos remotos/visibilidad, cambios en `SOUL.md` reales, creación/retiro de bots permanentes, credenciales o infra crítica. | Checks deterministas + **validación ciega independiente** reforzada + plan de reversión o contingencia explícito. | **Aprobación explícita obligatoria del Owner** (`Needs you`). |

---

## 2. Dos carriles de ejecución

### Carril A · Vía Directa (`BAJO` y `MEDIO`)
- **Cuándo aplica:** riesgo `BAJO` o `MEDIO`, **1 solo repositorio**, cambio individual, sin cambios destructivos y sin ruptura de contratos externos. Sustituye a la antigua *Vía Ligera* de `v0.4.0`.
- **Quién coordina:** el **bot coordinador que recibe el encargo** (`bot:Director General` o un Subdirector) lo ejecuta de forma directa; los especialistas de Capa 2 no lanzan workers de código. **No hay traspaso a Subdirección**: se elimina el tramo Owner → DG → Subdirector → worker y el retorno por la misma cadena.
- **Secuencia (4 pasos):**
  1. **Item + `brief` con decisiones ya resueltas** ([plantillas/brief.md](plantillas/brief.md)): lo crea quien recibe el encargo, con `done-means` verificable.
  2. **Worker dueño del PR en worktree aislado.** Quien recibe el encargo lanza directamente un worker (`claude` o `codex`, §8) con `orca orchestration worker-start --worktree new-child --item <n>`. El worker **es dueño del PR hasta dejarlo listo**: abre el PR, mantiene los checks en verde y atiende las revisiones, sin handoffs intermedios. «Listo» significa: checks y CI en verde sobre el `head`, revisión automática sin hallazgos materiales abiertos y ningún pedido pendiente.
  3. **Verificación determinista + revisión automática de otra familia.** Checks sobre el `head` exacto (CI, tests, lint, frontera de seguridad, `LF`, [scripts/check_kaizen.py](scripts/check_kaizen.py), [scripts/check_evidencia.py](scripts/check_evidencia.py)) y **una** revisión automática emitida por un agente de **otra familia de modelo** que recibe solo diff/`head` + criterios del `brief` (nunca la conversación del autor). La revisión **no la solicita ni la elige el worker autor**: la asigna quien lanzó el worker (el coordinador) a un agente de otra familia —p. ej. el especialista `Pull request review`— o se dispara de forma determinista sobre el PR; el revisor recibe solo diff/`head` + criterios del `brief`. La **Línea Canónica se conserva, simplificada**: línea 1 `veredicto: GO|NO-GO · juez: <identidad/familia> · head: <sha40>`, línea 2 `cierra:` solo si levanta un `NO-GO`, y cuerpo mínimo (criterio → evidencia, hallazgos materiales, hasta 3 recomendaciones y nota de caducidad) según [plantillas/veredicto.md](plantillas/veredicto.md). Sin validación ciega dedicada ni despacho por Subdirección.
  4. **Aviso, merge autorizado y cierre.** El worker reporta el PR listo (`worker_done` con `sha40`, URL y evidencia). El **merge lo autoriza `bot:Director General`**, quien lo ejecuta con `gh pr merge --match-head-commit <sha40>` (PR remoto) o `git merge --ff-only <sha40>` (local); el worker se libera al emitir `worker_done`, salvo que el brief lo mantenga en `waiting` hasta la autorización; después cierre del Item con micro-retrospectiva Kaizen ([plantillas/kaizen-friccion.md](plantillas/kaizen-friccion.md)).
- **Regla de responsable único:** cada conjunto de archivos tiene **un único responsable** (el worker dueño del PR). Los hallazgos de la revisión los corrige directamente ese worker, **manteniendo autor ≠ juez**: quien corrige no se revisa a sí mismo.
- **Promoción automática a `ALTO` / Subdirección:** cualquier encargo en Vía Directa pasa a `ALTO` con coordinación de Subdirección cuando (a) requiere una migración mayor de dependencias con adaptación de código, (b) cambia la configuración de runtime entre varios destinos de despliegue o (c) acumula `>= 2` rondas `NO-GO`. La promoción no espera a la tercera ronda ni requiere nueva decisión del Owner.
- **Tope de 3 rondas de revisión por entregable:** el protocolo (§5) se conserva. Agotada la tercera ronda sin `GO`, el entregable queda en `NO-GO` por agotamiento y pasa al arbitraje acotado.
- **Plazo de arranque:** el traspaso al worker se cuenta con el SLA del §7 (no existe handoff muerto).
- **Lo que no se debilita:** caducidad automática del `GO` ante cualquier commit nuevo, independencia del revisor, frontera de seguridad, Items con `done-means`, worktree obligatorio (§8) y Bloques A/B/C de [MATRIZ-AUTONOMIA.md](MATRIZ-AUTONOMIA.md).

### Carril B · Vía Completa
- **Cuándo aplica:** riesgo `ALTO` / `MUY ALTO`, e **iniciativas largas, multi-repo o multi-fase** (funcionalidades nuevas con superficie de usuario o API, cambios de arquitectura). Es el único carril en el que interviene una **Subdirección**: descompone la iniciativa en entregas individuales; cada entrega `BAJO`/`MEDIO` resultante puede seguir la Vía Directa (lanzada por la propia Subdirección) y solo las `ALTO`/`MUY ALTO` exigen validación ciega independiente.
- **Secuencia:**
  1. Definición previa de alcance, contratos (`ruta:línea@sha`) y criterios de prueba verificables.
  2. Descomposición en Items tácticos independientes (con dependencias explícitas en Orca).
  3. Desarrollo orientado a pruebas (TDD cuando aplica) en worktrees hijo aislados.
  4. Checks deterministas completos (suite de pruebas, análisis estático, compatibilidad `local` / `windows-local`, frontera de seguridad).
  5. **Validación Ciega independiente reforzada:** 1 validador fuerte independiente + revisión de `Pull request review` en `ALTO`; y **aprobación explícita del Owner** en `MUY ALTO`.
  6. Integración segura sobre commit exacto + verificación post-entrega + cierre Kaizen.

---

## 3. Línea Canónica de Veredicto y Validación Ciega Real

### Línea Canónica de Veredicto (inviolable en línea 1)
Todo veredicto emitido por un validador o especialista inicia obligatoriamente en la **línea 1** con el formato exacto:

```text
veredicto: GO|NO-GO · juez: <identidad/familia> · head: <sha40|sha256:64hex>
```

Reglas asociadas:
- **Caducidad automática:** El `GO` cubre exclusivamente el par **`head` + base vigente** registrado en el veredicto. Si cambia el `head` (commit, amend o rebase) o avanza la rama base antes de integrar, el `GO` caduca automáticamente. Se exige revalidación independiente y CI en verde sobre el árbol combinado.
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
- **Alcance por riesgo (`v0.5.0`):** la **validación ciega independiente dedicada** (juez despachado por Subdirección, informe completo) es obligatoria solo en `ALTO` y `MUY ALTO`. En `BAJO` y `MEDIO` basta la **revisión automática de otra familia de modelo** (Vía Directa, §2), que recibe las mismas entradas ciegas (diff/`head` + criterios del `brief` + checks reproducibles) y emite la Línea Canónica simplificada. En ambos casos rigen la caducidad del `GO` y la regla autor ≠ juez.

---

## 4. Merge seguro sin roles artificiales

`kaizen-org` elimina el anti-patrón de crear workers efímeros cuyo único propósito sea ejecutar un merge.

Un entregable solo puede integrarse cuando se cumplen **simultáneamente** las 4 condiciones:
1. Checks deterministas en verde sobre el `head` exacto.
2. Veredicto canónico `GO` vigente emitido por un juez distinto al autor sobre ese mismo `head` (en `BAJO`/`MEDIO`: la revisión automática de otra familia de modelo, sin hallazgos materiales abiertos).
3. Permiso vigente según [MATRIZ-AUTONOMIA.md](MATRIZ-AUTONOMIA.md) (incluyendo aprobación del Owner si es Bloque C / `MUY ALTO`). En `BAJO`/`MEDIO` el merge lo **autoriza `bot:Director General`**.
4. Árbol destino limpio y verificación exacta del commit al integrar:
   - En integración local: `git merge --ff-only <sha40>` (o rebase/fast-forward verificado con re-validación si cambia el SHA).
   - En Pull Request remoto: `gh pr merge --match-head-commit <sha40>` (nunca mergear un PR sin fijar el SHA exacto auditado).
   - **Antes de empujar o de afirmar que no quedan identidades personales publicadas:** aplicar la regla de refresco y barrido de la subsección siguiente.
   - **Precondición obligatoria de fast-forward y frontera de identidad (repositorios públicos):** cuando se integre por fast-forward para preservar una única identidad institucional (`noreply@kaizen-org.local`) y evitar que un merge o squash de plataforma inyecte correos personales, comprobar previamente `git merge-base --is-ancestor origin/<rama-base> <sha40>` (o `python3 scripts/check_kaizen.py --check-ff origin/<rama-base> <sha40>`, exit `0`). **Prohibido** usar `--force` o `--force-with-lease` sobre la rama base: si la rama ya no es fast-forward, pedir rebase sobre la base vigente y re-validación independiente sobre el nuevo `head` (el `GO` previo caduca). Antes de publicar o editar un PR, verificar también la frontera de seguridad en su título y descripción (`python3 scripts/check_kaizen.py --check-text <ruta-cuerpo-pr.md>`).
   - **Identidad institucional en cualquier repositorio, público o privado:** en todo repositorio con identidad institucional de commits se prefiere la integración fast-forward verificada (`--check-ff`, sin `--force`) frente a `squash` o `merge` de plataforma cuando este reescribe el committer con un correo personal. Usa `gh pr merge --match-head-commit <sha40>` únicamente cuando esa vía preserve la identidad institucional acordada.

Cumplidas las 4 condiciones, ejecuta la integración directamente quien la autoriza o el ejecutor habilitado por la Matriz: el Subdirector responsable en `ALTO`; en `BAJO`/`MEDIO` el `bot:Director General` o, por su instrucción expresa, el worker dueño del PR si sigue vivo en `waiting` (nunca un worker creado solo para mergear). Se registra el SHA final en el Item.

### Regla de frontera al empujar: refrescar, comprobar la base y barrer todas las refs

**Regla.** Antes de empujar a un repositorio con frontera pública declarada (`0` correos personales):
1. **Refresca el clon, referencias y checkout:** `git fetch --prune --tags` actualiza las referencias remotas, pero no el checkout, y el script que ejecutas sigue siendo el del checkout. Actualiza también el checkout a la base vigente, por ejemplo `git checkout <base> && git pull --ff-only`, antes de ejecutar nada.
2. **Comprueba que la base es ancestro del head:** `git merge-base --is-ancestor <base> <head>`. Si falla, no empujes desde ese clon: rebasa sobre la base vigente y revalida. Esta regla no contradice la prohibición de `--force` y `--force-with-lease` sobre la rama base, y la integración por fast-forward sigue siendo la única vía.
3. **Barre autores, committers y taggers en todas las refs publicadas**, no solo en la rama principal: ramas locales, ramas remotas y tags del clon recién refrescado, con `--repo` apuntando al repositorio que quieres comprobar.

**Nota de lectura: auditar contra `origin/<base>`.** En auditorías y ciclos periódicos, antes de emitir hallazgos o citar reglas vigentes, compara el `HEAD` local con `origin/<base>` (por ejemplo, `git rev-list --left-right --count HEAD...origin/<base>`) o lee directamente `origin/<base>:<ruta>` con `git show`. Un checkout atrasado produce diagnósticos desactualizados que citan reglas ya reemplazadas. Esto complementa el paso 1 de la regla de empuje, sin sustituirlo.

**Por qué los taggers.** Una etiqueta firmada con identidad personal publica el correo aunque los commits no lo traigan: el tagger es metadato del objeto tag, no del commit. Por eso el barrido de commits no basta.

**Motivo: tres incidentes medidos.** El motivo no es evitar un `--force`: un clon viejo puede republicar historial que ya se dio por retirado. Por eso hay que refrescar para conocer el estado real y barrer todas las refs para ver si quedó algo expuesto.
- **Clones viejos.** Tras reescribir el historial público de tres repos para retirar un correo personal, los clones locales se quedaron en la historia antigua. El clon canónico de `kaizen-org` estaba **40 commits atrasado**. Se midió que un push normal a una rama nueva desde un clon viejo vuelve a dejar alcanzable, desde esa rama, el commit con la identidad personal, sin `--force`.
- **Una afirmación insuficiente.** «No hay correo en el `main`» no es «no hay correo en lo publicado». Tras la reescritura, `main` estaba limpio, pero quedaban **dos ramas remotas** cuyo head no era ancestro de la historia reescrita y **un tag con tagger personal**.
- **Un refresco a medias.** El clon local del repo del método estaba en `8549b97`, un commit por detrás de `main`, y su script no tenía `--check-refs`. Tras `git fetch` seguía sin tenerlo: apareció solo al actualizar el checkout, porque el flag lo añadió `6d97699`. Un clon «refrescado» a medias hace creer que tienes la herramienta nueva y no la tienes.

**Comprobación (la herramienta del repo, no una instrucción suelta).**
- Las opciones comprueban por defecto el repositorio que contiene el script, no el directorio desde el que lo lanzas. Con `--repo <ruta>` apuntas al repositorio destino: `python3 scripts/check_kaizen.py --check-refs --repo <ruta-del-repo>`. La salida termina con la ruta comprobada, tanto si pasa como si falla: léela. Los modos `--test`, `--check-refs`, `--check-ff`, `--check-text` y `--check-workflow` son excluyentes, y `--repo` solo se admite con `--check-refs` o `--check-ff`: otra combinación se rechaza con un error.
- `python3 scripts/check_kaizen.py --check-ff <base> <head> --repo <ruta-del-repo>` verifica la ascendencia y falla con `[ff:not_ancestor]`. Compara un par: repítelo con cada rama remota que quede publicada.
- `python3 scripts/check_kaizen.py --check-refs --repo <ruta-del-repo>` barre autores, committers, mensajes y taggers de tags anotados en las ramas locales, las ramas remotas y los tags que el clon tiene. No hace el `fetch`: refresca antes, o el barrido no verá lo que no se trajo.
- `python3 scripts/check_kaizen.py --test` ejecuta las pruebas en memoria de las comprobaciones, incluida la resolución de `--repo`.

---

## 5. Disponibilidad empírica, relevo formal y arbitraje acotado

### Sondeo de disponibilidad empírica
Antes de asignar cargas pesadas o validaciones críticas, el coordinador verifica la disponibilidad real de herramientas, nodos (`local` / `windows-local`) y agentes/cuotas en lugar de asumir disponibilidad teórica.

### Relevo formal ante corte de cuota o interrupción
Si un worker o validador se queda sin cuota o es interrumpido:
1. Se preserva el progreso limpio en Git y se redacta [plantillas/relevo.md](plantillas/relevo.md) con el `sha40` exacto, lo verificado y lo pendiente.
2. El coordinador reasigna a otro agente disponible evaluando la independencia **únicamente respecto al autor activo del entregable actual**, evitando bloqueos matemáticos heredados de historiales antiguos.

### Arbitraje acotado (cero deadlocks)
Ningún frente puede quedar congelado por un empate técnico o por indisponibilidad de una familia de modelos (el protocolo aplica a la validación de `ALTO`/`MUY ALTO` y a la revisión automática de `BAJO`/`MEDIO`):
1. **Protocolo de rondas de validación (tope duro de 3 rondas por entregable).** Una *ronda* es una revisión automática de otra familia (`BAJO`/`MEDIO`) o una validación ciega completa (`ALTO`/`MUY ALTO`) sobre un `head` exacto que termina en un `GO` o en un `NO-GO` canónico. Este protocolo aplica el umbral de [MATRIZ-AUTONOMIA.md](MATRIZ-AUTONOMIA.md) (Bloque A), que es la norma superior: el **arbitraje acotado por desacuerdo solo se habilita con más de dos rondas** de desacuerdo, por lo que **ningún desacuerdo de la ronda 1 o de la ronda 2 puede abrir arbitraje**.
   - El tope de 3 rondas por entregable incluye planes y revalidaciones. Cambiar de juez, worktree o `head` no reinicia el conteo. Antes de relanzar, el coordinador corrige los criterios ambiguos del brief.
   - **Ronda 1 (siempre):** el juez independiente audita el `head` exacto y emite `GO` o `NO-GO`. Un `NO-GO` de la ronda 1 **no** agota por sí solo el entregable.
   - **Convergencia (condición para validar un `head` nuevo):** si el `NO-GO` deja **hallazgos materiales** ya **corregidos y verificables** en un `head` nuevo, hay **convergencia** y la ronda siguiente valida ese `head` corregido.
   - **Sin convergencia (parada del ping-pong):** si el autor mantiene el desacuerdo técnico o no subsana los hallazgos materiales, el mismo `head` **no** se reemite al mismo juez; el entregable queda en `NO-GO` y la ronda siguiente la emite **otro juez independiente** (se **prefiere** otra familia), con el objeto de acumular el umbral de más de dos rondas.
   - **Ronda 2 (admisible):** al agotarse la ronda 1. Con convergencia, la misma familia de juez revalida el `head` corregido (salvo que esté sin cuota, en cuyo caso se releva, punto 2 de este §5); sin convergencia, la emite otro juez independiente según el criterio anterior.
   - **Ronda 3 (última admisible):** al agotarse la ronda 2, con la misma lógica: con convergencia valida el `head` corregido; sin convergencia, otro juez independiente acumula el umbral de más de dos rondas.
   - **Agotamiento de la ronda 3 (fin del ping-pong y entrada al arbitraje):** si la ronda 3 tampoco emite `GO`, el entregable queda en **`NO-GO` por agotamiento** y pasa al **arbitraje acotado** de este §5: son **tres rondas de desacuerdo**, exactamente el umbral «más de dos rondas» de [MATRIZ-AUTONOMIA.md](MATRIZ-AUTONOMIA.md). **No existe ronda 4 ni re-emisión indefinida.**
   - **Corte de bucle por misma clase de defecto:** si `>= 2` rondas consecutivas emiten `NO-GO` por la misma clase de defecto (por ejemplo, parches heurísticos sucesivos de patrones sobre un espacio de entrada no acotado), la siguiente corrección elimina la clase de forma determinista (contrato exacto, cálculo directo o lista blanca exacta) antes de pedir una nueva ronda. Reparchear el mismo patrón no es una corrección válida.
   - **Sin «cuarta ronda» recomendada:** agotada la ronda 3, la escalación por `Needs you` nunca ofrece una cuarta ronda como opción recomendada. Dirige al arbitraje acotado (tercer validador independiente o Subdirección, punto 4) o al aplazamiento explícito del entregable.
   - **Relevo por cuota (vía prevista, no excepción):** si en cualquier momento la familia del juez objetivo se queda **sin cuota** o es interrumpida, se activa el **relevo formal** (punto 2 de este §5): otro validador independiente disponible audita el `head` nuevo y cierra el `NO-GO` previo (`cierra: <referencia-veredicto-previo>`) sin esperar indefinidamente el retorno de la familia original. La caída de cuota **no** es un `NO-GO` ni consume rondas.
2. **Medición sana bajo CI co-ubicado y fallo inconclusivo de medición.**
   - *Medición sana:* antes de pedir `GO` o de re-ejecutar checks, se comprueba si el runner de CI comparte host con los workers. Si lo comparte, se limita la concurrencia a 1 autor y 1 juez a la vez y se mide con la máquina descargada, sin otros CI pesados en el mismo runner.
   - *Fallo inconclusivo:* la saturación del host con fallos no deterministas en archivos distintos, o un error de proveedor del juez, **no aprueba, no acusa al cambio y no consume ronda** del tope de 3. Se remide sobre el mismo `head` con el host descargado o, si el proveedor repite el fallo, se releva de familia (punto 1, relevo por cuota). Mientras la línea 1 siga en `GO|NO-GO`, **nunca se aprueba por agotamiento**.
3. **Caída de cuota de la familia que emitió `NO-GO`:** una vez subsanados los hallazgos en un nuevo `head`, otro validador independiente disponible puede auditar y cerrar el `NO-GO` previo (`cierra: <referencia-veredicto-previo>`), sin esperar indefinidamente el retorno de la familia original.
4. **Resolución vinculante:**
   - En riesgo `BAJO`, `MEDIO` y `ALTO` (regla 6 de [CONSTITUCION.md](CONSTITUCION.md)): decide **Subdirección o un tercer validador independiente**, con justificación verificable en el Item. En `ALTO` lo designa o ejerce el Subdirector responsable; en `BAJO`/`MEDIO` por Vía Directa `bot:Director General` **solo designa** al tercer validador independiente (o deriva a una Subdirección): **no arbitra él mismo** el fondo técnico.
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

### Cierre de recursos efímeros
- Tras `worker_done` y la integración o cierre del PR, el coordinador marca cada worktree `new-child` de autor o juez para cierre y purga inmediata bajo las cuatro salvaguardas de [ROLES.md](ROLES.md).
- Cada worker elimina los archivos, directorios y clones desechables que creó (incluidos los de `mktemp -d`) antes de emitir `worker_done`. El coordinador elimina los suyos antes de cerrar la corrida y verifica en el acta y el veredicto la declaración de limpieza de temporales y clones desechables antes de cerrar el Item.
- La limpieza de temporales y clones se garantiza al salir por éxito **o por fallo** (`trap ... EXIT` en shell, `try/finally` en Python): un fallo a mitad de corrida no deja `mktemp -d` ni clones sin borrar.
- Toda automatización con TUI o sesión persistente debe terminar el proceso real al salir y comprobar que terminó. Un texto de despedida no acredita el cierre.
- Una automatización periódica se ejecuta en modo no interactivo o termina explícitamente su propio proceso al concluir. No delega el cierre del PTY a la corrida siguiente.
- Toda automatización periódica comienza con un precheck barato. Si no hay señal de trabajo, termina sin reintentos en bucle. En toda salida, incluso por error o sin señal, cierra sus sesiones y terminales sin dejar PTYs vivos.
- **Retención acotada de artefactos de reversión y prechecks accionables:** toda automatización que descarga paquetes o copias de reversión conserva como máximo la versión vigente y una previa inmediata, y purga el resto en la misma corrida. Su precheck comprueba cambio real o candidatos elegibles en lugar de disparar turnos en vacío.
- **Contrato binario de prechecks y ejecución sin sesión:** el orquestador omite cualquier precheck con salida distinta de `0` (`skipped_precheck`), por lo que el contrato es binario. `exit 0` significa que hay trabajo ejecutable ahora **o** una condición que exige la intervención del turno (fallo indeterminado, fuente ilegible o bloqueo persistente que deba escalarse o reportarse; *fail-open* real: nunca se ocultan errores). `exit 1` significa que se confirmó de forma determinista que no hay trabajo ejecutable en este ciclo (sin trabajo pendiente, o trabajo dependiente de un host remoto confirmado inaccesible cuya espera ya quedó registrada en metadatos o log sin exigir escalación todavía) y el turno se omite. Está prohibido devolver otros códigos (por ejemplo `exit 2`) esperando continuar. Al correr fuera de una sesión de bot, el precheck enumera los bots y consulta cada uno de forma explícita (`--bot "<nombre>"`) en lugar de depender de contexto implícito o de `--everyone`, y se prueba en un entorno limpio, sin variables de sesión, antes de activarse.
- **Prechecks idempotentes, fail-open por fuente parcial y estado podado:**
  1. **Evaluar no muta.** Decidir la elegibilidad (`exit 0` o `exit 1`) no modifica marcas de aviso (`lastReportedAt`), contadores ni estado de deduplicación o rearmado. Esas marcas se registran solo en una fase aparte (por ejemplo, con un flag explícito) que la corrida invoca después de confirmar que procesó el candidato. Una nueva consulta en la misma corrida debe devolver el mismo resultado que la primera; de lo contrario el agente omite el trabajo real.
  2. **Un fallo parcial degrada a `exit 0`.** En un barrido de varias fuentes (por bot, por repositorio o por cuenta), ningún error de lectura de una fuente se silencia con `continue`. Cualquier fuente que no se pudo leer hace que el resultado global sea `exit 0` e indica cuál no se pudo verificar.
  3. **Poda del estado.** El archivo de estado de deduplicación o rearmado descarta en cada escritura las entradas cuya fuente o candidato ya no existe, y las que superan una antigüedad máxima declarada en el propio precheck, para que no crezca sin límite.
- **Precheck de alcanzabilidad remota:** toda automatización que depende de un entorno remoto emparejado incluye en su precheck una comprobación barata de conectividad (por ejemplo, un `ping` o un sondeo de conexión con tiempo de espera corto), conforme al contrato binario de la viñeta anterior, en este orden: (1) si no hay trabajo ejecutable en este ciclo porque no hay trabajo pendiente, `exit 1`, esté o no accesible el host; (2) si el trabajo pendiente depende del host y este se confirma inaccesible, registra la espera en metadatos o log sin arrancar un turno LLM en vacío y no hay trabajo ejecutable en este ciclo: `exit 1`, salvo que el bloqueo persista y deba escalarse o reportarse, en cuyo caso `exit 0`; (3) si hay trabajo ejecutable ahora (trabajo pendiente y host alcanzable), o la alcanzabilidad no se pudo determinar con certeza, `exit 0`.
- **Aislamiento de chat en automatizaciones periódicas:** las automatizaciones periódicas se ejecutan en una conversación nueva o dedicada, para evitar colisiones por respuestas agrupadas que impidan publicar su resultado.
- **Conciliación de worktrees en tres fuentes (solo lectura):** una limpieza que lee solo el registro del orquestador deja invisibles los directorios de worktrees creados fuera de él (a veces varios GiB). El barrido de higiene cruza tres fuentes: (1) el registro del orquestador, (2) `git worktree list` en cada repositorio y (3) los directorios de worktrees presentes en disco. Los directorios que aparecen en disco pero no en las otras dos fuentes se reportan como huérfanos no registrados, con su tamaño. Esta conciliación **no borra nada**: la eliminación de un huérfano exige después las cuatro salvaguardas de [ROLES.md](ROLES.md) y una decisión explícita, nunca un borrado masivo ciego.
- **Limpieza post-instalación de instaladores temporales:** una vez verificada la versión instalada (`<cli> --version` y `command -v` en una shell nueva, §8), la automatización o el worker que descargó el paquete instalador temporal lo elimina en la misma corrida, junto con los directorios de QA vencidos que creó. Los instaladores superados no se acumulan en el directorio temporal.
- **Procesos zombi como señal de higiene:** el diagnóstico de recursos cuenta los procesos con `stat` `Z` (por ejemplo, `ps -eo stat= | grep -c '^Z'`) y registra el total y su proceso padre. Un recuento que crece indica un proceso persistente que no recolecta a sus hijos (*reaping*); se reporta al responsable de ese proceso y se resuelve reiniciándolo o con un recolector de hijos, nunca matando procesos a ciegas.
- **Higiene preventiva del directorio temporal:** el diagnóstico diario de recursos registra el total de entradas del directorio temporal, su distribución por antigüedad (`<1d`, `1-7d`, `7-30d`, `>30d`) y los prefijos dominantes, y verifica en disco que no existan los directorios temporales de QA ni los clones que se declararon eliminados. Los temporales propios se crean en un subdirectorio con prefijo propio y TTL acotado. Cualquier poda del directorio temporal compartido fuera del propio proceso exige revisión explícita y nunca un borrado masivo ciego.
- **Automatizaciones globales de mantenimiento en carpeta neutra y cierre diferido:** toda automatización global de mantenimiento (higiene, diagnóstico, conciliación) corre en una carpeta neutra dedicada a ella, nunca anclada al worktree de una rama de funcionalidad ajena o ya cerrada: ese anclaje retiene el worktree, bloquea su purga bajo las salvaguardas de [ROLES.md](ROLES.md) y arrastra una rama que no le corresponde. Tras emitir su salida (nunca antes: una automatización que se cierra a sí misma antes de reportar pierde el resultado), aplica un cierre diferido de su propio terminal; cierra solo terminales propios e inactivos y jamás los ajenos.
- **Tasa de crecimiento de los temporales:** además del tamaño total, el diagnóstico diario compara el volumen del directorio temporal con el del ciclo anterior y registra la tasa de crecimiento entre ciclos. Un crecimiento sostenido o acelerado se reporta aunque el total siga bajo el umbral, porque anticipa el llenado del disco antes de que el total lo muestre.
- **Almacenamiento interno del orquestador:** el diagnóstico diario de recursos añade el volumen de sesiones y de scratch dentro del directorio de estado del orquestador (`<ORCA_HOME>`), junto con los temporales, los worktrees, el disco, la memoria, los procesos zombi y la red. Un crecimiento sostenido se reporta al responsable del orquestador; no se purga a ciegas.
- **Escritor único y diff mínimo en scripts operativos compartidos:** cuando varios bots modifican en secuencia el mismo script operativo compartido (fuera de git o en estado local), la segunda edición puede revertir en silencio correcciones previas (filtros de alcance, guardas de solo lectura, poda de estado). Por eso: (1) cada traspaso designa **un solo escritor** del script; (2) ese escritor **relee el archivo vivo justo antes de editar** y compara con la base que recibió; (3) aplica un **diff mínimo** sobre el archivo vivo, sin reescribirlo desde una plantilla o instantánea; (4) conserva una copia de respaldo acotada (la versión vigente y una previa); y (5) **re-ejecuta todas las invariantes activas** (alcance, solo lectura, idempotencia y poda) antes de dar el cambio por cerrado.
- **Cierre del PTY de revisión y juez en el acto del veredicto:** todo worktree efímero de revisión o de juez cierra explícitamente su shell o PTY en el mismo acto de emitir su veredicto final, sin delegar ese cierre a la limpieza diaria.
- **PTYs vivos sin agente como fuga distinta:** la auditoría diaria reporta por separado los PTYs vivos sin agente (`pty:yes` con la sesión de agente ya cerrada) como una fuga operativa distinta de los worktrees con rama viva; no se mezclan en el mismo recuento.
- **Temporales retirados y registros huérfanos:** tras retirar clones o worktrees temporales (también los creados bajo el directorio temporal del sistema), se ejecuta `git worktree prune` y se comprueba con `git worktree list` que no queden registros huérfanos que apunten a directorios temporales. Tras una actualización automática se verifica además que no queden paquetes instaladores temporales de versiones ya sustituidas.
- **Balance de coordinación paralela:** cuando un coordinador acumula una carga alta simultánea (por ejemplo, al menos 10 worktrees activos en paralelo, o escalaciones repetidas de workers detenidos sin reportar) mientras una Subdirección par permanece ociosa con cuota disponible, los frentes nuevos se delegan a esa Subdirección antes de abrir más hilos en el mismo coordinador ([ROLES.md](ROLES.md)); la norma de un solo PR abierto por repositorio de la subsección siguiente aplica además, aunque haya una Subdirección ociosa.
- **Descarte limpio de un wake con cola vacía:** si un worker recibe un aviso de mensaje nuevo pero, al leer la cola, esta figura vacía, registra en una sola línea el estado real y termina, sin reintentos ni escalaciones ruidosas.
- **Higiene de Items compuestos:** cuando se integra la entrega principal de un Item que tiene un PR de seguimiento menor o diferido, se cierra el Item principal o se separa el seguimiento en un Item distinto, para evitar un `in_progress` persistente falso.

### Un solo PR abierto por repositorio

Abrir PR más rápido de lo que la revisión independiente los cierra no acelera nada: cada integración mueve la base y obliga a rebasar y reconfirmar los demás con la cuota escasa de los revisores, y los hallazgos convertidos en PR nuevos alargan la cola. Esta regla amplía el balance de coordinación paralela de este §6.

1. **Norma.** Hay a lo sumo **un PR abierto por repositorio**. No se abre otro hasta que ese se integre o se descarte. Cuentan borradores, PR encadenados, reabiertos y los abiertos por workers. Un repositorio que ya tiene varios PR abiertos no abre ninguno hasta terminarlos todos.
2. **Quién y cómo.** Con varios coordinadores en el repositorio, uno solo lleva la cuenta y autoriza cada apertura, y reserva la plaza hasta confirmarla. La consulta de PR abiertos debe ser completa y exitosa (`gh pr list --state open --limit 200`, sin tubería que oculte un error): una consulta fallida, o que llegue a su límite de resultados, no autoriza abrir. Comprobación: `python3 scripts/check_kaizen.py --check-wip <abiertos>` (`exit 0` solo con 0 abiertos o con `--excepcion`).
3. **Excepción: fallo grave.** Solo un fallo grave y vigente de dinero, acceso o pérdida de datos permite abrir otro PR, y únicamente el que lo contiene o corrige. Se declara en el Item antes de abrirlo (`--excepcion` solo lo declara, no lo comprueba) y se enlaza el PR después. Una urgencia de plazo no es excepción.
4. **Hallazgos de revisión.** Se corrigen en el mismo PR o se anotan como seguimiento en el Item; el seguimiento se abre cuando el PR de origen esté cerrado.
5. **Integración en lote** (solo para repositorios con varios PR ya abiertos y para la excepción). PR encadenados, cada uno sobre el anterior: se integra de una vez el SHA de la punta, con CI en verde en ese SHA, `GO` de cada PR sobre su tramo y un `GO` de un revisor independiente sobre la punta exacta. Si la base se mueve, se detiene y se revalida. Integrar un PR suelto antes que el resto exige CI y `GO` en su propio SHA (§3 y §4).
6. **Medición.** Según [KAIZEN.md](KAIZEN.md) Paso 2.b.

### Higiene y política de artefactos efímeros (`.atl/`)
Tras la integración y cierre del Item, la higiene del worktree (`Workspace cleanup`) se ejecuta bajo las 4 salvaguardas estrictas ([ROLES.md](ROLES.md)). Si existen carpetas efímeras no versionadas generadas por herramientas de sesión (`.atl/`), pueden descartarse **únicamente** cuando se verifiquen simultáneamente: rama integrada en base con PR cerrado/mergeado, `0` cambios locales fuera de `.atl/`, `0` commits pendientes de push, `0` agentes abiertos o `idle`, `0` Items activos y confirmación de que el worktree no corresponde a un checkout canónico de lectura de una automatización vigente.

---

## 7. SLA de traspaso (handoff) y detección de cuota

Un handoff que nadie recoge es un fallo de proceso, no una espera legítima. Evidencia: un traspaso del piloto de la Fase 3 quedó **15 días muerto** porque el bot receptor agotó la cuota de su modelo y nadie lo detectó (ADR [0005](decisiones/0005-via-directa-v05.md)).

1. **Acuse en ≤2 horas hábiles.** Todo `--type handoff` exige un acuse del receptor (mensaje de aceptación o inicio efectivo del trabajo en el Item) dentro de **2 horas hábiles** (por defecto lunes a viernes, 08:00–18:00 en la zona horaria del Owner declarada en el Item; fuera de esa franja el reloj se detiene y se reanuda al abrirse; el Owner puede ajustarla). Un handoff sin acuse vencido no cuenta como entregado.
2. **Quien delega crea la espera.** En el mismo acto de delegar, el emisor deja el Item en `waiting` declarando el evento despertador («acuse del receptor») y crea una **espera o recordatorio nativo de Orca** con vencimiento a las 2 horas hábiles. Sin recordatorio no hay delegación válida. La misma obligación de recordatorio nativo de respaldo (`--once --by` más `--item <n>`) rige cuando un Item pasa a `waiting` esperando el cierre de otro Item o un aviso inter-bot: un aviso informal no basta. Para un recordatorio a vencimiento, desde el chat del bot emisor usa `orca automations create --name "Acuse de traspaso" --bot <emisor> --item <n> --once --by <fecha-ISO-con-zona> --prompt "<comprobar acuse y aplicar SLA>"`.
3. **Sin acuse al vencer el plazo:** el emisor **reintenta una vez con otro bot o con otro harness** (`claude` ↔ `codex`, §8) y deja constancia en el Item. Si el reintento tampoco recibe acuse en otras 2 horas hábiles, **escala por la cadena de [ROLES.md](ROLES.md)**: si el emisor es una Subdirección o un worker, escala a `bot:Director General`; si el emisor es `bot:Director General`, o este recibe la escalación sin poder resolverla, presenta el Item al Owner por `Needs you` (contexto ≤5 líneas, pregunta clara, opciones con recomendación). Nunca se reintenta en bucle ni se espera en silencio.
4. **Errores de cuota del harness receptor:** se detectan por señales estructuradas y deterministas (estado de fallo del despacho o del arranque del worker en el JSON nativo de Orca, y mensajes de error de cuota, límite de uso o límite de tasa devueltos por el harness), nunca por *screen-scraping*. Un error de cuota **equivale a falta de acuse inmediata**: no se espera al vencimiento del plazo; se aplica el punto 3 y, si hay trabajo parcial limpio en Git, el relevo formal del §5.
5. **Vía Directa:** al lanzar el worker directamente no hay handoff intermedio; el acuse es el **primer avance verificable del worker en el Item** (commit, nota de avance o `ask`), medido desde la marca de `worker-start`. Si el arranque falla o no avanza en 2 horas hábiles, aplica el punto 3.
6. **Medición:** el tiempo de acuse y los handoffs sin acuse se registran como métricas ([KAIZEN.md](KAIZEN.md), Paso 2.b).
7. **`dispatched` sin salida es una anomalía a verificar.** Toda corrida o wake en estado `dispatched` sin salida tras más de 2× su duración esperada (o más de 2 h en wakes de respaldo) se marca como anomalía operativa y se comprueba en el siguiente ciclo, con su estado real en el runtime, antes de asumir que sigue esperando. Que el chat figure como `working` no la descarta.
8. **Una cuota `429` es una señal de capacidad.** Un fallo HTTP `429` (límite de plan o de cuota) en una automatización o en una sala no se trata como ruido: se registra en el diagnóstico de capacidad del pulso para valorar un relevo de modelo o de familia (§8), un ajuste de horario o un respaldo manual.
9. **Auditoría diaria de `waiting`.** En el ciclo diario se lista todo Item en `waiting` sin enlace activo (recordatorio o dependencia vigente) o con recordatorio vencido o dependencia ya cerrada, y cada uno se reactiva, se reprograma o se cierra.
10. **Actualizar un Item no es responder una pregunta.** Una pregunta abierta de otro bot (`ask` o consulta por mensaje) solo se da por respondida con un `reply` explícito y factual a ese mensaje. Resolver el Item destino, anotarlo o cambiar su estado no avisa al solicitante, que seguiría esperando una respuesta que no llega. Antes de cerrar el turno, el receptor envía el `reply` y deja constancia en el Item.
11. **`dispatch_failed` y salida perdida por agrupación de mensajes.** El ciclo diario audita las corridas programadas que terminan en `dispatch_failed` sin salida legible y las que pierden su reporte porque el orquestador agrupó mensajes (*message coalescing*: la respuesta se contesta junto con otro mensaje y su resultado no se publica). La mitigación es una conversación dedicada por automatización periódica, sin tráfico externo, y verificar que cada corrida deja su resultado publicado.
12. **Fallo de cuota en ciclos largos, concentración de harness y rachas en vacío.** Si una automatización periódica semanal o de mayor intervalo falla por límite de uso o `dispatch_failed`, no se deja saltar en silencio al siguiente ciclo largo: se agenda una recuperación puntual (`--once`) o se escala en el ciclo diario o por `Needs you`. El diagnóstico de capacidad alerta cuando más del 50 % de las automatizaciones habilitadas comparten un único harness, y revisa las automatizaciones con precheck que acumulan rachas prolongadas de `skipped_precheck` (más de 7 días sin trabajo) para ajustar su frecuencia o desactivarlas.
13. **`firedWaits` retenidos y coherencia de harness en `runsIn: chat`.** El ciclo diario audita los recordatorios en `firedWaits` retenidos más de 24 h sin retirarse y comprueba que ninguna automatización con `runsIn: chat` difiera del harness efectivo del chat destino; la mitigación preferida es `runsIn: new`.
14. **Vigías sanos frente a automatizaciones inactivas, e informativos frente a bloqueantes.** El diagnóstico diario separa las rachas de `skipped_precheck` en dos grupos: los vigías de salud sanos (su precheck confirma que no hay trabajo, a coste casi nulo y sin LLM) y las automatizaciones realmente inactivas o rotas (precheck que falla siempre, destino inexistente o ausencia de señal de trabajo durante un periodo anómalo); solo estas últimas se corrigen o se desactivan. Al evaluar la salud de un PR se distinguen los checks informativos o avisos de facturación (por ejemplo, un uso pendiente que queda en `PENDING` de forma indefinida) de las compuertas de CI bloqueantes, y solo estas últimas impiden declarar el PR listo.
15. **Observabilidad externa ante `dispatch_failed` previo al turno 1.** Complementa el punto 11 para un caso concreto: cuando el despacho falla antes de ejecutar el prompt (por ejemplo, `dispatch_failed` por límite de cuota o de uso), cualquier instrucción interna de alerta o recuperación escrita en ese prompt no corre. La detección vive fuera de la corrida fallida: (a) el ciclo supervisor o el diario audita las corridas `dispatch_failed` de todas las automatizaciones, también las que no pudieron reportarse; (b) registra los fallos consecutivos por automatización; y (c) no concentra las automatizaciones diarias críticas en un único harness sin un plan de relevo o de escalonado (otro harness con cuota independiente u horarios desplazados). El umbral de 2 fallos consecutivos solo decide cuándo escalar o reequilibrar la cadencia de una automatización diaria; en ciclos largos (semanales o de mayor intervalo) la recuperación puntual `--once` o la escalación del punto 12 se activa al primer fallo, sin esperar un segundo.
16. **Checks externos de integración: opacos frente a informativos de cuota.** Afina el punto 14 con dos clases. (a) Un *commit status* opaco o tras un inicio de sesión que declara bloqueantes sin anotaciones accesibles (no se puede leer qué falla ni dónde) es una compuerta decisiva no verificable: el veredicto es `NO-GO` hasta obtener el detalle accesible, sin exención. (b) Un check informativo de cuota o consumo en `PENDING` se documenta con su motivo en el veredicto y no bloquea la revisión mientras los checks funcionales estén en verde. Ante la duda sobre a qué clase pertenece un check, se trata como (a).
17. **Ventana de enfriamiento compartida por familia (`cooldown_until`).** Complementa los puntos 8, 11 y 15. Cuando una familia o proveedor agota su cuota y existe una marca temporal de recuperación conocida (el mensaje de límite indica cuándo se restablece), el coordinador registra **una única ventana de enfriamiento compartida** (`cooldown_until`) por familia **antes** de despachar nuevos turnos o de apilar esperas individuales por encargo. Mientras la ventana siga abierta no se despachan turnos nuevos a esa familia: los encargos no bloqueantes se agrupan para reanudarse juntos cuando la ventana se cierre, y los bloqueantes se reasignan a otra familia con cuota según el §5. Las automatizaciones diarias críticas de una misma familia se escalonan fuera de la franja pico compartida, para que no compitan todas por la cuota recién restablecida. Si no hay una marca temporal conocida, rige el sondeo empírico del §5 y no se inventa una ventana.

---

## 8. Worktree obligatorio y política de harness

### Worktree obligatorio
- **Todo cambio de código se realiza en un worktree aislado** (`orca orchestration worker-start --worktree new-child`). Queda **prohibido** editar, commitear o ejecutar cambios sobre la rama principal del checkout del repositorio, sea cual sea el riesgo y el tamaño del cambio.
- El checkout canónico es de **solo lectura** para los bots; la rama `main` solo avanza por integración segura de un PR (§4).
- Si un bot detecta cambios sin commitear en la rama principal de un checkout, **no los arrastra a su trabajo**: los reporta en el Item y trabaja desde un worktree limpio.
- En cada ronda reutiliza el worktree del mismo rol y encargo si conserva el aislamiento y la independencia. Agotadas las tres rondas sin `GO`, aplica el arbitraje del §5 sin abrir otro worktree para revalidar.

### Comandos compatibles con sandbox y auto-approve por prefijo
Ejecuta siempre primero en sandbox. Invoca directamente el binario con valores literales y evita sustituciones `$()`, backticks, `eval`, wrappers innecesarios y cadenas largas que impidan reconocer el prefijo aprobado. Si es indispensable y está autorizado salir del sandbox, aísla únicamente el comando mínimo. Nunca eleves un bloque encadenado con `&&` o `;` ni relajes controles de seguridad.
Las CLIs del runtime del orquestador se invocan directamente, con argumentos literales, sin `$(...)`, sin variables ni cadenas largas, porque cualquiera de ellos rompe el reconocimiento del prefijo y provoca aprobaciones repetidas innecesarias. Separa en llamadas distintas los comandos de solo lectura del runtime (inspección de Items, chats o automatizaciones) de los comandos puros de sandbox (`git`, `python3 scripts/check_kaizen.py`), y compón en ficheros los textos largos en vez de pasarlos en línea.

### Frontera del sandbox
- **Dentro del sandbox:** las verificaciones locales de repositorio, tests y Python (`git`, `python3 scripts/check_kaizen.py`, etc.) se ejecutan siempre dentro del sandbox.
- **Requieren autorización explícita:** los comandos que leen el runtime del orquestador (inspección de Items, chats, automatizaciones o sesiones) pueden fallar en el sandbox estándar por acceso restringido a los metadatos del runtime. Ante ese fallo, el worker solicita la ejecución autorizada de ese único comando mínimo y no intenta rodear el sandbox (rutas alternativas, copias de metadatos o permisos ampliados).

### Mutación segura de PR y comentarios Markdown
Los incidentes de descripciones vaciadas, fragmentos perdidos entre backticks y comentarios duplicados se evitan con estas reglas:
1. **Texto desde fichero.** Pasa el cuerpo con `--body-file` o `--text-file`, o entre comillas simples. Las comillas dobles de shell expanden los backticks y `$()` y recortan el texto sin avisar.
2. **Destino explícito.** Indica `--repo <propietario/repositorio>` o ejecuta el comando dentro del checkout. Un `gh pr edit` fuera del repositorio puede fallar al leer el cuerpo y dejar la descripción vacía.
3. **Respaldo y relectura.** Antes de editar, guarda el cuerpo actual en un fichero; después, relee el texto publicado y confirma que no está vacío ni truncado. Si lo está, restaura desde el respaldo antes de seguir.
4. **Antes de pedir revisión:** `git log -1 --format='%an <%ae> | %cn <%ce>%n%B'` debe mostrar la identidad institucional y ningún tráiler prohibido (`Co-Authored-By`), y `python3 scripts/check_kaizen.py --check-text <ruta-cuerpo>` debe pasar sobre el cuerpo.

### Preflight tras actualizar CLIs de agentes o runtimes
- Un gestor de paquetes mayor puede cambiar su comportamiento por defecto (por ejemplo, omitir los scripts de instalación de las dependencias), lo que deja una CLI sin su binario nativo. Antes de actualizar, lee sus notas de migración y habilita explícitamente por paquete los scripts que necesite.
- Después de actualizar, en una **shell nueva** comprueba `<cli> --version` y que `command -v <cli>` resuelve a una única ruta efectiva.
- Los procesos padre persistentes (orquestador, servidores, terminales abiertas) conservan el `PATH` anterior hasta reiniciarse: reinícialos antes de dar la actualización por verificada.

### Preflight de CI y exclusión de configuración local de herramientas
- Antes de fusionar cambios en workflows, comprobar que toda etiqueta de runner (`runs-on`) exista en la flota, para evitar ejecuciones encoladas indefinidamente.
- Antes de fusionar cambios en workflows de CI, comprobar con `python3 scripts/check_kaizen.py --check-workflow <ruta>` que cada workflow conserve su disparador (`on:`) y al menos un job válido con `runs-on:` o `uses:`, para evitar truncamientos silenciosos que dejen un repositorio sin compuerta de CI.
- Al remediar una credencial expuesta, ejecutar un barrido completo sobre todo el repositorio (`.env*`, configuraciones de agentes e IDE, scripts y documentación) y clasificar los hallazgos sin imprimir valores antes de abrir el PR.
- Antes de enviar automatizaciones de actualización de dependencias o workflows externos a runners auto-alojados, verificar la compatibilidad de arquitectura (`x86_64` o `arm64`) y las etiquetas disponibles; si no son compatibles, usar runners hospedados.
- Excluir en `.gitignore` los directorios locales de configuración de herramientas o agentes, y rotar de inmediato cualquier credencial que toque un repositorio.
- **Contención de cola en runners propios pequeños:** cuando varios PRs esperan detrás de pocos runners propios (por ejemplo, una cola de al menos 3 veces el número de runners), el coordinador (1) pausa los `rebase` y los relanzamientos masivos simultáneos, que solo alargan la cola; (2) prioriza el PR desbloqueador (de CI o de seguridad) para que se ejecute primero; y (3) en los cambios solo de documentación o metadatos ejecuta únicamente las pruebas unitarias o reutiliza la ejecución completa previa **del mismo árbol** (mismo `tree` de Git), nunca de un árbol distinto. Una ejecución reutilizada se cita con su identificador en el veredicto.

### Entornos E2E contenerizados y suites monolíticas
- **Sin nombres fijos de contenedor.** Los entornos E2E contenerizados no declaran `container_name` estático: dos corridas, dos proyectos o dos worktrees a la vez colisionarían por el mismo nombre. Usan nombres dinámicos y aislados por proyecto o por corrida (por ejemplo, un nombre de proyecto de composición único por corrida) y los eliminan al salir, también por fallo (§6).
- **Pruebas modulares por área.** Se prefieren archivos de prueba por área frente a anexar siempre al final de un único archivo monolítico, que concentra los conflictos de `rebase` de varias ramas en las mismas líneas. Un cambio nuevo añade o amplía el archivo de su área.
- **Verificación sintáctica tras cada conflicto.** Tras resolver cualquier conflicto de `merge` o de `rebase`, y antes de relanzar el CI completo, se ejecuta de inmediato una verificación sintáctica o un `lint` rápido de los archivos tocados. Un conflicto resuelto a mano puede dejar cierres o llaves desplazados que compilan en silencio o rompen el CI mucho después. Un fallo aquí no consume ronda de validación.
- **Comandos simples y reproducibles.** Cada comprobación se escribe como un comando simple, reproducible y compatible con auto-approve y sandbox; se evitan escapes anidados y cadenas en línea frágiles en una sola línea, y los textos o scripts largos van a un fichero (ver «Comandos compatibles con sandbox y auto-approve por prefijo»).

### Política de harness
- **Diversidad por carga.** Evitar que Dirección y todas las Subdirecciones dependan de una sola cuota. Asignar la coordinación de iniciativas largas o de varias rondas a harnesses con cuotas independientes y reservar el compartido para frentes ligeros o de ciclo.
- **Herencia de conversaciones.** Al cambiar el harness por defecto de un bot o relevarlo tras un corte de cuota, las conversaciones abiertas conservan su harness original incluso tras reiniciar el servidor. Para encargos nuevos, abrir conversación propia (`--chat new`) o pedir al Owner que renueve el Home Chat (`bot new-chat`).
- **Preferencia:** los workers autores y revisores se lanzan con `claude` o `codex`.
- **Independencia:** la revisión automática de `BAJO`/`MEDIO` y la validación de `ALTO`/`MUY ALTO` se asignan a una familia de modelo distinta a la del autor cuando hay disponibilidad (`claude` ↔ `codex`).
- **`antigravity`:** no se usa simultáneamente como harness del autor y del juez de una misma entrega (cuota compartida: un corte de cuota dejaría ambos roles sin servicio a la vez y rompería el relevo del §5). Puede servir como autor **o** como juez, no como ambos.
- **Disponibilidad empírica:** antes de lanzar, el coordinador sondea que el harness elegido tiene cuota (§5); un fallo de cuota activa el §7.

