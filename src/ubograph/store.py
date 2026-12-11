"""The Relate store (design section 5).

A native directory store or single-file bundle. Builds load into a temporary location next to the target and publish
only after a read-only reopen confirms the counts and source manifest.

Thread rule: a Relate connection is thread-affine, so Store owns one worker thread. It opens, uses and closes the
connection; every call from any other thread is marshalled to it. Work is submitted to the worker under the store's lock,
so it can never land after `close`; a call made from the worker thread itself would deadlock, so it raises StoreError.

Cypher lives in `cypher/` at the repo root (schema, loaders, one file per tool query). The only text substitution allowed
anywhere is `$$DEPTH$$`, `$$LABEL_A$$` and `$$LABEL_B$$`, validated here. Bundle builds use RELATE_CLI when set.
"""
from __future__ import annotations

import datetime as _dt
import os
import re
import shutil
import subprocess
import tempfile
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from importlib import metadata
from pathlib import Path
from typing import Any, Callable

import relate

from . import config, names, snapshot as sn

CYPHER_DIR = Path(__file__).resolve().parents[2] / "cypher"
TOOLS_DIR = CYPHER_DIR / "tools"
LOAD_DIR = CYPHER_DIR / "load"
SCHEMA_FILE = CYPHER_DIR / "schema.cypher"

LABELS = ("Company", "Entity", "Person")
PREFIX_LABEL = {"c": "Company", "e": "Entity", "p": "Person"}
REL_ORDER = ("CONTROLS", "MAYBE_SAME", "OFFICER_OF")
MAX_DEPTH = 8
_QUERY_NAME = re.compile(r"^[a-z0-9_]+\Z")  # \Z, not $: "$" also matches before a trailing newline
_TOKEN_NAMES = ("DEPTH", "LABEL_A", "LABEL_B")
WRITER_FILE = ".cypherlite.writer"
DEMO_STORE = "web/public/data/demo/relate-demo.rl"


class StoreError(Exception):
    """A store problem with a message that is safe to show (no secrets, no upstream bodies)."""


@dataclass(frozen=True)
class QueryRun:
    name: str
    text: str
    params: dict
    rows: list[dict]
    elapsed_ms: float


# ---- pure helpers ----

def fill_tokens(text: str, tokens: dict[str, int | str] | None) -> str:
    """Substitute `$$DEPTH$$` (int 1..8) and `$$LABEL_A$$` / `$$LABEL_B$$` (Company, Entity or Person). Every supplied token is
    validated even if the text does not use it; a token the text needs but did not get is an error; no `$$` survives."""
    tokens = dict(tokens or {})
    for key, value in tokens.items():
        if key not in _TOKEN_NAMES:
            raise ValueError("unknown token %r (allowed: %s)" % (key, ", ".join(_TOKEN_NAMES)))
        if key == "DEPTH":
            if type(value) is not int or not 1 <= value <= MAX_DEPTH:
                raise ValueError("DEPTH must be an int from 1 to %d" % MAX_DEPTH)
        elif not isinstance(value, str) or value not in LABELS:
            raise ValueError("%s must be one of %s" % (key, ", ".join(LABELS)))
    for key in _TOKEN_NAMES:
        marker = "$$%s$$" % key
        if marker in text:
            if key not in tokens:
                raise ValueError("the query needs a value for %s" % key)
            text = text.replace(marker, str(tokens[key]))
    if "$$" in text:
        raise ValueError("the query holds a token that is not allowed")
    return text


def _plain(v: Any) -> Any:
    """Turn Relate values into plain JSON-able data (nodes, relationships, paths, vectors, dates)."""
    if v is None or isinstance(v, (bool, int, float, str)):
        return v
    if isinstance(v, (list, tuple)):
        return [_plain(x) for x in v]
    if isinstance(v, dict):
        return {str(k): _plain(x) for k, x in v.items()}
    if isinstance(v, relate.Node):
        return {"labels": list(v.labels), "properties": _plain(dict(v.properties))}
    if isinstance(v, relate.Relationship):
        return {"type": v.type, "properties": _plain(dict(v.properties))}
    if isinstance(v, relate.Path):
        return {"nodes": [_plain(n) for n in v.nodes], "relationships": [_plain(r) for r in v.relationships]}
    if isinstance(v, relate.Vector):
        return [float(x) for x in v.values]
    if hasattr(v, "isoformat"):
        return v.isoformat()
    return str(v)


