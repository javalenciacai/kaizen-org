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
  Si limitas los ficheros, cuenta ficheros en vez de palabras. Si limitas los símbolos, cuenta símbolos en vez de caracteres.
- **Dentro:** <entregable verificable; si toca lógica o datos, listar rutas/capas que atraviesa el dato>
- **Fuera:** <qué no se toca>

## 5. Referencias verificables (`ruta:línea@sha`)
- `<ruta/relativa.ext>:L10-L45@<sha40>` — <motivo de la referencia>

## 6. Restricciones inviolables
- Solo el worktree hijo asignado (obligatorio); nunca en el checkout canónico ni en la rama principal.
- Nada de `SOUL.md` reales ni de `CONSTITUCION.md`: si el encargo lo exigiera, detenerse y reportar el bloqueo.
- Frontera de seguridad (archivos, commits y cuerpo del PR): 0 secretos, 0 tokens, 0 UUIDs internos, 0 identificadores privados, 0 rutas absolutas privadas y 0 correos personales (usar `<ORCA_HOME>` / `<PROJECTS_ROOT>`).
- Higiene: `UTF-8` sin BOM, saltos `LF`; código compatible con Python 3.8 en Windows y Linux. Usar comandos directos en sandbox compatibles con auto-approve por prefijo y borrar los temporales propios (`trap`) también al salir por error, antes de `worker_done`. Las automatizaciones periódicas corren en modo no interactivo o terminan su propio proceso al concluir. Al cerrar la tarea, retira también los clones y temporales de QA y los instaladores locales que descargaste, una vez verificada la versión instalada.
- Si el encargo edita un script operativo compartido, hay un único escritor: relee el archivo vivo justo antes de editar, aplica un diff mínimo y re-ejecuta las invariantes activas (alcance, solo lectura, idempotencia y poda) antes de cerrar.
- **Uso obligatorio de engram y codebase** ([FLUJO-Y-COMPUERTAS.md](../FLUJO-Y-COMPUERTAS.md) §6): al empezar, `index_repository` sobre tu worktree y `mem_context`/`mem_search` sobre el tema; antes de explorar con `grep`, consulta el grafo (`search_graph`, `trace_path`, `get_code_snippet`); al cerrar, `mem_save` de lo duradero. Sin código o sin contexto aplicable, anota **no aplica con motivo** por herramienta (engram y codebase por separado); si un MCP no está disponible o no responde, decláralo con el motivo; no lo omitas en silencio.
- **Nombres de tests:** cada test se nombra por la funcionalidad que prueba o, si prueba algo técnico o un atributo de calidad (seguridad, privacidad, rendimiento, robustez, accesibilidad u otro), por ese aspecto. Nunca por número, orden, ronda de revisión ni por el nombre de la función interna, y el título no cuenta cosas que el cuerpo pueda cambiar. Bien: «el pedido sin stock se rechaza» (funcionalidad), «la sesión caducada no expone datos del usuario» (seguridad), «la búsqueda con 10 000 filas responde en menos de 1 s» (rendimiento). Mal: «test 3», «ronda 2: caso nuevo», «prueba calcularTotal» y «acepta los cuatro nombres» cuando el cuerpo prueba cinco.
- Cero comandos destructivos o con prompt interactivo (`rm -rf`, `git reset --hard`, `git checkout --`, `Remove-Item -Recurse`, `push --force`); si la base avanza, reconciliar por unión (nunca `-X ours` ni `-X theirs`).

## 7. Evidencias deterministas exigidas
- Escribe la convención de cada comprobación porque quien la ejecuta no es quien la escribió.
  - **Texto literal.** Respeta la ortografía del idioma y copia del fichero los acentos, las comillas y los espacios exactos. Antes de despachar, busca letras ajenas al alfabeto latino con una herramienta. Excluye la puntuación y los símbolos legítimos del brief porque un escaneo que marca de más enseña a ignorar la herramienta. Un fallo invisible al leer solo se detecta con una herramienta. Una comprobación que depende de estar atento se cumple por descuido.
  - **Hash.** Calcula el hash del texto tal cual está en el fichero, incluido su salto de línea final. Si lo calculas de otra forma, la diferencia no constituye un fallo de la entrega.
  - **Base de comparación.** Para decidir si la entrega cumple, compara el bloque con el de la etiqueta que cita la guía. Mide el desfase respecto de la última etiqueta publicada y repórtalo como hallazgo de seguimiento, sin penalizar la entrega.
