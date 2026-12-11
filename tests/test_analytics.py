"""PAGES-P1: build-time Relate analytics (src/ubograph/analytics.py, `ubograph web-analytics`).

Hand answers for snapshots/tiny are in tests/expected/analytics_tiny.json (worked out from the rows by hand). The shaping functions
are pure and are fed hand-made rows. The UBO rule runs against the SAME 40 vectors vitest runs. The demo-sized checks (freeze, sizes)
are in tests/test_analytics_freeze.py.
"""
from __future__ import annotations

import copy
import json
import re
import shutil
from pathlib import Path

import pytest

from ubograph import analytics as an, cli, snapshot as sn
from ubograph.store import Store

import test_relate_templates as m3
from test_analytics_contract import reference_problems, validator

REPO = Path(__file__).resolve().parent.parent
TINY = REPO / "snapshots" / "tiny"
DEMO = REPO / "snapshots" / "demo"
EXPECTED = json.loads((REPO / "tests" / "expected" / "analytics_tiny.json").read_text(encoding="utf-8"))
VECTORS = json.loads((REPO / "contracts" / "golden" / "analytics" / "ubo_rule_vectors.json").read_text(encoding="utf-8"))
WORDS = json.loads((REPO / "contracts" / "ui_text.json").read_text(encoding="utf-8"))["bands"]
REACH_RX = re.compile(r"k:[a-z2-7]{26}")


def _read(out, name):
    return json.loads((Path(out) / name).read_text(encoding="utf-8"))


def _mask_us(runs):
    runs = copy.deepcopy(runs)
    for r in runs["dataset_runs"].values():
        r["us"] = None
    for rows in runs["company_runs"].values():
        for r in rows:
            r[1] = None
    return runs


@pytest.fixture(scope="module")
def tiny_build(tmp_path_factory):
    out = tmp_path_factory.mktemp("analytics") / "out"
    digests = out.parent / "digests.json"
    report = an.build(TINY, out, digests_path=digests, dataset_id="demo")
    return out, digests, report


# ---------------------------------------------------------------------------------------------- the one UBO rule

@pytest.mark.parametrize("case", VECTORS["cases"], ids=lambda c: c["id"])
def test_is_ubo_gives_the_expected_label_on_every_shared_vector(case):
    assert list(an.chain_effective([(h["lo"], h["hi"]) for h in case["hops"]])) == case["eff"]
    got = an.is_ubo(tuple(case["eff"]), case["layers"], [case["hops"][0]["band"]],
                    not_ranked=case["person"] == "not_ranked", kind="protected" if case["person"] == "protected" else "individual")
    assert got == (case["expected"] == "ubo")


def test_chain_effective_matches_the_typescript_cases():
    e = lambda lo, hi: (lo, hi)
    assert an.chain_effective([e(7500, 10000), e(2501, 5000), e(7500, 10000)]) == (1875, 5000)
    assert an.chain_effective([e(5001, 7499), e(2501, 5000)]) == (2501, 5000)
    assert an.chain_effective([]) == (10000, 10000)


def test_strongest_prefers_the_higher_weakest_link_then_fewer_layers_then_lower_ids():
    lo_of = {"r:1": 2501, "r:2": 2501, "r:3": 2501, "r:4": 2501, "r:5": 7500, "r:6": 2501}
    assert an.strongest([(["a", "b", "c"], ["r:2", "r:4"]), (["a", "d", "c"], ["r:1", "r:3"])], lo_of)[1] == ["r:1", "r:3"]
    assert an.strongest([(["a", "b", "c"], ["r:1", "r:4"]), (["a", "d", "c"], ["r:5", "r:5"])], lo_of)[1] == ["r:5", "r:5"]
    assert an.strongest([(["a", "b", "c"], ["r:1", "r:3"]), (["a", "c"], ["r:6"])], lo_of)[1] == ["r:6"]


def test_the_band_words_and_ranges_are_the_ones_the_page_builder_writes():
    assert an.edge_interval(["shares_25_50", "votes_50_75"]) == (5001, 7499)
    assert an.edge_interval(None) == (0, 2500)
    assert an.band_text(2501, 5000, ["shares_25_50"], WORDS) == WORDS["25_50"]
    assert an.band_text(0, 2500, ["significant_influence"], WORDS) == WORDS["significant_influence"]
    assert an.band_text(7500, 10000, ["shares_75_100", "appoints_directors"], WORDS) == WORDS["75_100"] + "; " + WORDS["appoints_directors"]
    assert an.range_text(1875, 5000, WORDS) == "between 18 and 50 percent"


def test_every_chip_equals_the_one_build_data_writes_on_graph_json():
    graph = json.loads((REPO / "web" / "public" / "data" / "demo" / "graph.json").read_text(encoding="utf-8"))
    snap = sn.read_snapshot(DEMO)
    chips = {n["id"]: n for n in graph["nodes"]}
    for label in ("Company", "Entity"):
        for row in snap.nodes[label]:
            assert an.node_chip(label, row) == chips[row["id"]], row["id"]
    edges = {e["id"]: e for e in graph["edges"] if e["type"] == "CONTROLS"}
    assert len(edges) == len(snap.rels["CONTROLS"])
    for row in snap.rels["CONTROLS"]:
        assert an.edge_chip(row, WORDS) == edges[row["id"]], row["id"]


# ---------------------------------------------------------------------------------------------- the reach fixture

def _row(person, company, edges, bands, *, reach=None, not_ranked=False, kind="individual", via=()):
    nodes = [person, *via, company]
    return {"person": person, "reach": reach, "not_ranked": not_ranked, "kind": kind, "company": company,
            "nodes": nodes, "edges": list(edges), "bands": [[b] for b in bands]}


