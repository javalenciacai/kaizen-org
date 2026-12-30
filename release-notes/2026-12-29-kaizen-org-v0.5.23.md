# kaizen-org v0.5.23 · 2026-12-29

## Resumen

El Owner fijó cómo se nombran los tests. Esta versión lo incorpora al método como criterio de calidad del autor y del validador, sin tocar la autonomía ni los umbrales.

## Qué cambia para quien opera el método

Un test se nombra por la funcionalidad que prueba («el pedido sin stock se rechaza») o, si prueba algo técnico o un atributo de calidad, por ese aspecto («la sesión caducada no expone datos del usuario» para seguridad; «la búsqueda con 10 000 filas responde en menos de 1 s» para rendimiento). No se nombra por número, orden, ronda de revisión ni por el nombre de la función interna, y el título no promete más ni menos de lo que el cuerpo comprueba: dos pruebas de un plugin decían «cuatro» y probaban cinco.

El brief lo incluye en las restricciones y en el criterio de cierre; el acta de entrega lleva una línea sobre los nombres de los tests del diff; y el validador ciego revisa esos nombres como parte de su veredicto.

## Qué NO cambia

La Constitución, la Matriz de Autonomía, los umbrales de riesgo, el plugin y el catálogo quedan intactos. No se añade comprobación automática: las pruebas del verificador no son funciones nombradas y las del plugin son texto libre, y una regla sobre texto libre sería heurística. Los tests ya existentes con nombres numerados o de versión se renombran de forma gradual, cuando se toquen por otra razón.

## Verificación y seguimiento

`python3 scripts/check_kaizen.py` y `python3 scripts/check_kaizen.py --test` pasan sobre el commit de esta versión. En las próximas entregas, comprueba que el acta declare la línea de nombres de tests.
