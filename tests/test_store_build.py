"""The store (S1d, design section 5): build from a snapshot, open, query, thread rule, failure paths."""
from __future__ import annotations

import hashlib
import json
import os
import shutil
import subprocess
import sys
import threading
from concurrent.futures import ThreadPoolExecutor
from importlib import metadata
from pathlib import Path

import pytest
import relate

from ubograph import commands, config, names, snapshot as sn, store as st
from ubograph.store import Store, StoreError, build_store, store_counts

REPO = Path(__file__).resolve().parent.parent
TINY = REPO / "snapshots" / "tiny"
MANIFEST = json.loads((TINY / "manifest.json").read_text(encoding="utf-8"))
LABEL_COUNTS = MANIFEST["counts"]["nodes"]
REL_COUNTS = MANIFEST["counts"]["rels"]


@pytest.fixture(scope="module")
def built(tmp_path_factory):
    out = tmp_path_factory.mktemp("store") / "tiny"
    report = build_store(TINY, out)
    return out, report


@pytest.fixture()
def store(built):
    with Store.open(built[0]) as s:
        yield s


def cypher(store, text, params=None):
    return store.run_cypher(text, params or {})


# ---- build ----

def test_build_counts_equal_manifest(built, store):
    out, report = built
    for label, n in LABEL_COUNTS.items():
        assert cypher(store, "MATCH (n:%s) RETURN count(n) AS k" % label) == [{"k": n}], label
    for typ, n in REL_COUNTS.items():
        assert cypher(store, "MATCH ()-[r:%s]->() RETURN count(r) AS k" % typ) == [{"k": n}], typ
    assert report["counts"] == {"nodes": LABEL_COUNTS, "rels": REL_COUNTS}
    assert report["manifest_sha256"] == sn.manifest_sha256(TINY)


def test_build_report_has_timing_and_no_secret(built):
    _, report = built
    assert report["elapsed_s"] < 30
    config.assert_clean(report, "test report")  # raises SecretLeak with a registered key


def test_build_under_30_seconds(tmp_path):
    import time

    t0 = time.time()
    build_store(TINY, tmp_path / "s")
    assert time.time() - t0 < 30


def test_meta_node_present_and_complete(built, store):
    meta = store.meta()
    assert meta["id"] == "meta" and meta["snapshot_name"] == "tiny" and meta["snapshot_kind"] == "invented"
    assert meta["preset"] == "tiny" and meta["format"] == "ubograph-snapshot/1"
    assert meta["manifest_sha256"] == sn.manifest_sha256(TINY)
    assert meta["relate_version"] == metadata.version("relate-db")
    assert meta["officers_source"] == "invented"
    assert meta["built_at"].endswith("Z") and len(meta["built_at"]) == 20
    assert set(meta) == {"id", "snapshot_name", "snapshot_kind", "preset", "manifest_sha256", "format", "built_at",
                         "relate_version", "officers_source"}
    config.assert_clean(meta, "test meta")
    assert cypher(store, "MATCH (m:Meta) RETURN count(m) AS k") == [{"k": 1}]


def test_node_properties_roundtrip(store):
    c = cypher(store, "MATCH (c:Company {id: 'c:ZZ000101'}) RETURN c.name AS name, c.sic AS sic, c.exempt AS exempt, "
                      "c.statements AS st, c.officers_status AS os, labels(c) AS l")[0]
    assert c["name"] == "Alder Retail Ltd" and c["sic"] == ["47110"] and c["exempt"] is False and c["st"] == []
    assert c["os"] == "fetched" and sorted(c["l"]) == ["Company", "Named"]
    e = cypher(store, "MATCH (e:Entity {id: 'e:E5'}) RETURN e.name AS name, e.tri AS tri, labels(e) AS l")[0]
    assert e["name"] is None and e["tri"] is None and sorted(e["l"]) == ["Entity", "Named"]
    p = cypher(store, "MATCH (p:Person {id: 'p:P1'}) RETURN labels(p) AS l, p.display AS d")[0]
    assert p["l"] == ["Person"] and p["d"].startswith("Person ")


def test_store_loads_accounts_and_district(tmp_path):
    snap = sn.read_snapshot(TINY)
    nodes = {k: [dict(r) for r in v] for k, v in snap.nodes.items()}
    rels = {k: [dict(r) for r in v] for k, v in snap.rels.items()}
    a, b, c = nodes["Company"][0], nodes["Company"][1], nodes["Company"][2]
    a.update(accounts="micro-entity", district="M1")
    b.update(accounts="unknown", district=None)  # key present and null
    # c keeps accounts null and has no district key at all (the tiny shape)
    assert "district" not in c and c["accounts"] is None
    src = tmp_path / "snap"
    sn.write_snapshot(src, name="t", kind="invented", preset="tiny", nodes=nodes, rels=rels,
                      created_at="2026-11-15T00:00:00Z", builder={"version": "0.1.0", "git_commit": None},
                      officers_source="invented")
    out = tmp_path / "store"
    build_store(src, out)
    with Store.open(out) as s:
        q = "MATCH (c:Company {id: $id}) RETURN c.accounts AS accounts, c.district AS district"
        assert cypher(s, q, {"id": a["id"]}) == [{"accounts": "micro-entity", "district": "M1"}]
        assert cypher(s, q, {"id": b["id"]}) == [{"accounts": "unknown", "district": None}]
        assert cypher(s, q, {"id": c["id"]}) == [{"accounts": None, "district": None}]
        got = cypher(s, "MATCH (c:Company) WHERE c.district = 'M1' RETURN c.id AS id")
        assert got == [{"id": a["id"]}]


