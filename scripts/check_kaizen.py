#!/usr/bin/env python3
"""Deterministic cross-platform verifier for kaizen-org.

Default checks use `git ls-files`, `git log` and `git for-each-ref refs/tags`
and never walk `.git` or rely on OS-specific kernel filesystems or Unix-only stdlib modules.

Checks: UTF-8 validity, zero CR bytes, zero UTF-8 BOM, CONSTITUCION.md
length, canonical verdict line, public repository boundary (files + full git
log patches + annotated tagger emails), relative Markdown links, letras no
latinas (cualquier letra Unicode que no sea latina) y posicion del encabezado
`## Sin publicar` en CHANGELOG.md.
Optional flags keep default semantics unchanged when omitted:
  - `--evidencia <ruta>`: validates a delivery evidence file via `check_evidencia.py`.
  - `--check-ff <base> <head>`: verifies strict fast-forward (`merge-base --is-ancestor`),
    linear history (no merge commits) and public boundary across `<base>..<head>`.
  - `--repo <ruta>`: with `--check-refs` or `--check-ff`, checks the repository at <ruta>
    instead of the one that contains this script.
  - `--check-text <ruta>`: checks UTF-8/LF/no-BOM, public boundary and non-Latin
    letters on an external text file (e.g. a PR description before publishing).
  - `--check-workflow <ruta>`: preflight of a CI workflow file (UTF-8/LF/no BOM, root
    trigger `on:`, root `jobs:` with at least one job and `runs-on:` or `uses:` in each job)
    to catch silent truncations that leave a repository without a CI gate.
  - `--check-repo-config <ruta>`: falla si el `core.worktree` del checkout base apunta a una ruta
    inexistente o dentro de un directorio temporal (FLUJO-Y-COMPUERTAS.md, higiene de temporales).
  - `--check-wip <abiertos> [--excepcion]`: un solo PR abierto por repositorio
    (FLUJO-Y-COMPUERTAS.md §6): exit 0 solo con 0 abiertos o con `--excepcion` declarada;
    las cifras las aporta quien ejecuta y repetir el argumento falla.
"""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import unicodedata
from pathlib import Path
from typing import Dict, List, Optional, Pattern, Tuple, Union
from urllib.parse import unquote

CANONICAL_VERDICT_LINE = (
    "veredicto: GO|NO-GO · juez: <identidad/familia> · head: <sha40|sha256:64hex>"
)
MAX_CONSTITUTION_LINES = 100
ALLOWED_EMAILS = {"noreply" + "@kaizen-org.local"}
UTF8_BOM = b"\xef\xbb\xbf"

# Boundary patterns are built from fragments so this script itself never embeds
# literal sensitive markers and passes both its own scan and external audits.
# Out of scope by design: marginal forms such as a "file" URI with an explicit
# localhost authority or doubled slashes inside the path are not detected.
BOUNDARY_RULES: List[Tuple[str, Pattern[str]]] = [
    (
        "private_posix_path",
        re.compile(
            r"(?<![\w.-])/"
            + r"(?:(?:home|users|root)/|mnt/[a-z]/"
            + "users"
            + "/)",
            re.IGNORECASE,
        ),
    ),
    (
        "private_windows_path",
        re.compile(
            r"(?<![A-Za-z0-9_])(?:[CD]:[\\/]|[A-Za-z]:[\\/](?:Users|Proyectos))",
            re.IGNORECASE,
        ),
    ),
    (
        "uuid",
        re.compile(
            r"\b[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-"
            r"[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\b"
        ),
    ),
    (
        "orca_internal_handle",
        re.compile(
            r"(?:"
            + "orca_"
            + "session_id:"
            + r"|"
            + "bot-"
            + "group-member"
            + r"|\b"
            + "struct"
            + "worker_"
            + r"|\b(?:"
            + "msg"
            + r"|"
            + "ctx"
            + r"|"
            + "term"
            + r"|"
            + "task"
            + r")_[0-9a-f]"
            + r")"
        ),
    ),
    (
        "private_hostname",
        re.compile(r"\b(?:" + "vn" + "ic|" + "oc" + "i)-[A-Za-z0-9-]+"),
    ),
    (
        "private_ip",
        re.compile(
            r"\b(?:"
            r"100\x2e\d{1,3}\x2e\d{1,3}\x2e\d{1,3}"
            r"|192\x2e168\x2e\d{1,3}\x2e\d{1,3}"
            r"|10\x2e\d{1,3}\x2e\d{1,3}\x2e\d{1,3}"
            r"|172\x2e(?:1[6-9]|2\d|3[01])\x2e\d{1,3}\x2e\d{1,3}"
            r")\b"
        ),
    ),
    (
        "secret_or_token",
        re.compile(
            r"(?:"
            + "gh"
            + "p_"
            + r"|"
            + "gh"
            + "o_"
            + r"|"
            + "github_"
            + "pat_"
            + r"|(?<![A-Za-z0-9_-])"
            + "s"
            + "k-[A-Za-z0-9_-]{8,}"
            + r"|\b"
            + "AK"
            + "IA[0-9A-Z]{8,}"
            + r"|"
            + "BEG"
            + "IN [A-Z0-9 ]*PRI"
            + "VATE KEY"
            + r")"
        ),
    ),
]

CHANGELOG_VERSION_HEADING_RE = re.compile(r"^## v\d+\.\d+\.\d+(?:\s|$)")
CHANGELOG_UNRELEASED_HEADING_RE = re.compile(r"^## Sin publicar\s*$")

EMAIL_RE = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\x2e[A-Za-z]{2,}\b")
LINK_RE = re.compile(r"!?\[[^\]]*\]\(([^)]+)\)")
INLINE_CODE_RE = re.compile(r"`[^`]*`")
FENCE_RE = re.compile(r"^\s*(`{3,}|~{3,})")


def run_git(repo_root: Path, args: List[str]) -> bytes:
    proc = subprocess.run(
        ["git", *args],
        cwd=str(repo_root),
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        check=False,
    )
    if proc.returncode != 0:
        err = proc.stderr.decode("utf-8", errors="replace").strip()
        raise RuntimeError(f"git {' '.join(args)} failed (exit {proc.returncode}): {err}")
    return proc.stdout


def get_repo_root(repo_arg: Optional[str] = None) -> Path:
    """Raiz del repositorio a comprobar: `--repo <ruta>` o, por defecto, el de este script."""
    if repo_arg is not None:
        start_dir = Path(repo_arg).resolve()
        if not start_dir.is_dir():
            raise ValueError(f"--repo: {repo_arg} no es un directorio")
    else:
        start_dir = Path(__file__).resolve().parent.parent
    out = run_git(start_dir, ["rev-parse", "--show-toplevel"])
    return Path(out.decode("utf-8").strip()).resolve()


def list_tracked_files(repo_root: Path) -> List[str]:
    raw = run_git(repo_root, ["-c", "core.quotepath=false", "ls-files", "-z"])
    return [entry.decode("utf-8") for entry in raw.split(b"\x00") if entry]


def scan_taggers(raw: bytes) -> List[str]:
    violations = []
    # Git appends LF per record. A final NUL keeps multiline messages intact.
    for record in raw.split(b"\0\n"):
        if not record:
            continue
        name, kind, _tagger, email, _message = record.split(b"\0", 4)
        if kind != b"tag":
            continue
        address = email[1:-1].decode("utf-8", errors="replace")  # Git emits <email>.
        if address.lower() not in ALLOWED_EMAILS:
            tag = name.decode("utf-8", errors="replace")
            violations.append(f"[boundary:personal_email] tag {tag}: unauthorized tagger email")
    return violations


def scan_bom(source_label: str, raw_bytes: bytes) -> List[str]:
    """Rechaza cualquier archivo rastreado que empiece por BOM UTF-8."""
    if raw_bytes.startswith(UTF8_BOM):
        return [
            f"[hygiene:bom] {source_label} starts with a UTF-8 BOM (\\xef\\xbb\\xbf)"
        ]
    return []


def scan_boundary_text(source_label: str, text: str) -> List[str]:
    violations: List[str] = []
    for line_no, line in enumerate(text.splitlines(), start=1):
        for rule_name, pattern in BOUNDARY_RULES:
            match = pattern.search(line)
            if match:
                violations.append(
                    f"[boundary:{rule_name}] {source_label}:{line_no} matched {match.group(0)!r}"
                )
        for email_match in EMAIL_RE.finditer(line):
            email = email_match.group(0)
            if email.lower() not in ALLOWED_EMAILS:
                violations.append(
                    f"[boundary:personal_email] {source_label}:{line_no} matched {email!r}"
                )
    return violations


def scan_non_latin_letters(source_label: str, text: str) -> List[str]:
    """Reporta letras Unicode no latinas (p. ej. Hangul, CJK, Cirilico) linea a linea.

    Puntuacion, espacios, numeros, simbolos, emojis y letras latinas acentuadas pasan.
    """
    violations: List[str] = []
    for line_no, line in enumerate(text.splitlines(), start=1):
        for column, ch in enumerate(line, start=1):
            if unicodedata.category(ch).startswith("L") and "LATIN" not in unicodedata.name(ch, ""):
                violations.append(
                    f"[hygiene:non_latin] {source_label}:{line_no}:{column} "
                    f"non-Latin letter U+{ord(ch):04X}"
                )
                break
    return violations


def check_changelog_order(text: str) -> List[str]:
    """Verifica que `## Sin publicar` no aparezca despues de un encabezado versionado."""
    violations: List[str] = []
    seen_version = False
    for line_no, line in enumerate(text.splitlines(), start=1):
        if CHANGELOG_VERSION_HEADING_RE.match(line):
            seen_version = True
        elif CHANGELOG_UNRELEASED_HEADING_RE.match(line) and seen_version:
            violations.append(
                f"[changelog:misplaced_unreleased] CHANGELOG.md:{line_no} "
                "'## Sin publicar' appears below a versioned heading"
            )
    return violations


def read_tags(repo_root: Path) -> bytes:
    tag_format = (
        "%(refname:strip=2)%00%(objecttype)%00%(taggername)%00"
        "%(taggeremail)%00%(contents)%00"
    )
    return run_git(repo_root, ["for-each-ref", "refs/tags", "--format=" + tag_format])


def scan_commit_identities(raw_text: str) -> List[str]:
    """Parse NUL-separated fields from git log -z, preserving multiline messages."""
    violations = []
    fields = iter(raw_text.split("\0"))
    for sha in fields:
        if not sha:
            continue
        for role in ("author", "committer"):
            name, email = next(fields), next(fields)
            label = f"{role} {sha}"
            issues = scan_boundary_text(label, f"{name} <{email}>")
            if email.lower() not in ALLOWED_EMAILS and not any(
                issue.startswith("[boundary:personal_email]") for issue in issues
            ):
                issues.append(f"[boundary:personal_email] {label}: unauthorized email")
            violations.extend(issues)
        violations.extend(scan_boundary_text(f"message {sha}", next(fields)))
    return violations


def check_refs(repo_root: Path) -> int:
    refs = run_git(repo_root, [
        "for-each-ref", "--format=%(refname)", "refs/heads", "refs/remotes", "refs/tags",
    ]).splitlines()
    history = run_git(repo_root, [
        "log", "--branches", "--remotes", "--tags", "--no-show-signature",
        "-z", "--format=%H%x00%an%x00%ae%x00%cn%x00%ce%x00%B",
    ]).decode("utf-8")
    violations = scan_commit_identities(history)
    violations.extend(scan_taggers(read_tags(repo_root)))
    if violations:
        print(f"FAIL: check_kaizen --check-refs found {len(violations)} violation(s):")
        for item in violations:
            print(f"  - {item}")
        print(f"Repositorio comprobado: {repo_root}")
        return 1
    commits = history.count("\0") // 6
    print(f"PASS: check_kaizen --check-refs verified {len(refs)} refs and {commits} commits in {repo_root}.")
    return 0


def check_markdown_links(
    repo_root: Path, rel_path: str, text: str
) -> Tuple[int, List[str]]:
    checked = 0
    violations: List[str] = []
    md_dir = (repo_root / rel_path).parent

    in_fence = False
    fence_char = ""
    fence_len = 0

    for line_no, line in enumerate(text.splitlines(), start=1):
        fence_match = FENCE_RE.match(line)
        if fence_match:
            marker = fence_match.group(1)
            if not in_fence:
                in_fence = True
                fence_char = marker[0]
                fence_len = len(marker)
            elif marker[0] == fence_char and len(marker) >= fence_len:
                in_fence = False
                fence_char = ""
                fence_len = 0
            continue

        if in_fence:
            continue

        cleaned = INLINE_CODE_RE.sub("", line)
        for match in LINK_RE.finditer(cleaned):
            raw_target = match.group(1).strip()
            if not raw_target:
                continue
            if raw_target.startswith("<") and raw_target.endswith(">"):
                raw_target = raw_target[1:-1].strip()
            else:
                raw_target = raw_target.split()[0]

            lower = raw_target.lower()
            if (
                lower.startswith("http://")
                or lower.startswith("https://")
                or lower.startswith("mailto:")
                or raw_target.startswith("#")
            ):
                continue

            path_part = unquote(raw_target.split("#", 1)[0])
            if not path_part:
                continue

            checked += 1
            resolved = (md_dir / path_part).resolve()
            try:
                resolved.relative_to(repo_root)
            except ValueError:
                violations.append(
                    f"[link:outside_repo] {rel_path}:{line_no} -> {raw_target}"
                )
                continue

            if not resolved.exists():
                violations.append(
                    f"[link:broken] {rel_path}:{line_no} -> {raw_target}"
                )

    return checked, violations


def scan_text_bytes(source_label: str, raw_bytes: bytes) -> List[str]:
    """Valida higiene UTF-8/LF/sin BOM y frontera publica sobre bytes de texto."""
    violations: List[str] = []
    if b"\r" in raw_bytes:
        violations.append(f"[hygiene:crlf] {source_label} contains CR (\\r) bytes")
    violations.extend(scan_bom(source_label, raw_bytes))
    try:
        text = raw_bytes.decode("utf-8")
    except UnicodeDecodeError as exc:
        violations.append(f"[hygiene:utf8] {source_label} is not valid UTF-8: {exc}")
        return violations
    violations.extend(scan_boundary_text(source_label, text))
    violations.extend(scan_non_latin_letters(source_label, text))
    return violations


def find_merge_commits(rev_list_parents_text: str) -> List[str]:
    """Devuelve los commits con mas de un padre en la salida de `git rev-list --parents`."""
    merges: List[str] = []
    for line in rev_list_parents_text.splitlines():
        parts = line.split()
        if len(parts) > 2:
            merges.append(parts[0])
    return merges


def check_text_file(text_path: Path) -> List[str]:
    """Verifica higiene y frontera publica sobre un fichero externo (p. ej. cuerpo de PR)."""
    if not text_path.exists():
        return [f"[text:missing] {text_path} does not exist"]
    if not text_path.is_file():
        return [f"[text:not_file] {text_path} is not a file"]
    return scan_text_bytes(str(text_path), text_path.read_bytes())


_WORKFLOW_ON_RE = re.compile(r"""^(?:on|"on"|'on')\s*:""")
_WORKFLOW_JOBS_RE = re.compile(r"^jobs\s*:\s*(?:#.*)?$")
_WORKFLOW_KEY_RE = re.compile(r"""^(\s*)("[^"]+"|'[^']+'|[^\s:#][^:#]*?)\s*:\s*(.*)$""")


