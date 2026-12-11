import json
from pathlib import Path

import pytest

from ubograph import snapshot as sn
from ubograph.fixtures import tiny

REPO = Path(__file__).resolve().parent.parent
TINY = REPO / "snapshots" / "tiny"
ANSWERS = json.loads((REPO / "tests" / "expected" / "tiny_answers.json").read_text(encoding="utf-8"))


def C(n):
    return "c:ZZ0001%02d" % n


@pytest.fixture(scope="module")
def snap():
    return sn.read_snapshot(TINY)


def test_tiny_validates_and_counts(snap):
    assert snap.manifest["kind"] == "invented" and snap.manifest["preset"] == "tiny"
    assert snap.manifest["counts"] == {"nodes": {"Company": 34, "Entity": 5, "Person": 6},
                                       "rels": {"CONTROLS": 34, "MAYBE_SAME": 1, "OFFICER_OF": 6}}
    assert snap.manifest["officers"] == {"source": "invented", "fetched_from": None, "fetched_to": None,
                                         "companies": {"fetched": 33, "not_fetched": 1, "failed": 0}}
    assert snap.manifest["source"] is None


def test_committed_files_equal_a_fresh_build(tmp_path, snap):
    out = tmp_path / "tiny"
    tiny.write_tiny(out)
    for p in sorted(TINY.rglob("*")):
        if p.is_file():
            assert (out / p.relative_to(TINY)).read_bytes() == p.read_bytes(), p
    assert {p.relative_to(out) for p in out.rglob("*") if p.is_file()} == \
           {p.relative_to(TINY) for p in TINY.rglob("*") if p.is_file()}


def test_tiny_accounts_is_null_on_every_company(snap):
    assert all(c["accounts"] is None for c in snap.nodes["Company"])  # the power fixture (S2p) carries its own sizes


def test_every_rel_endpoint_exists_and_persons_have_one_rel(snap):
    assert sn.integrity_problems(snap) == []
    ids = {r["id"] for rows in snap.nodes.values() for r in rows}
    for rows in snap.rels.values():
        for r in rows:
            assert r["src"] in ids and r["dst"] in ids
    out_deg = {}
    for typ in ("CONTROLS", "OFFICER_OF"):
        for r in snap.rels[typ]:
            out_deg[r["src"]] = out_deg.get(r["src"], 0) + 1
    for p in snap.nodes["Person"]:
        assert out_deg.get(p["id"]) == 1, p["id"]
    kinds = {p["id"]: p["kind"] for p in snap.nodes["Person"]}
    for r in snap.rels["OFFICER_OF"]:
        if r["src"].startswith("p:"):
            assert kinds[r["src"]] == "officer"
    for r in snap.rels["CONTROLS"]:
        if r["src"].startswith("p:"):
            assert kinds[r["src"]] != "officer"


def test_ids_follow_the_spec(snap):
    assert [c["id"] for c in snap.nodes["Company"]] == [C(n) for n in range(1, 35)]
    assert all(c["number"].startswith("ZZ") for c in snap.nodes["Company"])  # never a real CH prefix
    assert [p["id"] for p in snap.nodes["Person"]] == ["p:P%d" % n for n in range(1, 7)]
    assert [e["id"] for e in snap.nodes["Entity"]] == ["e:E%d" % n for n in range(1, 6)]
    assert [r["id"] for r in snap.rels["CONTROLS"]] == ["r:%03d" % n for n in range(1, 35)]
    assert [r["id"] for r in snap.rels["OFFICER_OF"]] == ["o:%03d" % n for n in range(1, 7)]
    assert [r["id"] for r in snap.rels["MAYBE_SAME"]] == ["m:001"]


