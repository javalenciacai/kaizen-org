# Notas de release de `kaizen-org`

Este directorio conserva las notas de versión orientadas al usuario final (Owner y operadores del método `kaizen-org`).

## Convención de nombres

- Una nota por versión publicada con tag SemVer: `AAAA-MM-DD-kaizen-org-vX.Y.Z.md` (por ejemplo, `2026-12-14-kaizen-org-v0.5.1.md`).
- **Ninguna nota publicada queda sin sufijo de versión.** El nombre base `AAAA-MM-DD-kaizen-org.md` se usa solo mientras la nota no se ha publicado; al publicarse, el nombre lleva su versión (`AAAA-MM-DD-kaizen-org-vX.Y.Z.md`).
- Si un mismo día se publican dos versiones, cada nota lleva la suya. No hace falta ninguna regla especial para ese caso.
- Codificación `UTF-8` sin BOM y saltos de línea `LF`.
- Frontera pública estricta: `0` secretos, `0` UUIDs internos, `0` identificadores de sesión o despacho, `0` rutas absolutas privadas, `0` correos personales y `0` nombres de entidades, marcas u organizaciones sin que conste el permiso para nombrarlas. Se puede nombrar el producto propio y a terceros que publican su API o su producto y no restringen el uso de su nombre.

**La parte `AAAA-MM-DD` del nombre es la fecha que la nota lleva desde que se escribió**: no se re-deriva (ni del commit que la añadió ni de su etiqueta). Al publicarse, el nombre **gana el sufijo de versión** y **no cambia esa fecha**. La **fecha de publicación de una versión** es la de **su etiqueta**: es un dato distinto.

El texto común de este apartado son **las tres viñetas de nombres** (la codificación y la frontera son de cada repo) → y se cita literal.

El texto común se cita literalmente, salvo dos adaptaciones que cada repo declara: el nombre propio del repo (donde el canónico pone el suyo) y sus ejemplos propios. Esas diferencias se enumeran una a una y nada más se aparta del texto común.

**Cuando el canónico cambie, los repos que lo citan actualizan su cita en la ronda en que se publicó el cambio, y el bloque que se compara es el de la última etiqueta publicada del canónico.** Una cita literal de un texto viejo deja de ser literal: el texto común deja de ser común hasta que los repos la actualizan. Por eso el cambio del canónico y la actualización de las citas van juntos, no en momentos distintos.

### Nombres propios y cierre de pendientes

1. **Cambios visibles en nombres propios.** Si no consta el permiso para nombrar a una entidad, marca u organización, la nota omite su nombre. Si el cambio se ve en pantalla y afecta a nombres propios, la nota lo describe en general, sin enumerarlos. La lista exacta queda en el PR. Quien usa el software lee la nota. Repetir los nombres en ella vuelve a mostrar lo que la entrega quería quitar y revela qué había antes.
2. **Cierre de pendientes.** Si la entrega resuelve algo que una nota anterior dejó pendiente, la nueva nota lo indica en general, sin enumerar las entidades afectadas. Así, quien lee las notas sabe qué se cerró y no acumula como pendientes asuntos ya resueltos.

### Nota absorbida: el distintivo `-integrada`

Cuando el contenido de una nota se integró en la nota definitiva de su versión, la nota anterior no se borra: se conserva con el distintivo `-integrada`, y el nombre queda `AAAA-MM-DD-kaizen-org-vX.Y.Z-integrada.md`.

- **Significado fijo:** `-integrada` significa que **el contenido de esa nota se integró en la nota definitiva de su versión**. Ese es el único sentido del distintivo.
- **Por qué fijo:** si cada autor usara una palabra distinta, nadie podría reconocer ni buscar las notas absorbidas.
- **Qué hacer con ella:** conservarla tal cual, sin editarla. Para saber qué dice la versión, se lee la nota definitiva (la que lleva el mismo `vX.Y.Z` sin distintivo).

### Cómo citar una nota

1. **Nota ya publicada, con etiqueta:** se cita con su etiqueta, enlazando al fichero **en el árbol de esa etiqueta** (`.../blob/vX.Y.Z/release-notes/<nombre>.md`), no a la rama de código. El nombre pudo cambiar desde entonces (por ejemplo, una nota publicada con el nombre base y renombrada después con su versión); el contenido es el mismo, y la etiqueta conserva la ruta de entonces.
2. **Nota sin etiqueta:** ocurre cuando la nota se escribió **después** de su propia etiqueta, o cuando su versión se publicó sin etiqueta SemVer. Se cita **por el commit en que se añadió**, o **por una etiqueta posterior que ya la contenga**.
3. **Nota sin publicar:** no se cita como publicada; se referencia por el PR que la introduce.

