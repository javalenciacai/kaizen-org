#!/usr/bin/env python3
"""Verificador determinista de la evidencia de entrega (complemento de check_kaizen.py).

Comprueba que un fichero JSON de evidencia de entrega sea realmente
consistente con el esquema cerrado del repo: la evidencia queda *verificada*,
no declarada.

Esquema admitido:

    {
      "head": "<sha40>",
      "fecha": "<marca de tiempo ISO 8601>",
      "item": "<opcional>",
      "entregable": "<opcional>",
      "checks": [
        {
          "nombre": "<texto obligatorio>",
          "estado": "pasado" | "fallido" | "no_aplicable" | "pendiente",
          "motivo": "<obligatorio si estado != 'pasado'>",
          "salida": "<evidencia del check: obligatoria si estado == 'pasado'>"
        }
      ]
    }

Criterios de validacion (validacion estricta, sin tolerancias):

  * `head`: exactamente 40 caracteres hexadecimales minusculos. Se rechaza
    cualquier otro contenido (espacios, salto de linea final, caracteres
    extra, mayusculas o longitud distinta).
  * `fecha`: marca de tiempo ISO 8601 completa con offset real, es decir
    `AAAA-MM-DDTHH:MM[:SS[.ffffff]]` seguida de `Z` o de `±HH:MM`. La fecha y
    la hora deben existir en el calendario y el offset debe caer en el rango
    UTC real admisible (entre `-12:00` y `+14:00`). Se rechazan las fechas
    imposibles (por ejemplo `2026-02-30`), los offsets invalidos (por ejemplo
    `+99:99`) y las marcas sin hora ni offset.
  * `checks`: lista no vacia; cada check exige `nombre` no vacio, `estado`
    dentro del conjunto admitido y `motivo` no vacio cuando el estado no es
    `pasado`.
  * `salida`: **obligatoria** cuando el estado es `pasado` (un check que pasa
    sin evidencia seria una evidencia declarada, no probada). No puede estar
    vacia, no puede contener solo espacios, no puede ser un **placeholder**
    (el propio estado, `ok`, `pass`, `passed`, `correcto`, `ninguno`, `n/a`,
    `pendiente`, `fail`, `failed`, `error`) y debe tener al menos
    `MIN_LONGITUD_SALIDA` caracteres utiles. En los demas estados es opcional.
    En todos los casos se rechaza si contiene marcadores de secreto.
  * La fecha se valida con **cifras ASCII explicitas** (`[0-9]`, nunca `\d` ni
    `isdigit()`): en Python 3 `\d` y `isdigit()` aceptan tambien cifras de
    ancho completo Unicode, que no son validas en una fecha ISO.

Reglas de portability: Python 3.8+, solo biblioteca estandar, sin red, sin
dependencias externas y sin APIs exclusivas de POSIX (`fcntl`, `os.O_EXCL`,
`/proc`): corre igual en `local` (Linux) y en `windows-local` (Windows).

Codigos de salida:
  * 0 -> la evidencia existe y es consistente con el esquema.
  * 1 -> la evidencia falta, no parsea o incumple el esquema.

Uso:
    python3 scripts/check_evidencia.py <ruta-evidencia.json>
    python3 scripts/check_evidencia.py --json <ruta-evidencia.json>
    python3 scripts/check_evidencia.py --test
"""

from __future__ import annotations

import contextlib
import datetime
import io
import json
import re
import sys
import tempfile
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

