"""Public-data checks (design 3.5, 14.1.6): `verify_public(snapshot_dir)` returns the D-09 violations of a snapshot directory.

An empty list means clean. The check never raises on a broken snapshot: a missing file, bad JSON or a row that is not an
object each become a violation. A violation message names a code, a file, a row id and a field, and NEVER a value from the
row (a value could be exactly the thing that must not be shipped).

A message never repeats a row or manifest value. It names a code, a file, a row (the id only when it has the contract shape, else
`line N` of the file) and a field name from the contract, nothing else. The one thing printed from the folder is the relative path
of a file the manifest does not name, and only when that name is plain.

Codes: `manifest`, `manifest.sha256`, `files`, `files.unlisted`, `schema` (a row breaks the snapshot contract, which also catches an extra
Person key or a display outside the fictional vocabulary), `person.rels`, `person.kind`, `person.display` (display does not match the kind), `person.reach` (a reach id on the wrong kind or on
more than one row), `person.not_ranked` (a flag with no reach id, or more than 100 companies in the snapshot and no flag), `ch.identifier` (a UK register key shape, or
a key name that names one, in a row), `entity.named_without_number`,
`entity.officer_rels`, `string.forbidden`, `integrity` (an endpoint does not exist), `counts_mode`, `invented.numbers` (an invented snapshot with a company number, or a UK entity registration number, that does not start with ZZ),
`files.symlink` (a snapshot folder or file is a link that points outside).

`strict=True` (the default) also checks the file hashes against the manifest. `strict=False` skips those hashes (a build in
progress), nothing else.

Command: `ubograph verify-public <snapshot_dir> [--no-strict]`. Exit 0 clean, 1 violations or unreadable, 2 usage.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import sys
import unicodedata
from pathlib import Path
from typing import Any, Callable, Iterator

from . import snapshot as sn
from .vocab.registers import is_real_number

_NODE_FILES = (("Company", "nodes"), ("Entity", "nodes"), ("Person", "nodes"))
_REL_FILES = (("CONTROLS", "rels"), ("MAYBE_SAME", "rels"), ("OFFICER_OF", "rels"))
_PERSON_LINKS = ("CONTROLS", "OFFICER_OF")

# `/officers/{id}/appointments` is the per-person list in the UK register API: a cross-company person key (14.1.1).
# A PSC identifier may also appear in `/persons-with-significant-control/{id}/notifications`; both path forms are refused in fixture rows.
_PATH_PIECES = ("/officers/", "/appointments", "/persons-with-significant-control/")
_WORDS = ("appointments", "notifications")
# Ordinary names can contain "appointments", so in a name only path forms are refused, not the bare words.
_NAME_FIELDS = {("Company", "name"), ("Entity", "name")}
# A register identifier-shaped token (snapshot.looks_like_ch_key: a run of 27 or more of [A-Za-z0-9_-] holding a capital
# letter or an underscore, or a hyphen-separated part that mixes letters and digits, whatever sits next to it, so "psc-<key>" and "<key>_x" are caught). Four free-text fields get their
# own rule, because a name or registration number can be long and plain: a company or entity NAME is scanned run by run inside each token (_name_has_key), and an
# Entity.reg_number is refused when it holds a run of 27 or more characters of two or more kinds (_reg_number_has_key). Company.number is
# scanned like any other value (a company number is at most 8 characters in practice, and c:<number> is the row id, which is scanned).
_KEY_CHARS = re.compile(r"[A-Za-z0-9_-]{27,}")
_REG_NUMBER_FIELD = ("Entity", "reg_number")
# After a row has had its own checks (contract, forbidden strings, UK register shapes), verify_public keeps only the fields the
# cross-row checks read later: ids and numbers, relationship ends, and the Person and Entity fields of the person and entity rules.
# A snapshot of N rows then costs N small dicts, not N full rows (S1-harden2; demo snapshot peak 24 MB -> see the report).
_KEEP: dict[str, tuple[str, ...]] = {
    "Company": ("id", "number"),
    "Entity": ("id", "name", "reg_number", "country_class", "source"),
    "Person": ("id", "kind", "display", "reach", "not_ranked"),
    "CONTROLS": ("id", "src", "dst"),
    "MAYBE_SAME": ("id", "src", "dst"),
    "OFFICER_OF": ("id", "src", "dst"),
}


class _KeptRow(dict):
    """A row cut down to its label's _KEEP fields. A read of any other key raises KeyError (item, get and `in`), so a cross-row check added
    later that reads a dropped field fails loudly instead of getting None and passing without checking anything. One subclass per label
    holds the allowed names. `__slots__ = ()` here and in each subclass gives a row no instance dict, so it costs what a plain dict costs
    (a subclass without slots carries a dict and a weakref slot, about 16 bytes a row more)."""
    __slots__ = ()
    _allowed: frozenset = frozenset()

    def _guard(self, key: Any) -> None:
        if key not in self._allowed:
            raise KeyError("a field outside _KEEP was read after the row pass; add it to privacy._KEEP")

    def __getitem__(self, key: Any) -> Any:
        self._guard(key)
        return super().__getitem__(key)

    def get(self, key: Any, default: Any = None) -> Any:
        self._guard(key)
        return super().get(key, default)

    def __contains__(self, key: Any) -> bool:
        self._guard(key)
        return super().__contains__(key)


_KEPT_CLASSES = {label: type("Kept" + label, (_KeptRow,), {"__slots__": (), "_allowed": frozenset(keep)}) for label, keep in _KEEP.items()}


def _kept(label: str, row: dict) -> dict:
    """`row` cut down to _KEEP[label], as a row that refuses reads outside it."""
    return _KEPT_CLASSES[label]((k, row[k]) for k in _KEEP[label] if k in row)


def _name_has_key(text: str) -> bool:
    """True when a company or entity name holds a run of 27 or more key characters (found anywhere in a token, so after "/", ":", "." or
    "=" too) that has a digit or an underscore and a lower-case letter directly before a capital, a digit or an underscore (or a digit or
    underscore directly before a lower-case letter): random base64 text. Words joined by hyphens ("24-Hour-Plumbing-And-Heating-Services")
    put a hyphen at every case change and never touch a lower-case letter to a capital or a digit."""
    for m in _KEY_CHARS.finditer(text):
        run = m.group()
        if re.search(r"[0-9_]", run) and re.search(r"[a-z][A-Z0-9_]|[0-9_][a-z]", run):
            return True
    return False


def _reg_number_has_key(text: str) -> bool:
    """True when a registration number holds a run of 27 or more key characters of two or more kinds (lower case, capital, digit, hyphen
    or underscore). A corporate registration number is never 27 mixed characters; "AAAA..." or "1111..." alone is not read as a key."""
    for m in _KEY_CHARS.finditer(text):
        kinds = sum(bool(re.search(pat, m.group())) for pat in (r"[a-z]", r"[A-Z]", r"[0-9]", r"[_-]"))
        if kinds >= 2:
            return True
    return False


def _text_has_key(kind: str, key: Any, text: str) -> bool:
    if (kind, key) in _NAME_FIELDS:
        return _name_has_key(text)
    if (kind, key) == _REG_NUMBER_FIELD:
        return _reg_number_has_key(text)
    return sn.looks_like_ch_key(text)


# A key NAME that names a UK register identifier (officer id, psc id, appointments, notifications, links). Never a legitimate field.
_CH_KEY_NAME = re.compile(r"officer[-_]?id|appointment|psc[-_]?id|notification|significant[-_]?control|(?:^|[^a-z])ch[-_]?(?:id|key)|^links?$|[-_]link$|self_?link",
                          re.I)


def _strings(value: Any, field: str) -> Iterator[tuple[str, str]]:
    """Every string in a row value as (field name, text). Lists and objects are walked; keys are not values."""
    if isinstance(value, str):
        yield field, value
    elif isinstance(value, list):
        for item in value:
            yield from _strings(item, field)
    elif isinstance(value, dict):
        for k, item in value.items():
            yield from _strings(item, "%s.%s" % (field, k) if field else str(k))


def _forbidden(kind: str, row: dict) -> list[str]:
    """What to print for each field of one row whose text points at a person's appointments.

    Only the top-level key is ever shown, and only when it is a key the contract knows; any other key (and every nested key)
    is hidden behind a fixed phrase, because a key from the row is data like any other."""
    hits: list[str] = []
    known = _known_keys()
    for key, value in row.items():
        for _field, text in _strings(value, str(key)):
            low = text.lower()
            if (kind, key) in _NAME_FIELDS:
                bad = any(p in low for p in _PATH_PIECES)
            else:
                bad = any(w in low for w in _WORDS) or any(p in low for p in _PATH_PIECES)
            if bad:
                shown = key if isinstance(key, str) and key in known else "a field the contract does not allow"
                if shown not in hits:
                    hits.append(shown)
    return hits


def _ch_identifier(kind: str, row: dict) -> bool:
    """True when a row holds a UK register key shape in a value, or a key name (at any depth) that names a UK register identifier.
    Which one is never said: both the key and the value are data."""
    for key, value in row.items():
        if _key_names_ch(key, value):
            return True
        if any(_text_has_key(kind, key, text) for _field, text in _strings(value, str(key))):
            return True
    return False


def _key_names_ch(key: Any, value: Any) -> bool:
    if isinstance(key, str) and _CH_KEY_NAME.search(key):
        return True
    if isinstance(value, dict):
        return any(_key_names_ch(k, v) for k, v in value.items())
    if isinstance(value, list):
        return any(_key_names_ch(key, v) for v in value if isinstance(v, (dict, list)))
    return False


def _find_file(root: Path, group: str, label: str, manifest: dict | None) -> Path | None:
    """The file of one label: the manifest's path when it stays inside the folder, else the contract name. Not resolved."""
    files = manifest.get("files") if manifest is not None else None
    if isinstance(files, list):
        for f in files:
            if isinstance(f, dict) and f.get("label") == label and isinstance(f.get("path"), str) and _encodable(f["path"]):
                p = root / f["path"]
                if root.resolve() in p.resolve().parents:  # a manifest cannot point outside its own folder
                    return p
    for suffix in (".jsonl", ".jsonl.gz"):
        p = root / group / (label + suffix)
        if p.exists():
            return p
    return None