def test_spec_names_and_attributes(snap):
    comp = {c["id"]: c for c in snap.nodes["Company"]}
    ent = {e["id"]: e for e in snap.nodes["Entity"]}
    assert comp[C(1)]["name"] == "Alder Retail Ltd" and comp[C(2)]["name"] == "Alder Holdings Ltd"
    assert comp[C(3)]["name"] == "Birch Group Plc" and comp[C(4)]["name"] == "Dune Logistics Ltd"
    assert comp[C(7)]["name"] == "Elm Holdings Ltd" and comp[C(8)]["name"] == "Fern Foods Ltd"
    assert comp[C(20)]["statements"] == ["no-individual-or-entity-with-signficant-control"]  # spelling as filed
    assert comp[C(22)]["statements"] == ["psc-exists-but-not-identified"]
    assert all(c["officers_status"] == "fetched" for n, c in comp.items() if n != C(34))
    assert comp[C(34)]["officers_status"] == "not_fetched"
    assert ent["e:E1"] == {"id": "e:E1", "kind": "corporate", "name": "Cedar Capital SA", "country": "Luxembourg",
                           "country_class": "foreign", "reg_number": "B100", "source": "psc"}
    assert (ent["e:E2"]["name"], ent["e:E2"]["country"], ent["e:E2"]["country_class"], ent["e:E2"]["reg_number"]) == \
           ("Kestrel Nominees Limited", "Jersey", "cd_ot", "9001")
    assert (ent["e:E3"]["name"], ent["e:E3"]["country_class"], ent["e:E3"]["reg_number"]) == \
           ("ALDER HOLDINGS LIMITED", "unknown", "X77")
    assert (ent["e:E4"]["name"], ent["e:E4"]["country_class"], ent["e:E4"]["reg_number"], ent["e:E4"]["source"]) == \
           ("Northgate Secretaries Limited", "uk", "ZZ999999", "officer")
    assert (ent["e:E5"]["name"], ent["e:E5"]["reg_number"], ent["e:E5"]["source"]) == (None, None, "officer")
    persons = {p["id"]: p for p in snap.nodes["Person"]}
    assert persons["p:P4"] == {"id": "p:P4", "display": "Protected person", "kind": "protected"}
    assert persons["p:P5"]["display"] == "Director A" and persons["p:P6"]["display"] == "Secretary A"
    maybe = snap.rels["MAYBE_SAME"][0]
    assert (maybe["src"], maybe["dst"], maybe["score"], maybe["basis"]) == ("e:E3", C(2), 930, "name_trigram")


def strength_of(bands):  # the domain rule of 4.1, written here independently
    if "shares_75_100" in bands or "votes_75_100" in bands:
        return 3
    if "shares_50_75" in bands or "votes_50_75" in bands:
        return 2
    if {"shares_25_50", "votes_25_50", "shares_more_than_25", "votes_more_than_25",
            "appoints_directors", "significant_influence"} & set(bands):
        return 1
    return 0


def test_strengths_match_the_rule(snap):
    for r in snap.rels["CONTROLS"]:
        assert r["strength"] == max(strength_of([b]) for b in r["bands"]), r["id"]
        assert r["strength"] == sn.strength_of(r["bands"]), r["id"]


def edge_map(snap):
    return {r["id"]: r for rows in snap.rels.values() for r in rows}


EDGES_EXPECTED = {  # (src, dst, strength), straight from the table in 6.3, in the listed order
    "r:001": ("e:E1", C(3), 2), "r:002": (C(3), C(2), 3), "r:003": (C(2), C(1), 3), "r:004": ("p:P1", C(1), 1),
    "r:005": ("p:P2", C(7), 3), "r:006": (C(7), C(5), 2), "r:007": (C(7), C(6), 3), "r:008": (C(5), C(4), 3),
    "r:009": (C(6), C(4), 1),
    "r:010": ("p:P3", C(10), 3), "r:011": (C(10), C(9), 3), "r:012": (C(9), C(8), 3), "r:013": (C(10), C(8), 3),
    "r:014": (C(11), C(12), 3), "r:015": (C(12), C(11), 3), "r:016": (C(11), C(13), 2),
    "r:017": (C(14), C(15), 2), "r:018": (C(15), C(16), 2), "r:019": (C(16), C(14), 2),
    "r:020": ("e:E2", C(17), 3), "r:021": (C(3), C(18), 3), "r:022": (C(3), C(19), 1),
    "r:023": (C(22), C(21), 3), "r:024": ("p:P4", C(23), 3), "r:025": ("e:E3", C(24), 1),
}
EDGES_EXPECTED.update({"r:%03d" % (26 + i): (C(26 + i), C(25 + i), 3) for i in range(9)})  # depth chain C25..C34