def _workflow_value(raw_value: str) -> str:
    """Devuelve el valor de una clave YAML sin comentario en linea (`#` fuera de comillas)."""
    quote = ""
    for index, char in enumerate(raw_value):
        if quote:
            if char == quote:
                quote = ""
        elif char in ("'", '"'):
            quote = char
        elif char == "#" and (index == 0 or raw_value[index - 1].isspace()):
            return raw_value[:index].strip()
    return raw_value.strip()


def _workflow_scalar_is_empty(value: str) -> bool:
    """True si el valor esta vacio, es comilla vacia, nulo o una secuencia flow sin elementos."""
    if value in ("", '""', "''", "null", "Null", "NULL", "~"):
        return True
    if value.startswith("[") and value.endswith("]"):
        return all(_workflow_scalar_is_empty(item.strip()) for item in value[1:-1].split(","))
    return False


def _workflow_block_list_has_item(job_lines: List[Tuple[int, str]], key_indent: int) -> bool:
    """True si las lineas dadas forman una lista en bloque con al menos un `- <valor>` no vacio."""
    for _, line in job_lines:
        indent = len(line) - len(line.lstrip())
        stripped = line.lstrip()
        is_item = stripped == "-" or stripped.startswith("- ")
        if indent < key_indent or (indent == key_indent and not is_item):
            return False
        if is_item and not _workflow_scalar_is_empty(_workflow_value(stripped[1:])):
            return True
    return False


def check_workflow_text(label: str, text: str) -> List[str]:
    """Valida la estructura minima de un workflow: disparador, jobs y runner por job."""
    lines = text.split("\n")
    content = [
        (number, line)
        for number, line in enumerate(lines, start=1)
        if line.strip() and not line.lstrip().startswith("#")
    ]
    violations: List[str] = []
    if not any(_WORKFLOW_ON_RE.match(line) for _, line in content):
        violations.append(f"[workflow:missing_on] {label}: falta el disparador raiz `on:` en la columna 0")
    jobs_index = next((i for i, (_, line) in enumerate(content) if _WORKFLOW_JOBS_RE.match(line)), None)
    if jobs_index is None:
        violations.append(
            f"[workflow:missing_jobs] {label}: falta la clave raiz `jobs:` en la columna 0 (workflow truncado)"
        )
        return violations
    body: List[Tuple[int, str]] = []
    for number, line in content[jobs_index + 1:]:
        if not line[0].isspace():
            break
        body.append((number, line))
    if not body:
        violations.append(f"[workflow:empty_jobs] {label}: `jobs:` no define ningun job")
        return violations
    job_indent = len(body[0][1]) - len(body[0][1].lstrip())
    jobs: List[Tuple[int, str, List[Tuple[int, str]]]] = []
    for number, line in body:
        indent = len(line) - len(line.lstrip())
        match = _WORKFLOW_KEY_RE.match(line)
        if indent == job_indent and match and not line.lstrip().startswith("-"):
            jobs.append((number, match.group(2).strip("\"'"), []))
        elif jobs:
            jobs[-1][2].append((number, line))
    if not jobs:
        violations.append(f"[workflow:empty_jobs] {label}: `jobs:` no define ningun job")
        return violations
    for number, name, job_lines in jobs:
        if not job_lines:
            violations.append(f"[workflow:job_without_runner] {label}:{number} job `{name}` sin `runs-on:` ni `uses:`")
            continue
        child_indent = len(job_lines[0][1]) - len(job_lines[0][1].lstrip())
        valid = False
        for position, (_, line) in enumerate(job_lines):
            indent = len(line) - len(line.lstrip())
            match = _WORKFLOW_KEY_RE.match(line)
            if indent != child_indent or not match or line.lstrip().startswith("-"):
                continue
            key, value = match.group(2), _workflow_value(match.group(3))
            if key in ("uses", "runs-on") and not _workflow_scalar_is_empty(value):
                valid = True
            elif key == "runs-on" and value == "":
                if _workflow_block_list_has_item(job_lines[position + 1:], child_indent):
                    valid = True
        if not valid:
            violations.append(f"[workflow:job_without_runner] {label}:{number} job `{name}` sin `runs-on:` ni `uses:`")
    return violations


def check_workflow_file(workflow_path: Path) -> List[str]:
    """Preflight de un workflow de CI: existencia, UTF-8/LF/sin BOM, disparador y jobs validos."""
    if not workflow_path.exists():
        return [f"[workflow:missing] {workflow_path} does not exist"]
    if not workflow_path.is_file():
        return [f"[workflow:not_file] {workflow_path} is not a file"]
    raw = workflow_path.read_bytes()
    label = str(workflow_path)
    encoding_violations: List[str] = []
    if raw.startswith(b"\xef\xbb\xbf"):
        encoding_violations.append(f"[workflow:bom] {label}: contiene BOM UTF-8")
    if b"\r" in raw:
        encoding_violations.append(f"[workflow:crlf] {label}: contiene retornos de carro (CRLF); usa LF")
    try:
        text = raw.decode("utf-8")
    except UnicodeDecodeError:
        return encoding_violations + [f"[workflow:utf8] {label}: no es UTF-8 valido"]
    if encoding_violations:
        return encoding_violations
    return check_workflow_text(label, text)


def check_fast_forward(repo_root: Path, base_ref: str, head_ref: str) -> List[str]:
    """Verifica precondicion fast-forward, historia lineal y frontera en `<base>..<head>`."""
    violations: List[str] = []
    try:
        base_sha = run_git(repo_root, ["rev-parse", "--verify", f"{base_ref}^{{commit}}"]).decode("utf-8").strip()
    except RuntimeError as exc:
        return [f"[ff:base] invalid base ref {base_ref!r}: {exc}"]
    try:
        head_sha = run_git(repo_root, ["rev-parse", "--verify", f"{head_ref}^{{commit}}"]).decode("utf-8").strip()
    except RuntimeError as exc:
        return [f"[ff:head] invalid head ref {head_ref!r}: {exc}"]

    anc = subprocess.run(
        ["git", "merge-base", "--is-ancestor", base_sha, head_sha],
        cwd=str(repo_root),
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        check=False,
    )
    if anc.returncode != 0:
        violations.append(
            f"[ff:not_ancestor] {base_ref} ({base_sha}) is not an ancestor of "
            f"{head_ref} ({head_sha}); rebase and revalidate instead of force-pushing"
        )
        return violations

    commit_range = f"{base_sha}..{head_sha}"
    parents_out = run_git(repo_root, ["rev-list", "--parents", commit_range]).decode("utf-8")
    for merge_sha in find_merge_commits(parents_out):
        violations.append(
            f"[ff:merge_commit] commit {merge_sha} in {commit_range} has multiple parents"
        )

    log_raw = run_git(
        repo_root,
        ["log", "--format=%H%n%an <%ae>%n%cn <%ce>%n%B", commit_range],
    )
    violations.extend(
        scan_boundary_text("ff-commits", log_raw.decode("utf-8", errors="replace"))
    )
    patches_raw = run_git(repo_root, ["log", "-p", commit_range])
    violations.extend(
        scan_boundary_text("ff-patches", patches_raw.decode("utf-8", errors="replace"))
    )
    return violations


def check_plugin_catalog(manifest_text: str, catalog_text: str) -> List[str]:
    """La version del plugin debe tener su entrada en orca-catalog.json (la mas nueva primero)."""
    try:
        manifest = json.loads(manifest_text)
        catalog = json.loads(catalog_text)
    except ValueError as exc:
        return [f"[catalog:json] manifiesto o catalogo no son JSON validos: {exc}"]
    plugin_id = f"javalenciacai.{manifest.get('id')}"
    version = manifest.get("version")
    entradas = [p for p in catalog.get("plugins", []) if p.get("id") == plugin_id]
    if len(entradas) != 1:
        return [f"[catalog:plugin] orca-catalog.json debe listar {plugin_id} exactamente una vez"]
    versiones = [r.get("version") for r in entradas[0].get("releases", [])]
    out: List[str] = []
    if version not in versiones:
        out.append(
            f"[catalog:release] plugin/kaizen-method es {version} pero orca-catalog.json no tiene "
            f"esa release: genera la entrada con 'orca plugin release-entry' (receta A del README del plugin)"
        )
    elif versiones[0] != version:
        out.append(f"[catalog:order] la release {version} debe ser la primera del catalogo, no {versiones[0]}")
    if len(versiones) != len(set(versiones)):
        out.append("[catalog:duplicate] orca-catalog.json tiene versiones repetidas")
    return out


def check_manual_version(changelog_text: str, readme_text: str, note_names: List[str]) -> List[str]:
    """La version vigente del CHANGELOG debe coincidir con el README y tener su nota de version."""
    match = re.search(r"^## (v\d+\.\d+\.\d+)(?:\s|$)", changelog_text, re.M)
    if not match:
        return ["[version:changelog] CHANGELOG.md no tiene ningun encabezado de version"]
    version = match.group(1)
    out: List[str] = []
    if f"**Versi\u00f3n del manual:** `{version}`" not in readme_text:
        out.append(f"[version:readme] README.md debe declarar `{version}` como version del manual")
    if f"(`{version}` vigente)" not in readme_text:
        out.append(f"[version:readme_link] README.md debe indicar `{version}` vigente junto al CHANGELOG")
    if not any(n.endswith(f"-kaizen-org-{version}.md") for n in note_names):
        out.append(f"[version:note] release-notes/ no tiene la nota de la version {version}")
    return out


def check_pr_abiertos(abiertos: int, excepcion: bool = False) -> List[str]:
    """Antes de abrir un PR nuevo: solo con 0 abiertos o con la excepcion declarada."""
    if abiertos < 0:
        return ["[wip:args] abiertos debe ser un entero >= 0"]
    if abiertos > 0 and not excepcion:
        return [f"[wip:abiertos] {abiertos} PR abiertos: integra o descarta lo abierto antes de abrir otro PR"]
    return []


# Cada regla exige varias frases distintivas de su CUERPO, no solo su titulo: borrar el cuerpo y dejar el titulo falla.
REGLAS_TEMPORALES = (
    (
        "ttl_clase",
        "TTL por clase de temporal",
        ("TTL por clase de temporal", "vencen a los **2 d\u00edas**", "vencen a los **7 d\u00edas**", "como **techo**"),
    ),
    (
        "registro_estado",
        "registro de estado de la limpieza periodica",
        ("`exit_code`", "`aborted: true|false`", "`freed_mb`", "**FALLIDA**", "m\u00e1s antiguo que **2 periodos**"),
    ),
    (
        "trap_exit",
        "trap de salida verificable en las suites de proyecto",
        ("`trap ... EXIT`", "**m\u00e1s viejos de 1 d\u00eda**", "**incumplimiento**"),
    ),
    (
        "umbral_zombis",
        "umbral de zombis y escalado a Bloque C",
        ("Umbral de zombis", "**20 o m\u00e1s**", "**escala a Bloque C**", "reinicio controlado y programado"),
    ),
    (
        "cadencia_limpieza",
        "cadencia de limpieza acotada por el TTL",
        (
            "Cadencia de limpieza acotada por el TTL",
            "**menor o igual**",
            "**incumplimiento de cadencia**",
            "**pasada ligera diaria**",
            "aunque el disco est\u00e9 estable",
            "no es condici\u00f3n para reportar ni escalar",
        ),
    ),
    (
        "indice_grafo_efimero",
        "ciclo de vida del \u00edndice de grafo por worktree ef\u00edmero",
        (
            "Ciclo de vida del \u00edndice de grafo por worktree ef\u00edmero",
            "`delete_project`",
            "**antes** de eliminar el worktree",
            "`detect_changes` recibe un solo proyecto",
            "**verifica con `git` en ese worktree**",
            "\u00edndices hu\u00e9rfanos",
            "**escala como propuesta a Bloque C**",
            "`indice de grafo: eliminado|no aplica`",
        ),
    ),
)


def check_reglas_temporales(flujo_text: str) -> List[str]:
    """FLUJO-Y-COMPUERTAS.md debe conservar el cuerpo de las reglas de higiene de temporales y zombis."""
    out: List[str] = []
    for clave, descripcion, marcas in REGLAS_TEMPORALES:
        faltan = [m for m in marcas if m not in flujo_text]
        if faltan:
            out.append(
                f"[temporales:{clave}] FLUJO-Y-COMPUERTAS.md debe conservar la regla ({descripcion}); "
                f"faltan {len(faltan)} de {len(marcas)} frases"
            )
    return out


# Uso obligatorio de engram y codebase. Cada elemento exige, en UNA misma linea del archivo (y, si se indica
# seccion, dentro de esa seccion), su ancla y todas sus marcas: quitar un elemento, o dejar sus marcas dispersas
# en otra parte, falla. Cada tupla: (archivo, seccion o "", clave, ancla de la linea, marcas en esa linea).
SECCION_USO_MCP = "### Uso obligatorio de engram y codebase"
SECCION_ROLES_USO = "## Capa 3 \u00b7 Fuerza Operativa Ef\u00edmera (Workers)"
SECCION_BRIEF_RESTRICCIONES = "## 6. Restricciones inviolables"
SECCION_BRIEF_CIERRE = "## 8. Criterio de cierre (`done-means`)"
SECCION_ACTA_CHECKS = "## 4. Salida de checks deterministas y frontera de seguridad"
ELEMENTOS_USO_MCP = (
    ("FLUJO-Y-COMPUERTAS.md", SECCION_USO_MCP, "consulta_previa", "**Al empezar:**",
     ("`index_repository`", "`mem_context`", "`mem_search`")),
    ("FLUJO-Y-COMPUERTAS.md", SECCION_USO_MCP, "grafo_antes_de_grep", "**Antes de explorar",
     ("`search_graph`", "`trace_path`", "`get_code_snippet`")),
    ("FLUJO-Y-COMPUERTAS.md", SECCION_USO_MCP, "cierre", "**Al cerrar,**", ("`mem_save`",)),
    ("FLUJO-Y-COMPUERTAS.md", SECCION_USO_MCP, "evidencia", "**Evidencia de uso:**",
     ("`worker_done`", "acta de entrega", "**una l\u00ednea de evidencia de uso**")),
    ("FLUJO-Y-COMPUERTAS.md", SECCION_USO_MCP, "no_aplica", "**No aplica:**",
     ("**no aplica con motivo**", "`codebase`", "`engram`", "**por separado**", "`worker_done`", "acta")),
    ("FLUJO-Y-COMPUERTAS.md", SECCION_USO_MCP, "indisponibilidad", "**MCP no disponible:**",
     ("declara", "motivo", "fricci\u00f3n", "**Bloque C**")),
    ("FLUJO-Y-COMPUERTAS.md", SECCION_USO_MCP, "bot_con_brecha", "**Bot con brecha:**",
     ("scripts/medir_uso_bots.py", "**primer paso**", "`mem_context`", "`index_repository`", "plantillas/arranque-bot.md", "**no sustituye**", "**Bloque C**")),
    ("ROLES.md", SECCION_ROLES_USO, "roles", "Usan siempre engram y codebase",
     ("`index_repository`", "`mem_context`", "`search_graph`", "`trace_path`", "antes de explorar con `grep`", "`mem_save`", "`worker_done`", "**no aplica con motivo**",
      "no est\u00e1 disponible")),
    ("plantillas/brief.md", SECCION_BRIEF_RESTRICCIONES, "brief_restriccion", "**Uso obligatorio de engram y codebase**",
     ("`index_repository`", "`mem_context`", "`search_graph`", "antes de explorar con `grep`", "`mem_save`",
      "**no aplica con motivo**",
      "no est\u00e1 disponible")),
    ("plantillas/brief.md", SECCION_BRIEF_CIERRE, "brief_cierre", "L\u00ednea de evidencia de uso de engram y codebase",
     ("`worker_done`", "acta", "**no aplica con motivo**", "por separado")),
    ("plantillas/acta-entrega.md", SECCION_ACTA_CHECKS, "acta", "**Evidencia de uso de engram y codebase:**",
     ("`engram: no aplica (<motivo>)`", "`codebase: no aplica (<motivo>)`", "por separado", "no estuvo disponible")),
    ("plantillas/brief.md", SECCION_BRIEF_CIERRE, "brief_indice_grafo", "L\u00ednea `indice de grafo: eliminado|no aplica`",
     ("`delete_project`", "**antes** de eliminar el worktree", "`detect_changes` recibe un solo proyecto", "`git` en ese worktree", "`worker_done`")),
    ("plantillas/acta-entrega.md", SECCION_ACTA_CHECKS, "acta_indice_grafo", "**\u00cdndice de grafo del worktree:**",
     ("`indice de grafo: eliminado`", "`indice de grafo: no aplica (<motivo>)`", "`delete_project`")),
)


