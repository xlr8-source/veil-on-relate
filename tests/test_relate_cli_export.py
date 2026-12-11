"""S3n: a store exported with the Relate CLI 1.0.1 holds the same counts as the snapshot it was built from.

The Built on Relate page tells a visitor to open the store with the Relate CLI (R5, "Take the store"). This test does what
the visitor does: build the store from snapshots/tiny, copy it out with `relate clone` (once as a folder, once as a single
`.rl` bundle file), open each copy with `relate query --read-only`, and compare node, label and link counts with the
snapshot manifest. It also checks that `relate info` (which opens nothing) reports the same totals.

It skips, with a stated reason, when the CLI is not installed or is not version 1.0.1. It never installs anything.
The CLI is run with telemetry off and with HOME inside the test's tmp folder (tests/conftest.py already moves HOME).
"""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
from pathlib import Path

import pytest

from ubograph import snapshot as sn
from ubograph.store import Store, build_store

REPO = Path(__file__).resolve().parent.parent
TINY = REPO / "snapshots" / "tiny"
COUNTS = json.loads((TINY / "manifest.json").read_text(encoding="utf-8"))["counts"]
WANT = "1.0.1"
RELATE = shutil.which("relate")


def _env() -> dict[str, str]:
    env = dict(os.environ)
    env["DO_NOT_TRACK"] = "1"
    env["RELATE_TELEMETRY"] = "off"
    return env


def _run(args: list[str]) -> subprocess.CompletedProcess:
    return subprocess.run([RELATE, *args], capture_output=True, text=True, timeout=120, env=_env())


def _cli_version() -> str | None:
    if RELATE is None:
        return None
    m = re.search(r"v?(\d+\.\d+\.\d+)", _run(["--version"]).stdout)
    return m.group(1) if m else None


_VERSION = _cli_version()
pytestmark = pytest.mark.skipif(
    _VERSION != WANT,
    reason="the Relate CLI %s is not installed (found: %s); this test never installs it" % (WANT, _VERSION or "none"),
)


def _query(db: Path, statement: str) -> list[dict]:
    r = _run(["query", "--database", str(db), "--read-only", "--jsonl", statement])
    assert r.returncode == 0, r.stderr
    return [json.loads(line) for line in r.stdout.splitlines() if line.strip().startswith("{")]


def _counts_by_cli(db: Path) -> dict:
    nodes = {r["l"]: r["k"] for r in _query(db, "MATCH (n) RETURN labels(n)[0] AS l, count(*) AS k ORDER BY l")}
    rels = {r["t"]: r["k"] for r in _query(db, "MATCH ()-[r]->() RETURN type(r) AS t, count(*) AS k ORDER BY t")}
    return {"nodes": nodes, "rels": rels}


@pytest.fixture(scope="module")
def store_dir(tmp_path_factory) -> Path:
    out = tmp_path_factory.mktemp("export") / "tiny"
    build_store(TINY, out)
    return out


@pytest.fixture(scope="module")
def exports(store_dir, tmp_path_factory) -> dict[str, Path]:
    root = tmp_path_factory.mktemp("clones")
    folder, bundle = root / "folder", root / "tiny.rl"
    for dest in (folder, bundle):
        r = _run(["clone", str(store_dir), str(dest)])
        assert r.returncode == 0, r.stderr
    return {"folder": folder, "bundle": bundle}


@pytest.mark.parametrize("kind", ["folder", "bundle"])
def test_exported_store_counts_equal_the_snapshot(exports, kind):
    got = _counts_by_cli(exports[kind])
    meta = got["nodes"].pop("Meta")  # the one :Meta node the store builder adds; it is not a snapshot node
    assert meta == 1
    assert got["nodes"] == COUNTS["nodes"]
    assert got["rels"] == COUNTS["rels"]


@pytest.mark.parametrize("kind", ["folder", "bundle"])
def test_info_reports_the_same_totals_without_opening(exports, kind):
    r = _run(["info", "--database", str(exports[kind]), "--json"])
    assert r.returncode == 0, r.stderr
    info = json.loads(r.stdout)
    assert info["node_count"] == sum(COUNTS["nodes"].values()) + 1  # plus :Meta
    assert info["rel_count"] == sum(COUNTS["rels"].values())


def test_the_cli_and_the_python_reader_agree_on_the_original(store_dir, exports):
    with Store.open(store_dir) as s:
        meta = s.meta()
    assert meta["manifest_sha256"] == sn.manifest_sha256(TINY)
    cli = _counts_by_cli(exports["folder"])
    cli["nodes"].pop("Meta")
    assert cli == {"nodes": COUNTS["nodes"], "rels": COUNTS["rels"]}


def test_the_export_refuses_to_overwrite_and_leaves_the_source_alone(store_dir, exports):
    before = sorted(p.name for p in store_dir.rglob("*") if p.is_file())
    r = _run(["clone", str(store_dir), str(exports["folder"])])
    assert r.returncode != 0
    assert sorted(p.name for p in store_dir.rglob("*") if p.is_file()) == before