def _encodable(path: str) -> bool:
    """False for a manifest path that holds a lone surrogate the file system cannot encode (it names no real file)."""
    try:
        os.fsencode(path)
    except UnicodeError:
        return False
    return True


def _inflate_limit(entry: dict | None, label: str) -> tuple[int, str, int | None]:
    """Arguments for snapshot._inflate_capped after the blob: the limit by snapshot.py's rule min(rows * MAX_ROW_BYTES,
    HARD_MAX_FILE_BYTES), a path that is only a label (the reader's message is never shown), and the line bound.
    A manifest with no usable row count gets the hard cap and no line bound."""
    rows = entry.get("rows") if isinstance(entry, dict) else None
    if isinstance(rows, int) and not isinstance(rows, bool):
        return min(max(rows, 0) * sn.MAX_ROW_BYTES, sn.HARD_MAX_FILE_BYTES), label, max(rows, 0) + 1
    return sn.HARD_MAX_FILE_BYTES, label, None


_MAX_LINE_PROBLEMS = 20  # per file: a file of junk lines must not cost one message per line


def _read_rows(buf: bytes | bytearray, group: str, label: str,
               on_row: Callable[[int, dict], None] | None = None) -> tuple[list[tuple[int, dict]], list[str]]:
    """The (line number, row) pairs of a JSONL buffer, and a violation line for each bad line (at most _MAX_LINE_PROBLEMS).
    Walks the buffer with find(), so it never builds a list of lines. Raises UnicodeDecodeError for a line that is not UTF-8.
    With `on_row`, each row is handed to it as it is read and the returned list stays empty (no file of full rows is held)."""
    found: list[tuple[int, dict]] = []
    problems: list[str] = []
    skipped = 0
    pos, n, size = 0, 0, len(buf)
    while pos < size:
        end = buf.find(b"\n", pos)
        if end < 0:
            end = size
        n += 1
        start, pos = pos, end + 1
        if start == end:
            continue
        line = bytes(buf[start:end]).decode("utf-8")
        msg = None
        try:
            row = json.loads(line)
        except (json.JSONDecodeError, RecursionError):
            msg = "files: %s/%s line %d is not valid JSON" % (group, label, n)
        else:
            if isinstance(row, dict):
                if on_row is None:
                    found.append((n, row))
                else:
                    on_row(n, row)
            else:
                msg = "schema: %s line %d is not an object" % (label, n)
        if msg is not None:
            if len(problems) < _MAX_LINE_PROBLEMS:
                problems.append(msg)
            else:
                skipped += 1
    if skipped:
        problems.append("files: %s/%s has %d more bad lines (not listed)" % (group, label, skipped))
    return found, problems


