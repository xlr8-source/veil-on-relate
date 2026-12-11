"""Relate 1.0.1 feature probe (S1d, written FIRST, design 4.2, 6, 11.1 and addendum C 16.4).

Every test here proves ONE Cypher construct that the store, the tools or the Explore commands rely on, on the pinned
`relate-db==1.0.1`, against a small hand-built graph. The docstring of each test names the fallback that the design keeps
if the construct is missing. When a probe fails after a Relate upgrade, the fallback in docs/STORE.md applies.

PROBES lists every probe by id; `docs/STORE.md` must record a verdict for each (the last test checks it).
"""
from __future__ import annotations

import json
import subprocess
import sys
import textwrap
from pathlib import Path

import pytest
import relate

REPO = Path(__file__).resolve().parent.parent

PROBES = [
    "pattern_comprehension",
    "exists_subquery",
    "count_subquery",
    "named_multilabel_fulltext",
    "named_multilabel_vector",
    "vector_in_unwind",
    "vector_null_guard",
    "varlen_limit",
    "varlen_repeated_nodes",
    "limit_param",
    "cycle_same_var",
    "null_order_last",
    "shortest_path_literal_bound",
    "readonly_two_processes",
    "readonly_beside_writer",
    "null_or_list_params",
    "in_list_60k",
    "call_correlated",
    "starts_with_in_any",
    "directory_store_files",
    "thread_affinity",
]


def _tri(i: int) -> list[float]:
    """A 3-d unit-ish vector per node; the probe graph uses dimension 3 to stay small."""
    return [1.0 if j == i % 3 else 0.0 for j in range(3)]


@pytest.fixture()
def db():
    d = relate.connect(":memory:")
    # Index first (the trap in the hands-on notes), then nodes, then rels.
    d.execute("CREATE INDEX company_id FOR (n:Company) ON (n.id)")
    d.execute("CREATE INDEX entity_id FOR (n:Entity) ON (n.id)")
    d.execute("CREATE INDEX person_id FOR (n:Person) ON (n.id)")
    d.execute(
        "UNWIND $rows AS r CREATE (:Company:Named {id: r.id, name: r.name, sic: r.sic, "
        "tri: vector(r.tri, 3, FLOAT32)})",
        {"rows": [
            {"id": "c:1", "name": "Alder Retail Ltd", "sic": ["47110"], "tri": _tri(0)},
            {"id": "c:2", "name": "Birch Holdings Ltd", "sic": ["64209"], "tri": _tri(1)},
            {"id": "c:3", "name": "Cedar Works Ltd", "sic": [], "tri": _tri(2)},
            {"id": "c:4", "name": "Dune Foods Ltd", "sic": ["47110", "10130"], "tri": _tri(0)},
        ]})
    d.execute(
        "UNWIND $rows AS r CREATE (:Entity:Named {id: r.id, name: r.name, "
        "tri: CASE WHEN r.tri IS NULL THEN null ELSE vector(r.tri, 3, FLOAT32) END})",
        {"rows": [{"id": "e:1", "name": "Alder Capital SA", "tri": _tri(0)},
                  {"id": "e:2", "name": None, "tri": None}]})
    d.execute("CREATE (:Person {id: 'p:1', display: 'Person A'})")
    # e:1 -> c:1 -> c:2 -> c:1 (a loop), c:2 -> c:3, p:1 -> c:3, p:1 -OFFICER_OF-> c:4
    for rid, a, la, b in [("r:1", "e:1", "Entity", "c:1"), ("r:2", "c:1", "Company", "c:2"),
                          ("r:3", "c:2", "Company", "c:1"), ("r:4", "c:2", "Company", "c:3"),
                          ("r:5", "p:1", "Person", "c:3")]:
        d.execute("MATCH (a:%s {id: $a}), (b:Company {id: $b}) CREATE (a)-[:CONTROLS {id: $rid, strength: 3}]->(b)" % la,
                  {"a": a, "b": b, "rid": rid})
    d.execute("MATCH (a:Person {id: 'p:1'}), (b:Company {id: 'c:4'}) "
              "CREATE (a)-[:OFFICER_OF {id: 'o:1', nominee: true}]->(b)")
    yield d
    d.close()