def test_edges_are_exactly_the_table(snap):
    got = {r["id"]: (r["src"], r["dst"], r["strength"]) for r in snap.rels["CONTROLS"]}
    assert got == EDGES_EXPECTED


def test_officer_rels_are_exactly_the_table(snap):
    got = [(r["id"], r["src"], r["dst"], r["role"], r["role_class"], r["nominee"]) for r in snap.rels["OFFICER_OF"]]
    assert got == [
        ("o:001", "p:P5", C(1), "director", "director", False),
        ("o:002", "p:P6", C(1), "secretary", "secretary", False),
        ("o:003", C(3), C(18), "corporate-director", "director", False),
        ("o:004", "e:E4", C(18), "corporate-secretary", "secretary", False),
        ("o:005", "e:E4", C(19), "corporate-secretary", "secretary", False),
        ("o:006", "e:E5", C(24), "corporate-nominee-director", "director", True),
    ]
    assert snap.rels["OFFICER_OF"][0]["appointed_on"] == "2016-01-04"


# ---- tiny_answers.json is the spec table; check it is well formed and consistent with the fixture ----

def test_answers_file_header():
    assert ANSWERS["format"] == "ubograph-tiny-answers/1" and ANSWERS["snapshot"] == "tiny"
    for key in ("owners_of", "cycles_all", "outside_uk", "siblings", "group_of", "path_between", "find_company",
                "possible_matches", "officers_of", "officer_roles", "signals", "invariants"):
        assert key in ANSWERS, key


def test_owner_paths_are_real_paths_in_the_fixture(snap):
    edges = edge_map(snap)
    seen_cases = set()
    for case in ANSWERS["owners_of"]:
        seen_cases.add(case["args"]["id"])
        for top in case["expect"].get("tops", []):
            assert len(top["rel_ids"]) == top["layers"] == len(top["node_ids"]) - 1
            assert top["node_ids"][0] == top["top"]
            assert top["node_ids"][-1] == case["args"]["id"]
            strengths = []
            for i, rid in enumerate(top["rel_ids"]):
                e = edges[rid]
                assert (e["src"], e["dst"]) == (top["node_ids"][i], top["node_ids"][i + 1]), (case["args"], rid)
                strengths.append(e["strength"])
            assert min(strengths) == top["weakest"], case["args"]
    assert seen_cases == {C(1), C(4), C(8), C(13), C(18), C(20), C(21), C(23), C(24), C(25)}


def test_owners_table_values():
    by = {c["args"]["id"]: c["expect"] for c in ANSWERS["owners_of"]}
    t = lambda c: [(x["top"], x["reason"], x["layers"], x["weakest"]) for x in by[c]["tops"]]
    assert t(C(1)) == [("e:E1", "entity", 3, 2), ("p:P1", "person", 1, 1)]
    assert t(C(4)) == [("p:P2", "person", 3, 2)]
    assert by[C(4)]["tops"][0]["node_ids"] == ["p:P2", C(7), C(5), C(4)]
    assert t(C(8)) == [("p:P3", "person", 2, 3)]
    assert by[C(8)]["tops"][0]["node_ids"] == ["p:P3", C(10), C(8)]
    assert t(C(13)) == [(C(12), "loop", 2, 2)] and by[C(13)]["tops"][0]["loop"] == [C(12), C(11)]
    assert t(C(18)) == [("e:E1", "entity", 2, 2)]
    # the no-rows shape also carries the company's own statements (design 6.1), so an exact-compare oracle test works
    assert by[C(20)] == {"tops": [], "status": "none_registered",
                         "statements": ["no-individual-or-entity-with-signficant-control"]}
    assert t(C(21))[0][:3] == (C(22), "undisclosed", 1)
    assert t(C(23))[0][:3] == ("p:P4", "protected_person", 1)
    assert t(C(24))[0][:3] == ("e:E3", "entity", 1)
    assert t(C(25)) == [(C(33), "depth_limit", 8, 3)]
    depth_case = [c for c in ANSWERS["owners_of"] if c["args"]["id"] == C(25)][0]
    assert depth_case["args"]["max_depth"] == 8


