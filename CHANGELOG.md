# Changelog

Registro de versiones del Manual Corporativo de `kaizen-org`. El detalle de cada decisión vive en [decisiones/INDICE.md](decisiones/INDICE.md).

## Sin publicar

- Plugin `kaizen-method` v0.6.3: el panel de MCP obligatorios refleja el uso real. Diagnóstico en una máquina Windows real: `engram` y `codebase-memory-mcp` constaban como «Sin uso registrado» porque el hook `agent.tool.after` solo existe para los agentes que corren en una terminal de Orca (el almacenamiento del plugin tenía 11 inspecciones en total y ningún registro de uso), mientras que el historial de Claude Code de la misma máquina mostraba cientos de llamadas `mcp__engram__*`, `mcp__plugin_engram_engram__*` y `mcp__codebase-memory-mcp__*`, que los alias de la lista ya cubrían; y engram cloud salía siempre «Sin medir» porque el plugin solo buscaba `engram` en rutas de Linux y el CLI de esa máquina es `engram.exe` en `%USERPROFILE%\go\bin` (versión 3.9.0; `engram cloud status` responde en 1,5 s). Correcciones: (1) segunda fuente de uso, el historial local de Claude Code (`~/.claude/projects`, últimos 30 días, archivos de hasta 64 MiB, lectura asíncrona y solo de los archivos que cambian), analizado como JSON y limitado a mensajes del asistente con un bloque `tool_use` de un servidor de la lista; de cada línea solo se conservan el id canónico del MCP, la hora y el último segmento del directorio de trabajo, y el resto (prompts, rutas, argumentos, resultados) se descarta en el acto, sin tocar permisos, hooks ni comandos (Codex, Gemini y otros agentes fuera de Orca siguen sin cubrirse); (2) engram cloud en Windows: rutas fijas de `engram.exe` (`go\bin`, `.local\bin`, scoop, `Programs\engram`, `Program Files`), `PATH` fijo de sistema y las variables de perfil que un proceso de Windows necesita, sin recorrer el `PATH` del worker; (3) «Sin medir» dice la causa exacta como código cerrado (CLI no instalado en las rutas revisadas, plazo de 5 s agotado, salida distinta de `engram cloud status`, error de ejecución) y la acción que la resuelve, sin mostrar nunca la salida del CLI. Pruebas por funcionalidad y atributo de calidad con los nombres reales de herramienta de cada agente, privacidad con prompts, rutas y tokens falsos, rendimiento (ventana, tamaño máximo, sin relectura) y seguridad del entorno del hijo. Riesgo ALTO por privacidad: requiere validación ciega y OK del Owner.
- Plugin `kaizen-method` v0.6.2: los MCP propios de cada bot (Item 212, autorizado por el Owner) se llaman distinto a los del host y salían en rojo aunque se usaran: sus herramientas son `mcp__codebase__*` y `mcp__engram-bot__*`, además de `mcp__codebase-memory-mcp__*` y `mcp__engram__*`. `mcps-obligatorios.json` pasa a una sola lista `servidores` (alias) por MCP, que sirve para medir el uso y la disponibilidad (`codebase` = `codebase-memory-mcp`, `codebase`; `engram` = `engram`, `plugin_engram_engram`, `engram-bot`; el campo `herramientas` desaparece y el plugin lo rechaza con un mensaje claro). La coincidencia es EXACTA con el nombre de servidor (el texto entre `mcp__` y el siguiente `__`), nunca por prefijo parcial, y un nombre de servidor no puede estar en dos MCP. Pruebas con los cuatro nombres y con nombres parecidos que no cuentan (`engram-cloud`, `engramx`, `codebase2`, mayúsculas, prefijos parciales). Privacidad sin cambios: solo el `id` canónico del MCP (nunca el alias), la hora, el proyecto corto y el alias de la máquina; el manifiesto solo sube de versión (sin permisos, hooks ni comandos nuevos). Riesgo ALTO por privacidad.
- Plugin `kaizen-method` v0.6.1: la fila de engram cloud se mide de verdad (opción A del Owner, Bloque C aprobado). El worker ejecuta el CLI `engram` sin shell, con argv fijo y de solo lectura, resuelto solo desde rutas absolutas fijas (`~/.local/bin`, `/usr/local/bin`, `/usr/bin`, `/opt/homebrew/bin`; sin recorrer el `PATH`), con directorio de trabajo neutro (el temporal del sistema) y un entorno mínimo de lista de permitidos (`HOME`, `LANG`, `LC_ALL`, `ENGRAM_CLOUD_SERVER`, `ENGRAM_CLOUD_TOKEN`, `ENGRAM_DATA_DIR`, `ENGRAM_PORT`, `PATH` fijo y `ENGRAM_NO_UPDATE_CHECK=1`), y solo una salida con código 0 cuenta (código distinto de 0, `killed`, tiempo agotado, salida truncada o error de lanzamiento dan «Sin medir» sin usar nunca stdout) (`engram cloud status` y `engram cloud status --project <nombre>` por cada proyecto de `project.list` con nombre validado por una expresión estricta, a lo sumo 20), un solo proceso a la vez, plazo de 5 s y salida de hasta 16 KiB, y muestra configurado, token listo y proyectos enrolados; «último sincronizado» queda sin dato porque el CLI no lo expone. Nunca `enroll`, `unenroll`, `config`, `repair` ni `serve`. El hijo recibe el token por la lista de permitidos: la salida se parsea a tres booleanos y se descarta, no se guarda nada y los errores son genéricos; pruebas con salida cruda sintética con URL y token falsos lo comprueban en panel, almacenamiento y registros. Si `engram` no está o falla, la fila sale «Sin medir», nunca sana. Orca no tiene una capacidad de manifiesto para ejecutar procesos: el manifiesto solo sube de versión (sin capacidades, hooks ni comandos nuevos) y la superficie se acota en el código; Orca pedirá aprobar la actualización por la huella nueva. Riesgo ALTO por privacidad (token pasado al hijo) y MUY ALTO por ejecutar un proceso.
- Plugin `kaizen-method` v0.6.0 (sin cambiar permisos, hooks ni versión): `engram cloud` deja de medirse como un MCP (salía siempre en rojo) y pasa a medirse como **salud de sincronización** (entrada `"tipo": "sincronizacion"` de `mcps-obligatorios.json`): configurado, token listo, proyectos enrolados y, si el CLI lo expone, último sincronizado; rojo si no está configurado, no hay token o no hay proyectos enrolados. Nunca se lee, guarda ni muestra la URL del servidor ni el token: solo booleanos, un conteo y la hora de la comprobación, sin persistir nada. **La medida real exige ejecutar el CLI `engram` (permiso nuevo, Bloque C) y no se activa sin aprobación del Owner**: mientras tanto la fila sale «Sin medir»; el README documenta el CLI (sin conteo ni última sincronización globales, solo `--project`) y las opciones. Riesgo ALTO por privacidad.
- Plugin `kaizen-method` v0.6.0 (corrección menor del registro de MCP, sin cambiar permisos, hooks ni versión): `registroValido` rechaza un registro cuyo `mcps` sea un arreglo, de modo que `consolidar()` ya no inventa ids numéricos. Riesgo ALTO por privacidad.
- Plugin `kaizen-method` v0.6.0 (endurecimiento del registro de MCP, sin cambiar permisos, hooks ni versión): el README declara la retención (una entrada por MCP, sin histórico, en el almacenamiento privado de cada máquina), el registro exportado solo lleva los MCP vigentes de la lista curada y `consolidar()` normaliza con `registroValido` los registros externos antes de unirlos. Riesgo ALTO por privacidad.
- Plugin `kaizen-method` v0.6.0: pestaña «MCP» del panel con los MCP obligatorios del método (`codebase-memory-mcp`, `engram` local y `engram` cloud, configurables en `plugin/kaizen-method/mcps-obligatorios.json`): por cada uno, si está disponible en esta máquina, la fecha-hora del último uso real y el último proyecto, y en rojo «Sin uso registrado» si nunca se usó. La fuente es un hook nuevo de solo observación, `agent.tool.after`, que anota el id del MCP, el instante, un nombre corto de proyecto y el alias de la máquina (ajuste nuevo `maquina`), sin prompts, sin contenido de la llamada y sin rutas; el registro por máquina tiene esquema `kaizen.uso-mcp/1` y una función `consolidar` para unir varias. Cambia la aprobación: añade ese hook (los permisos no cambian). Límites: no hay histórico anterior a la instalación, solo ve agentes lanzados por Orca, `engram` cloud saldrá en rojo mientras no sea un servidor con prefijo `mcp__engram-cloud__`, y se probó con el host simulado, no con un Claude Code vivo.
- Plugin `kaizen-method` v0.5.1: arregla en Windows el selector de máquina conectada, que daba «tiempo de espera agotado» porque el CLI se lanzaba como Electron-en-Node con 4 s. Ahora se prueba primero `orca-runtime` con el entorno limpio y las variables `ORCA_*` del lanzador oficial, después Electron como Node y por último el guion, con respaldo real entre métodos en la misma llamada, plazos de 12 s, 6 s y 15 s, la lista de máquinas por `environment list` (con respaldo en `host list`) compartida entre llamadas simultáneas y una línea de diagnóstico sin rutas por intento en `orca.log`, con los motivos de error saneados (un `ok: false` del CLI se traduce por su código y nunca se muestra ni se registra su mensaje crudo; se eliminan rutas, URLs y asignaciones `CLAVE=valor`), `/usr/bin/orca` y `/bin/orca` excluidos de cualquier candidato en Linux y los guiones `.cmd`/`.bat` distintos conservados como respaldo entre sí. El manifiesto solo sube de versión: permisos, hooks, comandos y paneles no cambian. Se probó con el CLI simulado, no en un Windows real.
- Plugin `kaizen-method` v0.5.0: selector de máquina conectada en el panel «Kaizen», sin cambiar permisos, hooks, comandos ni paneles (el manifiesto solo sube de versión, así que `orca plugin update` conserva la aprobación del Owner). El panel lista este Orca y los servidores emparejados con `orca host list --json` y, al elegir uno, lee en solo lectura sus ciclos `Kaizen ·` (`automations list`), su flota (`worktree ps`, con los agentes `working`, `waiting` y `blocked`, sin archivados y con el tope de 40 filas) y el estado del plugin allí (`plugin list`); un servidor desconectado muestra un aviso con el motivo y el botón «Volver a este Orca». El CLI se resuelve respecto de los recursos de la app, nunca con `orca` desnudo en Linux, sin shell, con límites de tiempo y de salida y validando el identificador del servidor. Límites declarados: los contadores de inspecciones y vetos de otro servidor no se leen (viven en su `storage` privado), «Abrir workspace» y «Activar ciclo semanal» solo actúan sobre el Orca local, y se probó con el CLI simulado, no contra un servidor real emparejado.
- Plugin `kaizen-method` v0.4.1: pulido tras ver la v0.4.0 en Orca vivo, sin cambiar permisos, hooks ni comandos. El bloque de indicadores de la flota quedaba como una caja gris vacía cuando la lectura de la flota fallaba, porque Resumen mostraba un esqueleto de carga mientras no hubiera datos y el error solo se veía en la pestaña Flota; ahora `workspace.list` y `project.list` se leen por separado con normalización de campos nulos u opcionales, y una lectura que falla muestra un aviso con el motivo, nunca una caja muda. Las cuatro pestañas pierden el icono para caber completas en 360 px, los ciclos pasan de una tabla de cuatro columnas que recortaba todo a filas apiladas con el nombre, el estado y las fechas completas en Bogotá, y los rótulos del panel recuperan sus tildes. Pruebas con el host simulado de `orca/testing`.
- Plugin `kaizen-method` v0.4.0: el panel lateral «Kaizen» pasa a un tablero multi-nodo con cabecera fija (versión, rol del nodo `Nodo activo`, `Ciclo pausado` o `Nodo cliente`, y hora de lectura en `America/Bogota`, que sustituye al UTC anterior) y cuatro pestañas: Resumen, Flota (workspaces de los hosts que ese Orca alcanza, con estado, orden por urgencia, tope de 40 filas, «Abrir workspace» y refresco por eventos), Método (las últimas entregas de `kaizen-org` empaquetadas en `src/pulso.ts`, con una prueba que falla si se desalinean del `CHANGELOG.md` y de `release-notes/`) y Guardia (reglas armadas, comandos inspeccionados con contador volcado por lotes, vetos y cobertura real declarada). El panel y los comandos de la paleta reconocen todo ciclo cuyo nombre empieza por `Kaizen ·` (el diario del bot y el semanal del plugin) en lugar del nombre exacto del semanal, de modo que ya no dicen que no hay ciclo cuando corre el diario; «activar» no crea un semanal duplicado si hay cualquier ciclo `Kaizen ·`, y el botón del panel queda dentro de Configuración, deshabilitado en ese caso. La guía de importación del bot pasa a un desplegable cerrado y descartable. Pide además los permisos `workspace:write` y `agent:read`. Las pruebas del panel y del worker corren contra el host simulado de `orca/testing` (no contra un Orca vivo). Medido en Orca vivo con esta versión: `automation.list` sí devuelve las automatizaciones propiedad de un bot (en la VM, `Kaizen · Mejora Continua diaria` activa `Nodo activo`) y, en un Orca cliente de Windows emparejado, `workspace.list` devuelve solo los workspaces locales de ese PC (un nodo visible), sin los de la VM; el README del plugin lo declara.
- Catálogo `orca-catalog.json`: publica las releases 0.2.5 y 0.3.0 del plugin `kaizen-method`, que se habían integrado sin su entrada (la instalación desde el catálogo seguía dando la 0.2.4). `scripts/check_kaizen.py` rechaza ahora que la versión de `plugin/kaizen-method/orca-plugin.json` no tenga su release la primera del catálogo.
- Plugin `kaizen-method` v0.3.0: panel lateral «Kaizen» con el estado del Ciclo de Gobierno semanal, el botón «Activar ciclo semanal» (misma lógica que el comando de la paleta), los últimos 20 vetos del plugin (hora, forma y motivo, en almacenamiento acotado y sin guardar el comando intentado) y la guía para importar el bot Kaizen, que un plugin no puede crear. Pide además el permiso `storage:own`. La nota en preparación declara lo que todavía puede fallar y lo verificado en un Orca real. [Nota en preparación](release-notes/2026-12-18-kaizen-org.md).
- Plugin `kaizen-method` v0.2.5: el comando «Kaizen: estado del ciclo» informaba de todas las automatizaciones del Orca, también de las ajenas al método; ahora informa solo del Ciclo de Gobierno semanal y, si no existe, dice que no hay ciclo activado y cómo activarlo. El aviso de «activar» sobre un proyecto inexistente señala dónde están los ajustes del plugin.

