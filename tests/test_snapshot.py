import copy
import gzip
import hashlib
import json
from pathlib import Path

import pytest

from ubograph import snapshot as sn
from ubograph.config import SecretLeak

import canary


def company(n, **kw):
    row = {"id": "c:ZZ0000%02d" % n, "number": "ZZ0000%02d" % n, "name": "Test %d Ltd" % n, "status": "active",
           "category": "private-limited-company", "incorporated": "2015-03-02", "sic": ["47110"],
           "origin": "united-kingdom", "address_shared": "1", "statements": [], "exempt": False,
           "accounts": None, "officers_status": "fetched"}
    row.update(kw)
    return row


def person(n, **kw):
    row = {"id": "p:P%d" % n, "display": "Person A", "kind": "individual"}
    row.update(kw)
    return row


def controls(n, src, dst, **kw):
    row = {"id": "r:%03d" % n, "src": src, "dst": dst, "strength": 3, "bands": ["shares_75_100"],
           "held_via": ["direct"], "notified_on": None}
    row.update(kw)
    return row


def basic():
    nodes = {"Company": [company(2), company(1)], "Entity": [], "Person": [person(1)]}
    rels = {"CONTROLS": [controls(1, "p:P1", "c:ZZ000001")], "MAYBE_SAME": [], "OFFICER_OF": []}
    return nodes, rels


def write(tmp_path, nodes=None, rels=None, **kw):
    n, r = basic()
    args = dict(name="t", kind="invented", preset="tiny", nodes=nodes or n, rels=rels or r,
                created_at="2026-11-15T00:00:00Z", builder={"version": "0.1.0", "git_commit": None},
                officers_source="invented")
    args.update(kw)
    out = tmp_path / "snap"
    manifest = sn.write_snapshot(out, **args)
    return out, manifest


def test_round_trip(tmp_path):
    out, manifest = write(tmp_path)
    assert manifest["format"] == "ubograph-snapshot/1"
    assert sorted(p.name for p in (out / "nodes").iterdir()) == ["Company.jsonl", "Entity.jsonl", "Person.jsonl"]
    assert sorted(p.name for p in (out / "rels").iterdir()) == ["CONTROLS.jsonl", "MAYBE_SAME.jsonl", "OFFICER_OF.jsonl"]
    snap = sn.read_snapshot(out)
    assert [c["id"] for c in snap.nodes["Company"]] == ["c:ZZ000001", "c:ZZ000002"]  # sorted by id on write
    assert snap.rels["CONTROLS"][0]["src"] == "p:P1"
    assert snap.manifest == manifest
    assert manifest["counts"] == {"nodes": {"Company": 2, "Entity": 0, "Person": 1},
                                  "rels": {"CONTROLS": 1, "MAYBE_SAME": 0, "OFFICER_OF": 0}}
    assert manifest["officers"]["companies"] == {"fetched": 2, "not_fetched": 0, "failed": 0}
    assert sn.integrity_problems(snap) == []


def test_more_than_25_bands_round_trip(tmp_path):
    n, r = basic()
    r["CONTROLS"][0].update(strength=1, bands=["shares_more_than_25", "votes_more_than_25"], held_via=["overseas_entity"])
    out, _ = write(tmp_path, nodes=n, rels=r)
    snap = sn.read_snapshot(out)
    assert snap.rels["CONTROLS"][0]["bands"] == ["shares_more_than_25", "votes_more_than_25"]
    assert sn.integrity_problems(snap) == []


def test_writer_is_deterministic(tmp_path):
    a, _ = write(tmp_path)
    b_dir = tmp_path / "snap2"
    n, r = basic()
    sn.write_snapshot(b_dir, name="t", kind="invented", preset="tiny", nodes=n, rels=r,
                      created_at="2026-11-15T00:00:00Z", builder={"version": "0.1.0", "git_commit": None},
                      officers_source="invented")
    assert sn.manifest_sha256(a) == sn.manifest_sha256(b_dir)


def test_gz_round_trip_and_named_in_manifest(tmp_path):
    out, manifest = write(tmp_path, gz=True)
    paths = [f["path"] for f in manifest["files"]]
    assert "nodes/Company.jsonl.gz" in paths
    assert (out / "nodes" / "Company.jsonl.gz").is_file()
    assert sn.read_snapshot(out).nodes["Company"][0]["id"] == "c:ZZ000001"
    # gzip header carries no timestamp, so the bytes (and the sha) are reproducible
    assert gzip.decompress((out / "nodes" / "Company.jsonl.gz").read_bytes()).startswith(b"{")


def test_unknown_key_rejected_on_read(tmp_path):
    out, _ = write(tmp_path)
    f = out / "nodes" / "Person.jsonl"
    row = json.loads(f.read_text().splitlines()[0])
    row["name"] = "Real Name"
    f.write_text(json.dumps(row) + "\n")
    with pytest.raises(sn.SnapshotError):
        sn.read_snapshot(out, verify_files=False)


def test_unknown_key_rejected_on_write(tmp_path):
    n, r = basic()
    n["Person"][0]["name"] = "Real Name"
    with pytest.raises(sn.SnapshotError):
        write(tmp_path, nodes=n, rels=r)


def test_missing_key_rejected(tmp_path):
    n, r = basic()
    del n["Company"][0]["officers_status"]
    with pytest.raises(sn.SnapshotError):
        write(tmp_path, nodes=n, rels=r)


def test_missing_accounts_key_rejected(tmp_path):
    n, r = basic()
    del n["Company"][0]["accounts"]
    with pytest.raises(sn.SnapshotError):
        write(tmp_path, nodes=n, rels=r)


@pytest.mark.parametrize("slug", [None, *sn.ACCOUNTS_SLUGS])
def test_every_accounts_slug_and_null_is_accepted(tmp_path, slug):
    n, r = basic()
    n["Company"][0]["accounts"] = slug
    write(tmp_path, nodes=n, rels=r)


def test_company_district_optional_and_shaped(tmp_path):
    # absent, null and a valid outward code pass (design 4.4); lower case, a full postcode and other shapes fail
    n, r = basic()
    write(tmp_path / "absent", nodes=n, rels=r)  # tiny rows omit the key
    for i, good in enumerate([None, "M1", "SW1A", "E14", "EC1A", "B33", "W1D"]):
        n, r = basic()
        n["Company"][0]["district"] = good
        out, _ = write(tmp_path / ("ok%d" % i), nodes=n, rels=r)
        row = {c["id"]: c for c in sn.read_snapshot(out).nodes["Company"]}[n["Company"][0]["id"]]
        assert row["district"] == good
    for i, bad in enumerate(["m1", "M1 1AA", "", "M", "123", "M1A1", "ABC1", "M1a", " M1", "M1\n", 7, ["M1"], False]):
        n, r = basic()
        n["Company"][0]["district"] = bad
        with pytest.raises(sn.SnapshotError):
            write(tmp_path / ("bad%d" % i), nodes=n, rels=r)