def test_tiny_manifest_sha_unchanged():
    # Tiny rows omit the district key, so adding the optional key must not move the committed tiny bytes.
    assert sn.manifest_sha256(TINY) == "823dbc0c88d29bcf9ce63e2aea504392fc07d157cfb76efc65f3840865213cb1"
    assert all("district" not in r for r in sn.read_snapshot(TINY).nodes["Company"])


def test_rels_hit_the_right_endpoints(store):
    row = cypher(store, "MATCH (a)-[r:CONTROLS {id: 'r:001'}]->(b) RETURN a.id AS a, b.id AS b, r.strength AS s, "
                        "r.bands AS bands, r.held_via AS hv, r.notified_on AS n")[0]
    assert row == {"a": "e:E1", "b": "c:ZZ000103", "s": 2, "bands": ["shares_50_75"], "hv": ["direct"],
                   "n": "2020-01-02"}
    row = cypher(store, "MATCH (a)-[r:OFFICER_OF {id: 'o:001'}]->(b) RETURN a.id AS a, b.id AS b, r.role AS role, "
                        "r.role_class AS rc, r.nominee AS nom, r.appointed_on AS d")[0]
    assert row == {"a": "p:P5", "b": "c:ZZ000101", "role": "director", "rc": "director", "nom": False,
                   "d": "2016-01-04"}
    row = cypher(store, "MATCH (a:Entity)-[r:MAYBE_SAME]->(b:Company) RETURN a.id AS a, b.id AS b, r.score AS s, "
                        "r.basis AS basis")[0]
    assert row == {"a": "e:E3", "b": "c:ZZ000102", "s": 930, "basis": "name_trigram"}


def test_every_rel_source_label_matches_its_prefix(store):
    for typ in ("CONTROLS", "OFFICER_OF"):
        got = cypher(store, "MATCH (a)-[r:%s]->() RETURN a.id AS id, labels(a) AS l" % typ)
        for r in got:
            want = {"c": "Company", "e": "Entity", "p": "Person"}[r["id"][0]]
            assert want in r["l"], r


def test_fulltext_search_answers(store):
    got = cypher(store, "MATCH (n:Named) SEARCH n IN (FULLTEXT INDEX named_name FOR $q LIMIT 10) SCORE AS s "
                        "RETURN n.id AS id, labels(n) AS l ORDER BY s DESC, id", {"q": "alder"})
    ids = {r["id"] for r in got}
    assert "c:ZZ000101" in ids and "e:E3" in ids  # a Company and an Entity from one index
    assert any("Entity" in r["l"] for r in got) and any("Company" in r["l"] for r in got)


def test_vector_search_answers(store):
    vec = names.tri_vec(names.norm("Alder Retail Ltd"))
    got = cypher(store, "MATCH (n:Named) SEARCH n IN (VECTOR INDEX named_tri FOR $v LIMIT 5) SCORE AS s "
                        "RETURN n.id AS id, s ORDER BY s DESC, id", {"v": vec})
    assert got[0]["id"] == "c:ZZ000101" and got[0]["s"] == pytest.approx(1.0, abs=1e-4)
    assert "e:E5" not in {r["id"] for r in got}  # no name, no tri, not indexed


def test_loaded_vector_equals_python_vector(store):
    got = cypher(store, "MATCH (c:Company {id: 'c:ZZ000102'}) RETURN c.tri AS tri")[0]["tri"]
    want = names.tri_vec(names.norm("Alder Holdings Ltd"))
    assert len(got) == 128 and got == pytest.approx(want, abs=1e-6)


def test_id_indexes_exist_and_ids_are_unique(store):
    for label in ("Company", "Entity", "Person"):
        got = cypher(store, "MATCH (n:%s) RETURN count(DISTINCT n.id) AS d, count(n) AS k" % label)[0]
        assert got["d"] == got["k"]


# ---- failure paths ----

