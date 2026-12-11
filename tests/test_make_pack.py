"""17c: `make pack DB=<his.rl>` reads a .rl with the Relate CLI (read only) and writes the tab pack the Upload your .rl file button takes.

It skips, with a stated reason, when the CLI or node is missing. RELATE_CLI picks the CLI (default: `relate` on PATH). The demo-equality test
holds only when the CLI that built the shipped pack is the one used here, so it skips when versions differ.
"""
from __future__ import annotations

import gzip
import json
import os
import re
import shutil
import subprocess
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parent.parent
FIX = REPO / "tests" / "fixtures" / "byod"
DEMO_DIR = REPO / "web" / "public" / "data" / "demo"
CLI = os.environ.get("RELATE_CLI") or shutil.which("relate")
NODE = shutil.which("node") or str(Path.home() / ".local/node/bin/node")
MAKE = shutil.which("make")

pytestmark = pytest.mark.skipif(not (CLI and MAKE and Path(NODE).exists()), reason="needs relate, make and node")


def _env() -> dict[str, str]:
    env = dict(os.environ)
    env.update({"DO_NOT_TRACK": "1", "RELATE_TELEMETRY": "off", "RELATE_CLI": str(CLI)})
    env["PATH"] = f"{Path(NODE).parent}:{env['PATH']}"
    return env


def _pack(db: Path, out: Path) -> subprocess.CompletedProcess:
    return subprocess.run([MAKE, "pack", f"DB={db}", f"PACK_DIR={out}"], cwd=REPO, capture_output=True, text=True, timeout=300, env=_env())


def _cli(db: Path, text: str) -> list[dict]:
    r = subprocess.run([str(CLI), "--database", str(db), "--read-only", "--jsonl", "--max-rows", "0", "-c", text], capture_output=True, text=True, timeout=120, env=_env())
    assert r.returncode == 0, r.stderr
    return [json.loads(x) for x in r.stdout.splitlines() if x.strip()]


def _version(cli: str) -> str:
    out = subprocess.run([cli, "--version"], capture_output=True, text=True, env=_env()).stdout
    m = re.search(r"v(\d+\.\d+\.\d+)", out)
    return m.group(1) if m else "?"


def _written(out: Path) -> list[Path]:
    return sorted(out.glob("store-*.jsonl.gz")) if out.exists() else []


def test_small_valid_file_gives_a_pack_with_the_cli_figures(tmp_path: Path) -> None:
    r = _pack(FIX / "small.rl", tmp_path / "packs")
    assert r.returncode == 0, r.stdout + r.stderr
    files = _written(tmp_path / "packs")
    assert len(files) == 1
    assert files[0].name in r.stdout  # the name is printed
    lines = [json.loads(x) for x in gzip.decompress(files[0].read_bytes()).decode().splitlines()]
    got: dict[str, int] = {}
    for label, _row in lines:
        got[label] = got.get(label, 0) + 1
    want_nodes = {r_["l"][0]: r_["c"] for r_ in _cli(FIX / "small.rl", "MATCH (n) WHERE NOT n:Meta RETURN [x IN labels(n) WHERE x <> 'Named'] AS l, count(*) AS c")}
    want_links = {r_["t"]: r_["c"] for r_ in _cli(FIX / "small.rl", "MATCH ()-[r]->() RETURN type(r) AS t, count(*) AS c")}
    assert {k: v for k, v in got.items() if k != "Meta"} == {**want_nodes, **want_links}
    assert got["Meta"] == 1
    assert "stack" not in r.stderr.lower()


def test_wrong_schema_gives_the_plain_message_and_no_file(tmp_path: Path) -> None:
    out = tmp_path / "packs"
    r = _pack(FIX / "wrong-schema.rl", out)
    assert r.returncode != 0
    text = r.stdout + r.stderr
    assert "The data has no Company nodes. Explore needs the label Company." in text
    assert "The data has no CONTROLS links. Explore needs the link type CONTROLS." in text
    assert "Traceback" not in text and "    at " not in text
    assert _written(out) == []
    assert not out.exists() or list(out.iterdir()) == []


def test_missing_database_is_a_plain_message(tmp_path: Path) -> None:
    out = tmp_path / "packs"
    r = _pack(tmp_path / "nothing.rl", out)
    assert r.returncode != 0
    assert "Traceback" not in r.stdout + r.stderr and "    at " not in r.stdout + r.stderr
    assert "nothing.rl" in r.stdout + r.stderr
    assert _written(out) == []


def test_no_db_prints_usage() -> None:
    r = subprocess.run([MAKE, "pack"], cwd=REPO, capture_output=True, text=True, env=_env())
    assert r.returncode != 0
    assert "usage: make pack DB=" in r.stdout + r.stderr


def test_demo_pack_has_the_same_lines_as_the_shipped_pack_but_built_at(tmp_path: Path) -> None:
    shipped = json.loads((DEMO_DIR / "tab-store.json").read_text(encoding="utf-8"))
    if _version(str(CLI)) != shipped["relate"]:
        pytest.skip(f"the CLI is {_version(str(CLI))} and the shipped pack was built with {shipped['relate']}")
    out = tmp_path / "packs"
    r = _pack(DEMO_DIR / "relate-demo.rl", out)
    assert r.returncode == 0, r.stdout + r.stderr
    files = _written(out)
    assert len(files) == 1
    mine = gzip.decompress(files[0].read_bytes())
    ship = gzip.decompress((DEMO_DIR / shipped["pack"]["path"]).read_bytes())
    # The only difference allowed is the Meta line's built_at: the shipped pack says the snapshot's created_at (16 Nov), the .rl says when it was
    # built (22 Nov), and a .rl is all `make pack` has. Everything else, 15,625 lines, is the same bytes.
    built = re.search(rb'"built_at":"([^"]+)"', mine.splitlines()[-1]).group(1)
    shipped_built = re.search(rb'"built_at":"([^"]+)"', ship.splitlines()[-1]).group(1)
    assert mine.replace(built, shipped_built) == ship
    assert mine.splitlines()[:-1] == ship.splitlines()[:-1]
    # and the same .rl gives the same file every time
    again = tmp_path / "again"
    assert _pack(DEMO_DIR / "relate-demo.rl", again).returncode == 0
    assert _written(again)[0].read_bytes() == files[0].read_bytes()