def rows(db, q, p=None):
    return [dict(r) for r in db.execute(q, p or {})]


def test_pattern_comprehension(db):
    """`[(x)-[:CONTROLS]->(top) | x.id]` in RETURN (owners_of). Fallback: a second query for the parents of each top id."""
    got = rows(db, "MATCH (c:Company {id: 'c:2'}) MATCH p = (top)-[:CONTROLS*1..3]->(c) WITH p, top LIMIT 10 "
                   "RETURN top.id AS top, [(x)-[:CONTROLS]->(top) | x.id] AS parents")
    by_top = {r["top"]: sorted(r["parents"]) for r in got}
    assert by_top["e:1"] == []
    assert by_top["c:1"] == ["c:2", "e:1"]


def test_exists_subquery(db):
    """`EXISTS { MATCH ... WHERE ... } = $flag` (Explore select_companies). Fallback: a pre-query for the id set, then IN."""
    q = "MATCH (c:Company) WHERE EXISTS { MATCH (x)-[:CONTROLS]->(c) WHERE NOT x:Person } = $f RETURN c.id AS id ORDER BY id"
    assert [r["id"] for r in rows(db, q, {"f": True})] == ["c:1", "c:2", "c:3"]
    assert [r["id"] for r in rows(db, q, {"f": False})] == ["c:4"]
    q2 = "MATCH (c:Company) WHERE EXISTS { MATCH ()-[o:OFFICER_OF]->(c) WHERE o.nominee } RETURN c.id AS id"
    assert [r["id"] for r in rows(db, q2)] == ["c:4"]
    q3 = "MATCH (c:Company) WHERE EXISTS { MATCH ()-[:CONTROLS]->(c) } <> $none RETURN c.id AS id ORDER BY id"
    assert [r["id"] for r in rows(db, q3, {"none": False})] == ["c:1", "c:2", "c:3"]


def test_count_subquery(db):
    """`COUNT { (x)-[:CONTROLS]->(c) }` (Explore counts). Fallback: `OPTIONAL MATCH` with `count(x)`."""
    got = rows(db, "MATCH (c:Company) RETURN c.id AS id, COUNT { (x)-[:CONTROLS]->(c) } AS k ORDER BY id")
    assert [(r["id"], r["k"]) for r in got] == [("c:1", 2), ("c:2", 1), ("c:3", 2), ("c:4", 0)]


def test_named_multilabel_fulltext(db):
    """A full-text index on the shared secondary label `:Named` covers Company and Entity nodes (design 4.2).
    Fallback: one index per label and two SEARCH arms in the hybrid query."""
    db.execute("CREATE FULLTEXT INDEX named_name FOR (n:Named) ON EACH [n.name]")
    got = rows(db, "MATCH (n:Named) SEARCH n IN (FULLTEXT INDEX named_name FOR $q LIMIT 10) SCORE AS s "
                   "RETURN n.id AS id, labels(n) AS l", {"q": "alder"})
    assert {r["id"] for r in got} == {"c:1", "e:1"}
    assert all("Named" in r["l"] for r in got)


def test_named_multilabel_vector(db):
    """A vector index on `:Named(tri)` covers Company and Entity nodes. The node without a name has no `tri` and is absent."""
    db.execute("CREATE VECTOR INDEX named_tri FOR (n:Named) ON (n.tri) "
               "OPTIONS {indexConfig: {`vector.dimensions`: 3, `vector.similarity_function`: 'cosine'}}")
    got = rows(db, "MATCH (n:Named) SEARCH n IN (VECTOR INDEX named_tri FOR $v LIMIT 10) SCORE AS s "
                   "RETURN n.id AS id, s ORDER BY s DESC, id", {"v": [1.0, 0.0, 0.0]})
    ids = [r["id"] for r in got]
    assert set(ids[:3]) == {"c:1", "c:4", "e:1"} and "e:2" not in ids
    assert got[0]["s"] == pytest.approx(1.0)