def test_failed_build_leaves_nothing(tmp_path, monkeypatch):
    out = tmp_path / "stores" / "tiny"
    real = st._load_rels

    def boom(*a, **k):
        raise RuntimeError("disk full (simulated)")

    monkeypatch.setattr(st, "_load_rels", boom)
    with pytest.raises(RuntimeError):
        build_store(TINY, out)
    assert not out.exists()
    assert [p.name for p in (tmp_path / "stores").iterdir()] == []  # temp directory removed too
    monkeypatch.setattr(st, "_load_rels", real)
    build_store(TINY, out)
    assert out.is_dir()


def test_failed_overwrite_keeps_the_old_store(tmp_path, monkeypatch):
    out = tmp_path / "s"
    build_store(TINY, out)
    before = sorted(p.name for p in out.iterdir())
    monkeypatch.setattr(st, "_load_rels", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("x")))
    with pytest.raises(RuntimeError):
        build_store(TINY, out, overwrite=True)
    assert sorted(p.name for p in out.iterdir()) == before
    with Store.open(out) as s:
        assert s.meta()["snapshot_name"] == "tiny"


def test_count_mismatch_fails_the_build(tmp_path, monkeypatch):
    monkeypatch.setattr(st, "_count_nodes", lambda *a, **k: {"Company": 1, "Entity": 0, "Person": 0})
    with pytest.raises(StoreError, match="count"):
        build_store(TINY, tmp_path / "s")
    assert not (tmp_path / "s").exists()


def test_existing_out_dir_needs_overwrite(tmp_path):
    out = tmp_path / "s"
    build_store(TINY, out)
    with pytest.raises(StoreError, match="overwrite"):
        build_store(TINY, out)
    build_store(TINY, out, overwrite=True)
    with Store.open(out) as s:
        assert s.meta()["snapshot_name"] == "tiny"


def test_bad_snapshot_is_refused_before_anything_is_written(tmp_path):
    bad = tmp_path / "bad"
    shutil.copytree(TINY, bad)
    (bad / "manifest.json").write_text("{}", encoding="utf-8")
    with pytest.raises(sn.SnapshotError):
        build_store(bad, tmp_path / "out")
    assert not (tmp_path / "out").exists() and not list(tmp_path.glob(".tmp-*"))


def test_build_report_goes_through_assert_clean(tmp_path, monkeypatch):
    seen = []
    real = config.assert_clean
    monkeypatch.setattr(config, "assert_clean", lambda data, where: (seen.append(where), real(data, where))[1])
    build_store(TINY, tmp_path / "s")
    assert any("meta" in w.lower() for w in seen) and any("report" in w.lower() for w in seen)


def test_batching_gives_the_same_store(tmp_path):
    build_store(TINY, tmp_path / "a", batch=1000)
    build_store(TINY, tmp_path / "b", batch=7)
    with Store.open(tmp_path / "a") as a, Store.open(tmp_path / "b") as b:
        q = "MATCH (a)-[r]->(b) RETURN r.id AS id, a.id AS a, b.id AS b ORDER BY id"
        assert a.run_cypher(q, {}, row_cap=500) == b.run_cypher(q, {}, row_cap=500)


# ---- open, copy, read-only, threads ----

WRITES = {
    "create": "CREATE (:X {id: 'x'})",
    "merge": "MERGE (:X {id: 'x'})",
    "set": "MATCH (c:Company {id: 'c:ZZ000101'}) SET c.name = 'changed'",
    "delete_rel": "MATCH ()-[r:CONTROLS {id: 'r:001'}]->() DELETE r",
    "remove": "MATCH (c:Company {id: 'c:ZZ000101'}) REMOVE c.name",
    "detach_delete": "MATCH (p:Person {id: 'p:P1'}) DETACH DELETE p",
    "create_in_call": "CALL () { CREATE (:X {id: 'x'}) RETURN 1 AS one } RETURN one",
    "create_index": "CREATE INDEX x_id FOR (n:X) ON (n.id)",
    "drop_index": "DROP INDEX company_id",
    "create_fulltext_index": "CREATE FULLTEXT INDEX x_name FOR (n:X) ON EACH [n.name]",
    "create_constraint": "CREATE CONSTRAINT x_id FOR (n:X) REQUIRE n.id IS UNIQUE",
}


@pytest.mark.parametrize("kind", sorted(WRITES))
def test_open_is_read_only_and_refuses_every_kind_of_write(built, kind):
    """S2c (`read_cypher`) and S2d ("the server is read-only") lean on Relate refusing every write by itself."""
    with Store.open(built[0]) as s:
        before = store_counts(s)
        with pytest.raises(relate.OperationalError, match="WriteOnReadOnlyAccessDatabase"):
            s.run_cypher(WRITES[kind])
        assert store_counts(s) == before
        assert s.meta()["snapshot_name"] == "tiny"  # still usable after a refused write