def _unlisted(root: Path, listed: set[str]) -> list[str]:
    """Relative paths of every file or link in the folder that is neither manifest.json nor one of the files the check read."""
    found: list[str] = []
    for here, dirs, names in os.walk(root, followlinks=False):
        for name in dirs + names:
            full = Path(here) / name
            if full.is_dir() and not full.is_symlink():
                continue
            rel = full.relative_to(root).as_posix()
            if rel != "manifest.json" and rel not in listed:
                found.append(rel)
    return sorted(found)


_PLAIN_PATH = re.compile(r"[A-Za-z0-9._/-]{1,120}")  # used with fullmatch: "$" would let a trailing newline through
# Key names that may be printed because they are fixed vocabulary: every field of the contract, and the Person fields D-09 forbids.
# (nationality and country_of_residence are not here any more: they are on the allow-list, snapshot.PERSON_ALLOW_LIST, which is read below.)
_FORBIDDEN_KEYS = frozenset({"name", "date_of_birth", "dob", "birth", "address", "occupation",
                             "forename", "surname", "title", "links", "snippet", "description", "kind_of_person"})


def _known_keys() -> set[str]:
    out = set(_FORBIDDEN_KEYS)
    for spec in sn._FIELDS.values():  # noqa: SLF001 - the contract's own field names
        out.update(spec)
    out.update(sn.COUNT_KEYS)
    for optional in sn._ALWAYS_OPTIONAL.values():  # noqa: SLF001 - e.g. Company.district
        out.update(optional)
    return out


