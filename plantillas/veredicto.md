veredicto: GO|NO-GO · juez: <identidad/familia> · head: <sha40|sha256:64hex>

- **Item:** `<referencia-del-item>` · **Riesgo:** `BAJO` | `MEDIO` | `ALTO` | `MUY ALTO`
- **Rama evaluada:** `<rama>` · **Head evaluado:** `<sha40>`
- **Base evaluada:** `<rama-base>` (`<sha40-base>`)
- **Temporales propios eliminados:** `sí` / `no`
- **Config del repo base:** `config del repo base: limpia` | `config del repo base: corregida` (`git config --get core.worktree` del checkout base vacío tras tu verificación; si usaste un árbol temporal, solo con `git worktree add` o clon independiente).
- **Línea 2:** en blanco por defecto; insertar `cierra: <referencia-veredicto-previo>` solo al levantar o cerrar un `NO-GO` anterior (§3 de [FLUJO-Y-COMPUERTAS.md](../FLUJO-Y-COMPUERTAS.md)).
- **Entradas auditadas:** diff/`head` exacto + criterios del brief + checks deterministas reproducidos por el juez (cero conversación del autor).

> **Revisión automática `BAJO`/`MEDIO` (Vía Directa):** mismo formato, versión mínima: línea 1 canónica, línea 2 en blanco o `cierra:`, el juez es de **otra familia de modelo** que el autor, y bastan las secciones 1 y 2 (más recomendaciones solo si las hay). La sección 5 (caducidad) se conserva siempre.

## 1. Criterio → evidencia

Al citar cada criterio, anota en su celda la unidad usada y compara las rondas en esa misma unidad.

Añade en esa misma celda el texto literal con su ortografía exacta y el hash que comparaste. Con esos tres datos puedes comparar dos rondas sobre la misma unidad y el mismo texto sin volver a abrir el fichero.

El brief debe ordenar las comprobaciones en tres capas. Sigue ese orden al emitir el veredicto.

1. ¿Es el texto acordado? Compara el hash según la convención del brief.
2. ¿Es cierto lo que afirma? Enumera los elementos o mide el resultado. El hash solo dice «no cambió». Por sí solo no demuestra «es lo que tiene que ser».
3. ¿Es el alcance previsto? Aplica el criterio de intención del brief.

Si empiezas por el alcance y el texto es incorrecto, vetas algo que aún no has comprobado. Como juez, no sabes qué falló y el siguiente brief no corrige el error.

| # | Criterio | Estado | Evidencia (`ruta:línea@sha` o comando) |
| :-: | :--- | :---: | :--- |
| 1 | `<criterio 1>` | `CUMPLE` / `FALLA` | `<ruta:línea@sha>` |
| 2 | `<criterio 2>` | `CUMPLE` / `FALLA` | `<comando>` → exit `0` |

## 2. Hallazgos materiales

> `Ninguno.` si el veredicto es `GO`.

1. **[BLOQUEANTE]** `<incumplimiento objetivo>`
   - **Ubicación:** `<ruta:línea@sha>`
   - **Impacto:** `<desviación frente al brief o la constitución>`
   - **Condición para cerrar:** `<cambio verificable que permite emitir GO>`

## 3. Recomendaciones (máximo 3, accionables)

1. `<acción concreta sobre el entregable>`

## 4. Riesgo residual

`<riesgo que permanece tras el veredicto, o \`sin_hallazgos\`>`

## 5. Caducidad del `GO`

El `GO` cubre exclusivamente el par **`head` + base vigente** registrado en el veredicto. Si cambia el `head` (commit, amend o rebase) o avanza la rama base antes de integrar, el `GO` caduca automáticamente. Se exige revalidación independiente y CI en verde sobre el árbol combinado.
