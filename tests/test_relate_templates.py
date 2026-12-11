"""The five Without-AI templates (contracts/relate_templates.json, format ubograph-templates/1), proven on the pinned Relate.

M3 of the G1b modes design. Three things are checked, and the visible "same rows" line may only ship while all three pass:
  1. the file is well formed and every template names a real typed tool whose pydantic args accept the template's arguments;
  2. the Cypher each template shows is read-only, and every `$param` and `$$token$$` in it is supplied;
  3. that Cypher, run on an in-memory Relate, returns exactly the ids of a golden file, in two worlds: the page's own sample graph
     (web/src/fixtures/graph.json, golden demo.json) and a small hard world (golden hard.json, its graph inside it) that holds a diamond, a
     tie, a figure of eight, a loop walked as a trail, a person and an entity linking two companies, and bounds. The TypeScript engine
     (web/src/relate/) is tested against the SAME golden files.
"""
from __future__ import annotations

import json
import re
from pathlib import Path

import pytest
import relate
from pydantic import ValidationError

from ubograph.tools import TOOLS

REPO = Path(__file__).resolve().parent.parent
TEMPLATES = json.loads((REPO / "contracts" / "relate_templates.json").read_text(encoding="utf-8"))
GOLDEN_DIR = REPO / "contracts" / "golden" / "templates"
GOLDEN = json.loads((GOLDEN_DIR / "demo.json").read_text(encoding="utf-8"))
HARD = json.loads((GOLDEN_DIR / "hard.json").read_text(encoding="utf-8"))
GRAPH = json.loads((REPO / "web" / "src" / "fixtures" / "graph.json").read_text(encoding="utf-8"))
WORLDS = {"demo": (GRAPH, GOLDEN), "hard": (HARD["graph"], HARD)}

ITEMS = {t["id"]: t for t in TEMPLATES["items"]}
FIVE = ["owners", "path", "loops", "outside", "group"]
WRITE_WORDS = re.compile(r"\b(CREATE|MERGE|INSERT|SET|DELETE|DETACH|REMOVE|DROP|LOAD|CALL|FOREACH|USE|SHOW|EXPLAIN|PROFILE)\b", re.I)
UK_NATIONS = {"united kingdom", "uk", "great britain", "england", "scotland", "wales", "northern ireland"}
CROWN_AND_TERRITORIES = {"jersey", "guernsey", "isle of man", "gibraltar", "cayman islands", "bermuda", "british virgin islands"}


def test_the_five_templates_in_order():
    assert TEMPLATES["format"] == "ubograph-templates/1"
    assert [t["id"] for t in TEMPLATES["items"]] == FIVE


def _sample(field):
    """A legal value for one field: a company id, or the default (else the minimum) of an int."""
    if field["type"] == "company":
        return "c:ZZ000501"
    return field.get("default", field.get("min", 1))


def _values(item, given=None):
    vals = {f["key"]: _sample(f) for f in item["fields"]}
    vals.update(given or {})
    return vals


def _resolve(spec, values):
    return {k: (values[v[1:]] if isinstance(v, str) and v.startswith("$") else v) for k, v in spec.items()}


def render(item, values):
    """What the engine does with a template: the tool args, and the Cypher text and params with each `$$token$$` set to an int."""
    args = _resolve(item["args"], values)
    text = item["cypher"]["text"]
    for token in set(re.findall(r"\$\$(\w+)\$\$", text)):
        val = args[token]
        assert isinstance(val, int) and not isinstance(val, bool), token  # only a validated int may be written into the text
        text = text.replace("$$%s$$" % token, str(val))
    return args, text, _resolve(item["cypher"]["params"], values)


@pytest.mark.parametrize("tid", FIVE)
def test_each_template_names_a_real_tool_and_its_args_validate(tid):
    item = ITEMS[tid]
    assert item["tool"] in TOOLS
    args, _text, _params = render(item, _values(item))
    TOOLS[item["tool"]].args_model.model_validate(args)  # strict: raises on an unknown key, a wrong type or a bad id


