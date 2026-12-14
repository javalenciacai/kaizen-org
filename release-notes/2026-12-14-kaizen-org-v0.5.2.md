# kaizen-org `v0.5.2` · 2026-12-14

## Resumen

Version `0.5.2`, publicada el `2026-12-14`. Alcance: el **plugin de Orca del metodo** (la coercion de comandos destructivos) y el **paquete de exportacion del bot Kaizen**, para que el metodo pueda instalarse en otras instalaciones de Orca. Causa: la decision del Owner de_enviar el metodo como artefacto instalable, con la coercion como motor de reglas.

## Que cambia para quien opera el metodo

- **Hay un plugin de Orca** (`kaizen-method`) que se instala en cualquier Orca y **niega las formas enumeradas de comandos destructivos** del metodo: en lo que se escribe en un terminal y en las llamadas de herramienta de los agentes. El motivo del rechazo **llega al agente** y dice **por que** y **que hacer en su lugar**, para que el trabajo no se quede esperando sin explicacion.
- **El plugin tambien activa el Ciclo de Gobierno semanal** (lunes 08:00 en America/Bogota) y muestra su estado, sin crear duplicados si el ciclo ya existe.
- **Hay un paquete de exportacion del bot Kaizen** (`export-bot/kaizen/`): su alma, su memoria con las reglas permanentes y los punteros donde mirar, una plantilla de configuracion sin identificadores, y el procedimiento para instalarlo en otro Orca.
- **Como se instala**: `orca plugin install` desde el repositorio (o desde el catalogo, con `orca plugin catalog add`), y la importacion del bot la hace el agente del Orca de destino con la aprobacion del Owner.
- **Que NO bloquea, y por que**: el veto es **contra accidentes, no un limite de seguridad**, y su alcance esta escrito con esas palabras. Las ocho formas que quedan fuera del contrato son, entre otras, los valores pegados a opciones de `sudo`, las etiquetas de los formateadores de disco que parecen una peticion de ayuda, y las comparaciones largas entre parentesis. estan enumeradas, con su causa, en el README del plugin.

## Que NO cambia

- Las garantias del metodo: la Via Directa, la matriz de autonomia, las cuatro compuertas de integracion y el bloque de decision del Owner siguen igual.
- El **Bloque C** sigue exigiendo la firma explicita del Owner para lo que no puede decidir un bot.
- Los **limites de autonomia** y las reglas de entrega no se tocan.
- El plugin **no se integra en este repositorio como automatismo**: se instala donde se quiera usarlo.

## Verificacion y seguimiento

- Checks deterministas: `39/39` pruebas del plugin, `check_kaizen.py` y `--test` en PASS, `git diff --check` sin salida, `validate`, `check` y `test` de Orca en verde, catalogo valido con `9` releases y `0` repetidas, y el pin y el hash de contenido identicos en pin, HEAD y catalogo.
- **Instalacion y desinstalacion reales** ejecutadas sobre el head entregado, con su sha en el comentario del PR.
- Validacion ciega de **otra familia** con `GO` sobre el head exacto.
- **Criterio de comprobacion en las proximas 3 entregas**: que ninguna forma destructiva se cuele por las formas declaradas fuera de contrato, y que se cierren las tres comprobaciones que siguen abiertas (el veto con un Claude Code vivo y que el agente avance, los comandos de paleta contra un Orca real, y la importacion completa en un segundo Orca).
