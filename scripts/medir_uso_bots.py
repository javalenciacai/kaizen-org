#!/usr/bin/env python3
"""Mide por bot y por maquina el uso canonico de codebase y engram en una ventana.

Solo lee nombres de herramienta MCP y conteos del historial local de Claude Code
(`~/.claude/projects/<carpeta-del-bot>/*.jsonl`). Nunca conserva ni imprime prompts,
argumentos, resultados, rutas ni ids de sesion: de cada linea solo sale el nombre
canonico del MCP (`codebase` o `engram-local`) y la hora del evento.

Una herramienta `mcp__<servidor>__<herramienta>` cuenta como uso si `<servidor>`
coincide EXACTAMENTE con un alias de `plugin/kaizen-method/mcps-obligatorios.json`
(mismas reglas que el plugin `kaizen-method`), nunca por prefijo parcial.

Un bot tiene **brecha** en un MCP cuando su conteo en la ventana es 0. `codebase` solo
se exige si la carpeta del bot contiene codigo indexable; sin codigo es `no aplica`.
Un bot sin historial legible en esta maquina sale `sin_historial` (no se da por sano).
Si la lectura fue parcial y no hay uso, la brecha no es concluyente y sale `parcial`.

Contrato de lectura de contenido ajeno (mismo que el panel del plugin):
  * confinamiento sin enlaces: las dos raices, la carpeta de cada bot y cada archivo se
    comprueban con `lstat` (nunca enlace simbolico), el archivo se abre con `O_NOFOLLOW`
    cuando existe y se compara el `fstat` del descriptor con el `lstat` previo (archivo
    regular, un solo nombre, mismo `dev` e `ino`); la heuristica de carpeta con codigo
    tampoco sigue enlaces;
  * limites ANTES de leer o parsear: presupuesto de bytes, tope de archivos y de
    entradas enumeradas, tope de longitud de linea (la linea que lo excede se descarta
    completa hasta su salto de linea), profundidad de anidado acotada antes de `json`
    y un plazo total;
  * determinismo: la enumeracion se ordena y los topes se aplican sobre el conjunto
    ordenado; si una carpeta excede el tope de entradas el resultado es `parcial` y no
    cuenta nada, de modo que no depende del orden del sistema de archivos;
  * errores cerrados: toda excepcion (incluidas `RecursionError` y `MemoryError`) se
    traduce a un codigo fijo; nunca se imprime mensaje, traceback ni ruta.

Nombre de bot: gramatica positiva `[a-z0-9][a-z0-9-]{0,63}` sobre el nombre completo.
Una raiz de bots o de historial inexistente o enlazada es un error de categoria cerrada
(`raiz_bots_invalida`, `raiz_historial_invalida`), no un exito vacio.

Limites declarados: cubre solo el historial de Claude Code de esta maquina; los harness
sin ese historial (Codex, Antigravity, opencode, pi, Hermes) salen `sin_historial` y se
miden con el panel del plugin, no aqui.

Reglas de portabilidad: Python 3.8+, solo biblioteca estandar, sin red.

Uso:
    python3 scripts/medir_uso_bots.py [--horas 48] [--maquina <alias>] [--json]
                                      [--bots <ruta-de-bots>] [--historial <ruta>]
    python3 scripts/medir_uso_bots.py --test

Codigos de salida: 0 sin brechas; 1 con brechas o ejecucion invalida (codigo fijo en
stderr: `FAIL: <categoria>`); 2 parcial sin brechas concluyentes.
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
BLOQUE = 1024 * 1024
EXT_CODIGO = {".py", ".ts", ".tsx", ".js", ".jsx", ".go", ".rs", ".java", ".cs", ".rb", ".php", ".c", ".cpp", ".h", ".kt", ".swift", ".sh"}
TOPE_ENTRADAS_CODIGO = 2000
TOPE_PROFUNDIDAD_CODIGO = 6
IGNORAR_CODIGO = ("node_modules", "memory", "skills")
PATRON_BOT = re.compile(r"[a-z0-9][a-z0-9-]{0,63}")
PATRON_MAQUINA = re.compile(r"[A-Za-z0-9._-]{1,40}")
PATRON_TOOL = re.compile(r"mcp__([A-Za-z0-9_-]+?)__[A-Za-z0-9_.-]+")
CODIGOS_ERROR = (
    "argumento_invalido",
    "raiz_bots_invalida",
    "raiz_historial_invalida",
    "alias_invalidos",
    "error_interno",
)

_leer = os.read  # punto de inyeccion de las pruebas (nunca se sustituye en produccion)


def _entradas(directorio: str) -> Iterator[str]:
    """Nombres de un directorio, sin estadisticas. Punto de inyeccion del orden en pruebas."""
    with os.scandir(directorio) as it:
        for entrada in it:
            yield entrada.name


def listar_nombres(directorio: str, tope: int) -> Optional[List[str]]:
    """Nombres ordenados, o None si el directorio excede el tope (conjunto desconocido)."""
    nombres: List[str] = []
    for nombre in _entradas(directorio):
        nombres.append(nombre)
        if len(nombres) > tope:
            return None
    return sorted(nombres)


def _lstat(ruta: str) -> Optional[os.stat_result]:
    try:
        return os.lstat(ruta)
    except OSError:
        return None


def es_directorio_real(ruta: str) -> bool:
    st = _lstat(ruta)
    return st is not None and _stat.S_ISDIR(st.st_mode)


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


def contar_linea(linea: bytes, alias: Dict[str, str], desde: float, hasta: float) -> Tuple[int, Dict[str, int]]:
    """(eventos de herramienta en ventana, conteo por MCP canonico). Descarta todo lo demas."""
    if len(linea) > TOPE_LINEA or b"tool_use" not in linea:
        return 0, {}
    if not profundidad_aceptable(linea):
        return 0, {}
    try:
        obj = json.loads(linea)
        if not isinstance(obj, dict) or obj.get("type") != "assistant":
            return 0, {}
        t = _hora(obj.get("timestamp"))
        if t is None or t < desde or t > hasta:
            return 0, {}
        mensaje = obj.get("message")
        contenido = mensaje.get("content") if isinstance(mensaje, dict) else None
        if not isinstance(contenido, list):
            return 0, {}
        total = 0
        cuentas: Dict[str, int] = {}
        for bloque in contenido:
            if isinstance(bloque, dict) and bloque.get("type") == "tool_use":
                total += 1
                mcp = mcp_de_herramienta(bloque.get("name"), alias)
                if mcp:
                    cuentas[mcp] = cuentas.get(mcp, 0) + 1
        return total, cuentas
    except Exception:  # incluye RecursionError y MemoryError: la linea se descarta sin rastro
        return 0, {}


def abrir_sin_enlaces(ruta: str, previo: os.stat_result) -> Optional[int]:
    """Abre el archivo que el listado aprobo; None si no es el mismo archivo regular de un solo nombre."""
    fd = -1
    try:
        flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0) | getattr(os, "O_BINARY", 0)
        fd = os.open(ruta, flags)
        st = os.fstat(fd)
        misma = st.st_dev == previo.st_dev and (st.st_ino == previo.st_ino or 0 in (st.st_ino, previo.st_ino))
        if _stat.S_ISREG(st.st_mode) and st.st_nlink == 1 and misma:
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
        nonlocal total
        n, c = contar_linea(linea, alias, desde, hasta)
        total += n
        for k, v in c.items():
            cuentas[k] = cuentas.get(k, 0) + v

    if estado.agotado():
        return 0, {}, True
    fd = abrir_sin_enlaces(ruta, previo)
    if fd is None:
        return 0, {}, True
    try:
        leidos = 0
        buf = b""
        descartando = False
        while True:
            pedir = min(BLOQUE, TOPE_BYTES_ARCHIVO - leidos, estado.bytes_restantes)
            if pedir <= 0 or estado.agotado():
                parcial = True
                break
            bloque = _leer(fd, pedir)
            if not bloque:
                break
            leidos += len(bloque)
            estado.bytes_restantes -= len(bloque)
            pos = 0
            while True:
                i = bloque.find(b"\n", pos)
                if i < 0:
                    trozo = bloque[pos:]
                    if not descartando:
                        if len(buf) + len(trozo) > TOPE_LINEA:
                            descartando = True
                            buf = b""
                            parcial = True
                        else:
                            buf += trozo
                    break
                trozo = bloque[pos:i]
                pos = i + 1
                if descartando:
                    descartando = False  # termina la linea descartada: la siguiente empieza limpia
                    buf = b""
                    continue
                if len(buf) + len(trozo) > TOPE_LINEA:
                    parcial = True
                    buf = b""
                    continue
                linea = buf + trozo
                buf = b""
                acumular(linea)
        if buf and not descartando:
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


def tiene_codigo(carpeta: str) -> bool:
    """True si hay un archivo regular de codigo bajo la carpeta. Sin enlaces, orden y tope deterministas."""
    vistas = 0
    pendientes: List[Tuple[str, int]] = [(carpeta, 0)]
    while pendientes:
        actual, nivel = pendientes.pop(0)
        nombres = listar_nombres(actual, TOPE_ENTRADAS_CODIGO)
        if nombres is None:
            return False
        for nombre in nombres:
            vistas += 1
            if vistas > TOPE_ENTRADAS_CODIGO:
                return False
            ruta = os.path.join(actual, nombre)
            st = _lstat(ruta)
            if st is None:
                continue
            if _stat.S_ISDIR(st.st_mode):
                if nombre.startswith(".") or nombre in IGNORAR_CODIGO or nivel + 1 > TOPE_PROFUNDIDAD_CODIGO:
                    continue
                pendientes.append((ruta, nivel + 1))
            elif _stat.S_ISREG(st.st_mode) and os.path.splitext(nombre)[1].lower() in EXT_CODIGO:
                return True
    return False


def medir_bot(nombre: str, ruta_bot: str, historial: str, alias: Dict[str, str], horas: float, ahora: float, estado: Optional[Estado] = None) -> Dict[str, object]:
    desde = ahora - horas * 3600
    hasta = ahora + TOLERANCIA_RELOJ_S
    estado = estado or Estado()
    res: Dict[str, object] = {
        "bot": nombre,
        "sin_historial": True,
        "eventos": 0,
        "codebase": 0,
        "engram-local": 0,
        "codigo": tiene_codigo(ruta_bot),
        "parcial": False,
    }
    carpeta = os.path.join(historial, carpeta_historial(ruta_bot))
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
        if st is None or not _stat.S_ISREG(st.st_mode) or st.st_nlink != 1 or st.st_size == 0 or st.st_mtime < desde:
            continue
        candidatos.append((ruta, st))
    if len(candidatos) > TOPE_ARCHIVOS:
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
    """MCP con brecha para una fila medida (codebase solo si hay codigo)."""
    if fila["sin_historial"]:
        return ["sin_historial"]
    faltan: List[str] = []
    if int(fila["engram-local"]) == 0:  # type: ignore[call-overload]
        faltan.append("engram")
    if fila["codigo"] and int(fila["codebase"]) == 0:  # type: ignore[call-overload]
        faltan.append("codebase")
    if faltan and fila["parcial"]:
        return ["parcial"]  # lectura incompleta: la ausencia no es concluyente
    return faltan


def medir(bots_dir: str, historial: str, alias: Dict[str, str], horas: float, ahora: Optional[float] = None) -> List[Dict[str, object]]:
    ahora = time.time() if ahora is None else ahora
    filas: List[Dict[str, object]] = []
    nombres = listar_nombres(bots_dir, TOPE_BOTS)
    if nombres is None:
        raise ValueError("raiz_bots_invalida")
    estado = Estado()
    for nombre in nombres:
        ruta = os.path.join(bots_dir, nombre)
        if PATRON_BOT.fullmatch(nombre) is None or not es_directorio_real(ruta):
            continue
        fila = medir_bot(nombre, ruta, historial, alias, horas, ahora, estado)
        fila["brechas"] = brechas(fila)
        filas.append(fila)
    return filas


def formatear(filas: List[Dict[str, object]], maquina: str, horas: float) -> str:
    lineas = [f"maquina: {maquina} · ventana: {horas:g} h · solo nombres de herramienta y conteos"]
    lineas.append("bot | eventos | engram | codebase | codigo | brechas")
    for f in filas:
        cb = str(f["codebase"]) if f["codigo"] else "no aplica (sin codigo)"
        lineas.append(
            f"{f['bot']} | {f['eventos']} | {f['engram-local']} | {cb} | {'si' if f['codigo'] else 'no'} | "
            f"{', '.join(f['brechas']) or 'ninguna'}{' (parcial)' if f['parcial'] else ''}"  # type: ignore[attr-defined]
        )
    return "\n".join(lineas)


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
        if not (0 < horas <= 24 * 30):
            raise ValueError("argumento_invalido")
    except ValueError:
        raise ValueError("argumento_invalido")
    home = os.path.expanduser("~")
    bots_dir = _argumento(argv, "--bots", os.path.join(home, ".orca", "bots"))
    historial = _argumento(argv, "--historial", os.path.join(home, ".claude", "projects"))
    maquina = _argumento(argv, "--maquina", "local")
    if PATRON_MAQUINA.fullmatch(maquina) is None or "\x00" in bots_dir + historial:
        raise ValueError("argumento_invalido")
    if not es_directorio_real(bots_dir):
        raise ValueError("raiz_bots_invalida")
    if not es_directorio_real(historial):
        raise ValueError("raiz_historial_invalida")
    alias = cargar_alias(Path(__file__).resolve().parent.parent / "plugin" / "kaizen-method" / "mcps-obligatorios.json")
    filas = medir(bots_dir, historial, alias, horas)
    if "--json" in argv:
        print(json.dumps({"maquina": maquina, "horas": horas, "bots": filas}, ensure_ascii=True, indent=1))
    else:
        print(formatear(filas, maquina, horas))
    if any(f["brechas"] and f["brechas"] != ["parcial"] for f in filas):
        return 1
    return 2 if any(f["parcial"] or f["brechas"] for f in filas) else 0


def ejecutar_pruebas(completas: bool = True) -> int:
    """Pruebas por funcionalidad y calidad. `completas=False` omite subprocesos y la autoprueba de mutantes."""
    import random
    import subprocess

    checks = 0

    def check(cond: bool, msg: str) -> None:
        nonlocal checks
        if not cond:
            raise AssertionError(msg)
        checks += 1

    alias = {"codebase-memory-mcp": "codebase", "codebase": "codebase", "engram": "engram-local", "plugin_engram_engram": "engram-local", "engram-bot": "engram-local"}
    check(mcp_de_herramienta("mcp__engram__mem_save", alias) == "engram-local", "alias exacto de engram")
    check(mcp_de_herramienta("mcp__plugin_engram_engram__mem_search", alias) == "engram-local", "alias del plugin de engram")
    check(mcp_de_herramienta("mcp__codebase-memory-mcp__search_graph", alias) == "codebase", "alias exacto de codebase")
    for falso in ("mcp__engram-cloud__mem_save", "mcp__engramx__mem_save", "mcp__codebase2__x", "mcp__Engram__mem_save", "engram", "mcp__engram", "mcp__engram__mem_save\n", 7, None):
        check(mcp_de_herramienta(falso, alias) is None, f"un nombre parecido no cuenta: {falso!r}")

    ahora = time.time()

    def iso(t: float) -> str:
        return datetime.fromtimestamp(t, timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")

    def evento(t: float, nombre: str, secreto: str = "") -> str:
        return json.dumps({"type": "assistant", "timestamp": iso(t), "message": {"content": [
            {"type": "tool_use", "name": nombre, "input": {"x": secreto}}]}}) + "\n"

    sentinela = "SENTINELA-PRIVADA-" + "123"
    with tempfile.TemporaryDirectory() as tmp:
        base = Path(tmp)
        bots = base / "bots"
        hist = base / "hist"
        fuera = base / "fuera"
        for d in (bots, hist, fuera):
            d.mkdir()

        def crear_bot(nombre: str) -> str:
            (bots / nombre).mkdir()
            return str(bots / nombre)

        def escribir(nombre: str, contenido: object, archivo: str = "a.jsonl") -> Path:
            d = hist / carpeta_historial(str(bots / nombre))
            d.mkdir(exist_ok=True)
            p = d / archivo
            p.write_bytes(contenido if isinstance(contenido, bytes) else str(contenido).encode("utf-8"))
            return p

        for b in ("con-uso", "sin-uso", "sin-rastro", "con-codigo"):
            crear_bot(b)
        (bots / "con-codigo" / "app.py").write_text("x = 1\n", encoding="utf-8")
        (bots / "sin-uso" / "memory").mkdir()
        (bots / "sin-uso" / "memory" / "nota.py").write_text("x = 1\n", encoding="utf-8")
        escribir("con-uso", evento(ahora - 3600, "mcp__engram__mem_save", sentinela) + evento(ahora - 60, "mcp__codebase__search_graph") + "no es json\n")
        escribir("sin-uso", evento(ahora - 3600, "Bash") + evento(ahora - 3600, "mcp__engram__mem_save")[:-1] + "\n" + evento(ahora - 400000, "mcp__engram__mem_save"))
        escribir("con-codigo", evento(ahora - 3600, "mcp__engram__mem_save"))

        def por_bot() -> Dict[str, Dict[str, object]]:
            return {str(f["bot"]): f for f in medir(str(bots), str(hist), alias, 48, ahora)}

        filas = por_bot()
        check(filas["con-uso"]["engram-local"] == 1 and filas["con-uso"]["codebase"] == 1, "conteo canonico: cuenta engram y codebase en la ventana")
        check(filas["con-uso"]["brechas"] == [], "un bot con uso no tiene brechas")
        check(filas["sin-uso"]["engram-local"] == 1, "ventana: un evento fuera de la ventana no cuenta")
        check(filas["sin-rastro"]["sin_historial"] and filas["sin-rastro"]["brechas"] == ["sin_historial"], "sin historial no se da por sano")
        check(filas["con-codigo"]["brechas"] == ["codebase"], "con codigo y sin llamadas de codebase hay brecha de codebase")
        check(filas["sin-uso"]["codigo"] is False and "codebase" not in filas["sin-uso"]["brechas"], "codigo solo en memory o skills no exige codebase")
        salida = formatear(list(filas.values()), "local", 48) + json.dumps(filas)
        check(sentinela not in salida and "Bash" not in salida, "privacidad: la salida no contiene argumentos ni otros nombres de herramienta")
        check(str(base) not in salida and "/" not in salida, "privacidad: la salida no emite rutas")

        # --- nombre de bot: gramatica positiva sobre la entrada completa
        for malo in ("con-uso\n", "Con-Uso", "-x", "x y", "a" * 65, "x.y"):
            try:
                (bots / malo).mkdir()
            except OSError:
                continue
            escribir_dir = hist / carpeta_historial(str(bots / malo))
            escribir_dir.mkdir(exist_ok=True)
            (escribir_dir / "a.jsonl").write_text(evento(ahora - 5, "mcp__engram__mem_save"), encoding="utf-8")
        check(sorted(por_bot()) == ["con-codigo", "con-uso", "sin-rastro", "sin-uso"], "nombre de bot: solo la gramatica positiva completa, sin salto final ni mayusculas")
        check(PATRON_MAQUINA.fullmatch("vm\n") is None and PATRON_MAQUINA.fullmatch("vm-1") is not None, "alias de maquina: sin salto final")

        # --- confinamiento: ningun enlace cuenta
        externo = fuera / "externo.jsonl"
        externo.write_text(evento(ahora - 5, "mcp__engram__mem_save"), encoding="utf-8")
        crear_bot("enlazado")
        os.symlink(str(fuera), str(hist / carpeta_historial(str(bots / "enlazado"))))
        check(por_bot()["enlazado"]["sin_historial"] is True, "confinamiento: una carpeta de historial enlazada no cuenta")
        crear_bot("archivo-enlazado")
        d = hist / carpeta_historial(str(bots / "archivo-enlazado"))
        d.mkdir()
        os.symlink(str(externo), str(d / "e.jsonl"))
        check(por_bot()["archivo-enlazado"]["engram-local"] == 0, "confinamiento: un JSONL enlazado no cuenta")
        crear_bot("duro")
        d = hist / carpeta_historial(str(bots / "duro"))
        d.mkdir()
        os.link(str(externo), str(d / "h.jsonl"))
        check(por_bot()["duro"]["engram-local"] == 0, "confinamiento: un JSONL con enlace duro no cuenta")
        crear_bot("codigo-enlazado")
        os.symlink(str(externo), str(bots / "codigo-enlazado" / "x.py"))
        check(por_bot()["codigo-enlazado"]["codigo"] is False, "confinamiento: un .py enlazado no activa la exigencia de codebase")
        crear_bot("dir-codigo-enlazado")
        (fuera / "carpeta").mkdir()
        (fuera / "carpeta" / "y.py").write_text("x=1\n", encoding="utf-8")
        os.symlink(str(fuera / "carpeta"), str(bots / "dir-codigo-enlazado" / "src"))
        check(por_bot()["dir-codigo-enlazado"]["codigo"] is False, "confinamiento: una carpeta enlazada no se recorre para buscar codigo")
        os.symlink(str(bots), str(base / "bots-enlace"))
        os.symlink(str(hist), str(base / "hist-enlace"))
        check(not es_directorio_real(str(base / "bots-enlace")) and not es_directorio_real(str(base / "hist-enlace")) and es_directorio_real(str(bots)), "confinamiento: una raiz enlazada no es directorio real")

        # --- robustez: corpus hostil, descartes y limites
        d = hist / carpeta_historial(str(bots / "con-uso"))
        hostil = {
            "h1.jsonl": b"[" * 1500 + b'"tool_use"' + b"]" * 1500 + b"\n",
            "h2.jsonl": b"[" * 1100 + b"tool_use" + b"\n",
            "h3.jsonl": b'{"a":' * 5000 + b'"tool_use"' + b"}" * 5000 + b"\n",
            "h4.jsonl": b"\xff\xfe tool_use \x00\x00\n" + b'{"type":"assistant","tool_use":' + b"9" * 400000 + b"}\n",
            "h5.jsonl": b"x" * (TOPE_LINEA + 10) + evento(ahora - 5, "mcp__engram__mem_save").encode("utf-8"),
            "h6.jsonl": b"x" * (TOPE_LINEA + 10) + b"\n" + evento(ahora - 5, "mcp__engram__mem_save").encode("utf-8"),
            "h7.jsonl": evento(ahora + 99999, "mcp__engram__mem_save").encode("utf-8")
            + json.dumps({"type": "assistant", "timestamp": "no", "message": {"content": [{"type": "tool_use", "name": "mcp__engram__mem_save"}]}}).encode("utf-8") + b"\n",
        }
        for nombre_h, contenido in hostil.items():
            (d / nombre_h).write_bytes(contenido)
        for nombre_h in ("h1.jsonl", "h2.jsonl", "h3.jsonl"):
            check(contar_linea(hostil[nombre_h].rstrip(b"\n"), alias, 0, 9e18) == (0, {}), f"robustez: un anidado hostil se descarta sin excepcion ({nombre_h[:2]})")
        f = medir_bot("con-uso", str(bots / "con-uso"), str(hist), alias, 48, ahora)
        check(f["engram-local"] == 2, "robustez: una linea sobre el tope se descarta completa (incluso sin salto de linea) y la siguiente cuenta")
        check(f["parcial"] is True, "robustez: descartar una linea marca el resultado parcial")

        # --- presupuesto y enumeracion: limites antes de leer
        pedidos: List[int] = []
        original = _leer
        globals()["_leer"] = lambda fd, n: (pedidos.append(n), original(fd, n))[1]
        try:
            est = Estado()
            est.bytes_restantes = 1
            p = d / "a.jsonl"
            n_, c_, parcial_ = leer_archivo(str(p), os.lstat(str(p)), alias, 0, 9e18, est)
        finally:
            globals()["_leer"] = original
        check(pedidos and max(pedidos) <= 1 and n_ == 0 and parcial_ is True, "presupuesto: con un byte de presupuesto no se pide un bloque entero")
        est0 = Estado()
        est0.bytes_restantes = 0
        check(leer_archivo(str(p), os.lstat(str(p)), alias, 0, 9e18, est0) == (0, {}, True), "presupuesto: sin presupuesto ni se abre el archivo")
        est_t = Estado(plazo=-1.0)
        check(leer_archivo(str(p), os.lstat(str(p)), alias, 0, 9e18, est_t)[2] is True, "plazo: vencido el plazo no se lee")
        tope_original = globals()["TOPE_ENTRADAS"]
        globals()["TOPE_ENTRADAS"] = 3
        try:
            fx = medir_bot("con-uso", str(bots / "con-uso"), str(hist), alias, 48, ahora)
        finally:
            globals()["TOPE_ENTRADAS"] = tope_original
        check(fx["parcial"] is True and fx["engram-local"] == 0 and brechas(fx) == ["parcial"], "enumeracion: una carpeta que excede el tope no cuenta nada y sale parcial")

        # --- determinismo: el resultado no depende del orden del sistema de archivos
        crear_bot("muchos")
        dm = hist / carpeta_historial(str(bots / "muchos"))
        dm.mkdir()
        for i in range(TOPE_ARCHIVOS + 100):
            (dm / f"v{i:05d}.jsonl").write_bytes(b"")
        (dm / "a-uso.jsonl").write_text(evento(ahora - 5, "mcp__engram__mem_save"), encoding="utf-8")
        referencia = json.dumps(medir(str(bots), str(hist), alias, 48, ahora), sort_keys=True)
        check('"bot": "muchos"' in referencia, "determinismo: prueba con muchos archivos vacios")
        check(json.loads(referencia)[[x["bot"] for x in json.loads(referencia)].index("muchos")]["engram-local"] == 1, "determinismo: los archivos vacios no desplazan al que tiene uso")
        entradas_original = _entradas
        azar = random.Random(7)
        try:
            for variante in range(4):
                def barajada(directorio: str) -> Iterator[str]:
                    nombres_ = list(entradas_original(directorio))
                    if variante == 0:
                        nombres_.reverse()
                    else:
                        azar.shuffle(nombres_)
                    return iter(nombres_)
                globals()["_entradas"] = barajada
                check(json.dumps(medir(str(bots), str(hist), alias, 48, ahora), sort_keys=True) == referencia, "determinismo: el resultado no depende del orden de enumeracion")
        finally:
            globals()["_entradas"] = entradas_original

        # --- propiedad: para cualquier entrada la salida es valida y estable
        fragmentos = [b"[", b"]", b"{", b"}", b'"tool_use"', b'"type":"assistant"', b"\n", b"\x00", b"\xff", b'"', b"\\", b" ", b"9" * 50,
                      evento(ahora - 5, "mcp__engram__mem_save").encode("utf-8")]
        crear_bot("propiedad")
        azar = random.Random(11)
        for i in range(150):
            linea = b"".join(azar.choice(fragmentos) for _ in range(azar.randint(1, 60)))
            escribir("propiedad", linea * azar.choice([1, 1, 30]), "a.jsonl")
            try:
                fp = medir_bot("propiedad", str(bots / "propiedad"), str(hist), alias, 48, ahora)
                vale = isinstance(fp["engram-local"], int) and fp["engram-local"] >= 0 and isinstance(fp["parcial"], bool)
                fq = medir_bot("propiedad", str(bots / "propiedad"), str(hist), alias, 48, ahora)
            except Exception:
                vale = False
                fq = {}
            check(vale and fp == fq, "propiedad: toda entrada da una salida valida y estable, sin excepcion")

        # --- errores de categoria cerrada y privacidad de stderr en el proceso real
        if completas:
            script = str(Path(__file__).resolve())
            r = subprocess.run([sys.executable, "-I", script, "--bots", str(bots), "--historial", str(hist), "--maquina", "prueba"], capture_output=True, timeout=300)
            texto = (r.stdout + r.stderr).decode("utf-8", "replace")
            check(r.returncode in (0, 1, 2) and r.stderr == b"", "privacidad: con corpus hostil el proceso termina limpio y sin nada en stderr")
            check("Traceback" not in texto and str(base) not in texto and script not in texto and sentinela not in texto, "privacidad: ni rutas, ni traceback, ni contenido en la salida")
            for args, esperado in (
                (["--bots", str(base / "no-existe"), "--historial", str(hist)], "FAIL: raiz_bots_invalida"),
                (["--bots", str(bots), "--historial", str(base / "no-existe")], "FAIL: raiz_historial_invalida"),
                (["--bots", str(base / "bots-enlace"), "--historial", str(hist)], "FAIL: raiz_bots_invalida"),
                (["--bots", str(bots), "--historial", str(base / "hist-enlace")], "FAIL: raiz_historial_invalida"),
                (["--bots", str(bots), "--historial", str(hist), "--maquina", "vm\n"], "FAIL: argumento_invalido"),
                (["--bots", str(bots), "--historial", str(hist), "--horas", "nan"], "FAIL: argumento_invalido"),
                (["--horas"], "FAIL: argumento_invalido"),
            ):
                r = subprocess.run([sys.executable, "-I", script] + args, capture_output=True, timeout=60)
                check(r.returncode == 1 and r.stdout == b"" and r.stderr.decode("utf-8", "replace").strip() == esperado, f"errores cerrados: {esperado}")
    check(not PATRON_BOT.fullmatch("../x") and PATRON_BOT.fullmatch("director-docucobro") is not None, "nombres de bot confinados")

    if completas:
        fuente_total = Path(__file__).read_text(encoding="utf-8")
        mutantes = [
            ('PATRON_BOT.fullmatch(nombre) is None or not es_directorio_real(ruta)', 'not es_directorio_real(ruta)'),
            ('PATRON_BOT = re.compile(r"[a-z0-9][a-z0-9-]{0,63}")', 'PATRON_BOT = re.compile(r".*")'),
            ('    if not es_directorio_real(carpeta):\n        return res', '    if not os.path.isdir(carpeta):\n        return res'),
            ('not _stat.S_ISREG(st.st_mode) or st.st_nlink != 1 or st.st_size == 0', 'st.st_size == 0'),
            ('elif _stat.S_ISREG(st.st_mode) and os.path.splitext', 'elif os.path.splitext'),
            ('                if nombre.startswith(".") or nombre in IGNORAR_CODIGO', '                if os.path.islink(ruta):\n                    pass\n                if nombre.startswith(".") or nombre in IGNORAR_CODIGO'),
            ('    if not es_directorio_real(historial):\n        raise ValueError("raiz_historial_invalida")', '    if not os.path.isdir(historial):\n        raise ValueError("raiz_historial_invalida")'),
            ('        if len(nombres) > tope:', '        if len(nombres) > tope * 1000:'),
            ('    if len(candidatos) > TOPE_ARCHIVOS:\n        res["parcial"] = True\n        candidatos = candidatos[:TOPE_ARCHIVOS]', '    if len(candidatos) > TOPE_ARCHIVOS:\n        res["parcial"] = True'),
            ('pedir = min(BLOQUE, TOPE_BYTES_ARCHIVO - leidos, estado.bytes_restantes)', 'pedir = min(BLOQUE, TOPE_BYTES_ARCHIVO - leidos)'),
            ('    return sorted(nombres)', '    return nombres'),
            ('                    descartando = False  # termina', '                    descartando = descartando  # termina'),
            ('    except Exception:  # incluye RecursionError', '    except ValueError:  # incluye RecursionError'),
            ('    if not profundidad_aceptable(linea):\n        return 0, {}\n', ''),
            ('    return "\\n".join(lineas)', '    return "\\n".join(lineas) + historial'),
        ]
        inicio_m = fuente_total.index("        mutantes = [")
        fin_m = fuente_total.index("        vivos: List[str] = []")
        fuente = fuente_total[:inicio_m] + fuente_total[fin_m:]  # los mutantes no se buscan a si mismos
        vivos: List[str] = []
        for viejo, nuevo in mutantes:
            check(fuente.count(viejo) == 1, "autoprueba: cada mutante debe aplicarse una sola vez")
            espacio: Dict[str, object] = {"__name__": "mutante", "__file__": str(Path(__file__).resolve())}
            try:
                exec(compile(fuente.replace(viejo, nuevo, 1), "mutante", "exec"), espacio)
                espacio["ejecutar_pruebas"](False)  # type: ignore[operator]
                vivos.append(viejo[:40])
            except Exception:
                checks += 1
        check(not vivos, "autoprueba: todo mutante de los controles debe matar alguna prueba")
    return checks


def main(argv: List[str]) -> int:
    sys.tracebacklimit = 0
    try:
        if "--test" in argv:
            try:
                n = ejecutar_pruebas()
            except AssertionError as exc:  # mensajes fijos de las propias pruebas
                print(f"FAIL: prueba: {exc}", file=sys.stderr)
                return 1
            print(f"PASS: medir_uso_bots verifico {n}/{n} comprobaciones (conteo canonico, ventana, privacidad, confinamiento, determinismo, robustez).")
            return 0
        return ejecutar(argv)
    except ValueError as exc:
        codigo = str(exc) if str(exc) in CODIGOS_ERROR else "error_interno"
    except BaseException:  # noqa: B902  (nada debe filtrar mensaje, traceback ni ruta)
        codigo = "error_interno"
    try:
        print(f"FAIL: {codigo}", file=sys.stderr)
    except Exception:
        pass
    return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