PERSONS = {
    "p:W01": {"display": "Ana K.", "nationality": "British", "country_of_residence": "France"},
    "p:W02": {"display": "Ana K.", "nationality": "British", "country_of_residence": "France"},
    "p:W03": {"display": "Bo L.", "nationality": None, "country_of_residence": "Spain"},
    "p:W04": {"display": "Bo L.", "nationality": "Irish"},
    "p:W05": {"display": "Cy M."},
    "p:W06": {"display": "Protected person"},
    "p:W07": {"display": "Di N.", "nationality": "Dutch", "country_of_residence": "Germany"},
    "p:W08": {"display": "Ed O."},
    "p:W09": {"display": "Fay P."},
    "p:W10": {"display": "Gus Q."},
    "p:W11": {"display": "Gus Q."},
}
# six ranked rows in group A (reach 'A' = n 0), two in D ('D' = 1), two in E ('E' = 3), and the rows that must never count
FIXTURE = [
    _row("p:W01", "c:C1", ["r:01"], ["shares_75_100"], reach="A"),                                 # A: majority, one link
    _row("p:W02", "c:C2", ["r:02"], ["shares_25_50"], reach="A"),                                  # A: minority, still a UBO
    _row("p:W02", "c:C3", ["r:03", "r:04"], ["shares_50_75", "shares_75_100"], reach="A", via=["c:C9"]),  # A: two links, majority
    _row("p:W02", "c:C4", ["r:05", "r:06"], ["shares_25_50", "shares_25_50"], reach="A", via=["c:C8"]),  # A: 625-2500, not a UBO
    _row("p:W03", "c:C1", ["r:07"], ["shares_25_50"], reach="B"),                                  # B: one UBO company only: drops
    _row("p:W04", "c:C5", ["r:08"], ["significant_influence"], reach="B"),                         # B: direct influence is a UBO; still 2? no: 2
    _row("p:W05", "c:C5", ["r:09"], ["significant_influence"]),                                    # no reach: one company: drops
    _row("p:W06", "c:C6", ["r:10"], ["shares_75_100"], kind="protected"),                          # protected: never
    _row("p:W06", "c:C7", ["r:11"], ["shares_75_100"], kind="protected"),
    _row("p:W07", "c:C6", ["r:12"], ["shares_75_100"], reach="X", not_ranked=True),                # not_ranked: never
    _row("p:W07", "c:C7", ["r:13"], ["shares_75_100"], reach="X", not_ranked=True),
    _row("p:W08", "c:C10", ["r:14"], ["shares_75_100"], reach="D"),                                # D: 2 companies, 1 majority
    _row("p:W09", "c:C11", ["r:15"], ["shares_25_50"], reach="D"),
    _row("p:W09", "c:C10", ["r:16"], ["shares_25_50"], reach="D"),                                 # the same company again: counted once
    _row("p:W10", "c:C12", ["r:17"], ["shares_75_100"], reach="E"),                                # E: same numbers as D, key 3 after 1
    _row("p:W11", "c:C13", ["r:18"], ["shares_25_50"], reach="E"),
]
REACH_INDEX = {"A": 0, "D": 1, "B": 2, "E": 3}


def _lo_hi():
    out = {}
    for r in FIXTURE:
        for e, b in zip(r["edges"], r["bands"]):
            out[e] = an.edge_interval(b)
    return out


def test_the_reach_fixture_ranks_by_companies_then_majority_then_key():
    block = an.ubo_ranking(FIXTURE, _lo_hi(), REACH_INDEX, PERSONS, WORDS)
    assert block["id"] == "ubo_ranking" and block["query"] == "ubo_paths" and block["status"] == "ok"
    rows = block["items"]
    # A (g0): C1 C2 C3 are UBO, C4 is not -> 3 companies, 2 majority. B (g2): W03 C1 + W04 C5 -> 2 companies, 0 majority.
    # D (g1): C10 once and C11 -> 2, 1 majority. E (g3): 2, 1 majority. Ties: D and E on both numbers, key g1 before g3.
    assert [(r["rank"], r["person"]["key"], r["companies"], r["majority"]) for r in rows] == [
        (1, "g0", 3, 2), (2, "g1", 2, 1), (3, "g3", 2, 1), (4, "g2", 2, 0)]
    assert block["total"] == 4
    a = rows[0]
    assert a["person"] == {"key": "g0", "text": "Ana K.", "sub": "British, lives in France"}
    # items: eff.lo desc, layers asc, company id
    assert [(i["company"], i["layers"], i["majority"]) for i in a["items"]] == [("c:C1", 1, True), ("c:C3", 2, True), ("c:C2", 1, False)]
    assert a["items"][0]["band"] == {"lo": 7500, "hi": 10000, "text": WORDS["75_100"]}
    assert a["items"][1]["band"] == {"lo": 7500, "hi": 10000, "text": "between 75 and 100 percent"}
    assert a["items_total"] == 3
    assert rows[3]["person"] == {"key": "g2", "text": "Bo L.", "sub": "lives in Spain"}  # the lowest person id of the group, W03: no nationality filed


def test_a_person_with_one_registration_and_no_reach_is_keyed_by_the_person():
    rows = [_row("p:W05", "c:C5", ["r:20"], ["shares_75_100"]), _row("p:W05", "c:C6", ["r:21"], ["shares_75_100"])]
    lo_hi = {"r:20": (7500, 10000), "r:21": (7500, 10000)}
    block = an.ubo_ranking(rows, lo_hi, {}, PERSONS, WORDS)
    assert [r["person"]["key"] for r in block["items"]] == ["p:W05"]
    assert block["items"][0]["person"]["sub"] is None


