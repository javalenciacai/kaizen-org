#!/usr/bin/env python3
"""Mide por bot y por maquina el uso canonico de codebase y engram en una ventana.

Solo lee nombres de herramienta MCP y conteos del historial local de Claude Code
(`~/.claude/projects/<carpeta-del-bot>/*.jsonl`). Nunca conserva ni imprime prompts,
argumentos, resultados, rutas ni ids de sesion: de cada linea solo sale el nombre
canonico del MCP (`codebase` o `engram-local`) y la hora del evento.

Una herramienta `mcp__<servidor>__<herramienta>` cuenta como uso si `<servidor>`
coincide EXACTAMENTE con un alias de `plugin/kaizen-method/mcps-obligatorios.json`
(mismas reglas que el plugin `kaizen-method`), nunca por prefijo parcial.

Ventana: un evento cuenta si su propia hora cae entre `ahora - horas` y `ahora` mas una
tolerancia de reloj. La hora del archivo (`mtime`) solo sirve de cota de archivo: se omite
un archivo si su `mtime` es anterior a la ventana menos `MARGEN_MTIME_S` (siete dias;
un evento no puede ser posterior al ultimo cambio del archivo que lo contiene), y la
cantidad de archivos omitidos por antiguedad se informa. Es un limite declarado: un
`mtime` alterado a mano por mas de ese margen oculta los eventos de ese archivo.

Brecha: un bot tiene brecha en un MCP cuando su conteo en la ventana es 0. `codebase` solo
se exige si la carpeta del bot contiene codigo indexable; sin codigo es `no aplica`; si la
busqueda de codigo no pudo concluir (topes) el codigo es `desconocido` y se exige igual.

Parcial (definicion declarativa y monotona): el resultado de un bot es PARCIAL si algun
tope, truncamiento o descarte pudo ocultar un evento. Es decir, si ocurrio cualquiera de:
archivo `.jsonl` rechazado (enlace, varios nombres, ilegible o desaparecido), exceso del
tope de entradas o de archivos, archivo no abierto por presupuesto o plazo, lectura cortada
por el tope de bytes, archivo mas corto de lo que midio el listado (truncado), linea sobre
el tope de longitud, linea con `tool_use` descartada (anidado excesivo, JSON invalido u hora
ilegible), o busqueda de codigo sin concluir. Nunca es falso si algo se descarto. Una
brecha con resultado parcial sale como `parcial` (no concluyente), nunca como exito limpio.

Contrato de lectura de contenido ajeno:
  * confinamiento sin enlaces: cada ruta dada se normaliza UNA vez (absoluta, sin barra final,
    sin `//`, `.` ni `..`), sus componentes se comprueban con `lstat` y la ruta real debe ser
    igual a la normalizada; la carpeta de cada bot y cada archivo se comprueban con `lstat`,
    el archivo se abre con `O_NOFOLLOW` y el `fstat` del descriptor debe ser un archivo
    regular de un solo nombre con el mismo `dev` e `ino` que el `lstat` previo; la busqueda
    de codigo tampoco sigue enlaces;
  * limites ANTES de leer o parsear: presupuesto de bytes, tope de archivos y de entradas, tope
    de longitud de linea (la linea que lo excede se descarta completa hasta su salto de linea),
    profundidad de anidado acotada antes de `json` y un plazo total;
  * determinismo: la enumeracion se ordena y los topes se aplican sobre el conjunto ordenado;
    una carpeta que excede el tope de entradas sale parcial sin contar nada;
  * errores cerrados: toda excepcion (incluidas `RecursionError` y `MemoryError`) se traduce a
    un codigo fijo en stderr (`FAIL: <categoria>`); nunca mensaje, traceback ni ruta.

Gramaticas positivas sobre la entrada completa: nombre de bot `[a-z0-9][a-z0-9-]{0,63}`;
alias de maquina `[A-Za-z0-9._-]` de 1 a 40 caracteres, alfanumerico en ambos extremos y sin
`..`. Una raiz de bots o de historial inexistente, enlazada o con un enlace en su ruta es un
error de categoria cerrada (`raiz_bots_invalida`, `raiz_historial_invalida`).

Limites declarados: cubre solo el historial de Claude Code de esta maquina; los harness sin
ese historial (Codex, Antigravity, opencode, pi, Hermes) salen `sin_historial` y se miden con
el panel del plugin, no aqui.

Reglas de portabilidad: Python 3.8+, solo biblioteca estandar, sin red.

Uso:
    python3 scripts/medir_uso_bots.py [--horas 48] [--maquina <alias>] [--json]
                                      [--bots <ruta-de-bots>] [--historial <ruta>]
    python3 scripts/medir_uso_bots.py --test

Codigos de salida: 0 sin brechas; 1 con brechas concluyentes o ejecucion invalida; 2 resultado
parcial sin brechas concluyentes.
"""

import json
import os
import re
import stat as _stat
import sys
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Callable, Dict, Iterator, List, Optional, Tuple

TOPE_ARCHIVOS = 2000
TOPE_ENTRADAS = 20000
TOPE_BOTS = 500
TOPE_BYTES_ARCHIVO = 64 * 1024 * 1024
TOPE_BYTES_TOTAL = 512 * 1024 * 1024
TOPE_LINEA = 2 * 1024 * 1024
TOPE_PROFUNDIDAD = 32
PLAZO_S = 60.0
TOLERANCIA_RELOJ_S = 300
MARGEN_MTIME_S = 7 * 24 * 3600
BLOQUE = 1024 * 1024
EXT_CODIGO = {".py", ".ts", ".tsx", ".js", ".jsx", ".go", ".rs", ".java", ".cs", ".rb", ".php", ".c", ".cpp", ".h", ".kt", ".swift", ".sh"}
TOPE_ENTRADAS_CODIGO = 2000
TOPE_PROFUNDIDAD_CODIGO = 6
IGNORAR_CODIGO = ("node_modules", "memory", "skills")
PATRON_BOT = re.compile(r"[a-z0-9][a-z0-9-]{0,63}")  # CTRL-nombre_bot
PATRON_MAQUINA = re.compile(r"[A-Za-z0-9](?:[A-Za-z0-9._-]{0,38}[A-Za-z0-9])?")  # CTRL-alias_maquina
PATRON_TOOL = re.compile(r"mcp__([A-Za-z0-9_-]+?)__[A-Za-z0-9_.-]+")
CODIGOS_ERROR = (
    "argumento_invalido",
    "raiz_bots_invalida",
    "raiz_historial_invalida",
    "alias_invalidos",
    "acceso_invalido",
    "error_interno",
)

_leer = os.read  # punto de inyeccion de las pruebas (nunca se sustituye en produccion)
_lstat_os = os.lstat  # punto de inyeccion de las pruebas (nunca se sustituye en produccion)


def _entradas(directorio: str) -> Iterator[str]:
    """Nombres de un directorio, sin estadisticas. Punto de inyeccion del orden en pruebas."""
    with os.scandir(directorio) as it:
        for entrada in it:
            yield entrada.name


def listar_nombres(directorio: str, tope: int, estricto: bool = False) -> Optional[List[str]]:
    """Nombres ordenados, o None si el directorio excede el tope o no existe (conjunto desconocido).

    Un error de acceso devuelve None, salvo en modo `estricto` (arbol de bots): error `acceso_invalido`.
    """
    nombres: List[str] = []
    try:
        for nombre in _entradas(directorio):
            nombres.append(nombre)
            if len(nombres) > tope:  # CTRL-tope_entradas
                return None
    except (FileNotFoundError, NotADirectoryError):
        return None
    except OSError:
        if estricto:
            raise ValueError("acceso_invalido")  # CTRL-acceso_listado
        return None
    return sorted(nombres)  # CTRL-orden


def _estado(ruta: str) -> Tuple[Optional[os.stat_result], bool]:
    """(lstat, acceso_denegado): una ruta inexistente es (None, False); un error de acceso es (None, True)."""
    try:
        return _lstat_os(ruta), False
    except (FileNotFoundError, NotADirectoryError):
        return None, False
    except OSError:
        return None, True


def _lstat(ruta: str) -> Optional[os.stat_result]:
    return _estado(ruta)[0]


def es_directorio_real(ruta: str) -> bool:
    st = _lstat(ruta)
    return st is not None and _stat.S_ISDIR(st.st_mode)  # CTRL-confinamiento_directorio


def archivo_regular_unico(st: os.stat_result) -> bool:
    """Archivo regular (no enlace simbolico) con un solo nombre."""
    return _stat.S_ISREG(st.st_mode) and st.st_nlink == 1  # CTRL-archivo_regular_unico


def normalizar_raiz(valor: str, codigo: str) -> str:
    """Ruta absoluta normalizada una sola vez, sin enlaces en ningun componente, y que es un directorio."""
    if not isinstance(valor, str) or not valor or "\x00" in valor:
        raise ValueError("argumento_invalido")
    norm = os.path.abspath(valor)  # absoluta, sin barra final, sin `//`, `.` ni `..`
    parcial = os.path.abspath(os.sep)
    componentes = [c for c in norm[len(parcial):].split(os.sep) if c]
    for c in componentes:
        parcial = os.path.join(parcial, c)
        st = _lstat(parcial)
        if st is None or _stat.S_ISLNK(st.st_mode):  # CTRL-confinamiento_componentes
            raise ValueError(codigo)
    if os.path.normcase(os.path.realpath(norm)) != os.path.normcase(norm):  # CTRL-confinamiento_raiz
        raise ValueError(codigo)
    if not es_directorio_real(norm):  # CTRL-raiz_existe
        raise ValueError(codigo)
    return norm


def validar_maquina(valor: str) -> str:
    if PATRON_MAQUINA.fullmatch(valor) is None or ".." in valor:  # CTRL-alias_maquina_validacion
        raise ValueError("argumento_invalido")
    return valor


def cargar_alias(ruta_json: Path) -> Dict[str, str]:
    """Devuelve alias-de-servidor -> id de MCP (solo los que son servidores)."""
    datos = json.loads(ruta_json.read_text(encoding="utf-8"))
    alias: Dict[str, str] = {}
    for mcp in datos.get("mcps", []):
        for servidor in mcp.get("servidores", []) or []:
            if servidor in alias and alias[servidor] != mcp["id"]:
                raise ValueError("alias_invalidos")
            alias[servidor] = mcp["id"]
    return alias


def mcp_de_herramienta(nombre: object, alias: Dict[str, str]) -> Optional[str]:
    """Id canonico del MCP de una herramienta, solo por servidor exacto."""
    if not isinstance(nombre, str) or len(nombre) > 200:
        return None
    hallado = PATRON_TOOL.fullmatch(nombre)
    if not hallado:
        return None
    return alias.get(hallado.group(1))


def _hora(valor: object) -> Optional[float]:
    if not isinstance(valor, str) or len(valor) > 40:
        return None
    try:
        return datetime.fromisoformat(valor.replace("Z", "+00:00")).timestamp()
    except (ValueError, OverflowError, OSError):
        return None


def profundidad_aceptable(linea: bytes) -> bool:
    """True si el anidado de corchetes y llaves (fuera de cadenas) no pasa TOPE_PROFUNDIDAD."""
    if linea.count(b"[") + linea.count(b"{") <= TOPE_PROFUNDIDAD:
        return True  # cota superior barata: no puede haber mas profundidad que aperturas
    prof = 0
    en_cadena = False
    escape = False
    for c in linea:
        if en_cadena:
            if escape:
                escape = False
            elif c == 0x5C:
                escape = True
            elif c == 0x22:
                en_cadena = False
        elif c == 0x22:
            en_cadena = True
        elif c == 0x5B or c == 0x7B:
            prof += 1
            if prof > TOPE_PROFUNDIDAD:
                return False
        elif c == 0x5D or c == 0x7D:
            prof -= 1
    return True