def _ref(label: str, row: Any, line: int) -> str:
    """How a message points at a row: `Label id` when the id has the contract shape, else `Label line N`."""
    rid = row.get("id") if isinstance(row, dict) else None
    if isinstance(rid, str) and sn._ID.fullmatch(rid) and not sn.looks_like_ch_key(rid):  # noqa: SLF001
        return "%s %s" % (label, rid)  # an id shaped like a UK register key is never printed
    return "%s line %d" % (label, line)


def _schema_message(label: str, ref: str, row: Any, err: Exception) -> str:
    """One `schema:` line for a row that breaks the contract. Built from the contract and the row's key names, never from a value."""
    text = str(err)
    spec = sn._FIELDS[label]  # noqa: SLF001
    allowed = set(spec) | set(sn.COUNT_KEYS) | set(sn._ALWAYS_OPTIONAL.get(label, {}))  # noqa: SLF001
    if not isinstance(row, dict):
        return "schema: %s is not an object" % ref
    if "unknown key(s)" in text:
        extra = set(row) - allowed
        shown = sorted(k for k in extra if isinstance(k, str) and k in _known_keys())
        hidden = len(extra) - len(shown)
        detail = ", ".join(shown + (["%d other" % hidden] if hidden else []))
        return "schema: %s has key(s) the contract does not allow (%s)" % (ref, detail)
    if "missing key(s)" in text:
        return "schema: %s is missing key(s) %s" % (ref, sorted(set(spec) - set(row)))
    if "counts mode needs key(s)" in text:
        return "schema: %s is missing the count keys of a counts-mode snapshot" % ref
    m = re.search(r"bad value for (\w+)\Z", text)
    if m and m.group(1) in allowed:
        return "schema: %s: bad value for %s" % (ref, m.group(1))
    if "id must be" in text:
        return "schema: %s: id must be c:<number>" % ref
    return "schema: %s is invalid" % ref


# The manifest messages of snapshot.py that are fixed text. The three that repeat a value are rewritten below, and any message
# that is not on this list is replaced, so a change in snapshot.py cannot start to echo a value here.
_MANIFEST_SAFE = (
    "manifest is not an object", "manifest kind or preset is not in the contract", "manifest name or created_at is malformed",
    "manifest builder block is malformed", "only invented snapshots with a null source are supported",
    "manifest privacy block is malformed", "manifest vector block differs from the contract",
    "manifest officers block is malformed", "manifest files block must list the six files in contract order",
    "manifest file entry is malformed", "manifest counts block is malformed", "manifest count for",
)


