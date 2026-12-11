"""Proof checker for contracts/relate_features.json (PAGES P5a, design 6.2) and the store zip script.

The Built on Relate page may only show an item whose status is `shipped`. This file turns every claim of a shipped item
into a check that can fail. The proof kinds are the values of `runs`:

  tests  every proof entry of the form `path::test_name` names a test that exists and is not a skip marker.
  build  every plain proof entry is a query id. It is a known query of contracts/relate_analytics.json, it is listed in
         the item's `queries`, and it appears in EVERY shipped web/public/data/<ds>/runs.json with rows not null for at
         least one run. With no runs.json yet (P1 not merged) the real check skips and says why.
  local  every proof entry of the form `module:function` names a function that is not `@stub`.
  tab    web/src/pages/landing/stack.ts lists @relate/relate-wasm with scope 'page'.

A shipped item needs a non-empty `runs`, at least one proof entry for each kind it names, and every proof entry must
belong to a named kind. Items with status not_built (mcp, agent_lock, map) are hidden by the page: they carry no runs and
no proof. If one is marked shipped while its proof is missing, the checker is red. MCP is also red while cmd_mcp is a stub.

The second half proves web/scripts/zip-store.mjs (stores.json sha and size, the 25 MiB per-file cap).
"""
from __future__ import annotations

import ast
import hashlib
import importlib
import json
import re
import shutil
import subprocess
import zipfile
from pathlib import Path

import pytest

from ubograph import stubs

REPO = Path(__file__).resolve().parent.parent
FEATURES = REPO / "contracts" / "relate_features.json"
QUERIES = REPO / "contracts" / "relate_analytics.json"
DATA_DIR = REPO / "web" / "public" / "data"
STACK_TS = REPO / "web" / "src" / "pages" / "landing" / "stack.ts"
ZIP_SCRIPT = REPO / "web" / "scripts" / "zip-store.mjs"
KINDS = ("tests", "build", "local", "tab")
HIDDEN_WHILE_NOT_BUILT = ("mcp", "agent_lock", "map")
CAP = 25 * 1024 * 1024


def load_features() -> list[dict]:
    doc = json.loads(FEATURES.read_text(encoding="utf-8"))
    assert doc["format"] == "ubograph-relate-features/1"
    return doc["items"]


def query_ids() -> set[str]:
    return {q["id"] for q in json.loads(QUERIES.read_text(encoding="utf-8"))["items"]}


# ---- the proof checks (pure: they take paths so the tests below can feed them bad inputs) ----

def _is_skip_marker(node: ast.expr) -> bool:
    target = node.func if isinstance(node, ast.Call) else node
    return isinstance(target, ast.Attribute) and target.attr == "skip" and isinstance(target.value, ast.Attribute) \
        and target.value.attr == "mark"


def check_test_node(node_id: str, repo: Path = REPO) -> list[str]:
    """`path::name` or `path::name[param]` or `path::Class::name`: the function exists and is not skipped."""
    parts = node_id.split("::")
    rel, names = parts[0], [re.sub(r"\[.*\]$", "", p) for p in parts[1:]]
    path = repo / rel
    if not path.is_file():
        return ["%s: the file does not exist" % node_id]
    if not names:
        return ["%s: no test name after ::" % node_id]
    tree = ast.parse(path.read_text(encoding="utf-8"))
    for stmt in tree.body:
        if isinstance(stmt, ast.Assign) and any(isinstance(t, ast.Name) and t.id == "pytestmark" for t in stmt.targets):
            marks = stmt.value.elts if isinstance(stmt.value, (ast.List, ast.Tuple)) else [stmt.value]
            if any(_is_skip_marker(m) for m in marks):
                return ["%s: the whole module is marked skip" % node_id]
    scope: list[ast.stmt] = tree.body
    skip = False
    found = None
    for name in names:
        found = next((s for s in scope if isinstance(s, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef))
                      and s.name == name), None)
        if found is None:
            return ["%s: no test named %s in %s" % (node_id, name, rel)]
        skip = skip or any(_is_skip_marker(d) for d in found.decorator_list)
        scope = found.body
    if not isinstance(found, (ast.FunctionDef, ast.AsyncFunctionDef)):
        return ["%s: this is a class, not a test function" % node_id]
    if skip:
        return ["%s: the test carries a skip marker" % node_id]
    return []