def contar_linea(linea: bytes, alias: Dict[str, str], desde: float, hasta: float) -> Tuple[int, Dict[str, int], bool]:
    """(eventos de herramienta en ventana, conteo por MCP canonico, descartada).

    Se cuenta por ESTRUCTURA del JSON decodificado (un bloque `tool_use` dentro de un mensaje
    `assistant`), nunca por subcadena literal: un JSON valido puede escribir `tool_use` con
    escapes. `descartada` es True si la linea no pudo evaluarse (anidado excesivo, JSON invalido
    u hora ilegible en un evento): pudo ocultar un evento, asi que el resultado es parcial.
    """
    if not linea.strip():  # CTRL-filtro_estructural
        return 0, {}, False
    if not profundidad_aceptable(linea):  # CTRL-profundidad
        return 0, {}, True
    try:
        obj = json.loads(linea)
        if not isinstance(obj, dict) or obj.get("type") != "assistant":
            return 0, {}, False
        mensaje = obj.get("message")
        contenido = mensaje.get("content") if isinstance(mensaje, dict) else None
        if not isinstance(contenido, list):
            return 0, {}, False
        bloques = [b for b in contenido if isinstance(b, dict) and b.get("type") == "tool_use"]
        if not bloques:
            return 0, {}, False
        t = _hora(obj.get("timestamp"))
        if t is None:
            return 0, {}, True
        if t < desde or t > hasta:  # CTRL-ventana
            return 0, {}, False
        cuentas: Dict[str, int] = {}
        for bloque in bloques:
            mcp = mcp_de_herramienta(bloque.get("name"), alias)
            if mcp:
                cuentas[mcp] = cuentas.get(mcp, 0) + 1
        return len(bloques), cuentas, False
    except Exception:  # incluye RecursionError y MemoryError: la linea se descarta sin rastro
        return 0, {}, True  # CTRL-descarte_json


def abrir_sin_enlaces(ruta: str, previo: os.stat_result) -> Optional[int]:
    """Abre el archivo que el listado aprobo; None si no es el mismo archivo regular de un solo nombre."""
    fd = -1
    try:
        flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0) | getattr(os, "O_BINARY", 0)  # CTRL-sin_seguir_enlaces
        fd = os.open(ruta, flags)
        st = os.fstat(fd)
        misma = st.st_dev == previo.st_dev and (st.st_ino == previo.st_ino or 0 in (st.st_ino, previo.st_ino))  # CTRL-identidad_archivo
        if archivo_regular_unico(st) and misma:
            return fd
    except OSError:
        pass
    if fd >= 0:
        try:
            os.close(fd)
        except OSError:
            pass
    return None


class Estado:
    """Presupuesto y plazo compartidos por todo un barrido."""

    def __init__(self, plazo: float = PLAZO_S, reloj: Callable[[], float] = time.monotonic) -> None:
        self.bytes_restantes = TOPE_BYTES_TOTAL
        self.reloj = reloj
        self.limite = reloj() + plazo

    def agotado(self) -> bool:
        return self.bytes_restantes <= 0 or self.reloj() > self.limite


def leer_archivo(ruta: str, previo: os.stat_result, alias: Dict[str, str], desde: float, hasta: float, estado: Estado) -> Tuple[int, Dict[str, int], bool]:
    """Lee un .jsonl por bloques con topes y descarte por linea; devuelve (eventos, cuentas, parcial)."""
    total = 0
    cuentas: Dict[str, int] = {}
    parcial = False

    def acumular(linea: bytes) -> None:
        nonlocal total, parcial
        n, c, descartada = contar_linea(linea, alias, desde, hasta)
        total += n
        if descartada:
            parcial = True
        for k, v in c.items():
            cuentas[k] = cuentas.get(k, 0) + v

    if estado.agotado():
        return 0, {}, True
    fd = abrir_sin_enlaces(ruta, previo)
    if fd is None:
        return 0, {}, True
    eof = False
    try:
        leidos = 0
        buf = b""
        descartando = False
        while True:
            pedir = min(BLOQUE, estado.bytes_restantes)  # CTRL-presupuesto
            pedir = min(pedir, TOPE_BYTES_ARCHIVO - leidos)  # CTRL-tope_bytes
            if pedir <= 0 or estado.agotado():
                parcial = True
                break
            bloque = _leer(fd, pedir)
            if not bloque:
                eof = True
                break
            leidos += len(bloque)
            estado.bytes_restantes -= len(bloque)
            pos = 0
            while True:
                i = bloque.find(b"\n", pos)
                if i < 0:
                    trozo = bloque[pos:]
                    if not descartando:
                        if len(buf) + len(trozo) > TOPE_LINEA:  # CTRL-linea_gigante
                            descartando = True
                            buf = b""
                            parcial = True
                        else:
                            buf += trozo
                    break
                trozo = bloque[pos:i]
                pos = i + 1
                if descartando:
                    descartando = False  # CTRL-fin_linea_descartada
                    buf = b""
                    continue
                if len(buf) + len(trozo) > TOPE_LINEA:  # CTRL-linea_gigante
                    parcial = True
                    buf = b""
                    continue
                linea = buf + trozo
                buf = b""
                acumular(linea)
        if eof:  # CTRL-final_sin_eof
            if leidos < previo.st_size:  # CTRL-truncamiento
                parcial = True
            if buf and not descartando:  # CTRL-ultima_linea
                acumular(buf)
    except OSError:
        parcial = True
    finally:
        try:
            os.close(fd)
        except OSError:
            pass
    return total, cuentas, parcial


def carpeta_historial(ruta_bot: str) -> str:
    """Nombre de carpeta que usa Claude Code para un directorio de trabajo."""
    return re.sub(r"[^A-Za-z0-9-]", "-", ruta_bot)


def recorrer_codigo(carpeta: str) -> Tuple[Optional[bool], bool]:
    """(codigo, truncado): recorre SIEMPRE todo el arbol del bot, sin retorno temprano.

    `codigo` es True si hay un archivo regular de codigo; False si no; None si un tope impidio
    concluir y no se encontro ninguno. `truncado` es True solo si un tope explicito (entradas de
    una carpeta, entradas vistas o profundidad) corto el recorrido: el resultado es parcial.
    Sin enlaces; anchura con nombres ordenados (determinista). Como el recorrido no se corta al
    encontrar el primer archivo de codigo, un acceso denegado en CUALQUIER carpeta o entrada del
    arbol (tambien en las carpetas que no se recorren) es el error cerrado `acceso_invalido`.
    """
    vistas = 0
    encontrado = False
    truncado = False
    pendientes: List[Tuple[str, int]] = [(carpeta, 0)]
    while pendientes:
        actual, nivel = pendientes.pop(0)
        nombres = listar_nombres(actual, TOPE_ENTRADAS_CODIGO, True)
        if nombres is None:
            truncado = True  # CTRL-codigo_incierto
            continue
        agotado = False
        for nombre in nombres:
            vistas += 1
            if vistas > TOPE_ENTRADAS_CODIGO:
                truncado = True  # CTRL-codigo_incierto
                agotado = True
                break
            ruta = os.path.join(actual, nombre)
            st, denegado = _estado(ruta)
            if denegado:
                raise ValueError("acceso_invalido")  # CTRL-acceso_codigo
            if st is None:
                continue
            if _stat.S_ISDIR(st.st_mode):  # CTRL-confinamiento_codigo_dir
                if nombre.startswith(".") or nombre in IGNORAR_CODIGO:
                    listar_nombres(ruta, TOPE_ENTRADAS_CODIGO, True)  # CTRL-acceso_ignoradas
                    continue
                if nivel + 1 > TOPE_PROFUNDIDAD_CODIGO:
                    truncado = True
                    continue
                pendientes.append((ruta, nivel + 1))
            elif _stat.S_ISREG(st.st_mode) and os.path.splitext(nombre)[1].lower() in EXT_CODIGO:  # CTRL-confinamiento_codigo_archivo
                encontrado = True  # CTRL-recorrido_completo
        if agotado:
            break
    return (True if encontrado else (None if truncado else False)), truncado


def tiene_codigo(carpeta: str) -> Optional[bool]:
    """True si hay codigo indexable; False si no; None si los topes impidieron concluir."""
    return recorrer_codigo(carpeta)[0]


def es_parcial(fila: Dict[str, object]) -> bool:
    """Parcial declarativo: lectura incompleta o busqueda de codigo sin concluir."""
    return bool(fila["parcial"]) or fila["codigo"] is None


def medir_bot(nombre: str, ruta_bot: str, historial: str, alias: Dict[str, str], horas: float, ahora: float, estado: Optional[Estado] = None) -> Dict[str, object]:
    desde = ahora - horas * 3600  # CTRL-ventana_horas
    hasta = ahora + TOLERANCIA_RELOJ_S  # CTRL-futuro
    estado = estado or Estado()
    res: Dict[str, object] = {
        "bot": nombre,
        "sin_historial": True,
        "eventos": 0,
        "codebase": 0,
        "engram-local": 0,
        "codigo": None,
        "parcial": False,
        "omitidos_antiguos": 0,
    }
    res["codigo"], truncado_codigo = recorrer_codigo(ruta_bot)
    if truncado_codigo:
        res["parcial"] = True
    carpeta = os.path.join(historial, carpeta_historial(ruta_bot))
    _st_carpeta, denegado = _estado(carpeta)
    if denegado:
        res["parcial"] = True  # CTRL-acceso_historial
        return res
    if not es_directorio_real(carpeta):
        return res
    res["sin_historial"] = False
    nombres = listar_nombres(carpeta, TOPE_ENTRADAS)
    if nombres is None:
        res["parcial"] = True  # conjunto desconocido: no se cuenta nada, sin depender del orden
        return res
    candidatos: List[Tuple[str, os.stat_result]] = []
    for n in nombres:
        if not n.endswith(".jsonl"):
            continue
        ruta = os.path.join(carpeta, n)
        st = _lstat(ruta)
        if st is None or not archivo_regular_unico(st):
            res["parcial"] = True  # un .jsonl rechazado pudo ocultar eventos
            continue
        if st.st_size == 0:  # CTRL-vacios
            continue
        if st.st_mtime < desde - MARGEN_MTIME_S:  # CTRL-antiguedad
            res["omitidos_antiguos"] = int(res["omitidos_antiguos"]) + 1  # type: ignore[call-overload]
            continue
        candidatos.append((ruta, st))
    if len(candidatos) > TOPE_ARCHIVOS:  # CTRL-tope_archivos
        res["parcial"] = True
        candidatos = candidatos[:TOPE_ARCHIVOS]  # sobre el conjunto ya ordenado
    for ruta, st in candidatos:
        n, c, parcial = leer_archivo(ruta, st, alias, desde, hasta, estado)
        res["eventos"] = int(res["eventos"]) + n  # type: ignore[call-overload]
        for k, v in c.items():
            res[k] = int(res.get(k, 0)) + v  # type: ignore[call-overload]
        if parcial:
            res["parcial"] = True
    return res


def brechas(fila: Dict[str, object]) -> List[str]:
    """Brechas de una fila. Una ausencia con lectura parcial no es concluyente: sale `parcial`."""
    if fila["sin_historial"]:
        return ["sin_historial"]
    out: List[str] = []
    if int(fila["engram-local"]) == 0:  # type: ignore[call-overload]
        out.append("parcial" if fila["parcial"] else "engram")
    if int(fila["codebase"]) == 0 and fila["codigo"] is not False:  # type: ignore[call-overload]
        etiqueta = "parcial" if es_parcial(fila) else "codebase"
        if etiqueta not in out:
            out.append(etiqueta)
    return out