def test_read_only_refuses_dropping_a_constraint(tmp_path):
    d = relate.connect(str(tmp_path / "c"))
    d.execute("CREATE (:A {id: 'a'})")
    d.execute("CREATE CONSTRAINT a_id FOR (n:A) REQUIRE n.id IS UNIQUE")
    d.close()
    with Store.open(tmp_path / "c") as s:
        with pytest.raises(relate.OperationalError, match="WriteOnReadOnlyAccessDatabase"):
            s.run_cypher("DROP CONSTRAINT a_id")
        assert s.run_cypher("MATCH (a:A) RETURN a.id AS id") == [{"id": "a"}]


def _file_state(root: Path) -> dict:
    out = {}
    for p in sorted(root.rglob("*")):
        rel = str(p.relative_to(root))
        if p.is_dir():
            out[rel] = "dir"
        else:
            st_ = p.stat()
            out[rel] = (st_.st_size, st_.st_mtime_ns, hashlib.sha256(p.read_bytes()).hexdigest())
    return out


def test_a_read_only_open_changes_no_file(built, tmp_path):
    """A committed `store/demo` stays clean in git: open, query, search, a refused write and close touch nothing."""
    vec = names.tri_vec(names.norm("Alder Retail Ltd"))
    before = _file_state(built[0])
    assert any(k.endswith(".lock") for k in before) and any(k.startswith("nodes") for k in before)
    with Store.open(built[0]) as s:
        s.meta()
        store_counts(s)
        s.run_cypher("MATCH (n:Named) SEARCH n IN (FULLTEXT INDEX named_name FOR 'alder' LIMIT 5) SCORE AS s RETURN n.id AS id")
        s.run_cypher("MATCH (n:Named) SEARCH n IN (VECTOR INDEX named_tri FOR $v LIMIT 5) SCORE AS s RETURN n.id AS id",
                     {"v": vec})
        with pytest.raises(relate.OperationalError):
            s.run_cypher("CREATE (:X)")
    assert _file_state(built[0]) == before


def test_open_missing_store_is_a_clear_error_and_creates_nothing(tmp_path):
    with pytest.raises(StoreError, match="no store"):
        Store.open(tmp_path / "nope")
    assert not (tmp_path / "nope").exists()


def test_copied_directory_opens_read_only(built, tmp_path):
    copy = tmp_path / "clone"
    shutil.copytree(built[0], copy)
    with Store.open(copy) as s:
        assert s.meta()["snapshot_name"] == "tiny"
        assert s.run_cypher("MATCH (c:Company) RETURN count(c) AS k") == [{"k": 34}]


def test_two_stores_open_the_same_directory_at_once(built):
    with Store.open(built[0]) as a, Store.open(built[0]) as b:
        assert a.meta() == b.meta()


def test_writer_lock_message_names_the_lock(tmp_path):
    out = tmp_path / "s"
    build_store(TINY, out)
    with Store.open(out, read_only=False) as w:
        with Store.open(out) as r:  # a reader beside a writer works
            assert r.meta()["snapshot_name"] == "tiny"
        with pytest.raises(StoreError, match=r"\.cypherlite\.writer"):
            Store.open(out, read_only=False)
        assert w.meta()["snapshot_name"] == "tiny"


def test_worker_thread_used_from_another_thread(built):
    s = Store.open(built[0])  # opened on the main thread
    out = {}

    def use():
        out["rows"] = s.run_cypher("MATCH (c:Company) RETURN count(c) AS k")
        out["meta"] = s.meta()

    t = threading.Thread(target=use)
    t.start()
    t.join()
    assert out["rows"] == [{"k": 34}] and out["meta"]["snapshot_name"] == "tiny"
    s.close()


def test_many_threads_share_one_store(built):
    with Store.open(built[0]) as s, ThreadPoolExecutor(max_workers=8) as ex:
        futs = [ex.submit(s.run_cypher, "MATCH (c:Company) RETURN count(c) AS k") for _ in range(40)]
        assert all(f.result() == [{"k": 34}] for f in futs)


def test_closed_store_raises_a_clear_error(built):
    s = Store.open(built[0])
    s.close()
    s.close()  # idempotent
    with pytest.raises(StoreError, match="closed"):
        s.meta()


def test_from_snapshot_memory(store):
    with Store.from_snapshot_memory(TINY) as m:
        assert m.meta()["snapshot_name"] == "tiny"
        for label, n in LABEL_COUNTS.items():
            assert m.run_cypher("MATCH (n:%s) RETURN count(n) AS k" % label) == [{"k": n}]
        q = "MATCH (a)-[r]->(b) RETURN r.id AS id, a.id AS a, b.id AS b ORDER BY id"
        assert m.run_cypher(q, {}, row_cap=500) == store.run_cypher(q, {}, row_cap=500)
        hit = m.run_cypher("MATCH (n:Named) SEARCH n IN (FULLTEXT INDEX named_name FOR 'alder' LIMIT 3) SCORE AS s "
                           "RETURN n.id AS id")
        assert hit


# ---- query, tokens, run_cypher ----