def _schema_statements(phase: str) -> list[str]:
    """Statements of one `// @phase NAME` block of cypher/schema.cypher, in file order."""
    current = None
    lines: list[str] = []
    for line in SCHEMA_FILE.read_text(encoding="utf-8").splitlines():
        stripped = line.strip()
        if stripped.startswith("// @phase"):
            current = stripped.split()[-1]
            continue
        if stripped.startswith("//") or current != phase:
            continue
        lines.append(line)
    return [s.strip() for s in "\n".join(lines).split(";") if s.strip()]


def _template(kind: str, label_a: str | None = None, label_b: str = "Company") -> str:
    text = (LOAD_DIR / (kind + ".cypher")).read_text(encoding="utf-8")
    return fill_tokens(text, {"LABEL_A": label_a, "LABEL_B": label_b} if label_a else None)


# ---- the store ----

class Store:
    """One Relate store. Make it with `open` or `from_snapshot_memory`; the connection lives on a private worker thread."""

    def __init__(self, path: str, read_only: bool, *, snapshot: "tuple[sn.Snapshot, str] | None" = None,
                 batch: int = 1000) -> None:
        self._path = path
        self._read_only = read_only
        self._lock = threading.Lock()
        self._closed = False
        self._worker_id: int | None = None
        self._ex = ThreadPoolExecutor(max_workers=1, thread_name_prefix="ubograph-store", initializer=self._note_worker)
        self._conn: Any = None
        try:
            self._call(self._open_connection)
            if snapshot is not None:
                self._call(_populate, self._conn, snapshot[0], snapshot[1], batch)
        except BaseException:
            self.close()
            raise

    # -- construction --

    @classmethod
    def open(cls, path: str | Path, *, read_only: bool = True) -> "Store":
        p = Path(path)
        if read_only and p.suffix == ".rl" and not p.is_file():
            raise StoreError("no store at %s (build one with `ubograph build-store`)" % p)
        if read_only and p.suffix != ".rl" and not (p / "manifest.json").is_file():
            left = _old_folders(p)
            hint = (" (a leftover %s holds the previous store of an interrupted build; `ubograph build-store ... --overwrite` "
                    "restores it before it builds)" % left[0][1].name) if left else ""
            raise StoreError("no store at %s (build one with `ubograph build-store`)%s" % (p, hint))
        return cls(str(p), read_only)

    @classmethod
    def from_snapshot_memory(cls, snapshot_dir: str | Path) -> "Store":
        """Tests: build an in-memory store from a snapshot directory with the same loader."""
        return cls(":memory:", False, snapshot=_read_with_sha(snapshot_dir))

    def _open_connection(self) -> None:
        try:
            self._conn = relate.connect(self._path, read_only=self._read_only)
        except relate.OperationalError as e:
            if "locked" in str(e):
                if Path(self._path).suffix == ".rl":
                    raise StoreError("the .rl bundle is open elsewhere; close it and try again") from None
                raise StoreError("the store is open for writing elsewhere (lock file %s); open it read-only"
                                 % (Path(self._path) / WRITER_FILE)) from None
            raise StoreError("cannot open the store: %s" % str(e)[:200]) from None

    # -- worker plumbing --

    def _note_worker(self) -> None:
        self._worker_id = threading.get_ident()

    def _refuse_on_worker(self, what: str) -> None:
        if self._worker_id is not None and threading.get_ident() == self._worker_id:
            raise StoreError("%s from the store's worker thread would wait for itself forever" % what)

    def _call(self, fn: Callable, *args: Any) -> Any:
        """Run `fn` on the worker thread and wait for it. The submit happens under the lock (it never blocks), so a
        concurrent `close` either comes after this work in the queue or this call sees the store as closed."""
        self._refuse_on_worker("a store call")
        with self._lock:
            if self._closed:
                raise StoreError("the store is closed")
            try:
                fut = self._ex.submit(fn, *args)
            except RuntimeError:
                raise StoreError("the store is closed") from None
        return fut.result()

    def _run(self, text: str, params: dict | None, cap: int | None) -> list[dict]:
        cur = self._conn.execute(text, params or {})
        try:
            rows = cur.fetchall() if cap is None else cur.fetchmany(cap)
            return [{k: _plain(v) for k, v in dict(r).items()} for r in rows]
        finally:
            cur.close()

    # -- public API --

    def query(self, name: str, params: dict, *, tokens: dict[str, int | str] | None = None) -> QueryRun:
        """Run `cypher/tools/<name>.cypher`. tokens may fill only $$DEPTH$$, $$LABEL_A$$, $$LABEL_B$$."""
        if not isinstance(name, str) or not _QUERY_NAME.match(name):
            raise ValueError("a query name is lowercase letters, digits and underscores")
        path = TOOLS_DIR / (name + ".cypher")
        if not path.is_file():
            raise ValueError("no such query: %s" % name)
        text = fill_tokens(path.read_text(encoding="utf-8"), tokens)
        params = dict(params or {})
        t0 = time.perf_counter()
        rows = self._call(self._run, text, params, None)
        return QueryRun(name=name, text=text, params=params, rows=rows, elapsed_ms=(time.perf_counter() - t0) * 1000.0)

    def run_cypher(self, text: str, params: dict | None = None, *, row_cap: int = 200) -> list[dict]:
        """Run any Cypher and return at most `row_cap` rows as plain data. A read-only store refuses writes. The caller
        can validate the statement before execution."""
        if type(row_cap) is not int or row_cap < 1:
            raise ValueError("row_cap must be a positive int")
        return self._call(self._run, text, dict(params or {}), row_cap)

    def meta(self) -> dict:
        rows = self.run_cypher("MATCH (m:Meta {id: 'meta'}) RETURN properties(m) AS p LIMIT 1", None, row_cap=1)
        if not rows:
            raise StoreError("this store has no :Meta node (not built by ubograph)")
        return rows[0]["p"]

    def _close_connection(self) -> None:
        if self._conn is not None:
            self._conn.close()

    def close(self) -> None:
        self._refuse_on_worker("close")
        with self._lock:
            if self._closed:
                return
            self._closed = True
            ex = self._ex
            fut = ex.submit(self._close_connection)  # queued behind work already submitted, under the same lock
        try:
            fut.result()
        finally:
            ex.shutdown(wait=True)

    def __enter__(self) -> "Store":
        return self

    def __exit__(self, *exc) -> None:
        self.close()


