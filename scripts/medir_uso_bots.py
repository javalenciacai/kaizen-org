#!/usr/bin/env python3
"""Mide por bot y por maquina el uso canonico de codebase y engram en una ventana.

Solo lee nombres de herramienta MCP y conteos del historial local de Claude Code
(`~/.claude/projects/<carpeta-del-bot>/*.jsonl`). Nunca conserva ni imprime prompts,
argumentos, resultados, rutas ni ids de sesion: de cada linea solo sale el nombre
canonico del MCP (`codebase` o `engram`) y la hora del evento.

Una herramienta `mcp__<servidor>__<herramienta>` cuenta como uso si `<servidor>`
coincide EXACTAMENTE con un alias de `plugin/kaizen-method/mcps-obligatorios.json`
(mismas reglas que el plugin `kaizen-method`), nunca por prefijo parcial.

Un bot tiene **brecha** en un MCP cuando su conteo en la ventana es 0 y el bot
tiene actividad (al menos un evento de herramienta de cualquier tipo) o no tiene
historial legible en esta maquina (se declara `sin_historial`, no se da por sano).
`codebase` solo se exige si la carpeta del bot contiene codigo indexable; sin
codigo, el bot anota `no aplica` y no cuenta como brecha de codebase.

Limites declarados: cubre solo el historial de Claude Code de esta maquina; los
harness sin ese historial (Codex, Antigravity, opencode, pi, Hermes) salen como
`sin_historial` y se miden con el panel del plugin, no aqui. Topes de lectura:
archivos, bytes y lineas acotados; el resultado parcial se marca.

Reglas de portabilidad: Python 3.8+, solo biblioteca estandar, sin red.

Uso:
    python3 scripts/medir_uso_bots.py [--horas 48] [--maquina <alias>] [--json]
                                      [--bots <ruta-de-bots>] [--historial <ruta>]
    python3 scripts/medir_uso_bots.py --test

Codigos de salida: 0 sin brechas; 1 con brechas o ejecucion invalida; 2 parcial sin brechas.
"""

import json
import os
import re
import sys
import tempfile
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, Iterable, List, Optional, Tuple

TOPE_ARCHIVOS = 2000
TOPE_BYTES_ARCHIVO = 64 * 1024 * 1024
TOPE_BYTES_TOTAL = 512 * 1024 * 1024
TOPE_LINEA = 2 * 1024 * 1024
TOLERANCIA_RELOJ_S = 300
BLOQUE = 1024 * 1024
EXT_CODIGO = {".py", ".ts", ".tsx", ".js", ".jsx", ".go", ".rs", ".java", ".cs", ".rb", ".php", ".c", ".cpp", ".h", ".kt", ".swift", ".sh"}
TOPE_ENTRADAS_CODIGO = 2000
PATRON_BOT = re.compile(r"^[a-z0-9][a-z0-9-]{0,63}$")
PATRON_TOOL = re.compile(r"^mcp__([A-Za-z0-9_-]+?)__[A-Za-z0-9_.-]+$")


def cargar_alias(ruta_json: Path) -> Dict[str, str]:
    """Devuelve alias-de-servidor -> id de MCP (solo los que son servidores)."""
    datos = json.loads(ruta_json.read_text(encoding="utf-8"))
    alias: Dict[str, str] = {}
    for mcp in datos.get("mcps", []):
        for servidor in mcp.get("servidores", []) or []:
            if servidor in alias and alias[servidor] != mcp["id"]:
                raise ValueError("un alias pertenece a dos MCP")
            alias[servidor] = mcp["id"]
    return alias


def mcp_de_herramienta(nombre: object, alias: Dict[str, str]) -> Optional[str]:
    """Id canonico del MCP de una herramienta, solo por servidor exacto."""
    if not isinstance(nombre, str) or len(nombre) > 200:
        return None
    hallado = PATRON_TOOL.match(nombre)
    if not hallado:
        return None
    servidor = hallado.group(1)
    # el servidor termina en el primer `__`: el patron perezoso ya lo garantiza
    return alias.get(servidor)