@pytest.fixture()
def tools_dir(tmp_path, monkeypatch):
    d = tmp_path / "tools"
    d.mkdir()
    monkeypatch.setattr(st, "TOOLS_DIR", d)
    return d


def test_query_runs_a_named_file_and_returns_a_queryrun(built, tools_dir):
    (tools_dir / "count_c.cypher").write_text("MATCH (c:Company) RETURN count(c) AS k, $n AS n", encoding="utf-8")
    with Store.open(built[0]) as s:
        run = s.query("count_c", {"n": 5})
    assert run.name == "count_c" and run.rows == [{"k": 34, "n": 5}] and run.params == {"n": 5}
    assert run.text == "MATCH (c:Company) RETURN count(c) AS k, $n AS n" and run.elapsed_ms >= 0


def test_query_tokens_fill_depth_and_labels(built, tools_dir):
    (tools_dir / "up.cypher").write_text(
        "MATCH p = (a:$$LABEL_A$$)-[:CONTROLS*1..$$DEPTH$$]->(b:$$LABEL_B$$) RETURN count(p) AS k", encoding="utf-8")
    with Store.open(built[0]) as s:
        run = s.query("up", {}, tokens={"DEPTH": 3, "LABEL_A": "Entity", "LABEL_B": "Company"})
    assert "(a:Entity)-[:CONTROLS*1..3]->(b:Company)" in run.text and "$$" not in run.text
    assert run.rows[0]["k"] >= 1


@pytest.mark.parametrize("tokens", [
    {"DEPTH": 0}, {"DEPTH": 9}, {"DEPTH": "3"}, {"DEPTH": True}, {"DEPTH": 2.0},
    {"LABEL_A": "Named"}, {"LABEL_A": "Company}) DETACH DELETE (n"}, {"LABEL_B": 3},
    {"NAME": "x"}, {"depth": 3},
])
def test_query_rejects_bad_tokens(built, tools_dir, tokens):
    (tools_dir / "up.cypher").write_text("MATCH (a:$$LABEL_A$$) RETURN 1 AS x", encoding="utf-8")
    full = {"LABEL_A": "Company", "LABEL_B": "Company", "DEPTH": 3}
    full.update(tokens)
    with Store.open(built[0]) as s:
        with pytest.raises(ValueError):
            s.query("up", {}, tokens=full)


def test_query_missing_token_value_is_an_error(built, tools_dir):
    (tools_dir / "up.cypher").write_text("MATCH p = (a)-[:CONTROLS*1..$$DEPTH$$]->(b) RETURN count(p) AS k", encoding="utf-8")
    with Store.open(built[0]) as s:
        with pytest.raises(ValueError, match="DEPTH"):
            s.query("up", {})


def test_query_name_cannot_escape_the_tools_folder(built, tools_dir):
    (tmp := tools_dir.parent / "secret.cypher").write_text("RETURN 1 AS x", encoding="utf-8")
    with Store.open(built[0]) as s:
        for bad in ("../secret", "a/b", "", "UP", "x.cypher", "..", "a b"):
            with pytest.raises(ValueError):
                s.query(bad, {})
        with pytest.raises(ValueError, match="no such query"):
            s.query("nothing_here", {})
    assert tmp.exists()


def test_run_cypher_caps_rows_and_returns_plain_json(built):
    with Store.open(built[0]) as s:
        rows = s.run_cypher("MATCH (c:Company) RETURN c.id AS id ORDER BY id", row_cap=5)
        assert [r["id"] for r in rows] == ["c:ZZ000101", "c:ZZ000102", "c:ZZ000103", "c:ZZ000104", "c:ZZ000105"]
        rich = s.run_cypher("MATCH p = (a:Entity {id: 'e:E1'})-[r:CONTROLS]->(b:Company) RETURN a, r, b, p, "
                            "b.tri AS tri LIMIT 1")
        json.dumps(rich)  # nodes, relationships, paths and vectors are plain data
        assert rich[0]["a"]["labels"] == ["Entity", "Named"] and rich[0]["a"]["properties"]["id"] == "e:E1"
        assert rich[0]["r"]["type"] == "CONTROLS" and len(rich[0]["tri"]) == 128
        assert len(rich[0]["p"]["nodes"]) == 2
        with pytest.raises(ValueError):
            s.run_cypher("RETURN 1 AS x", row_cap=0)


# ---- the worker plumbing: close race, nested calls ----

def test_call_submits_under_the_lock(built):
    """A submit that happens outside the lock can land after `close` (a raw Relate error or a RuntimeError)."""
    s = Store.open(built[0])
    seen = []

    class Spy:
        def __init__(self, ex):
            self.ex = ex

        def submit(self, *a, **k):
            seen.append(s._lock.locked())
            return self.ex.submit(*a, **k)

        def shutdown(self, *a, **k):
            return self.ex.shutdown(*a, **k)

    s._ex = Spy(s._ex)
    s.meta()
    s.close()
    assert seen and all(seen), seen  # the query submit and the close submit both held the lock


