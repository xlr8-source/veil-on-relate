"""Public demo export checks, including a real read-only native reopen."""
import csv
import importlib.util
import io
import json
import re
import shutil
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

import pytest

from ubograph import snapshot
from ubograph.download import DROPS, CSV_NAMES, MAX_BYTES, build_download, public_rows, sha256
from ubograph.store import Store, store_counts

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "snapshots/demo"
DEMO = ROOT / "web/public/data/demo"
GOLDEN = ROOT / "contracts/golden/demo_download.json"


TEXT = (".txt", ".csv", ".jsonl", ".json")
PERSONAL = re.compile(rb"/home/|/Users/|/mnt/")
WINDOWS = re.compile(rb"[A-Za-z]:\\")


# The tab pack ships these two Person keys (owner call #624, D-56). The public ZIP and its store stay redacted without them:
# the call covered the tab pack only, so the ZIP, its digest and the golden file did not change. Any other key must be
# dropped from both.
ZIP_ONLY_DROPS = {"Person": ("country_of_residence", "nationality")}


def tab_drops():
    return {k: [x for x in v if x not in ZIP_ONLY_DROPS.get(k, ())] for k, v in DROPS.items()}


def dropped_keys(archive, dropped):
    """The CSV headers and the JSON keys of the ZIP's tables that carry a field the public projection removes."""
    found = []
    for name in archive.namelist():
        if name.startswith("csv/"):
            kind = next(k for k, v in CSV_NAMES.items() if f"csv/{v}.csv" == name)
            header = next(csv.reader(io.StringIO(archive.read(name).decode())))
            found += [f"{name}: {key}" for key in header if key in dropped.get(kind, ())]
        elif name.startswith("jsonl/"):
            for line in archive.read(name).splitlines():
                row = json.loads(line)
                found += [f"{name}: {key}" for key in dropped.get(row["type"], ()) if key in row]
    return found