def runs_files(data_dir: Path = DATA_DIR) -> list[Path]:
    return sorted(data_dir.glob("*/runs.json")) if data_dir.is_dir() else []


def rows_recorded(runs: dict, qid: str) -> tuple[bool, bool]:
    """(appears, has rows not null on at least one run) for one query id in one runs.json."""
    appears, has_rows = False, False
    ds = runs.get("dataset_runs") or {}
    if qid in ds:
        appears = True
        has_rows = ds[qid].get("rows") is not None
    order = runs.get("company_order") or []
    if qid in order:
        appears = True
        i = order.index(qid)
        for rows in (runs.get("company_runs") or {}).values():
            if i < len(rows) and rows[i] is not None and rows[i][0] is not None:
                has_rows = True
    return appears, has_rows


def check_build_query(qid: str, files: list[Path]) -> list[str]:
    out = []
    for f in files:
        appears, has_rows = rows_recorded(json.loads(f.read_text(encoding="utf-8")), qid)
        where = f.parent.name
        if not appears:
            out.append("%s: not in %s runs.json" % (qid, where))
        elif not has_rows:
            out.append("%s: no run with rows in %s runs.json" % (qid, where))
    return out


def check_local(ref: str) -> list[str]:
    mod, _, fn = ref.partition(":")
    try:
        func = getattr(importlib.import_module(mod), fn)
    except (ImportError, AttributeError) as exc:
        return ["%s: cannot load the tool (%s)" % (ref, exc)]
    return ["%s: the tool is still @stub" % ref] if stubs.is_stub(func) else []


def check_tab(stack_ts: Path = STACK_TS) -> list[str]:
    text = stack_ts.read_text(encoding="utf-8")
    pattern = r"name:\s*'@relate/relate-wasm'[^}]*scope:\s*'page'"
    return [] if re.search(pattern, text) else ["stack.ts does not list @relate/relate-wasm with scope 'page'"]


def split_proof(item: dict) -> dict[str, list[str]]:
    """Proof entries sorted by the kind they can prove: tests (a::b), local (m:f), build (a query id)."""
    out: dict[str, list[str]] = {"tests": [], "local": [], "build": []}
    for p in item.get("proof", []):
        out["tests" if "::" in p else "local" if ":" in p else "build"].append(p)
    return out


def check_item(item: dict, *, repo: Path = REPO, data_dir: Path = DATA_DIR, stack_ts: Path = STACK_TS,
               known_queries: set[str] | None = None, runs_required: bool = False) -> list[str]:
    """All failures of one item. Only a shipped item is checked; not_built is hidden and claims nothing.

    runs_required False: the `build` proof skips when no runs.json exists (P1 not merged). True: it is a failure.
    """
    status = item.get("status")
    if status == "not_built":
        extra = item.get("runs") or item.get("proof")
        return ["%s: not_built must carry no runs and no proof" % item["id"]] if extra else []
    if status != "shipped":
        return ["%s: unknown status %r" % (item["id"], status)]
    fails: list[str] = []
    runs = item.get("runs") or []
    if not runs:
        fails.append("%s: shipped with no runs" % item["id"])
    for r in runs:
        if r not in KINDS:
            fails.append("%s: unknown run kind %r" % (item["id"], r))
    proof = split_proof(item)
    for kind in ("tests", "local", "build"):
        if proof[kind] and kind not in runs:
            fails.append("%s: proof entries of kind %s but runs does not name it" % (item["id"], kind))
        if kind in runs and not proof[kind]:
            fails.append("%s: runs names %s but there is no proof entry for it" % (item["id"], kind))
    if item["id"] == "mcp":
        fails += check_local("ubograph.commands:cmd_mcp")
    for node_id in proof["tests"]:
        fails += check_test_node(node_id, repo)
    for ref in proof["local"]:
        fails += check_local(ref)
    if "tab" in runs:
        fails += check_tab(stack_ts)
    known = query_ids() if known_queries is None else known_queries
    for qid in proof["build"]:
        if qid not in known:
            fails.append("%s: %s is not a query of relate_analytics.json" % (item["id"], qid))
        if qid not in item.get("queries", []):
            fails.append("%s: %s is not in the item's queries" % (item["id"], qid))
        files = runs_files(data_dir)
        if not files and runs_required:
            fails.append("%s: no runs.json to check %s against" % (item["id"], qid))
        fails += check_build_query(qid, files)
    return fails


