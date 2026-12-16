# kaizen-org v0.5.6 · 2026-12-16

## Resumen

La versión v0.5.6 del 16 de diciembre de 2026 unifica en la guía de notas de release las reglas que cualquier repo del portafolio debe seguir al nombrar, citar y fechar una nota, para que nadie tenga que adivinarlas.

## Qué cambia para quien opera el método

- Pon siempre la versión en el nombre de una nota publicada. El nombre base sin versión vale solo mientras la nota no se ha publicado. Si publicas dos versiones el mismo día, cada nota lleva la suya.
- Para citar una nota ya publicada, enlaza al fichero en el árbol de su etiqueta, no a la rama de código. Si la nota no tiene etiqueta, cítala por el commit en que se añadió o por una etiqueta posterior que ya la contenga. Antes de enlazar, comprueba que el fichero existe en ese destino.
- Si una nota se integró en la definitiva de su versión, conserva la anterior con el distintivo `-integrada`. Significa siempre lo mismo, y por eso se puede reconocer y buscar.
- Para la fecha de una versión, usa la de su etiqueta: la de tagger si es anotada y la del committer si es ligera, nunca la del autor. Etiqueta siempre con una etiqueta anotada el día de la publicación y no habrá nada que aproximar.

## Cómo se escribe cada afirmación

El texto que sigue es el común: la guía de este repo lo cita literal, y los ejemplos quedan en cada repo.

Cada cosa que la nota dice tiene una de estas tres formas, y no se mezclan:

1. **Un hecho.** Lo que el cambio hace, medido. Si no lo has medido, no lo escribas.
2. **Una probabilidad, sin disfrazarla de hecho.** Si el efecto depende de que el fallo fuera puntual, se dice **con su matiz o con su cifra** ("suele bastar", "en 7 de 9 cargas"), y **nunca como garantía** ("si recupera", "siempre", "queda resuelto"): una probabilidad presentada como hecho tranquiliza a quien lee y lo hace decidir sobre una garantía que no existe.
3. **La acción que funciona.** Lo que la persona puede hacer cuando algo falla, si lo has medido.

### Reglas de escritura

- Los **problemas conocidos** van declarados en «Lo que todavía puede fallar».
- **No afirmes en plural y absoluto** lo que solo se cumple en parte: si es una parte, di "parte de…".
- **No enumeres en la nota** lo que es inventario técnico: el detalle exacto va en el PR o en el `CHANGELOG.md`, y la nota lo cuenta en general.
- **No prometas** que se conserva el trabajo en curso si no lo has medido.

## Qué NO cambia

Siguen vigentes el Bloque C, la frontera pública estricta, las cuatro secciones obligatorias y las notas ya publicadas, que no se modifican.

## Verificación y seguimiento

Se comprobaron los comandos de fecha sobre etiquetas anotadas y ligeras y la existencia del fichero en una etiqueta. En las próximas tres entregas, verificar que cada nota publicada lleva su versión, que las citas apuntan a una etiqueta o a un commit y que la fecha anunciada es la de la etiqueta.