def checker():
    spec = importlib.util.spec_from_file_location("check_secrets_for_members", ROOT / "tools/check_secrets.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def scan_members(archive, dropped):
    """The ZIP's raw bytes are compressed, so the two secret scanners cannot read it; this is the scan they stand in for.
    The key patterns and any loaded key of tools/check_secrets.py run over every member's name and decompressed bytes. No member
    name or text member holds an email-like string; no member holds an absolute path or a dropped field. Binary members skip the
    email test only (random bytes can spell a short pattern; a 32 hex run or a key prefix cannot)."""
    keys = checker()
    needles = keys.loaded_values()
    for number, name in enumerate(archive.namelist()):
        data = archive.read(name)
        for what, blob in (("name", name.encode()), ("content", data)):
            assert not (hits := keys.scan_blob(blob, needles)), f"member {number} {what} holds {sorted(hits)}"
        assert "@" not in name, f"member {number} name holds an email-like string"
        assert not PERSONAL.search(data), f"{name} holds an absolute path"
        if name.endswith(TEXT) or name == "SHA256SUMS" or name.endswith("manifest.json"):
            assert b"@" not in data, f"{name} holds an email-like string"
            assert not WINDOWS.search(data), f"{name} holds a drive path"
    assert dropped_keys(archive, dropped) == []


def test_download_rows_and_read_only_store(tmp_path):
    metadata = json.loads(GOLDEN.read_text())
    assert json.loads((DEMO / "meta.json").read_text())["download"] == metadata
    desc = json.loads((DEMO / "tab-store.json").read_text())
    assert tab_drops() == desc["dropped"]
    file = DEMO / metadata["file"]
    assert file.stat().st_size == metadata["bytes"] <= MAX_BYTES
    assert sha256(file.read_bytes()) == metadata["sha256"]
    assert list((DEMO / "download").glob("relate-demo-world-*.zip")) == [file]  # a rebuild never leaves the old ZIP to ship
    snap = snapshot.read_snapshot(SOURCE)
    projected = public_rows(snap)
    with ZipFile(file) as archive:
        assert archive.namelist() == sorted(archive.namelist())
        parts = [name for name in archive.namelist() if name.endswith(".parquet")]
        assert parts and all(re.fullmatch(r"store/(nodes|relationships)/\d+-\d+\.parquet", name) for name in parts)
        assert all(info.date_time == (1980, 1, 1, 0, 0, 0) for info in archive.infolist())
        for line in archive.read("SHA256SUMS").decode().splitlines():
            digest, path = line.split("  ", 1)
            assert sha256(archive.read(path)) == digest
        for section, groups in (("nodes", projected.nodes), ("edges", projected.rels)):
            actual = [json.loads(line) for line in archive.read(f"jsonl/{section}.jsonl").splitlines()]
            assert actual == [{"type": label, **r} for label, rows in sorted(groups.items()) for r in rows]
        for label, rows in {**projected.nodes, **projected.rels}.items():
            csv_rows = list(csv.DictReader(io.StringIO(archive.read(f"csv/{CSV_NAMES[label]}.csv").decode())))
            assert len(csv_rows) == len(rows)
            for csv_row, row in zip(csv_rows, rows, strict=True):
                assert {key: value for key, value in csv_row.items() if value != ""} == {
                    k: v if isinstance(v, str) else json.dumps(v, ensure_ascii=False) for k, v in row.items() if v != ""
                }
        scan_members(archive, DROPS)
        archive.extractall(tmp_path)

    with Store.open(tmp_path / "store", read_only=True) as store:
        assert store_counts(store) == snap.manifest["counts"]
        assert store.meta()["manifest_sha256"] == snapshot.manifest_sha256(SOURCE)
        for label, rows in {**projected.nodes, **projected.rels}.items():
            node = label in projected.nodes
            match = f"(n:{label})" if node else f"(a)-[n:{label}]->(b)"
            fields = sorted({k for row in rows for k in row}.difference({"src", "dst"}))
            columns = [f"n.{k} AS {k}" for k in fields]
            if not node:
                columns += ["a.id AS src", "b.id AS dst"]
            for k in DROPS.get(label, ()):
                columns.append(f"n.{k} AS {k}")
            actual = store.run_cypher(f"MATCH {match} RETURN {', '.join(columns)} ORDER BY id", row_cap=len(rows))
            assert len(actual) == len(rows)
            for got, want in zip(actual, rows, strict=True):
                assert all(got.get(key) == value for key, value in want.items())
                assert all(got[key] is None for key in DROPS.get(label, ()))


def test_rebuild_has_the_pinned_digest(tmp_path):
    (tmp_path / "download").mkdir()
    shutil.copyfile(DEMO / "download/README.txt", tmp_path / "download/README.txt")
    shutil.copyfile(DEMO / "meta.json", tmp_path / "meta.json")
    stale = tmp_path / "download/relate-demo-world-00000000.zip"
    stale.write_bytes(b"an older build")
    record = build_download(SOURCE, tmp_path, tmp_path / "golden.json")
    assert record == json.loads(GOLDEN.read_text())
    assert list((tmp_path / "download").glob("relate-demo-world-*.zip")) == [tmp_path / record["file"]]  # the older ZIP is removed
    assert (tmp_path / record["file"]).read_bytes() == (DEMO / record["file"]).read_bytes()


# built from parts so this file matches none of the secret scans; each plant must go red for its own reason
KEY = "0123456789abcdef" * 2
MAIL = "probe" + "@" + "test.invalid"
PLANTS = {
    "a key in a text member": ({"jsonl/nodes.jsonl": KEY.encode()}, "content holds .*API key"),
    "a key in a binary member": ({"store/nodes/0-1.parquet": b"\x00\xff" + KEY.encode() + b"\x01"}, "content holds .*API key"),
    "a key in a member name": ({f"store/nodes/0-1-{KEY}.parquet": b"rows"}, "name holds .*API key"),
    "an Anthropic style key": ({"README.txt": ("sk-" + "ant-" + "x" * 24).encode()}, "content holds .*anthropic-style key"),
    "an email in a text member": ({"csv/persons.csv": MAIL.encode()}, "persons.csv holds an email-like string"),
    "an email in a member name": ({f"store/{MAIL}": b"rows"}, "name holds an email-like string"),
    "an absolute path in a binary member": ({"store/wal/00000002.log": b"/home/probe"}, "holds an absolute path"),
}


def zip_of(members):
    out = io.BytesIO()
    with ZipFile(out, "w") as archive:
        for name, data in members.items():
            archive.writestr(name, data, compress_type=ZIP_DEFLATED)
    return ZipFile(io.BytesIO(out.getvalue()))


@pytest.mark.parametrize("members, reason", PLANTS.values(), ids=PLANTS.keys())
def test_member_scan_goes_red_on_a_planted_member(members, reason):
    with zip_of(members) as archive, pytest.raises(AssertionError, match=reason):
        scan_members(archive, {})


def test_member_scan_lets_clean_members_through():
    # a binary member may hold email-like bytes; a SHA-256 digest is 64 hex, not a 32 hex key
    clean = {"README.txt": b"Invented data.\n", "SHA256SUMS": f"{sha256(b'rows')}  README.txt\n".encode(),
             "store/nodes/0-262144.parquet": b"\x8ab" + b"@" + b"Z1Fi.cj\xff"}
    with zip_of(clean) as archive:
        scan_members(archive, {})