@pytest.mark.parametrize("tid", FIVE)
def test_int_field_bounds_match_the_tool_model(tid):
    item = ITEMS[tid]
    model = TOOLS[item["tool"]].args_model
    for f in item["fields"]:
        if f["type"] != "int":
            continue
        for ok in (f["min"], f["max"], f["default"]):
            model.model_validate(render(item, _values(item, {f["key"]: ok}))[0])
        for bad in (f["min"] - 1, f["max"] + 1):
            with pytest.raises(ValidationError):
                model.model_validate(render(item, _values(item, {f["key"]: bad}))[0])


@pytest.mark.parametrize("tid", FIVE)
def test_sentence_fields_and_references_are_consistent(tid):
    item = ITEMS[tid]
    keys = [f["key"] for f in item["fields"]]
    assert len(set(keys)) == len(keys)
    in_sentence = [p["field"] for p in item["sentence"] if isinstance(p, dict)]
    assert sorted(in_sentence) == sorted(keys), "every field appears once in the sentence, and no other field does"
    refs = [v[1:] for spec in (item["args"], item["cypher"]["params"]) for v in spec.values() if isinstance(v, str) and v.startswith("$")]
    assert set(refs) <= set(keys)
    assert item["cypher"]["name"] == item["tool"]
    for f in item["fields"]:
        assert f["type"] in ("company", "int") and isinstance(f["required"], bool)
        if f["type"] == "int":
            assert f["min"] <= f["default"] <= f["max"]


@pytest.mark.parametrize("tid", FIVE)
def test_cypher_is_read_only_and_fully_supplied(tid):
    item = ITEMS[tid]
    _args, text, params = render(item, _values(item))
    assert not WRITE_WORDS.search(re.sub(r"'[^']*'", "''", text)), "a write word in a shown query"
    used = set(re.findall(r"(?<!\$)\$([A-Za-z_]\w*)", text))
    assert used == set(params), (used, set(params))
    assert "$$" not in text
    assert text.count("MATCH") >= 1 and ";" not in text  # one statement


# ---- the golden ids on a real Relate ------------------------------------------------------------------------------------------------

def _country(sub):
    return sub.split(",", 1)[1].strip() if sub and "," in sub else None


def _klass(country):
    c = (country or "").lower()
    return "uk" if c in UK_NATIONS else "cd_ot" if c in CROWN_AND_TERRITORIES else "foreign" if c else "unknown"


def build_db(graph):
    """An in-memory Relate holding one graph in the page's own shape (nodes with label, text, sub; edges with id, lo, hi)."""
    d = relate.connect(":memory:")
    for label in ("Company", "Entity", "Person"):
        d.execute("CREATE INDEX %s_id FOR (n:%s) ON (n.id)" % (label.lower(), label))
    label_of = {}
    for n in graph["nodes"]:
        label_of[n["id"]] = n["label"]
        if n["label"] == "Company":
            d.execute("CREATE (:Company {id: $id, number: $num, name: $name})", {"id": n["id"], "num": n["sub"], "name": n["text"]})
        elif n["label"] == "Entity":
            country = _country(n["sub"])
            d.execute("CREATE (:Entity {id: $id, name: $name, country: $c, country_class: $k})",
                      {"id": n["id"], "name": n["text"], "c": country, "k": _klass(country)})
        else:
            d.execute("CREATE (:Person {id: $id, display: $name})", {"id": n["id"], "name": n["text"]})
    for e in graph["edges"]:
        if e["type"] != "CONTROLS":
            continue
        d.execute("MATCH (a:%s {id: $a}), (b:Company {id: $b}) CREATE (a)-[:CONTROLS {id: $id, lo: $lo, hi: $hi}]->(b)" % label_of[e["src"]],
                  {"a": e["src"], "b": e["dst"], "id": e["id"], "lo": e["lo"], "hi": e["hi"]})
    return d