def test_company_district_in_json_schema_is_optional_and_shaped():
    from jsonschema import Draft202012Validator
    schema = json.loads((Path(__file__).resolve().parent.parent / "contracts" / "snapshot.schema.json").read_text())
    v = Draft202012Validator({"$ref": "#/$defs/Company", "$defs": schema["$defs"]})
    base = sn.read_snapshot(Path(__file__).resolve().parent.parent / "snapshots" / "tiny").nodes["Company"][0]
    assert "district" not in base and v.is_valid(base) and "district" not in schema["$defs"]["Company"]["required"]
    assert v.is_valid(dict(base, district=None)) and v.is_valid(dict(base, district="M1"))
    assert not v.is_valid(dict(base, district="m1")) and not v.is_valid(dict(base, district="M1 1AA"))


@pytest.mark.parametrize("mutate", [
    lambda n, r: n["Company"][0].update(status="Active!"),
    lambda n, r: n["Company"][0].update(incorporated="2015-13-40"),
    lambda n, r: n["Company"][0].update(address_shared="3"),
    lambda n, r: n["Company"][0].update(accounts="Micro Entity"),  # a slug from sn.ACCOUNTS_SLUGS or null
    lambda n, r: n["Company"][0].update(accounts="gigantic"),
    lambda n, r: n["Company"][0].update(accounts=""),
    lambda n, r: n["Company"][0].update(accounts=3),
    lambda n, r: n["Company"][0].update(id="c:ZZ999999"),  # id must equal c:<number>
    lambda n, r: n["Person"][0].update(display="Jane Smith"),  # display is a letter label, never a name
    lambda n, r: n["Person"][0].update(kind="owner"),
    lambda n, r: r["CONTROLS"][0].update(strength=4),
    lambda n, r: r["CONTROLS"][0].update(strength=1.5),
    lambda n, r: r["CONTROLS"][0].update(strength=True),
    lambda n, r: r["CONTROLS"][0].update(bands=["shares_99_100"]),
    lambda n, r: r["CONTROLS"][0].update(held_via=["telepathy"]),
    lambda n, r: r["CONTROLS"][0].update(dst="p:P1"),  # a CONTROLS rel always ends on a Company
    lambda n, r: r["CONTROLS"][0].update(id="x:001"),
    lambda n, r: r["CONTROLS"][0].update(id="c:ZZ000001"),  # wrong prefix for the type
])
def test_bad_rows_rejected(tmp_path, mutate):
    n, r = basic()
    mutate(n, r)
    with pytest.raises(sn.SnapshotError):
        write(tmp_path, nodes=n, rels=r)


def test_duplicate_ids_rejected(tmp_path):
    n, r = basic()
    n["Company"].append(company(1))
    with pytest.raises(sn.SnapshotError):
        write(tmp_path, nodes=n, rels=r)


def test_sha_checked_on_read(tmp_path):
    out, _ = write(tmp_path)
    f = out / "nodes" / "Company.jsonl"
    f.write_bytes(f.read_bytes() + b"\n")
    with pytest.raises(sn.SnapshotError, match="sha256"):
        sn.read_snapshot(out)


def test_counts_checked_on_read(tmp_path):
    out, manifest = write(tmp_path)
    manifest["counts"]["nodes"]["Company"] = 99
    (out / "manifest.json").write_text(json.dumps(manifest))
    with pytest.raises(sn.SnapshotError, match="count"):
        sn.read_snapshot(out)


def test_row_counts_in_files_block_checked(tmp_path):
    out, manifest = write(tmp_path)
    for f in manifest["files"]:
        if f["label"] == "Company":
            f["rows"] = 5
    (out / "manifest.json").write_text(json.dumps(manifest))
    with pytest.raises(sn.SnapshotError):
        sn.read_snapshot(out)


def test_unsorted_file_rejected(tmp_path):
    out, manifest = write(tmp_path)
    f = out / "nodes" / "Company.jsonl"
    lines = f.read_text().splitlines()
    f.write_text("\n".join(reversed(lines)) + "\n")
    with pytest.raises(sn.SnapshotError, match="sorted"):
        sn.read_snapshot(out, verify_files=False)


def test_officers_block_counts_must_match_rows(tmp_path):
    out, manifest = write(tmp_path)
    manifest["officers"]["companies"]["fetched"] = 7
    (out / "manifest.json").write_text(json.dumps(manifest))
    with pytest.raises(sn.SnapshotError, match="officers"):
        sn.read_snapshot(out)


def test_format_string_checked(tmp_path):
    out, manifest = write(tmp_path)
    manifest["format"] = "ubograph-snapshot/2"
    (out / "manifest.json").write_text(json.dumps(manifest))
    with pytest.raises(sn.SnapshotError, match="format"):
        sn.read_snapshot(out)


def test_non_invented_kind_and_source_are_rejected(tmp_path):
    with pytest.raises(sn.SnapshotError):
        write(tmp_path, kind="real", preset="1k")
    with pytest.raises(sn.SnapshotError):
        write(tmp_path, source={"x": 1})


def test_snapshot_manifest_has_no_live_source_metadata(tmp_path):
    source = {"company_file": {"name": "c.zip", "date": "2026-11-01", "sha256": "0" * 64},
              "psc_files": [{"name": "p1.zip", "sha256": "1" * 64}], "psc_snapshot_date": "2026-11-14",
              "attribution": "Contains public sector information licensed under the Open Government Licence v3.0. "
                             "Not endorsed by UK register.",
              "terms_url": "https://www.gov.uk/guidance/companies-house-data-products"}
    with pytest.raises(sn.SnapshotError):
        write(tmp_path, kind="invented", preset="tiny", source=source)
    out, manifest = write(tmp_path, kind="invented", preset="tiny")
    text = (out / "manifest.json").read_text()
    assert manifest["source"] is None
    assert "hmac" not in text.lower()
    assert str(tmp_path) not in text  # the manifest names files by base name only, never a directory path


def test_persons_counts_mode(tmp_path):
    n, r = basic()
    n["Person"] = []
    r["CONTROLS"] = []
    n["Company"][0].update(individual_controllers=1, individual_officers=0)
    n["Company"][1].update(individual_controllers=0, individual_officers=2)
    out, manifest = write(tmp_path, nodes=n, rels=r, persons="counts")
    assert manifest["privacy"]["persons"] == "counts"
    assert sn.read_snapshot(out).nodes["Company"][0]["individual_controllers"] == 0
    # scoped mode forbids the count keys; counts mode requires them and forbids persons
    n2, r2 = basic()
    n2["Company"][0].update(individual_controllers=1, individual_officers=0)
    with pytest.raises(sn.SnapshotError):
        write(tmp_path / "b", nodes=n2, rels=r2)
    n3, r3 = basic()
    with pytest.raises(sn.SnapshotError):
        write(tmp_path / "c", nodes=n3, rels=r3, persons="counts")


def test_writer_refuses_a_leaked_key(tmp_path, monkeypatch):
    from ubograph import config

    config.register_secret(canary.CANARY_ANTHROPIC)
    n, r = basic()
    n["Company"][0]["name"] = "Leaky " + canary.CANARY_ANTHROPIC
    with pytest.raises(SecretLeak) as e:
        write(tmp_path, nodes=n, rels=r)
    assert canary.CANARY_ANTHROPIC not in str(e.value)
    assert not (tmp_path / "snap").exists() or not any((tmp_path / "snap").iterdir())