## v0.5.24 · 2026-12-31 · La cadencia de una limpieza periódica no puede superar el TTL de su clase más corta

- Nueva regla en [FLUJO-Y-COMPUERTAS.md](FLUJO-Y-COMPUERTAS.md) §6, junto a las de TTL por clase y tasa de crecimiento: la frecuencia de una limpieza periódica debe ser menor o igual que el TTL de la clase más corta que borra. Una limpieza semanal con una clase de 2 días de TTL no acota el pico, porque lo marca la cadencia (la eliminación puede demorarse casi una semana desde el vencimiento) y no el TTL; tras una corrida real el temporal volvió a crecer varias veces su tamaño en 2 días.
- Todo incumplimiento de cadencia se reporta en el diagnóstico diario y se escala a Bloque C (ajustar la frecuencia o añadir una pasada ligera diaria solo de la clase de QA), aunque el disco esté estable y nunca como borrado ciego; que la tasa de crecimiento entre ciclos proyecte superar el umbral de disco antes de la próxima corrida solo agrava la urgencia. El clon desechable de un revisor o juez ya queda cubierto por la regla general de temporales propios. Entrada 42 de [KAIZEN.md](KAIZEN.md); `scripts/check_kaizen.py` comprueba que la regla exista y conserve su cuerpo. No cambia la Matriz de Autonomía ni ningún umbral. [Nota de versión](release-notes/2026-12-31-kaizen-org-v0.5.24.md).