def test_not_ranked_and_protected_never_count_and_a_group_of_one_company_drops():
    lo_hi = _lo_hi()
    counts = an.ubo_counts(FIXTURE, lo_hi, REACH_INDEX)
    assert counts == {"g0": 3, "g1": 2, "g2": 2, "g3": 2, "p:W05": 1}
    assert "p:W06" not in counts and "p:W07" not in counts and "g-1" not in counts
    only_bad = [r for r in FIXTURE if r["person"] in ("p:W06", "p:W07")]
    block = an.ubo_ranking(only_bad, lo_hi, REACH_INDEX, PERSONS, WORDS)
    assert block["status"] == "empty" and block["items"] == [] and block["total"] == 0


def test_the_ranking_holds_no_raw_reach_id_and_no_more_than_ten_rows():
    persons, rows, lo_hi = {}, [], {}
    for i in range(14):
        for j in (0, 1):
            pid, eid = "p:Z%02d%d" % (i, j), "r:Z%02d%d" % (i, j)
            persons[pid] = {"display": "Zed %d." % i}
            rows.append(_row(pid, "c:Z%02d%d" % (i, j), [eid], ["shares_75_100"], reach="k:" + "a" * 26 if i == 0 else "R%d" % i))
            lo_hi[eid] = (7500, 10000)
    index = {("k:" + "a" * 26) if i == 0 else "R%d" % i: i for i in range(14)}
    block = an.ubo_ranking(rows, lo_hi, index, persons, WORDS)
    assert len(block["items"]) == 10 and block["total"] == 14
    assert [r["person"]["key"] for r in block["items"]] == ["g%d" % i for i in (0, 1, 10, 11, 12, 13, 2, 3, 4, 5)]  # key asc as text
    assert not REACH_RX.search(json.dumps(block))


def test_reach_groups_need_two_people_and_skip_not_ranked():
    persons = {"p:1": {"reach": "k:b"}, "p:2": {"reach": "k:b"}, "p:3": {"reach": "k:a"}, "p:4": {"reach": "k:c"},
               "p:5": {"reach": "k:c", "not_ranked": True}, "p:6": {}}
    assert an.reach_groups(persons) == {"k:b": 0}
    persons["p:7"] = {"reach": "k:a"}
    assert an.reach_groups(persons) == {"k:a": 0, "k:b": 1}


# ---------------------------------------------------------------------------------------------- loops, groups, offshore, statements

def test_loops_are_rotated_deduplicated_and_sorted():
    rows = [{"nodes": ["c:B", "c:C", "c:A", "c:B"], "edges": ["r:2", "r:3", "r:1"]},
            {"nodes": ["c:A", "c:B", "c:C", "c:A"], "edges": ["r:1", "r:2", "r:3"]},
            {"nodes": ["c:C", "c:A", "c:B", "c:C"], "edges": ["r:3", "r:1", "r:2"]},
            {"nodes": ["c:X", "c:Y", "c:X"], "edges": ["r:8", "r:9"]}]
    got = an.compute_loops(rows)
    assert got == [{"size": 2, "nodes": ["c:X", "c:Y", "c:X"], "edges": ["r:8", "r:9"]},
                   {"size": 3, "nodes": ["c:A", "c:B", "c:C", "c:A"], "edges": ["r:1", "r:2", "r:3"]}]
    block = an.loops(rows)
    assert block["total"] == 2 and block["items"] == got and block["query"] == "cycles_all"


def test_loops_block_keeps_200_and_states_the_total():
    rows = [{"nodes": ["c:%03d" % i, "c:z", "c:%03d" % i], "edges": ["r:a%03d" % i, "r:b%03d" % i]} for i in range(250)]
    block = an.loops(rows)
    assert len(block["items"]) == 200 and block["total"] == 250 and block["status"] == "ok"


def test_groups_label_the_top_company_and_loops_take_the_smallest_id():
    links = [{"src": "c:T", "dst": "c:M", "id": "r:1"}, {"src": "c:M", "dst": "c:B", "id": "r:2"}, {"src": "c:T", "dst": "c:B", "id": "r:3"},
             {"src": "c:Q", "dst": "c:R", "id": "r:4"}, {"src": "c:R", "dst": "c:Q", "id": "r:5"},
             {"src": "c:S", "dst": "c:T", "id": "r:6"}]
    got = an.compute_groups(links)
    assert [(g["key"], g["label"], g["members"]) for g in got] == [("G1", "c:S", ["c:B", "c:M", "c:S", "c:T"]), ("G2", "c:Q", ["c:Q", "c:R"])]
    block = an.groups(links, {"c:B": {"cut_below": 2}, "c:M": {"cut_below": 3}})
    assert block["items"][0]["cut_below"] == 5 and block["items"][1]["cut_below"] is None
    assert block["items"][0]["sample"] == ["c:B", "c:M", "c:T"] and block["total"] == 2


def test_two_roots_in_one_group_pick_the_one_with_more_below():
    links = [{"src": "c:A", "dst": "c:X", "id": "r:1"}, {"src": "c:B", "dst": "c:X", "id": "r:2"}, {"src": "c:X", "dst": "c:Y", "id": "r:3"},
             {"src": "c:B", "dst": "c:Z", "id": "r:4"}]
    g = an.compute_groups(links)[0]
    assert g["label"] == "c:B" and len(g["members"]) == 5  # B has X, Y, Z below it, A has X and Y


def test_country_name_reads_the_united_states_forms_and_states_as_one():
    for raw in ("United States", "USA", "U.S.A.", "us", "The United States of America", "Delaware", "State of Delaware", "New York"):
        assert an.country_name(raw) == "United States", raw
    assert an.country_name("Jersey") == "Jersey" and an.country_name("  Luxembourg ") == "Luxembourg"
    assert an.country_name("Atlantis") == "Atlantis" and an.country_name(None) == ""
    assert an.country_name("Jersey City") == "Jersey City"  # a whole phrase, never a substring