# ---- loading ----

def _read_checked(snapshot_dir: str | Path) -> "sn.Snapshot":
    snap = sn.read_snapshot(snapshot_dir)
    problems = sn.integrity_problems(snap)
    if problems:
        raise StoreError("the snapshot has %d integrity problem(s), first: %s" % (len(problems), problems[0]))
    return snap


def _read_with_sha(snapshot_dir: str | Path) -> "tuple[sn.Snapshot, str]":
    """Read the snapshot and the sha256 of its manifest; the manifest must be the same before and after the read."""
    before = sn.manifest_sha256(snapshot_dir)
    snap = _read_checked(snapshot_dir)
    if sn.manifest_sha256(snapshot_dir) != before:
        raise StoreError("the snapshot manifest changed while it was being read")
    return snap, before


def _batches(rows: list[dict], size: int):
    for i in range(0, len(rows), size):
        yield rows[i:i + size]


def _node_rows(label: str, rows: list[dict]) -> list[dict]:
    """Company and Entity rows gain `tri` (computed here, never stored in the snapshot); a null name gives no vector.
    Called once per batch, so only one batch of 128-float vectors exists at a time."""
    if label == "Person":
        return rows
    out = []
    for r in rows:
        name = r.get("name")
        out.append(dict(r, tri=names.tri_vec(names.norm(name)) if name else None))
    return out


def _load_nodes(run: Callable, snap: "sn.Snapshot", batch: int) -> None:
    for label in LABELS:
        text = _template(label)
        for chunk in _batches(snap.nodes[label], batch):
            run(text, {"rows": _node_rows(label, chunk)})


def _load_rels(run: Callable, snap: "sn.Snapshot", batch: int) -> None:
    for typ in REL_ORDER:
        rows = snap.rels[typ]
        groups: dict[tuple[str | None, str], list[dict]] = {}
        for r in rows:
            source = None if typ == "MAYBE_SAME" else PREFIX_LABEL[r["src"][0]]
            groups.setdefault((source, PREFIX_LABEL[r["dst"][0]]), []).append(r)
        for (source, target), group in groups.items():
            text = _template(typ, source, target)
            for chunk in _batches(group, batch):
                run(text, {"rows": chunk})