def test_refuses_to_overwrite(tmp_path):
    out, _ = write(tmp_path)
    n, r = basic()
    with pytest.raises(FileExistsError):
        sn.write_snapshot(out, name="t", kind="invented", preset="tiny", nodes=n, rels=r)
    sn.write_snapshot(out, name="t", kind="invented", preset="tiny", nodes=n, rels=r, overwrite=True,
                      created_at="2026-11-15T00:00:00Z")


def test_integrity_problems_found(tmp_path):
    n, r = basic()
    r["CONTROLS"].append(controls(2, "c:ZZ000099", "c:ZZ000001"))  # dangling source
    r["CONTROLS"].append(controls(3, "p:P1", "c:ZZ000002"))  # person with two rels
    out, _ = write(tmp_path, nodes=n, rels=r)
    problems = sn.integrity_problems(sn.read_snapshot(out))
    assert any("ZZ000099" in p for p in problems)
    assert any("p:P1" in p and "exactly one" in p for p in problems)


def test_manifest_sha256_is_file_hash(tmp_path):
    out, _ = write(tmp_path)
    assert sn.manifest_sha256(out) == hashlib.sha256((out / "manifest.json").read_bytes()).hexdigest()


# ---- S-1: the reader splits only on "\n" ----

@pytest.mark.parametrize("ch", ["\u0085", " ", " "])
def test_round_trip_with_odd_line_break_characters_in_a_name(tmp_path, ch):
    n, r = basic()
    n["Company"][0]["name"] = "Odd Name%sLtd" % ch
    out, _ = write(tmp_path, nodes=n, rels=r)
    snap = sn.read_snapshot(out)
    assert [c["name"] for c in snap.nodes["Company"] if c["id"] == n["Company"][0]["id"]] == ["Odd Name%sLtd" % ch]
    assert len(snap.nodes["Company"]) == 2


def test_reader_rejects_a_file_without_the_final_newline(tmp_path):
    out, _ = write(tmp_path)
    f = out / "nodes" / "Person.jsonl"
    f.write_bytes(f.read_bytes().rstrip(b"\n"))
    with pytest.raises(sn.SnapshotError, match="newline"):
        sn.read_snapshot(out, verify_files=False)


def test_reader_rejects_a_carriage_return(tmp_path):
    out, _ = write(tmp_path)
    f = out / "nodes" / "Person.jsonl"
    f.write_bytes(f.read_bytes().replace(b"\n", b"\r\n"))
    with pytest.raises(sn.SnapshotError, match="carriage return"):
        sn.read_snapshot(out, verify_files=False)


# ---- decompression bomb cap (S0-sec) ----

