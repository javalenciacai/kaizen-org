veredicto: GO|NO-GO · juez: <identidad/familia> · head: <sha40|sha256:64hex>

- **Item:** `<referencia-del-item>` · **Riesgo:** `BAJO` | `MEDIO` | `ALTO` | `MUY ALTO`
- **Rama evaluada:** `<rama>` · **Head evaluado:** `<sha40>`
- **Base evaluada:** `<rama-base>` (`<sha40-base>`)
- **Temporales propios eliminados:** `sí` / `no`
- **Línea 2:** en blanco por defecto; insertar `cierra: <referencia-veredicto-previo>` solo al levantar o cerrar un `NO-GO` anterior (§3 de [FLUJO-Y-COMPUERTAS.md](../FLUJO-Y-COMPUERTAS.md)).
- **Entradas auditadas:** diff/`head` exacto + criterios del brief + checks deterministas reproducidos por el juez (cero conversación del autor).

> **Revisión automática `BAJO`/`MEDIO` (Vía Directa):** mismo formato, versión mínima: línea 1 canónica, línea 2 en blanco o `cierra:`, el juez es de **otra familia de modelo** que el autor, y bastan las secciones 1 y 2 (más recomendaciones solo si las hay). La sección 5 (caducidad) se conserva siempre.

## 1. Criterio → evidencia

Al citar cada criterio, anota en su celda la unidad usada y compara las rondas en esa misma unidad.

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