def test_vector_in_unwind(db):
    """`vector(r.tri, dim, FLOAT32)` inside `UNWIND $rows ... CREATE` (the loader). Fallback: set vectors in a second
    pass with `MATCH ... SET n.tri = vector($v, 128, FLOAT32)` per batch."""
    db.execute("UNWIND $rows AS r CREATE (:Probe {id: r.id, v: vector(r.v, 4, FLOAT32)})",
               {"rows": [{"id": "a", "v": [0.5, 0.5, 0.5, 0.5]}, {"id": "b", "v": [1, 0, 0, 0]}]})
    got = rows(db, "MATCH (n:Probe {id: 'a'}) RETURN n.v AS v")
    assert list(got[0]["v"].values) == [0.5, 0.5, 0.5, 0.5]


def test_vector_null_guard(db):
    """An Entity without a name has no `tri`: `CASE WHEN r.tri IS NULL THEN null ELSE vector(...) END` stores nothing and
    `vector(null, ...)` is null, so the loader may send one template for every row."""
    assert rows(db, "RETURN vector(null, 3, FLOAT32) AS v") == [{"v": None}]
    got = rows(db, "MATCH (n:Entity {id: 'e:2'}) RETURN n.tri AS tri, n.name AS name")
    assert got == [{"tri": None, "name": None}]


def test_varlen_limit(db):
    """`MATCH p = (top)-[:CONTROLS*1..N]->(c) WITH p LIMIT k` caps the rows (path_cap). Fallback: cap in Python."""
    got = rows(db, "MATCH p = (a)-[:CONTROLS*1..4]->(b:Company) WITH p LIMIT 3 RETURN [n IN nodes(p) | n.id] AS ids")
    assert len(got) == 3


def test_varlen_repeated_nodes(db):
    """Variable-length patterns forbid repeated relationships but ALLOW repeated nodes (c:2 -> c:1 -> c:2 appears), which
    confirms the design path rule: shaping drops rows whose node ids repeat. Relationship ids never repeat in a path."""
    got = rows(db, "MATCH p = (a:Company {id: 'c:2'})-[:CONTROLS*1..3]->(b:Company) "
                   "RETURN [n IN nodes(p) | n.id] AS ids, [r IN relationships(p) | r.id] AS rels")
    assert any(len(set(r["ids"])) < len(r["ids"]) for r in got), got
    assert all(len(set(r["rels"])) == len(r["rels"]) for r in got)


def test_limit_param(db):
    """`LIMIT $k` with a parameter in RETURN, in `WITH p LIMIT $k` and inside a correlated CALL (every tool uses
    `LIMIT $path_cap`, `$limit`, `$scan_cap` or `$reach_cap`). Fallback: a literal `LIMIT` per tool file with the number
    written in by a validated token, or the cap applied in Python."""
    got = rows(db, "MATCH (c:Company) RETURN c.id AS id ORDER BY id LIMIT $k", {"k": 2})
    assert [r["id"] for r in got] == ["c:1", "c:2"]
    got = rows(db, "MATCH p = (a)-[:CONTROLS*1..4]->(b:Company) WITH p LIMIT $k RETURN length(p) AS n", {"k": 3})
    assert len(got) == 3
    q = ("MATCH (n:Company) CALL (n) { MATCH (n)-[:CONTROLS*1..3]->(m:Company) WITH DISTINCT m LIMIT $k "
         "RETURN count(m) AS reach } RETURN n.id AS id, reach ORDER BY id")
    assert [(r["id"], r["reach"]) for r in rows(db, q, {"k": 1})] == [("c:1", 1), ("c:2", 1), ("c:3", 0), ("c:4", 0)]
    assert [(r["id"], r["reach"]) for r in rows(db, q, {"k": 5})] == [("c:1", 3), ("c:2", 3), ("c:3", 0), ("c:4", 0)]
    assert rows(db, "MATCH (c:Company) RETURN c.id AS id LIMIT $k", {"k": 0}) == []