ESTADOS_VALIDOS = ("pasado", "fallido", "no_aplicable", "pendiente")
MIN_LONGITUD_SALIDA = 4
# Valores que NO acreditan nada: un check en estado 'pasado' no puede aportar
# como evidencia el propio estado ni un placeholder de manual.
PLACEHOLDERS_SALIDA = (
    "ok",
    "pass",
    "passed",
    "correcto",
    "ninguno",
    "n/a",
    "pendiente",
    "fail",
    "failed",
    "error",
)
# Rango real de offset UTC (de -12:00 a +14:00) en minutos.
OFFSET_MINIMO_MINUTOS = -12 * 60
OFFSET_MAXIMO_MINUTOS = 14 * 60
# `head` debe ser EXACTAMENTE 40 hexadecimales: `fullmatch` rechaza espacios,
# saltos de linea y cualquier caracter extra (a diferencia de `^...$`, que
# toleraria un salto de linea final).
SHA40_RE = re.compile(r"[0-9a-f]{40}")
# Marca de tiempo ISO 8601 completa: fecha + hora + offset real (Z o ±HH:MM).
# Se usan clases `[0-9]` explicitas y NUNCA `\d`: en Python 3 `\d` coincide
# tambien con cifras de ancho completo Unicode (p. ej. U+FF12), que no son
# ASCII y por tanto no son validas en una fecha ISO.
FECHA_RE = re.compile(
    r"\A([0-9]{4})-([0-9]{2})-([0-9]{2})"
    r"T([0-9]{2}):([0-9]{2})(?::([0-9]{2})(?:\.[0-9]{1,6})?)?"
    r"(?:(?P<utc>[Zz])|(?P<signo>[+-])(?P<off_horas>[0-9]{2}):(?P<off_minutos>[0-9]{2}))\Z"
)

# Marcadores de secreto construidos por fragmentos para que este propio
# archivo no dispare la auditoria de frontera de `check_kaizen.py`.
MARCADORES_SECRETO = (
    re.compile("gh" + "p_[A-Za-z0-9]{20,}"),
    re.compile("github_" + "pat_[A-Za-z0-9_]{20,}"),
    re.compile("sk" + "-[A-Za-z0-9_-]{20,}"),
    re.compile("Bear" + "er\\s+[A-Za-z0-9._~+/-]{20,}"),
    re.compile("AK" + "IA[0-9A-Z]{16}"),
)

CAMPOS_OPCIONALES = ("item", "entregable")


def fecha_iso_valida(valor: str) -> bool:
    """Indica si `valor` es una marca de tiempo ISO 8601 valida con offset real.

    Exige fecha y hora existentes en el calendario y un offset UTC dentro del
    rango real admisible (entre `-12:00` y `+14:00`).
    """
    coincidencia = FECHA_RE.match(valor)
    if not coincidencia:
        return False
    anio = int(coincidencia.group(1))
    mes = int(coincidencia.group(2))
    dia = int(coincidencia.group(3))
    try:
        datetime.date(anio, mes, dia)
    except ValueError:
        return False
    hora = int(coincidencia.group(4))
    minuto = int(coincidencia.group(5))
    segundo = int(coincidencia.group(6)) if coincidencia.group(6) else 0
    if hora > 23 or minuto > 59 or segundo > 59:
        return False
    if coincidencia.group("utc") is None:
        off_horas = int(coincidencia.group("off_horas"))
        off_minutos = int(coincidencia.group("off_minutos"))
        if off_minutos > 59:
            return False
        offset = off_horas * 60 + off_minutos
        if coincidencia.group("signo") == "-":
            offset = -offset
        if offset < OFFSET_MINIMO_MINUTOS or offset > OFFSET_MAXIMO_MINUTOS:
            return False
    return True


def escaneo_secreto(texto: str) -> List[str]:
    """Devuelve los marcadores de secreto detectados en `texto`."""
    encontrados: List[str] = []
    for patron in MARCADORES_SECRETO:
        encontrado = patron.search(texto)
        if encontrado:
            encontrados.append(encontrado.group(0))
    return encontrados