def test_offshore_merges_spellings_and_adds_an_other_row():
    def r(entity, company, country, klass="foreign", edges=None):
        edges = edges or ["r:" + entity + company]
        return {"entity": entity, "company": company, "country": country, "class": klass, "nodes": [entity, company], "edges": edges}
    us = ["USA", "United States", "U.S.A.", "State of Delaware", "Delaware"]
    rows = [r("e:u%d" % i, "c:u%d" % i, c) for i, c in enumerate(us)]
    rows += [r("e:3", "c:3", "Jersey", "cd_ot"), r("e:4", "c:4", "Jersey", "cd_ot")]
    rows += [r("e:%d" % (10 + i), "c:%d" % (10 + i), "Country %d" % i) for i in range(9)]
    lo_hi = {x["edges"][0]: (7500, 10000) for x in rows}
    block = an.offshore(rows, lo_hi)
    by = {c["country"]: c for c in block["items"][0]["by_country"]}
    names = [c["country"] for c in block["items"][0]["by_country"]]
    # 11 countries: the five United States spellings are one, Jersey has 2 companies, then Country 0 to 8 with 1; top 8 and one other row
    assert names == ["United States", "Jersey", "Country 0", "Country 1", "Country 2", "Country 3", "Country 4", "Country 5", "other"]
    assert by["United States"] == {"country": "United States", "class": "foreign", "companies": 5, "owners": 5}
    assert by["Jersey"] == {"country": "Jersey", "class": "cd_ot", "companies": 2, "owners": 2}
    assert by["other"] == {"country": "other", "class": "other", "companies": 3, "owners": 3}
    assert block["total"] == 16 and len(block["items"][0]["longest"]) == 5


def test_unidentified_counts_each_statement_and_none_filed():
    rows = [{"id": "c:1", "statements": []}, {"id": "c:2", "statements": ["psc-exists-but-not-identified"]},
            {"id": "c:3", "statements": ["psc-exists-but-not-identified", "other"]}, {"id": "c:4", "statements": None}]
    block = an.unidentified(rows)
    assert block["total"] == 4
    assert block["items"] == [{"code": "none_filed", "companies": 2}, {"code": "psc-exists-but-not-identified", "companies": 2},
                              {"code": "other", "companies": 1}]


# ---------------------------------------------------------------------------------------------- counts.persons (M3)

def test_counts_persons_is_the_distinct_direct_person_company_control_links():
    rows = [
        _row("p:A", "c:1", ["r:1"], ["shares_25_50"]),
        _row("p:A", "c:1", ["r:2"], ["shares_50_75"]),              # a second link to the same company: once
        _row("p:A", "c:2", ["r:3"], ["shares_25_50"]),              # the same person, another company: counted again
        _row("p:B", "c:1", ["r:4"], ["shares_25_50"]),
        _row("p:C", "c:3", ["r:5", "r:6"], ["shares_25_50", "shares_25_50"], via=["c:2"]),  # indirect only: not a registered controller of c:3
        _row("p:C", "c:2", ["r:7"], ["significant_influence"]),
    ]
    assert an.count_controller_links(rows) == 4  # the pairs A-1, A-2, B-1 and C-2; p:C over c:3 is a chain, not a registered link


def test_counts_persons_on_a_tiny_variant_counts_links_not_people(tmp_path):
    # Hand answer. tiny has 4 controllers, one direct link each (P1-C101, P2-C107, P3-C110, P4-C123). Give P1 and P2 a reach id each, P1 a second
    # company (C102) and P2 a second, parallel link to C107. Links: P1-C101, P1-C102, P2-C107 (once), P3-C110, P4-C123 = 5.
    # Still 4 distinct people, so a count of people would give 4.
    snap = sn.read_snapshot(TINY)
    nodes = {k: [dict(r) for r in v] for k, v in snap.nodes.items()}
    for p in nodes["Person"]:
        if p["id"] in ("p:P1", "p:P2"):  # two links need a reach id (verify-public); two different ones
            p["reach"] = "k:" + ("a" if p["id"] == "p:P1" else "b") * 26
    rels = {k: [dict(r) for r in v] for k, v in snap.rels.items()}
    base = {"held_via": ["direct"], "notified_on": "2020-01-05", "strength": 1, "bands": ["shares_25_50"]}
    rels["CONTROLS"] += [dict(base, id="r:X01", src="p:P1", dst="c:ZZ000102"), dict(base, id="r:X02", src="p:P2", dst="c:ZZ000107")]
    src = tmp_path / "snap"
    sn.write_snapshot(src, name="tiny", kind="invented", preset="tiny", nodes=nodes, rels=rels, created_at="2026-11-15T00:00:00Z",
                      builder={"version": "0.1.0", "git_commit": None}, officers_source="invented")
    an.build(src, tmp_path / "o", dataset_id="demo")
    counts = _read(tmp_path / "o", "insights.json")["counts"]
    assert counts["persons"] == 5 and counts["controls"] == 36


# ---------------------------------------------------------------------------------------------- the tiny build against hand answers

def test_tiny_counts_and_blocks_equal_the_hand_answers(tiny_build):
    out, _digests, _report = tiny_build
    ins = _read(out, "insights.json")
    assert ins["counts"] == EXPECTED["counts"]
    b = ins["blocks"]
    ex = EXPECTED["ubo_ranking"]
    assert (b["ubo_ranking"]["status"], b["ubo_ranking"]["total"], b["ubo_ranking"]["items"]) == (ex["status"], ex["total"], ex["items"])
    assert b["loops"]["items"] == EXPECTED["loops"] and b["loops"]["total"] == 2
    off = b["offshore"]["items"][0]
    assert off["by_country"] == EXPECTED["offshore"]["by_country"] and off["longest"] == EXPECTED["offshore"]["longest"]
    assert b["offshore"]["total"] == EXPECTED["offshore"]["total"]
    assert b["groups"]["items"] == EXPECTED["groups"] and b["groups"]["total"] == 7
    assert b["unidentified"]["items"] == EXPECTED["unidentified"]["items"] and b["unidentified"]["total"] == 3
    for c in ("c:ZZ000101", "e:E1"):
        assert ins["nodes"][c] == EXPECTED["chips"][c]
    for e in ("r:001", "r:022"):
        assert ins["edges"][e] == EXPECTED["edge_chips"][e]