_RE_ENCABEZADO = re.compile(r"^ {0,3}(#{1,6})(?:[ \t]+(.*?))?[ \t]*$")
_RE_CIERRE_ATX = re.compile(r"[ \t]+#+[ \t]*$")
_RE_VALLA = re.compile(r"^ {0,3}(`{3,}|~{3,})")
_RE_SEPARADOR = re.compile(r"^ {0,3}([-*_])([ \t]*\1){2,}[ \t]*$")


def parsear_encabezado(linea: str) -> Optional[Tuple[int, str]]:
    """Encabezado ATX: 0 a 3 espacios iniciales, 1 a 6 almohadillas y un espacio (o un tabulador, que se
    trata como encabezado para no dejar un limite de seccion sin ver). Con 4 o mas espacios o un tabulador
    inicial es codigo indentado. Devuelve (nivel, titulo) o None."""
    m = _RE_ENCABEZADO.match(linea)
    if not m:
        return None
    titulo = _RE_CIERRE_ATX.sub("", (m.group(2) or "")).strip()
    return len(m.group(1)), titulo


def clasificar_lineas(texto: str) -> List[Tuple[str, Optional[Tuple[int, str]]]]:
    """Clasifica cada linea: 'codigo' (dentro de valla o indentada), 'encabezado', 'separador' o 'texto'."""
    out: List[Tuple[str, Optional[Tuple[int, str]]]] = []
    valla: Optional[str] = None
    for linea in texto.split("\n"):
        m = _RE_VALLA.match(linea)
        if valla is not None:
            if m and m.group(1)[0] == valla[0] and len(m.group(1)) >= len(valla) and not linea.strip().strip(valla[0]):
                valla = None
            out.append(("codigo", None))
            continue
        if m:
            valla = m.group(1)
            out.append(("codigo", None))
            continue
        enc = parsear_encabezado(linea)
        if enc is not None:
            out.append(("encabezado", enc))
        elif _RE_SEPARADOR.match(linea):
            out.append(("separador", None))
        elif linea.startswith("\t") or linea.startswith("    "):
            out.append(("codigo", None))
        else:
            out.append(("texto", None))
    return out


def _lineas_de_seccion(texto: str, encabezado: str) -> Optional[List[str]]:
    """Cuerpo propio de la seccion `encabezado`: las lineas de texto desde su encabezado (el primero fuera de
    codigo con el mismo nivel y titulo) hasta el siguiente encabezado de CUALQUIER nivel o separador, ambos
    calculados con parsear_encabezado. Las lineas vacias se toleran y las de codigo no cuentan como regla."""
    esperado = parsear_encabezado(encabezado)
    lineas = texto.split("\n")
    clases = clasificar_lineas(texto)
    for i, (clase, enc) in enumerate(clases):
        if clase == "encabezado" and enc == esperado:
            cuerpo: List[str] = []
            for j in range(i + 1, len(lineas)):
                if clases[j][0] in ("encabezado", "separador"):
                    break
                if clases[j][0] == "texto":
                    cuerpo.append(lineas[j])
            return cuerpo
    return None


def check_uso_mcp(files: Dict[str, str]) -> List[str]:
    """FLUJO, ROLES, brief y acta deben conservar cada elemento de la obligacion de usar engram y codebase."""
    out: List[str] = []
    for ruta, seccion, clave, ancla, marcas in ELEMENTOS_USO_MCP:
        texto = files.get(ruta)
        if texto is None:
            out.append(f"[uso_mcp:{clave}] falta el archivo {ruta}")
            continue
        lineas = _lineas_de_seccion(texto, seccion)
        if lineas is None:
            out.append(f"[uso_mcp:{clave}] {ruta} no tiene la seccion {seccion!r}")
            continue
        candidatas = [l for l in lineas if ancla in l]
        if not candidatas:
            out.append(f"[uso_mcp:{clave}] {ruta} no tiene el elemento {ancla!r} en la seccion {seccion!r}")
            continue
        if not any(all(m in l for m in marcas) for l in candidatas):
            faltan = [m for m in marcas if not any(m in l for l in candidatas)] or list(marcas)
            out.append(f"[uso_mcp:{clave}] el elemento {ancla!r} de {ruta} pierde: {', '.join(faltan)}")
    return out


# Linea de checklist `config del repo base` en las plantillas de cierre. Cada tupla:
# (archivo, clave, ancla de la linea, marcas que deben estar en esa misma linea).
ELEMENTOS_CONFIG_BASE = (
    ("plantillas/acta-entrega.md", "acta_config_base", "**Config del repo base:**",
     ("`config del repo base: limpia`", "`config del repo base: corregida`", "`git config --get core.worktree`", "`git worktree add`")),
    ("plantillas/veredicto.md", "veredicto_config_base", "**Config del repo base:**",
     ("`config del repo base: limpia`", "`config del repo base: corregida`", "`git config --get core.worktree`", "`git worktree add`")),
    ("plantillas/brief.md", "brief_config_base", "L\u00ednea `config del repo base: limpia|corregida`",
     ("`git config --get core.worktree`", "`git worktree add`", "`GIT_WORK_TREE`", "`--work-tree`", "`worker_done`")),
)


def check_config_base_plantillas(files: Dict[str, str]) -> List[str]:
    """Acta, veredicto y brief deben conservar la linea de checklist de la config del repo base."""
    out: List[str] = []
    for ruta, clave, ancla, marcas in ELEMENTOS_CONFIG_BASE:
        texto = files.get(ruta)
        if texto is None:
            out.append(f"[config_base:{clave}] falta el archivo {ruta}")
            continue
        candidatas = [l for l in texto.split("\n") if ancla in l]
        if not candidatas:
            out.append(f"[config_base:{clave}] {ruta} no tiene la linea {ancla!r}")
            continue
        if not any(all(m in l for m in marcas) for l in candidatas):
            faltan = [m for m in marcas if not any(m in l for l in candidatas)] or list(marcas)
            out.append(f"[config_base:{clave}] la linea {ancla!r} de {ruta} pierde: {', '.join(faltan)}")
    return out


# Regla de FLUJO-Y-COMPUERTAS.md sobre la configuracion del repo base. Cada linea de la regla es EXACTAMENTE su
# ancla seguida de sus clausulas completas: una clausula es una frase obligatoria entera, y cualquier texto
# antepuesto, insertado o pospuesto (una negacion, una relajacion, un sinonimo de "opcional") hace fallar la
# linea, porque lo unico admitido fuera de las clausulas es puntuacion y espacios. Texto adicional va en otra
# linea. Cada tupla: (clave, ancla de la linea, clausulas obligatorias).
ELEMENTOS_REGLA_CONFIG_BASE = (
    ("regla_config_base", "**Configuraci\u00f3n del repo base sin contaminar por \u00e1rboles temporales:**",
     ("Causa ra\u00edz de una falla real: un `core.worktree` que qued\u00f3 apuntando a un directorio de `mktemp -d` ya borrado hizo fallar **todo** comando `git` del base (`Invalid path`) y tambi\u00e9n `gh` hasta editar `.git/config` a mano.",
      "La regla tiene cuatro partes, cada una en su propia l\u00ednea:")),
    ("prohibicion_fijar_arbol", "**Prohibici\u00f3n:**",
     ("Un \u00e1rbol temporal de integraci\u00f3n o verificaci\u00f3n se obtiene **solo** con `git worktree add` o con un clon independiente (`git clone` a un directorio propio).",
      "**Nunca** se fija `core.worktree`, `GIT_WORK_TREE` ni `--work-tree` en el `.git/config` del checkout base (tampoco con `--separate-git-dir` sobre el base).")),
    ("precheck_postcheck_vacio", "**Precheck y postcheck de cierre:**",
     ("El coordinador y cada worker lo ejecutan **antes** de crear el \u00e1rbol temporal y **antes** de `worker_done`, sobre el checkout base.",
      "`git config --get core.worktree` debe salir **vac\u00edo**.",
      "Si no sale vac\u00edo, se corrige quitando la clave (`git config --unset core.worktree`) y se registra como **fricci\u00f3n** con su causa ra\u00edz ([plantillas/kaizen-friccion.md](plantillas/kaizen-friccion.md)).")),
    ("comando_simple_sin_sustituciones", "**Comando simple:**",
     ("La forma amigable al auto-approve es **un solo comando simple por paso**, **sin sustituciones ni encadenados** (`git -C <ruta-del-base> config --get core.worktree`; `git -C <ruta-del-base> config --unset core.worktree`).",)),
    ("comprobacion_determinista", "**Comprobaci\u00f3n determinista:**",
     ("`python3 scripts/check_kaizen.py --check-repo-config <ruta-del-base>` delega la lectura en `git config --file` con directorio de trabajo neutro y entorno aislado, **sin depender del estado del repo roto**, sigue `include.path` e `includeIf`, lee `config.worktree` y el directorio com\u00fan de un worktree enlazado, resuelve rutas relativas y enlaces simb\u00f3licos, y falla si `core.worktree` apunta a una ruta inexistente o dentro de un directorio temporal, o si `git` no puede leer alguna configuraci\u00f3n.",
      "El acta y el veredicto llevan la l\u00ednea `config del repo base: limpia|corregida`.")),
)


def _linea_exacta_de_regla(ancla: str, clausulas: Tuple[str, ...]) -> str:
    return " ".join((ancla,) + tuple(clausulas))


def _normalizar_linea(linea: str) -> str:
    return " ".join(linea.strip().lstrip("-*").split())


def check_regla_config_base(flujo_text: str) -> List[str]:
    """FLUJO-Y-COMPUERTAS.md debe conservar cada linea de la regla del repo base, con sus clausulas enteras y
    sin texto ajeno (negaciones, relajaciones, sinonimos) antepuesto, insertado o pospuesto."""
    out: List[str] = []
    lineas = [_normalizar_linea(l) for l in flujo_text.split("\n")]
    for clave, ancla, clausulas in ELEMENTOS_REGLA_CONFIG_BASE:
        candidatas = [l for l in lineas if ancla in l]
        if not candidatas:
            out.append(f"[config_base_regla:{clave}] FLUJO-Y-COMPUERTAS.md no tiene la linea {ancla!r}")
            continue
        esperada = _linea_exacta_de_regla(ancla, clausulas)
        if esperada in candidatas:
            continue
        mejor = max(candidatas, key=lambda l: sum(c in l for c in clausulas))
        faltan = [c for c in clausulas if c not in mejor]
        if faltan:
            out.append(f"[config_base_regla:{clave}] la linea {ancla!r} de FLUJO-Y-COMPUERTAS.md pierde {len(faltan)} de {len(clausulas)} clausulas completas")
        else:
            out.append(f"[config_base_regla:{clave}] la linea {ancla!r} de FLUJO-Y-COMPUERTAS.md lleva texto ajeno a sus clausulas (negacion, relajacion o sinonimo); su texto va solo en otra linea")
    return out


PROFUNDIDAD_MAX_INCLUSIONES = 10
PLAZO_GIT_CONFIG_S = 20
# Claves que el analisis le pide a git (salida `clave\nvalor\0`): el valor se usa tal cual lo devuelve git.
_CLAVES_CONFIG = r"^(core\.worktree|include\.path|includeif\..*\.path)$"
_VARIABLES_GIT_AISLADAS = (
    "GIT_DIR", "GIT_WORK_TREE", "GIT_COMMON_DIR", "GIT_INDEX_FILE", "GIT_OBJECT_DIRECTORY", "GIT_NAMESPACE",
    "GIT_CONFIG", "GIT_CONFIG_PARAMETERS", "GIT_CONFIG_COUNT", "GIT_CONFIG_SYSTEM", "GIT_CONFIG_GLOBAL",
    "GIT_CONFIG_NOSYSTEM", "GIT_CEILING_DIRECTORIES", "GIT_DISCOVERY_ACROSS_FILESYSTEM", "GIT_TEMPLATE_DIR",
    "GIT_ALTERNATE_OBJECT_DIRECTORIES", "GIT_EXEC_PATH", "GIT_INDEX_VERSION",
)


def entorno_git_aislado(neutro: str) -> Dict[str, str]:
    """Entorno controlado para invocar git sin leer la config del repo base, del usuario ni del sistema.

    Solo conserva lo necesario para ejecutar (`PATH`, `HOME` para expandir `~`, la raiz de sistema en Windows);
    descarta toda variable GIT_* heredada y fija las de aislamiento. `neutro` es el directorio de trabajo vacio."""
    env = {k: v for k, v in os.environ.items() if k in ("PATH", "HOME", "USERPROFILE", "SYSTEMROOT", "COMSPEC", "PATHEXT")}
    env.update({
        "GIT_CONFIG_NOSYSTEM": "1",
        "GIT_CONFIG_SYSTEM": os.devnull,
        "GIT_CONFIG_GLOBAL": os.devnull,
        "GIT_CEILING_DIRECTORIES": str(Path(neutro).parent),
        "GIT_TERMINAL_PROMPT": "0",
        "LC_ALL": "C",
    })
    return env


class _EntornoGitAislado:
    """Contexto de pruebas: crea un directorio propio vacio y aisla `os.environ` de toda GIT_* heredada; al salir
    restaura el entorno y borra el directorio. Asi ninguna prueba que cree repos consulta la config del base."""

    def __enter__(self) -> Path:
        self._tmp = tempfile.TemporaryDirectory(prefix="kaizen-aislado-")
        self._previo = dict(os.environ)
        for nombre in list(os.environ):
            if nombre.startswith("GIT_"):
                del os.environ[nombre]
        os.environ.update(entorno_git_aislado(self._tmp.name))
        os.environ["HOME"] = self._tmp.name
        os.environ["USERPROFILE"] = self._tmp.name
        return Path(self._tmp.name)

    def __exit__(self, *exc: object) -> None:
        os.environ.clear()
        os.environ.update(self._previo)
        self._tmp.cleanup()