@pytest.fixture(scope="module")
def dbs():
    made = {name: build_db(graph) for name, (graph, _golden) in WORLDS.items()}
    yield made
    for d in made.values():
        d.close()


def _asked(case):
    a = case["args"]
    return a.get("company") or a["a"]


def strongest(chains, lo_of):
    """The page's rule, stated once: of every chain to one owner keep the one whose weakest link is highest, then the one with fewer
    layers, then the one with the lower edge ids (top first). `chains` are (nodes, edges) pairs, owner first. Returns one pair."""
    return min(chains, key=lambda c: (-min(lo_of[e] for e in c[1]), len(c[1]), ",".join(c[1])))


def _derive(case, rows, db, graph):
    """From the rows Relate returns, what the golden file names: (rows, nodes, edges, chains)."""
    tid = case["template"]
    if tid == "group":
        ids = [r["id"] for r in rows]
        nodes = {_asked(case), *ids} if ids else set()
        edges = [r["id"] for r in db.execute(
            "MATCH (x:Company)-[r:CONTROLS]->(y:Company) WHERE x.id IN $ids AND y.id IN $ids RETURN r.id AS id", {"ids": sorted(nodes)})] if ids else []
        return ids, nodes, set(edges), None
    chains = sorted(r["edges"] for r in rows)
    if tid in ("owners", "outside"):
        lo_of = {e["id"]: e["lo"] for e in graph["edges"]}
        by_top = {}
        for r in rows:
            by_top.setdefault(r["nodes"][0], []).append((r["nodes"], r["edges"]))
        kept = [strongest(c, lo_of) for c in by_top.values()]
        return set(by_top), {n for k in kept for n in k[0]}, {e for k in kept for e in k[1]}, chains
    nodes = {n for r in rows for n in r["nodes"]}
    edges = {e for r in rows for e in r["edges"]}
    if tid == "path":
        return (rows[0]["nodes"] if rows else []), nodes, edges, None
    return nodes - {_asked(case)}, nodes, edges, chains  # loops


def test_golden_file_shape():
    for name, (_graph, golden) in WORLDS.items():
        assert golden["format"] == "ubograph-templates-golden/1"
        ids = [c["id"] for c in golden["cases"]]
        assert len(set(ids)) == len(ids)
        assert {c["template"] for c in golden["cases"]} == set(FIVE), "every template has at least one golden case: " + name
        assert any(not c["rows"] for c in golden["cases"]), "an empty answer is covered: " + name
    assert {c["template"] for c in HARD["cases"] if "chains" in c} == {"owners", "outside", "loops"}


CASES = [(name, c) for name, (_g, golden) in WORLDS.items() for c in golden["cases"]]


@pytest.mark.parametrize("world,case", CASES, ids=lambda x: x if isinstance(x, str) else x["id"])
def test_cypher_returns_the_golden_ids_on_relate(dbs, world, case):
    item = ITEMS[case["template"]]
    _args, text, params = render(item, _values(item, case["args"]))
    got = [dict(r) for r in dbs[world].execute(text, params)]
    rows, nodes, edges, chains = _derive(case, got, dbs[world], WORLDS[world][0])
    assert (list(rows) if case["template"] == "path" else sorted(rows)) == case["rows"]
    assert sorted(nodes) == case["nodes"]
    assert sorted(edges) == case["edges"]
    if "chains" in case:  # the raw chains, before the page keeps the strongest: this is what shows a missing simple-path filter
        assert chains == case["chains"]


def test_path_ties_go_to_the_lowest_edge_ids_on_relate(dbs):
    """Two shortest paths of the same length: the shown query picks the one whose edge ids read lowest, from the first company. The
    page walker does the same, so the two tabs name the same path."""
    item = ITEMS["path"]

    def path(a, b):
        got = [dict(r) for r in dbs["hard"].execute(render(item, _values(item, {"a": a, "b": b}))[1], {"a": a, "b": b})]
        assert len(got) == 1
        return got[0]["nodes"], got[0]["edges"]

    assert path("c:HA", "c:HB") == (["c:HA", "p:HP", "c:HB"], ["r:H01", "r:H02"])  # the other, c:HA c:HC c:HB, is r:H03 r:H04
    assert path("c:HB", "c:HA") == (["c:HB", "p:HP", "c:HA"], ["r:H02", "r:H01"])
    assert path("c:HN1", "c:HN2") == (["c:HN1", "c:HN2"], ["r:H31"])  # two edges join them: the lower id