# ---- the real contract ----

REAL = load_features()
SHIPPED = [i for i in REAL if i["status"] == "shipped"]


def test_the_features_file_is_the_one_the_page_reads():
    ids = [i["id"] for i in REAL]
    assert len(ids) == len(set(ids))
    assert {i["status"] for i in REAL} <= {"shipped", "not_built"}
    assert SHIPPED, "no shipped item"


@pytest.mark.parametrize("fid", HIDDEN_WHILE_NOT_BUILT)
def test_mcp_agent_lock_and_map_stay_not_built_and_hidden(fid):
    item = next(i for i in REAL if i["id"] == fid)
    assert item["status"] == "not_built"
    assert check_item(item) == []
    assert item["runs"] == [] and item["proof"] == []


def test_mcp_stays_not_built_while_the_command_is_a_stub():
    from ubograph import commands
    mcp = next(i for i in REAL if i["id"] == "mcp")
    if stubs.is_stub(commands.cmd_mcp):
        assert mcp["status"] == "not_built"


@pytest.mark.parametrize("item", SHIPPED, ids=lambda i: i["id"])
def test_shipped_item_proofs_hold(item):
    """Every kind but `build` is checked for real. `build` skips with a reason while no runs.json is shipped."""
    fails = check_item(item)
    assert fails == [], fails


@pytest.mark.parametrize("item", [i for i in SHIPPED if "build" in i["runs"]], ids=lambda i: i["id"])
def test_shipped_build_proof_needs_runs_json(item):
    if not runs_files():
        pytest.skip("no web/public/data/<ds>/runs.json yet (P1 is not merged); the build proof cannot be checked")
    assert check_item(item, runs_required=True) == []


# ---- the checker itself: each kind of failure is red ----

def _item(**kw):
    base = {"id": "x", "feature": "X", "capability": "path_query", "queries": ["owners"], "runs": [], "proof": [],
            "status": "shipped"}
    base.update(kw)
    return base


def _runs(**kw):
    doc = {"format": "ubograph-relate-runs/1", "dataset_runs": {}, "company_order": [], "company_runs": {}}
    doc.update(kw)
    return doc


def _write_runs(data_dir: Path, ds: str, doc: dict) -> None:
    (data_dir / ds).mkdir(parents=True, exist_ok=True)
    (data_dir / ds / "runs.json").write_text(json.dumps(doc), encoding="utf-8")


def test_a_shipped_item_with_no_runs_or_no_proof_is_red():
    assert check_item(_item()) != []
    assert any("no proof entry" in f for f in check_item(_item(runs=["tests"])))
    assert any("does not name it" in f for f in check_item(_item(proof=["a/b.py::t"])))
    assert any("unknown run kind" in f for f in check_item(_item(runs=["cloud"], proof=[])))


def test_not_built_with_a_claim_is_red_and_unknown_status_is_red():
    assert check_item(_item(status="not_built")) == []
    assert check_item(_item(status="not_built", proof=["owners"])) != []
    assert check_item(_item(status="soon")) != []


@pytest.mark.parametrize("fid", HIDDEN_WHILE_NOT_BUILT)
def test_marking_a_hidden_item_shipped_without_proof_is_red(fid):
    item = next(dict(i) for i in REAL if i["id"] == fid)
    item["status"] = "shipped"
    assert check_item(item) != []


