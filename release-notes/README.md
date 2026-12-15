# Notas de release de `kaizen-org`

Este directorio conserva las notas de versión orientadas al usuario final (Owner y operadores del método `kaizen-org`).

## Convención de nombres

- Una nota por versión publicada con tag SemVer: `AAAA-MM-DD-kaizen-org-vX.Y.Z.md` (por ejemplo, `2026-12-14-kaizen-org-v0.5.1.md`).
- Codificación `UTF-8` sin BOM y saltos de línea `LF`.
- Frontera pública estricta: `0` secretos, `0` UUIDs internos, `0` identificadores de sesión o despacho, `0` rutas absolutas privadas, `0` correos personales y `0` nombres de entidades, marcas u organizaciones sin que conste el permiso para nombrarlas. Se puede nombrar el producto propio y a terceros que publican su API o su producto y no restringen el uso de su nombre.

### Nombres propios y cierre de pendientes

1. **Cambios visibles en nombres propios.** Si no consta el permiso para nombrar a una entidad, marca u organización, la nota omite su nombre. Si el cambio se ve en pantalla y afecta a nombres propios, la nota lo describe en general, sin enumerarlos. La lista exacta queda en el PR. Quien usa el software lee la nota. Repetir los nombres en ella vuelve a mostrar lo que la entrega quería quitar y revela qué había antes.
2. **Cierre de pendientes.** Si la entrega resuelve algo que una nota anterior dejó pendiente, la nueva nota lo indica en general, sin enumerar las entidades afectadas. Así, quien lee las notas sabe qué se cerró y no acumula como pendientes asuntos ya resueltos.

## Estructura obligatoria

Cada nota incluye cuatro secciones breves en lenguaje claro:

1. **Resumen:** versión, fecha, alcance y causa de la publicación.
2. **Qué cambia para quien opera el método:** mejoras visibles y cómo usarlas.
3. **Qué NO cambia:** garantías, límites de autonomía (Bloque C) o piezas intactas.
4. **Verificación y seguimiento:** checks deterministas pasados y criterio de comprobación en las próximas 3 entregas.

El historial técnico compacto vive en [CHANGELOG.md](../CHANGELOG.md) y las decisiones estructurales en [decisiones/INDICE.md](../decisiones/INDICE.md).