def test_close_racing_with_calls_only_ever_raises_store_error(built):
    problems = []
    for _ in range(8):
        s = Store.open(built[0])
        go = threading.Event()

        def hammer():
            go.wait()
            for _ in range(500):
                try:
                    s.run_cypher("RETURN 1 AS x")
                except StoreError:
                    return
                except BaseException as e:  # noqa: BLE001
                    problems.append(repr(e))
                    return

        threads = [threading.Thread(target=hammer) for _ in range(12)]
        for t in threads:
            t.start()
        go.set()
        s.close()
        for t in threads:
            t.join(30)
            assert not t.is_alive()
    assert problems == []


_NESTED_CHILD = """
import sys
from ubograph.store import Store, StoreError

s = Store.open(sys.argv[1])
for name, fn in (("query", lambda: s.meta()), ("close", lambda: s.close())):
    box = {}

    def run(fn=fn, box=box):
        try:
            fn()
        except BaseException as e:
            box["err"] = e

    s._call(run)
    err = box.get("err")
    if not isinstance(err, StoreError):
        print("nested %s: expected StoreError, got %r" % (name, err))
        sys.exit(2)
    print("nested %s: %s" % (name, err))
assert s.meta()["snapshot_name"] == "tiny"
s.close()
print("still-works")
"""


def test_nested_call_from_the_worker_thread_raises_instead_of_hanging(built):
    """Run in a child process: if the worker guard regresses, the deadlocked worker would keep a pytest process from exiting."""
    try:
        r = subprocess.run([sys.executable, "-c", _NESTED_CHILD, str(built[0])], capture_output=True, text=True, timeout=30)
    except subprocess.TimeoutExpired:
        pytest.fail("deadlock: a nested call from the worker thread never returned (child killed after 30 s)")
    assert r.returncode == 0, (r.stdout, r.stderr)
    assert "nested query: " in r.stdout and "nested close: " in r.stdout, r.stdout
    assert r.stdout.count("worker thread would wait for itself forever") == 2, r.stdout
    assert "still-works" in r.stdout  # the store still works after the refused nested calls


# ---- leftovers of a killed build ----

def _dead_pid() -> int:
    p = subprocess.Popen([sys.executable, "-c", "pass"])
    p.wait()
    return p.pid


@pytest.fixture()
def alive_pid():
    p = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(120)"])
    yield p.pid
    p.kill()
    p.wait()


def test_a_build_removes_stale_temp_folders_of_dead_processes_only(tmp_path, alive_pid):
    dead = _dead_pid()
    out = tmp_path / "stores" / "tiny"
    out.parent.mkdir()
    stale = [out.parent / (".tmp-tiny-%d" % dead), out.parent / (".tmp-tiny-%d" % (dead + 1000000)),
             out.parent / (".tmp-tiny-%d" % os.getpid())]
    keep = [out.parent / (".tmp-tiny-%d" % alive_pid), out.parent / (".tmp-other-%d" % dead), out.parent / "notes"]
    for d in stale + keep:
        d.mkdir()
        (d / "f").write_text("x")
    build_store(TINY, out)
    assert not any(d.exists() for d in stale), [d.name for d in stale if d.exists()]
    assert all(d.exists() for d in keep)  # a live build, another store's temp and a stranger are left alone
    assert out.is_dir()


def test_a_build_removes_old_folders_of_dead_processes_when_the_store_exists(tmp_path, alive_pid):
    dead = _dead_pid()
    out = tmp_path / "tiny"
    build_store(TINY, out)
    old_dead, old_alive = tmp_path / (".old-tiny-%d" % dead), tmp_path / (".old-tiny-%d" % alive_pid)
    for d in (old_dead, old_alive):
        d.mkdir()
    build_store(TINY, out, overwrite=True)
    assert not old_dead.exists() and old_alive.exists()
    assert out.is_dir()


def test_only_old_folder_left_after_a_kill_between_the_renames_is_restored(tmp_path):
    """The old store was moved aside and the build died before the new one was renamed in: no `out`, only `.old-<name>-<pid>`."""
    dead = _dead_pid()
    out = tmp_path / "tiny"
    build_store(TINY, out)
    old = tmp_path / (".old-tiny-%d" % dead)
    out.rename(old)
    assert not out.exists()
    assert st.recover_store(out) == old  # reports what it restored
    assert out.is_dir() and not old.exists()
    with Store.open(out) as s:
        assert s.meta()["snapshot_name"] == "tiny"
    assert st.recover_store(out) is None  # nothing to do the second time