def salida_es_placeholder(valor: str, estado: str) -> bool:
    """Indica si `valor` es un placeholder en lugar de evidencia real.

    Un check en estado `pasado` no puede "aportar" como evidencia el propio
    estado (`pasado`) ni un placeholder de manual (`ok`, `pass`, `correcto`,
    `n/a`, `error`...) y tampoco una cadena de solo espacios.
    """
    normalizado = valor.strip().lower()
    if not normalizado:
        return True
    if normalizado == estado.strip().lower():
        return True
    return normalizado in PLACEHOLDERS_SALIDA


def validar_documento(documento: Any, origen: str) -> List[str]:
    """Valida el documento ya parseado y devuelve la lista de violaciones."""
    violaciones: List[str] = []
    if not isinstance(documento, dict):
        return [
            "[evidencia:estructura] {0}: la raiz debe ser un objeto JSON".format(origen)
        ]

    head = documento.get("head")
    if not isinstance(head, str) or not SHA40_RE.fullmatch(head):
        violaciones.append(
            "[evidencia:head] {0}: 'head' debe ser EXACTAMENTE 40 caracteres "
            "hexadecimales minusculos, sin espacios, sin salto de linea ni "
            "caracteres extra".format(origen)
        )

    fecha = documento.get("fecha")
    if not isinstance(fecha, str) or not fecha_iso_valida(fecha):
        violaciones.append(
            "[evidencia:fecha] {0}: 'fecha' debe ser una marca de tiempo ISO 8601 "
            "valida con offset real (AAAA-MM-DDTHH:MM[:SS]Z o ±HH:MM, offset entre "
            "-12:00 y +14:00, fecha y hora existentes)".format(origen)
        )

    for campo in CAMPOS_OPCIONALES:
        if campo in documento and not isinstance(documento[campo], str):
            violaciones.append(
                "[evidencia:campo] {0}: '{1}' debe ser texto cuando esta "
                "presente".format(origen, campo)
            )

    checks = documento.get("checks")
    if not isinstance(checks, list):
        violaciones.append(
            "[evidencia:checks] {0}: 'checks' debe ser una lista de checks".format(
                origen
            )
        )
        return violaciones
    if not checks:
        violaciones.append(
            "[evidencia:checks] {0}: 'checks' no puede estar vacio".format(origen)
        )
        return violaciones

    for indice, check in enumerate(checks, start=1):
        etiqueta = "{0}:checks[{1}]".format(origen, indice)
        if not isinstance(check, dict):
            violaciones.append(
                "[evidencia:check] {0}: cada check debe ser un objeto JSON".format(
                    etiqueta
                )
            )
            continue

        nombre = check.get("nombre")
        if not isinstance(nombre, str) or not nombre.strip():
            violaciones.append(
                "[evidencia:nombre] {0}: 'nombre' es obligatorio y debe ser "
                "texto no vacio".format(etiqueta)
            )

        estado = check.get("estado")
        if estado not in ESTADOS_VALIDOS:
            violaciones.append(
                "[evidencia:estado] {0}: estado {1!r} no valido; se admiten {2}".format(
                    etiqueta, estado, ", ".join(ESTADOS_VALIDOS)
                )
            )
            continue

        if estado != "pasado":
            motivo = check.get("motivo")
            if not isinstance(motivo, str) or not motivo.strip():
                violaciones.append(
                    "[evidencia:motivo] {0}: 'motivo' es obligatorio cuando el "
                    "estado es {1!r}".format(etiqueta, estado)
                )

        salida_presente = "salida" in check
        salida = check.get("salida")
        if salida_presente and not isinstance(salida, str):
            violaciones.append(
                "[evidencia:salida] {0}: 'salida' debe ser texto con la evidencia "
                "del check".format(etiqueta)
            )
            salida = None
        if estado == "pasado":
            if not salida_presente:
                violaciones.append(
                    "[evidencia:salida] {0}: un check con estado 'pasado' exige "
                    "evidencia real en 'salida' (resultado del check, al menos {1} "
                    "caracteres utiles); falta".format(etiqueta, MIN_LONGITUD_SALIDA)
                )
            elif isinstance(salida, str):
                if not salida.strip():
                    violaciones.append(
                        "[evidencia:salida] {0}: un check con estado 'pasado' exige "
                        "evidencia real en 'salida'; la salida solo contiene "
                        "espacios".format(etiqueta)
                    )
                elif salida_es_placeholder(salida, estado):
                    violaciones.append(
                        "[evidencia:salida] {0}: un check con estado 'pasado' exige "
                        "evidencia real en 'salida'; '{1}' es un placeholder, no un "
                        "resultado del check".format(etiqueta, salida.strip())
                    )
                elif len(salida.strip()) < MIN_LONGITUD_SALIDA:
                    violaciones.append(
                        "[evidencia:salida] {0}: un check con estado 'pasado' exige "
                        "evidencia en 'salida' de al menos {1} caracteres; hay {2}".format(
                            etiqueta, MIN_LONGITUD_SALIDA, len(salida.strip())
                        )
                    )
        if isinstance(salida, str):
            for marcador in escaneo_secreto(salida):
                violaciones.append(
                    "[evidencia:secreto] {0}: 'salida' contiene un marcador de "
                    "secreto ({1})".format(etiqueta, len(marcador))
                )

    return violaciones