def _hora(valor: object) -> Optional[float]:
    if not isinstance(valor, str) or len(valor) > 40:
        return None
    try:
        return datetime.fromisoformat(valor.replace("Z", "+00:00")).timestamp()
    except ValueError:
        return None


def contar_linea(linea: bytes, alias: Dict[str, str], desde: float, hasta: float) -> Tuple[int, Dict[str, int]]:
    """(eventos de herramienta en ventana, conteo por MCP canonico). Descarta todo lo demas."""
    if b"tool_use" not in linea:
        return 0, {}
    try:
        obj = json.loads(linea)
    except ValueError:
        return 0, {}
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


def leer_archivo(ruta: Path, alias: Dict[str, str], desde: float, hasta: float, presupuesto: List[int]) -> Tuple[int, Dict[str, int], bool]:
    """Lee un .jsonl por bloques desde el inicio con topes; devuelve (eventos, cuentas, parcial)."""
    total = 0
    cuentas: Dict[str, int] = {}
    parcial = False
    try:
        if ruta.is_symlink() or not ruta.is_file():
            return 0, {}, True
        leidos = 0
        resto = b""
        with open(str(ruta), "rb") as fh:
            while True:
                if leidos >= TOPE_BYTES_ARCHIVO or presupuesto[0] <= 0:
                    parcial = True
                    break
                bloque = fh.read(BLOQUE)
                if not bloque:
                    break
                leidos += len(bloque)
                presupuesto[0] -= len(bloque)
                resto += bloque
                partes = resto.split(b"\n")
                resto = partes.pop()
                if len(resto) > TOPE_LINEA:
                    resto = b""
                    parcial = True
                for linea in partes:
                    if len(linea) > TOPE_LINEA:
                        parcial = True
                        continue
                    n, c = contar_linea(linea, alias, desde, hasta)
                    total += n
                    for k, v in c.items():
                        cuentas[k] = cuentas.get(k, 0) + v
            if resto and len(resto) <= TOPE_LINEA:
                n, c = contar_linea(resto, alias, desde, hasta)
                total += n
                for k, v in c.items():
                    cuentas[k] = cuentas.get(k, 0) + v
    except OSError:
        return total, cuentas, True
    return total, cuentas, parcial


def carpeta_historial(ruta_bot: str) -> str:
    """Nombre de carpeta que usa Claude Code para un directorio de trabajo."""
    return re.sub(r"[^A-Za-z0-9-]", "-", ruta_bot)


def tiene_codigo(carpeta: Path) -> bool:
    """True si la carpeta contiene archivos de codigo indexables (acotado, sin seguir enlaces)."""
    vistas = 0
    try:
        for raiz, dirs, archivos in os.walk(str(carpeta), followlinks=False):
            dirs[:] = [d for d in dirs if not d.startswith(".") and d not in ("node_modules", "memory", "skills")]
            for a in archivos:
                vistas += 1
                if vistas > TOPE_ENTRADAS_CODIGO:
                    return False
                if os.path.splitext(a)[1].lower() in EXT_CODIGO:
                    return True
    except OSError:
        return False
    return False


def medir_bot(nombre: str, ruta_bot: Path, historial: Path, alias: Dict[str, str], horas: float, ahora: float) -> Dict[str, object]:
    desde = ahora - horas * 3600
    hasta = ahora + TOLERANCIA_RELOJ_S
    carpeta = historial / carpeta_historial(str(ruta_bot))
    res: Dict[str, object] = {
        "bot": nombre,
        "sin_historial": True,
        "eventos": 0,
        "codebase": 0,
        "engram-local": 0,
        "codigo": tiene_codigo(ruta_bot),
        "parcial": False,
    }
    try:
        if carpeta.is_symlink() or not carpeta.is_dir():
            return res
        archivos = [p for p in carpeta.iterdir() if p.suffix == ".jsonl" and not p.is_symlink()]
    except OSError:
        return res
    res["sin_historial"] = False
    presupuesto = [TOPE_BYTES_TOTAL]
    if len(archivos) > TOPE_ARCHIVOS:
        res["parcial"] = True
        archivos = archivos[:TOPE_ARCHIVOS]
    for p in archivos:
        try:
            if p.stat().st_mtime < desde:
                continue
        except OSError:
            res["parcial"] = True
            continue
        n, c, parcial = leer_archivo(p, alias, desde, hasta, presupuesto)
        res["eventos"] = int(res["eventos"]) + n
        for k, v in c.items():
            res[k] = int(res.get(k, 0)) + v
        if parcial:
            res["parcial"] = True
    return res