def test_the_strongest_chain_rule_on_the_diamond(dbs):
    """Relate returns both chains from the person to the company and the rule keeps one: the weakest links tie, so the lower ids win; a
    stronger weakest link beats lower ids; fewer layers beat a longer chain with the same weakest link."""
    item = ITEMS["owners"]
    rows = [dict(r) for r in dbs["hard"].execute(render(item, _values(item, {"n": 8}))[1], {"id": "c:HC"})]
    lo_of = {e["id"]: e["lo"] for e in HARD["graph"]["edges"]}
    mine = lambda top: strongest([(r["nodes"], r["edges"]) for r in rows if r["nodes"][0] == top], lo_of)[1]
    assert mine("p:HP") == ["r:H01", "r:H03"]  # [H01 H03] and [H02 H04] both have weakest link 2501: the lower ids
    assert mine("p:HR") == ["r:H08", "r:H04"]  # [H07 H03] has weakest 2501, [H08 H04] has 7500: higher beats lower ids
    assert mine("p:HQ") == ["r:H05"]  # one layer and 2501 beats two layers and 2501
    assert sum(1 for r in rows if r["nodes"][0] == "p:HP") == 2, "Relate returns both chains: the shaping is the page's, not Relate's"


def test_owners_depth_cap_is_a_real_bound_on_relate(dbs):
    """A bound of 1 and a bound of 8 give different owners of Brindle Mill, so the `$$max_depth$$` text really reaches the query."""
    item = ITEMS["owners"]
    one = {r["nodes"][0] for r in dbs["demo"].execute(render(item, _values(item, {"n": 1}))[1], {"id": "c:ZZ000501"})}
    eight = {r["nodes"][0] for r in dbs["demo"].execute(render(item, _values(item, {"n": 8}))[1], {"id": "c:ZZ000501"})}
    assert one == {"c:ZZ000502", "p:P502"} and eight == {"e:E501", "p:P501", "p:P502"}


def test_graph_json_loaded_as_expected(dbs):
    db = dbs["demo"]
    counts = {r["l"]: r["k"] for r in db.execute("MATCH (n) RETURN labels(n)[0] AS l, count(n) AS k")}
    assert counts == {"Company": 6, "Entity": 1, "Person": 3}
    assert [r["k"] for r in db.execute("MATCH ()-[r:CONTROLS]->() RETURN count(r) AS k")] == [8]


def test_hard_world_loaded_as_expected(dbs):
    nodes, edges = HARD["graph"]["nodes"], HARD["graph"]["edges"]
    counts = {r["l"]: r["k"] for r in dbs["hard"].execute("MATCH (n) RETURN labels(n)[0] AS l, count(n) AS k")}
    assert counts == {l: sum(1 for n in nodes if n["label"] == l) for l in ("Company", "Entity", "Person")}
    assert [r["k"] for r in dbs["hard"].execute("MATCH ()-[r:CONTROLS]->() RETURN count(r) AS k")] == [len(edges)]


def test_the_shown_query_text_is_the_text_the_page_shows():
    """The page shows `renderCypher(...)` of this same file. hard.json names the exact text of each template (owners at two depths), so a
    change in either side's reading of `$$token$$` shows up: the TypeScript test checks the same list against its own renderCypher."""
    assert set(HARD["rendered"]) == {"owners:3", "owners:8", "path", "loops", "outside", "group"}
    for k, want in HARD["rendered"].items():
        tid, _sep, n = k.partition(":")
        item = ITEMS[tid]
        assert render(item, _values(item, {"n": int(n)} if n else {}))[1] == want, k
