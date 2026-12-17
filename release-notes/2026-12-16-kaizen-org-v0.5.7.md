# kaizen-org v0.5.7 · 2026-12-16

## Resumen

La versión v0.5.7 del 16 de diciembre de 2026 recoge tres causas raíz medidas en la operación diaria: mediciones contaminadas cuando el CI comparte máquina con los workers, restos de temporales y sesiones ociosas tras cerrar una tarea, y huecos en el detector de rutas privadas.

## Qué cambia para quien opera el método

- Antes de pedir un `GO` o de repetir checks, comprueba si el CI corre en la misma máquina que los workers. Si es así, deja trabajar a un autor y a un juez a la vez y mide con la máquina descargada.
- Si el host está saturado y aparecen fallos no deterministas en archivos distintos, o el proveedor del juez da error, la medición es inconclusiva: no aprueba el cambio, no lo acusa y no cuenta como ronda. Remide sobre el mismo `head` con el host descargado o, si el proveedor repite el fallo, releva de familia.
- Los temporales y clones se borran también cuando el trabajo termina con error. Las automatizaciones periódicas se ejecutan sin interacción o terminan su propio proceso al acabar.
- Un worktree de solo lectura en `HEAD` desligado y sin commits sobre la base ya no queda retenido por PRs abiertos de otras ramas del repositorio.
- El detector de rutas privadas reconoce más formas (con `/` o `\`, direcciones `file:///`, rutas de WSL y mayúsculas) y deja de marcar como falsos positivos las rutas relativas verificadas con `./`, `../` o un prefijo relativo previo (por ejemplo, una carpeta con acento o guion).

## Qué NO cambia

Siguen vigentes el Bloque C, la frontera pública estricta, la Línea Canónica de Veredicto, el tope de tres rondas y las cuatro secciones obligatorias de las notas. Las notas ya publicadas no se modifican.

## Verificación y seguimiento

Se pasaron los checks deterministas del repositorio, incluida la batería de pruebas del verificador con casos positivos y negativos de rutas. Quedan fuera de alcance formas marginales como `file://localhost/...` o barras duplicadas. En las próximas tres entregas, verificar que ningún `NO-GO` se atribuye a un fallo no determinista, que no quedan temporales ni PTYs ociosos tras una salida con error y que ninguna ruta relativa se marca como violación.