# Design 3.5.2 (used with fullmatch, never match + "$", which lets a trailing newline through): an invented controller reads
# "Person A", an especially protected one "Protected person", and an invented officer "<Role> A". Other fictional people may use
# the generated forename-plus-initial form or exactly "Name not shown".
_LETTERS = r"[A-Z]{1,3}"
_DISPLAY_FOR_KIND = {
    "individual": re.compile(r"(?:Person %s|[A-Z][a-z]+(?:-[A-Z][a-z]+)? [A-Z]\.)" % _LETTERS),
    "beneficial_owner": re.compile(r"(?:Person %s|[A-Z][a-z]+(?:-[A-Z][a-z]+)? [A-Z]\.)" % _LETTERS),
    "protected": re.compile(r"Protected person"),
    "officer": re.compile(r"(?:(?:Director|Secretary|Member|Manager|Officer) %s|[A-Z][a-z]+(?:-[A-Z][a-z]+)? [A-Z]\.)" % _LETTERS),
}


def _display_matches(kind: str, display: str) -> bool:
    """Whether a fictional Person display fits its kind."""
    if kind == "protected":
        return _DISPLAY_FOR_KIND["protected"].fullmatch(display) is not None
    return display == sn.NAME_NOT_SHOWN or _DISPLAY_FOR_KIND[kind].fullmatch(display) is not None


def _manifest_message(err: Exception) -> str:
    text = str(err)
    if text.startswith("manifest keys differ"):
        return "manifest: keys differ from the contract"
    if text.startswith("manifest format is"):
        return "manifest: field format is not the contract format"
    if text.startswith("manifest file path is not in the contract"):
        return "manifest: a files entry has a path that is not in the contract"
    if text.startswith("manifest count for"):
        return "manifest: a count does not match its files entry"
    if text.startswith("manifest file entry has more rows"):
        return "manifest: a files entry holds more rows than the row ceiling allows"
    if any(text.startswith(p) for p in _MANIFEST_SAFE):
        return "manifest: %s" % text
    return "manifest: invalid"


INVENTED_NUMBER_PREFIX = "ZZ"  # the company-number prefix required by every supported snapshot
# The two shapes of a UK register number: 8 digits, or 2 letters and 6 digits (SC123456, OC999999). Used with fullmatch, ASCII only.
_CH_NUMBER_SHAPE = re.compile(r"[0-9]{8}|[A-Z]{2}[0-9]{6}")


def _ch_shaped(number: Any) -> bool:
    """True when `number` is a UK register number once dressed down: full-width digits, surrounding blanks and letter case are
    folded first, so "07959424\n" or a lower-case "sc123456" cannot slip past the shape. A ZZ number never counts (invented)."""
    if not isinstance(number, str):
        return False
    plain = unicodedata.normalize("NFKC", number).strip().upper()
    return bool(_CH_NUMBER_SHAPE.fullmatch(plain)) and not plain.startswith(INVENTED_NUMBER_PREFIX)