Antes de enlazar, **comprueba que el fichero existe en el destino elegido** (etiqueta o commit): `git cat-file -e <destino>:release-notes/<nombre>.md` no debe dar error.

**Cuando la nota ya cambió de nombre, cita el nombre que tiene en su etiqueta.** El árbol de una etiqueta conserva el nombre que la nota tenía cuando se publicó: si después se renombró (por ejemplo, al pasar a llevar su versión), **el nombre del árbol de esa etiqueta no cambia**. Por eso la cita va al fichero **con el nombre que tiene en esa etiqueta**, y si además se quiere la versión actual, esa se cita **por el commit** que la añadió. Es decir: **una guía no cita un nombre, cita un nombre-con-su-etiqueta**.

### Fecha de una versión

La fecha de una versión publicada es la de **su etiqueta**, no la del commit al que apunta.

- **Etiqueta anotada:** `git for-each-ref --format='%(taggerdate:short)' refs/tags/vX.Y.Z`. Es la fecha en que se etiquetó, que es la de publicación.
- **Etiqueta ligera:** no tiene fecha de etiqueta (no hay `tagger`). La mejor aproximación es la fecha del **committer**: `git log -1 --format=%cd --date=short vX.Y.Z`. **Nunca** se usa la del autor (`%ad`), que puede ser anterior si alguien hizo `rebase` o `amend`.
- **Regla que evita el caso anterior:** usar siempre etiqueta anotada y crearla el día de la publicación. Así la fecha de la versión **es** la de su etiqueta y no hay nada que aproximar.

**Aviso:** `git log -1 --format=%ad --date=short vX.Y.Z` (fecha del autor) coincide hoy con la fecha de la etiqueta en las versiones revisadas, por lo que el defecto está latente. El día que se etiquete en otro día, o al recuperar un release antiguo, se anunciará una fecha que no es la de publicación. Por eso no basta con que el comando sea correcto: esta regla debe aplicarse siempre.

## Cómo se escribe cada afirmación

El **texto común** de este apartado y del siguiente («Reglas de escritura») es el que todos los repos citan literal. Los ejemplos van aparte y cada repo conserva los suyos.

Cada cosa que la nota dice tiene una de estas tres formas, y no se mezclan:

1. **Un hecho.** Lo que el cambio hace, medido. Si no lo has medido, no lo escribas.
2. **Una probabilidad, sin disfrazarla de hecho.** Si el efecto depende de que el fallo fuera puntual, se dice **con su matiz o con su cifra** ("suele bastar", "en 7 de 9 cargas"), y **nunca como garantía** ("si recupera", "siempre", "queda resuelto"): una probabilidad presentada como hecho tranquiliza a quien lee y lo hace decidir sobre una garantía que no existe.
3. **La acción que funciona.** Lo que la persona puede hacer cuando algo falla, si lo has medido.

### Ejemplos de este repo

Solo ilustran las tres formas; no forman parte del texto común.

1. **Un hecho:** "vuelve a cargar la app"; "ante una saturación temporal las lecturas se reintentan solas"; "si la sesión caduca, te pide volver a entrar".
2. **Una probabilidad:** "suele bastar"; "en 7 de 9 cargas".
3. **La acción que funciona:** "si ves el mensaje de error al cargar, una recarga manual lo resuelve".

## Reglas de escritura

Complementan las tres formas de «Cómo se escribe cada afirmación»; se aplican a toda nota:

- Los **problemas conocidos** van declarados en «Lo que todavía puede fallar».
- **No afirmes en plural y absoluto** lo que solo se cumple en parte: si es una parte, di "parte de…".
- **No enumeres en la nota** lo que es inventario técnico: el detalle exacto va en el PR o en el `CHANGELOG.md`, y la nota lo cuenta en general.
- **No prometas** que se conserva el trabajo en curso si no lo has medido.

## Estructura obligatoria

Cada nota incluye cuatro secciones breves en lenguaje claro:

1. **Resumen:** versión, fecha, alcance y causa de la publicación.
2. **Qué cambia para quien opera el método:** mejoras visibles y cómo usarlas.
3. **Qué NO cambia:** garantías, límites de autonomía (Bloque C) o piezas intactas.
4. **Verificación y seguimiento:** checks deterministas pasados y criterio de comprobación en las próximas 3 entregas.

El historial técnico compacto vive en [CHANGELOG.md](../CHANGELOG.md) y las decisiones estructurales en [decisiones/INDICE.md](../decisiones/INDICE.md).