def test_tiny_facts_equal_the_hand_answers(tmp_path, tiny_build):
    out, _d, _r = tiny_build
    facts = _read(out, "facts.json")
    exp = EXPECTED["facts"]
    assert sorted(c for c, f in facts["companies"].items() if f.get("loop") == 1) == exp["loop_companies"]
    for c, g in exp["group_of"].items():
        assert facts["companies"][c]["group"] == g, c
    for c in exp["no_group"]:
        assert "group" not in facts["companies"][c], c
    assert facts["persons"] == exp["persons"] and facts["entities"] == exp["entities"] and facts["reach"] == {}
    assert len(facts["companies"]) == 34
    f = facts["companies"]["c:ZZ000120"]
    assert f["statements"] == ["no-individual-or-entity-with-signficant-control"]
    assert f == {"status": "active", "category": f["category"], "incorporated": f["incorporated"], "sic": f["sic"],
                 "statements": f["statements"], "address_shared": "1", "origin": "united-kingdom"}


def test_tiny_runs_hold_rows_from_relate_and_the_manifest_date(tiny_build):
    out, _d, _r = tiny_build
    runs = _read(out, "runs.json")
    assert runs["at"] == "2026-11-15" and runs["where"] == "build" and runs["engine"] == "relate-db"
    assert runs["relate"] == "1.0.1" and runs["company_order"] == list(an.COMPANY_ORDER)
    assert [r[0] for r in runs["company_runs"]["c:ZZ000101"][:6]] == EXPECTED["company_runs_rows"]["c:ZZ000101"]
    assert len(runs["company_runs"]) == 34 and all(len(v) == 7 for v in runs["company_runs"].values())
    assert set(runs["dataset_runs"]) == {"ubo_paths", "cycles_all", "offshore_paths", "company_links", "no_controller", "counts", "path", "search"}


def test_q2_the_path_and_search_runs_are_recorded_with_their_parameters(tiny_build):
    out, _d, _r = tiny_build
    runs = _read(out, "runs.json")
    p = runs["dataset_params"]
    assert set(p) == {"path", "search"}
    # the largest group's top, and its farthest member within the 8 hops the path template allows (c:ZZ000125 is 9 hops away)
    assert p["path"] == {"a": "c:ZZ000134", "b": "c:ZZ000126"}
    assert runs["dataset_runs"]["path"]["rows"] == 1
    assert re.fullmatch(r"[A-Za-z]{3,}", p["search"]["q"])
    assert runs["dataset_runs"]["search"]["rows"] >= 1


def test_outputs_pass_the_contract_schema_and_the_reference_rules(tiny_build):
    out, _d, _r = tiny_build
    for kind, name in (("insights", "insights.json"), ("facts", "facts.json"), ("runs", "runs.json")):
        doc = json.loads((out / name).read_text(encoding="utf-8"), parse_float=lambda t: (_ for _ in ()).throw(ValueError("float " + t)))
        errors = sorted(validator(kind).iter_errors(doc), key=lambda e: list(e.path))
        assert not errors, [e.message[:120] for e in errors[:3]]
        assert reference_problems(kind, doc) == []


def test_similar_names_keep_scores_of_900_or_more_and_never_the_company_itself_or_a_person(tiny_build):
    out, _d, _r = tiny_build
    facts = _read(out, "facts.json")
    seen = 0
    for cid, f in facts["companies"].items():
        for other, score in f.get("similar", []):
            seen += 1
            assert other != cid and score >= an.SIMILAR_MIN and score <= 1000 and other[0] in "ce"
        assert len(f.get("similar", [])) <= an.SIMILAR_TOP
    assert seen > 0


def test_the_digests_cover_every_company_and_name_four_templates(tiny_build):
    _out, digests, _r = tiny_build
    d = json.loads(digests.read_text(encoding="utf-8"))
    assert d["format"] == "ubograph-analytics-digests/1" and d["manifest_sha256"] == sn.manifest_sha256(TINY)
    assert len(d["companies"]) == 34 and all(set(v) == {"owners", "loops", "outside", "group"} for v in d["companies"].values())
    assert all(re.fullmatch(r"[0-9a-f]{16}", x) for v in d["companies"].values() for x in v.values())
    assert d["ubo_counts"] == EXPECTED["ubo_counts"]  # P4 is protected and never counted
    assert d["companies"]["c:ZZ000101"]["loops"] == an.digest([], set(), set())
    assert d["companies"]["c:ZZ000101"]["loops"] != d["companies"]["c:ZZ000111"]["loops"]


def test_no_output_holds_a_reach_key_an_officer_path_a_birth_key_or_a_float(tiny_build):
    out, digests, _r = tiny_build
    for p in [*out.glob("*.json"), digests]:
        text = p.read_text(encoding="utf-8")
        assert not REACH_RX.search(text) and "/officers/" not in text and "/persons-with-significant-control/" not in text
        assert not re.search(r"birth|dob\b", text, re.I)
        json.loads(text, parse_float=lambda t: (_ for _ in ()).throw(ValueError("float " + t)))


def test_the_people_chips_are_never_written_only_companies_and_entities(tiny_build):
    out, _d, _r = tiny_build
    ins = _read(out, "insights.json")
    assert {c["label"] for c in ins["nodes"].values()} <= {"Company", "Entity"}
    assert all(e["type"] == "CONTROLS" for e in ins["edges"].values())


