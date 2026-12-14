# Exportar el bot Kaizen a otro Orca

Esta carpeta es el paquete mínimo para que otro Orca tenga su propio bot `Kaizen`: el alma, la memoria base y la ficha, **sin ningún dato de proyecto**.

| Fichero | Qué es |
| --- | --- |
| [SOUL.md](SOUL.md) | Alma del bot: el perfil condensado de [kaizen-SOUL-tarjeta.md](../../perfiles-propuestos/kaizen-SOUL-tarjeta.md) más la autonomía mínima, la regla de memoria y lo que nunca hace. |
| [MEMORY.md](MEMORY.md) | Plantilla de memoria: reglas permanentes y punteros, sin datos de proyecto. |
| [plantilla-bot.json](plantilla-bot.json) | El `bot.json` con marcadores. Orca asigna el identificador real al crear el bot. |

El texto normativo completo del perfil sigue en [kaizen-SOUL.md](../../perfiles-propuestos/kaizen-SOUL.md). Crear un bot o editar un `SOUL.md` real es Bloque C de la [Matriz de autonomía](../../MATRIZ-AUTONOMIA.md): **lo autoriza el Owner del Orca de destino**. La memoria del bot se rige por la [regla de memoria por capas](../../MEMORIA-Y-CONTEXTO.md).

## Qué NO se copia nunca

- **Secretos y credenciales:** contraseñas, claves, cabeceras de autorización, ficheros de acceso (`.env`, `auth.json`, `credentials/`).
- **Tokens** de cualquier servicio (GitHub, nube, MCP).
- **UUID e identificadores internos:** el `id` del bot, de proyectos, de repos, de automatizaciones o de workspaces. El Orca de destino genera los suyos.
- **Rutas absolutas privadas** de la máquina de origen (carpetas personales, discos, montajes). En su lugar van marcadores como `<RAIZ_DE_PROYECTOS>`.
- **Datos de proyecto:** estado de un repo, contenido de Items, cifras, incidencias. Son datos de su fuente; en la memoria solo hay punteros.
- **Identificadores internos de sesión** (de chat, de orquestación, de terminal) y el historial de chats.
- **Direcciones de correo** de personas.

Antes de entregar el paquete, pasa el verificador del repositorio y comprueba que no queda nada de lo anterior:

```sh
python3 scripts/check_kaizen.py
```

## Instalación en otro Orca

El **destino es un agente del otro Orca** (un chat de bot o un worker), no un script. Ese agente lee esta carpeta, propone un plan al Owner y, solo cuando este lo aprueba, escribe. Los comandos son los de `orca bot import`:

1. **Poner la carpeta al alcance del agente** de destino (clónala o cópiala en una ruta que pueda leer).

2. **Leerla.** `read` acepta un fichero o una carpeta, deja fuera lo que parece un secreto y se niega a leer ficheros de claves o de historial:

   ```sh
   orca bot import read export-bot/kaizen
   orca bot import read export-bot/kaizen/SOUL.md
   orca bot import read export-bot/kaizen/MEMORY.md
   orca bot import read export-bot/kaizen/plantilla-bot.json
   ```

3. **Presentar el plan.** El agente escribe un `plan.json` y lo muestra al Owner como una tarjeta en el chat. Formato: `{"app","name","again"?,"items":[{"group":"comes|changed|already|stays","what","to"?,"why"}]}`. Ejemplo de qué debe contener:

   ```json
   {
     "app": "kaizen-org",
     "name": "Kaizen",
     "items": [
       { "group": "comes", "what": "SOUL.md", "to": "alma del bot", "why": "perfil condensado y autonomia minima" },
       { "group": "comes", "what": "MEMORY.md", "to": "memoria del bot", "why": "reglas permanentes y punteros, sin datos de proyecto" },
       { "group": "comes", "what": "Ciclo de Gobierno semanal", "to": "automatizacion en pausa", "why": "lunes 08:00, solo con senal acumulada" },
       { "group": "stays", "what": "identificadores, secretos y rutas privadas", "why": "no se copian nunca" }
     ]
   }
   ```

   ```sh
   orca bot import plan --file plan.json
   ```

   **El Owner marca lo que quiere traer y responde en el chat. Hasta esa respuesta no se escribe nada.**