def brechas(fila: Dict[str, object]) -> List[str]:
    """MCP con brecha para una fila medida (codebase solo si hay codigo)."""
    out: List[str] = []
    if fila["sin_historial"]:
        return ["sin_historial"]
    if int(fila["engram-local"]) == 0:
        out.append("engram")
    if fila["codigo"] and int(fila["codebase"]) == 0:
        out.append("codebase")
    return out


def medir(bots_dir: Path, historial: Path, alias: Dict[str, str], horas: float, ahora: Optional[float] = None) -> List[Dict[str, object]]:
    ahora = time.time() if ahora is None else ahora
    filas: List[Dict[str, object]] = []
    try:
        nombres = sorted(p.name for p in bots_dir.iterdir() if p.is_dir() and not p.is_symlink() and PATRON_BOT.match(p.name))
    except OSError:
        return filas
    for nombre in nombres:
        fila = medir_bot(nombre, bots_dir / nombre, historial, alias, horas, ahora)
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
            f"{', '.join(f['brechas']) or 'ninguna'}{' (parcial)' if f['parcial'] else ''}"
        )
    return "\n".join(lineas)


def _argumento(argv: List[str], flag: str, defecto: Optional[str]) -> Optional[str]:
    if flag in argv:
        i = argv.index(flag)
        if i + 1 >= len(argv):
            raise ValueError(f"{flag} requiere un valor")
        return argv[i + 1]
    return defecto