## v0.5.23 · 2026-12-29 · Nombres de tests por funcionalidad o atributo de calidad

- Nuevo lineamiento del Owner sobre los nombres de los tests, solo en texto normativo y plantillas: un test se nombra por la funcionalidad que prueba o, si prueba algo técnico o un atributo de calidad (seguridad, privacidad, rendimiento, robustez, accesibilidad u otro), por ese aspecto; nunca por número, orden, ronda de revisión ni por el nombre de la función interna, y su título coincide con lo que el cuerpo comprueba. Motivo: dos pruebas de un plugin decían «cuatro» en el título y comprobaban cinco.
- [plantillas/brief.md](plantillas/brief.md) lo añade a las restricciones (§6, con ejemplos buenos y malos por funcionalidad y por atributo de calidad) y a los criterios de cierre (§8); [plantillas/acta-entrega.md](plantillas/acta-entrega.md) añade la línea de evidencia «Nombres de tests del diff»; [ROLES.md](ROLES.md) (Capa 3) hace que el validador ciego revise esos nombres en el diff como parte de su veredicto. Sin comprobación automática nueva: `scripts/check_kaizen.py` no tiene funciones de prueba que analizar con `ast` (sus pruebas son comprobaciones en memoria) y los tests del plugin son texto libre, donde una regla sería heurística. No cambia la Matriz de Autonomía ni ningún umbral. [Nota de versión](release-notes/2026-12-29-kaizen-org-v0.5.23.md).