- **Si el encargo incluye un salto mayor de dependencias o un cambio de versión de runtime**, exige además:
  - Un smoke de integración real; no se cierra con solo pruebas unitarias con mocks, que ocultan APIs eliminadas o cambiadas en la nueva versión mayor.
  - Una matriz de alineación de runtime en todos los destinos de despliegue: CI, contenedor o buildpack, descriptor del PaaS, `engines`, archivo de versión y tipos.
- **Si el encargo toca un entorno E2E contenerizado o una suite de pruebas compartida:** sin `container_name` estático (nombres dinámicos por proyecto o corrida), pruebas en el archivo de su área en lugar de anexar a un monolito, y verificación sintáctica o `lint` rápido tras cualquier conflicto de `merge` o `rebase`, antes de relanzar el CI completo ([FLUJO-Y-COMPUERTAS.md](../FLUJO-Y-COMPUERTAS.md) §8).
- **Si el encargo es de revisión o de juez:** cierra tu propio shell o PTY en el mismo acto de emitir el veredicto final, y si creaste worktrees o clones temporales ejecuta `git worktree prune` y comprueba con `git worktree list` que no queda ningún registro huérfano hacia un directorio temporal ([FLUJO-Y-COMPUERTAS.md](../FLUJO-Y-COMPUERTAS.md) §6).
- **Si recibes un hallazgo de revisión sobre tu PR:** corrígelo en el mismo PR (commit nuevo en su rama) o anótalo como seguimiento en el Item; un PR de seguimiento solo se abre con tu PR de origen cerrado y con el visto bueno del coordinador que autoriza las aperturas ([FLUJO-Y-COMPUERTAS.md](../FLUJO-Y-COMPUERTAS.md) §6)
- Ordena las comprobaciones en tres capas según la [plantilla de veredicto](veredicto.md). Comprueba primero el texto acordado, después la veracidad de lo afirmado y por último el alcance previsto.
- [ ] `<comando>` → exit `0`
- [ ] `<comando>` → exit `0`
- [ ] `git status --porcelain` vacío y `git rev-parse HEAD` = `<sha40>`

## 8. Criterio de cierre (`done-means`)
El mensaje del commit debe describir lo que entrega el texto final. Publicar un mensaje que lo contradice equivale a publicar una nota que miente.

El tiempo de ciclo que se reporte se deriva de los timestamps reales del Item (creación → cierre), no de una estimación a ojo.

1. Entregables comprometidos en un commit limpio en la rama del worktree (nunca en `main`).
2. Todas las evidencias en verde, con la salida real pegada.
3. Cierre con [plantillas/acta-entrega.md](acta-entrega.md) (o [plantillas/veredicto.md](veredicto.md) si actúas como juez) y micro-retrospectiva Kaizen (`sin_hallazgos` o 1–2 fricciones).
4. Línea de evidencia de uso de engram y codebase (`engram: <n> consultas y <n> guardados · codebase: <n> consultas, índice del worktree <sí|no>`) en el acta y en el `worker_done`; sin ella el cierre no es válido. Cada herramienta que no aplica se anota como **no aplica con motivo**, por separado, en ambas entregas.
5. Los nombres de los tests nuevos o modificados del diff cumplen la restricción «Nombres de tests» de §6; el autor los revisa antes de entregar y el acta lo declara.
6. Línea `indice de grafo: eliminado|no aplica`: si indexaste un worktree efímero, eliminas su índice con `delete_project` del MCP de grafo al cerrar la tarea y **antes** de eliminar el worktree (prefiere indexar solo el repositorio base para lectura y estructura; el diff local de un worktree objetivo se verifica con `git` en ese worktree, porque `detect_changes` recibe un solo proyecto); va en el acta y en el `worker_done` ([FLUJO-Y-COMPUERTAS.md](../FLUJO-Y-COMPUERTAS.md) §6).
7. Línea `config del repo base: limpia|corregida`: antes de crear un árbol temporal y antes de `worker_done`, `git config --get core.worktree` del checkout base debe salir vacío; los árboles temporales se obtienen solo con `git worktree add` o un clon independiente, nunca fijando `core.worktree`, `GIT_WORK_TREE` ni `--work-tree` en el base; si la clave existía, la quitas y registras la fricción. Va en el acta y en el `worker_done`.
8. `worker_done` con `sha40`, rama, lista de archivos, salida de los checks y las líneas de evidencia.

**`done-means` literal en los briefs de cierre y medición.** El brief del medidor o del validador final copia exactamente los criterios del `done-means` del Item. No convierte en exigencia literal una adaptación permitida ni añade requisitos de otras superficies; las observaciones ajenas se listan aparte como no bloqueantes.

Placement: local | windows-local — <motivo del entorno asignado>