def ejecutar_pruebas() -> int:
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
    for falso in ("mcp__engram-cloud__mem_save", "mcp__engramx__mem_save", "mcp__codebase2__x", "mcp__Engram__mem_save", "engram", "mcp__engram", 7, None):
        check(mcp_de_herramienta(falso, alias) is None, f"un nombre parecido no cuenta: {falso!r}")

    ahora = time.time()
    iso = lambda t: datetime.fromtimestamp(t, timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")  # noqa: E731

    def evento(t: float, nombre: str, secreto: str = "") -> str:
        return json.dumps({"type": "assistant", "timestamp": iso(t), "message": {"content": [
            {"type": "tool_use", "name": nombre, "input": {"x": secreto}}]}}) + "\n"

    with tempfile.TemporaryDirectory() as tmp:
        base = Path(tmp)
        bots = base / "bots"
        hist = base / "hist"
        for b in ("con-uso", "sin-uso", "sin-rastro", "con-codigo"):
            (bots / b).mkdir(parents=True)
        (bots / "con-codigo" / "app.py").write_text("x = 1\n", encoding="utf-8")
        (bots / "sin-uso" / "memory").mkdir()
        (bots / "sin-uso" / "memory" / "nota.py").write_text("x = 1\n", encoding="utf-8")
        sentinela = "SENTINELA-PRIVADA-" + "123"
        for b, lineas in (
            ("con-uso", [evento(ahora - 3600, "mcp__engram__mem_save", sentinela), evento(ahora - 60, "mcp__codebase__search_graph")]),
            ("sin-uso", [evento(ahora - 3600, "Bash"), evento(ahora - 3600, "mcp__engram__mem_save")[:-1] + "\n", evento(ahora - 400000, "mcp__engram__mem_save")]),
            ("con-codigo", [evento(ahora - 3600, "mcp__engram__mem_save")]),
        ):
            d = hist / carpeta_historial(str(bots / b))
            d.mkdir(parents=True)
            (d / "a.jsonl").write_text("".join(lineas) + "no es json\n" + "{\"type\":\"assistant\",\"tool_use\"\n", encoding="utf-8")
        filas = {f["bot"]: f for f in medir(bots, hist, alias, 48, ahora)}
        check(filas["con-uso"]["engram-local"] == 1 and filas["con-uso"]["codebase"] == 1, "cuenta el uso canonico de engram y codebase en la ventana")
        check(filas["con-uso"]["brechas"] == [], "un bot con uso no tiene brechas")
        check(filas["sin-uso"]["engram-local"] == 1, "un evento fuera de la ventana no cuenta")
        check(filas["sin-rastro"]["sin_historial"] and filas["sin-rastro"]["brechas"] == ["sin_historial"], "sin historial no se da por sano")
        check(filas["con-codigo"]["brechas"] == ["codebase"], "con codigo y sin llamadas de codebase hay brecha de codebase")
        check(filas["sin-uso"]["codigo"] is False and "codebase" not in filas["sin-uso"]["brechas"], "codigo solo en memory o skills no exige codebase")
        salida = formatear(list(filas.values()), "local", 48) + json.dumps(filas)
        check(sentinela not in salida and "Bash" not in salida, "privacidad: la salida no contiene argumentos ni otros nombres de herramienta")
        check(str(base) not in salida, "privacidad: la salida no contiene rutas")
        # enlaces: una carpeta de historial que es un enlace se ignora
        os.symlink(str(base / "hist"), str(base / "enlace"))
        filas2 = medir(bots, base / "enlace" / "x", alias, 48, ahora)
        check(all(f["sin_historial"] for f in filas2), "robustez: un historial inexistente o enlazado no falla")
        # archivo de linea gigante: se descarta sin romper
        d = hist / carpeta_historial(str(bots / "con-uso"))
        (d / "b.jsonl").write_bytes(b"x" * (TOPE_LINEA + 10) + b"\n" + evento(ahora - 5, "mcp__engram__mem_save").encode())
        f3 = medir_bot("con-uso", bots / "con-uso", hist, alias, 48, ahora)
        check(f3["engram-local"] == 2 and f3["parcial"] is True, "robustez: una linea gigante se descarta y se marca parcial")
        # historial con horas futuras o ilegibles no cuenta
        (d / "c.jsonl").write_text(evento(ahora + 99999, "mcp__engram__mem_save") + json.dumps({"type": "assistant", "timestamp": "no", "message": {"content": [{"type": "tool_use", "name": "mcp__engram__mem_save"}]}}) + "\n", encoding="utf-8")
        f4 = medir_bot("con-uso", bots / "con-uso", hist, alias, 48, ahora)
        check(f4["engram-local"] == 2, "robustez: un evento futuro o con hora ilegible no cuenta")
    check(not PATRON_BOT.match("../x") and PATRON_BOT.match("director-docucobro") is not None, "nombres de bot confinados")
    return checks


def main(argv: List[str]) -> int:
    try:
        if "--test" in argv:
            n = ejecutar_pruebas()
            print(f"PASS: medir_uso_bots verifico {n}/{n} comprobaciones (conteo canonico, ventana, privacidad, robustez).")
            return 0
        horas = float(_argumento(argv, "--horas", "48") or "48")
        if not (0 < horas <= 24 * 30):
            raise ValueError("--horas fuera de rango (0 a 720)")
        home = Path(os.path.expanduser("~"))
        bots_dir = Path(_argumento(argv, "--bots", str(home / ".orca" / "bots")) or "")
        historial = Path(_argumento(argv, "--historial", str(home / ".claude" / "projects")) or "")
        maquina = _argumento(argv, "--maquina", "local") or "local"
        if not re.match(r"^[A-Za-z0-9._-]{1,40}$", maquina):
            raise ValueError("--maquina invalida")
        alias = cargar_alias(Path(__file__).resolve().parent.parent / "plugin" / "kaizen-method" / "mcps-obligatorios.json")
    except (ValueError, AssertionError, OSError) as exc:
        print(f"FAIL: {exc.__class__.__name__}", file=sys.stderr)
        return 1
    filas = medir(bots_dir, historial, alias, horas)
    if "--json" in argv:
        print(json.dumps({"maquina": maquina, "horas": horas, "bots": filas}, ensure_ascii=False, indent=1))
    else:
        print(formatear(filas, maquina, horas))
    if any(f["brechas"] for f in filas):
        return 1
    return 2 if any(f["parcial"] for f in filas) else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