## v0.5.22 · 2026-12-29 · Uso obligatorio de engram y codebase

- Nueva regla de método «Uso obligatorio de engram y codebase» ([FLUJO-Y-COMPUERTAS.md](FLUJO-Y-COMPUERTAS.md) §6, [ROLES.md](ROLES.md) Capa 3): todo agente, de cualquier harness y máquina, usa siempre la memoria (engram) y el grafo de código (codebase). Un MCP configurado no basta; el criterio es el uso real. Al empezar indexa su worktree con `index_repository` y recupera contexto con `mem_context`/`mem_search`; antes de explorar con `grep` consulta el grafo; al cerrar guarda lo duradero con `mem_save`; y el `worker_done` y el acta llevan una línea de evidencia de uso, con salida explícita «no aplica con motivo» por herramienta cuando la tarea no tiene código o contexto aplicable.
- [plantillas/brief.md](plantillas/brief.md) copia la obligación en las restricciones y en los criterios de cierre, y [plantillas/acta-entrega.md](plantillas/acta-entrega.md) añade la línea de evidencia. `scripts/check_kaizen.py` comprueba que las tres piezas conserven el cuerpo de la regla. La activación de MCP en otros bots o máquinas queda como Bloque C. [Nota de versión](release-notes/2026-12-29-kaizen-org-v0.5.22.md).

## v0.5.21 · 2026-12-29 · TTL por clase de temporal, registro de estado de la limpieza y cierre del ciclo de zombis

- Los temporales vencen por clase: artefactos de verificación de una corrida a 2 días, marcadores y estado de sesión a 7, instaladores superados al actualizar, y el TTL de 30 días queda como techo. Los proyectos que generan temporales de pruebas declaran el `trap ... EXIT` de sus suites y el diagnóstico cuenta como incumplimiento los directorios de prueba de más de 1 día (señal para el Item del proyecto, no borrado ciego).
- Toda limpieza automática periódica escribe en cada corrida, también si aborta por tiempo de espera, un registro con `exit_code`, `aborted`, `freed_mb` y fecha; el diagnóstico diario la marca FALLIDA si la última corrida abortó o el registro tiene más de 2 periodos, y una limpieza que aborta sin borrar no cuenta como limpieza.
- 20 o más procesos zombi son alerta y, si el padre es un supervisor persistente que sigue sin recolectar a sus hijos tras avisar a su responsable, se escala a Bloque C para su reinicio controlado y programado, con aviso. `scripts/check_kaizen.py` comprueba que esas reglas existan en `FLUJO-Y-COMPUERTAS.md`. [Nota de versión](release-notes/2026-12-29-kaizen-org-v0.5.21.md).

## v0.5.20 · 2026-12-26 · Un solo PR abierto por repositorio

- Hay a lo sumo un PR abierto por repositorio: no se abre otro hasta que ese se integre o se descarte, y un repositorio con varios abiertos no abre ninguno hasta terminarlos. La única excepción es un fallo grave de dinero, acceso o pérdida de datos, declarado en el Item antes de abrirlo. Un solo coordinador lleva la cuenta y autoriza.
- Los hallazgos de revisión se corrigen en el mismo PR. La integración en lote (para repositorios con varios PR ya abiertos y para la excepción) se hace sobre la punta de PR encadenados, con CI en verde en ese SHA, `GO` por tramo y `GO` de un revisor sobre la punta exacta.
- Se mide el máximo y la media de PR abiertos y el tiempo de apertura a integración (extiende el *lead time*; siguen 7 métricas), y `scripts/check_kaizen.py --check-wip <abiertos> [--excepcion]` comprueba la norma. [Nota de versión](release-notes/2026-12-26-kaizen-org-v0.5.20.md).

## v0.5.19 · 2026-12-25 · Ventanas de cuota, cierre de PTYs de revisión y balance de coordinación