def verify_public(snapshot_dir: str | Path, *, strict: bool = True) -> list[str]:
    """Return the list of D-09 violations found in a snapshot directory (empty list means clean)."""
    root = Path(snapshot_dir)
    problems: list[str] = []
    try:
        loaded = json.loads((root / "manifest.json").read_text(encoding="utf-8"))
    except FileNotFoundError:
        return ["manifest: no manifest.json in the folder"]
    except (OSError, UnicodeDecodeError, json.JSONDecodeError, RecursionError):  # RecursionError: nested far too deep
        return ["manifest: manifest.json cannot be read as JSON"]
    manifest: dict | None = loaded if isinstance(loaded, dict) else None
    try:
        sn._validate_manifest(loaded)  # noqa: SLF001 - the one definition of a valid manifest lives in snapshot.py
    except sn.SnapshotError as e:
        problems.append(_manifest_message(e))
    except Exception:  # noqa: BLE001 - a hostile manifest gives a violation, never a traceback
        problems.append("manifest: malformed")

    # A file of junk rows must not cost one message per row: each (code, label) lists at most _MAX_LINE_PROBLEMS messages and
    # then one line counts the rest. Per-row messages go through note(); one-off messages are appended directly.
    shown: dict[tuple[str, str], int] = {}
    hidden: dict[tuple[str, str], int] = {}

    def note(code: str, label: str, msg: str, sink: list[str] | None = None) -> None:
        key = (code, label)
        if shown.get(key, 0) < _MAX_LINE_PROBLEMS:
            shown[key] = shown.get(key, 0) + 1
            (problems if sink is None else sink).append(msg)
        else:
            hidden[key] = hidden.get(key, 0) + 1

    persons_mode = "scoped"
    if manifest is not None and isinstance(manifest.get("privacy"), dict) and manifest["privacy"].get("persons") == "counts":
        persons_mode = "counts"

    for _, text in _strings(loaded, ""):
        low = text.lower()
        if any(w in low for w in _WORDS) or any(p in low for p in _PATH_PIECES):
            problems.append("string.forbidden: manifest.json holds a string that points at a person's UK register key or appointments")
            break

    if root.is_symlink():
        problems.append("files.symlink: the snapshot folder is a link; pass the folder's real path")
    root_real = root.resolve()
    if root_real not in (root / "manifest.json").resolve().parents:
        problems.append("files.symlink: manifest.json is, or sits behind, a link that points outside the folder")

    # label -> (line number in its file, the row cut down to _KEEP). Each row's own checks run when it is read; their messages wait in
    # row_msgs and are printed where the per-row loop used to print them (after the file messages, label by label, row by row).
    rows: dict[str, list[tuple[int, dict]]] = {}
    row_msgs: list[str] = []

    def _check_row(label: str, n: int, row: dict) -> None:
        ref = _ref(label, row, n)
        try:
            sn.validate_row(label, row, persons=persons_mode)
        except sn.SnapshotError as e:
            note("schema", label, _schema_message(label, ref, row, e), row_msgs)
        except Exception:  # noqa: BLE001
            note("schema", label, "schema: %s is malformed" % ref, row_msgs)
        for field in _forbidden(label, row):
            note("string.forbidden", label, "string.forbidden: %s field %s points at an officer's appointments" % (ref, field), row_msgs)
        if _ch_identifier(label, row):
            note("ch.identifier", label, "ch.identifier: %s holds something shaped like a UK register identifier, or a key that "
                 "names one" % ref, row_msgs)

    listed: set[str] = set()  # relative paths of the files the manifest names (and that this check reads)
    for label, group in _NODE_FILES + _REL_FILES:
        rows[label] = []
        path = _find_file(root, group, label, manifest)
        if path is None or not path.exists():
            problems.append("files: %s/%s is missing" % (group, label))
            if path is not None:
                listed.add(os.path.relpath(path, root).replace(os.sep, "/"))
            continue
        listed.add(os.path.relpath(path, root).replace(os.sep, "/"))
        if root_real not in path.resolve().parents:
            problems.append("files.symlink: %s/%s is, or sits behind, a link that points outside the folder" % (group, label))
        entry = None
        if manifest is not None and isinstance(manifest.get("files"), list):
            entry = next((f for f in manifest["files"] if isinstance(f, dict) and f.get("label") == label), None)
        mark = (len(row_msgs), dict(shown), dict(hidden))  # restored if the file cannot be read
        try:
            blob = path.read_bytes()
            if strict and entry and entry.get("sha256") != hashlib.sha256(blob).hexdigest():
                problems.append("manifest.sha256: %s/%s does not match the manifest" % (group, label))
            # the inflated bytes stay in the one capped buffer; lines are cut and decoded one at a time (no copy, no big str)
            buf = sn._inflate_capped(blob, *_inflate_limit(entry, label)) if path.name.endswith(".gz") else blob  # noqa: SLF001
            file_rows: list[tuple[int, dict]] = []

            def per_row(n: int, row: dict, label: str = label, file_rows: list[tuple[int, dict]] = file_rows) -> None:
                _check_row(label, n, row)
                file_rows.append((n, _kept(label, row)))

            _, file_problems = _read_rows(buf, group, label, per_row)
        except (OSError, EOFError, UnicodeDecodeError, sn.SnapshotError):
            del row_msgs[mark[0]:]  # a file that cannot be read gives one line and none of its rows
            shown.clear()
            shown.update(mark[1])
            hidden.clear()
            hidden.update(mark[2])
            problems.append("files: %s/%s cannot be read (unreadable, or larger than the manifest allows)" % (group, label))
            continue
        rows[label].extend(file_rows)
        problems.extend(file_problems)

    # B1: every other file in the folder ships with it, so each one is a violation
    for i, rel in enumerate(_unlisted(root, listed), start=1):
        problems.append("files.unlisted: %s" % (rel if _PLAIN_PATH.fullmatch(rel) and not sn.looks_like_ch_key(rel)
                                                  else "a file with an unusual name (%d)" % i))

    # Per-row contract (extra keys, invalid displays, bad enums, bad id prefixes) and strings that point at a person: made while
    # the rows were read (_check_row), printed here
    problems.extend(row_msgs)

    # N2: every snapshot is invented, so its company and UK entity registration numbers must use the invented ZZ prefix.
    if manifest is not None:
        off = sum(1 for _n, c in rows["Company"] if not (isinstance(c.get("number"), str) and c["number"].startswith(INVENTED_NUMBER_PREFIX)))
        if off:
            problems.append("invented.numbers: an invented snapshot holds %d company number(s) that do not start with %s (an invented "
                            "snapshot uses %s numbers only)" % (off, INVENTED_NUMBER_PREFIX, INVENTED_NUMBER_PREFIX))
        # S1w-fix B1: a UK-registered entity is held to the same rule. Register-shaped numbers on an invented secretary or nominee firm
        # could be mistaken for published identifiers. Entities of other registers are not UK register numbers, so only the
        # UK class is checked here, and a UK entity with no number is fine.
        off_e = sum(1 for _n, e in rows["Entity"] if e.get("country_class") == "uk" and e.get("reg_number") is not None
                    and not (isinstance(e["reg_number"], str) and e["reg_number"].startswith(INVENTED_NUMBER_PREFIX)))
        if off_e:
            problems.append("invented.numbers: an invented snapshot holds %d UK entity registration number(s) that do not start with %s "
                            "(an invented snapshot uses %s numbers only)" % (off_e, INVENTED_NUMBER_PREFIX, INVENTED_NUMBER_PREFIX))
        # S1-harden2 (S1w F2): the rule above is keyed on the class, which is a self-declared field. Any other entity whose number has the
        # UK register shape and is not a ZZ number is refused too, whatever its class. B100, 9001 and X77 are not that shape.
        off_shape = sum(1 for _n, e in rows["Entity"] if e.get("country_class") != "uk" and _ch_shaped(e.get("reg_number")))
        if off_shape:
            problems.append("invented.numbers: an invented snapshot holds %d entity registration number(s) shaped like a UK register "
                            "number (8 digits, or 2 letters and 6 digits) that do not start with %s" % (off_shape, INVENTED_NUMBER_PREFIX))

    # S5: a duplicate id inside a file, or one id in two files, is a snapshot that read_snapshot rejects
    seen_in: dict[str, str] = {}
    cross = False
    for label, group_rows in rows.items():
        ids = [r["id"] for _, r in group_rows if isinstance(r.get("id"), str)]
        if len(ids) != len(set(ids)):
            problems.append("schema: %s file has duplicate ids" % label)
        for i in set(ids):
            if seen_in.setdefault(i, label) != label:
                cross = True
    if cross:
        problems.append("schema: an id appears in more than one file")

    ids = set(seen_in)
    out_types: dict[str, list[str]] = {}  # node id -> types of every relationship that starts there
    person_links: dict[str, list[str]] = {}  # node id -> CONTROLS / OFFICER_OF types that start there
    for typ in sn.REL_TYPES:
        for n, r in rows[typ]:
            src, dst = r.get("src"), r.get("dst")
            for end, val in (("src", src), ("dst", dst)):
                if not isinstance(val, str) or val not in ids:
                    note("integrity", typ, "integrity: %s: %s does not exist" % (_ref(typ, r, n), end))
            if isinstance(src, str):
                out_types.setdefault(src, []).append(typ)
                if typ in _PERSON_LINKS:
                    person_links.setdefault(src, []).append(typ)
            if isinstance(dst, str) and dst.startswith("p:"):
                note("person.rels", typ, "person.rels: %s ends at a Person" % _ref(typ, r, n))

    persons: dict[str, tuple[int, dict]] = {}
    for n, p in rows["Person"]:
        if isinstance(p.get("id"), str):
            persons.setdefault(p["id"], (n, p))
        kind = p.get("kind")
        if isinstance(kind, str) and kind in _DISPLAY_FOR_KIND and isinstance(p.get("display"), str) \
                and not _display_matches(kind, p["display"]):
            note("person.display", "Person", "person.display: %s display does not match its kind (design 3.5.2)" % _ref("Person", p, n))
    if persons_mode == "counts":
        if rows["Person"]:
            problems.append("counts_mode: Person rows exist in a counts-mode snapshot")
        if any(s.startswith("p:") for s in person_links):
            problems.append("counts_mode: a relationship starts at a Person in a counts-mode snapshot")
    else:
        for pid, (n, p) in persons.items():
            ref = _ref("Person", p, n)
            links = person_links.get(pid, [])
            has_reach = p.get("reach") is not None
            if has_reach and not links:
                note("person.rels", "Person", "person.rels: %s carries a reach id but has no CONTROLS or OFFICER_OF" % ref)
            elif not has_reach and len(links) != 1:
                note("person.rels", "Person", "person.rels: %s must have exactly one CONTROLS or OFFICER_OF (it carries no reach id), has %d%s"
                     % (ref, len(links), " (%s)" % ", ".join(sorted(links)) if links else ""))
            elif p.get("kind") == "officer" and set(links) != {"OFFICER_OF"}:
                note("person.kind", "Person", "person.kind: %s is an officer but holds a %s" % (ref, sorted(set(links) - {"OFFICER_OF"})[0]))
            elif p.get("kind") in ("individual", "protected", "beneficial_owner") and set(links) != {"CONTROLS"}:
                note("person.kind", "Person", "person.kind: %s is a controller but holds an %s" % (ref, sorted(set(links) - {"CONTROLS"})[0]))
        _REACH_TEXT = {
            "reach_kind": "carries a reach id but is not an individual PSC (reach is for individual PSCs only; kind)",
            "reach_duplicate": "shares its reach id with another row (a reach id is on one Person row; more than one Person row)",
            "reach_two_kinds": "shares its reach id with a row of another kind (more than one kind)",
        }
        _RANK_TEXT = {
            "not_ranked_without_reach": "is flagged not_ranked but carries no reach id",
            "not_ranked_missing": "has a reach id over %d companies and is not flagged not_ranked" % sn.REACH_CAP,
        }
        companies_of = {pid: set() for pid in persons}
        for typ in _PERSON_LINKS:
            for _n, r in rows[typ]:
                if isinstance(r.get("src"), str) and r["src"] in companies_of and isinstance(r.get("dst"), str):
                    companies_of[r["src"]].add(r["dst"])
        for code, pid in sn.reach_problems([p for _n, p in rows["Person"] if isinstance(p.get("id"), str)], companies_of):
            n, p = persons[pid]
            if code in _REACH_TEXT:
                note("person.reach", "Person", "person.reach: %s %s" % (_ref("Person", p, n), _REACH_TEXT[code]))
            else:
                note("person.not_ranked", "Person", "person.not_ranked: %s %s" % (_ref("Person", p, n), _RANK_TEXT[code]))

    for n, e in rows["Entity"]:
        ref = _ref("Entity", e, n)
        eid = e.get("id") if isinstance(e.get("id"), str) else None
        has_number = is_real_number(e.get("reg_number"))  # B2: a placeholder or all-zero number is no number
        if e.get("name") is not None and not has_number:
            note("entity.named_without_number", "Entity", "entity.named_without_number: %s has a name but no registration number" % ref)
        held = out_types.get(eid, []) if eid else []
        if e.get("source") == "officer" and not has_number and held != ["OFFICER_OF"]:  # S4: that one, and nothing else
            note("entity.officer_rels", "Entity", "entity.officer_rels: %s is an officer without a number and must hold exactly one "
                 "OFFICER_OF and no other relationship, has %d" % (ref, len(held)))

    for (code, label), n in hidden.items():
        problems.append("%s: %s has %d more violations (not listed)" % (code, label, n))

    return problems


def cmd_verify_public(argv: list[str]) -> int:
    """`ubograph verify-public <snapshot_dir> [--no-strict]`."""
    args = list(argv)
    strict = True
    if "--no-strict" in args:
        args.remove("--no-strict")
        strict = False
    if len(args) != 1 or args[0].startswith("-"):
        sys.stderr.write("usage: ubograph verify-public <snapshot_dir> [--no-strict]\n")
        return 2
    problems = verify_public(args[0], strict=strict)
    if problems:
        sys.stdout.write("verify-public: %d violation(s) in %s\n" % (len(problems), Path(args[0]).name))
        for problem in problems:
            sys.stdout.write("  %s\n" % problem)
        return 1
    sys.stdout.write("verify-public: ok (%s)\n" % Path(args[0]).name)
    return 0