def leer_config_con_git(archivo: Path, neutro: str) -> Tuple[List[Tuple[str, Optional[str]]], List[str]]:
    """Pares (clave, valor) de `core.worktree` y de las inclusiones de UN archivo, leidos por `git config --file`
    con cwd neutro y entorno aislado, y sin seguir inclusiones (las sigue quien llama). El valor es el que
    devuelve git, sin recortes propios; `None` si la clave no tiene valor. Devuelve (pares, errores)."""
    if not archivo.is_file() or not os.access(archivo, os.R_OK):
        return [], ["[repo_config:inclusion_ilegible] no se puede leer un archivo de configuracion o una de sus inclusiones; no se puede verificar"]
    try:
        proc = subprocess.run(
            ["git", "config", "--file", str(archivo), "--no-includes", "-z", "--get-regexp", _CLAVES_CONFIG],
            cwd=neutro, env=entorno_git_aislado(neutro), stdout=subprocess.PIPE, stderr=subprocess.PIPE,
            check=False, timeout=PLAZO_GIT_CONFIG_S,
        )
    except (OSError, subprocess.SubprocessError):
        return [], ["[repo_config:git_no_disponible] no se puede ejecutar `git`; la comprobacion exige git y no aprueba sin leer la configuracion"]
    if proc.returncode not in (0, 1) or (proc.returncode == 1 and proc.stdout):
        return [], ["[repo_config:git_config_falla] `git config --file` no pudo leer un archivo de configuracion (sintaxis invalida o ilegible); no se puede verificar"]
    pares: List[Tuple[str, Optional[str]]] = []
    for registro in proc.stdout.split(b"\0"):
        if not registro:
            continue
        clave, sep, valor = registro.partition(b"\n")
        try:
            pares.append((clave.decode("utf-8"), valor.decode("utf-8") if sep else None))
        except UnicodeDecodeError:
            return [], ["[repo_config:git_config_falla] git devolvio una clave o un valor que no es UTF-8; no se puede verificar"]
    return pares, []


def _canonica(ruta: str) -> str:
    """Ruta canonica comparable: enlaces simbolicos resueltos y mayusculas normalizadas segun la plataforma."""
    return os.path.normcase(os.path.realpath(ruta))


def _raices_temporales_por_defecto() -> List[str]:
    """Raices de directorios temporales reconocidas (la del sistema y las convencionales)."""
    return [tempfile.gettempdir(), "/tmp", "/var/tmp", "/private/tmp", "/private/var/folders", "/var/folders"]


def _dentro_de(ruta_canonica: str, raiz_canonica: str) -> bool:
    return ruta_canonica == raiz_canonica or ruta_canonica.startswith(raiz_canonica.rstrip(os.sep) + os.sep)


def _archivos_de_config(repo: Path) -> Tuple[Optional[Path], List[Path], List[str]]:
    """(carpeta git del checkout, archivos de config a leer, errores). Cubre `.git` directorio, `.git` archivo
    (worktree enlazado, con su directorio comun) y `config.worktree`."""
    punto_git = repo / ".git"
    if punto_git.is_dir():
        gitdir = punto_git
        comun = punto_git
    elif punto_git.is_file():
        try:
            lineas = punto_git.read_text(encoding="utf-8", errors="replace").splitlines()
        except OSError:
            return None, [], [f"[repo_config:git_ilegible] no se puede leer {punto_git}"]
        destino = next((l.split(":", 1)[1].strip() for l in lineas if l.startswith("gitdir:")), "")
        if not destino:
            return None, [], [f"[repo_config:git] {punto_git} no apunta a un gitdir"]
        gitdir = Path(destino) if os.path.isabs(destino) else repo / destino
        comun = gitdir
        archivo_comun = gitdir / "commondir"
        if archivo_comun.is_file():
            try:
                valor_comun = archivo_comun.read_text(encoding="utf-8", errors="replace").strip()
            except OSError:
                return None, [], [f"[repo_config:git_ilegible] no se puede leer {archivo_comun}"]
            comun = Path(valor_comun) if os.path.isabs(valor_comun) else gitdir / valor_comun
    else:
        return None, [], [f"[repo_config:git] {repo} no es un checkout de git legible (sin .git)"]
    archivos = [comun / "config"]
    for extra in (gitdir / "config.worktree", comun / "config.worktree"):
        if extra not in archivos and extra.exists():
            archivos.append(extra)
    if not (comun / "config").is_file():
        return gitdir, [], [f"[repo_config:git] {repo} no es un checkout de git legible (sin config)"]
    return gitdir, archivos, []


def _recoger_config(ruta: Path, neutro: str, profundidad: int, cadena: List[str], valores: List[Optional[str]], errores: List[str]) -> None:
    """Lee `ruta` con git y, recursivamente, sus inclusiones (todas, sin evaluar condiciones de `includeIf`),
    con profundidad acotada y deteccion de ciclos."""
    canonica = _canonica(str(ruta))
    if canonica in cadena:
        errores.append("[repo_config:inclusion_ciclo] una inclusion de la configuracion forma un ciclo; no se puede verificar")
        return
    if profundidad > PROFUNDIDAD_MAX_INCLUSIONES:
        errores.append("[repo_config:inclusion_profunda] las inclusiones de la configuracion superan la profundidad maxima; no se puede verificar")
        return
    pares, fallos = leer_config_con_git(ruta, neutro)
    if fallos:
        errores.extend(fallos)
        return
    for clave, valor in pares:
        if clave == "core.worktree":
            valores.append(valor)
            continue
        if not valor:
            continue
        # Expansion de `~` y de rutas relativas (contra la carpeta del archivo que incluye); no es analisis de sintaxis.
        destino = Path(os.path.expanduser(valor)) if valor.startswith("~") else Path(valor)
        if not destino.is_absolute():
            destino = ruta.parent / destino
        _recoger_config(destino, neutro, profundidad + 1, cadena + [canonica], valores, errores)


def check_repo_config(repo: Path, raices_temporales: Optional[List[str]] = None) -> List[str]:
    """El checkout base no debe tener `core.worktree` hacia una ruta inexistente o dentro de un temporal.

    La lectura la hace git (`git config --file`, cwd neutro, entorno aislado): no reimplementa su sintaxis y el
    estado roto del repo no la bloquea. Toda lectura imposible (git ausente, archivo ilegible, sintaxis invalida,
    ciclo, profundidad) es un fallo explicito, nunca un PASS. Una ruta relativa se evalua contra la carpeta git
    (semantica de git) y contra la raiz del repo, y se canonicaliza (enlaces simbolicos) igual que las raices."""
    if not repo.is_dir():
        return [f"[repo_config:ruta] {repo} no es un directorio"]
    gitdir, archivos, errores = _archivos_de_config(repo)
    if errores:
        return errores
    valores: List[Optional[str]] = []
    neutro = tempfile.mkdtemp(prefix="kaizen-cfg-")
    try:
        for archivo in archivos:
            _recoger_config(archivo, neutro, 0, [], valores, errores)
    finally:
        shutil.rmtree(neutro, ignore_errors=True)
    if errores:
        return sorted(set(errores))
    raices = [_canonica(r) for r in (_raices_temporales_por_defecto() if raices_temporales is None else raices_temporales)]
    out: List[str] = []
    for valor in valores:
        if valor is None:
            out.append("[repo_config:core_worktree_sin_valor] `core.worktree` esta presente sin valor; quita la clave con `git config --unset core.worktree` y registra la friccion con su causa raiz")
            continue
        if valor == "":
            continue
        if os.path.isabs(valor):
            candidatas = [valor]
            semantica_git = valor
        else:
            base_git = str(gitdir) if gitdir is not None else str(repo)
            semantica_git = os.path.join(base_git, valor)
            candidatas = [semantica_git, os.path.join(str(repo), valor)]
        if not os.path.exists(semantica_git):
            out.append("[repo_config:core_worktree_inexistente] `core.worktree` apunta a una ruta que no existe; quita la clave con `git config --unset core.worktree` y registra la friccion con su causa raiz")
        if any(_dentro_de(_canonica(c), r) for c in candidatas for r in raices):
            out.append("[repo_config:core_worktree_temporal] `core.worktree` apunta dentro de un directorio temporal; quita la clave con `git config --unset core.worktree` y registra la friccion con su causa raiz")
    return sorted(set(out))


