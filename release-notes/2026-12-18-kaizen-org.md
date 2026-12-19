# kaizen-org · plugin kaizen-method v0.3.0 · sin publicar

## Resumen

Nota en preparación, sin publicar. Alcance: el plugin de Orca `kaizen-method` pasa de la `0.2.5` a la `0.3.0` y gana un **panel lateral** con el estado del Ciclo de Gobierno semanal, un botón para activarlo, los últimos vetos que aplicó el plugin y una guía para importar el bot Kaizen. Causa: la decisión del Owner de poder ver y operar el ciclo sin abrir la paleta de comandos.

## Qué cambia para quien opera el método

- **Hay un panel «Kaizen» en la barra lateral.** Muestra el nombre del ciclo, si está activo o desactivado y su próxima y última corrida; si no existe, dice que no hay ciclo activado.
- **El botón «Activar ciclo semanal» hace lo mismo que el comando de la paleta**: no crea duplicados, activa el ciclo si estaba desactivado y, si el proyecto configurado no existe, da el mismo aviso que señala los ajustes del plugin.
- **El panel lista los últimos 20 vetos**: hora, forma vetada y motivo. El plugin guarda solo la forma de la tabla, no el comando completo que se intentó. El historial queda en el almacenamiento propio del plugin, por lo que el plugin pide ahora ese permiso (`storage:own`) y Orca pedirá una aprobación nueva al actualizarlo.
- **El panel explica cómo importar el bot Kaizen.** Un plugin no puede crear bots: crear un bot pasa siempre por el botón *Crear bot* del Owner. Si este Orca no tiene el bot, se pega una instrucción en el chat de cualquier bot y este muestra la tarjeta *Crear bot*. El panel no puede saber si el bot ya existe, así que muestra la guía siempre. La instrucción se selecciona y se copia a mano, porque la API de paneles no ofrece portapapeles.

## Qué NO cambia

La tabla de formas vetadas, los motivos que recibe el agente y los dos comandos de la paleta son los mismos. El veto sigue siendo una protección contra accidentes y no un límite de seguridad. Crear un bot, editar un `SOUL.md` real y activar el ciclo siguen siendo decisión del Owner (Bloque C de la Matriz de autonomía). No hay etiqueta, release ni cambio del catálogo en esta entrega.

## Lo que todavía puede fallar

- **El veto es parcial.** Funciona por la vía de Orca: lo que se envía a un terminal (`terminal.send`) se rechaza con `denied_by_plugin` y su motivo. En una prueba real **no frenó** a un Claude Code lanzado como worker estructurado: el hook `agent.tool.before` no se disparó en esa sesión y la causa no está determinada. Quien necesite ese freno no debe apoyarse en el plugin para ese caso.
- **La importación del bot Kaizen en un segundo Orca no se ha verificado.** Los comandos de la guía se comprobaron contra la ayuda de la CLI, no con una importación completa, y el panel tampoco se ha seguido de principio a fin en otro Orca.
- **El panel se cargó en un Orca real solo para una captura**, sin pulsar el botón ni tocar automatizaciones: dibujó el estado del ciclo y el estado sin vetos. El botón y el registro de vetos con tráfico real no se han probado ahí, solo con el kit de pruebas de Orca.

## Verificación y seguimiento

Verificado en un Orca real de Windows: **los dos comandos de la paleta** («Kaizen: activar el ciclo semanal» y «Kaizen: estado del ciclo»). Verificado con el kit de pruebas de Orca: el panel en cuatro estados (con ciclo, sin ciclo, con vetos y sin vetos), el botón, el historial acotado a 20 y que un fallo del almacenamiento no cambia el veto. `orca plugin test`, `orca plugin check`, `python3 scripts/check_kaizen.py` y su `--test` pasan. En las próximas 3 entregas, comprueba que el panel muestra el mismo estado que el comando de estado y que el veto de un Claude Code lanzado como worker se investiga hasta determinar la causa.