def test_other_tables():
    assert ANSWERS["outside_uk"] == [
        {"args": {"id": C(17)}, "expect": {"items": [{"entity": "e:E2", "country_class": "cd_ot", "layers": 1}]}},
        {"args": {"id": C(1)}, "expect": {"items": [{"entity": "e:E1", "country_class": "foreign", "layers": 3}]}},
    ]
    assert ANSWERS["cycles_all"]["expect"]["includes"] == [[C(11), C(12)], [C(14), C(15), C(16)]]
    assert ANSWERS["siblings"] == [{"args": {"id": C(2)}, "expect": {"groups": [
        {"via": C(3), "siblings": [C(18), C(19)]}]}}]
    assert ANSWERS["group_of"] == [{"args": {"id": C(1)}, "expect": {"members": [C(1), C(2), C(3), C(18), C(19)]}}]
    pb = {(c["args"]["a"], c["args"]["b"]): c["expect"] for c in ANSWERS["path_between"]}
    assert pb[(C(1), C(18))]["hops"] == 3
    assert pb[(C(1), C(18))]["node_ids"] == [C(1), C(2), C(3), C(18)]
    assert pb[(C(1), C(17))] == {"found": False}
    assert ANSWERS["possible_matches"] == [{"args": {"id": "e:E3"}, "expect": {"matches": [C(2)]}}]


def test_search_and_officer_tables():
    fc = {c["args"]["q"]: c["expect"] for c in ANSWERS["find_company"]}
    assert set(fc["alder holdngs"]["top3_contains"]) == {C(2), "e:E3"}
    assert fc["ZZ000101"] == {"exact": C(1)}
    assert fc["northgate secretaries"]["top1"] == "e:E4"
    assert set(fc["northgate secretaries"]["never"]) == {"p:P5", "p:P6"}
    of = {c["args"]["id"]: c["expect"] for c in ANSWERS["officers_of"]}
    assert of[C(1)] == {"ids": ["p:P5", "p:P6"], "status": "listed"}
    assert of[C(18)] == {"ids": [C(3), "e:E4"], "status": "listed"}
    assert of[C(20)] == {"ids": [], "status": "none_active"}
    assert of[C(34)] == {"ids": [], "status": "not_fetched"}
    orl = {c["args"]["id"]: c["expect"] for c in ANSWERS["officer_roles"]}
    assert orl["e:E4"] == {"companies": [C(18), C(19)]} and orl["p:P5"] == {"companies": [C(1)]}
    sg = {c["args"]["id"]: set(c["expect"]["contains"]) for c in ANSWERS["signals"]}
    assert {"controller_is_officer", "corporate_officer"} <= sg[C(18)]
    assert {"nominee_officer", "officer_unnamed"} <= sg[C(24)]
    assert "officers_not_fetched" in sg[C(34)]
    inv = ANSWERS["invariants"]
    assert inv["officer_rels_do_not_change_digest_of"] == [
        "owners_of", "cycles_of", "cycles_all", "outside_uk", "siblings", "group_of", "path_between", "next_hop"]
    assert inv["owners_of_c18_same_with_and_without_officer_rels"] is True


def test_no_rows_answers_carry_the_company_own_statements(snap):
    """N-1: every owners_of case with no tops lists the statements the Company row holds."""
    rows = {c["id"]: c for c in snap.nodes["Company"]}
    empty = [c for c in ANSWERS["owners_of"] if not c["expect"]["tops"]]
    assert [c["args"]["id"] for c in empty] == [C(20)]
    for case in empty:
        assert case["expect"]["statements"] == rows[case["args"]["id"]]["statements"]