- Ante un corte de cuota con marca de recuperación conocida, el coordinador registra una única ventana de enfriamiento por familia (`cooldown_until`) antes de despachar o apilar esperas, y con runners propios pequeños y cola saturada pausa los `rebase` y relanzamientos masivos, prioriza el PR desbloqueador y limita los cambios solo de documentación o metadatos a pruebas unitarias o a la ejecución completa del mismo árbol.
- Los worktrees de revisión y de juez cierran su propio PTY al emitir el veredicto, la auditoría diaria reporta aparte los PTYs vivos sin agente, y tras retirar clones o worktrees temporales se ejecuta `git worktree prune` y se verifica `git worktree list`.
- Se añade el balance de coordinación paralela (delegar a una Subdirección par ociosa cuando un coordinador está saturado), el descarte limpio de un wake con cola vacía y el cierre o separación de Items compuestos con seguimiento diferido. [Nota de versión](release-notes/2026-12-25-kaizen-org-v0.5.19.md).

## v0.5.18 · 2026-12-24 · Observabilidad externa de `dispatch_failed`, automatizaciones globales en carpeta neutra y verificación tras conflicto

- Un `dispatch_failed` previo al primer turno no ejecuta las alertas del propio prompt, así que el ciclo supervisor o diario lo audita desde fuera, registra los fallos consecutivos (en ciclos largos la recuperación sigue activándose al primer fallo) y evita concentrar las automatizaciones diarias críticas en un único harness sin plan de relevo; un check externo opaco con bloqueantes sin anotaciones accesibles es `NO-GO` sin exención y un check informativo de cuota en `PENDING` se documenta sin bloquear.
- Las automatizaciones globales de mantenimiento corren en una carpeta neutra (nunca en el worktree de una rama ajena) y cierran de forma diferida solo su propio terminal tras emitir su salida, los entornos E2E contenerizados no fijan `container_name` y el diagnóstico de temporales vigila la tasa de crecimiento entre ciclos.
- Se prefieren pruebas modulares por área frente a un monolito, se exige una verificación sintáctica o `lint` rápido tras resolver cualquier conflicto de `merge` o `rebase` y se prefieren comandos simples y reproducibles. `scripts/check_kaizen.py` comprueba que la versión vigente del manual coincida entre el historial, el `README.md` y su nota de versión. [Nota de versión](release-notes/2026-12-24-kaizen-org-v0.5.18.md).

## v0.5.17 · 2026-12-22 · Corte de bucles de validación, prechecks remotos y matriz de runtime

- Cualquier encargo en Vía Directa que requiere una migración mayor de dependencias con adaptación de código, cambia el runtime entre varios destinos de despliegue o acumula `>= 2` rondas `NO-GO` se promueve a `ALTO` con Subdirección; `>= 2` rondas consecutivas por la misma clase de defecto obligan a eliminarla de forma determinista antes de otra ronda, y agotada la ronda 3 el `Needs you` nunca recomienda una cuarta ronda.
- Las automatizaciones que dependen de un entorno remoto emparejado comprueban su alcanzabilidad en el precheck sin romper el contrato binario `0`/`1` (`exit 0` con trabajo ejecutable ahora, fallo indeterminado o bloqueo persistente que debe escalarse; `exit 1` sin trabajo pendiente o con la espera registrada por un host confirmado inaccesible, sin exigir escalación todavía), el diagnóstico diario separa los vigías sanos de las automatizaciones inactivas y los checks informativos de las compuertas bloqueantes, y el diagnóstico de recursos incluye el almacenamiento de sesiones y scratch del orquestador.
- El brief exige, ante un salto mayor de dependencias o de runtime, un smoke de integración real y una matriz de alineación de runtime en todos los destinos, y que el tiempo de ciclo se derive de los timestamps del Item. [Nota de versión](release-notes/2026-12-22-kaizen-org-v0.5.17.md).

## v0.5.16 · 2026-12-21 · Cuota en ciclos largos, higiene del directorio temporal y auditoría contra la base remota

- Una automatización periódica larga que falla por cuota o `dispatch_failed` no salta en silencio al siguiente ciclo (recuperación puntual o escalación); el diagnóstico de capacidad alerta con más del 50 % de automatizaciones en un mismo harness y revisa rachas de `skipped_precheck` de más de 7 días, y el ciclo diario audita `firedWaits` retenidos más de 24 h y la coherencia de harness en `runsIn: chat`.
- El diagnóstico de recursos registra conteo, antigüedad y prefijos dominantes del directorio temporal, y verifica que lo declarado eliminado no siga en disco, sin podas masivas ciegas del directorio compartido.
- Las auditorías comparan con `origin/<base>` antes de emitir hallazgos y se verifica la arquitectura y las etiquetas antes de enviar trabajo a runners auto-alojados. [Nota de versión](release-notes/2026-12-21-kaizen-org-v0.5.16.md).

## v0.5.15 · 2026-12-20 · Conciliación de worktrees, escritor único y acuse explícito

- La higiene concilia en solo lectura el registro del orquestador, `git worktree list` y los directorios de worktrees en disco para detectar huérfanos no registrados, elimina los instaladores temporales y los directorios de QA vencidos tras verificar la versión instalada y cuenta los procesos zombi como señal de recursos.
- Los scripts operativos compartidos tienen un único escritor por traspaso, que relee el archivo vivo, aplica un diff mínimo, conserva un respaldo acotado y re-ejecuta las invariantes activas antes de cerrar.
- Actualizar un Item no responde una pregunta abierta de otro bot (siempre `reply` explícito), el ciclo diario audita `dispatch_failed` y salidas perdidas por agrupación de mensajes, y las CLIs del runtime se invocan de forma directa, sin sustituciones de shell. [Nota de versión](release-notes/2026-12-20-kaizen-org-v0.5.15.md).

## v0.5.14 · 2026-12-19 · Prechecks idempotentes, mutación segura de PR y observabilidad de automatizaciones