def run_in_memory_tests() -> int:
    checks = 0

    def check(condition: bool, message: str) -> None:
        nonlocal checks
        if not condition:
            raise AssertionError(message)
        checks += 1

    synthetic_samples: List[Tuple[str, str]] = [
        ("orca_internal_handle", "struct" + "worker_" + "abcdef01"),
        ("private_posix_path", "/" + "home/" + "user/secret"),
        ("private_windows_path", "C:" + "\\Users\\secret"),
        ("uuid", "12345678-1234-1234-1234-" + "123456789abc"),
        ("secret_or_token", "gh" + "p_" + "12345678901234567890"),
        ("secret_or_token", "sk-" + "abcdef12345678"),
    ]
    for expected_rule, sample in synthetic_samples:
        file_violations = scan_boundary_text("synthetic-file", f"dummy line\n{sample}\n")
        check(
            any(f"[boundary:{expected_rule}]" in v for v in file_violations),
            f"In-memory test failed: {expected_rule} not detected in file text for {sample!r}",
        )

        patch_sim = (
            f"diff --git a/test.txt b/test.txt\n"
            f"--- a/test.txt\n"
            f"+++ b/test.txt\n"
            f"@@ -1,1 +1,1 @@\n"
            f"+leak: {sample}\n"
        )
        patch_violations = scan_boundary_text("git-log-patches", patch_sim)
        check(
            any(f"[boundary:{expected_rule}]" in v for v in patch_violations),
            f"In-memory test failed: {expected_rule} not detected in patch text for {sample!r}",
        )

    sl = "/"
    path_hits = [
        ("private_posix_path", sl + "home" + sl + "x"),
        ("private_posix_path", "file:" + sl + sl + sl + "home" + sl + "x"),
        ("private_posix_path", sl + "HOME" + sl + "x"),
        ("private_posix_path", sl + "mnt" + sl + "c" + sl + "Users" + sl + "x"),
        ("private_windows_path", "C:" + sl + "Users" + sl + "x"),
        ("private_windows_path", "C:" + chr(92) + "Users" + chr(92) + "x"),
        ("private_windows_path", "file:" + sl + sl + sl + "C:" + sl + "Users" + sl + "x"),
        ("private_windows_path", "D:" + sl + "data"),
    ]
    for rule_name, sample in path_hits:
        found = scan_boundary_text("path-case", f"ref {sample} end")
        check(
            any(f"[boundary:{rule_name}]" in v for v in found),
            f"Path test failed: {rule_name} not detected for {sample!r}",
        )
    path_misses = [
        "." + sl + "home" + sl + "x",
        ".." + sl + "Users" + sl + "x",
        "docs" + sl + "home" + sl + "index.md",
        "caf\u00e9" + sl + "users" + sl + "x",
        "mi-dir" + sl + "home" + sl + "x",
    ]
    for sample in path_misses:
        check(
            not scan_boundary_text("path-case", f"ref {sample} end"),
            f"Path test failed: false positive for {sample!r}",
        )

    allowed = b"v1\0tag\0kaizen-org\0<noreply@kaizen-org.local>\0Release\n\nNotes\n\0\n"
    denied = b"release/v2\0tag\0Test\0<robot" + b"@example.invalid>\0Release\n\0\n"
    lightweight = b"latest\0commit\0\0\0Commit message\n\0\n"
    expected = ["[boundary:personal_email] tag release/v2: unauthorized tagger email"]
    for label, raw, wanted in (
        ("no tags", b"", []),
        ("institutional tagger", allowed, []),
        ("unauthorized tagger", denied, expected),
        ("lightweight tag", lightweight, []),
        ("named violation among multiple tags", allowed + denied + lightweight, expected),
    ):
        check(
            scan_taggers(raw) == wanted,
            f"In-memory test failed: {label}",
        )

    sha = "a" * 40
    address = next(iter(ALLOWED_EMAILS))
    record = [sha, "kaizen-org", address, "kaizen-org", address, "Release\n", ""]
    check(not scan_commit_identities("\0".join(record)), "Valid commit rejected")
    for index, role in ((2, "author"), (4, "committer"), (5, "message")):
        dirty = record.copy()
        dirty[index] = "robot" + "@example.invalid"
        issues = scan_commit_identities("\0".join(dirty))
        check(any(f"[boundary:personal_email] {role} {sha}" in v for v in issues),
              f"Missing violation for {role}")

    # UTF-8 BOM: cualquier archivo rastreado que empiece por BOM es violacion.
    bom_violations = scan_bom("synthetic-file", UTF8_BOM + b"contenido\n")
    check(
        any("[hygiene:bom]" in v for v in bom_violations),
        "In-memory test failed: utf8_bom not detected in synthetic file bytes",
    )
    check(
        not scan_bom("synthetic-file", b"contenido sin bom\n"),
        "In-memory test failed: utf8_bom reported on a file without BOM",
    )

    # Texto externo (p. ej. cuerpo de PR): detecta CRLF, BOM y correos/rutas/UUIDs.
    clean_pr_body = b"PR limpio con cambio acotado en FLUJO-Y-COMPUERTAS.md.\n"
    check(
        not scan_text_bytes("synthetic-pr-body", clean_pr_body),
        "In-memory test failed: clean synthetic PR body reported violations",
    )
    dirty_pr_body = (
        UTF8_BOM
        + ("Autor: user" + "@example.com\r\n").encode("utf-8")
    )
    dirty_violations = scan_text_bytes("synthetic-pr-body", dirty_pr_body)
    for expected in ("[hygiene:crlf]", "[hygiene:bom]", "[boundary:personal_email]"):
        check(
            any(expected in v for v in dirty_violations),
            f"In-memory test failed: {expected} not detected in synthetic PR body",
        )

    # Letras no latinas: muestras sinteticas con escapes para que este archivo pase su propio escaneo.
    non_latin_samples = [
        "\ud55c\uad6d\uc5b4",  # Hangul
        "\u4e2d\u6587",  # CJK
        "\u041f\u0440\u0438\u0432\u0435\u0442",  # Cirilico
    ]
    for sample in non_latin_samples:
        found = scan_non_latin_letters("synthetic", f"texto {sample} fin\n")
        check(
            len(found) == 1 and "[hygiene:non_latin] synthetic:1:" in found[0],
            f"In-memory test failed: non-Latin letters not detected for U+{ord(sample[0]):04X}",
        )
        check(
            any("[hygiene:non_latin]" in v for v in scan_text_bytes("synthetic", sample.encode("utf-8"))),
            "In-memory test failed: non-Latin letters not detected via scan_text_bytes",
        )
    legit_text = (
        "Espa\u00f1ol acentuado: \u00e1\u00e9\u00ed\u00f3\u00fa\u00fc\u00f1 \u00c1\u00c9\u00cd\u00d3\u00da\u00dc\u00d1.\n"
        "\u00abcomillas\u00bb \u00b7 \u2192 \u2194 \u2264 \u2265 \u2260 \U0001f680 123 `c\u00f3digo`\n"
    )
    check(
        not scan_non_latin_letters("synthetic", legit_text),
        "In-memory test failed: non-Latin scan flagged legitimate Spanish text or symbols",
    )
    check(
        not scan_text_bytes("synthetic", legit_text.encode("utf-8")),
        "In-memory test failed: scan_text_bytes flagged legitimate Spanish text or symbols",
    )

    # Orden de CHANGELOG.md: `## Sin publicar` solo puede ir arriba de las versiones o faltar.
    check(
        not check_changelog_order("# Cambios\n\n## v0.5.1 \u00b7 2026-01-01 \u00b7 A\n\n- x\n"),
        "In-memory test failed: changelog without Sin publicar rejected",
    )
    check(
        not check_changelog_order("# Cambios\n\n## Sin publicar\n\n- x\n\n## v0.5.1 \u00b7 2026-01-01 \u00b7 A\n"),
        "In-memory test failed: changelog with Sin publicar on top rejected",
    )
    misplaced = check_changelog_order(
        "# Cambios\n\n## v0.5.1 \u00b7 2026-01-01 \u00b7 A\n\n## Sin publicar\n\n- x\n"
    )
    check(
        len(misplaced) == 1 and "[changelog:misplaced_unreleased] CHANGELOG.md:5" in misplaced[0],
        "In-memory test failed: misplaced Sin publicar not detected",
    )

    # Reglas clave de temporales y zombis: fixture literal e independiente de REGLAS_TEMPORALES.
    cuerpos = {
        "ttl_clase": [
            "**TTL por clase de temporal:** vencen a los **2 d\u00edas**",
            "vencen a los **7 d\u00edas**; el general queda como **techo**",
        ],
        "registro_estado": [
            "registro con `exit_code`, `aborted: true|false`, `freed_mb`",
            "la marca **FALLIDA** si es m\u00e1s antiguo que **2 periodos**",
        ],
        "trap_exit": [
            "declara el `trap ... EXIT`",
            "directorios **m\u00e1s viejos de 1 d\u00eda** son **incumplimiento**",
        ],
        "umbral_zombis": [
            "**Umbral de zombis:** **20 o m\u00e1s** son alerta",
            "se **escala a Bloque C** para un reinicio controlado y programado",
        ],
        "cadencia_limpieza": [
            "**Cadencia de limpieza acotada por el TTL:** debe ser **menor o igual** que el TTL de la clase m\u00e1s corta",
            "una semanal con TTL de 2 d\u00edas es **incumplimiento de cadencia**; se a\u00f1ade una **pasada ligera diaria**",
            "se escala aunque el disco est\u00e9 estable; la proyecci\u00f3n de umbral no es condici\u00f3n para reportar ni escalar",
        ],
        "indice_grafo_efimero": [
            "**Ciclo de vida del \u00edndice de grafo por worktree ef\u00edmero:** se elimina con `delete_project` **antes** de eliminar el worktree",
            "`detect_changes` recibe un solo proyecto, el diff local se **verifica con `git` en ese worktree**; sobre 50 \u00edndices hu\u00e9rfanos se **escala como propuesta a Bloque C**; el cierre incluye `indice de grafo: eliminado|no aplica`",
        ],
    }
    flujo_ok = "\n".join(l for ls in cuerpos.values() for l in ls)
    check(not check_reglas_temporales(flujo_ok), "In-memory test failed: temporales rules rejected")
    for clave_t, lineas_t in cuerpos.items():
        for linea_t in lineas_t:
            quitada = check_reglas_temporales(flujo_ok.replace(linea_t, ""))
            check(
                any(f"[temporales:{clave_t}]" in v for v in quitada),
                f"In-memory test failed: body of {clave_t} removed but not detected",
            )
        solo_titulo = flujo_ok
        for linea_t in lineas_t[1:]:
            solo_titulo = solo_titulo.replace(linea_t, "")
        check(
            any(f"[temporales:{clave_t}]" in v for v in check_reglas_temporales(solo_titulo)),
            f"In-memory test failed: {clave_t} accepted with only its first line",
        )
    check(
        len(check_reglas_temporales("")) == len(cuerpos),
        "In-memory test failed: empty FLUJO text must fail every temporales rule",
    )

    # Uso obligatorio de engram y codebase: cada elemento exigido en su seccion y su linea.
    def _armar_uso() -> Dict[str, str]:
        orden: Dict[str, Dict[str, List[str]]] = {}
        for ruta_u, sec_u, _c, ancla_u, marcas_u in ELEMENTOS_USO_MCP:
            orden.setdefault(ruta_u, {}).setdefault(sec_u, []).append(ancla_u + " " + " ".join(marcas_u))
        return {
            r: "\n".join(f"{sec}\n" + "\n".join(ls) + "\n" for sec, ls in secs.items()) + "\n---\n"
            for r, secs in orden.items()
        }

    def _reubicar(texto: str, ancla: str) -> str:
        """Mueve la linea del ancla al final del archivo, bajo un encabezado nuevo de nivel 2."""
        lineas = texto.split("\n")
        movida = [l for l in lineas if ancla in l]
        resto = [l for l in lineas if ancla not in l]
        return "\n".join(resto) + "\n## Apartado ajeno\n" + "\n".join(movida) + "\n"

    uso_ok = _armar_uso()
    check(not check_uso_mcp(uso_ok), "In-memory test failed: uso_mcp rules rejected")
    check(
        any("[uso_mcp:bot_con_brecha]" in v for v in check_uso_mcp({**uso_ok, "FLUJO-Y-COMPUERTAS.md": uso_ok["FLUJO-Y-COMPUERTAS.md"].replace("**Bot con brecha:**", "**Otra cosa:**")})),
        "In-memory test failed: la regla del bot con brecha puede desaparecer sin que el verificador lo note",
    )
    for ruta_u, sec_u, clave_u, ancla_u, marcas_u in ELEMENTOS_USO_MCP:
        for marca_u in marcas_u:
            malo_u = dict(uso_ok)
            malo_u[ruta_u] = malo_u[ruta_u].replace(marca_u, "")
            check(
                any(f"[uso_mcp:{clave_u}]" in v for v in check_uso_mcp(malo_u)),
                f"In-memory test failed: {marca_u!r} removed from {clave_u} but not detected",
            )
        sin_linea = dict(uso_ok)
        sin_linea[ruta_u] = "\n".join(l for l in sin_linea[ruta_u].split("\n") if ancla_u not in l)
        check(
            any(f"[uso_mcp:{clave_u}]" in v for v in check_uso_mcp(sin_linea)),
            f"In-memory test failed: element {clave_u} removed but not detected",
        )
        sin_arch = dict(uso_ok)
        del sin_arch[ruta_u]
        check(
            any(f"[uso_mcp:{clave_u}]" in v for v in check_uso_mcp(sin_arch)),
            f"In-memory test failed: missing file for {clave_u} not detected",
        )
        reubicada = dict(uso_ok)
        reubicada[ruta_u] = _reubicar(uso_ok[ruta_u], ancla_u)
        check(
            any(f"[uso_mcp:{clave_u}]" in v for v in check_uso_mcp(reubicada)),
            f"In-memory test failed: element {clave_u} relocated under another heading accepted",
        )
    # Negativas independientes de la ronda 3: reubicar brief, reubicar ROLES, quitar la consulta del grafo en ROLES, y acta.
    for ruta_r, clave_r in (("plantillas/brief.md", "brief_restriccion"), ("plantillas/brief.md", "brief_cierre"),
                            ("ROLES.md", "roles"), ("plantillas/acta-entrega.md", "acta")):
        ancla_r = [e[3] for e in ELEMENTOS_USO_MCP if e[2] == clave_r][0]
        check(
            any(f"[uso_mcp:{clave_r}]" in v for v in check_uso_mcp({**uso_ok, ruta_r: _reubicar(uso_ok[ruta_r], ancla_r)})),
            f"In-memory test failed: {ruta_r} relocation accepted",
        )
    roles_sin_grafo = uso_ok["ROLES.md"].replace("`search_graph`", "").replace("`trace_path`", "").replace(
        "antes de explorar con `grep`", ""
    )
    check(
        any("[uso_mcp:roles]" in v for v in check_uso_mcp({**uso_ok, "ROLES.md": roles_sin_grafo})),
        "In-memory test failed: ROLES without the graph query clause accepted",
    )
    # Negativas pedidas: quitar la consulta previa, la excepcion por indisponibilidad y el no aplica con motivo de FLUJO.
    for clave_n in ("consulta_previa", "indisponibilidad", "no_aplica"):
        ancla_n = [e[3] for e in ELEMENTOS_USO_MCP if e[2] == clave_n][0]
        flujo_n = "\n".join(l for l in uso_ok["FLUJO-Y-COMPUERTAS.md"].split("\n") if ancla_n not in l)
        check(
            check_uso_mcp({**uso_ok, "FLUJO-Y-COMPUERTAS.md": flujo_n}),
            f"In-memory test failed: FLUJO without {clave_n} accepted",
        )
    # Marcas dispersas en otra linea o fuera de la seccion no cuentan.
    flujo_ok_u = uso_ok["FLUJO-Y-COMPUERTAS.md"]
    dispersa = flujo_ok_u.replace("**no aplica con motivo**", "", 1)
    dispersa += "\n**no aplica con motivo**\n"
    check(
        any("[uso_mcp:no_aplica]" in v for v in check_uso_mcp({**uso_ok, "FLUJO-Y-COMPUERTAS.md": dispersa})),
        "In-memory test failed: scattered phrases accepted",
    )
    fuera = flujo_ok_u.replace(SECCION_USO_MCP, "### Otra seccion")
    check(
        any("[uso_mcp:cierre]" in v for v in check_uso_mcp({**uso_ok, "FLUJO-Y-COMPUERTAS.md": fuera})),
        "In-memory test failed: elements outside their section accepted",
    )
    check(
        len(check_uso_mcp({})) == len(ELEMENTOS_USO_MCP),
        "In-memory test failed: empty files must fail every uso_mcp element",
    )

    # Arbitraje acotado: parseo exacto de encabezados; 19 mutaciones que deben rechazarse.
    def _ancla_de(clave_a: str) -> str:
        return [e[3] for e in ELEMENTOS_USO_MCP if e[2] == clave_a][0]

    def _ruta_de(clave_a: str) -> str:
        return [e[0] for e in ELEMENTOS_USO_MCP if e[2] == clave_a][0]

    def _antes_de(clave_a: str, previo: str) -> Dict[str, str]:
        """Inserta `previo` (una o varias lineas) justo antes de la regla de `clave_a`."""
        ruta_a = _ruta_de(clave_a)
        linea_a = [l for l in uso_ok[ruta_a].split("\n") if _ancla_de(clave_a) in l][0]
        return {**uso_ok, ruta_a: uso_ok[ruta_a].replace(linea_a, previo + "\n" + linea_a, 1)}

    def _sin_marca(clave_a: str, marca: str) -> Dict[str, str]:
        ruta_a = _ruta_de(clave_a)
        return {**uso_ok, ruta_a: uso_ok[ruta_a].replace(marca, "")}

    def _sin_linea(clave_a: str) -> Dict[str, str]:
        ruta_a = _ruta_de(clave_a)
        return {**uso_ok, ruta_a: "\n".join(l for l in uso_ok[ruta_a].split("\n") if _ancla_de(clave_a) not in l)}

    def _mover(clave_a: str) -> Dict[str, str]:
        ruta_a = _ruta_de(clave_a)
        return {**uso_ok, ruta_a: _reubicar(uso_ok[ruta_a], _ancla_de(clave_a))}

    otra = "  ### Otra seccion\n"
    mutaciones: Dict[str, Dict[str, str]] = {
        "brief: mover la regla": _mover("brief_restriccion"),
        "brief: mover el cierre": _mover("brief_cierre"),
        "ROLES: mover la regla": _mover("roles"),
        "acta: mover la evidencia": _mover("acta"),
        "ROLES: quitar el grafo": _sin_marca("roles", "`search_graph`"),
        "ROLES: quitar no aplica": _sin_marca("roles", "**no aplica con motivo**"),
        "brief: quitar no aplica": _sin_marca("brief_restriccion", "**no aplica con motivo**"),
        "acta: quitar no aplica": _sin_marca("acta", "`codebase: no aplica (<motivo>)`"),
        "FLUJO: quitar no aplica": _sin_linea("no_aplica"),
        "FLUJO: quitar consulta previa": _sin_linea("consulta_previa"),
        "FLUJO: quitar indisponibilidad": _sin_linea("indisponibilidad"),
        "FLUJO: mover Al cerrar": _mover("cierre"),
        "FLUJO: quitar evidencia": _sin_linea("evidencia"),
        "brief: ### con 2 espacios y linea vacia antes de la regla": _antes_de("brief_restriccion", otra),
        "brief: ### con 2 espacios y linea vacia antes del cierre": _antes_de("brief_cierre", otra),
        "ROLES: ### con 2 espacios y linea vacia antes de la regla": _antes_de("roles", otra),
        "acta: ### con 2 espacios y linea vacia antes de la evidencia": _antes_de("acta", otra),
        "ROLES: quitar worker_done": _sin_marca("roles", "`worker_done`"),
        "brief: quitar antes de explorar con grep": _sin_marca("brief_restriccion", "antes de explorar con `grep`"),
    }
    check(len(mutaciones) == 19, "In-memory test failed: expected 19 mutations")
    rechazadas = [n for n, f in mutaciones.items() if check_uso_mcp(f)]
    check(
        len(rechazadas) == 19,
        "In-memory test failed: %d de 19 mutaciones rechazadas; pasan: %s"
        % (len(rechazadas), sorted(set(mutaciones) - set(rechazadas))),
    )

    # Variantes cercanas del encabezado: deben rechazarse (parten la seccion) o aceptarse (no son encabezado).
    claves_secc = ("brief_restriccion", "brief_cierre", "roles", "acta")
    rechazar = {
        "1 espacio": "\n ### Otra seccion",
        "2 espacios": "\n  ### Otra seccion",
        "3 espacios": "\n   ### Otra seccion",
        "sin espacios": "### Otra seccion",
        "tabulador tras las almohadillas": "###\tOtra seccion",
        "nivel 4": "#### Otra seccion",
        "nivel 2": "## Otra seccion",
        "nivel 1": "# Otra seccion",
        "encabezado vacio": "###",
        "separador": "---",
        "separador con espacios": "- - -",
    }
    aceptar = {
        "4 espacios (codigo indentado)": "    ### Otra seccion",
        "tabulador inicial (codigo indentado)": "\t### Otra seccion",
        "sin espacio tras las almohadillas": "###Otra seccion",
        "7 almohadillas": "####### Otra seccion",
        "encabezado dentro de valla": "```\n### Otra seccion\n```",
        "encabezado dentro de valla con tildes": "~~~\n## Otra seccion\n~~~",
        "lineas vacias": "\n\n",
    }
    for clave_v in claves_secc:
        for nombre_v, previo_v in rechazar.items():
            check(
                bool(check_uso_mcp(_antes_de(clave_v, previo_v))),
                f"In-memory test failed: {nombre_v} before {clave_v} accepted",
            )
        for nombre_v, previo_v in aceptar.items():
            check(
                not check_uso_mcp(_antes_de(clave_v, previo_v)),
                f"In-memory test failed: {nombre_v} before {clave_v} rejected: {check_uso_mcp(_antes_de(clave_v, previo_v))}",
            )
        ruta_v = _ruta_de(clave_v)
        linea_v = [l for l in uso_ok[ruta_v].split("\n") if _ancla_de(clave_v) in l][0]
        for nombre_v, nueva_v in (
            ("regla dentro de valla", "```\n" + linea_v + "\n```"),
            ("regla indentada 4 espacios", "    " + linea_v),
            ("regla con tabulador inicial", "\t" + linea_v),
        ):
            check(
                bool(check_uso_mcp({**uso_ok, ruta_v: uso_ok[ruta_v].replace(linea_v, nueva_v, 1)})),
                f"In-memory test failed: {nombre_v} accepted for {clave_v}",
            )
    # El encabezado esperado solo dentro de una valla no existe; un cierre ATX final no cambia el titulo.
    for clave_v in claves_secc:
        ruta_v = _ruta_de(clave_v)
        sec_v = [e[1] for e in ELEMENTOS_USO_MCP if e[2] == clave_v][0]
        en_valla = uso_ok[ruta_v].replace(sec_v + "\n", "```\n" + sec_v + "\n```\n", 1)
        check(
            bool(check_uso_mcp({**uso_ok, ruta_v: en_valla})),
            f"In-memory test failed: heading only inside a fence accepted for {clave_v}",
        )
        cierre_atx = uso_ok[ruta_v].replace(sec_v + "\n", sec_v + " ##\n", 1)
        check(
            not check_uso_mcp({**uso_ok, ruta_v: cierre_atx}),
            f"In-memory test failed: ATX closing hashes broke the heading of {clave_v}",
        )
    check(parsear_encabezado("   ## T") == (2, "T"), "In-memory test failed: 3 leading spaces must be a heading")
    check(parsear_encabezado("    ## T") is None, "In-memory test failed: 4 leading spaces must not be a heading")
    check(parsear_encabezado("#######") is None, "In-memory test failed: 7 hashes must not be a heading")

    # Version vigente: CHANGELOG, README y nota de version coinciden.
    ok_readme = "**Versi\u00f3n del manual:** `v1.2.3` x\n- (`v1.2.3` vigente)\n"
    ok_log = "# C\n\n## Sin publicar\n\n## v1.2.3 \u00b7 d\n\n## v1.2.2 \u00b7 d\n"
    notes = ["2026-01-01-kaizen-org-v1.2.3.md"]
    check(not check_manual_version(ok_log, ok_readme, notes), "In-memory test failed: consistent version rejected")
    check(
        any("[version:readme]" in v for v in check_manual_version(ok_log, ok_readme.replace("v1.2.3", "v1.2.2"), notes)),
        "In-memory test failed: stale README version not detected",
    )
    check(
        any("[version:note]" in v for v in check_manual_version(ok_log, ok_readme, ["2026-01-01-kaizen-org-v1.2.2.md"])),
        "In-memory test failed: missing release note not detected",
    )
    check(
        any("[version:changelog]" in v for v in check_manual_version("# C\n", ok_readme, notes)),
        "In-memory test failed: changelog without versions not detected",
    )

    # Historia lineal fast-forward: detecta commits con >1 padre y acepta commits lineales.
    linear_parents = (
        "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb\n"
        "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb\n"
    )
    check(
        not find_merge_commits(linear_parents),
        "In-memory test failed: linear history flagged as containing merge commits",
    )
    merge_parents = (
        "cccccccccccccccccccccccccccccccccccccccc "
        "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa "
        "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb\n"
    )
    check(
        find_merge_commits(merge_parents) == ["cccccccccccccccccccccccccccccccccccccccc"],
        "In-memory test failed: multi-parent commit not detected in rev-list output",
    )

    # Un solo PR abierto por repositorio: solo con 0 abiertos o con excepcion declarada.
    check(
        not check_pr_abiertos(0) and not check_pr_abiertos(7, excepcion=True),
        "In-memory test failed: PR nuevo con 0 abiertos o con excepcion rechazado",
    )
    check(
        any("[wip:abiertos]" in v for v in check_pr_abiertos(1))
        and any("[wip:args]" in v for v in check_pr_abiertos(-1)),
        "In-memory test failed: PR abierto previo o argumento invalido no detectado",
    )
    check(
        wip_desde_argv(["--check-wip", "3", "--excepcion"]) == (3, True)
        and wip_desde_argv(["--check-wip", "0"]) == (0, False)
        and wip_desde_argv(["--test"]) is None,
        "In-memory test failed: --check-wip not parsed from argv",
    )
    try:
        wip_desde_argv(["--check-wip", "0", "--check-wip", "11"])
        repetido_rechazado = False
    except ValueError:
        repetido_rechazado = True
    check(repetido_rechazado, "In-memory test failed: repeated --check-wip accepted")
    check(
        validar_modos(["--check-wip", "1", "--test"]) is not None
        and validar_modos(["--check-wip", "1", "--repo", "."]) is not None
        and validar_modos(["--check-wip", "1"]) is None,
        "In-memory test failed: --check-wip mode combinations",
    )

    # Destino explicito: `--repo <ruta>` apunta al repositorio a comprobar, no al del script.
    check(
        repo_desde_argv(["--check-refs", "--repo", "/ruta/x"]) == "/ruta/x"
        and repo_desde_argv(["--check-refs"]) is None,
        "In-memory test failed: --repo not parsed from argv",
    )
    # Combinaciones de modos incompatibles: se rechazan antes del despacho.
    for invalida in (
        ["--test", "--check-refs", "--repo", "."],
        ["--test", "--repo", "."],
        ["--repo", "."],
        ["--check-refs", "--check-ff", "a", "b"],
        ["--test", "--check-text", "x"],
    ):
        check(
            validar_modos(invalida) is not None,
            f"In-memory test failed: invalid mode combination accepted: {invalida}",
        )
    for valida in (
        ["--check-refs", "--repo", "."],
        ["--check-ff", "a", "b", "--repo", "."],
        ["--test"],
        [],
    ):
        check(
            validar_modos(valida) is None,
            f"In-memory test failed: valid mode combination rejected: {valida}",
        )
    with _EntornoGitAislado() as aislado_r:
        tmp_r = aislado_r / "repo-resuelto"
        tmp_r.mkdir()
        run_git(tmp_r, ["init", "-q"])
        check(
            get_repo_root(str(tmp_r)) == tmp_r.resolve(),
            "In-memory test failed: --repo did not resolve to the target repository",
        )

    # Preflight de workflows: disparador, jobs y runner por job.
    wf_ok = "name: ci\non:\n  push:\njobs:\n  test:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: actions/checkout@v4\n"
    wf_list = "on: [push]\njobs:\n  test:\n    runs-on:\n      - self-hosted\n      - linux\n    steps:\n      - run: echo hi\n"
    wf_reusable = "on:\n  pull_request:\njobs:\n  call:\n    uses: ./.github/workflows/base.yml\n"
    wf_quoted = "\"on\":\n  push:\njobs:\n  a:\n    runs-on: ubuntu-latest\n"
    wf_comments = "# cabecera\n\non:\n  push:\n\n# jobs\njobs:\n  # primero\n  a:\n    runs-on: ubuntu-latest # runner\n"
    for nombre, texto in (("normal", wf_ok), ("lista", wf_list), ("reutilizable", wf_reusable), ("on entrecomillado", wf_quoted), ("comentarios", wf_comments)):
        check(
            not check_workflow_text("wf.yml", texto),
            f"In-memory test failed: valid workflow rejected ({nombre})",
        )
    wf_truncated = "name: ci\non:\n  push:\n"
    wf_empty_jobs = "on:\n  push:\njobs:\n"
    wf_no_on = "jobs:\n  a:\n    runs-on: ubuntu-latest\n"
    wf_no_runner = "on:\n  push:\njobs:\n  a:\n    steps:\n      - uses: actions/checkout@v4\n"
    wf_empty_runs_on = "on:\n  push:\njobs:\n  a:\n    runs-on:\n    steps:\n      - run: x\n"
    wf_second_job = "on:\n  push:\njobs:\n  a:\n    runs-on: ubuntu-latest\n  b:\n    steps:\n      - run: x\n"
    for nombre, texto, etiqueta in (
        ("truncado", wf_truncated, "[workflow:missing_jobs]"),
        ("jobs vacio", wf_empty_jobs, "[workflow:empty_jobs]"),
        ("sin on", wf_no_on, "[workflow:missing_on]"),
        ("job sin runner", wf_no_runner, "[workflow:job_without_runner]"),
        ("runs-on vacio", wf_empty_runs_on, "[workflow:job_without_runner]"),
        ("segundo job sin runner", wf_second_job, "[workflow:job_without_runner]"),
    ):
        resultado = check_workflow_text("wf.yml", texto)
        check(
            any(etiqueta in item for item in resultado),
            f"In-memory test failed: invalid workflow not detected ({nombre})",
        )
    # Regresion: valores vacios o solo comentario, y listas en bloque con sangria igual.
    wf_prefix = "on: push\njobs:\n  test:\n    "
    for nombre, cuerpo in (
        ("uses solo comentario", "uses: # pendiente\n"),
        ("uses comillas dobles vacias", 'uses: ""\n'),
        ("uses comillas simples vacias", "uses: ''\n"),
        ("uses null", "uses: null\n"),
        ("uses tilde", "uses: ~\n"),
        ("runs-on lista flow vacia", "runs-on: []\n"),
        ("runs-on lista flow con espacio", "runs-on: [ ]\n"),
        ("runs-on lista flow con cadena vacia", 'runs-on: [""]\n'),
        ("runs-on solo comentario", "runs-on: # pendiente\nsteps:\n  - run: x\n"),
        ("runs-on comillas vacias", 'runs-on: ""\n'),
        ("runs-on comillas simples vacias", "runs-on: ''\n"),
        ("runs-on lista con elemento vacio", "runs-on:\n    -\n    steps:\n      - run: x\n"),
        ("runs-on lista con cadena vacia", 'runs-on:\n    - ""\n'),
        ("runs-on lista con comentario", "runs-on:\n    - # comentario\n"),
        ("runs-on seguido de steps sin elementos", "runs-on:\n    steps:\n      - run: x\n"),
    ):
        check(
            any("[workflow:job_without_runner]" in item for item in check_workflow_text("wf.yml", wf_prefix + cuerpo)),
            f"In-memory test failed: empty workflow value accepted ({nombre})",
        )
    for nombre, cuerpo in (
        ("lista en bloque con sangria igual", "runs-on:\n    - self-hosted\n    - linux\n    steps:\n      - run: echo ok\n"),
        ("lista en bloque con sangria mayor", "runs-on:\n      - self-hosted\n    steps:\n      - run: echo ok\n"),
        ("runs-on con comentario en linea", "runs-on: ubuntu-latest # runner\n"),
        ("runs-on con almohadilla entrecomillada", "runs-on: 'x#y'\n"),
        ("lista flow con elemento", "runs-on: [self-hosted, linux]\n"),
        ("uses con comentario en linea", "uses: ./.github/workflows/base.yml # base\n"),
    ):
        check(
            not check_workflow_text("wf.yml", wf_prefix + cuerpo),
            f"In-memory test failed: valid workflow value rejected ({nombre})",
        )

    with tempfile.TemporaryDirectory() as tmp:
        base = Path(tmp)
        good = base / "good.yml"
        good.write_bytes(wf_ok.encode("utf-8"))
        bom = base / "bom.yml"
        bom.write_bytes(b"\xef\xbb\xbf" + wf_ok.encode("utf-8"))
        crlf = base / "crlf.yml"
        crlf.write_bytes(wf_ok.replace("\n", "\r\n").encode("utf-8"))
        check(not check_workflow_file(good), "In-memory test failed: valid workflow file rejected")
        check(
            any("[workflow:bom]" in item for item in check_workflow_file(bom)),
            "In-memory test failed: workflow with BOM not detected",
        )
        check(
            any("[workflow:crlf]" in item for item in check_workflow_file(crlf)),
            "In-memory test failed: workflow with CRLF not detected",
        )
        check(
            any("[workflow:missing]" in item for item in check_workflow_file(base / "nope.yml")),
            "In-memory test failed: missing workflow file not detected",
        )
    check(
        ruta_workflow_desde_argv(["--check-workflow", "w.yml"]) == "w.yml"
        and ruta_workflow_desde_argv([]) is None,
        "In-memory test failed: --check-workflow not parsed from argv",
    )
    for invalida in (
        ["--check-workflow", "w.yml", "--repo", "."],
        ["--check-workflow", "w.yml", "--check-text", "x"],
        ["--check-workflow", "w.yml", "--test"],
        ["--check-workflow", "w.yml", "--check-refs"],
    ):
        check(
            validar_modos(invalida) is not None,
            f"In-memory test failed: invalid --check-workflow combination accepted: {invalida}",
        )
    check(
        validar_modos(["--check-workflow", "w.yml"]) is None,
        "In-memory test failed: valid --check-workflow rejected",
    )

    man = '{"id": "kaizen-method", "version": "0.3.0"}'

    def cat(vs: List[str]) -> str:
        releases = [{"version": v} for v in vs]
        return json.dumps({"plugins": [{"id": "javalenciacai.kaizen-method", "releases": releases}]})

    check(check_plugin_catalog(man, cat(["0.3.0", "0.2.5"])) == [], "In-memory test failed: valid catalog rejected")
    check(any("[catalog:release]" in v for v in check_plugin_catalog(man, cat(["0.2.5"]))), "In-memory test failed: missing release not detected")
    check(any("[catalog:order]" in v for v in check_plugin_catalog(man, cat(["0.2.5", "0.3.0"]))), "In-memory test failed: wrong order not detected")
    check(any("[catalog:duplicate]" in v for v in check_plugin_catalog(man, cat(["0.3.0", "0.3.0"]))), "In-memory test failed: duplicate not detected")

    if str(Path(__file__).resolve().parent) not in sys.path:
        sys.path.insert(0, str(Path(__file__).resolve().parent))
    import medir_uso_bots  # noqa: E402  (mismo directorio; import local por diseno)

    checks += medir_uso_bots.ejecutar_pruebas()

    # Plantillas: la linea de config del repo base no puede desaparecer ni perder sus marcas.
    plantillas_ok = {
        r: ancla + " " + " ".join(marcas) for r, _c, ancla, marcas in ELEMENTOS_CONFIG_BASE
    }
    check(not check_config_base_plantillas(plantillas_ok), "In-memory test failed: config_base template lines rejected")
    for ruta_c, clave_c, ancla_c, marcas_c in ELEMENTOS_CONFIG_BASE:
        check(
            any(f"[config_base:{clave_c}]" in v for v in check_config_base_plantillas({**plantillas_ok, ruta_c: "sin linea"})),
            f"In-memory test failed: config_base line {clave_c} can disappear unnoticed",
        )
        check(
            any(f"[config_base:{clave_c}]" in v for v in check_config_base_plantillas({k: v for k, v in plantillas_ok.items() if k != ruta_c})),
            f"In-memory test failed: config_base file {clave_c} can disappear unnoticed",
        )
        for marca_c in marcas_c:
            check(
                any(f"[config_base:{clave_c}]" in v for v in check_config_base_plantillas({**plantillas_ok, ruta_c: plantillas_ok[ruta_c].replace(marca_c, "")})),
                f"In-memory test failed: config_base line {clave_c} accepted without {marca_c}",
            )

    # Comprobacion del repo base: lectura delegada en git, cada caso por su funcionalidad o atributo de calidad.
    with _EntornoGitAislado() as aislado:
        raiz_p = Path(os.path.realpath(aislado)) / "pruebas-config"
        raiz_p.mkdir()
        fuera = raiz_p / "fuera"
        zona_temporal = raiz_p / "zona-temporal"
        arbol_en_zona = zona_temporal / "arbol"
        vivo_dir = fuera / "arbol-vivo"
        for d_ in (fuera, zona_temporal, arbol_en_zona, vivo_dir):
            d_.mkdir(parents=True, exist_ok=True)
        roots = [str(zona_temporal)]
        neutro_t = tempfile.mkdtemp(prefix="kaizen-neutro-", dir=str(raiz_p))

        def _git_out(*args: str) -> "subprocess.CompletedProcess[bytes]":
            return subprocess.run(["git", *args], cwd=neutro_t, env=entorno_git_aislado(neutro_t), stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=False)

        def _base(nombre: str, config: Optional[Union[str, bytes]]) -> Path:
            repo_b = fuera / nombre
            (repo_b / ".git").mkdir(parents=True)
            if config is not None:
                datos = config if isinstance(config, bytes) else config.encode("utf-8")
                (repo_b / ".git" / "config").write_bytes(datos)
            return repo_b

        def _fallas(repo_f: Path) -> str:
            return " ".join(check_repo_config(repo_f, roots))

        def _git_ve(archivo: Path) -> List[str]:
            proc = _git_out("config", "--file", str(archivo), "--includes", "--get-all", "core.worktree")
            return [l for l in proc.stdout.decode("utf-8").split("\n") if l != ""] if proc.returncode == 0 else []

        malo = f"[core]\n\tworktree = {arbol_en_zona}\n"
        check(_git_out("--version").returncode == 0, "In-memory test failed: git is required by the base config check")
        # Aislamiento de las pruebas: el entorno no hereda GIT_* ni toca la config del repo base.
        check(not any(k.startswith("GIT_") and k not in entorno_git_aislado(neutro_t) for k in os.environ), "In-memory test failed: a GIT_* variable leaked into the isolated test environment")
        check(entorno_git_aislado(neutro_t)["GIT_CONFIG_GLOBAL"] == os.devnull and entorno_git_aislado(neutro_t)["GIT_CONFIG_NOSYSTEM"] == "1", "In-memory test failed: isolated git environment does not ignore global and system config")
        # Independencia de git en el estado roto: desde un cwd neutro git lee la config de un repo con core.worktree roto.
        roto = _base("estado-roto", f"[core]\n\tworktree = {fuera / 'arbol-borrado'}\n")
        en_roto = subprocess.run(["git", "status"], cwd=str(roto), env=entorno_git_aislado(neutro_t), stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=False)
        check(en_roto.returncode != 0, "In-memory test failed: the broken-repo fixture is not actually broken for git")
        check(_git_ve(roto / ".git" / "config") == [str(fuera / "arbol-borrado")], "In-memory test failed: git cannot read the config of a broken repo from a neutral cwd")
        check("core_worktree_inexistente" in _fallas(roto), "In-memory test failed: the broken repo state blocked the base config check")

        check(check_repo_config(_base("sano", "[core]\n\tbare = false\n"), roots) == [], "In-memory test failed: a healthy base config rejected")
        check(check_repo_config(_base("vacio", "[core]\n\tworktree =\n"), roots) == [], "In-memory test failed: an empty core.worktree rejected")
        check(check_repo_config(_base("vivo", f"[core]\n\tworktree = {vivo_dir}\n"), roots) == [], "In-memory test failed: a live core.worktree outside temporary roots rejected")
        check("core_worktree_temporal" in _fallas(_base("temporal", malo)), "In-memory test failed: core.worktree inside a temporary root not detected")
        check("core_worktree_temporal" not in " ".join(check_repo_config(_base("hermano", f"[core]\n\tworktree = {vivo_dir}\n"), [str(fuera / "arbol")])), "In-memory test failed: sibling path treated as inside a temporary root")
        # Rutas relativas (semantica de git y raiz del repo) y enlaces simbolicos.
        rel_git = os.path.relpath(arbol_en_zona, fuera / "rel-git" / ".git")
        check("core_worktree_temporal" in _fallas(_base("rel-git", f"[core]\n\tworktree = {rel_git}\n")), "In-memory test failed: relative core.worktree to a temporary tree (git semantics) not detected")
        rel_raiz = os.path.relpath(arbol_en_zona, fuera / "rel-raiz")
        check("core_worktree_temporal" in _fallas(_base("rel-raiz", f"[core]\n\tworktree = {rel_raiz}\n")), "In-memory test failed: relative core.worktree to a temporary tree (repo root) not detected")
        rel_vivo = os.path.relpath(vivo_dir, fuera / "rel-vivo" / ".git")
        check(check_repo_config(_base("rel-vivo", f"[core]\n\tworktree = {rel_vivo}\n"), roots) == [], "In-memory test failed: a relative core.worktree to a live tree outside temporary roots rejected")
        enlace = fuera / "enlace-a-temporal"
        try:
            os.symlink(arbol_en_zona, enlace)
            enlace_posible = True
        except (OSError, NotImplementedError):
            enlace_posible = False
        if enlace_posible:
            check("core_worktree_temporal" in _fallas(_base("por-enlace", f"[core]\n\tworktree = {enlace}\n")), "In-memory test failed: core.worktree through a symlink to a temporary tree not detected")
            raiz_enlazada = fuera / "raiz-enlazada"
            os.symlink(zona_temporal, raiz_enlazada)
            check("core_worktree_temporal" in " ".join(check_repo_config(_base("raiz-por-enlace", malo), [str(raiz_enlazada)])), "In-memory test failed: a temporary root given as a symlink not canonicalized")
        # Sintaxis de git: cada variante debe dar el mismo resultado que `git config --file` (sin parser propio).
        variantes = {
            "comentario-con-barra": ("[core]\n# comentario terminado en barra \\\nworktree=" + str(fuera / "no-existe-a") + "\n", "core_worktree_inexistente"),
            "bom-inicial": (b"\xef\xbb\xbf[core]\n\tworktree = " + str(fuera / "no-existe-b").encode() + b"\n", "core_worktree_inexistente"),
            "seccion-y-clave-en-mayusculas": ("[CORE]\n\tWorkTree = " + str(fuera / "no-existe-c") + "\n", "core_worktree_inexistente"),
            "valor-con-comillas-y-espacio-final": ("[core]\n\tworktree = \"" + str(vivo_dir) + " \"\n", "core_worktree_inexistente"),
            "valor-con-comentario-final": ("[core]\n\tworktree = " + str(fuera / "no-existe-d") + " # nota\n", "core_worktree_inexistente"),
            "valor-con-continuacion": ("[core]\n\tworktree = " + str(fuera / "no-existe-") + "\\\ne\n", "core_worktree_inexistente"),
            "valor-repetido-y-tapado": ("[core]\n\tworktree = " + str(arbol_en_zona) + "\n\tworktree = " + str(vivo_dir) + "\n", "core_worktree_temporal"),
            "seccion-en-la-misma-linea": ("[core] worktree = " + str(fuera / "no-existe-f") + "\n", "core_worktree_inexistente"),
        }
        for nombre_v, (contenido_v, esperado_v) in variantes.items():
            repo_v = _base("var-" + nombre_v, contenido_v)
            valores_git = _git_ve(repo_v / ".git" / "config")
            check(len(valores_git) >= 1, f"In-memory test failed: git does not read core.worktree in the variant {nombre_v}")
            check(esperado_v in _fallas(repo_v), f"In-memory test failed: the variant {nombre_v} read by git is not flagged like git reads it")
        # El valor con comillas y espacio final se evalua tal cual (no se recorta a una ruta existente).
        existente_con_espacio = fuera / "arbol-con-espacio "
        try:
            existente_con_espacio.mkdir()
            espacio_posible = existente_con_espacio.is_dir()
        except OSError:
            espacio_posible = False
        if espacio_posible:
            repo_e = _base("valor-con-espacio-final-existente", "[core]\n\tworktree = \"" + str(existente_con_espacio) + "\"\n")
            check(check_repo_config(repo_e, roots) == [], "In-memory test failed: a trailing-space value was evaluated after trimming instead of as git returns it")
        # Una clave sin valor y una sintaxis invalida son fallos explicitos.
        check("core_worktree_sin_valor" in _fallas(_base("clave-sin-valor", "[core]\n\tworktree\n")), "In-memory test failed: core.worktree without a value passed")
        check("git_config_falla" in _fallas(_base("sintaxis-invalida", "[core\nbasura")), "In-memory test failed: an invalid config syntax passed silently")
        # Inclusiones: include.path, includeIf, relativas, anidadas, ilegibles, ciclos y profundidad.
        (fuera / "inc-malo.cfg").write_text(malo, encoding="utf-8")
        check("core_worktree_temporal" in _fallas(_base("con-include", f"[include]\n\tpath = {fuera / 'inc-malo.cfg'}\n")), "In-memory test failed: core.worktree brought by include.path not detected")
        check("core_worktree_temporal" in _fallas(_base("con-includeif", f"[includeIf \"gitdir:{fuera}/\"]\n\tpath = {fuera / 'inc-malo.cfg'}\n")), "In-memory test failed: core.worktree brought by includeIf not detected")
        check("core_worktree_temporal" in _fallas(_base("include-relativo", "[include]\n\tpath = ../../inc-malo.cfg\n")), "In-memory test failed: core.worktree brought by a relative include not detected")
        (fuera / "nivel2.cfg").write_text(f"[include]\n\tpath = {fuera / 'inc-malo.cfg'}\n", encoding="utf-8")
        check("core_worktree_temporal" in _fallas(_base("include-anidado", f"[include]\n\tpath = {fuera / 'nivel2.cfg'}\n")), "In-memory test failed: core.worktree brought by a nested include not detected")
        check("inclusion_ilegible" in _fallas(_base("include-faltante", f"[include]\n\tpath = {fuera / 'no-existe.cfg'}\n")), "In-memory test failed: a missing include passed silently")
        (fuera / "binario.cfg").write_bytes(b"\xff\xfe\x00\x80")
        check("git_config_falla" in _fallas(_base("include-ilegible", f"[include]\n\tpath = {fuera / 'binario.cfg'}\n")), "In-memory test failed: an unreadable include passed silently")
        (fuera / "ciclo-a.cfg").write_text(f"[include]\n\tpath = {fuera / 'ciclo-b.cfg'}\n", encoding="utf-8")
        (fuera / "ciclo-b.cfg").write_text(f"[include]\n\tpath = {fuera / 'ciclo-a.cfg'}\n", encoding="utf-8")
        check("inclusion_ciclo" in _fallas(_base("include-ciclo", f"[include]\n\tpath = {fuera / 'ciclo-a.cfg'}\n")), "In-memory test failed: an include cycle passed silently")
        for n in range(PROFUNDIDAD_MAX_INCLUSIONES + 3):
            (fuera / f"cadena-{n}.cfg").write_text(f"[include]\n\tpath = {fuera / f'cadena-{n + 1}.cfg'}\n", encoding="utf-8")
        check("inclusion_profunda" in _fallas(_base("include-profundo", f"[include]\n\tpath = {fuera / 'cadena-0.cfg'}\n")), "In-memory test failed: an include chain beyond the depth limit passed silently")
        (fuera / "inc-sano.cfg").write_text("[user]\n\tname = x\n", encoding="utf-8")
        check(check_repo_config(_base("include-sano", f"[include]\n\tpath = {fuera / 'inc-sano.cfg'}\n"), roots) == [], "In-memory test failed: a healthy include rejected")
        # config.worktree y worktree enlazado (.git como archivo).
        cw = _base("config-worktree", "[core]\n\tbare = false\n")
        (cw / ".git" / "config.worktree").write_text(malo, encoding="utf-8")
        check("core_worktree_temporal" in _fallas(cw), "In-memory test failed: core.worktree in config.worktree not detected")
        (fuera / "comun" / "worktrees" / "e").mkdir(parents=True)
        (fuera / "comun" / "config").write_text(f"[core]\n\tworktree = {fuera / 'arbol-borrado'}\n", encoding="utf-8")
        (fuera / "comun" / "worktrees" / "e" / "commondir").write_text("../..\n", encoding="utf-8")
        enlazado = fuera / "enlazado"
        enlazado.mkdir()
        (enlazado / ".git").write_text(f"gitdir: {fuera / 'comun' / 'worktrees' / 'e'}\n", encoding="utf-8")
        check("core_worktree_inexistente" in _fallas(enlazado), "In-memory test failed: core.worktree of a linked worktree common dir not checked")
        (fuera / "comun" / "worktrees" / "e" / "config.worktree").write_text(malo, encoding="utf-8")
        check("core_worktree_temporal" in _fallas(enlazado), "In-memory test failed: config.worktree of a linked worktree not checked")
        # Sin config, sin .git y ruta inexistente: fallo explicito, nunca PASS.
        check("repo_config:git" in _fallas(_base("sin-config", None)), "In-memory test failed: a repository without config passed")
        check("repo_config:git" in _fallas(vivo_dir), "In-memory test failed: a non-git directory passed")
        check("repo_config:ruta" in _fallas(fuera / "no-existe"), "In-memory test failed: a missing path passed")
        (fuera / "git-roto").mkdir()
        (fuera / "git-roto" / ".git").write_text("basura\n", encoding="utf-8")
        check("repo_config:git" in _fallas(fuera / "git-roto"), "In-memory test failed: a .git file without gitdir passed")
        # Sin git disponible la comprobacion falla explicitamente.
        previo_path = os.environ.get("PATH", "")
        os.environ["PATH"] = str(raiz_p / "sin-binarios")
        try:
            check("git_no_disponible" in _fallas(_base("sin-git", "[core]\n\tbare = false\n")), "In-memory test failed: a missing git binary passed silently")
        finally:
            os.environ["PATH"] = previo_path
        # El directorio neutro propio se borra al terminar la comprobacion.
        antes_n = set(os.listdir(tempfile.gettempdir()))
        check_repo_config(_base("limpieza-neutro", "[core]\n\tbare = false\n"), roots)
        check(not [n for n in set(os.listdir(tempfile.gettempdir())) - antes_n if n.startswith("kaizen-cfg-")], "In-memory test failed: the neutral working directory was left behind")

    # Regla de FLUJO: cada linea exige sus clausulas enteras y rechaza texto ajeno de cualquier tipo.
    flujo_regla = "\n".join("- " + _linea_exacta_de_regla(a, c) for _k, a, c in ELEMENTOS_REGLA_CONFIG_BASE)
    check(check_regla_config_base(flujo_regla) == [], "In-memory test failed: the base config rule rejected")
    check(any("regla_config_base" in v for v in check_regla_config_base("")), "In-memory test failed: a missing base config rule passed")
    relajaciones = ("y no falla si", "no se exige", "puede", "es opcional", "si se desea", "basta con", "se puede omitir", "no es obligatorio")
    for clave_r, ancla_r, clausulas_r in ELEMENTOS_REGLA_CONFIG_BASE:
        check(
            any(f"[config_base_regla:{clave_r}]" in v for v in check_regla_config_base(flujo_regla.replace(ancla_r, "**Otra cosa:**"))),
            f"In-memory test failed: rule part {clave_r} can lose its line unnoticed",
        )
        for k_r, clausula_r in enumerate(clausulas_r):
            sin_clausula = flujo_regla.replace(" " + clausula_r, "", 1)
            check(any(f"[config_base_regla:{clave_r}]" in v for v in check_regla_config_base(sin_clausula)), f"In-memory test failed: rule part {clave_r} accepted without a full clause")
            palabras_r = clausula_r.split(" ")
            recortada = flujo_regla.replace(clausula_r, " ".join(palabras_r[:-2]) + " " + palabras_r[-1], 1)
            check(any(f"[config_base_regla:{clave_r}]" in v for v in check_regla_config_base(recortada)), f"In-memory test failed: rule part {clave_r} accepted with a truncated clause")
            for relaj_r in relajaciones:
                for variante_r in (f"{relaj_r} {clausula_r}", f"{clausula_r} {relaj_r}", clausula_r.replace(" ", f" {relaj_r} ", 1)):
                    check(
                        any(f"[config_base_regla:{clave_r}]" in v for v in check_regla_config_base(flujo_regla.replace(clausula_r, variante_r, 1))),
                        f"In-memory test failed: rule part {clave_r} accepted the relaxation {relaj_r!r}",
                    )
    mutaciones_regla = {
        "prohibicion_fijar_arbol": ("**Nunca** se fija", "Se fija"),
        "precheck_postcheck_vacio": ("debe salir **vac\u00edo**", "puede salir con valor"),
        "comando_simple_sin_sustituciones": ("**sin sustituciones ni encadenados**", "con sustituciones y encadenados"),
        "comprobacion_determinista": ("o si `git` no puede leer alguna configuraci\u00f3n", "aunque `git` no pueda leer alguna configuraci\u00f3n"),
    }
    for clave_m, (origen_m, destino_m) in mutaciones_regla.items():
        check(origen_m in flujo_regla, f"In-memory test failed: mutation source for {clave_m} not present in the rule")
        check(
            any(f"[config_base_regla:{clave_m}]" in v for v in check_regla_config_base(flujo_regla.replace(origen_m, destino_m))),
            f"In-memory test failed: inverting the meaning of rule part {clave_m} passed",
        )
    check(
        validar_modos(["--check-repo-config", "x", "--test"]) is not None and validar_modos(["--check-repo-config", "x"]) is None,
        "In-memory test failed: --check-repo-config mode exclusivity",
    )
    check(ruta_repo_config_desde_argv(["--check-repo-config", "r"]) == "r" and ruta_repo_config_desde_argv([]) is None, "In-memory test failed: --check-repo-config not parsed from argv")

    return checks