def test_mcp_marked_shipped_is_red_while_cmd_mcp_is_a_stub():
    item = next(dict(i) for i in REAL if i["id"] == "mcp")
    item.update(status="shipped", runs=["tests"], proof=["tests/test_store_build.py::test_vector_search_answers"])
    if stubs.is_stub(__import__("ubograph.commands", fromlist=["x"]).cmd_mcp):
        assert any("still @stub" in f for f in check_item(item))


def test_tests_proof(tmp_path):
    (tmp_path / "tests").mkdir()
    (tmp_path / "tests" / "t.py").write_text(
        "import pytest\n"
        "def test_ok(): pass\n"
        "@pytest.mark.skip(reason='x')\n"
        "def test_skipped(): pass\n"
        "@pytest.mark.parametrize('a', [1])\n"
        "def test_param(a): pass\n"
        "class TestK:\n    def test_in_class(self): pass\n", encoding="utf-8")
    ok = lambda n: check_test_node("tests/t.py::" + n, tmp_path)  # noqa: E731
    assert ok("test_ok") == [] and ok("test_param[1]") == [] and ok("TestK::test_in_class") == []
    assert any("skip marker" in f for f in ok("test_skipped"))
    assert any("no test named" in f for f in ok("test_gone"))
    assert any("does not exist" in f for f in check_test_node("tests/none.py::test_ok", tmp_path))
    (tmp_path / "tests" / "m.py").write_text("import pytest\npytestmark = pytest.mark.skip\ndef test_a(): pass\n")
    assert any("whole module" in f for f in check_test_node("tests/m.py::test_a", tmp_path))
    item = _item(runs=["tests"], proof=["tests/t.py::test_skipped"])
    assert check_item(item, repo=tmp_path) != []
    assert check_item(_item(runs=["tests"], proof=["tests/t.py::test_ok"]), repo=tmp_path) == []


def test_build_proof(tmp_path):
    item = _item(runs=["build"], proof=["owners"])
    known = {"owners", "counts"}
    assert check_item(item, data_dir=tmp_path, known_queries=known) == []  # no runs.json: skipped, not red
    assert any("no runs.json" in f for f in check_item(item, data_dir=tmp_path, known_queries=known, runs_required=True))
    good = _runs(company_order=["owners"], company_runs={"c:A": [None], "c:B": [[3, 100]]})
    _write_runs(tmp_path, "demo", good)
    assert check_item(item, data_dir=tmp_path, known_queries=known) == []
    _write_runs(tmp_path, "demo", _runs(company_order=["owners"], company_runs={"c:A": [None], "c:B": [[None, None]]}))
    assert any("no run with rows" in f for f in check_item(item, data_dir=tmp_path, known_queries=known))
    _write_runs(tmp_path, "demo", good)
    _write_runs(tmp_path, "demo", _runs(dataset_runs={"counts": {"rows": 8, "us": 1}}))
    assert any("not in demo" in f for f in check_item(item, data_dir=tmp_path, known_queries=known))  # every runs.json
    ds_item = _item(runs=["build"], proof=["counts"], queries=["counts"])
    _write_runs(tmp_path, "demo", _runs(dataset_runs={"counts": {"rows": 8, "us": 1}}, company_order=["owners"],
                                      company_runs={"c:Z": [[1, 1]]}))
    _write_runs(tmp_path, "demo", _runs(dataset_runs={"counts": {"rows": None, "us": None}}))
    assert any("no run with rows" in f for f in check_item(ds_item, data_dir=tmp_path, known_queries=known))
    _write_runs(tmp_path, "demo", _runs(dataset_runs={"counts": {"rows": 8, "us": 3}}))
    assert check_item(ds_item, data_dir=tmp_path, known_queries=known) == []
    assert any("not a query" in f for f in check_item(_item(runs=["build"], proof=["nope"], queries=["nope"]),
                                                      data_dir=tmp_path, known_queries=known))
    assert any("not in the item's queries" in f for f in
               check_item(_item(runs=["build"], proof=["counts"], queries=["owners"]), data_dir=tmp_path,
                          known_queries=known))