def medir(bots_dir: str, historial: str, alias: Dict[str, str], horas: float, ahora: Optional[float] = None) -> List[Dict[str, object]]:
    ahora = time.time() if ahora is None else ahora
    filas: List[Dict[str, object]] = []
    nombres = listar_nombres(bots_dir, TOPE_BOTS, True)
    if nombres is None:
        raise ValueError("raiz_bots_invalida")
    estado = Estado()
    for nombre in nombres:
        if PATRON_BOT.fullmatch(nombre) is None:  # CTRL-nombre_bot_filtro
            continue
        ruta = os.path.join(bots_dir, nombre)
        _st_bot, denegado = _estado(ruta)
        if denegado:
            raise ValueError("acceso_invalido")  # CTRL-acceso_denegado
        if not es_directorio_real(ruta):
            continue
        fila = medir_bot(nombre, ruta, historial, alias, horas, ahora, estado)
        fila["brechas"] = brechas(fila)
        filas.append(fila)
    return filas


def formatear(filas: List[Dict[str, object]], maquina: str, horas: float) -> str:
    lineas = [f"maquina: {maquina} · ventana: {horas:g} h · solo nombres de herramienta y conteos"]
    lineas.append("bot | eventos | engram | codebase | codigo | brechas")
    omitidos = 0
    for f in filas:
        cod = f["codigo"]
        cb = str(f["codebase"]) if cod is not False else "no aplica (sin codigo)"
        omitidos += int(f["omitidos_antiguos"])  # type: ignore[call-overload]
        lineas.append(
            f"{f['bot']} | {f['eventos']} | {f['engram-local']} | {cb} | {'desconocido' if cod is None else ('si' if cod else 'no')} | "
            f"{', '.join(f['brechas']) or 'ninguna'}{' (parcial)' if es_parcial(f) else ''}"  # type: ignore[attr-defined]
        )
    lineas.append(f"archivos omitidos por antiguedad: {omitidos}")
    return "\n".join(lineas)  # CTRL-sin_rutas


def _argumento(argv: List[str], flag: str, defecto: str) -> str:
    if flag in argv:
        i = argv.index(flag)
        if i + 1 >= len(argv):
            raise ValueError("argumento_invalido")
        return argv[i + 1]
    return defecto


def ejecutar(argv: List[str]) -> int:
    try:
        horas = float(_argumento(argv, "--horas", "48"))
    except ValueError:
        raise ValueError("argumento_invalido")
    if not (0 < horas <= 24 * 30):
        raise ValueError("argumento_invalido")
    home = os.path.expanduser("~")
    bots_arg = _argumento(argv, "--bots", os.path.join(home, ".orca", "bots"))
    historial_arg = _argumento(argv, "--historial", os.path.join(home, ".claude", "projects"))
    maquina = validar_maquina(_argumento(argv, "--maquina", "local"))
    bots_dir = normalizar_raiz(bots_arg, "raiz_bots_invalida")
    historial = normalizar_raiz(historial_arg, "raiz_historial_invalida")
    alias = cargar_alias(Path(__file__).resolve().parent.parent / "plugin" / "kaizen-method" / "mcps-obligatorios.json")
    filas = medir(bots_dir, historial, alias, horas)
    if "--json" in argv:
        print(json.dumps({"maquina": maquina, "horas": horas, "bots": filas}, ensure_ascii=True, indent=1))
    else:
        print(formatear(filas, maquina, horas))
    if any(f["brechas"] and f["brechas"] != ["parcial"] for f in filas):
        return 1
    return 2 if any(es_parcial(f) or f["brechas"] for f in filas) else 0


# ---------------------------------------------------------------------------------------------
# Pruebas. Una prueba de comportamiento por control, cada una con su entrada minima; un test meta
# altera el archivo REAL en un subproceso y exige que la prueba del control falle por una asercion.
# ---------------------------------------------------------------------------------------------

ALIAS_PRUEBA = {"codebase-memory-mcp": "codebase", "codebase": "codebase", "engram": "engram-local", "plugin_engram_engram": "engram-local", "engram-bot": "engram-local"}  # CTRL-alias_engram_bot
SENTINELA = "SENTINELA-PRIVADA-" + "123"


def _exige(condicion: bool, mensaje: str) -> None:
    if not condicion:
        raise AssertionError(mensaje)


class _Topes:
    """Cambia temporalmente constantes del modulo."""

    def __init__(self, **cambios: object) -> None:
        self.cambios = cambios
        self.previo: Dict[str, object] = {}

    def __enter__(self) -> "_Topes":
        self.previo = {k: globals()[k] for k in self.cambios}
        globals().update(self.cambios)
        return self

    def __exit__(self, *_exc: object) -> None:
        globals().update(self.previo)


