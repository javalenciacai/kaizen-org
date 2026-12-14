# kaizen-org `v0.5.1` · 2026-12-14

## Resumen

Primera publicación de mantenimiento derivada del Ciclo de Gobierno Kaizen semanal (por señal acumulada desde el último ciclo) junto con los cambios de gobernanza aprobados por el Owner el `2026-12-13` que estaban sin etiquetar en `main`.

## Qué cambia para quien opera el método

1. **Memoria del bot sin datos de proyecto (decisión del Owner del `2026-12-13`):**
   - [CONSTITUCION.md](../CONSTITUCION.md) (regla 4) y [MEMORIA-Y-CONTEXTO.md](../MEMORIA-Y-CONTEXTO.md) (Capa 4) fijan que `MEMORY.md` y `memory/<tema>.md` guardan solo reglas, decisiones vigentes, lecciones reutilizables y punteros; los datos de cada proyecto permanecen en su fuente (herramienta de gestión, repositorio git o Codebase).
   - El perfil propuesto del bot Kaizen y su tarjeta condensada quedan versionados en [perfiles-propuestos/kaizen-SOUL.md](../perfiles-propuestos/kaizen-SOUL.md) y [perfiles-propuestos/kaizen-SOUL-tarjeta.md](../perfiles-propuestos/kaizen-SOUL-tarjeta.md).
2. **Integración fast-forward verificada y frontera en cuerpos de PR:**
   - [FLUJO-Y-COMPUERTAS.md](../FLUJO-Y-COMPUERTAS.md) (§4) exige verificar `git merge-base --is-ancestor` antes de integrar por fast-forward, prohíbe `--force` / `--force-with-lease` sobre la rama base (pide rebase + revalidación sobre el nuevo `head`) y exige auditar la frontera de seguridad en el título y cuerpo del PR antes de publicarlo.
   - [scripts/check_kaizen.py](../scripts/check_kaizen.py) añade dos flags opcionales sin cambiar su comportamiento por defecto: `--check-ff <base> <head>` (verifica fast-forward estricto, historia lineal sin merges ocultos y frontera de commits) y `--check-text <ruta>` (verifica `UTF-8`/`LF`/sin BOM y frontera pública en un archivo de texto externo, como la descripción de un PR).
3. **Plantilla de `brief` reforzada contra pérdidas de workers y conflictos destructivos:**
   - [plantillas/brief.md](../plantillas/brief.md) (manteniendo ≤ 45 líneas) pide listar las rutas/capas que atraviesa el dato cuando el encargo toca lógica o contratos, incluye la prohibición explícita de comandos destructivos o con prompt interactivo (`rm -rf`, `git reset --hard`, `git checkout --`, `Remove-Item -Recurse`, `push --force`), recuerda la reconciliación por unión si la base avanza (nunca `-X ours` ni `-X theirs`) y extiende la frontera de seguridad al cuerpo del PR.
4. **Documentación y notas de release alineadas:**
   - [README.md](../README.md) corrige el conteo de casos sintéticos de [scripts/check_evidencia.py](../scripts/check_evidencia.py) (`18` casos: `1` válido y `17` inválidos), indexa los perfiles propuestos de Kaizen y enlaza este directorio `release-notes/`.

## Qué NO cambia

- Los permisos del Bloque C en [MATRIZ-AUTONOMIA.md](../MATRIZ-AUTONOMIA.md) permanecen intactos: editar `SOUL.md` reales, crear/retirar bots, cambiar permisos, repos remotos o acciones `MUY ALTO` siguen exigiendo firma explícita del Owner en `Needs you`.
- La Vía Directa (`BAJO`/`MEDIO`), la Vía Completa (`ALTO`/`MUY ALTO`), la Línea Canónica de Veredicto, la caducidad del `GO`, el SLA de 2 horas hábiles y las 7 métricas de entrega no se relajan.
- La invocación por defecto `python3 scripts/check_kaizen.py` conserva exactamente su semántica previa.

## Verificación y seguimiento

- **Checks deterministas:** `python3 scripts/check_kaizen.py`, `python3 scripts/check_kaizen.py --test`, `python3 scripts/check_kaizen.py --check-ff`, `python3 scripts/check_kaizen.py --check-text` y `python3 scripts/check_evidencia.py --test` en verde (`exit 0`).
- **Validación independiente:** `GO` canónico emitido por validador ciego de otra familia de modelo sobre el `head` exacto antes de integrar.
- **Criterios en las próximas 3 entregas ([KAIZEN.md](../KAIZEN.md), reglas 6 y 7):** `0` sobrescrituras accidentales de `main`, `0` fugas de frontera en descripciones de PR, `0` workers perdidos por prompts interactivos/comandos destructivos y `0` regresiones por resolución destructiva de conflictos (`-X ours`/`-X theirs`).