- Los prechecks evalúan sin mutar marcas de aviso ni estado de deduplicación hasta confirmar el procesamiento, degradan a `exit 0` ante cualquier fuente que no se pudo leer y podan las entradas obsoletas de su estado.
- El brief de cierre o medición copia el `done-means` literal; las descripciones de PR y comentarios se editan desde fichero con destino explícito, respaldo y relectura; y tras actualizar una CLI o un gestor de paquetes se verifica `--version` y `command -v` en una shell nueva.
- Un `dispatched` sin salida (más de 2× lo esperado, o 2 h en wakes de respaldo) se verifica como anomalía, un `429` cuenta como señal de capacidad, el ciclo diario audita los `waiting` huérfanos o vencidos y se fija la frontera del sandbox. [Nota de versión](release-notes/2026-12-19-kaizen-org-v0.5.14.md).

## v0.5.13 · 2026-12-18 · Contrato de prechecks, preflight de workflows/identidad y Needs you/waiting autosuficientes

- Los prechecks de automatizaciones siguen un contrato binario (`exit 0` con trabajo o fallo indeterminado, `exit 1` sin trabajo confirmado) y, fuera de sesión de bot, consultan cada bot de forma explícita y se prueban en entorno limpio.
- Se prefiere el fast-forward verificado frente al `squash` o `merge` de plataforma en cualquier repositorio con identidad institucional. `scripts/check_kaizen.py --check-workflow <ruta>` comprueba que un workflow conserve su disparador y un job válido, y la remediación de credenciales barre todo el repositorio antes del PR.
- Las escalaciones `Needs you` llegan autosuficientes en un solo turno y todo Item en `waiting` por coordinación o cierre de otro Item enlaza un recordatorio nativo de respaldo. [Nota de versión](release-notes/2026-12-18-kaizen-org-v0.5.13.md).

## v0.5.12 · 2026-12-17 · Escaneo no latino, estado paginado e higiene de automatizaciones y CI

- `scripts/check_kaizen.py` detecta letras no latinas en los archivos rastreados y en los textos externos (`--check-text`), y comprueba que `## Sin publicar` no quede debajo de una versión en este historial.
- El estado vivo de un Item con varias páginas de eventos lleva un puntero al último evento, y los identificadores autogenerados se tratan como fotos con fecha. Una automatización recurrente ya verificada no se queda ociosa en `in-progress`.
- Las automatizaciones que descargan paquetes o copias de reversión conservan solo la versión vigente y la previa, se ejecutan en conversación dedicada, y antes de fusionar cambios en workflows se comprueba que cada etiqueta de runner exista y que la configuración local de herramientas esté excluida. [Nota de versión](release-notes/2026-12-17-kaizen-org-v0.5.12.md).

## v0.5.11 · 2026-12-17 · Comprobaciones del brief y del veredicto

- El brief especifica cómo comprobar el texto, las afirmaciones y el alcance, y exige que el mensaje del commit describa la entrega final. El juez registra la unidad, el texto literal y el hash de cada criterio. [Nota de versión](release-notes/2026-12-17-kaizen-org-v0.5.11.md).

## v0.5.10 · 2026-12-17 · Texto canónico de las notas de release: adaptaciones declaradas y regla precisa

- La cita literal del texto común admite dos adaptaciones declaradas: el nombre propio del repo y sus ejemplos propios. Se enumeran una a una y nada más se aparta del texto común.
- Cuando el canónico cambia, los repos actualizan su cita en la ronda en que se publicó el cambio, y el bloque que se compara es el de la última etiqueta publicada.
- La declaración del texto común pasa a la forma corta («las tres viñetas de nombres»), que nombra las viñetas por su materia y no por su posición, y por eso no se rompe cuando la lista cambia.
- El párrafo de «Cómo citar una nota» pasa a decir «tiene en su etiqueta» (antes, «en la etiqueta»), porque la v0.5.9 ya lo había explicado con esa palabra en su propia prosa y el texto es lo que se cita.
- Qué NO cambia: esta versión sí cambia palabras del texto publicado, solo tres (la línea de la declaración, la primera frase de la regla de la cita y la palabra «su» de ese párrafo) y añade un párrafo. No rompe las citas: la declaración y la regla no son texto citado, y los repos copian el párrafo de esta versión (no tienen el de la v0.5.9), por eso actualizan su cita en esta misma ronda; los otros cuatro bloques citados no cambian.
- [Nota de versión](release-notes/2026-12-17-kaizen-org-v0.5.10.md).

## v0.5.9 · 2026-12-17 · Texto canónico de las notas de release: cuatro añadidos

- Se añade al texto canónico la regla de citar el nombre que la nota tiene en su etiqueta cuando fue renombrada, y la de citar la versión actual por el commit que la añadió.
- Se distingue la fecha del nombre de la nota (la de su escritura, que no cambia al publicarla) de la fecha de publicación de una versión (la de su etiqueta).
- Se delimita qué viñetas de «Convención de nombres» son texto común y cuáles describen la higiene y la frontera de cada repo, y se exige que los repos actualicen su cita en la misma ronda en que cambie el canónico.
- Solo se añaden textos: ninguna palabra del texto canónico ya publicado cambia. [Nota de versión](release-notes/2026-12-17-kaizen-org-v0.5.9.md).

## v0.5.8 · 2026-12-17 · Expresar los límites en la unidad natural del cambio

- El brief expresa cada límite en la unidad natural del cambio y el juez anota esa unidad para comparar rondas. [Nota de versión](release-notes/2026-12-17-kaizen-org-v0.5.8.md).