def _meta_row(snap: "sn.Snapshot", sha: str, built_at: str | None = None) -> dict:
    m = snap.manifest
    return {
        "snapshot_name": m["name"], "snapshot_kind": m["kind"], "preset": m["preset"], "manifest_sha256": sha,
        "format": m["format"], "built_at": built_at or _dt.datetime.now(_dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "relate_version": metadata.version("relate-db"), "officers_source": m["officers"]["source"],
    }


def _populate(conn: Any, snap: "sn.Snapshot", sha: str, batch: int, built_at: str | None = None) -> None:
    """Runs on the worker thread: id indexes, nodes, relationships, search indexes, :Meta."""
    def run(text: str, params: dict | None = None) -> None:
        cur = conn.execute(text, params or {})
        cur.fetchall()
        cur.close()

    for stmt in _schema_statements("before_load"):
        run(stmt)
    _load_nodes(run, snap, batch)
    _load_rels(run, snap, batch)
    for stmt in _schema_statements("after_load"):
        run(stmt)
    meta = _meta_row(snap, sha, built_at)
    config.assert_clean(meta, "store :Meta")
    run(_template("Meta"), {"rows": [meta]})


# ---- counts and build ----

def _count_nodes(store: Store) -> dict[str, int]:
    return {label: store.run_cypher("MATCH (n:%s) RETURN count(n) AS k" % label)[0]["k"] for label in LABELS}


def _count_rels(store: Store) -> dict[str, int]:
    return {typ: store.run_cypher("MATCH ()-[r:%s]->() RETURN count(r) AS k" % typ)[0]["k"] for typ in REL_ORDER}


def store_counts(store: Store) -> dict:
    """Counts by label and relationship type: {"nodes": {...}, "rels": {...}}."""
    return {"nodes": _count_nodes(store), "rels": _count_rels(store)}


def _pid_alive(pid: int) -> bool:
    """True when `pid` is a running process, and also when it cannot be a pid at all (a folder named `.tmp-<name>-<20 digits>`
    makes `os.kill` raise OverflowError): such a folder is never one of ours, so callers skip it, neither deleting nor restoring."""
    try:
        os.kill(pid, 0)
    except (OverflowError, ValueError):
        return True
    except ProcessLookupError:
        return False
    except PermissionError:
        return True  # it exists, it just is not ours
    except OSError:
        return False
    return True


def _leftovers(parent: Path, kind: str, name: str) -> list[tuple[int, Path]]:
    """`.<kind>-<name>-<pid>` folders next to the store, as (pid, path)."""
    pattern = re.compile(r"^\.%s-%s-([0-9]+)\Z" % (re.escape(kind), re.escape(name)))
    found = []
    if parent.is_dir():
        for child in parent.iterdir():
            m = pattern.match(child.name)
            if m and child.is_dir():
                found.append((int(m.group(1)), child))
    return found


def _old_folders(out: Path) -> list[tuple[int, Path]]:
    """The `.old-<name>-<pid>` folders of `out` whose process is gone, newest first (a live pid is mid-swap: not ours).
    Our own pid counts as gone: nothing of ours is mid-swap while a build starts or a store is recovered."""
    olds = [(pid, d) for pid, d in _leftovers(out.parent, "old", out.name) if pid == os.getpid() or not _pid_alive(pid)]
    return sorted(olds, key=lambda pd: (pd[1].stat().st_mtime, pd[1].name), reverse=True)


def recover_store(out_dir: str | Path) -> Path | None:
    """Undo a build that was killed between its two renames: `out` is missing and `.old-<name>-<pid>` (a dead pid) holds the
    previous store. The newest one is renamed back to `out`; older ones are deleted. Returns the restored folder, or None
    when there is nothing to do (a store is present, or no dead-pid `.old-` folder)."""
    out = Path(out_dir)
    if out.exists():
        return None
    olds = _old_folders(out)
    if not olds:
        return None
    keep = olds[0][1]
    keep.rename(out)
    for _, extra in olds[1:]:
        shutil.rmtree(extra, ignore_errors=True)
    return keep


def _clean_leftovers(out: Path) -> None:
    """Start of a build: restore a lost store, then remove every `.tmp-<name>-*` and `.old-<name>-*` of a process that is
    not alive (an OOM-killed build leaves them; our own pid counts as dead here, nothing of ours is running). A previous
    store is never deleted unless a store is in place: `.old-` folders stay while `out` is missing."""
    recover_store(out)
    for kind in ("tmp", "old"):
        if kind == "old" and not out.exists():
            continue
        for pid, d in _leftovers(out.parent, kind, out.name):
            if pid == os.getpid() or not _pid_alive(pid):
                shutil.rmtree(d, ignore_errors=True)


def build_store(snapshot_dir: str | Path, out_dir: str | Path, *, batch: int = 1000, overwrite: bool = False) -> dict:
    """Build a native store from a snapshot and verify it before publication.

    A failed build removes the temp folder and leaves any existing store untouched. A Relate error becomes a StoreError.
    A build killed earlier (OOM, outage) leaves `.tmp-<name>-<pid>`, or between the two renames only `.old-<name>-<pid>`:
    this start removes the temp folders of dead processes and puts a lost previous store back (see `recover_store`)."""
    if type(batch) is not int or batch < 1:
        raise ValueError("batch must be a positive int")
    out = Path(out_dir)
    if out.suffix == ".rl":
        return _build_bundle(snapshot_dir, out, batch, overwrite)
    snap, sha = _read_with_sha(snapshot_dir)
    return _build_directory(snap, sha, out, batch=batch, overwrite=overwrite)


def _build_directory(snap: "sn.Snapshot", sha: str, out: Path, *, batch: int = 1000, overwrite: bool = False, built_at: str | None = None) -> dict:
    """Load an already checked snapshot or its public projection."""
    t0 = time.perf_counter()
    out.parent.mkdir(parents=True, exist_ok=True)
    _clean_leftovers(out)
    if out.exists() and not overwrite:
        raise StoreError("%s already exists (use --overwrite to replace it)" % out)
    tmp = out.parent / (".tmp-%s-%d" % (out.name, os.getpid()))
    old = out.parent / (".old-%s-%d" % (out.name, os.getpid()))
    try:
        writer = Store(str(tmp), False)
        try:
            writer._call(_populate, writer._conn, snap, sha, batch, built_at)
        finally:
            writer.close()  # checkpoints the WAL into the store files
        t_loaded = time.perf_counter()
        want = {"nodes": snap.manifest["counts"]["nodes"], "rels": snap.manifest["counts"]["rels"]}
        with Store.open(tmp) as check:  # reopen read-only, as every reader will
            got = store_counts(check)
            if got != want:
                raise StoreError("count check failed: store has %s, the manifest says %s" % (got, want))
            meta = check.meta()
            if meta.get("manifest_sha256") != sha:
                raise StoreError("the stored :Meta manifest_sha256 is not the snapshot's (%s)" % meta.get("manifest_sha256"))
        report = {
            "snapshot": snap.manifest["name"], "manifest_sha256": sha, "counts": got, "batch": batch,
            "relate_version": meta["relate_version"], "load_s": round(t_loaded - t0, 3),
            "elapsed_s": round(time.perf_counter() - t0, 3),
        }
        config.assert_clean(report, "store build report")
        if out.exists():
            out.rename(old)
        try:
            tmp.rename(out)
        except BaseException:
            if old.exists():
                old.rename(out)
            raise
        shutil.rmtree(old, ignore_errors=True)
    except relate.Error as e:
        shutil.rmtree(tmp, ignore_errors=True)
        raise StoreError("the store build failed inside Relate: %s" % str(e)[:200]) from None
    except BaseException:
        shutil.rmtree(tmp, ignore_errors=True)
        raise
    return report


def _build_bundle(snapshot_dir: str | Path, out: Path, batch: int, overwrite: bool) -> dict:
    """Load via the shared native loader, then have the Relate CLI write the single-file bundle."""
    from .privacy import verify_public

    verified_sha = sn.manifest_sha256(snapshot_dir)
    problems = verify_public(snapshot_dir)
    if problems:
        raise StoreError("the snapshot did not pass verify-public: %s" % problems[0])
    if out.exists() and not overwrite:
        raise StoreError("%s already exists (use --overwrite to replace it)" % out)
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix=".build-rl-", dir=out.parent) as folder:
        work = Path(folder)
        source, bundle = work / "store", work / "demo.rl"
        report = build_store(snapshot_dir, source, batch=batch)
        if report["manifest_sha256"] != verified_sha:
            raise StoreError("the snapshot manifest changed after verify-public")
        cli = os.environ.get("RELATE_CLI", "relate")
        try:
            with Store.open(source, read_only=False) as writer:
                # The uniqueness constraints replace the plain ID indexes in the bundle.
                for label in LABELS:
                    writer.run_cypher(f"DROP INDEX {label.lower()}_id")
                for label in (*LABELS, "Named", "Meta"):
                    writer.run_cypher(
                        f"CREATE CONSTRAINT {label.lower()}_id_unique FOR (n:{label}) REQUIRE n.id IS UNIQUE"
                    )
            subprocess.run([cli, "clone", "--to-snapshot-format", "json", str(source), str(bundle)], check=True, capture_output=True,
                           env={**os.environ, "RELATE_TELEMETRY": "off"})
        except relate.Error as e:
            raise StoreError("Relate could not add the bundle's id constraints: %s" % str(e)[:200]) from None
        except (OSError, subprocess.CalledProcessError) as e:
            raise StoreError("Relate CLI could not clone the store into a .rl bundle") from e
        with Store.open(bundle) as check:
            if store_counts(check) != report["counts"] or check.meta()["manifest_sha256"] != report["manifest_sha256"]:
                raise StoreError("the .rl bundle does not match the loaded store")
        if overwrite:
            bundle.replace(out)
        else:
            # Publish atomically and refuse to clobber a file published by a concurrent build.
            os.link(bundle, out)
    return report