class _Taller:
    """Arbol temporal con una carpeta de bots y un historial."""

    def __init__(self) -> None:
        self._tmp = tempfile.TemporaryDirectory()
        self.base = Path(os.path.realpath(self._tmp.name))
        self.bots = self.base / "bots"
        self.hist = self.base / "hist"
        self.fuera = self.base / "fuera"
        for d in (self.bots, self.hist, self.fuera):
            d.mkdir()
        self.ahora = time.time()

    def cerrar(self) -> None:
        self._tmp.cleanup()

    def bot(self, nombre: str) -> str:
        (self.bots / nombre).mkdir()
        return str(self.bots / nombre)

    def carpeta(self, nombre: str) -> Path:
        d = self.hist / carpeta_historial(str(self.bots / nombre))
        d.mkdir(exist_ok=True)
        return d

    def evento(self, horas_atras: float, nombre: str = "mcp__engram__mem_save", relleno: str = "") -> str:
        t = self.ahora - horas_atras * 3600
        hora = datetime.fromtimestamp(t, timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")
        return json.dumps({"type": "assistant", "timestamp": hora, "message": {"content": [
            {"type": "tool_use", "name": nombre, "input": {"x": relleno}}]}}) + "\n"

    def sesion(self, nombre: str, contenido: object, archivo: str = "a.jsonl") -> Path:
        p = self.carpeta(nombre) / archivo
        p.write_bytes(contenido if isinstance(contenido, bytes) else str(contenido).encode("utf-8"))
        return p

    def medir(self, nombre: str, horas: float = 48) -> Dict[str, object]:
        return medir_bot(nombre, str(self.bots / nombre), str(self.hist), ALIAS_PRUEBA, horas, self.ahora)


def _con_taller(funcion: Callable[[_Taller], None]) -> Callable[[], None]:
    def envuelta() -> None:
        t = _Taller()
        try:
            funcion(t)
        finally:
            t.cerrar()
    envuelta.__name__ = funcion.__name__
    return envuelta


@_con_taller
def c_ventana_por_hora_del_evento(t: _Taller) -> None:
    t.bot("b")
    t.sesion("b", t.evento(47.9) + t.evento(48.2) + t.evento(-1))
    f = t.medir("b")
    _exige(f["engram-local"] == 1, "solo cuenta el evento dentro de la ventana, no el viejo ni el futuro")


@_con_taller
def c_ventana_no_se_amplia_ni_se_reduce(t: _Taller) -> None:
    t.bot("b")
    t.sesion("b", t.evento(40) + t.evento(60))
    _exige(t.medir("b", 48)["engram-local"] == 1, "con 48 h cuenta el de 40 h y no el de 60 h")
    _exige(t.medir("b", 24)["engram-local"] == 0, "con 24 h no cuenta el de 40 h")


@_con_taller
def c_evento_futuro_no_cuenta(t: _Taller) -> None:
    t.bot("b")
    t.sesion("b", t.evento(-1) + t.evento(-0.001))
    _exige(t.medir("b")["engram-local"] == 1, "un evento una hora en el futuro no cuenta; uno dentro de la tolerancia si")


@_con_taller
def c_ultima_linea_sin_salto_de_linea(t: _Taller) -> None:
    t.bot("b")
    t.sesion("b", t.evento(1).rstrip("\n"))
    _exige(t.medir("b")["engram-local"] == 1, "la ultima linea sin salto final se cuenta al llegar al final del archivo")


@_con_taller
def c_linea_cortada_por_el_tope_no_se_cuenta(t: _Taller) -> None:
    t.bot("b")
    ev = t.evento(1).rstrip("\n").encode("utf-8")
    t.sesion("b", ev + b"INVALID\n")
    with _Topes(TOPE_BYTES_ARCHIVO=len(ev)):
        f = t.medir("b")
    _exige(f["engram-local"] == 0 and f["parcial"] is True, "un JSON que termina justo en el tope y sigue con basura no cuenta y marca parcial")


@_con_taller
def c_tope_de_archivos_sobre_el_conjunto_ordenado(t: _Taller) -> None:
    t.bot("b")
    for n in ("a", "b", "c"):
        t.sesion("b", t.evento(1), n + ".jsonl")
    with _Topes(TOPE_ARCHIVOS=2):
        f = t.medir("b")
    _exige(f["engram-local"] == 2 and f["parcial"] is True, "el tope de archivos corta sobre el orden alfabetico y marca parcial")
    for n in ("c.jsonl",):
        os.remove(str(t.carpeta("b") / n))
    with _Topes(TOPE_ARCHIVOS=2):
        g = t.medir("b")
    _exige(g["engram-local"] == 2 and g["parcial"] is False, "con exactamente el tope de archivos no hay parcial")


@_con_taller
def c_tope_de_bytes_por_archivo(t: _Taller) -> None:
    t.bot("b")
    uno = t.evento(1)
    t.sesion("b", uno + t.evento(2))
    with _Topes(TOPE_BYTES_ARCHIVO=len(uno.encode("utf-8"))):
        f = t.medir("b")
    _exige(f["engram-local"] == 1 and f["parcial"] is True, "el tope de bytes por archivo corta la lectura y marca parcial")


@_con_taller
def c_presupuesto_de_bytes_antes_de_leer(t: _Taller) -> None:
    t.bot("b")
    p = t.sesion("b", t.evento(1))
    pedidos: List[int] = []
    original = globals()["_leer"]
    globals()["_leer"] = lambda fd, n: (pedidos.append(n), original(fd, n))[1]
    try:
        est = Estado()
        est.bytes_restantes = 1
        r = leer_archivo(str(p), os.lstat(str(p)), ALIAS_PRUEBA, 0, 9e18, est)
    finally:
        globals()["_leer"] = original
    _exige(bool(pedidos) and max(pedidos) <= 1 and r[0] == 0 and r[2] is True, "con un byte de presupuesto no se pide un bloque entero")
    est0 = Estado()
    est0.bytes_restantes = 0
    _exige(leer_archivo(str(p), os.lstat(str(p)), ALIAS_PRUEBA, 0, 9e18, est0) == (0, {}, True), "sin presupuesto no se abre el archivo")
    _exige(leer_archivo(str(p), os.lstat(str(p)), ALIAS_PRUEBA, 0, 9e18, Estado(plazo=-1.0))[2] is True, "con el plazo vencido no se lee")


@_con_taller
def c_linea_sobre_el_tope_se_descarta_completa(t: _Taller) -> None:
    t.bot("b")
    valido_largo = t.evento(1, relleno="y" * 400)
    t.sesion("b", valido_largo + t.evento(1))
    with _Topes(TOPE_LINEA=300):
        f = t.medir("b")
    _exige(f["engram-local"] == 1 and f["parcial"] is True, "una linea valida sobre el tope se descarta, la siguiente cuenta y el resultado es parcial")
    t.sesion("b", b"x" * 900 + t.evento(1).encode("utf-8"))
    with _Topes(TOPE_LINEA=300):
        g = t.medir("b")
    _exige(g["engram-local"] == 0 and g["parcial"] is True, "un evento pegado a una linea gigante sin salto de linea no cuenta")


@_con_taller
def c_fin_de_linea_descartada_reanuda_la_lectura(t: _Taller) -> None:
    t.bot("b")
    t.sesion("b", b"x" * 900 + b"\n" + t.evento(1).encode("utf-8") + t.evento(1).encode("utf-8"))
    with _Topes(TOPE_LINEA=300, BLOQUE=100):
        f = t.medir("b")
    _exige(f["engram-local"] == 2, "tras descartar una linea gigante se leen las siguientes")


@_con_taller
def c_anidado_excesivo_se_descarta_sin_excepcion(t: _Taller) -> None:
    t.bot("b")
    profundo = '{"type":"assistant","timestamp":"%s","message":{"content":[{"type":"tool_use","name":"mcp__engram__mem_save","input":%s}]}}\n' % (
        datetime.fromtimestamp(t.ahora - 60, timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z"), "[" * 40 + "]" * 40)
    t.sesion("b", profundo)
    f = t.medir("b")
    _exige(f["engram-local"] == 0 and f["parcial"] is True, "un anidado por encima del tope se descarta y marca parcial")
    for n in (1100, 1500, 5000):
        r = contar_linea(b"[" * n + b'"tool_use"' + b"]" * n, ALIAS_PRUEBA, 0, 9e18)
        _exige(r == (0, {}, True), "un anidado hostil no lanza excepcion")


@_con_taller
def c_linea_no_parseable_marca_parcial(t: _Taller) -> None:
    t.bot("b")
    t.sesion("b", b'{"type":"assistant","tool_use":\n')
    _exige(t.medir("b")["parcial"] is True, "una linea con tool_use que no se puede parsear marca parcial")
    t.sesion("b", b"esto no es json\n")
    _exige(t.medir("b")["parcial"] is True, "una linea que no es JSON pudo ser un evento danado y marca parcial")
    t.sesion("b", b'\n  \n{"type":"user","message":{"content":"x"}}\n{"type":"assistant","message":{"content":[{"type":"text"}]}}\n')
    f = t.medir("b")
    _exige(f["parcial"] is False and f["engram-local"] == 0, "lineas en blanco, de usuario o sin herramientas no marcan parcial")


@_con_taller
def c_archivo_truncado_tras_el_listado_marca_parcial(t: _Taller) -> None:
    t.bot("b")
    uno = t.evento(1).encode("utf-8")
    p = t.sesion("b", uno + t.evento(2).encode("utf-8"))
    previo = os.lstat(str(p))
    p.write_bytes(uno)
    n, c, parcial = leer_archivo(str(p), previo, ALIAS_PRUEBA, 0, 9e18, Estado())
    _exige(n == 1 and parcial is True, "un archivo mas corto de lo que midio el listado marca parcial")
    p.write_bytes(b"")
    _exige(leer_archivo(str(p), previo, ALIAS_PRUEBA, 0, 9e18, Estado())[2] is True, "un archivo vaciado tras el listado marca parcial")
    p.write_bytes(uno[:30])
    _exige(leer_archivo(str(p), previo, ALIAS_PRUEBA, 0, 9e18, Estado())[2] is True, "un truncamiento tras unos pocos bytes marca parcial")
    completo = uno + t.evento(2).encode("utf-8")
    p.write_bytes(completo[:-1])
    _exige(leer_archivo(str(p), previo, ALIAS_PRUEBA, 0, 9e18, Estado())[2] is True, "un truncamiento de un solo byte marca parcial")
    p.write_bytes(completo)
    _exige(leer_archivo(str(p), previo, ALIAS_PRUEBA, 0, 9e18, Estado())[2] is False, "un archivo integro no marca parcial")


@_con_taller
def c_orden_de_enumeracion_no_cambia_el_resultado(t: _Taller) -> None:
    t.bot("b")
    for n in ("c", "a", "b", "d"):
        t.sesion("b", t.evento(1), n + ".jsonl")
    directorio = str(t.carpeta("b"))
    original = globals()["_entradas"]
    globals()["_entradas"] = lambda d: iter(sorted(original(d), reverse=True))
    try:
        _exige(listar_nombres(directorio, 10) == ["a.jsonl", "b.jsonl", "c.jsonl", "d.jsonl"], "la enumeracion sale ordenada")
        with _Topes(TOPE_ARCHIVOS=2):
            alreves = t.medir("b")
    finally:
        globals()["_entradas"] = original
    with _Topes(TOPE_ARCHIVOS=2):
        derecho = t.medir("b")
    _exige(alreves == derecho and derecho["engram-local"] == 2, "el resultado no depende del orden del sistema de archivos")


@_con_taller
def c_tope_de_entradas_no_cuenta_nada_y_marca_parcial(t: _Taller) -> None:
    t.bot("b")
    for n in range(5):
        t.sesion("b", t.evento(1), f"s{n}.jsonl")
    with _Topes(TOPE_ENTRADAS=3):
        _exige(listar_nombres(str(t.carpeta("b")), 3) is None, "una carpeta con mas entradas que el tope es desconocida")
        f = t.medir("b")
    _exige(f["parcial"] is True and f["engram-local"] == 0 and brechas(f) == ["parcial"], "sobre el tope de entradas no se cuenta nada y la brecha no es concluyente")
    with _Topes(TOPE_ENTRADAS=5):
        _exige(listar_nombres(str(t.carpeta("b")), 5) == sorted(f"s{n}.jsonl" for n in range(5)), "con exactamente el tope de entradas la carpeta se lista completa")
        g = t.medir("b")
    _exige(g["parcial"] is False and g["engram-local"] == 5, "con exactamente el tope de entradas no hay parcial")


@_con_taller
def c_archivo_antiguo_se_omite_y_se_informa(t: _Taller) -> None:
    t.bot("b")
    p = t.sesion("b", t.evento(1))
    cincuenta_h = time.time() - 50 * 3600
    os.utime(str(p), (cincuenta_h, cincuenta_h))
    _exige(t.medir("b")["engram-local"] == 1, "un mtime de 50 h no oculta un evento actual (la ventana la decide la hora del evento)")
    treinta_d = time.time() - 30 * 86400
    os.utime(str(p), (treinta_d, treinta_d))
    f = t.medir("b")
    _exige(f["omitidos_antiguos"] == 1 and f["engram-local"] == 0, "un archivo mucho mas antiguo que la ventana se omite y se informa")


@_con_taller
def c_carpeta_de_historial_enlazada_no_cuenta(t: _Taller) -> None:
    t.bot("b")
    (t.fuera / "externo.jsonl").write_text(t.evento(1), encoding="utf-8")
    os.symlink(str(t.fuera), str(t.hist / carpeta_historial(str(t.bots / "b"))))
    _exige(t.medir("b")["sin_historial"] is True, "una carpeta de historial enlazada no cuenta")


@_con_taller
def c_archivo_enlazado_o_con_enlace_duro_no_cuenta(t: _Taller) -> None:
    externo = t.fuera / "externo.jsonl"
    externo.write_text(t.evento(1), encoding="utf-8")
    t.bot("enlazado")
    os.symlink(str(externo), str(t.carpeta("enlazado") / "e.jsonl"))
    f = t.medir("enlazado")
    _exige(f["engram-local"] == 0 and f["parcial"] is True, "un jsonl enlazado no cuenta y marca parcial")
    t.bot("duro")
    os.link(str(externo), str(t.carpeta("duro") / "h.jsonl"))
    g = t.medir("duro")
    _exige(g["engram-local"] == 0 and g["parcial"] is True, "un jsonl con enlace duro no cuenta y marca parcial")
    _exige(archivo_regular_unico(os.lstat(str(t.carpeta("enlazado") / "e.jsonl"))) is False, "un enlace simbolico no es un archivo regular de un solo nombre")
    _exige(archivo_regular_unico(os.lstat(str(externo))) is False and archivo_regular_unico(os.lstat(str(t.carpeta("duro") / "h.jsonl"))) is False, "un enlace duro no es un archivo de un solo nombre")


@_con_taller
def c_apertura_no_sigue_enlaces(t: _Taller) -> None:
    objetivo = t.fuera / "o.jsonl"
    objetivo.write_text("x\n", encoding="utf-8")
    enlace = t.fuera / "l.jsonl"
    os.symlink(str(objetivo), str(enlace))
    _exige(abrir_sin_enlaces(str(enlace), os.stat(str(objetivo))) is None, "abrir un enlace falla aunque su destino sea regular")
    fd = abrir_sin_enlaces(str(objetivo), os.lstat(str(objetivo)))
    _exige(fd is not None, "un archivo regular se abre")
    if fd is not None:
        os.close(fd)


@_con_taller
def c_apertura_exige_la_identidad_del_listado(t: _Taller) -> None:
    a = t.fuera / "a.jsonl"
    b = t.fuera / "b.jsonl"
    a.write_text("a\n", encoding="utf-8")
    b.write_text("b\n", encoding="utf-8")
    _exige(abrir_sin_enlaces(str(a), os.lstat(str(b))) is None, "un archivo distinto del que aprobo el listado no se abre")


@_con_taller
def c_codigo_enlazado_no_exige_codebase(t: _Taller) -> None:
    externo = t.fuera / "x.py"
    externo.write_text("x=1\n", encoding="utf-8")
    t.bot("a")
    os.symlink(str(externo), str(t.bots / "a" / "x.py"))
    _exige(tiene_codigo(str(t.bots / "a")) is False, "un .py enlazado no activa la exigencia de codebase")
    t.bot("b")
    (t.fuera / "carpeta").mkdir()
    (t.fuera / "carpeta" / "y.py").write_text("x=1\n", encoding="utf-8")
    os.symlink(str(t.fuera / "carpeta"), str(t.bots / "b" / "src"))
    _exige(tiene_codigo(str(t.bots / "b")) is False, "una carpeta enlazada no se recorre")
    t.bot("c")
    (t.bots / "c" / "app.py").write_text("x=1\n", encoding="utf-8")
    _exige(tiene_codigo(str(t.bots / "c")) is True, "un .py real activa la exigencia")
    t.bot("d")
    (t.bots / "d" / "memory").mkdir()
    (t.bots / "d" / "memory" / "n.py").write_text("x=1\n", encoding="utf-8")
    _exige(tiene_codigo(str(t.bots / "d")) is False, "codigo solo en memory o skills no exige codebase")


@_con_taller
def c_codigo_desconocido_por_tope_es_parcial_y_no_oculta_la_brecha(t: _Taller) -> None:
    t.bot("b")
    t.sesion("b", t.evento(1))
    (t.bots / "b" / "z.py").write_text("x=1\n", encoding="utf-8")
    antes = t.medir("b")
    _exige(antes["codigo"] is True and brechas(antes) == ["codebase"], "con codigo y sin llamadas de codebase hay brecha concluyente")
    with _Topes(TOPE_ENTRADAS_CODIGO=5):
        for i in range(10):
            (t.bots / "b" / f"e{i:02d}").write_bytes(b"")
        despues = t.medir("b")
    _exige(despues["codigo"] is None and es_parcial(despues) and brechas(despues) == ["parcial"], "si el tope impide buscar codigo el resultado es parcial y la brecha no desaparece como exito")


@_con_taller
def c_nombre_de_bot_con_gramatica_positiva_completa(t: _Taller) -> None:
    t.bot("bueno")
    t.sesion("bueno", t.evento(1))
    for malo in ("Bueno", "bot\n", "-x", "x y", "a" * 65, "x.y"):
        try:
            (t.bots / malo).mkdir()
        except OSError:
            continue
        t.sesion(malo, t.evento(1))
    nombres = [str(f["bot"]) for f in medir(str(t.bots), str(t.hist), ALIAS_PRUEBA, 48, t.ahora)]
    _exige(nombres == ["bueno"], "solo los nombres que cumplen la gramatica completa se miden")


@_con_taller
def c_alias_de_maquina_con_gramatica_positiva_completa(t: _Taller) -> None:
    for bueno in ("vm-1", "a", "host.lan_2", "A" * 40):
        _exige(validar_maquina(bueno) == bueno, f"alias valido aceptado: {len(bueno)}")
    for malo in ("", "a\n", "..", ".x", "x.", "-x", "a..b", "A" * 41, "a b", "é", "a/b", "a\x00"):
        try:
            validar_maquina(malo)
        except ValueError as exc:
            _exige(str(exc) == "argumento_invalido", "el alias invalido da un error de categoria cerrada")
            continue
        raise AssertionError("un alias que no cumple la gramatica se rechaza")


@_con_taller
def c_raiz_normalizada_sin_enlaces_ni_barra_final(t: _Taller) -> None:
    real = t.bots
    os.symlink(str(real), str(t.base / "enlace"))
    _exige(normalizar_raiz(str(real), "raiz") == str(real), "una raiz real se acepta")
    _exige(normalizar_raiz(str(real) + "/", "raiz") == str(real), "la barra final se normaliza")
    _exige(normalizar_raiz(str(t.base) + "//bots/./", "raiz") == str(real), "//, ./ y barra final se normalizan una sola vez")
    _exige(normalizar_raiz(str(t.base / "fuera" / ".." / "bots"), "raiz") == str(real), "los .. se normalizan antes de comprobar")
    for malo in (str(t.base / "enlace"), str(t.base / "enlace") + "/", str(t.base / "enlace" / "."), str(t.base / "enlace") + "//"):
        try:
            normalizar_raiz(malo, "raiz_x")
        except ValueError as exc:
            _exige(str(exc) == "raiz_x", "una raiz enlazada da el error de su categoria")
            continue
        raise AssertionError("una raiz enlazada se rechaza con o sin barra final")
    (t.fuera / "dentro").mkdir()
    os.symlink(str(t.fuera), str(t.base / "padre"))
    try:
        normalizar_raiz(str(t.base / "padre" / "dentro"), "raiz_x")
    except ValueError:
        pass
    else:
        raise AssertionError("una raiz con un enlace en un componente intermedio se rechaza")
    previo = os.getcwd()
    os.chdir(str(t.base))
    try:
        _exige(normalizar_raiz("bots", "raiz") == str(real), "una ruta relativa se vuelve absoluta una sola vez")
    finally:
        os.chdir(previo)


@_con_taller
def c_raiz_inexistente_es_un_error(t: _Taller) -> None:
    try:
        normalizar_raiz(str(t.base / "no-existe"), "raiz_x")
    except ValueError as exc:
        _exige(str(exc) == "raiz_x", "la raiz inexistente da su categoria")
    else:
        raise AssertionError("una raiz inexistente es un error, no un exito vacio")
    (t.base / "archivo").write_text("x", encoding="utf-8")
    try:
        normalizar_raiz(str(t.base / "archivo"), "raiz_x")
    except ValueError:
        pass
    else:
        raise AssertionError("una raiz que no es directorio se rechaza")


@_con_taller
def c_la_salida_no_emite_rutas_ni_contenido(t: _Taller) -> None:
    t.bot("b")
    t.sesion("b", t.evento(1, relleno=SENTINELA) + t.evento(1, "Bash"))
    filas = medir(str(t.bots), str(t.hist), ALIAS_PRUEBA, 48, t.ahora)
    for f in filas:
        f["brechas"] = brechas(f)
    salida = formatear(filas, "local", 48) + json.dumps(filas)
    home = os.path.expanduser("~")
    _exige(str(t.base) not in salida and (len(home) < 4 or home not in salida) and "/" not in salida, "la salida no emite rutas")
    _exige(SENTINELA not in salida and "Bash" not in salida, "la salida no contiene argumentos ni otras herramientas")


@_con_taller
def c_ventana_incluye_ambos_extremos(t: _Taller) -> None:
    hora = "2027-01-02T03:04:05.000Z"
    instante = _hora(hora)
    linea = json.dumps({"type": "assistant", "timestamp": hora, "message": {"content": [{"type": "tool_use", "name": "mcp__engram__mem_save"}]}}).encode("utf-8")
    _exige(instante is not None, "la hora de prueba es legible")
    inicio = contar_linea(linea, ALIAS_PRUEBA, instante, instante + 100)  # type: ignore[operator]
    fin = contar_linea(linea, ALIAS_PRUEBA, instante - 100, instante)  # type: ignore[operator]
    _exige(inicio[0] == 1 and fin[0] == 1, "un evento justo en el inicio o en el fin de la ventana cuenta")
    _exige(contar_linea(linea, ALIAS_PRUEBA, instante + 0.001, instante + 100)[0] == 0, "un evento apenas antes del inicio no cuenta")  # type: ignore[operator]
    _exige(contar_linea(linea, ALIAS_PRUEBA, instante - 100, instante - 0.001)[0] == 0, "un evento apenas despues del fin no cuenta")  # type: ignore[operator]


@_con_taller
def c_archivos_vacios_no_consumen_el_tope(t: _Taller) -> None:
    t.bot("b")
    for n in range(5):
        t.sesion("b", b"", f"a{n}.jsonl")
    t.sesion("b", t.evento(1), "z.jsonl")
    with _Topes(TOPE_ARCHIVOS=2):
        f = t.medir("b")
    _exige(f["engram-local"] == 1 and f["parcial"] is False, "los archivos vacios no ocupan el tope de archivos ni se leen")


@_con_taller
def c_evento_con_escape_unicode_se_cuenta_por_estructura(t: _Taller) -> None:
    t.bot("b")
    hora = datetime.fromtimestamp(t.ahora - 60, timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")
    escapado = ('{"type":"assistant","timestamp":"%s","message":{"content":[{"type":"tool\\u005fuse","name":"mcp__engram__x"}]}}\n' % hora).encode("utf-8")
    _exige(b"tool_use" not in escapado, "la linea de prueba no contiene la subcadena literal")
    t.sesion("b", escapado)
    f = t.medir("b")
    _exige(f["engram-local"] == 1 and f["parcial"] is False, "un tool_use escrito con escapes unicode se cuenta por estructura")


@_con_taller
def c_acceso_denegado_no_es_exito(t: _Taller) -> None:
    t.bot("b")
    t.sesion("b", t.evento(1))
    original = globals()["_lstat_os"]
    objetivo = str(t.bots / "b")

    def sin_permiso(ruta: str) -> os.stat_result:
        if str(ruta) == objetivo:
            raise PermissionError(13, "sin permiso")
        return original(ruta)

    globals()["_lstat_os"] = sin_permiso
    try:
        try:
            medir(str(t.bots), str(t.hist), ALIAS_PRUEBA, 48, t.ahora)
        except ValueError as exc:
            _exige(str(exc) == "acceso_invalido", "un error de acceso al listar bots es un error de categoria cerrada")
        else:
            raise AssertionError("un error de acceso a la carpeta de un bot no puede dar exito con cero filas")
    finally:
        globals()["_lstat_os"] = original
    if hasattr(os, "geteuid") and os.geteuid() != 0:
        os.chmod(str(t.bots), 0o444)
        try:
            try:
                medir(str(t.bots), str(t.hist), ALIAS_PRUEBA, 48, t.ahora)
            except ValueError as exc:
                _exige(str(exc) == "acceso_invalido", "una raiz de bots sin permiso de busqueda es un error de categoria cerrada")
            else:
                raise AssertionError("una raiz de bots sin permiso de busqueda no puede dar exito con cero filas")
        finally:
            os.chmod(str(t.bots), 0o755)


@_con_taller
def c_acceso_denegado_al_historial_marca_parcial(t: _Taller) -> None:
    t.bot("b")
    t.sesion("b", t.evento(1))
    original = globals()["_lstat_os"]
    carpeta = str(t.carpeta("b"))

    def sin_permiso(ruta: str) -> os.stat_result:
        if str(ruta) == carpeta:
            raise PermissionError(13, "sin permiso")
        return original(ruta)

    globals()["_lstat_os"] = sin_permiso
    try:
        f = t.medir("b")
    finally:
        globals()["_lstat_os"] = original
    _exige(f["parcial"] is True and f["engram-local"] == 0, "un historial sin permiso marca parcial y no cuenta nada")


def _espera_acceso_invalido(t: _Taller, mensaje: str) -> None:
    try:
        medir(str(t.bots), str(t.hist), ALIAS_PRUEBA, 48, t.ahora)
    except ValueError as exc:
        _exige(str(exc) == "acceso_invalido", mensaje + ": error de categoria cerrada")
    else:
        raise AssertionError(mensaje + ": no puede dar exito")


@_con_taller
def c_acceso_denegado_en_cualquier_nivel_del_arbol_de_bots(t: _Taller) -> None:
    """Raiz, carpeta de bot, subcarpeta y subnivel profundo, con permisos reales (0444 y 0000) y con fallos inyectados."""
    t.bot("b")
    (t.bots / "b" / "sub" / "hondo").mkdir(parents=True)
    (t.bots / "b" / "sub" / "hondo" / "a.py").write_text("x=1\n", encoding="utf-8")
    (t.bots / "b" / "memory").mkdir()
    t.sesion("b", t.evento(1))
    original_lstat = globals()["_lstat_os"]
    original_entradas = globals()["_entradas"]
    for nivel, ruta in (("la carpeta de un bot", t.bots / "b"), ("una subcarpeta", t.bots / "b" / "sub"), ("un subnivel profundo", t.bots / "b" / "sub" / "hondo"), ("una carpeta ignorada", t.bots / "b" / "memory")):
        objetivo = str(ruta)

        def sin_permiso_lstat(r: str, objetivo: str = objetivo) -> os.stat_result:
            if str(r) == objetivo:
                raise PermissionError(13, "sin permiso")
            return original_lstat(r)

        def sin_permiso_listado(d: str, objetivo: str = objetivo) -> Iterator[str]:
            if str(d) == objetivo:
                raise PermissionError(13, "sin permiso")
            return original_entradas(d)

        globals()["_lstat_os"] = sin_permiso_lstat
        try:
            _espera_acceso_invalido(t, f"acceso denegado a la entrada de {nivel}")
        finally:
            globals()["_lstat_os"] = original_lstat
        globals()["_entradas"] = sin_permiso_listado
        try:
            _espera_acceso_invalido(t, f"acceso denegado al listado de {nivel}")
        finally:
            globals()["_entradas"] = original_entradas
    globals()["_lstat_os"] = lambda r: (_ for _ in ()).throw(PermissionError(13, "sin permiso")) if str(r) == str(t.bots / "b") else original_lstat(r)
    try:
        _espera_acceso_invalido(t, "acceso denegado a la carpeta de un bot")
    finally:
        globals()["_lstat_os"] = original_lstat
    # permisos reales: solo sin privilegios (como root el sistema no niega el acceso)
    if hasattr(os, "geteuid") and os.geteuid() == 0:
        return
    destinos = (t.bots, t.bots / "b", t.bots / "b" / "sub", t.bots / "b" / "sub" / "hondo", t.bots / "b" / "memory")
    for destino in destinos:
        for modo in ((0o000,) if destino.name == "memory" else (0o444, 0o000)):  # una carpeta ignorada no se inspecciona: solo su listado
            os.chmod(str(destino), modo)
            try:
                _espera_acceso_invalido(t, f"permisos {modo:o} reales")
            finally:
                os.chmod(str(destino), 0o755)
    _exige(len(medir(str(t.bots), str(t.hist), ALIAS_PRUEBA, 48, t.ahora)) == 1, "con los permisos restaurados se mide el bot")


def _referencia_codigo(raiz: str) -> bool:
    """Recorrido de referencia independiente: hay algun archivo de codigo bajo la raiz."""
    for _dir, _dirs, archivos in os.walk(raiz, followlinks=False):
        for a in archivos:
            if os.path.splitext(a)[1].lower() in EXT_CODIGO:
                return True
    return False


def _arboles_completos(profundidad: int, nombres: Tuple[str, ...]) -> Iterator[Dict[str, object]]:
    """Tabla completa de arboles: cada nombre puede faltar, ser un archivo de codigo, un archivo de texto o una carpeta con un arbol menor."""
    import itertools

    if profundidad <= 0:
        yield {}
        return
    hijos = list(_arboles_completos(profundidad - 1, nombres)) if profundidad > 1 else [{}]
    opciones: List[object] = [None, "c", "t"] + hijos
    for combo in itertools.product(range(len(opciones)), repeat=len(nombres)):
        yield {n: opciones[i] for n, i in zip(nombres, combo) if opciones[i] is not None}


def _arbol_aleatorio(rnd: "random.Random", profundidad: int, nombres: Tuple[str, ...]) -> Dict[str, object]:
    arbol: Dict[str, object] = {}
    for n in nombres:
        e = rnd.randint(0, 4 if profundidad > 1 else 3)
        if e == 1:
            arbol[n] = "c"
        elif e == 2:
            arbol[n] = "t"
        elif e == 3:
            arbol[n] = {}
        elif e == 4:
            arbol[n] = _arbol_aleatorio(rnd, profundidad - 1, nombres)
    return arbol


def _crear_arbol(raiz: Path, spec: Dict[str, object]) -> List[Tuple[Path, int]]:
    """Crea el arbol; devuelve (carpeta, numero de entradas) de cada carpeta, raiz incluida."""
    carpetas: List[Tuple[Path, int]] = []

    def rec(ruta: Path, s: Dict[str, object]) -> None:
        ruta.mkdir(exist_ok=True)
        for nombre, v in s.items():
            if v == "c":
                (ruta / (nombre + ".py")).write_text("x = 1\n", encoding="utf-8")
            elif v == "t":
                (ruta / (nombre + ".txt")).write_text("x\n", encoding="utf-8")
            else:
                rec(ruta / nombre, v)  # type: ignore[arg-type]
        carpetas.append((ruta, len(os.listdir(str(ruta)))))

    rec(raiz, spec)
    return carpetas


def _medir_arbol(t: _Taller) -> List[Dict[str, object]]:
    return medir(str(t.bots), str(t.hist), ALIAS_PRUEBA, 48, t.ahora)


def _resultado_o_error(t: _Taller) -> object:
    try:
        return _medir_arbol(t)
    except ValueError as exc:
        return str(exc)


def _con_denegado_inyectado(t: _Taller, carpeta: Path, modo: int) -> object:
    """Mide con un fallo de acceso inyectado como lo daria el sistema: 0o000 niega el listado y 0o444 niega las entradas."""
    original_lstat = globals()["_lstat_os"]
    original_entradas = globals()["_entradas"]
    objetivo = str(carpeta)

    def lstat_denegado(r: str) -> os.stat_result:
        if os.path.dirname(str(r)) == objetivo:
            raise PermissionError(13, "sin permiso")
        return original_lstat(r)

    def entradas_denegadas(d: str) -> Iterator[str]:
        if str(d) == objetivo:
            raise PermissionError(13, "sin permiso")
        return original_entradas(d)

    if modo == 0o000:
        globals()["_entradas"] = entradas_denegadas
    else:
        globals()["_lstat_os"] = lstat_denegado
    try:
        return _resultado_o_error(t)
    finally:
        globals()["_lstat_os"] = original_lstat
        globals()["_entradas"] = original_entradas


def _con_denegado_real(t: _Taller, carpeta: Path, modo: int) -> object:
    os.chmod(str(carpeta), modo)
    try:
        return _resultado_o_error(t)
    finally:
        os.chmod(str(carpeta), 0o755)


def c_recorrido_completo_detecta_el_acceso_denegado_en_cualquier_posicion() -> None:
    """Tabla completa de arboles pequenos y arboles aleatorios con semilla fija: un directorio denegado
    (0000 y 0444) en cada posicion posible, antes o despues del primer archivo de codigo, da siempre
    `acceso_invalido`; sin denegado el resultado iguala a un recorrido de referencia independiente.
    Con permisos reales solo sin privilegios (como root el sistema no niega el acceso): se omiten de forma explicita."""
    import random
    import shutil

    es_root = hasattr(os, "geteuid") and os.geteuid() == 0
    rnd = random.Random(2027)
    arboles: List[Dict[str, object]] = list(_arboles_completos(2, ("a", "z")))
    arboles += [_arbol_aleatorio(rnd, 3, ("a", "m", "z")) for _ in range(120)]
    t = _Taller()
    try:
        for spec in arboles:
            raiz = t.bots / "b"
            carpetas = _crear_arbol(raiz, spec)
            try:
                esperado = _referencia_codigo(str(raiz))
                limpio = _medir_arbol(t)
                _exige(len(limpio) == 1 and limpio[0]["codigo"] is esperado and tiene_codigo(str(raiz)) is esperado, "sin denegado el resultado iguala al recorrido de referencia")
                for carpeta, entradas in carpetas:
                    for modo in (0o000, 0o444):
                        detectable = modo == 0o000 or entradas > 0
                        r = _con_denegado_inyectado(t, carpeta, modo)
                        if detectable:
                            _exige(r == "acceso_invalido", "un acceso denegado en cualquier carpeta del arbol da acceso_invalido, aunque haya codigo antes o despues")
                        else:
                            _exige(r == limpio, "una carpeta vacia sin permiso de busqueda no tiene nada que negar")
                        if not es_root and rnd.random() < 0.08:
                            r = _con_denegado_real(t, carpeta, modo)
                            if detectable:
                                _exige(r == "acceso_invalido", "con permisos reales un acceso denegado en cualquier carpeta da acceso_invalido")
                            else:
                                _exige(r == limpio, "con permisos reales una carpeta vacia sin busqueda no cambia el resultado")
            finally:
                shutil.rmtree(str(raiz), ignore_errors=True)
    finally:
        t.cerrar()


def c_alias_del_manifiesto_reconoce_cada_servidor() -> None:
    real = cargar_alias(Path(__file__).resolve().parent.parent / "plugin" / "kaizen-method" / "mcps-obligatorios.json")
    _exige(real == ALIAS_PRUEBA, "los alias de prueba son exactamente los del manifiesto de MCP obligatorios")
    for servidor, canonico in (("engram-bot", "engram-local"), ("plugin_engram_engram", "engram-local"), ("engram", "engram-local"), ("codebase", "codebase"), ("codebase-memory-mcp", "codebase")):
        _exige(mcp_de_herramienta(f"mcp__{servidor}__x", real) == canonico, f"el servidor {servidor} se reconoce")


def c_toda_excepcion_sale_como_codigo_fijo() -> None:
    import contextlib
    import io

    original = globals()["ejecutar"]

    def explota(_argv: List[str]) -> int:
        raise RecursionError(SENTINELA + " /ruta/privada")

    globals()["ejecutar"] = explota
    err = io.StringIO()
    try:
        try:
            with contextlib.redirect_stderr(err):
                codigo = main(["--horas", "1"])
        except BaseException:
            raise AssertionError("main deja escapar una excepcion")
    finally:
        globals()["ejecutar"] = original
    _exige(codigo == 1 and err.getvalue() == "FAIL: error_interno\n", "toda excepcion sale como codigo fijo, sin mensaje, traceback ni ruta")


CONTROLES: Dict[str, Callable[[], None]] = {
    "ventana_por_hora_del_evento": c_ventana_por_hora_del_evento,
    "ventana_no_se_amplia_ni_se_reduce": c_ventana_no_se_amplia_ni_se_reduce,
    "evento_futuro_no_cuenta": c_evento_futuro_no_cuenta,
    "ultima_linea_sin_salto_de_linea": c_ultima_linea_sin_salto_de_linea,
    "linea_cortada_por_el_tope_no_se_cuenta": c_linea_cortada_por_el_tope_no_se_cuenta,
    "tope_de_archivos_sobre_el_conjunto_ordenado": c_tope_de_archivos_sobre_el_conjunto_ordenado,
    "tope_de_bytes_por_archivo": c_tope_de_bytes_por_archivo,
    "presupuesto_de_bytes_antes_de_leer": c_presupuesto_de_bytes_antes_de_leer,
    "linea_sobre_el_tope_se_descarta_completa": c_linea_sobre_el_tope_se_descarta_completa,
    "fin_de_linea_descartada_reanuda_la_lectura": c_fin_de_linea_descartada_reanuda_la_lectura,
    "anidado_excesivo_se_descarta_sin_excepcion": c_anidado_excesivo_se_descarta_sin_excepcion,
    "linea_no_parseable_marca_parcial": c_linea_no_parseable_marca_parcial,
    "archivo_truncado_tras_el_listado_marca_parcial": c_archivo_truncado_tras_el_listado_marca_parcial,
    "orden_de_enumeracion_no_cambia_el_resultado": c_orden_de_enumeracion_no_cambia_el_resultado,
    "tope_de_entradas_no_cuenta_nada_y_marca_parcial": c_tope_de_entradas_no_cuenta_nada_y_marca_parcial,
    "archivo_antiguo_se_omite_y_se_informa": c_archivo_antiguo_se_omite_y_se_informa,
    "carpeta_de_historial_enlazada_no_cuenta": c_carpeta_de_historial_enlazada_no_cuenta,
    "archivo_enlazado_o_con_enlace_duro_no_cuenta": c_archivo_enlazado_o_con_enlace_duro_no_cuenta,
    "apertura_no_sigue_enlaces": c_apertura_no_sigue_enlaces,
    "apertura_exige_la_identidad_del_listado": c_apertura_exige_la_identidad_del_listado,
    "codigo_enlazado_no_exige_codebase": c_codigo_enlazado_no_exige_codebase,
    "codigo_desconocido_por_tope_es_parcial": c_codigo_desconocido_por_tope_es_parcial_y_no_oculta_la_brecha,
    "nombre_de_bot_con_gramatica_positiva_completa": c_nombre_de_bot_con_gramatica_positiva_completa,
    "alias_de_maquina_con_gramatica_positiva_completa": c_alias_de_maquina_con_gramatica_positiva_completa,
    "raiz_normalizada_sin_enlaces_ni_barra_final": c_raiz_normalizada_sin_enlaces_ni_barra_final,
    "raiz_inexistente_es_un_error": c_raiz_inexistente_es_un_error,
    "la_salida_no_emite_rutas_ni_contenido": c_la_salida_no_emite_rutas_ni_contenido,
    "ventana_incluye_ambos_extremos": c_ventana_incluye_ambos_extremos,
    "archivos_vacios_no_consumen_el_tope": c_archivos_vacios_no_consumen_el_tope,
    "evento_con_escape_unicode_se_cuenta_por_estructura": c_evento_con_escape_unicode_se_cuenta_por_estructura,
    "acceso_denegado_no_es_exito": c_acceso_denegado_no_es_exito,
    "acceso_denegado_al_historial_marca_parcial": c_acceso_denegado_al_historial_marca_parcial,
    "acceso_denegado_en_cualquier_nivel_del_arbol_de_bots": c_acceso_denegado_en_cualquier_nivel_del_arbol_de_bots,
    "recorrido_completo_detecta_el_acceso_denegado_en_cualquier_posicion": c_recorrido_completo_detecta_el_acceso_denegado_en_cualquier_posicion,
    "alias_del_manifiesto_reconoce_cada_servidor": c_alias_del_manifiesto_reconoce_cada_servidor,
    "toda_excepcion_sale_como_codigo_fijo": c_toda_excepcion_sale_como_codigo_fijo,
}


def _marca(nombre: str) -> str:
    return "# CTRL" + "-" + nombre  # la marca nunca aparece completa como literal en esta tabla


def _mutaciones() -> List[Tuple[str, List[Tuple[str, str]]]]:
    """(control, [(marca de linea, codigo sustituto)]): altera el archivo real para que el control deje de actuar."""
    m = _marca
    return [
        ("ventana_por_hora_del_evento", [(m("ventana"), "if False:")]),
        ("ventana_no_se_amplia_ni_se_reduce", [(m("ventana_horas"), "desde = ahora - horas * 3600 * 2")]),
        ("ventana_no_se_amplia_ni_se_reduce", [(m("ventana_horas"), "desde = ahora - horas * 1800")]),
        ("evento_futuro_no_cuenta", [(m("futuro"), "hasta = ahora + 10 ** 9")]),
        ("ventana_incluye_ambos_extremos", [(m("ventana"), "if t <= desde or t > hasta:")]),
        ("ventana_incluye_ambos_extremos", [(m("ventana"), "if t < desde or t >= hasta:")]),
        ("archivos_vacios_no_consumen_el_tope", [(m("vacios"), "if False:")]),
        ("evento_con_escape_unicode_se_cuenta_por_estructura", [(m("filtro_estructural"), "if b\"tool_use\" not in linea:")]),
        ("acceso_denegado_no_es_exito", [(m("acceso_denegado"), "pass")]),
        ("acceso_denegado_al_historial_marca_parcial", [(m("acceso_historial"), "pass")]),
        ("acceso_denegado_en_cualquier_nivel_del_arbol_de_bots", [(m("acceso_listado"), "return None")]),
        ("acceso_denegado_en_cualquier_nivel_del_arbol_de_bots", [(m("acceso_codigo"), "continue")]),
        ("acceso_denegado_en_cualquier_nivel_del_arbol_de_bots", [(m("acceso_ignoradas"), "pass")]),
        ("recorrido_completo_detecta_el_acceso_denegado_en_cualquier_posicion", [(m("recorrido_completo"), "return True, False")]),
        ("recorrido_completo_detecta_el_acceso_denegado_en_cualquier_posicion", [(m("acceso_codigo"), "continue")]),
        ("recorrido_completo_detecta_el_acceso_denegado_en_cualquier_posicion", [(m("acceso_listado"), "return None")]),
        ("alias_del_manifiesto_reconoce_cada_servidor", [(m("alias_engram_bot"), "ALIAS_PRUEBA = {\"codebase-memory-mcp\": \"codebase\", \"codebase\": \"codebase\", \"engram\": \"engram-local\", \"plugin_engram_engram\": \"engram-local\"}")]),
        ("tope_de_archivos_sobre_el_conjunto_ordenado", [(m("tope_archivos"), "if len(candidatos) >= TOPE_ARCHIVOS:")]),
        ("tope_de_entradas_no_cuenta_nada_y_marca_parcial", [(m("tope_entradas"), "if len(nombres) >= tope:")]),
        ("archivo_truncado_tras_el_listado_marca_parcial", [(m("truncamiento"), "if leidos + 1 < previo.st_size:")]),
        ("ultima_linea_sin_salto_de_linea", [(m("ultima_linea"), "if False:")]),
        ("linea_cortada_por_el_tope_no_se_cuenta", [(m("final_sin_eof"), "if True:")]),
        ("tope_de_archivos_sobre_el_conjunto_ordenado", [(m("tope_archivos"), "if False:")]),
        ("tope_de_bytes_por_archivo", [(m("tope_bytes"), "pedir = min(pedir, 10 ** 12)")]),
        ("presupuesto_de_bytes_antes_de_leer", [(m("presupuesto"), "pedir = BLOQUE")]),
        ("linea_sobre_el_tope_se_descarta_completa", [(m("linea_gigante"), "if False:")]),
        ("fin_de_linea_descartada_reanuda_la_lectura", [(m("fin_linea_descartada"), "descartando = True")]),
        ("anidado_excesivo_se_descarta_sin_excepcion", [(m("profundidad"), "if False:")]),
        ("linea_no_parseable_marca_parcial", [(m("descarte_json"), "return 0, {}, False")]),
        ("archivo_truncado_tras_el_listado_marca_parcial", [(m("truncamiento"), "if False:")]),
        ("orden_de_enumeracion_no_cambia_el_resultado", [(m("orden"), "return nombres")]),
        ("tope_de_entradas_no_cuenta_nada_y_marca_parcial", [(m("tope_entradas"), "if False:")]),
        ("archivo_antiguo_se_omite_y_se_informa", [(m("antiguedad"), "if False:")]),
        ("carpeta_de_historial_enlazada_no_cuenta", [(m("confinamiento_directorio"), "return os.path.isdir(ruta)")]),
        ("archivo_enlazado_o_con_enlace_duro_no_cuenta", [(m("archivo_regular_unico"), "return True")]),
        ("apertura_no_sigue_enlaces", [(m("sin_seguir_enlaces"), "flags = os.O_RDONLY")]),
        ("apertura_exige_la_identidad_del_listado", [(m("identidad_archivo"), "misma = True")]),
        ("codigo_enlazado_no_exige_codebase", [(m("confinamiento_codigo_dir"), "if os.path.isdir(ruta):")]),
        ("codigo_enlazado_no_exige_codebase", [(m("confinamiento_codigo_archivo"), "elif os.path.splitext(nombre)[1].lower() in EXT_CODIGO:")]),
        ("codigo_desconocido_por_tope_es_parcial", [(m("codigo_incierto"), "truncado = False")]),
        ("nombre_de_bot_con_gramatica_positiva_completa", [(m("nombre_bot"), "PATRON_BOT = re.compile(r\".*\")")]),
        ("nombre_de_bot_con_gramatica_positiva_completa", [(m("nombre_bot_filtro"), "if False:")]),
        ("alias_de_maquina_con_gramatica_positiva_completa", [(m("alias_maquina"), "PATRON_MAQUINA = re.compile(r\".*\")")]),
        ("alias_de_maquina_con_gramatica_positiva_completa", [(m("alias_maquina_validacion"), "if False:")]),
        ("raiz_normalizada_sin_enlaces_ni_barra_final", [(m("confinamiento_raiz"), "if False:"), (m("confinamiento_componentes"), "if False:")]),
        ("raiz_inexistente_es_un_error", [(m("raiz_existe"), "if False:")]),
        ("la_salida_no_emite_rutas_ni_contenido", [(m("sin_rutas"), "return \"\\n\".join(lineas) + os.path.expanduser(\"~\") + os.getcwd()")]),
        ("toda_excepcion_sale_como_codigo_fijo", [(m("errores_cerrados"), "except KeyboardInterrupt:")]),
    ]


def _alterar(fuente: str, cambios: List[Tuple[str, str]]) -> str:
    """Sustituye, conservando la sangria, cada linea que lleva la marca; exige que la marca exista."""
    lineas = fuente.split("\n")
    for marca, nuevo in cambios:
        tocadas = 0
        for i, linea in enumerate(lineas):
            if linea.rstrip().endswith(marca):
                sangria = linea[: len(linea) - len(linea.lstrip())]
                lineas[i] = sangria + nuevo
                tocadas += 1
        if tocadas == 0:
            raise AssertionError("una marca de control no existe en el archivo")
    return "\n".join(lineas)


def _ejecutar_control_en_subproceso(script: str, nombre: str) -> Tuple[int, str]:
    import subprocess

    r = subprocess.run([sys.executable, "-I", script, "--prueba-control", nombre], capture_output=True, timeout=120, cwd=os.path.dirname(script))
    return r.returncode, r.stdout.decode("utf-8", "replace").strip()


def prueba_meta_cada_control_falla_si_se_altera_el_archivo() -> int:
    """Cada prueba de control pasa sobre el archivo real y falla por una ASERCION si se altera la linea marcada."""
    propio = Path(__file__).resolve()
    fuente = propio.read_text(encoding="utf-8")
    comprobaciones = 0
    cubiertos = set()
    manifiesto = propio.parent.parent / "plugin" / "kaizen-method" / "mcps-obligatorios.json"
    with tempfile.TemporaryDirectory() as tmp:
        (Path(tmp) / "scripts").mkdir()
        (Path(tmp) / "plugin" / "kaizen-method").mkdir(parents=True)
        (Path(tmp) / "plugin" / "kaizen-method" / "mcps-obligatorios.json").write_bytes(manifiesto.read_bytes())
        for nombre in CONTROLES:
            codigo, salida = _ejecutar_control_en_subproceso(str(propio), nombre)
            _exige(codigo == 0 and salida == "OK", f"el control pasa sobre el archivo sin alterar: {nombre}")
            comprobaciones += 1
        for i, (nombre, cambios) in enumerate(_mutaciones()):
            alterado = Path(tmp) / "scripts" / f"alterado_{i}.py"
            alterado.write_text(_alterar(fuente, cambios), encoding="utf-8")
            codigo, salida = _ejecutar_control_en_subproceso(str(alterado), nombre)
            _exige(codigo == 3 and salida == "FALLO_ASERCION", f"el control falla por una asercion al alterar el archivo: {nombre} ({codigo}, {salida[:40]})")
            cubiertos.add(nombre)
            comprobaciones += 1
    _exige(cubiertos == set(CONTROLES), "todo control tiene al menos una alteracion real")
    return comprobaciones + 1


def _propiedad_monotonia() -> int:
    """Anadir archivos o bytes nunca vuelve no parcial un resultado parcial ni quita brechas sin marcarlo parcial."""
    import random

    rnd = random.Random(23)
    comprobaciones = 0
    with _Topes(TOPE_ARCHIVOS=4, TOPE_ENTRADAS=14, TOPE_ENTRADAS_CODIGO=8, TOPE_BYTES_ARCHIVO=420, TOPE_LINEA=300):
        for _ in range(40):
            t = _Taller()
            try:
                t.bot("b")
                contador = [0]

                def anadir(clase: str) -> None:
                    contador[0] += 1
                    n = contador[0]
                    carpeta = t.carpeta("b")
                    if clase == "vacio":
                        (carpeta / f"v{n:03d}.jsonl").write_bytes(b"")
                    elif clase == "ajeno":
                        (carpeta / f"n{n:03d}.txt").write_bytes(b"x" * rnd.randint(1, 50))
                    elif clase == "basura":
                        (carpeta / f"j{n:03d}.jsonl").write_bytes(b"no es json\n" * rnd.randint(1, 30))
                    elif clase == "gigante":
                        (carpeta / f"g{n:03d}.jsonl").write_bytes(b"x" * rnd.randint(200, 900) + b"\n")
                    elif clase == "enlace":
                        os.symlink(str(t.fuera), str(carpeta / f"l{n:03d}.jsonl"))
                    elif clase == "codigo_vacio":
                        (t.bots / "b" / f"c{n:03d}").write_bytes(b"")
                    elif clase == "codigo":
                        (t.bots / "b" / f"k{n:03d}.py").write_bytes(b"x=1\n")
                    elif clase == "evento":
                        (carpeta / f"e{n:03d}.jsonl").write_bytes(t.evento(rnd.uniform(0, 40)).encode("utf-8"))
                    elif clase == "bytes":
                        existentes = sorted(x for x in os.listdir(str(carpeta)) if x.endswith(".jsonl") and not os.path.islink(str(carpeta / x)))
                        destino = rnd.choice(existentes) if existentes else f"e{n:03d}.jsonl"
                        with open(str(carpeta / destino), "ab") as fh:
                            fh.write(b"y" * rnd.randint(1, 300))
                    elif clase == "cortado":
                        (carpeta / f"t{n:03d}.jsonl").write_bytes(t.evento(1).encode("utf-8")[: rnd.randint(5, 60)])

                neutrales = ("vacio", "ajeno", "basura", "gigante", "enlace", "codigo_vacio", "cortado", "bytes")
                clases = neutrales + ("codigo", "evento")
                for _ in range(rnd.randint(0, 3)):
                    anadir(rnd.choice(clases))
                antes = t.medir("b")
                for _ in range(6):
                    clase = rnd.choice(clases)
                    anadir(clase)
                    despues = t.medir("b")
                    if es_parcial(antes):
                        _exige(es_parcial(despues), f"anadir {clase} no vuelve no parcial un resultado parcial")
                    if not es_parcial(despues):
                        for k in ("engram-local", "codebase"):
                            _exige(int(despues[k]) >= int(antes[k]) or es_parcial(despues), f"anadir {clase} no reduce {k} sin marcar parcial")  # type: ignore[call-overload]
                        if clase in neutrales and not es_parcial(antes):
                            _exige(despues["engram-local"] == antes["engram-local"] and despues["codebase"] == antes["codebase"], f"anadir {clase} no cambia el conteo")
                        if antes["codigo"] is True:
                            _exige(despues["codigo"] is True, "el codigo detectado no desaparece sin marcar parcial")
                    antes = despues
                    comprobaciones += 1
            finally:
                t.cerrar()
    return comprobaciones


def _propiedad_salida_valida_y_estable() -> int:
    """Para cualquier entrada la salida es valida y estable, sin excepcion."""
    import random

    rnd = random.Random(11)
    comprobaciones = 0
    t = _Taller()
    try:
        t.bot("p")
        fragmentos = [b"[", b"]", b"{", b"}", b'"tool_use"', b'"type":"assistant"', b"\n", b"\x00", b"\xff", b'"', b"\\", b" ", b"9" * 50,
                      t.evento(0.1).encode("utf-8")]
        for _ in range(120):
            linea = b"".join(rnd.choice(fragmentos) for _ in range(rnd.randint(1, 60)))
            t.sesion("p", linea * rnd.choice([1, 1, 30]))
            try:
                a = t.medir("p")
                b = t.medir("p")
                valido = isinstance(a["engram-local"], int) and a["engram-local"] >= 0 and isinstance(a["parcial"], bool) and a == b
            except Exception:
                valido = False
            _exige(valido, "toda entrada da una salida valida y estable, sin excepcion")
            comprobaciones += 1
    finally:
        t.cerrar()
    return comprobaciones


def _prueba_proceso_real() -> int:
    """Corpus hostil y errores de categoria cerrada en el proceso real, stderr incluido."""
    import subprocess

    script = str(Path(__file__).resolve())
    comprobaciones = 0
    t = _Taller()
    try:
        t.bot("uno")
        t.bot("dos")
        os.symlink(str(t.hist), str(t.base / "hist-enlace"))
        os.symlink(str(t.bots), str(t.base / "bots-enlace"))
        corpus = {
            "corchetes_abiertos_y_cerrados.jsonl": b"[" * 1500 + b'"tool_use"' + b"]" * 1500 + b"\n",
            "corchetes_sin_cerrar.jsonl": b"[" * 1100 + b"tool_use" + b"\n",
            "objetos_anidados.jsonl": b'{"a":' * 5000 + b'"tool_use"' + b"}" * 5000 + b"\n",
            "binario_y_numero_enorme.jsonl": b"\xff\xfe tool_use \x00\x00\n" + b'{"type":"assistant","tool_use":' + b"9" * 400000 + b"}\n",
            "linea_gigante.jsonl": b"x" * (3 * 1024 * 1024) + t.evento(0.1, relleno=SENTINELA).encode("utf-8"),
            "hora_ilegible.jsonl": json.dumps({"type": "assistant", "timestamp": SENTINELA, "message": {"content": [{"type": "tool_use", "name": "mcp__engram__mem_save"}]}}).encode("utf-8") + b"\n",
        }
        for nombre, contenido in corpus.items():
            t.sesion("uno", contenido, nombre)
        t.sesion("dos", t.evento(1))
        r = subprocess.run([sys.executable, "-I", script, "--bots", str(t.bots), "--historial", str(t.hist), "--maquina", "prueba"], capture_output=True, timeout=300)
        texto = (r.stdout + r.stderr).decode("utf-8", "replace")
        _exige(r.returncode in (0, 1, 2) and r.stderr == b"", "con el corpus hostil el proceso termina limpio y sin nada en stderr")
        _exige("Traceback" not in texto and str(t.base) not in texto and script not in texto and SENTINELA not in texto, "ni rutas ni traceback ni contenido en la salida")
        comprobaciones += 2
        casos = (
            (["--bots", str(t.base / "no-existe"), "--historial", str(t.hist)], "FAIL: raiz_bots_invalida"),
            (["--bots", str(t.bots), "--historial", str(t.base / "no-existe")], "FAIL: raiz_historial_invalida"),
            (["--bots", str(t.base / "bots-enlace"), "--historial", str(t.hist)], "FAIL: raiz_bots_invalida"),
            (["--bots", str(t.bots), "--historial", str(t.base / "hist-enlace")], "FAIL: raiz_historial_invalida"),
            (["--bots", str(t.bots), "--historial", str(t.base / "hist-enlace") + "/"], "FAIL: raiz_historial_invalida"),
            (["--bots", str(t.bots), "--historial", str(t.base / "hist-enlace") + "//."], "FAIL: raiz_historial_invalida"),
            (["--bots", str(t.bots), "--historial", str(t.hist), "--maquina", "vm\n"], "FAIL: argumento_invalido"),
            (["--bots", str(t.bots), "--historial", str(t.hist), "--maquina", "/otra/ruta"], "FAIL: argumento_invalido"),
            (["--bots", str(t.bots), "--historial", str(t.hist), "--horas", "nan"], "FAIL: argumento_invalido"),
            (["--horas"], "FAIL: argumento_invalido"),
        )
        for args, esperado in casos:
            r = subprocess.run([sys.executable, "-I", script] + args, capture_output=True, timeout=60)
            _exige(r.returncode == 1 and r.stdout == b"" and r.stderr.decode("utf-8", "replace").strip() == esperado, f"errores cerrados: {esperado}")
            comprobaciones += 1
        if not (hasattr(os, "geteuid") and os.geteuid() == 0):
            (t.base / "robots" / "b").mkdir(parents=True)
            (t.base / "log").mkdir()
            (t.base / "robots" / "b" / "a.py").write_text("x=1\n", encoding="utf-8")
            for destino, modo in ((t.base / "robots" / "b", 0o444), (t.base / "robots" / "b", 0o000), (t.base / "robots", 0o444)):
                os.chmod(str(destino), modo)
                try:
                    r = subprocess.run([sys.executable, "-I", script, "--bots", str(t.base / "robots"), "--historial", str(t.base / "log"), "--json"], capture_output=True, timeout=60)
                finally:
                    os.chmod(str(destino), 0o755)
                _exige(r.returncode == 1 and r.stdout == b"" and r.stderr.decode("utf-8", "replace").strip() == "FAIL: acceso_invalido", f"por linea de comandos un acceso denegado ({modo:o}) es el error cerrado y no da filas")
                comprobaciones += 1
        if not (hasattr(os, "geteuid") and os.geteuid() == 0):
            hondo = t.base / "robots2" / "b" / "sub" / "hondo"
            hondo.mkdir(parents=True)
            (t.base / "robots2" / "b" / "a.py").write_text("x=1\n", encoding="utf-8")
            (hondo / "z.py").write_text("x=1\n", encoding="utf-8")
            (t.base / "log2").mkdir()
            for destino, modo in ((t.base / "robots2" / "b" / "sub", 0o000), (hondo, 0o444), (hondo, 0o000)):
                os.chmod(str(destino), modo)
                try:
                    r = subprocess.run([sys.executable, "-I", script, "--bots", str(t.base / "robots2"), "--historial", str(t.base / "log2"), "--json"], capture_output=True, timeout=60)
                finally:
                    os.chmod(str(destino), 0o755)
                _exige(r.returncode == 1 and r.stdout == b"" and r.stderr.decode("utf-8", "replace").strip() == "FAIL: acceso_invalido", f"por linea de comandos un acceso denegado ({modo:o}) posterior al primer archivo de codigo es el error cerrado")
                comprobaciones += 1
        # ruta relativa: la carpeta de historial se busca con la ruta absoluta del bot
        t.sesion("dos", t.evento(1) + t.evento(1, "mcp__codebase__search_graph"), "b.jsonl")
        r = subprocess.run([sys.executable, "-I", script, "--bots", "bots", "--historial", "hist", "--json"], capture_output=True, timeout=60, cwd=str(t.base))
        datos = json.loads(r.stdout.decode("utf-8")) if r.returncode in (0, 1, 2) else {}
        dos = [b for b in datos.get("bots", []) if b["bot"] == "dos"]
        _exige(bool(dos) and dos[0]["engram-local"] == 2 and dos[0]["sin_historial"] is False, "una ruta relativa de bots encuentra el historial del bot")
        comprobaciones += 1
    finally:
        t.cerrar()
    return comprobaciones


def ejecutar_pruebas() -> int:
    """Todas las pruebas; devuelve el numero de comprobaciones."""
    comprobaciones = 0
    _exige(mcp_de_herramienta("mcp__engram__mem_save", ALIAS_PRUEBA) == "engram-local", "alias exacto de engram")
    _exige(mcp_de_herramienta("mcp__plugin_engram_engram__mem_search", ALIAS_PRUEBA) == "engram-local", "alias del plugin de engram")
    _exige(mcp_de_herramienta("mcp__codebase-memory-mcp__search_graph", ALIAS_PRUEBA) == "codebase", "alias exacto de codebase")
    for falso in ("mcp__engram-cloud__mem_save", "mcp__engramx__mem_save", "mcp__codebase2__x", "mcp__Engram__mem_save", "engram", "mcp__engram", "mcp__engram__mem_save\n", 7, None):
        _exige(mcp_de_herramienta(falso, ALIAS_PRUEBA) is None, "un nombre parecido no cuenta")
    comprobaciones += 12
    for nombre, prueba in CONTROLES.items():
        prueba()
        comprobaciones += 1
    comprobaciones += _propiedad_monotonia()
    comprobaciones += _propiedad_salida_valida_y_estable()
    comprobaciones += _prueba_proceso_real()
    comprobaciones += prueba_meta_cada_control_falla_si_se_altera_el_archivo()
    return comprobaciones


def _ejecutar_control(nombre: str) -> int:
    """Corre una sola prueba de control: 0 pasa, 3 falla por asercion, 4 falla por otra excepcion."""
    if nombre not in CONTROLES:
        raise ValueError("argumento_invalido")
    try:
        CONTROLES[nombre]()
    except AssertionError:
        print("FALLO_ASERCION")
        return 3
    except Exception:
        print("FALLO_EXCEPCION")
        return 4
    print("OK")
    return 0


def main(argv: List[str]) -> int:
    sys.tracebacklimit = 0
    try:
        if "--prueba-control" in argv:
            return _ejecutar_control(_argumento(argv, "--prueba-control", ""))
        if "--test" in argv:
            try:
                n = ejecutar_pruebas()
            except AssertionError as exc:  # mensajes fijos de las propias pruebas
                print(f"FAIL: prueba: {exc}", file=sys.stderr)
                return 1
            print(f"PASS: medir_uso_bots verifico {n}/{n} comprobaciones (conteo canonico, ventana, privacidad, confinamiento, determinismo, robustez, parcial monotono).")
            return 0
        return ejecutar(argv)
    except ValueError as exc:
        codigo = str(exc) if str(exc) in CODIGOS_ERROR else "error_interno"
    except BaseException:  # CTRL-errores_cerrados
        codigo = "error_interno"
    try:
        print(f"FAIL: {codigo}", file=sys.stderr)
    except Exception:
        pass
    return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