4. **Escribir lo aprobado**, en este orden:
   - **El bot.** Si no existe, el agente propone su creación con `orca bot create --offer --name "Kaizen" --purpose "<purpose>" --watches "<watches>" --does "<does>" --reports "<reports>"`, con los cuatro textos de [kaizen-SOUL-tarjeta.md](../../perfiles-propuestos/kaizen-SOUL-tarjeta.md) (el Owner pulsa *Crear bot*). Orca escribe `bot.json` y asigna el `id`: la [plantilla](plantilla-bot.json) solo documenta su forma y **no se copia encima**.
   - **El alma:** el contenido de [SOUL.md](SOUL.md) en el `SOUL.md` de la carpeta del bot (`<ORCA_HOME>/bots/<nombre>/`). Si Orca ya lo generó, se **fusiona** (se conservan las secciones propias de Orca) y no se pisa.
   - **La memoria:** las líneas de [MEMORY.md](MEMORY.md) en el `MEMORY.md` del bot, sustituyendo `<RAIZ_DE_PROYECTOS>` por la ruta del repositorio `kaizen-org` **en ese Orca**. Una línea por hecho y con fecha.
   - **Las habilidades:** este paquete no trae ninguna; si el Owner quiere alguna, va en la carpeta `skills/` del bot.
   - **Las automatizaciones:** el Ciclo de Gobierno semanal se crea **siempre desactivado** (en pausa); la importación nunca activa nada. Comando exacto: `orca automations create --name "Kaizen · Ciclo de Gobierno semanal" --provider antigravity --trigger "0 8 * * 1" --timezone America/Bogota --workspace-mode new-per-run --project <proyecto> --disabled --prompt "<prompt>"`, con el prompt de `plugin/kaizen-method/src/ciclo.ts`. **Importante:** `--timezone America/Bogota` es obligatorio; sin él `orca automations create` usa el reloj del host y, en un destino en UTC, las 08:00 serían las 03:00 de Bogotá. Activarla es una decisión posterior y explícita del Owner, por cualquiera de estas dos vías: habilitarla en la página de Automatizaciones de Orca, o ejecutar el comando de paleta *Kaizen: activar el ciclo semanal* del [plugin](../../plugin/kaizen-method/README.md), que si encuentra el ciclo desactivado lo **activa** (con aviso previo y del resultado) y si no existe lo crea activo. Ninguna de las dos forma parte de la importación. (Alcance del plugin, para no esperar de él más de lo que da: sus hooks solo deniegan las formas enumeradas en la tabla de su README, que es un veto contra accidentes y no un límite de seguridad.) Excepción: si `automation.list` viene truncado y no muestra ningún ciclo con ese nombre, el comando no crea nada y avisa del recorte; en ese caso se revisa Automatizaciones en Orca antes de crearlo a mano.
   - **Las herramientas:** ninguna por defecto. Si hacen falta, `orca bot tools add "<url o comando>" --bot Kaizen`; las herramientas que piden iniciar sesión necesitan `orca bot tools connect <nombre>` por parte de una persona.

5. **Informar.** El agente resume lo que trajo y lo que dejó fuera con una tarjeta: `orca bot import done --file done.json`, con `{"app","name","created":[{"kind":"soul|memory|abilities|automations|tools|other","what","detail"?}],"stayed":[...],"paused":<n>}`.

## Comprobación posterior

- `orca bot list` muestra el bot y `SOUL.md` empieza por `# Kaizen`.
- `MEMORY.md` no contiene rutas absolutas, identificadores ni datos de proyecto.
- La automatización del ciclo aparece en `orca automations list` y está **desactivada** hasta que el Owner la active.