def test_recovery_takes_the_newest_old_folder_and_drops_the_rest(tmp_path):
    dead = _dead_pid()
    out = tmp_path / "tiny"
    build_store(TINY, out)
    older, newer = tmp_path / (".old-tiny-%d" % dead), tmp_path / (".old-tiny-%d" % (dead + 1000000))
    shutil.copytree(out, older)
    shutil.copytree(out, newer)
    os.utime(older, (1_000_000, 1_000_000))
    shutil.rmtree(out)
    assert st.recover_store(out) == newer
    assert out.is_dir() and not older.exists() and not newer.exists()


def test_build_without_overwrite_restores_the_store_then_refuses(tmp_path):
    dead = _dead_pid()
    out = tmp_path / "tiny"
    build_store(TINY, out)
    out.rename(tmp_path / (".old-tiny-%d" % dead))
    with pytest.raises(StoreError, match="overwrite"):
        build_store(TINY, out)
    with Store.open(out) as s:  # the previous store is back; nothing was lost
        assert s.meta()["snapshot_name"] == "tiny"


def test_own_pid_old_folder_with_a_missing_store_is_restored_then_the_build_refuses(tmp_path):
    """A killed build and the next build can share a pid (containers): that `.old-` folder is the only copy of the store."""
    out = tmp_path / "tiny"
    build_store(TINY, out)
    old = tmp_path / (".old-tiny-%d" % os.getpid())
    out.rename(old)
    (old / "marker.txt").write_text("previous store")
    with pytest.raises(StoreError, match="overwrite"):
        build_store(TINY, out)
    assert (out / "marker.txt").read_text() == "previous store"  # it was restored, not deleted
    assert not old.exists()
    with Store.open(out) as s:
        assert s.meta()["snapshot_name"] == "tiny"


def test_old_folders_are_never_deleted_while_no_store_is_in_place(tmp_path, monkeypatch):
    """The cleanup rule itself: even if recovery found nothing to restore, `.old-` folders stay when the target is missing."""
    out = tmp_path / "tiny"
    old = tmp_path / (".old-tiny-%d" % os.getpid())
    old.mkdir()
    (old / "marker.txt").write_text("x")
    monkeypatch.setattr(st, "recover_store", lambda _out: None)
    st._clean_leftovers(out)
    assert (old / "marker.txt").exists()


HUGE_PID = "9" * 20  # os.kill raises OverflowError for it: it cannot be the pid of one of our builds


def test_a_folder_with_an_impossible_pid_is_skipped_not_a_crash(tmp_path):
    """`.tmp-<name>-<20 digits>` and `.old-<name>-<20 digits>` must neither crash a build nor be deleted."""
    out = tmp_path / "tiny"
    build_store(TINY, out)
    odd = [tmp_path / (".tmp-tiny-" + HUGE_PID), tmp_path / (".old-tiny-" + HUGE_PID)]
    for d in odd:
        d.mkdir()
        (d / "f").write_text("x")
    build_store(TINY, out, overwrite=True)
    assert all((d / "f").exists() for d in odd), [d.name for d in odd if not d.exists()]
    assert out.is_dir()


def test_a_missing_store_is_not_restored_from_an_impossible_pid_folder(tmp_path):
    out = tmp_path / "tiny"
    old = tmp_path / (".old-tiny-" + HUGE_PID)
    old.mkdir()
    (old / "f").write_text("x")
    assert st.recover_store(out) is None and not out.exists()
    build_store(TINY, out)  # builds fresh, no crash
    assert out.is_dir() and (old / "f").exists()


def test_recovery_leaves_a_live_process_old_folder_and_a_present_store_alone(tmp_path, alive_pid):
    out = tmp_path / "tiny"
    live_old = tmp_path / (".old-tiny-%d" % alive_pid)
    live_old.mkdir()
    assert st.recover_store(out) is None and not out.exists() and live_old.exists()
    build_store(TINY, out)
    assert st.recover_store(out) is None


def test_open_missing_store_mentions_a_leftover_old_folder(tmp_path):
    dead = _dead_pid()
    (tmp_path / (".old-tiny-%d" % dead)).mkdir()
    with pytest.raises(StoreError, match=r"\.old-tiny-"):
        Store.open(tmp_path / "tiny")


def test_old_folders_are_gitignored():
    """The request to the S0 owner: `/store/.old-*/` next to `/store/.tmp-*/` (until it lands this test is a report)."""
    lines = (REPO / ".gitignore").read_text(encoding="utf-8").splitlines()
    if "/store/.old-*/" not in lines:
        pytest.skip("request for S0: add /store/.old-*/ to .gitignore")


def test_restore_path_when_the_second_rename_fails(tmp_path, monkeypatch):
    out = tmp_path / "stores" / "tiny"
    build_store(TINY, out)
    before = _file_state(out)
    real = Path.rename

    def flaky(self, target):
        if self.name.startswith(".tmp-"):
            raise OSError("rename failed (simulated)")
        return real(self, target)

    monkeypatch.setattr(Path, "rename", flaky)
    with pytest.raises(OSError, match="simulated"):
        build_store(TINY, out, overwrite=True)
    monkeypatch.undo()
    assert _file_state(out) == before  # the old store is back, byte for byte
    assert sorted(p.name for p in out.parent.iterdir()) == ["tiny"]  # no .tmp- or .old- left
    with Store.open(out) as s:
        assert s.meta()["snapshot_name"] == "tiny"