## v0.5.7 · 2026-12-16 · Medición sana bajo CI co-ubicado, higiene garantizada y patrones de rutas privadas

- Se documenta en [FLUJO-Y-COMPUERTAS.md](FLUJO-Y-COMPUERTAS.md) (§5) la medición bajo CI co-ubicado (1 autor y 1 juez a la vez, host descargado) y el fallo inconclusivo de medición, que no aprueba, no acusa y no consume ronda.
- En el §6 se exige limpieza de temporales y clones también al salir por error, y automatizaciones periódicas no interactivas o que terminan su propio proceso.
- En [ROLES.md](ROLES.md) se precisa que un worktree de lectura en `HEAD` desligado con `0` commits sobre la base no queda retenido por PRs abiertos de otras ramas.
- `check_kaizen.py` detecta rutas privadas con `/` y `\`, `file:///`, rutas WSL y mayúsculas, sin marcar rutas relativas, y amplía `--test` con casos positivos y negativos.
- [Nota de versión](release-notes/2026-12-16-kaizen-org-v0.5.7.md).

## v0.5.6 · 2026-12-16 · Texto canónico de las notas de release: nombre con versión, citas, nota integrada y fecha

- Toda nota publicada lleva su versión en el nombre; el nombre base `AAAA-MM-DD-<repo>.md` queda solo para una nota sin publicar. Si se publican dos versiones el mismo día, cada nota lleva la suya.
- Se documenta cómo citar una nota ya publicada: con su etiqueta, enlazando al árbol de ese tag, o por el commit en que se añadió cuando no tiene etiqueta (o por una etiqueta posterior que ya la contenga), comprobando antes que el fichero existe en el destino.
- Una nota integrada en la definitiva de su versión se conserva con el distintivo fijo `-integrada`, cuyo significado queda escrito en la guía.
- La fecha de una versión es la de su etiqueta: `%(taggerdate:short)` si es anotada, la del committer si es ligera (nunca la del autor), y la regla de usar siempre etiqueta anotada el día de la publicación. El defecto de usar la fecha del autor era latente: coincidía con la de la etiqueta en las versiones revisadas.
- [Nota de versión](release-notes/2026-12-16-kaizen-org-v0.5.6.md).

## v0.5.5 · 2026-12-16 · Regla de refresco y barrido de ramas y tags antes de empujar

- Se añade a [FLUJO-Y-COMPUERTAS.md](FLUJO-Y-COMPUERTAS.md) (§4) la regla de refrescar el clon, comprobar que la base es ancestro del head y barrer autores, committers y taggers en todas las refs publicadas, con su motivo y los tres incidentes medidos: clones viejos, una afirmación insuficiente y un refresco a medias.
- La comprobación es `check_kaizen.py --check-ff`, `--check-refs` y `--test`. Se añade la opción `--repo <ruta>` para apuntar a un repositorio destino y se precisa que refrescar incluye actualizar el checkout. No cambia la prohibición de `--force` sobre la rama base.
- [Nota de versión](release-notes/2026-12-16-kaizen-org-v0.5.5.md).

## v0.5.4 · 2026-12-15 · Diversidad de harness, higiene de jueces/temporales y frontera --check-refs

- Se distribuye la coordinación por cuota y se precisa cómo cambiar de conversación tras un relevo.
- Se documentan la limpieza inmediata de worktrees de lectura elegibles y la comprobación de temporales y procesos al cierre.
- El avance de la base invalida el `GO`. Se exige refrescar antes de empujar y se añade `--check-refs` para auditar identidades en ramas y tags.
- El ajuste previo ya integrado en [la guía de notas](release-notes/README.md) aclara cómo tratar nombres propios y comunicar el cierre de pendientes.
- [Nota de versión](release-notes/2026-12-15-kaizen-org-v0.5.4.md).

## v0.5.3 · 2026-12-14 · Higiene efímera, comandos compatibles con sandbox/auto-approve y conteo en check_kaizen

- Se precisa cuándo reutilizar y limpiar worktrees, eliminar temporales y cerrar sesiones de automatizaciones con precheck.
- Se documentan comandos directos en sandbox y el tope de tres rondas para planes y revalidaciones.
- Se enumeran las tres fuentes de frontera y `check_kaizen.py --test` informa el conteo exacto de comprobaciones en memoria.

[Nota de versión](release-notes/2026-12-14-kaizen-org-v0.5.3.md)

## v0.5.2 · 2026-12-14 · Plugin de Orca del método y paquete de exportación del bot Kaizen

### Añadido
- **Plugin de Orca** `kaizen-method` en [plugin/kaizen-method/](plugin/kaizen-method/): hooks `terminal.send` y `agent.tool.before` con `onError: deny` sobre las **formas enumeradas** de comandos destructivos (las reglas viven como datos en [plugin/kaizen-method/src/reglas.ts](plugin/kaizen-method/src/reglas.ts) y el guard despacha de forma genérica), dos comandos de paleta (activar el Ciclo de Gobierno semanal y ver su estado), un ajuste propio y `39` pruebas generadas por fila. La invariante "lo denegado es exactamente la tabla" se comprueba **sobre el código** (todo literal nuevo tiene que estar en la lista blanca de los datos) y **el alcance de la garantía, con sus ocho límites**, queda escrito en su README.
- **Paquete de exportación del bot Kaizen** en [export-bot/kaizen/](export-bot/kaizen/): alma, memoria con las reglas permanentes y los punteros, plantilla de `bot.json` sin identificadores y el procedimiento de importación en otro Orca.
- Entrada del catálogo en [orca-catalog.json](orca-catalog.json) con las releases del plugin y las dos recetas (añadir y **sustituir**) con sus comprobaciones.

