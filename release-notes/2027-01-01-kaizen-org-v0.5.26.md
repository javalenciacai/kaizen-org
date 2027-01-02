# kaizen-org v0.5.26 · 2027-01-01

## Resumen

Una medición de 48 h mostró que varios bots permanentes casi no llaman a engram ni a la herramienta de grafo de código, aunque los hooks de arranque y la regla de uso obligatorio ya existen. Los hooks de arranque solo informan: no exigen ninguna llamada. Tres directores no tienen la regla en su texto de rol, la mayoría de los bots trabaja en una carpeta sin código que indexar, y los bots de otros harness no dejan el historial que esa medición lee.

## Qué cambia para quien opera el método

Hay un verificador, `python3 scripts/medir_uso_bots.py`, que por bot y por máquina cuenta en 48 h el uso de engram y de codebase y marca la brecha; codebase solo se exige si el bot tiene código. Solo lee nombres de herramienta y conteos del historial local, nunca contenido. Lo hace con lectura acotada y sin seguir enlaces, con resultado independiente del orden de los archivos y con errores de código fijo que nunca muestran mensajes ni rutas; una raíz inexistente o enlazada (con o sin barra final) se informa como error. La ventana la decide la hora de cada evento, y un resultado parcial (algún tope o descarte pudo ocultar un evento) nunca se presenta como éxito limpio. La regla «Bot con brecha» de FLUJO-Y-COMPUERTAS fija que el primer paso de esos bots sea una llamada de engram y, si hay código, de codebase, y la plantilla `plantillas/arranque-bot.md` trae el texto listo.

## Qué NO cambia

No se modifica ningún texto de rol real ni configuración de bots o del entorno, y el plugin y su manifiesto quedan iguales. Incorporar la plantilla a cada rol y un posible hook de arranque quedan como propuesta a decisión del Owner.

## Verificación y seguimiento

`python3 scripts/check_kaizen.py` y `python3 scripts/check_kaizen.py --test` pasan, incluidas las pruebas de privacidad y robustez del verificador. Pendiente: medir de nuevo a las 48 h tras la decisión del Owner.