# ---------------------------------------------------------------------------------------------- build behaviour

def test_two_builds_are_byte_identical_except_the_timings(tmp_path):
    for n in ("a", "b"):
        an.build(TINY, tmp_path / n, digests_path=tmp_path / (n + ".digests.json"), dataset_id="demo")
    for name in ("insights.json", "facts.json"):
        assert (tmp_path / "a" / name).read_bytes() == (tmp_path / "b" / name).read_bytes()
    assert (tmp_path / "a.digests.json").read_bytes() == (tmp_path / "b.digests.json").read_bytes()
    assert _mask_us(_read(tmp_path / "a", "runs.json")) == _mask_us(_read(tmp_path / "b", "runs.json"))


def test_every_us_is_a_measured_difference_of_two_clock_readings(tmp_path):
    ticks = iter(range(0, 10**12, 7_000_000))  # each reading is 7 ms after the last: every measured pair differs by exactly 7000 us
    an.build(TINY, tmp_path / "o", clock=lambda: next(ticks), dataset_id="demo")
    runs = _read(tmp_path / "o", "runs.json")
    assert {r["us"] for r in runs["dataset_runs"].values()} == {7000}
    assert {r[1] for rows in runs["company_runs"].values() for r in rows} == {7000}


def test_a_company_query_over_the_slow_cap_is_recorded_not_run_and_changes_no_fact_or_digest(tmp_path, tiny_build):
    ticks = iter(range(0, 10**13, 3_000_000_000))  # 3 s per query, the cap is 2 s
    report = an.build(TINY, tmp_path / "o", clock=lambda: next(ticks), dataset_id="demo", digests_path=tmp_path / "d.json")
    runs = _read(tmp_path / "o", "runs.json")
    assert all(r == [None, None] for rows in runs["company_runs"].values() for r in rows)
    assert report["not_run"] == 34 * 7
    assert {r["us"] for r in runs["dataset_runs"].values()} == {3_000_000}  # the dataset queries are not cut
    # S2: the clock changes the record of the run and nothing else. Every fact (similar included) and every digest is kept.
    out, digests, _r = tiny_build
    for name in ("insights.json", "facts.json"):
        assert (tmp_path / "o" / name).read_bytes() == (out / name).read_bytes(), name
    assert (tmp_path / "d.json").read_bytes() == digests.read_bytes()
    assert len(json.loads(digests.read_text(encoding="utf-8"))["companies"]) == 34


def test_one_slow_query_of_one_company_blanks_only_its_own_run(tmp_path, tiny_build):
    n = [0]

    def clock():  # 8 dataset runs take readings 1 to 16; reading 18 ends the first company query, and only that one is skewed
        n[0] += 1
        return n[0] * 1_000 + (3_000_000_000 if n[0] == 18 else 0)

    an.build(TINY, tmp_path / "o", clock=clock, dataset_id="demo", digests_path=tmp_path / "d.json")
    runs = _read(tmp_path / "o", "runs.json")
    blank = [(c, i) for c, rows in runs["company_runs"].items() for i, r in enumerate(rows) if r == [None, None]]
    assert blank == [("c:ZZ000101", 0)]
    out, digests, _r = tiny_build
    assert (tmp_path / "o" / "facts.json").read_bytes() == (out / "facts.json").read_bytes()
    assert (tmp_path / "d.json").read_bytes() == digests.read_bytes()


def test_a_query_that_hits_the_path_cap_fails_loud_and_writes_nothing(tmp_path):
    with pytest.raises(an.AnalyticsError, match="cap"):
        an.build(TINY, tmp_path / "o", digests_path=tmp_path / "d.json", path_cap=3, dataset_id="demo")
    assert not (tmp_path / "o").exists() and not (tmp_path / "d.json").exists()


def test_the_row_cap_is_checked_on_every_dataset_query_not_only_the_ones_with_a_path_cap_parameter(tmp_path):
    # tiny: ubo_paths 11 rows, cycles_all 5, offshore_paths 6, company_links 27 (no LIMIT in its text), no_controller 3
    with pytest.raises(an.AnalyticsError, match="company_links.*cap"):
        an.build(TINY, tmp_path / "o", digests_path=tmp_path / "d.json", path_cap=20, dataset_id="demo")
    assert not (tmp_path / "o").exists() and not (tmp_path / "d.json").exists()


def test_the_cap_check_takes_no_query_name_into_account():
    q = an.load_queries()
    assert "LIMIT" not in q["company_links"]["text"] and "LIMIT" not in q["no_controller"]["text"]
    for qid in ("company_links", "no_controller", "ubo_paths", "path", "search"):
        with pytest.raises(an.AnalyticsError, match=qid):
            an.check_row_cap(qid, 5, 5)
        an.check_row_cap(qid, 4, 5)


def test_verify_public_runs_first_and_a_failure_builds_nothing(tmp_path, monkeypatch):
    monkeypatch.setattr(an.privacy, "verify_public", lambda d, **k: ["person.field: planted"])
    monkeypatch.setattr(an.Store, "from_snapshot_memory", classmethod(lambda cls, d: (_ for _ in ()).throw(AssertionError("opened the store"))))
    with pytest.raises(an.AnalyticsError, match="verify-public"):
        an.build(TINY, tmp_path / "o", digests_path=tmp_path / "d.json", dataset_id="demo")
    assert not (tmp_path / "o").exists() and not (tmp_path / "d.json").exists()


def test_a_snapshot_that_fails_verify_public_for_real_builds_nothing(tmp_path):
    snap = tmp_path / "snap"
    shutil.copytree(TINY, snap)
    with open(snap / "nodes" / "Person.jsonl", "ab") as f:
        f.write(b"{not json}\n")
    out = tmp_path / "o"
    assert cli.main(["web-analytics", str(snap), str(out)]) == 1
    assert not out.exists()