### Cambiado
- [README.md](README.md) indexa el plugin, el paquete de exportación del bot y el catálogo.

## v0.5.1 · 2026-12-14 · Ciclo de Gobierno Kaizen #1 y Capa 4 sin datos de proyecto

### Añadido
- Precondición obligatoria de fast-forward (`git merge-base --is-ancestor`, prohibido `--force` / `--force-with-lease` sobre la rama base) y auditoría de frontera en descripciones de PR en [FLUJO-Y-COMPUERTAS.md](FLUJO-Y-COMPUERTAS.md) (§4) y [KAIZEN.md](KAIZEN.md) (regla 6).
- Flags opcionales `--check-ff <base> <head>` y `--check-text <ruta>` en [scripts/check_kaizen.py](scripts/check_kaizen.py), cubiertos por pruebas unitarias en `--test` sin alterar la semántica por defecto.
- Convención y primera nota de usuario final en [release-notes/README.md](release-notes/README.md) y [release-notes/2026-12-14-kaizen-org-v0.5.1.md](release-notes/2026-12-14-kaizen-org-v0.5.1.md).
- Especificación y tarjeta condensada de `bot:Kaizen` en [perfiles-propuestos/kaizen-SOUL.md](perfiles-propuestos/kaizen-SOUL.md) y [perfiles-propuestos/kaizen-SOUL-tarjeta.md](perfiles-propuestos/kaizen-SOUL-tarjeta.md).

### Cambiado
- Por decisión del Owner del `2026-12-13`, [CONSTITUCION.md](CONSTITUCION.md) (regla 4) y la [Capa 4](MEMORIA-Y-CONTEXTO.md) reservan la memoria del bot para reglas, aprendizajes y punteros, nunca datos de proyecto.
- [plantillas/brief.md](plantillas/brief.md) (≤ 45 líneas) añade rutas/capas del dato en alcance, frontera de seguridad en el cuerpo del PR, prohibición explícita de comandos destructivos o con prompt interactivo y reconciliación por unión si la base avanza ([KAIZEN.md](KAIZEN.md), regla 7).
- [README.md](README.md) actualiza el conteo de casos sintéticos de [scripts/check_evidencia.py](scripts/check_evidencia.py) (`1` válido y `17` inválidos), documenta los nuevos flags e indexa `release-notes/` y los perfiles de `Kaizen`.

## v0.5.0 · 2026-12-10 · Vía Directa ([ADR 0005](decisiones/0005-via-directa-v05.md))

### Añadido
- **Vía Directa** para `BAJO` y `MEDIO`: el bot que recibe el encargo (incluido `bot:Director General`) lanza directamente un worker `claude`/`codex` en un worktree `new-child` con `--item`; el worker es dueño del PR hasta dejarlo listo. Sin traspaso a Subdirección.
- **SLA de traspaso** (§7 de [FLUJO-Y-COMPUERTAS.md](FLUJO-Y-COMPUERTAS.md)): acuse ≤2 h hábiles, espera/recordatorio de Orca, reintento a otro bot/harness o escalamiento al Owner y detección de errores de cuota del harness receptor.
- **Worktree obligatorio** y **política de harness** (§8): `claude`/`codex` preferidos; `antigravity` no como autor y juez de la misma entrega.
- Métricas de **lead time por entrega** (inicio → PR listo) y **tiempo de acuse** en [KAIZEN.md](KAIZEN.md) (7 métricas, ahora también para `BAJO`).
- Perfil propuesto de `bot:Subdirector 2` y perfiles propuestos actualizados de Director General y Subdirector 1 en `perfiles-propuestos/` (pendientes de aprobación del Owner, Bloque C).

### Cambiado
- **Validación ciega independiente solo para `ALTO`/`MUY ALTO`**; en `BAJO`/`MEDIO`, checks deterministas + una revisión automática de otra familia de modelo con Línea Canónica simplificada.
- **Subdirecciones solo para iniciativas largas, multi-repo o multi-fase.**
- [MATRIZ-AUTONOMIA.md](MATRIZ-AUTONOMIA.md) v0.5: el Director General puede lanzar workers de código `BAJO`/`MEDIO` y autoriza su merge; no se amplía ningún permiso del Bloque C.
- La *Vía Ligera* de `v0.4.0` pasa a llamarse *Vía Directa*.

### Sin cambios
- [CONSTITUCION.md](CONSTITUCION.md), los `SOUL.md` reales, la Vía Completa, los cuatro niveles de riesgo y sus criterios (solo cambian la validación mínima y la autorización de `BAJO`/`MEDIO`), la Línea Canónica y la caducidad del `GO`.

## v0.4.0 · 2026-12-02 · Simplificación híbrida del carril `MEDIO` ([ADR 0004](decisiones/0004-simplificacion-hibrida-v04.md))

- Vía Ligera `MEDIO` en 4 pasos, responsable único por conjunto de archivos, tope de 3 rondas, plantillas operativas y verificación de evidencia ([scripts/check_evidencia.py](scripts/check_evidencia.py), rechazo de BOM en [scripts/check_kaizen.py](scripts/check_kaizen.py)).

## Anteriores

- `v0.3.0` y anteriores: ver [ADR 0001](decisiones/0001-fundacion-kaizen-org.md), [ADR 0002](decisiones/0002-activacion-perfiles-bloque-b-y-fase2.md) y [ADR 0003](decisiones/0003-ejecucion-fase2-especialistas-y-reglas-orca.md).