def test_cycle_same_var(db):
    """`(a)-[:CONTROLS*1..N]->(a)` with the same variable at both ends (cycles_of) returns the loops through `a`, and a
    loop may repeat an inner node when it is a figure of eight (design path rule: shaping drops those rows). Fallback:
    match `(a)-[*1..N]->(b)` and keep rows whose last id equals the first, in Python."""
    got = rows(db, "MATCH (a:Company {id: 'c:1'}) MATCH p = (a)-[:CONTROLS*1..5]->(a) "
                   "RETURN [n IN nodes(p) | n.id] AS ids")
    assert [r["ids"] for r in got] == [["c:1", "c:2", "c:1"]]
    # Add c:3 -> c:2: now c:1 -> c:2 -> c:3 -> c:2 -> c:1 also closes, with the inner node c:2 twice.
    db.execute("MATCH (a:Company {id: 'c:3'}), (b:Company {id: 'c:2'}) CREATE (a)-[:CONTROLS {id: 'r:6', strength: 3}]->(b)")
    got = rows(db, "MATCH (a:Company {id: 'c:1'}) MATCH p = (a)-[:CONTROLS*1..5]->(a) "
                   "RETURN [n IN nodes(p) | n.id] AS ids")
    ids = sorted(r["ids"] for r in got)
    assert ["c:1", "c:2", "c:1"] in ids and ["c:1", "c:2", "c:3", "c:2", "c:1"] in ids
    assert all(r[0] == r[-1] == "c:1" for r in ids)
    assert any(len(set(r[:-1])) < len(r[:-1]) for r in ids), ids  # a repeated inner node
    assert rows(db, "MATCH (a:Company {id: 'c:4'}) MATCH p = (a)-[:CONTROLS*1..5]->(a) RETURN p") == []


def test_null_order_last(db):
    """`ORDER BY d` puts null last when ascending (officers_of: nulls in appointed_on sort last). Descending puts them
    first, which is why the tool files only use ascending. Fallback: `ORDER BY d IS NULL, d`."""
    got = rows(db, "UNWIND [3, null, 1, null, 2] AS d RETURN d ORDER BY d")
    assert [r["d"] for r in got] == [1, 2, 3, None, None]
    got = rows(db, "UNWIND ['2020-01-02', null, '2019-05-05'] AS d RETURN d ORDER BY d")
    assert [r["d"] for r in got] == ["2019-05-05", "2020-01-02", None]
    got = rows(db, "MATCH (c:Company) WITH c, CASE WHEN c.id = 'c:2' THEN null ELSE c.id END AS d "
                   "RETURN c.id AS id ORDER BY d, id")
    assert [r["id"] for r in got] == ["c:1", "c:3", "c:4", "c:2"]
    got = rows(db, "UNWIND [3, null, 1] AS d RETURN d ORDER BY d DESC")
    assert [r["d"] for r in got] == [None, 3, 1]


def test_shortest_path_literal_bound(db):
    """`shortestPath((a)-[:CONTROLS*..6]-(b))` with a literal bound (path_between). The bound cannot be a parameter."""
    got = rows(db, "MATCH (a:Entity {id: 'e:1'}), (b:Company {id: 'c:3'}) "
                   "MATCH p = shortestPath((a)-[:CONTROLS*..6]-(b)) RETURN length(p) AS n")
    assert got == [{"n": 3}]


def test_null_or_list_params(db):
    """`$x IS NULL OR c.id IN $x` with a null and with a list parameter (Explore select_companies; addendum C).
    Fallback: build the WHERE text from the present fields only (tokens are not allowed, so one file per shape)."""
    q = "MATCH (c:Company) WHERE ($ids IS NULL OR c.id IN $ids) AND ($sic IS NULL OR any(s IN c.sic WHERE s IN $sic)) " \
        "RETURN c.id AS id ORDER BY id"
    assert [r["id"] for r in rows(db, q, {"ids": None, "sic": None})] == ["c:1", "c:2", "c:3", "c:4"]
    assert [r["id"] for r in rows(db, q, {"ids": ["c:1", "c:3"], "sic": None})] == ["c:1", "c:3"]
    assert [r["id"] for r in rows(db, q, {"ids": None, "sic": ["47110"]})] == ["c:1", "c:4"]
    assert [r["id"] for r in rows(db, q, {"ids": [], "sic": None})] == []


def test_in_list_60k(db):
    """`IN $list` with a 60,000-item parameter list (Explore selections up to the preset size). Fallback: chunk the list."""
    ids = ["c:%d" % i for i in range(60000)]
    got = rows(db, "MATCH (c:Company) WHERE c.id IN $ids RETURN count(c) AS k", {"ids": ids})
    assert got == [{"k": 4}]