def test_local_proof():
    assert any("still @stub" in f for f in check_local("ubograph.commands:cmd_mcp")) or \
        not stubs.is_stub(__import__("ubograph.commands", fromlist=["x"]).cmd_mcp)
    assert check_local("ubograph.commands:cmd_stats") == []
    assert any("cannot load" in f for f in check_local("ubograph.commands:no_such_tool"))
    assert any("cannot load" in f for f in check_local("ubograph.no_such_module:f"))
    assert check_item(_item(runs=["local"], proof=["ubograph.commands:cmd_stats"])) == []


def test_tab_proof(tmp_path):
    later = tmp_path / "later.ts"
    later.write_text("{ name: '@relate/relate-wasm', licence: 'Apache-2.0', what: 'x', scope: 'later' },\n")
    page = tmp_path / "page.ts"
    page.write_text("{ name: 'sigma', scope: 'page' },\n{ name: '@relate/relate-wasm', licence: 'A', what: 'x', "
                    "scope: 'page' },\n")
    absent = tmp_path / "absent.ts"
    absent.write_text("{ name: 'sigma', licence: 'MIT', what: 'x', scope: 'page' },\n")
    assert check_tab(later) != [] and check_tab(absent) != [] and check_tab(page) == []
    assert check_item(_item(runs=["tab"]), stack_ts=later) != []
    assert check_item(_item(runs=["tab"]), stack_ts=page) == []  # the tab kind needs no proof entry, only stack.ts
    # the real stack.ts: the tab door is not open, so no shipped item may claim `tab`
    if check_tab():
        return
    assert not any("tab" in i["runs"] for i in SHIPPED)


# ---- web/scripts/zip-store.mjs ----

def _make_store(root: Path, files: dict[str, bytes]) -> Path:
    for rel, data in files.items():
        p = root / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(data)
    return root


def _zip(args: list[str], cwd: Path) -> subprocess.CompletedProcess:
    node = shutil.which("node")
    if node is None:
        pytest.skip("node is not installed")
    return subprocess.run([node, str(ZIP_SCRIPT), *args], cwd=str(cwd), capture_output=True, text=True, timeout=60)


def test_zip_store_writes_a_zip_and_stores_json_that_match(tmp_path):
    store = _make_store(tmp_path / "store" / "demo", {"a.bin": b"hello" * 1000, "sub/b.bin": b"\x00\x01" * 5000,
                                                       "wal/seg": b""})
    snap = tmp_path / "snapshots" / "demo"
    snap.mkdir(parents=True)
    (snap / "manifest.json").write_bytes(b'{"name": "demo"}\n')
    out = tmp_path / "web" / "public" / "downloads"
    r = _zip(["demo", "--store-root", str(tmp_path / "store"), "--snapshot-root", str(tmp_path / "snapshots"),
              "--out", str(out)], tmp_path)
    assert r.returncode == 0, r.stderr
    doc = json.loads((out / "stores.json").read_text(encoding="utf-8"))
    assert doc["format"] == "ubograph-stores/1"
    entry = doc["stores"]["demo"]
    zpath = out / entry["file"]
    assert entry["sha256"] == hashlib.sha256(zpath.read_bytes()).hexdigest()
    assert entry["bytes"] == zpath.stat().st_size
    assert entry["manifest_sha256"] == hashlib.sha256(b'{"name": "demo"}\n').hexdigest()
    assert entry["bytes"] <= CAP
    with zipfile.ZipFile(zpath) as z:
        assert z.testzip() is None
        assert sorted(z.namelist()) == ["demo/a.bin", "demo/sub/b.bin", "demo/wal/seg"]
        for rel in ("a.bin", "sub/b.bin", "wal/seg"):
            assert z.read("demo/" + rel) == (store / rel).read_bytes()
    assert sorted(p.name for p in out.iterdir()) == sorted([entry["file"], "stores.json"])