def cargar_modulo_evidencia():
    """Carga el verificador complementario de evidencia de entrega."""
    dir_scripts = str(Path(__file__).resolve().parent)
    if dir_scripts not in sys.path:
        sys.path.insert(0, dir_scripts)
    import check_evidencia  # noqa: E402  (import local por diseno)

    return check_evidencia


def ruta_evidencia_desde_argv(argv: List[str]) -> Optional[str]:
    """Extrae la ruta de `--evidencia <ruta>` si el flag esta presente."""
    for indice, arg in enumerate(argv):
        if arg == "--evidencia":
            if indice + 1 >= len(argv):
                raise ValueError("--evidencia requiere una ruta de fichero")
            return argv[indice + 1]
    return None


def ruta_texto_desde_argv(argv: List[str]) -> Optional[str]:
    """Extrae la ruta de `--check-text <ruta>` si el flag esta presente."""
    for indice, arg in enumerate(argv):
        if arg == "--check-text":
            if indice + 1 >= len(argv):
                raise ValueError("--check-text requiere una ruta de fichero")
            return argv[indice + 1]
    return None


def ruta_workflow_desde_argv(argv: List[str]) -> Optional[str]:
    """Extrae la ruta de `--check-workflow <ruta>` si el flag esta presente."""
    for indice, arg in enumerate(argv):
        if arg == "--check-workflow":
            if indice + 1 >= len(argv):
                raise ValueError("--check-workflow requiere una ruta de fichero")
            return argv[indice + 1]
    return None


