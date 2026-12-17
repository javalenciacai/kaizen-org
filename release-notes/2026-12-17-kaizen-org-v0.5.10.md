# kaizen-org v0.5.10 · 2026-12-17

## Resumen

La versión v0.5.10 del 17 de diciembre de 2026 afina el texto común de las notas de release que todos los repos citan: la cita literal admite dos adaptaciones declaradas, la regla de cuándo actualizar la cita queda precisa y la declaración de qué parte es texto común pasa a una forma más corta y más robusta.

## Qué cambia para quien opera el método

- La cita literal del texto común admite dos adaptaciones que cada repo declara: su nombre propio, donde el texto común pone el suyo, y sus ejemplos propios. Esas diferencias se enumeran una a una y nada más se aparta del texto común.
- Cuando el texto común cambia, los repos que lo citan actualizan su cita en la misma ronda en que se publicó el cambio. El bloque que se compara es el de la última etiqueta publicada del texto común.
- La declaración de qué es texto común pasa a su forma corta: el texto común es «las tres viñetas de nombres», y la codificación y la frontera son de cada repo. Esa forma nombra las viñetas por su materia (los nombres, la codificación, la frontera) y no por su posición («las tres primeras»), así que no se rompe si la lista cambia de orden o de longitud.
- Las citas de los repos siguen siendo literales. El bloque «Cómo citar una nota» incluye el párrafo «Cuando la nota ya cambió de nombre, cita el nombre que tiene en su etiqueta.», que se publicó en la versión anterior y que los repos todavía no tienen; por eso deben actualizar su cita en esta misma ronda, y es lo que esta ronda hace.

## Qué NO cambia

Esta versión sí cambia palabras del texto publicado, y solo tres: la línea que declara qué es texto común (de la forma larga a la forma corta), la primera frase de la regla de la cita y la palabra «su» en el párrafo de «Cómo citar una nota», que pasa a decir «tiene en su etiqueta» porque la versión anterior ya lo explicaba con esa palabra en su propia prosa. Nada más cambia en ese texto, y se añade un párrafo nuevo sobre las dos adaptaciones.

Eso no rompe las citas. La declaración y la regla no son texto citado. El párrafo de «Cómo citar una nota» sí lo citan los repos, pero lo copian de esta versión, no de la anterior, y todavía no lo tienen: por eso actualizan su cita en esta misma ronda. Los otros cuatro bloques citados (nota absorbida, fecha de una versión, cómo se escribe cada afirmación y reglas de escritura) no cambian ni una palabra respecto de la versión anterior. Las notas ya publicadas tampoco se modifican.

## Verificación y seguimiento

Se pasaron los checks deterministas del repositorio y se comparó, bloque a bloque y por subcadena exacta, cada uno de los cinco bloques citados contra la versión anterior publicada: cuatro son idénticos y el quinto, «Cómo citar una nota», cambia exactamente en la palabra «su» del párrafo que explica qué nombre citar cuando una nota fue renombrada. El diff completo contra esa versión muestra solo la declaración, el párrafo nuevo, la primera frase de la regla y esa palabra. En esta misma ronda los repos que citan el texto común actualizan su cita y comparan contra la última etiqueta publicada.