def test_call_correlated(db):
    """`CALL (n) { MATCH (n)-[:CONTROLS*1..3]->(m) WITH DISTINCT m LIMIT 5 RETURN count(m) AS reach }` (cmd_measure_reach).
    Fallback: one small query per candidate, only for up to 500 candidates."""
    got = rows(db, "MATCH (n:Company) CALL (n) { MATCH (n)-[:CONTROLS*1..3]->(m:Company) WITH DISTINCT m LIMIT 5 "
                   "RETURN count(m) AS reach } RETURN n.id AS id, reach ORDER BY id")
    assert [(r["id"], r["reach"]) for r in got] == [("c:1", 3), ("c:2", 3), ("c:3", 0), ("c:4", 0)]


def test_starts_with_in_any(db):
    """`any(s IN c.sic WHERE any(p IN $sic WHERE s STARTS WITH p))` (SIC prefix filter). Fallback: expand prefixes in Python."""
    got = rows(db, "MATCH (c:Company) WHERE any(s IN c.sic WHERE any(p IN $sic WHERE s STARTS WITH p)) "
                   "RETURN c.id AS id ORDER BY id", {"sic": ["47", "64"]})
    assert [r["id"] for r in got] == ["c:1", "c:2", "c:4"]


# ---- directory store behaviour (the store layout in design 5) ----

CHILD = textwrap.dedent("""
    import json, pathlib, sys, time, relate
    path, tag, other, sync = sys.argv[1], sys.argv[2], sys.argv[3], pathlib.Path(sys.argv[4])
    wait_s, vec = float(sys.argv[5]), json.loads(sys.argv[6])

    def barrier(step):
        # Say "I am at step", then wait until the other process is at the same step. A missing partner is a failure.
        pathlib.Path(sync, tag + "." + step).write_text(step)
        end = time.time() + wait_s
        while not pathlib.Path(sync, other + "." + step).exists():
            if time.time() > end:
                print(tag + ": the other process never reached " + step, file=sys.stderr)
                sys.exit(3)
            time.sleep(0.02)

    db = relate.connect(path, read_only=True)
    barrier("open")  # both connections are open now
    ft = [r["id"] for r in db.execute(
        "MATCH (n:Named) SEARCH n IN (FULLTEXT INDEX named_name FOR 'alder' LIMIT 10) SCORE AS s RETURN n.id AS id")]
    vs = [r["id"] for r in db.execute(
        "MATCH (n:Named) SEARCH n IN (VECTOR INDEX named_tri FOR $v LIMIT 3) SCORE AS s RETURN n.id AS id ORDER BY s DESC, id",
        {"v": vec})]
    k = list(db.execute("MATCH (n:Company) RETURN count(n) AS k"))[0]["k"]
    barrier("searched")  # neither closes before the other has searched
    print(json.dumps({"tag": tag, "k": k, "ft": sorted(ft), "vs": vs}))
    db.close()
""")


def _spawn(store, tag, other, sync, wait_s, vec):
    return subprocess.Popen([sys.executable, "-c", CHILD, str(store), tag, other, str(sync), str(wait_s), json.dumps(vec)],
                            stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)


def _finish(procs, timeout):
    """Wait for every child; on a hang kill them all. Returns (codes, stdouts, stderrs)."""
    outs = []
    try:
        for p in procs:
            outs.append(p.communicate(timeout=timeout))
    except subprocess.TimeoutExpired:
        for p in procs:
            p.kill()
        outs = [p.communicate() for p in procs]
        pytest.fail("a child hung: %r" % (outs,))
    return [p.returncode for p in procs], [o[0] for o in outs], [o[1] for o in outs]


def _dir_store(path: Path) -> Path:
    d = relate.connect(str(path))
    d.execute("UNWIND range(1, 7) AS i CREATE (:Company {id: 'c:' + toString(i)})")
    d.close()
    return path


def _built_tiny(path: Path) -> Path:
    from ubograph.store import build_store

    build_store(REPO / "snapshots" / "tiny", path)
    return path