def ruta_repo_config_desde_argv(argv: List[str]) -> Optional[str]:
    """Extrae la ruta de `--check-repo-config <ruta>` si el flag esta presente."""
    for indice, arg in enumerate(argv):
        if arg == "--check-repo-config":
            if indice + 1 >= len(argv):
                raise ValueError("--check-repo-config requiere la ruta del checkout base")
            return argv[indice + 1]
    return None


def refs_ff_desde_argv(argv: List[str]) -> Optional[Tuple[str, str]]:
    """Extrae `<base> <head>` de `--check-ff <base> <head>` si esta presente."""
    for indice, arg in enumerate(argv):
        if arg == "--check-ff":
            if indice + 2 >= len(argv):
                raise ValueError("--check-ff requiere <base-ref> <head-ref>")
            return argv[indice + 1], argv[indice + 2]
    return None


def wip_desde_argv(argv: List[str]) -> Optional[Tuple[int, bool]]:
    """Extrae `(abiertos, excepcion)` de `--check-wip <abiertos> [--excepcion]`; repetirlo falla."""
    if argv.count("--check-wip") > 1:
        raise ValueError("--check-wip no puede repetirse")
    for indice, arg in enumerate(argv):
        if arg == "--check-wip":
            if indice + 1 >= len(argv):
                raise ValueError("--check-wip requiere <abiertos>")
            try:
                abiertos = int(argv[indice + 1])
            except ValueError:
                raise ValueError("--check-wip requiere un entero: <abiertos>") from None
            return abiertos, "--excepcion" in argv
    return None


