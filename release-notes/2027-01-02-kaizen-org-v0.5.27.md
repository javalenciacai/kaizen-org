# kaizen-org v0.5.27 · 2027-01-02

## Resumen

En un caso real, un checkout base de un repositorio quedó con su configuración apuntando a un directorio temporal ya borrado, creado por una verificación. Desde ese momento todo comando de git en ese checkout falló, y también la herramienta de GitHub, hasta corregir el archivo de configuración a mano. Las reglas pedían borrar los temporales, pero no impedían ni comprobaban que su uso tocara la configuración del repositorio base.

## Qué cambia para quien opera el método

Los árboles temporales se obtienen solo con `git worktree add` o con un clon independiente, y nunca se fija un árbol de trabajo en la configuración del repositorio base. Antes de crear un árbol temporal y antes de cerrar, el coordinador y cada worker comprueban con un solo comando simple (`git config --get core.worktree`) que el base no tiene esa clave; si la tiene, la quitan y registran la fricción con su causa raíz. El acta de entrega, el veredicto y el brief llevan la línea `config del repo base: limpia|corregida`. Además, `python3 scripts/check_kaizen.py --check-repo-config <ruta-del-base>` falla si esa clave apunta a una ruta inexistente o dentro de un directorio temporal, también cuando la ruta es relativa, pasa por un enlace simbólico o viene de un archivo de configuración incluido; la lectura la hace el propio git, aislado del estado del repositorio, y si no puede leer la configuración o alguna inclusión, falla en lugar de aprobar.

## Qué NO cambia

La Constitución, la Matriz de Autonomía (ningún permiso ni lista de permitidos), los perfiles, el plugin y el catálogo quedan intactos. No se modifica ninguna configuración de repositorios existentes: la corrección la hace quien encuentra la clave, con su registro de fricción.

## Verificación y seguimiento

`python3 scripts/check_kaizen.py` y `python3 scripts/check_kaizen.py --test` pasan sobre el commit de esta versión. Seguimiento: en las próximas 3 entregas, el acta y el veredicto deben traer la línea de config del repo base.
