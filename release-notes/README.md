# Notas de release de `kaizen-org`

Este directorio conserva las notas de versión orientadas al usuario final (Owner y operadores del método `kaizen-org`).

## Convención de nombres

- Una nota por versión publicada con tag SemVer: `AAAA-MM-DD-kaizen-org-vX.Y.Z.md` (por ejemplo, `2026-12-14-kaizen-org-v0.5.1.md`).
- Codificación `UTF-8` sin BOM y saltos de línea `LF`.
- Frontera pública estricta: `0` secretos, `0` UUIDs internos, `0` identificadores de sesión o despacho, `0` rutas absolutas privadas y `0` correos personales.

## Estructura obligatoria

Cada nota incluye cuatro secciones breves en lenguaje claro:

1. **Resumen:** versión, fecha, alcance y causa de la publicación.
2. **Qué cambia para quien opera el método:** mejoras visibles y cómo usarlas.
3. **Qué NO cambia:** garantías, límites de autonomía (Bloque C) o piezas intactas.
4. **Verificación y seguimiento:** checks deterministas pasados y criterio de comprobación en las próximas 3 entregas.

El historial técnico compacto vive en [CHANGELOG.md](../CHANGELOG.md) y las decisiones estructurales en [decisiones/INDICE.md](../decisiones/INDICE.md).
