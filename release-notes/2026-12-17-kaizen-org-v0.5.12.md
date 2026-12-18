# kaizen-org v0.5.12 · 2026-12-17

## Resumen

Esta versión añade una comprobación automática de letras de otros alfabetos y del orden del historial de cambios, y fija tres reglas de operación para el estado de los Items y las automatizaciones periódicas.

## Qué cambia para quien opera el método

`python3 scripts/check_kaizen.py` y `--check-text` avisan si un texto contiene letras no latinas. El español con acentos, la puntuación y los símbolos pasan sin aviso. También avisa si `## Sin publicar` queda debajo de una versión en el historial de cambios.

Cuando un Item tiene más de una página de eventos, su descripción lleva un puntero al último evento y el comando para paginar. No se toma la primera página como estado vigente. Los nombres autogenerados de runners, contenedores o sesiones se anotan con su fecha y se revalidan contra la fuente viva antes de actuar. Una automatización recurrente ya verificada se cierra o pasa a espera con su evento despertador.

Las automatizaciones que descargan paquetes o copias de reversión conservan la versión vigente y una previa, se ejecutan en conversación dedicada y comprueban si hay trabajo antes de abrir un turno. Antes de fusionar cambios en workflows, se comprueba que cada etiqueta de runner exista, y la configuración local de herramientas se excluye en `.gitignore`.

## Qué NO cambia

La Constitución, la Matriz de Autonomía, la convención de las notas de versión y la línea canónica del veredicto quedan intactas. Los límites de autonomía son los mismos.

## Verificación y seguimiento

`python3 scripts/check_kaizen.py --test` pasa con 64 de 64 comprobaciones, que incluyen casos positivos y negativos de ambas comprobaciones nuevas. En las próximas 3 entregas, revisa que ningún texto publicado contenga letras no latinas, que ningún Item paginado se diagnostique con su primera página y que ninguna ejecución quede encolada por una etiqueta de runner inexistente.