def test_the_dataset_id_must_be_demo_only(tmp_path):
    with pytest.raises(an.AnalyticsError, match="dataset id"):
        an.build(TINY, tmp_path / "o")  # the manifest name is "tiny"
    assert not (tmp_path / "o").exists()


def test_counts_that_differ_from_the_manifest_fail_the_check():
    good = {"nodes": {"Company": 1, "Entity": 0, "Person": 0}, "rels": {"CONTROLS": 0, "MAYBE_SAME": 0, "OFFICER_OF": 0}}
    an.check_counts(good, good)
    bad = copy.deepcopy(good)
    bad["nodes"]["Company"] = 2
    with pytest.raises(an.AnalyticsError, match="manifest counts"):
        an.check_counts(good, bad)


def _good_docs(tiny_build):
    out = tiny_build[0]
    return _read(out, "insights.json"), _read(out, "facts.json"), _read(out, "runs.json")


def _check(docs):
    snap = sn.read_snapshot(TINY)
    ids = {r["id"] for rows in snap.nodes.values() for r in rows}
    an.check_outputs(*docs, snapshot_ids=ids, displays={r["id"]: r["display"] for r in snap.nodes["Person"]})


def test_a_ranking_text_must_be_the_display_of_its_own_person_not_any_display(tiny_build):
    docs = [copy.deepcopy(d) for d in _good_docs(tiny_build)]
    row = docs[0]["blocks"]["ubo_ranking"]["items"][0]
    snap = sn.read_snapshot(TINY)
    displays = {p["id"]: p["display"] for p in snap.nodes["Person"]}
    other = next(d for pid, d in displays.items() if d != displays[row["person"]["key"]])
    assert other != row["person"]["text"]
    row["person"]["text"] = other  # a real display, but of a different person
    with pytest.raises(an.AnalyticsError, match="not the display of that person"):
        _check(docs)


def test_a_reach_group_text_must_be_the_display_of_a_member_of_that_group(tiny_build):
    docs = [copy.deepcopy(d) for d in _good_docs(tiny_build)]
    ins, facts, _runs = docs
    row = ins["blocks"]["ubo_ranking"]["items"][0]
    row["person"].update(key="g0", text="Director A")
    facts["reach"] = {"2": ["p:P1", "p:P2"]}
    with pytest.raises(an.AnalyticsError, match="unknown group"):
        _check(docs)
    facts["reach"] = {"0": ["p:P1", "p:P2"]}
    with pytest.raises(an.AnalyticsError, match="not the display of that person"):
        _check(docs)
    row["person"]["text"] = "Person A"  # the display of P1 and P2
    _check(docs)


def test_a_ranking_key_that_is_neither_a_person_nor_a_group_fails(tiny_build):
    docs = [copy.deepcopy(d) for d in _good_docs(tiny_build)]
    docs[0]["blocks"]["ubo_ranking"]["items"][0]["person"]["key"] = "p:NOBODY"
    with pytest.raises(an.AnalyticsError, match="unknown"):
        _check(docs)


def test_the_self_checks_accept_the_good_documents(tiny_build):
    _check(_good_docs(tiny_build))


@pytest.mark.parametrize("name,edit,word", [
    ("extra key", lambda i, f, r: i["counts"].update(rank_of_people=1), "allow-list"),
    ("a float", lambda i, f, r: r["dataset_runs"]["counts"].update(us=1.5), "float"),
    ("a reach key", lambda i, f, r: i["nodes"]["c:ZZ000101"].update(text="k:" + "a" * 26), "reach key"),
    ("an officer path", lambda i, f, r: i["nodes"]["c:ZZ000101"].update(text="/officers/abc/appointments"), "reach key"),
    ("a birth key", lambda i, f, r: f["persons"]["p:P4"].update(birth_year=1970), "allow-list|never ship"),
    ("a reach group of one", lambda i, f, r: f["reach"].update({"0": ["p:P1"]}), "fewer than 2"),
    ("a company not in the snapshot", lambda i, f, r: f["companies"].update({"c:NOPE": f["companies"]["c:ZZ000101"]}), "not in the snapshot"),
    ("a person chip", lambda i, f, r: i["nodes"].update({"p:P1": {"id": "p:P1", "label": "Person", "text": "x", "sub": None, "badge": None}}), "person chip"),
    ("a person text that is not a display", lambda i, f, r: i["blocks"]["ubo_ranking"]["items"].append(
        {"rank": 1, "person": {"key": "g0", "text": "Jane Doe Smith", "sub": None}, "companies": 2, "majority": 0, "items_total": 0, "items": []}),
     "unknown"),
])
def test_each_self_check_fails_loud(tiny_build, name, edit, word):
    docs = [copy.deepcopy(d) for d in _good_docs(tiny_build)]
    edit(*docs)
    with pytest.raises(an.AnalyticsError, match=word):
        _check(docs)


# ---------------------------------------------------------------------------------------------- Relate itself