def _swap_gz_blob(out, rel, blob):
    """Replace one .gz file and fix its sha256 in the manifest, so the bomb gets past the checksum."""
    import hashlib as _h
    (out / rel).write_bytes(blob)
    mpath = out / "manifest.json"
    m = json.loads(mpath.read_text(encoding="utf-8"))
    for f in m["files"]:
        if f["path"] == rel:
            f["sha256"] = _h.sha256(blob).hexdigest()
    mpath.write_text(json.dumps(m, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def _zeros_gz(n_bytes):
    import io
    buf = io.BytesIO()
    with gzip.GzipFile(fileobj=buf, mode="wb", mtime=0, compresslevel=1) as g:
        chunk = b"\0" * (1 << 20)
        for _ in range(n_bytes >> 20):
            g.write(chunk)
    return buf.getvalue()


def test_gzip_bomb_beyond_the_manifest_limit_is_refused_without_inflating_it(tmp_path):
    import tracemalloc
    out, _ = write(tmp_path, gz=True)
    bomb = _zeros_gz(96 << 20)  # ~96 MB of output from ~100 KB on disk
    assert len(bomb) < (1 << 20)
    _swap_gz_blob(out, "nodes/Company.jsonl.gz", bomb)
    tracemalloc.start()
    try:
        with pytest.raises(sn.SnapshotError, match="Company.jsonl.gz"):
            sn.read_snapshot(out)
        peak = tracemalloc.get_traced_memory()[1]
    finally:
        tracemalloc.stop()
    assert peak < 16 << 20, "peak %d bytes: the bomb was inflated" % peak


def test_gzip_past_the_row_limit_is_refused_and_within_it_is_read(tmp_path, monkeypatch):
    out, manifest = write(tmp_path, gz=True)
    monkeypatch.setattr(sn, "MAX_ROW_BYTES", 10)
    rel = "nodes/Company.jsonl.gz"
    rows = next(f["rows"] for f in manifest["files"] if f["path"] == rel)
    assert rows == 2
    raw = gzip.decompress((out / rel).read_bytes())
    assert len(raw) > rows * 10
    with pytest.raises(sn.SnapshotError, match="larger than"):
        sn.read_snapshot(out)
    monkeypatch.setattr(sn, "MAX_ROW_BYTES", len(raw))  # limit is now at least the real size
    sn.read_snapshot(out)


def test_gzip_hard_maximum_per_file_applies(tmp_path, monkeypatch):
    out, _ = write(tmp_path, gz=True)
    monkeypatch.setattr(sn, "HARD_MAX_FILE_BYTES", 16)
    with pytest.raises(sn.SnapshotError, match="larger than"):
        sn.read_snapshot(out)


def test_corrupt_gzip_is_a_snapshot_error(tmp_path):
    out, _ = write(tmp_path, gz=True)
    _swap_gz_blob(out, "nodes/Company.jsonl.gz", b"not gzip at all")
    with pytest.raises(sn.SnapshotError, match="Company.jsonl.gz"):
        sn.read_snapshot(out)
    good = (out / "nodes" / "Person.jsonl.gz").read_bytes()
    _swap_gz_blob(out, "nodes/Company.jsonl.gz", good[:-6])  # truncated stream
    with pytest.raises(sn.SnapshotError, match="Company.jsonl.gz"):
        sn.read_snapshot(out)


def test_tiny_gz_snapshot_still_round_trips(tmp_path):
    out, _ = write(tmp_path, gz=True)
    snap = sn.read_snapshot(out)
    assert [c["id"] for c in snap.nodes["Company"]] == ["c:ZZ000001", "c:ZZ000002"]


# ---- decompression bomb, second pass (S0-sec-fix): newline payloads and lying manifests ----

def _newlines_gz(n_bytes):
    import io
    buf = io.BytesIO()
    with gzip.GzipFile(fileobj=buf, mode="wb", mtime=0, compresslevel=1) as g:
        chunk = b"\n" * (1 << 20)
        for _ in range(n_bytes >> 20):
            g.write(chunk)
    return buf.getvalue()


def _lie_about_rows(out, rel, rows):
    """Make the manifest claim `rows` rows for one file (entry and count agree, so the manifest cross-checks pass)."""
    mpath = out / "manifest.json"
    m = json.loads(mpath.read_text(encoding="utf-8"))
    for f in m["files"]:
        if f["path"] == rel:
            f["rows"] = rows
            m["counts"]["nodes" if f["kind"] == "node" else "rels"][f["label"]] = rows
    mpath.write_text(json.dumps(m, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")


def _peak_of_refusal(out, match):
    import tracemalloc
    tracemalloc.start()
    try:
        with pytest.raises(sn.SnapshotError, match=match):
            sn.read_snapshot(out)
        return tracemalloc.get_traced_memory()[1]
    finally:
        tracemalloc.stop()


def test_hard_maximum_per_file_is_256_mib():
    assert sn.HARD_MAX_FILE_BYTES == 256 << 20


def test_newline_bomb_with_a_lying_manifest_is_refused_with_bounded_memory(tmp_path):
    out, _ = write(tmp_path, gz=True)
    bomb = _newlines_gz(8 << 20)  # 8 MiB of "\n" from a few KiB on disk; allowed by the lie below
    assert len(bomb) < (64 << 10)
    _swap_gz_blob(out, "nodes/Company.jsonl.gz", bomb)
    _lie_about_rows(out, "nodes/Company.jsonl.gz", 100_000)  # limit = min(100000 * 16 KiB, hard max) = 256 MiB
    # Bound: 4 MiB, half of the output. The reader must stop on the newline count after the first 1 MiB step; the old
    # reader inflated all 8 MiB, copied it, decoded it and split it (about 100 MiB of peak).
    peak = _peak_of_refusal(out, "Company.jsonl.gz")
    assert peak < 4 << 20, "peak %d bytes" % peak


def test_newline_payload_exactly_at_the_limit_is_refused_with_bounded_memory(tmp_path, monkeypatch):
    out, _ = write(tmp_path, gz=True)
    monkeypatch.setattr(sn, "MAX_ROW_BYTES", 4 << 20)  # rows=2 so the limit is 8 MiB
    _swap_gz_blob(out, "nodes/Company.jsonl.gz", _newlines_gz(8 << 20))  # output is exactly the limit
    peak = _peak_of_refusal(out, "Company.jsonl.gz")
    assert peak < 4 << 20, "peak %d bytes for a payload of 8 MiB" % peak


def test_more_newlines_than_the_manifest_rows_plus_one_stops_the_stream(tmp_path):
    out, _ = write(tmp_path, gz=True)
    rel = "nodes/Company.jsonl.gz"
    raw = gzip.decompress((out / rel).read_bytes())
    assert raw.count(b"\n") == 2
    _swap_gz_blob(out, rel, gzip.compress(raw + b"\n" * 5, mtime=0))
    with pytest.raises(sn.SnapshotError, match="more lines than the manifest"):
        sn.read_snapshot(out)


def test_one_extra_row_is_still_reported_by_the_row_count_check(tmp_path):
    out, _ = write(tmp_path, gz=True)
    rel = "nodes/Company.jsonl.gz"
    raw = gzip.decompress((out / rel).read_bytes())
    extra = (json.dumps(company(3), separators=(",", ":")) + "\n").encode()
    _swap_gz_blob(out, rel, gzip.compress(raw + extra, mtime=0))
    with pytest.raises(sn.SnapshotError, match="has 3 rows, the manifest says 2"):
        sn.read_snapshot(out)


def test_invalid_utf8_is_a_snapshot_error(tmp_path):
    out, _ = write(tmp_path)
    f = out / "nodes" / "Person.jsonl"
    f.write_bytes(b'{"id":"p:P1","display":"\xff\xfe"}\n')
    with pytest.raises(sn.SnapshotError, match="UTF-8"):
        sn.read_snapshot(out, verify_files=False)


# ---- S1-harden 3: a regex that ends in "$" accepts a trailing newline; every check must be a full match ----

def _entity(**kw):
    row = {"id": "e:E1", "kind": "corporate", "name": None, "country": None, "country_class": "uk", "reg_number": None,
           "source": "psc"}
    row.update(kw)
    return row


def _officer_of(**kw):
    row = {"id": "o:001", "src": "p:P1", "dst": "c:ZZ000001", "role": "director", "role_class": "director",
           "nominee": False, "appointed_on": None}
    row.update(kw)
    return row


def _maybe_same(**kw):
    row = {"id": "m:001", "src": "e:E1", "dst": "c:ZZ000001", "score": 900, "basis": "number"}
    row.update(kw)
    return row


# (case id, row kind, a row that is valid, the same row with "\n" after one field value)
_NEWLINE_CASES = [
    ("company.id+number", "Company", company(1), company(1, id="c:ZZ000001\n", number="ZZ000001\n")),
    ("company.status", "Company", company(1), company(1, status="active\n")),
    ("company.category", "Company", company(1), company(1, category="private-limited-company\n")),
    ("company.sic", "Company", company(1), company(1, sic=["47110\n"])),
    ("company.origin", "Company", company(1), company(1, origin="united-kingdom\n")),
    ("company.statements", "Company", company(1), company(1, statements=["no-pscs\n"])),
    ("company.incorporated", "Company", company(1), company(1, incorporated="2015-03-02\n")),
    ("company.district", "Company", company(1), company(1, district="M1\n")),
    ("entity.id", "Entity", _entity(), _entity(id="e:E1\n")),
    ("person.id", "Person", person(1), person(1, id="p:P1\n")),
    ("person.display", "Person", person(1), person(1, display="Person A\n")),
    ("controls.id", "CONTROLS", controls(1, "p:P1", "c:ZZ000001"), controls(1, "p:P1", "c:ZZ000001", id="r:001\n")),
    ("controls.src", "CONTROLS", controls(1, "p:P1", "c:ZZ000001"), controls(1, "p:P1\n", "c:ZZ000001")),
    ("controls.dst", "CONTROLS", controls(1, "p:P1", "c:ZZ000001"), controls(1, "p:P1", "c:ZZ000001\n")),
    ("controls.notified_on", "CONTROLS", controls(1, "p:P1", "c:ZZ000001"),
     controls(1, "p:P1", "c:ZZ000001", notified_on="2020-01-01\n")),
    ("maybe_same.id", "MAYBE_SAME", _maybe_same(), _maybe_same(id="m:001\n")),
    ("officer_of.id", "OFFICER_OF", _officer_of(), _officer_of(id="o:001\n")),
    ("officer_of.role", "OFFICER_OF", _officer_of(), _officer_of(role="director\n")),
    ("officer_of.appointed_on", "OFFICER_OF", _officer_of(), _officer_of(appointed_on="2020-01-01\n")),
]


@pytest.mark.parametrize("case,kind,good,bad", _NEWLINE_CASES, ids=[c[0] for c in _NEWLINE_CASES])
def test_a_value_with_a_trailing_newline_is_refused(case, kind, good, bad):
    sn.validate_row(kind, good)  # the same row without the newline is fine
    with pytest.raises(sn.SnapshotError):
        sn.validate_row(kind, bad)


def test_a_manifest_created_at_or_sha_with_a_trailing_newline_is_refused(tmp_path):
    _, manifest = write(tmp_path)
    sn._validate_manifest(manifest)
    for patch in (lambda m: m.update(created_at=m["created_at"] + "\n"),
                  lambda m: m["files"][0].update(sha256=m["files"][0]["sha256"] + "\n")):
        m = copy.deepcopy(manifest)
        patch(m)
        with pytest.raises(sn.SnapshotError):
            sn._validate_manifest(m)


# ---- S1-harden 1: a row ceiling, so tiny rows with a false row count cannot grow memory past a clear bound ----

def test_the_row_ceiling_is_two_million():
    assert sn.HARD_MAX_ROWS == 2_000_000


def test_a_manifest_that_declares_more_rows_than_the_ceiling_is_refused_on_read_and_on_write(tmp_path, monkeypatch):
    out, _ = write(tmp_path, gz=True)  # Company has 2 rows
    monkeypatch.setattr(sn, "HARD_MAX_ROWS", 1)
    with pytest.raises(sn.SnapshotError, match="row ceiling"):
        sn.read_snapshot(out)
    with pytest.raises(sn.SnapshotError, match="row ceiling"):
        write(tmp_path / "again", gz=True)
    monkeypatch.setattr(sn, "HARD_MAX_ROWS", 2)
    sn.read_snapshot(out)


def test_the_inflate_stops_at_the_ceiling_even_when_no_line_bound_is_given(monkeypatch):
    monkeypatch.setattr(sn, "HARD_MAX_ROWS", 10)
    blob = gzip.compress(b"{}\n" * 100)
    with pytest.raises(sn.SnapshotError, match="row ceiling"):
        sn._inflate_capped(blob, 1 << 20, "x")  # max_lines None
    with pytest.raises(sn.SnapshotError, match="row ceiling"):
        sn._inflate_capped(blob, 1 << 20, "x", 10**9)  # a declared count above the ceiling is cut down to it
    assert sn._inflate_capped(gzip.compress(b"{}\n" * 10), 1 << 20, "x") == bytearray(b"{}\n" * 10)


def test_tiny_rows_with_a_false_count_cost_bounded_memory_on_read(tmp_path, monkeypatch):
    import tracemalloc
    cap = 4 << 20
    monkeypatch.setattr(sn, "HARD_MAX_FILE_BYTES", cap)
    monkeypatch.setattr(sn, "HARD_MAX_ROWS", cap // 128)  # the real ratio: 256 MiB to 2,000,000 rows
    out, _ = write(tmp_path, gz=True)
    _swap_gz_blob(out, "nodes/Company.jsonl.gz", gzip.compress(b"{}\n" * (4 * (cap // 128)), compresslevel=1))
    _lie_about_rows(out, "nodes/Company.jsonl.gz", cap // 128)  # honest to the ceiling, false to the file
    peak = _peak_of_refusal(out, "Company.jsonl.gz")
    print("PEAK_BYTES", peak, "CAP", cap)
    assert peak < 2 * cap, (peak, cap)


# ---- S1-harden2 item 5: the same read-side checks with the REAL ceiling (2,000,000 rows), not a scaled-down copy of it ----
# A file of 2,000,000 "{}" rows is 6 MB inflated and a few KB gzipped, so the real ceiling is cheap to reach in a test.

def _tiny_rows_gz(n_rows):
    return gzip.compress(b"{}\n" * n_rows, compresslevel=1)


def test_tiny_rows_past_the_real_ceiling_are_refused_with_bounded_memory_on_read(tmp_path):
    assert sn.HARD_MAX_ROWS == 2_000_000 and sn.HARD_MAX_FILE_BYTES == 256 << 20  # nothing is scaled down
    out, _ = write(tmp_path, gz=True)
    _swap_gz_blob(out, "nodes/Company.jsonl.gz", _tiny_rows_gz(2 * sn.HARD_MAX_ROWS))  # twice the ceiling, 12 MB inflated
    _lie_about_rows(out, "nodes/Company.jsonl.gz", sn.HARD_MAX_ROWS)  # the manifest claims exactly the ceiling
    peak = _peak_of_refusal(out, "row ceiling|more lines")
    print("PEAK_BYTES", peak, "CEILING", sn.HARD_MAX_ROWS)
    # The reader stops at the first 1 MiB step past 2,000,001 newlines (6 MB of "{}\n"): about 7 MiB held, never the 12 MB of the file.
    assert peak < 10 << 20, peak


def test_tiny_rows_exactly_at_the_real_ceiling_stay_far_below_the_byte_cap_on_read(tmp_path):
    import tracemalloc
    out, _ = write(tmp_path, gz=True)
    _swap_gz_blob(out, "nodes/Company.jsonl.gz", _tiny_rows_gz(sn.HARD_MAX_ROWS))
    _lie_about_rows(out, "nodes/Company.jsonl.gz", sn.HARD_MAX_ROWS)  # honest to the ceiling
    tracemalloc.start()
    try:
        with pytest.raises(sn.SnapshotError):  # "{}" is not a Company row: refused, but only after the whole file was read
            sn.read_snapshot(out)
        peak = tracemalloc.get_traced_memory()[1]
    finally:
        tracemalloc.stop()
    print("PEAK_BYTES", peak, "BYTE_CAP", sn.HARD_MAX_FILE_BYTES)
    # Measured peak 8.5 MB (8,493,104 bytes, tracemalloc, S1-harden3); the bound is 2x that, rounded to 17 MiB. It was the 256 MiB byte cap, which a
    # regression to a full copy of the file (6 MB inflated, several copies) could not trip. Far under one byte cap for tiny rows.
    assert peak < 17 << 20, peak


# ---- S1-harden 2: a manifest or a row nested far too deep is a SnapshotError, not a RecursionError ----

def test_a_manifest_nested_100000_deep_is_a_snapshot_error(tmp_path):
    out, _ = write(tmp_path)
    (out / "manifest.json").write_text("[" * 100000 + "]" * 100000, encoding="utf-8")
    with pytest.raises(sn.SnapshotError, match="not valid JSON"):
        sn.read_snapshot(out)


def test_a_row_nested_100000_deep_is_a_snapshot_error(tmp_path):
    out, _ = write(tmp_path)
    blob = ("[" * 100000 + "]" * 100000 + "\n").encode()
    (out / "nodes" / "Person.jsonl").write_bytes(blob)
    with pytest.raises(sn.SnapshotError, match="line 1 is not valid JSON"):
        sn.read_snapshot(out, verify_files=False)


# ---- S1r: real-data Person rules (R1 from S1w, owner data rule, reach key) ----
# Every id below is invented. No UK register identifier appears in this file.

REACH_A = "k:abcdefghijklmnopqrstuvwxyz"  # "k:" and 26 base32 letters
REACH_B = "k:bcdefghijklmnopqrstuvwxyz2"


@pytest.mark.parametrize("display", ["Jane D.", "Mary-Jane O.", "Zoë Ö.", "José Á.", "Anne's B.", "Name not shown",
                                     "Person A", "Director B", "Protected person"])
def test_person_display_forms_the_contract_accepts(display):
    kind = "protected" if display == "Protected person" else "individual"
    sn.validate_row("Person", person(1, display=display, kind=kind))


@pytest.mark.parametrize("display", [
    "Jane Doe", "Jane D", "Jane d.", "Jane Mary D.", "Dr D.", "Mr D.", "Prof D.", "Jane  D.", "Jane D.\n",
    " Jane D.", "Jane1 D.", "J.K. R.", "Jane D. ", "Jane DD.", "Jane 1.", "Jane _.", "-ane D.", "Name not shown\n", "name not shown",
    "", "D.", ". .", "Jane D.x", "Jane\tD.",
])
def test_person_display_forms_the_contract_refuses(display):
    with pytest.raises(sn.SnapshotError):
        sn.validate_row("Person", person(1, display=display))


def test_forename_initial_accepts_an_uppercase_letter_of_any_script():
    assert sn.forename_initial_ok("Jane D.") and sn.forename_initial_ok("Ahmed ب.")  # a caseless letter is still one letter
    assert sn.forename_initial_ok("Igor Ж.") and sn.forename_initial_ok("Mika É.")
    assert not sn.forename_initial_ok("Igor ж.")  # lower case
    assert not sn.forename_initial_ok(None) and not sn.forename_initial_ok(5)
    assert not sn.forename_initial_ok("Jane D.".encode())


def test_nationality_and_residence_are_optional_plain_strings():
    sn.validate_row("Person", person(1))
    sn.validate_row("Person", person(1, nationality="British", country_of_residence="England"))
    sn.validate_row("Person", person(1, nationality=None, country_of_residence=None))
    for bad in (5, True, ["British"], {"a": 1}, "", "x" * 65, "line\nbreak"):
        with pytest.raises(sn.SnapshotError):
            sn.validate_row("Person", person(1, nationality=bad))
        with pytest.raises(sn.SnapshotError):
            sn.validate_row("Person", person(1, country_of_residence=bad))


@pytest.mark.parametrize("key", ["date_of_birth", "dob", "birth", "birth_year", "birth_month", "birth_day", "year_of_birth",
                                 "born", "title", "middle_names", "forename", "surname", "name", "address", "occupation"])
def test_person_keys_outside_the_allow_list_are_refused(key):
    with pytest.raises(sn.SnapshotError):
        sn.validate_row("Person", person(1, **{key: "x"}))


def test_the_person_allow_list_is_one_tuple_and_the_schema_says_the_same():
    s = json.loads((Path(__file__).resolve().parent.parent / "contracts" / "snapshot.schema.json").read_text())["$defs"]["Person"]
    assert sn.PERSON_ALLOW_LIST == ("id", "display", "kind", "nationality", "country_of_residence", "reach", "not_ranked")
    assert set(s["properties"]) == set(sn.PERSON_ALLOW_LIST)
    assert s["required"] == ["id", "display", "kind"] and s["additionalProperties"] is False
    assert set(sn._FIELDS["Person"]) | set(sn._ALWAYS_OPTIONAL["Person"]) == set(sn.PERSON_ALLOW_LIST)  # noqa: SLF001


@pytest.mark.parametrize("reach", [REACH_A, REACH_B])
def test_a_reach_id_of_the_salted_form_is_accepted(reach):
    sn.validate_row("Person", person(1, reach=reach))


@pytest.mark.parametrize("reach", [
    "k:" + "a" * 25, "k:" + "a" * 27, "k:" + "A" * 26, "k:" + "a1" * 13, "r:" + "a" * 26, "p:" + "a" * 26, "a" * 26,
    "k:" + "a" * 25 + "-", "k:" + "a" * 26 + "\n", None, 5, "", "k:",
    "abcdefghijklmnopqrstuvwxyz0",  # the 27 character shape of a UK register key
    "/persons-with-significant-control/abc/notifications",
])
def test_a_reach_id_of_any_other_shape_is_refused(reach):
    with pytest.raises(sn.SnapshotError):
        sn.validate_row("Person", person(1, reach=reach))


def test_a_reach_id_can_never_be_read_as_a_row_id_or_a_ch_key():
    assert not sn._ID.fullmatch(REACH_A)  # noqa: SLF001
    assert REACH_A[0] not in "cepmro"
    import re
    ch_shape = re.compile(r"(?<![A-Za-z0-9_-])[A-Za-z0-9_-]{27}(?![A-Za-z0-9_-])")
    assert not ch_shape.search(REACH_A)


def test_not_ranked_is_an_optional_boolean():
    sn.validate_row("Person", person(1, reach=REACH_A, not_ranked=True))
    sn.validate_row("Person", person(1, reach=REACH_A, not_ranked=False))
    for bad in (1, 0, "true", None, [True]):
        with pytest.raises(sn.SnapshotError):
            sn.validate_row("Person", person(1, reach=REACH_A, not_ranked=bad))


def _reach_world(n_companies, *, ranked_flag=None, kinds=("individual",)):
    """One person with a reach id and one CONTROLS to each of n_companies invented companies."""
    comps = [company(i) for i in range(1, n_companies + 1)]
    p = person(1, reach=REACH_A, kind=kinds[0])
    if ranked_flag is not None:
        p["not_ranked"] = ranked_flag
    rels = [controls(i, "p:P1", c["id"]) for i, c in enumerate(comps, start=1)]
    return {"Company": comps, "Entity": [], "Person": [p]}, {"CONTROLS": rels, "MAYBE_SAME": [], "OFFICER_OF": []}


def test_one_person_with_a_reach_id_may_hold_many_companies(tmp_path):
    nodes, rels = _reach_world(3)
    out, _ = write(tmp_path, nodes=nodes, rels=rels)
    assert sn.integrity_problems(sn.read_snapshot(out)) == []


def test_a_person_without_a_reach_id_on_two_companies_is_an_integrity_problem(tmp_path):
    nodes, rels = _reach_world(2)
    del nodes["Person"][0]["reach"]
    out, _ = write(tmp_path, nodes=nodes, rels=rels)
    problems = sn.integrity_problems(sn.read_snapshot(out))
    assert any("p:P1" in p and "reach" in p for p in problems), problems


def test_reach_problems_helper_codes():
    def codes_of(persons, companies_of):
        return sorted(c for c, _ in sn.reach_problems(persons, companies_of))
    ok = [person(1, reach=REACH_A)]
    assert codes_of(ok, {"p:P1": {"c:A"}}) == []
    assert codes_of([person(1, reach=REACH_A, kind="officer", display="Jane D.")], {"p:P1": {"c:A"}}) == ["reach_kind"]
    assert codes_of([person(1, reach=REACH_A, kind="protected", display="Protected person")], {"p:P1": {"c:A"}}) == ["reach_kind"]
    assert codes_of([person(1, reach=REACH_A), person(2, reach=REACH_A)], {}) == ["reach_duplicate"] * 2
    assert codes_of([person(1, reach=REACH_A), person(2, reach=REACH_A, kind="officer", display="Jane D.")], {}) \
        == ["reach_duplicate", "reach_duplicate", "reach_kind", "reach_two_kinds", "reach_two_kinds"]
    assert codes_of([person(1, not_ranked=True)], {}) == ["not_ranked_without_reach"]
    big = {"p:P1": {"c:%d" % i for i in range(101)}}
    assert codes_of(ok, big) == ["not_ranked_missing"]
    assert codes_of([person(1, reach=REACH_A, not_ranked=True)], big) == []
    exactly = {"p:P1": {"c:%d" % i for i in range(100)}}
    assert codes_of(ok, exactly) == []  # the cap is "over 100"
    # B1: the flag is one-way. The count over 100 is register-wide and the store is a sample, so a flag on a person who shows 100 or
    # fewer companies in this snapshot is allowed (never "wrong"); only an unflagged person over the cap is a violation.
    assert codes_of([person(1, reach=REACH_A, not_ranked=True)], exactly) == []
    assert codes_of([person(1, reach=REACH_A, not_ranked=True)], {"p:P1": {"c:1", "c:2"}}) == []
    assert codes_of([person(1, reach=REACH_A, not_ranked=True)], {}) == []
    assert codes_of([person(1, reach=REACH_A, not_ranked=False)], exactly) == []
    assert codes_of([person(1, reach=REACH_A, not_ranked=False)], big) == ["not_ranked_missing"]


def test_reach_cap_is_100():
    assert sn.REACH_CAP == 100


def test_a_not_ranked_person_can_never_be_ranked():
    people = [person(1, reach=REACH_A, not_ranked=True), person(2, reach=REACH_B), person(3, reach=REACH_B, not_ranked=False), person(4)]
    assert [p["id"] for p in sn.rankable_people(people)] == ["p:P2", "p:P3", "p:P4"]
    assert sn.rankable_people([]) == []
    assert sn.is_rankable(person(1)) and not sn.is_rankable(person(1, not_ranked=True))


def test_the_contract_has_no_ranking_field_a_not_ranked_person_could_sit_in():
    banned = {"rank", "score", "count", "total", "companies", "owns", "size", "weight"}
    for key in sn.PERSON_ALLOW_LIST:
        assert not banned & set(key.split("_")), key
    for kind in ("CONTROLS", "OFFICER_OF", "MAYBE_SAME"):
        for key in sn._FIELDS[kind]:  # noqa: SLF001
            assert key != "rank" and "rank" not in key


# ---- S1r: the UBO label is computed from the filed bands, never read from data ----

@pytest.mark.parametrize("bands,label", [
    (["shares_25_50"], "ubo"), (["shares_50_75"], "ubo"), (["shares_75_100"], "ubo"),
    (["votes_25_50"], "ubo"), (["votes_75_100"], "ubo"),
    (["shares_more_than_25"], "ubo"), (["votes_more_than_25"], "ubo"),
    (["appoints_directors"], "ubo"), (["significant_influence"], "ubo"),
    (["other", "significant_influence"], "ubo"), (["other", "shares_25_50"], "ubo"),
    (["other"], "connected"),
])
def test_ubo_label_threshold(bands, label):
    assert sn.ubo_label("CONTROLS", bands, "Person") == label


def test_ubo_label_for_officers_and_other_inputs():
    assert sn.ubo_label("OFFICER_OF", None, "Person") == "officer"
    assert sn.ubo_label("OFFICER_OF", ["shares_75_100"], "Person") == "officer"  # an officer link never makes a UBO
    assert sn.ubo_label("MAYBE_SAME", ["shares_75_100"], "Person") == "connected"
    assert sn.ubo_label("CONTROLS", [], "Person") == "connected" and sn.ubo_label("CONTROLS", None, "Person") == "connected"
    assert sn.ubo_label("CONTROLS", ["no_such_band"], "Person") == "connected"  # an unknown band is not a filed condition


def test_ubo_bands_are_exactly_the_bands_with_strength_above_zero():
    assert sn.UBO_BANDS == frozenset(b for b in sn.BANDS if sn.strength_of([b]) >= 1)
    assert "other" not in sn.UBO_BANDS and len(sn.UBO_BANDS) == 10


@pytest.mark.parametrize("label", ["Person", "CONTROLS", "OFFICER_OF"])
@pytest.mark.parametrize("key", ["ubo", "is_ubo", "label", "ubo_label", "role_label", "connection"])
def test_the_ubo_label_cannot_be_set_by_data(label, key):
    base = {"Person": person(1), "CONTROLS": controls(1, "p:P1", "c:ZZ000001"),
            "OFFICER_OF": {"id": "o:1", "src": "p:P1", "dst": "c:ZZ000001", "role": "director", "role_class": "director",
                           "nominee": False, "appointed_on": None}}[label]
    row = dict(base)
    row[key] = True
    with pytest.raises(sn.SnapshotError):
        sn.validate_row(label, row)
    assert key not in sn._FIELDS[label] and key not in sn._ALWAYS_OPTIONAL.get(label, {})  # noqa: SLF001


def test_controls_strength_zero_is_what_connected_means():
    for b in sn.BANDS:
        assert (sn.ubo_label("CONTROLS", [b], "Person") == "ubo") == (sn.strength_of([b]) >= 1)


# ---- S1r-fix S3: only a Person is ever called an ultimate beneficial owner ----

@pytest.mark.parametrize("src_label", ["Company", "Entity", "Anything", "", None, 5])
@pytest.mark.parametrize("bands", [["shares_75_100"], ["shares_25_50"], ["appoints_directors"], ["significant_influence"]])
def test_a_company_or_entity_is_never_labelled_ubo(src_label, bands):
    assert sn.ubo_label("CONTROLS", bands, src_label) == "connected"


def test_ubo_label_needs_the_source_kind():
    import inspect
    params = inspect.signature(sn.ubo_label).parameters
    assert list(params)[:3] == ["rel_type", "bands", "src_label"] and params["src_label"].default is inspect.Parameter.empty


# ---- S1r-fix N5: a not_ranked person gets the neutral label on every company ----

@pytest.mark.parametrize("bands", [["shares_75_100"], ["shares_25_50"], ["votes_more_than_25"], ["appoints_directors"],
                                   ["significant_influence"], ["other"]])
def test_a_not_ranked_person_is_never_labelled_ubo(bands):
    assert sn.ubo_label("CONTROLS", bands, "Person", not_ranked=True) == "connected"
    assert sn.ubo_label("CONTROLS", bands, "Person", not_ranked=False) == sn.ubo_label("CONTROLS", bands, "Person")


def test_not_ranked_is_a_flag_to_the_label_not_a_positional_argument():
    import inspect
    assert inspect.signature(sn.ubo_label).parameters["not_ranked"].kind is inspect.Parameter.KEYWORD_ONLY
    assert sn.ubo_label("CONTROLS", ["shares_75_100"], "Person", not_ranked=1) == "ubo"  # only the flag True counts, as is_rankable does


def test_a_person_on_exactly_100_companies_is_ranked_and_over_100_is_not(tmp_path):
    for n, flagged in ((100, False), (101, True)):
        nodes, rels = _reach_world(n, ranked_flag=True if flagged else None)
        person_row = nodes["Person"][0]
        assert sn.is_rankable(person_row) == (not flagged)
        label = sn.ubo_label("CONTROLS", rels["CONTROLS"][0]["bands"], "Person", not_ranked=not sn.is_rankable(person_row))
        assert label == ("connected" if flagged else "ubo")
        out, _ = write(tmp_path / str(n), nodes=nodes, rels=rels)
        assert sn.integrity_problems(sn.read_snapshot(out)) == []


# ---- S1r-fix S1: nationality and country_of_residence are words, never digits ----

@pytest.mark.parametrize("field", ["nationality", "country_of_residence"])
@pytest.mark.parametrize("bad", ["born 1980-05", "05/1980", "1980", "A1", "British 2", "x" * 10 + "9", "key_0", "http://x", "a@b", "a;b", "a/b",
                                 "a\\b", "<b>", "a=b", "a:b", "a*b", "a\u00a0b"])
def test_nationality_and_residence_refuse_digits_and_symbols(field, bad):
    with pytest.raises(sn.SnapshotError):
        sn.validate_row("Person", person(1, **{field: bad}))


@pytest.mark.parametrize("good", ["British", "England", "United Kingdom", "Cote d'Ivoire", "C\u00f4te d\u2019Ivoire", "Guinea-Bissau",
                                  "Congo (Democratic Republic)", "St. Kitts, Nevis", "Z\u00f6e", "\u0645\u0635\u0631", "Co\u0301te"])
def test_the_words_rule_keeps_letters_marks_and_the_listed_punctuation(good):
    """S1-country: the words rule is now only the structure under the closed vocabulary (so "Zoe" passes it and is still refused by
    validate_row, see tests/test_countries.py). It must keep accepting every published spelling shape."""
    assert sn._country_words(good)  # noqa: SLF001


@pytest.mark.parametrize("field,good", [("nationality", "Congolese (DRC)"), ("country_of_residence", "Congo (Democratic Republic)"),
                                        ("country_of_residence", "Guinea-Bissau"), ("country_of_residence", "England"), ("nationality", "Giernési")])
def test_nationality_and_residence_keep_the_published_form(field, good):
    sn.validate_row("Person", person(1, **{field: good}))


def test_the_schema_says_words_only_for_nationality_and_residence():
    s = json.loads((Path(__file__).resolve().parent.parent / "contracts" / "snapshot.schema.json").read_text())["$defs"]["Person"]
    for field in ("nationality", "country_of_residence"):
        assert "digit" in s["properties"][field]["description"].lower(), field


# ---- S1r-fix N3: an integrity message never prints an id shaped like a UK register key ----

def test_integrity_problems_never_print_an_id_shaped_like_a_ch_key(tmp_path):
    key = "abcdefghijklmnopqrstuvwxyz0"  # 27 characters, invented
    nodes, rels = _reach_world(2)
    del nodes["Person"][0]["reach"]  # two companies and no reach id: a problem that names the person
    nodes["Person"][0]["id"] = "p:" + key
    rels["CONTROLS"] = [dict(r, src="p:" + key) for r in rels["CONTROLS"]]
    out, _ = write(tmp_path, nodes=nodes, rels=rels)
    problems = sn.integrity_problems(sn.read_snapshot(out))
    assert problems and key not in "\n".join(problems)
    nodes["Person"][0]["id"] = "p:P1"  # a normal id is still named, so the message is useful
    rels["CONTROLS"] = [dict(r, src="p:P1") for r in rels["CONTROLS"]]
    out2, _ = write(tmp_path / "b", nodes=nodes, rels=rels)
    assert any("p:P1" in p for p in sn.integrity_problems(sn.read_snapshot(out2)))


def test_a_dangling_endpoint_shaped_like_a_ch_key_is_not_printed(tmp_path):
    key = "c:" + "Abcdefghijklmnopqrstuvwxyz0"[:27]
    nodes, rels = basic()
    rels["CONTROLS"] = [controls(1, "p:P1", key)]
    out, _ = write(tmp_path, nodes=nodes, rels=rels)
    problems = sn.integrity_problems(sn.read_snapshot(out))
    assert problems and key[2:] not in "\n".join(problems)


# ---- S1r-fix2 R2: every message that can reach a log hides a key-shaped id or key name ----

KEYISH = "abcdefghijklmnopqrstuvwxyz0"  # 27 characters, the shape of a published UK register key (invented)


def test_validate_row_unknown_key_message_prints_no_key_name():
    row = company(1)
    row[KEYISH] = 1
    row["Doe"] = 2
    with pytest.raises(sn.SnapshotError) as exc:
        sn.validate_row("Company", row)
    msg = str(exc.value)
    assert "unknown key" in msg and KEYISH not in msg and "Doe" not in msg
    assert "2" in msg  # the count of the unknown keys is still shown


def test_validate_row_messages_hide_a_key_shaped_id():
    row = company(1, id="c:" + KEYISH)  # id is not c:<number>: the message names the row
    with pytest.raises(sn.SnapshotError) as exc:
        sn.validate_row("Company", row)
    assert KEYISH not in str(exc.value)
    row = person(1, id="p:" + KEYISH, kind="nonsense")
    with pytest.raises(sn.SnapshotError) as exc:
        sn.validate_row("Person", row)
    assert KEYISH not in str(exc.value)


def test_write_snapshot_duplicate_id_message_hides_a_key_shaped_id(tmp_path):
    nodes, rels = basic()
    nodes["Person"] = [person(1, id="p:" + KEYISH), person(1, id="p:" + KEYISH)]
    rels["CONTROLS"] = []
    with pytest.raises(sn.SnapshotError) as exc:
        write(tmp_path, nodes=nodes, rels=rels)
    assert "duplicate id" in str(exc.value) and KEYISH not in str(exc.value)


def test_a_reach_rule_message_hides_a_key_shaped_person_id(tmp_path):
    nodes, rels = _reach_world(1, kinds=("officer",))  # a reach id on a kind that may not hold one: reach_kind
    nodes["Person"][0]["id"] = "p:" + KEYISH
    rels["CONTROLS"] = [dict(r, src="p:" + KEYISH) for r in rels["CONTROLS"]]
    out, _ = write(tmp_path, nodes=nodes, rels=rels)
    problems = sn.integrity_problems(sn.read_snapshot(out))
    assert any("reach rule reach_kind" in p for p in problems), problems
    assert KEYISH not in "\n".join(problems)
    nodes["Person"][0]["id"] = "p:P1"  # a normal id is still named
    rels["CONTROLS"] = [dict(r, src="p:P1") for r in rels["CONTROLS"]]
    out2, _ = write(tmp_path / "b", nodes=nodes, rels=rels)
    assert any("p:P1" in p and "reach rule" in p for p in sn.integrity_problems(sn.read_snapshot(out2)))


# ---- S1r-fix N4: more titles are not forenames ----

@pytest.mark.parametrize("title", ["Col", "Capt", "Lt", "Maj", "Gen", "Baron", "Baroness", "Viscount", "Earl", "Count", "Rt"])
def test_military_and_peerage_titles_are_not_forenames(title):
    assert not sn.forename_initial_ok(title + " D.")
    assert sn.forename_initial_ok("Jane D.")
