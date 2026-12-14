# kaizen-org `v0.5.2` · 2026-12-14

## Resumen

Versión `0.5.2`, publicada el `2026-12-14`. Alcance: el **plugin de Orca del método** (la coerción de comandos destructivos) y el **paquete de exportación del bot Kaizen**, para que el método pueda instalarse en otras instalaciones de Orca. Causa: la decisión del Owner de enviar el método como artefacto instalable, con la coerción como motor de reglas.

## Qué cambia para quien opera el método

- **Hay un plugin de Orca** (`kaizen-method`) que se instala en cualquier Orca y **niega las formas enumeradas de comandos destructivos** del método: en lo que se escribe en un terminal y en las llamadas de herramienta de los agentes. El motivo del rechazo **llega al agente** y dice **por qué** y **qué hacer en su lugar**, para que el trabajo no se quede esperando sin explicación.
- **El plugin también activa el Ciclo de Gobierno semanal** (lunes 08:00 en America/Bogota) y muestra su estado, sin crear duplicados si el ciclo ya existe.
- **Hay un paquete de exportación del bot Kaizen** (`export-bot/kaizen/`): su alma, su memoria con las reglas permanentes y los punteros donde mirar, una plantilla de configuración sin identificadores, y el procedimiento para instalarlo en otro Orca.
- **Cómo se instala**: `orca plugin install` desde el repositorio (o desde el catálogo, con `orca plugin catalog add`), y la importación del bot la hace el agente del Orca de destino con la aprobación del Owner.
- **Qué NO bloquea, y por qué**: el veto es **contra accidentes, no un límite de seguridad**, y su alcance está escrito con esas palabras. Los ocho límites que quedan fuera del contrato incluyen, entre otros, los valores pegados a opciones de `sudo`, las etiquetas de los formateadores de disco que parecen una petición de ayuda, y las comparaciones largas entre paréntesis. Todos están enumerados, con su causa, en el README del plugin.

## Qué NO cambia

- Las garantías del método: la Vía Directa, la matriz de autonomía, las cuatro compuertas de integración y el bloque de decisión del Owner siguen igual.
- El **Bloque C** sigue exigiendo la firma explícita del Owner para lo que no puede decidir un bot.
- Los **límites de autonomía** y las reglas de entrega no se tocan.
- El plugin **no se integra en este repositorio como automatismo**: se instala donde se quiera usarlo.

## Verificación y seguimiento

- Checks deterministas: `39/39` pruebas del plugin, `check_kaizen.py` y `--test` en PASS, `git diff --check` sin salida, `validate`, `check` y `test` de Orca en verde, catálogo válido con `9` releases y `0` repetidas, y el pin y el hash de contenido idénticos en pin, HEAD y catálogo.
- **Instalación y desinstalación reales** ejecutadas sobre el head entregado, con su sha en el comentario del PR.
- Validación ciega de **otra familia** con `GO` sobre el head exacto.
- **Criterio de comprobación en las próximas 3 entregas**: que ninguna forma destructiva se cuele por las formas declaradas fuera de contrato, y que se cierren las tres comprobaciones que siguen abiertas (el veto con un Claude Code vivo y que el agente avance, los comandos de paleta contra un Orca real, y la importación completa en un segundo Orca).