def repo_desde_argv(argv: List[str]) -> Optional[str]:
    """Extrae la ruta de `--repo <ruta>` si el flag esta presente."""
    for indice, arg in enumerate(argv):
        if arg == "--repo":
            if indice + 1 >= len(argv):
                raise ValueError("--repo requiere una ruta de repositorio")
            return argv[indice + 1]
    return None


MODOS_EXCLUSIVOS = ("--test", "--check-refs", "--check-ff", "--check-text", "--check-workflow", "--check-wip", "--check-repo-config")


def validar_modos(argv: List[str]) -> Optional[str]:
    """Devuelve un mensaje de error si la combinacion de modos es invalida, o None."""
    activos = [modo for modo in MODOS_EXCLUSIVOS if modo in argv]
    if len(activos) > 1:
        return f"combinacion invalida: {' + '.join(activos)} son modos excluyentes; usa uno solo"
    if "--repo" in argv and not ({"--check-refs", "--check-ff"} & set(argv)):
        return "combinacion invalida: --repo solo se admite con --check-refs o --check-ff"
    return None


def main() -> int:
    try:
        error_modos = validar_modos(sys.argv)
        if error_modos is not None:
            raise ValueError(error_modos)
        repo_arg = repo_desde_argv(sys.argv)
        ruta_evidencia = ruta_evidencia_desde_argv(sys.argv)
        ruta_texto = ruta_texto_desde_argv(sys.argv)
        ruta_workflow = ruta_workflow_desde_argv(sys.argv)
        ruta_repo_config = ruta_repo_config_desde_argv(sys.argv)
        refs_ff = refs_ff_desde_argv(sys.argv)
        wip = wip_desde_argv(sys.argv)
    except ValueError as exc:
        print(f"FAIL: {exc}", file=sys.stderr)
        return 1

    try:
        checks = run_in_memory_tests()
        if checks <= 0:
            raise AssertionError("In-memory suite executed no checks")
        if "--test" in sys.argv:
            print(
                f"PASS: in-memory unit tests verified {checks}/{checks} checks "
                "(boundary, taggers, refs, hygiene, non-Latin letters, changelog order, text, fast-forward, workflow)."
            )
            return 0
        if wip is not None:
            abiertos, excepcion = wip
            wip_violations = check_pr_abiertos(abiertos, excepcion)
            if wip_violations:
                print(f"FAIL: check_kaizen --check-wip found {len(wip_violations)} violation(s):")
                for item in wip_violations:
                    print(f"  - {item}")
                return 1
            print(
                f"PASS: check_kaizen --check-wip: {abiertos} PR abiertos{' (excepcion declarada)' if excepcion else ''}."
            )
            return 0
        if ruta_texto is not None:
            text_violations = check_text_file(Path(ruta_texto))
            if text_violations:
                print(f"FAIL: check_kaizen --check-text found {len(text_violations)} violation(s):")
                for item in text_violations:
                    print(f"  - {item}")
                return 1
            print(f"PASS: check_kaizen --check-text verified {ruta_texto} (UTF-8/LF/no BOM, 0 boundary violations, 0 non-Latin letters).")
            return 0
        if ruta_repo_config is not None:
            config_violations = check_repo_config(Path(ruta_repo_config))
            if config_violations:
                print(f"FAIL: check_kaizen --check-repo-config found {len(config_violations)} violation(s):")
                for item in config_violations:
                    print(f"  - {item}")
                return 1
            print("PASS: check_kaizen --check-repo-config verified the base checkout (no `core.worktree` to a missing or temporary path).")
            return 0
        if ruta_workflow is not None:
            workflow_violations = check_workflow_file(Path(ruta_workflow))
            if workflow_violations:
                print(f"FAIL: check_kaizen --check-workflow found {len(workflow_violations)} violation(s):")
                for item in workflow_violations:
                    print(f"  - {item}")
                return 1
            print(f"PASS: check_kaizen --check-workflow verified {ruta_workflow} (UTF-8/LF/no BOM, trigger `on:`, jobs with `runs-on:` or `uses:`).")
            return 0
        repo_root = get_repo_root(repo_arg)
        if "--check-refs" in sys.argv:
            return check_refs(repo_root)
        if refs_ff is not None:
            base_ref, head_ref = refs_ff
            ff_violations = check_fast_forward(repo_root, base_ref, head_ref)
            if ff_violations:
                print(f"FAIL: check_kaizen --check-ff found {len(ff_violations)} violation(s):")
                for item in ff_violations:
                    print(f"  - {item}")
                print(f"Repositorio comprobado: {repo_root}")
                return 1
            print(
                f"PASS: check_kaizen --check-ff verified strict fast-forward, linear history "
                f"and public boundary for {base_ref}..{head_ref} in {repo_root}."
            )
            return 0
        tracked_files = list_tracked_files(repo_root)
    except Exception as exc:
        print(f"FAIL: {exc}", file=sys.stderr)
        return 1

    violations: List[str] = []
    decoded_files: Dict[str, str] = {}

    # (a) UTF-8 validity and zero CR bytes across all git ls-files entries.
    for rel_path in tracked_files:
        full_path = repo_root / rel_path
        if not full_path.is_file():
            violations.append(f"[file:missing] {rel_path} is tracked but missing on disk")
            continue

        raw_bytes = full_path.read_bytes()
        if b"\r" in raw_bytes:
            violations.append(f"[hygiene:crlf] {rel_path} contains CR (\\r) bytes")
        violations.extend(scan_bom(rel_path, raw_bytes))
        try:
            decoded_files[rel_path] = raw_bytes.decode("utf-8")
        except UnicodeDecodeError as exc:
            violations.append(f"[hygiene:utf8] {rel_path} is not valid UTF-8: {exc}")

    # (b) CONSTITUCION.md present and <= 100 lines.
    const_lines = 0
    if "CONSTITUCION.md" not in decoded_files:
        violations.append("[constitution:missing] CONSTITUCION.md is not tracked in git ls-files")
    else:
        const_lines = len(decoded_files["CONSTITUCION.md"].splitlines())
        if const_lines > MAX_CONSTITUTION_LINES:
            violations.append(
                f"[constitution:length] CONSTITUCION.md has {const_lines} lines "
                f"(max {MAX_CONSTITUTION_LINES})"
            )

    # (c) plantillas/veredicto.md exact Canonical Line on line 1 and blank line 2.
    verdict_path = "plantillas/veredicto.md"
    if verdict_path not in decoded_files:
        violations.append(f"[verdict:missing] {verdict_path} is not tracked in git ls-files")
    else:
        verdict_lines = decoded_files[verdict_path].splitlines()
        if not verdict_lines or verdict_lines[0] != CANONICAL_VERDICT_LINE:
            actual = verdict_lines[0] if verdict_lines else "<empty>"
            violations.append(
                f"[verdict:line1] {verdict_path}:1 expected {CANONICAL_VERDICT_LINE!r}, "
                f"got {actual!r}"
            )
        if len(verdict_lines) < 2 or verdict_lines[1] != "":
            actual_l2 = verdict_lines[1] if len(verdict_lines) >= 2 else "<missing>"
            violations.append(
                f"[verdict:line2] {verdict_path}:2 must be blank by default, got {actual_l2!r}"
            )

    # (d) Public repository boundary on tracked files, history with patches and annotated tags.
    for rel_path, text in decoded_files.items():
        violations.extend(scan_boundary_text(rel_path, text))
        violations.extend(scan_non_latin_letters(rel_path, text))

    if "CHANGELOG.md" in decoded_files:
        violations.extend(check_changelog_order(decoded_files["CHANGELOG.md"]))
        if "README.md" in decoded_files:
            note_names = [
                rel.split("/", 1)[1] for rel in decoded_files if rel.startswith("release-notes/")
            ]
            violations.extend(
                check_manual_version(decoded_files["CHANGELOG.md"], decoded_files["README.md"], note_names)
            )

    if "FLUJO-Y-COMPUERTAS.md" in decoded_files:
        violations.extend(check_reglas_temporales(decoded_files["FLUJO-Y-COMPUERTAS.md"]))

    if "FLUJO-Y-COMPUERTAS.md" in decoded_files:
        violations.extend(check_uso_mcp(decoded_files))
        violations.extend(check_config_base_plantillas(decoded_files))
        violations.extend(check_regla_config_base(decoded_files["FLUJO-Y-COMPUERTAS.md"]))

    git_log_raw = run_git(repo_root, ["log", "--format=%H%n%an <%ae>%n%cn <%ce>%n%B"])
    try:
        git_log_text = git_log_raw.decode("utf-8")
    except UnicodeDecodeError as exc:
        violations.append(f"[gitlog:utf8] git log output is not valid UTF-8: {exc}")
        git_log_text = git_log_raw.decode("utf-8", errors="replace")
    violations.extend(scan_boundary_text("git-log", git_log_text))

    git_patches_raw = run_git(repo_root, ["log", "-p", "--full-history"])
    try:
        git_patches_text = git_patches_raw.decode("utf-8")
    except UnicodeDecodeError as exc:
        violations.append(f"[gitlog:utf8] git log -p output is not valid UTF-8: {exc}")
        git_patches_text = git_patches_raw.decode("utf-8", errors="replace")
    violations.extend(scan_boundary_text("git-log-patches", git_patches_text))

    tags = read_tags(repo_root)
    violations.extend(scan_taggers(tags))

    # (e) Relative Markdown links across all tracked .md files.
    total_links = 0
    md_files = 0
    for rel_path, text in decoded_files.items():
        if rel_path.endswith(".md"):
            md_files += 1
            count, link_violations = check_markdown_links(repo_root, rel_path, text)
            total_links += count
            violations.extend(link_violations)

    # (e2) La version del plugin debe tener su release en el catalogo.
    if "plugin/kaizen-method/orca-plugin.json" in decoded_files and "orca-catalog.json" in decoded_files:
        violations.extend(
            check_plugin_catalog(
                decoded_files["plugin/kaizen-method/orca-plugin.json"],
                decoded_files["orca-catalog.json"],
            )
        )

    # (f) Evidencia de entrega (opcional): la semántica por defecto no cambia.
    evidencia_validada = False
    if ruta_evidencia is not None:
        try:
            modulo_evidencia = cargar_modulo_evidencia()
        except Exception as exc:
            violations.append(
                f"[evidencia:modulo] no se pudo cargar scripts/check_evidencia.py: {exc}"
            )
        else:
            try:
                evidencia_violations, evidencia_doc = modulo_evidencia.validar_archivo(
                    Path(ruta_evidencia)
                )
            except Exception as exc:
                violations.append(
                    f"[evidencia:error] no se pudo validar {ruta_evidencia}: {exc}"
                )
            else:
                violations.extend(evidencia_violations)
                evidencia_validada = not evidencia_violations
                if evidencia_validada and isinstance(evidencia_doc, dict):
                    print(
                        "PASS: check_evidencia verifico la evidencia de entrega "
                        f"{ruta_evidencia} (head={evidencia_doc.get('head')})."
                    )

    if violations:
        print(f"FAIL: check_kaizen found {len(violations)} violation(s):")
        for item in violations:
            print(f"  - {item}")
        return 1

    print(
        "PASS: check_kaizen verified "
        f"{len(tracked_files)} tracked files (UTF-8/LF/no BOM), "
        f"CONSTITUCION.md ({const_lines}/{MAX_CONSTITUTION_LINES} lines), "
        f"{verdict_path} (canonical line 1 + blank line 2), "
        f"public boundary (files + git log + taggers: 0 violations), "
        f"0 non-Latin letters, CHANGELOG.md order, manual version (CHANGELOG/README/release note), "
        f"and {total_links} relative Markdown links across {md_files} .md files."
        + (" Evidencia de entrega verificada." if evidencia_validada else "")
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