def validar_archivo(ruta: Path) -> Tuple[List[str], Optional[Dict[str, Any]]]:
    """Lee y valida el fichero de evidencia en `ruta`."""
    if not ruta.exists():
        return (
            ["[evidencia:ausente] {0}: el fichero de evidencia no existe".format(ruta)],
            None,
        )
    if not ruta.is_file():
        return (
            ["[evidencia:no_fichero] {0}: la ruta no es un fichero".format(ruta)],
            None,
        )
    try:
        texto = ruta.read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError) as exc:
        return (
            ["[evidencia:lectura] {0}: no se pudo leer como UTF-8: {1}".format(ruta, exc)],
            None,
        )
    try:
        documento = json.loads(texto)
    except ValueError as exc:
        return (
            ["[evidencia:json] {0}: JSON no parseable: {1}".format(ruta, exc)],
            None,
        )
    if not isinstance(documento, dict):
        return (
            ["[evidencia:estructura] {0}: la raiz debe ser un objeto JSON".format(ruta)],
            None,
        )
    return validar_documento(documento, str(ruta)), documento


def imprimir_texto(ruta: str, violaciones: List[str], documento: Optional[Dict[str, Any]]) -> None:
    """Imprime el resultado en modo legible."""
    if not violaciones:
        head = documento.get("head") if isinstance(documento, dict) else None
        fecha = documento.get("fecha") if isinstance(documento, dict) else None
        checks = documento.get("checks") if isinstance(documento, dict) else None
        total = len(checks) if isinstance(checks, list) else 0
        print(
            "PASS: check_evidencia verifico {0} (head={1}, fecha={2}, checks={3})".format(
                ruta, head, fecha, total
            )
        )
        return
    print(
        "FAIL: check_evidencia encontro {0} violacion(es) en {1}:".format(
            len(violaciones), ruta
        )
    )
    for violacion in violaciones:
        print("  - {0}".format(violacion))


def imprimir_json(ruta: str, violaciones: List[str], documento: Optional[Dict[str, Any]]) -> None:
    """Imprime el resultado en modo JSON."""
    documento_texto = documento if isinstance(documento, dict) else {}
    checks = documento_texto.get("checks")
    carga = {
        "ok": not violaciones,
        "ruta": ruta,
        "head": documento_texto.get("head"),
        "fecha": documento_texto.get("fecha"),
        "checks": len(checks) if isinstance(checks, list) else 0,
        "violaciones": violaciones,
    }
    print(json.dumps(carga, ensure_ascii=False, indent=2, sort_keys=True))