def test_without_officer_of_and_maybe_same_rows_the_blocks_and_facts_are_identical(tmp_path, tiny_build):
    snap = sn.read_snapshot(TINY)
    nodes = {k: [dict(r) for r in v] for k, v in snap.nodes.items()}
    nodes["Person"] = [p for p in nodes["Person"] if p["kind"] != "officer"]
    nodes["Entity"] = [e for e in nodes["Entity"] if e["source"] != "officer"]  # an officer-only entity needs its OFFICER_OF row
    nodes["Company"] = [dict(c, officers_status="not_fetched") for c in nodes["Company"]]
    rels = {"CONTROLS": [dict(r) for r in snap.rels["CONTROLS"]], "MAYBE_SAME": [], "OFFICER_OF": []}
    src = tmp_path / "snap"
    sn.write_snapshot(src, name="tiny", kind="invented", preset="tiny", nodes=nodes, rels=rels, created_at="2026-11-15T00:00:00Z",
                      builder={"version": "0.1.0", "git_commit": None}, officers_source="none")
    out = tmp_path / "o"
    an.build(src, out, dataset_id="demo")
    a, f = _read(out, "insights.json"), _read(out, "facts.json")
    base_a, base_f = _good_docs(tiny_build)[:2]
    assert a["blocks"] == base_a["blocks"] and a["nodes"] == base_a["nodes"] and a["edges"] == base_a["edges"]
    assert {k: v for k, v in a["counts"].items() if k != "entities"} == {k: v for k, v in base_a["counts"].items() if k != "entities"}
    assert f["companies"] == base_f["companies"] and f["persons"] == base_f["persons"]


def test_person_store_nodes_carry_the_allow_listed_keys_except_reach():
    snap = sn.read_snapshot(DEMO)
    persons = {p["id"]: p for p in snap.nodes["Person"]}
    with Store.from_snapshot_memory(DEMO) as store:
        rows = store.run_cypher("MATCH (n:Person) RETURN properties(n) AS p", row_cap=10000)
    assert len(rows) == len(persons)
    seen = set()
    for r in rows:
        got = r["p"]
        want = {k: v for k, v in persons[got["id"]].items() if k in sn.PERSON_ALLOW_LIST and k != "reach" and v is not None}
        assert got == want, got["id"]
        seen |= set(got)
    assert {"nationality", "country_of_residence", "not_ranked"} <= seen  # the demo exercises every optional key the store keeps
    assert "reach" not in seen
    assert any(p.get("reach") for p in persons.values())  # the snapshot rows do carry reach: analytics reads it from there


def test_a_public_store_built_from_the_demo_has_no_reach_property_on_any_person(tmp_path):
    # S5: the store zip and the tab pack must carry no k: id. The store that build-store writes goes through the same load step.
    from ubograph.store import build_store
    out = tmp_path / "store"
    build_store(DEMO, out)
    with Store.open(out) as store:
        keys = {k for r in store.run_cypher("MATCH (n:Person) RETURN keys(n) AS k", row_cap=10000) for k in r["k"]}
        assert "reach" not in keys
    text = "".join(p.read_bytes().decode("latin-1") for p in out.rglob("*") if p.is_file())
    reach = [p["reach"] for p in sn.read_snapshot(DEMO).nodes["Person"] if p.get("reach")]
    assert reach and not any(r in text for r in reach), "a k: id is in the store files"


def test_the_ubo_rows_take_their_reach_from_the_snapshot_rows_not_from_the_store():
    rows = [{"person": "p:1", "reach": None, "company": "c:1"}, {"person": "p:2", "reach": None, "company": "c:1"},
            {"person": "p:1", "reach": None, "company": "c:2"}]
    persons = {"p:1": {"id": "p:1", "reach": "k:" + "b" * 26}, "p:2": {"id": "p:2"}}
    an.attach_reach(rows, persons)
    assert [r["reach"] for r in rows] == ["k:" + "b" * 26, None, "k:" + "b" * 26]


def test_derive_template_equals_the_m3_derive_on_both_golden_worlds():
    dbs = {name: m3.build_db(graph) for name, (graph, _g) in m3.WORLDS.items()}
    try:
        checked = 0
        for world, (graph, golden) in m3.WORLDS.items():
            lo_of = {e["id"]: e["lo"] for e in graph["edges"]}
            db = dbs[world]
            links = [dict(r) for r in db.execute("MATCH (x:Company)-[r:CONTROLS]->(y:Company) RETURN x.id AS src, y.id AS dst, r.id AS id")]
            for case in golden["cases"]:
                if case["template"] == "path":
                    continue
                item = m3.ITEMS[case["template"]]
                _a, text, params = m3.render(item, m3._values(item, case["args"]))
                got = [dict(r) for r in db.execute(text, params)]
                want = m3._derive(case, got, db, graph)[:3]
                have = an.derive_template(case["template"], got, lo_of, m3._asked(case), links=links)
                assert sorted(have[0]) == sorted(want[0]) and set(have[1]) == set(want[1]) and set(have[2]) == set(want[2]), case["id"]
                checked += 1
        assert checked >= 20
    finally:
        for d in dbs.values():
            d.close()


def test_the_digest_is_the_first_16_hex_of_sha256_over_the_three_sorted_lists():
    import hashlib
    assert an.digest(["b", "a"], {"y", "x"}, ["r:2", "r:1"]) == hashlib.sha256(b"a,b|x,y|r:1,r:2").hexdigest()[:16]
    assert an.digest([], set(), set()) == hashlib.sha256(b"||").hexdigest()[:16]


def test_the_queries_load_with_refs_resolved_and_run_read_only():
    items = json.loads(an.QUERIES_FILE.read_text(encoding="utf-8"))["items"]
    q = an.load_queries()
    assert len(q) == len(items)
    assert "MATCH p = (top)-[:CONTROLS*1..$$max_depth$$]" in q["owners"]["text"]
    assert all("text" in v for v in q.values())


def test_the_cli_registers_web_analytics_and_prints_a_one_line_result(tmp_path, capsys):
    assert cli.COMMANDS["web-analytics"] == "ubograph.analytics:cmd_web_analytics"
    assert cli.main(["web-analytics", str(TINY), str(tmp_path / "o")]) == 1  # the manifest name is "tiny", not uk or demo
    assert "dataset id" in capsys.readouterr().err
    assert cli.main(["web-analytics", str(TINY)]) == 2
    assert cli.main(["web-analytics", str(TINY), str(tmp_path / "o"), "--digests"]) == 2