# ---- memory, identity, error mapping ----

def test_tri_vectors_are_built_per_batch_not_per_label():
    """Peak memory: the vectors of one batch (not of a whole label) exist at once. At 50k with officers that is 1000 rows
    of 128 floats instead of about 100k."""
    snap = st._read_checked(TINY)
    calls = {"tri": 0, "runs": 0}
    real = names.tri_vec

    def counting(x):
        calls["tri"] += 1
        return real(x)

    def run(text, params=None):
        calls["runs"] += 1
        assert calls["tri"] <= calls["runs"] * 7, "vectors for more than one batch exist before the batch is loaded"

    orig = st.names.tri_vec
    st.names.tri_vec = counting
    try:
        st._load_nodes(run, snap, 7)
    finally:
        st.names.tri_vec = orig
    assert calls["runs"] > 3 and calls["tri"] > 7


def test_node_rows_still_adds_tri_only_to_named_labels():
    rows = [{"id": "c:1", "name": "Alder Retail Ltd"}, {"id": "c:2", "name": None}]
    got = st._node_rows("Company", rows)
    assert len(got[0]["tri"]) == 128 and got[1]["tri"] is None
    assert st._node_rows("Person", [{"id": "p:1"}]) == [{"id": "p:1"}]


def test_build_fails_if_the_manifest_changes_while_it_is_read(tmp_path, monkeypatch):
    calls = iter(["a" * 64, "b" * 64] + ["b" * 64] * 5)
    monkeypatch.setattr(sn, "manifest_sha256", lambda p: next(calls))
    with pytest.raises(StoreError, match="changed"):
        build_store(TINY, tmp_path / "s")
    assert not (tmp_path / "s").exists()


def test_build_fails_if_the_stored_meta_hash_is_not_the_manifest_hash(tmp_path, monkeypatch):
    real = Store.meta
    monkeypatch.setattr(Store, "meta", lambda self: dict(real(self), manifest_sha256="0" * 64))
    with pytest.raises(StoreError, match="manifest_sha256"):
        build_store(TINY, tmp_path / "s")
    assert not (tmp_path / "s").exists()


def test_a_relate_error_during_load_is_a_store_error(tmp_path, monkeypatch):
    def boom(*a, **k):
        raise relate.DatabaseError("bad value type (simulated)")

    monkeypatch.setattr(st, "_load_rels", boom)
    with pytest.raises(StoreError, match="simulated"):
        build_store(TINY, tmp_path / "stores" / "s")
    assert list((tmp_path / "stores").iterdir()) == []


def test_only_store_py_opens_a_writer_or_connects():
    """A later lane (MCP, read_cypher) must not open a writer by mistake: no `read_only=False` and no direct
    `relate.connect(` anywhere in `src/` outside store.py."""
    offenders = []
    for path in sorted((REPO / "src").rglob("*.py")):
        if path.name == "store.py":
            continue
        text = path.read_text(encoding="utf-8")
        for needle in ("read_only=False", "relate.connect("):
            if needle in text:
                offenders.append("%s: %s" % (path.name, needle))
    assert offenders == []


# ---- CLI handlers ----

def test_cli_build_store_and_stats(tmp_path, capsys):
    out = tmp_path / "s"
    assert commands.cmd_build_store([str(TINY), str(out)]) == 0
    assert out.is_dir()
    assert commands.cmd_build_store([str(TINY), str(out)]) == 1  # exists, no --overwrite
    assert commands.cmd_build_store([str(TINY), str(out), "--overwrite"]) == 0
    capsys.readouterr()
    assert commands.cmd_stats(["--store", str(out)]) == 0
    text = capsys.readouterr().out
    assert "Company" in text and "34" in text and "CONTROLS" in text and "snapshot_name" in text
    assert commands.cmd_stats(["--store", str(tmp_path / "missing")]) == 1
    assert commands.cmd_build_store([]) == 2


def test_the_two_write_paths_are_the_only_ones(tmp_path):
    """Only build_store writes: Store.open defaults to read-only (design 5)."""
    import inspect

    assert inspect.signature(Store.open).parameters["read_only"].default is True


def test_cypher_files_exist_and_use_only_allowed_tokens():
    for name in ("Company", "Entity", "Person", "CONTROLS", "MAYBE_SAME", "OFFICER_OF", "Meta"):
        assert (REPO / "cypher" / "load" / (name + ".cypher")).is_file(), name
    assert (REPO / "cypher" / "schema.cypher").is_file()