def test_readonly_two_processes(tmp_path):
    """Two OS processes hold a read-only connection on the same BUILT store (both search indexes) at the same moment (MCP
    plus CLI), and each runs a full-text and a vector SEARCH while both are open. A handshake through files proves the
    overlap: each child waits for the other's `open` and `searched` marker and exits 3 if it never comes.
    Fallback: none needed for a directory store; a `.rl` file would fail (design 5)."""
    from ubograph import names

    store = _built_tiny(tmp_path / "st")
    sync = tmp_path / "sync"
    sync.mkdir()
    vec = names.tri_vec(names.norm("Alder Retail Ltd"))
    procs = [_spawn(store, "a", "b", sync, 60, vec), _spawn(store, "b", "a", sync, 60, vec)]
    codes, outs, errs = _finish(procs, 120)
    assert codes == [0, 0], errs
    got = [json.loads(o) for o in outs]
    assert [g["tag"] for g in got] == ["a", "b"] and all(g["k"] == 34 for g in got)
    for g in got:
        assert "c:ZZ000101" in g["ft"] and "e:E3" in g["ft"]  # a Company and an Entity from one full-text index
        assert g["vs"][0] == "c:ZZ000101"  # the vector index finds the identical name first
    assert got[0] == dict(got[1], tag="a")  # the same answers in both processes


def test_two_process_harness_fails_without_overlap(tmp_path):
    """The handshake is real: a child whose partner never shows up exits 3 and says why (it does not pass alone)."""
    store = _dir_store(tmp_path / "st")
    sync = tmp_path / "sync"
    sync.mkdir()
    codes, outs, errs = _finish([_spawn(store, "a", "b", sync, 1, [0.0] * 128)], 60)
    assert codes == [3] and "never reached open" in errs[0] and outs == [""]


def test_readonly_beside_writer(tmp_path):
    """A read-only open works while a writer holds the store, and a second writer is refused naming the writer file."""
    store = _dir_store(tmp_path / "st")
    w = relate.connect(str(store))
    try:
        r = relate.connect(str(store), read_only=True)
        assert list(r.execute("MATCH (n:Company) RETURN count(n) AS k"))[0]["k"] == 7
        r.close()
        with pytest.raises(relate.OperationalError) as ei:
            relate.connect(str(store))
        assert "locked" in str(ei.value) and ".cypherlite.writer" in str(ei.value)
    finally:
        w.close()


def test_directory_store_files(tmp_path):
    """After a clean close the directory holds a lock file and an empty WAL. A copy opens read-only only if those stay
    (the `.cypherlite.lock` file and `wal/`), but the `.cypherlite.writer` marker may be dropped. A missing store is never
    created by a read-only open."""
    import shutil

    store = _dir_store(tmp_path / "st")
    names = {p.name for p in store.iterdir()}
    assert {".cypherlite.lock", "wal", "manifest.json"} <= names
    copy = tmp_path / "copy"
    shutil.copytree(store, copy, ignore=shutil.ignore_patterns(".cypherlite.writer"))
    r = relate.connect(str(copy), read_only=True)
    assert list(r.execute("MATCH (n:Company) RETURN count(n) AS k"))[0]["k"] == 7
    r.close()
    with pytest.raises(relate.OperationalError):
        relate.connect(str(tmp_path / "missing"), read_only=True)
    assert not (tmp_path / "missing").exists()


def test_thread_affinity(tmp_path):
    """A connection used from another thread raises ProgrammingError, which is why Store owns one worker thread."""
    import threading

    d = relate.connect(":memory:")
    out = []

    def use():
        try:
            list(d.execute("RETURN 1 AS x"))
        except Exception as e:  # noqa: BLE001
            out.append(type(e).__name__)

    t = threading.Thread(target=use)
    t.start()
    t.join()
    d.close()
    assert out == ["ProgrammingError"]


def test_store_doc_records_every_probe():
    """docs/STORE.md has one line per probe id with a verdict: `works` or `fallback needed`."""
    doc = (REPO / "docs" / "STORE.md").read_text(encoding="utf-8")
    missing = []
    for pid in PROBES:
        lines = [ln for ln in doc.splitlines() if "`%s`" % pid in ln]
        if not lines or not any(("works" in ln or "fallback needed" in ln) for ln in lines):
            missing.append(pid)
    assert missing == []