def ejecutar_pruebas() -> int:
    """Ejecuta casos sinteticos en memoria y comprueba el codigo de salida."""
    sha_ejemplo = "0123456789abcdef0123456789abcdef01234567"
    caso_valido = {
        "head": sha_ejemplo,
        "fecha": "2026-12-02T09:30:00Z",
        "item": "17",
        "checks": [
            {
                "nombre": "check_kaizen",
                "estado": "pasado",
                "salida": "exit 0: 27 archivos rastreados, 0 violaciones",
            },
            {
                "nombre": "check_evidencia",
                "estado": "pasado",
                "salida": "exit 0: 14 casos sinteticos, 13 invalidos rechazados",
            },
            {
                "nombre": "check_owasp",
                "estado": "no_aplicable",
                "motivo": "no aplica al alcance del encargo",
            },
            {
                "nombre": "suite_interna",
                "estado": "pendiente",
                "motivo": "suite en obra, no ejecutable en este nodo",
            },
        ],
    }
    caso_head_invalido = dict(caso_valido)
    caso_head_invalido["head"] = "no-es-un-sha40"
    caso_head_con_salto = dict(caso_valido)
    caso_head_con_salto["head"] = sha_ejemplo + "\n"
    caso_estado_desconocido = dict(caso_valido)
    caso_estado_desconocido["checks"] = [
        {"nombre": "check_kaizen", "estado": "ok", "salida": "PASS"}
    ]
    caso_checks_vacio = dict(caso_valido)
    caso_checks_vacio["checks"] = []
    caso_motivo_ausente = dict(caso_valido)
    caso_motivo_ausente["checks"] = [{"nombre": "check_kaizen", "estado": "fallido"}]
    caso_pasado_sin_evidencia = dict(caso_valido)
    caso_pasado_sin_evidencia["checks"] = [
        {"nombre": "check_kaizen", "estado": "pasado"}
    ]
    caso_pasado_con_placeholder = dict(caso_valido)
    caso_pasado_con_placeholder["checks"] = [
        {"nombre": "check_kaizen", "estado": "pasado", "salida": "pasado"}
    ]
    caso_pasado_con_placeholder_ok = dict(caso_valido)
    caso_pasado_con_placeholder_ok["checks"] = [
        {"nombre": "check_kaizen", "estado": "pasado", "salida": "OK"}
    ]
    caso_pasado_con_espacios = dict(caso_valido)
    caso_pasado_con_espacios["checks"] = [
        {"nombre": "check_kaizen", "estado": "pasado", "salida": "   "}
    ]
    caso_pasado_con_evidencia_corta = dict(caso_valido)
    caso_pasado_con_evidencia_corta["checks"] = [
        {"nombre": "check_kaizen", "estado": "pasado", "salida": "x"}
    ]
    caso_fecha_offset_invalido = dict(caso_valido)
    caso_fecha_offset_invalido["fecha"] = "2026-12-02T09:30:00+99:99"
    caso_fecha_sin_offset = dict(caso_valido)
    caso_fecha_sin_offset["fecha"] = "2026-12-02"
    caso_fecha_imposible = dict(caso_valido)
    caso_fecha_imposible["fecha"] = "2026-02-30T09:30:00Z"
    # Cifras de ancho completo Unicode (U+FF10..U+FF19): `\d` e `isdigit()`
    # las aceptarian, pero no son ASCII y no son validas en una fecha ISO.
    caso_fecha_ancho_completo = dict(caso_valido)
    caso_fecha_ancho_completo["fecha"] = (
        "\uff12\uff10\uff12\uff16-12-02T09:30:00Z"
    )
    caso_secreto = dict(caso_valido)
    caso_secreto["checks"] = [
        {
            "nombre": "check_kaizen",
            "estado": "pasado",
            "salida": "token " + "gh" + "p_1234567890abcdefghij",
        }
    ]

    casos = (
        ("evidencia valida", caso_valido, 0),
        ("head invalido", caso_head_invalido, 1),
        ("head con salto de linea", caso_head_con_salto, 1),
        ("estado desconocido", caso_estado_desconocido, 1),
        ("checks vacio", caso_checks_vacio, 1),
        ("motivo ausente", caso_motivo_ausente, 1),
        ("pasado sin evidencia", caso_pasado_sin_evidencia, 1),
        ("pasado con placeholder del estado", caso_pasado_con_placeholder, 1),
        ("pasado con placeholder ok", caso_pasado_con_placeholder_ok, 1),
        ("pasado con salida de espacios", caso_pasado_con_espacios, 1),
        ("pasado con evidencia corta", caso_pasado_con_evidencia_corta, 1),
        ("fecha con offset invalido", caso_fecha_offset_invalido, 1),
        ("fecha sin offset", caso_fecha_sin_offset, 1),
        ("fecha imposible", caso_fecha_imposible, 1),
        ("fecha con ancho completo", caso_fecha_ancho_completo, 1),
        ("secreto en salida", caso_secreto, 1),
    )

    fallos: List[str] = []
    salida_capturada = io.StringIO()
    with tempfile.TemporaryDirectory(prefix="check-evidencia-") as temporal:
        base = Path(temporal)
        with contextlib.redirect_stdout(salida_capturada):
            for nombre, documento, esperado in casos:
                ruta = base / (nombre.replace(" ", "-") + ".json")
                ruta.write_text(
                    json.dumps(documento, ensure_ascii=False), encoding="utf-8"
                )
                obtenido = main(["check_evidencia.py", str(ruta)])
                if obtenido != esperado:
                    fallos.append(
                        "caso '{0}': esperado exit {1}, obtenido {2}".format(
                            nombre, esperado, obtenido
                        )
                    )

            # Casos que requieren ficheros ausentes o no parseables.
            ausente = base / "no-existe.json"
            if main(["check_evidencia.py", str(ausente)]) != 1:
                fallos.append("caso 'fichero ausente': esperado exit 1")

            corrupto = base / "corrupto.json"
            corrupto.write_text("{ esto no es json", encoding="utf-8")
            if main(["check_evidencia.py", str(corrupto)]) != 1:
                fallos.append("caso 'json no parseable': esperado exit 1")

    if fallos:
        print(salida_capturada.getvalue(), end="")
        print("FAIL: las pruebas sinteticas de check_evidencia fallaron:")
        for fallo in fallos:
            print("  - {0}".format(fallo))
        return 1
    print(
        "PASS: check_evidencia verifico {0} casos sinteticos ({1} valido con exit 0 "
        "y {2} invalidos con exit 1) en un directorio temporal.".format(
            len(casos) + 2,
            sum(1 for caso in casos if caso[2] == 0),
            sum(1 for caso in casos if caso[2] == 1) + 2,
        )
    )
    return 0


def main(argv: List[str]) -> int:
    """Punto de entrada de linea de comandos.

    `argv[0]` es el nombre del script y `argv[1:]` son los argumentos, igual
    que en `sys.argv`: las pruebas sinteticas reutilizan esta misma funcion.
    """
    argumentos = argv[1:]

    if "--test" in argumentos:
        return ejecutar_pruebas()

    if "--help" in argumentos or "-h" in argumentos:
        print(__doc__)
        return 0

    salida_json = "--json" in argumentos
    rutas = [arg for arg in argumentos if not arg.startswith("-")]
    if len(rutas) != 1:
        print(
            "FAIL: uso esperado: python3 scripts/check_evidencia.py "
            "[--json] <ruta-evidencia.json>",
            file=sys.stderr,
        )
        return 1

    ruta = rutas[0]
    violaciones, documento = validar_archivo(Path(ruta))
    if salida_json:
        imprimir_json(ruta, violaciones, documento)
    else:
        imprimir_texto(ruta, violaciones, documento)
    return 0 if not violaciones else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))