def test_zip_store_is_byte_identical_on_a_second_run(tmp_path):
    _make_store(tmp_path / "store" / "demo", {"a": b"x" * 100, "b/c": b"y" * 100})
    args = ["demo", "--store-root", str(tmp_path / "store"), "--snapshot-root", str(tmp_path / "none"),
            "--out", str(tmp_path / "out")]
    assert _zip(args, tmp_path).returncode == 0
    first = (tmp_path / "out" / "stores.json").read_bytes()
    assert json.loads(first)["stores"]["demo"]["manifest_sha256"] is None
    assert _zip(args, tmp_path).returncode == 0
    assert (tmp_path / "out" / "stores.json").read_bytes() == first


def test_zip_store_keeps_other_datasets_in_stores_json(tmp_path):
    _make_store(tmp_path / "store" / "demo", {"a": b"1"})
    _make_store(tmp_path / "store" / "tiny", {"a": b"2"})
    base = ["--store-root", str(tmp_path / "store"), "--snapshot-root", str(tmp_path / "none"),
            "--out", str(tmp_path / "out")]
    assert _zip(["demo", *base], tmp_path).returncode == 0
    assert _zip(["tiny", *base], tmp_path).returncode == 0
    assert sorted(json.loads((tmp_path / "out" / "stores.json").read_text())["stores"]) == ["demo", "tiny"]


def test_zip_store_over_the_cap_writes_nothing_and_fails(tmp_path):
    _make_store(tmp_path / "store" / "big", {"a": b"z" * 3000, "b": b"q" * 3000})
    out = tmp_path / "out"
    r = _zip(["big", "--store-root", str(tmp_path / "store"), "--snapshot-root", str(tmp_path / "none"),
              "--out", str(out), "--max-bytes", "4096"], tmp_path)
    assert r.returncode != 0
    assert "25 MiB" in r.stderr or "limit" in r.stderr
    assert "big" in r.stderr
    assert not out.exists() or list(out.iterdir()) == []


def test_zip_store_a_failed_run_keeps_the_earlier_files(tmp_path):
    _make_store(tmp_path / "store" / "demo", {"a": b"1"})
    _make_store(tmp_path / "store" / "big", {"a": b"z" * 3000})
    base = ["--store-root", str(tmp_path / "store"), "--snapshot-root", str(tmp_path / "none"),
            "--out", str(tmp_path / "out")]
    assert _zip(["demo", *base], tmp_path).returncode == 0
    before = {p.name: p.read_bytes() for p in (tmp_path / "out").iterdir()}
    assert _zip(["big", *base, "--max-bytes", "1000"], tmp_path).returncode != 0
    assert {p.name: p.read_bytes() for p in (tmp_path / "out").iterdir()} == before


def test_zip_store_default_cap_is_25_mib():
    text = ZIP_SCRIPT.read_text(encoding="utf-8")
    assert "25 * 1024 * 1024" in text


def test_zip_store_missing_store_or_bad_name_fails_plainly(tmp_path):
    base = ["--store-root", str(tmp_path / "store"), "--snapshot-root", str(tmp_path / "none"),
            "--out", str(tmp_path / "out")]
    r = _zip(["demo", *base], tmp_path)
    assert r.returncode != 0 and "demo" in r.stderr and not (tmp_path / "out").exists()
    for bad in ("../x", "a/b", ""):
        assert _zip([bad, *base], tmp_path).returncode != 0
    assert _zip([], tmp_path).returncode != 0


def test_zip_store_cap_is_inclusive_at_the_exact_size(tmp_path):
    _make_store(tmp_path / "store" / "demo", {"a": b"1" * 500, "b": b"2" * 500})
    base = ["--store-root", str(tmp_path / "store"), "--snapshot-root", str(tmp_path / "none")]
    assert _zip(["demo", *base, "--out", str(tmp_path / "ok")], tmp_path).returncode == 0
    size = json.loads((tmp_path / "ok" / "stores.json").read_text())["stores"]["demo"]["bytes"]
    assert _zip(["demo", *base, "--out", str(tmp_path / "at"), "--max-bytes", str(size)], tmp_path).returncode == 0
    r = _zip(["demo", *base, "--out", str(tmp_path / "under"), "--max-bytes", str(size - 1)], tmp_path)
    assert r.returncode != 0 and not (tmp_path / "under").exists()
