"""OWNER-998: the cut that makes the two sample worlds small enough for Explore to draw every node (src/ubograph/fixtures/subset.py).

Synthetic worlds test the rules one at a time (rows are only dropped, a must-keep piece survives, the same input gives the same output,
the target is respected, the feature tags keep a loop, a nominee and every protected person). The real worlds test what the cut
promises the product: the named ids survive and the sizes hold.
"""
from __future__ import annotations

import copy
import json
import re
from pathlib import Path

import pytest

from ubograph.fixtures import subset, world, world2

REPO = Path(__file__).resolve().parent.parent


# ---- a small synthetic world: every piece is a person holding one company (2 nodes), plus whatever a test adds -------------------------


def person(n: int, kind: str = "named") -> dict:
    return {"id": f"p:T{n:04d}", "kind": kind}


def company(n: int, status: str = "active") -> dict:
    return {"id": f"c:T{n:04d}", "name": f"Test Company {n}", "status": status}


def holds(p: int, c: int, **extra) -> dict:
    return {"id": f"r:T{p:04d}-{c:04d}", "src": f"p:T{p:04d}", "dst": f"c:T{c:04d}", "bands": "25-50", **extra}


def plain_world(pieces: int, *, base: int = 0) -> tuple[dict, dict]:
    """`pieces` identical two-node pieces; ids start at `base`."""
    n = range(base, base + pieces)
    return (
        {"Company": [company(i) for i in n], "Entity": [], "Person": [person(i) for i in n]},
        {"CONTROLS": [holds(i, i) for i in n], "OFFICER_OF": [], "MAYBE_SAME": []},
    )


def add_loop(nodes: dict, rels: dict, a: int, b: int) -> None:
    """Two companies that control each other (one piece of 2 nodes, a control loop)."""
    nodes["Company"] += [company(a), company(b)]
    rels["CONTROLS"] += [
        {"id": f"r:T{a:04d}-{b:04d}", "src": f"c:T{a:04d}", "dst": f"c:T{b:04d}", "bands": "50-75"},
        {"id": f"r:T{b:04d}-{a:04d}", "src": f"c:T{b:04d}", "dst": f"c:T{a:04d}", "bands": "50-75"},
    ]


def add_nominee(nodes: dict, rels: dict, p: int, c: int) -> None:
    """A person who is an officer of a company through a nominee arrangement (one piece of 2 nodes)."""
    nodes["Company"].append(company(c))
    nodes["Person"].append(person(p))
    rels["OFFICER_OF"].append({"id": f"o:T{p:04d}-{c:04d}", "src": f"p:T{p:04d}", "dst": f"c:T{c:04d}", "role": "director", "nominee": True})


def add_influence_chain(nodes: dict, rels: dict, p: int, c1: int, c2: int) -> None:
    """A person who controls a company by influence alone, which itself holds a second company (one piece of 3 nodes)."""
    nodes["Person"].append(person(p))
    nodes["Company"] += [company(c1), company(c2)]
    rels["CONTROLS"] += [
        {"id": f"r:T{p:04d}-{c1:04d}", "src": f"p:T{p:04d}", "dst": f"c:T{c1:04d}", "bands": ["significant_influence"]},
        {"id": f"r:T{c1:04d}-{c2:04d}", "src": f"c:T{c1:04d}", "dst": f"c:T{c2:04d}", "bands": ["shares_50_75", "votes_50_75"]},
    ]


def add_protected(nodes: dict, rels: dict, count: int, base: int = 700) -> None:
    for i in range(count):  # each a protected person holding one company (2 nodes a piece)
        nodes["Person"].append(person(base + i, "protected"))
        nodes["Company"].append(company(base + i))
        rels["CONTROLS"].append(holds(base + i, base + i))


def ids(nodes: dict) -> set[str]:
    return {r["id"] for rows in nodes.values() for r in rows}


def count(nodes: dict) -> int:
    return sum(len(rows) for rows in nodes.values())


# ---- rows are only dropped ---------------------------------------------------------------------------------------------------------


def check_only_dropped(nodes: dict, rels: dict, out_nodes: dict, out_rels: dict) -> None:
    for label, rows in out_nodes.items():
        by_id = {r["id"]: r for r in nodes[label]}
        for r in rows:
            assert r == by_id[r["id"]], f"{r['id']} was changed, not only kept"
    for label, rows in out_rels.items():
        by_id = {r["id"]: r for r in rels[label]}
        for r in rows:
            assert r == by_id[r["id"]], f"link {r['id']} was changed, not only kept"
    kept = ids(out_nodes)
    for rows in out_rels.values():
        for r in rows:
            assert r["src"] in kept and r["dst"] in kept, f"{r['id']} points at a dropped node"


def test_rows_are_only_dropped_never_added_or_changed():
    nodes, rels = plain_world(30)
    add_loop(nodes, rels, 100, 101)
    add_nominee(nodes, rels, 200, 201)
    before = copy.deepcopy((nodes, rels))
    out_nodes, out_rels = subset.cut_rows(nodes, rels, must_keep=["c:T0003"], target=12)
    assert (nodes, rels) == before, "the input is not touched"
    check_only_dropped(nodes, rels, out_nodes, out_rels)
    assert 0 < count(out_nodes) < count(nodes)
    assert set(out_nodes) == set(nodes) and set(out_rels) == set(rels), "every label and link type is still a key"


def test_a_piece_is_never_cut_through():
    """A piece with a chain of three companies is kept whole or dropped whole: no link points at a dropped node."""
    nodes, rels = plain_world(10)
    nodes["Company"] += [company(300), company(301), company(302)]
    rels["CONTROLS"] += [
        {"id": "r:T300-301", "src": "c:T0300", "dst": "c:T0301", "bands": "50-75"},
        {"id": "r:T301-302", "src": "c:T0301", "dst": "c:T0302", "bands": "50-75"},
    ]
    for target in (2, 4, 5, 7, 9, 13):
        out_nodes, out_rels = subset.cut_rows(nodes, rels, must_keep=[], target=target)
        check_only_dropped(nodes, rels, out_nodes, out_rels)
        chain = {"c:T0300", "c:T0301", "c:T0302"}
        assert chain <= ids(out_nodes) or not (chain & ids(out_nodes)), f"target {target}: the chain was cut through"


# ---- a must-keep piece survives -----------------------------------------------------------------------------------------------------


def test_the_piece_that_holds_a_must_keep_id_survives_whole():
    nodes, rels = plain_world(40)
    out_nodes, out_rels = subset.cut_rows(nodes, rels, must_keep=["c:T0017"], target=6)
    assert {"c:T0017", "p:T0017"} <= ids(out_nodes), "the piece of the must-keep company is whole"
    assert any(r["id"] == "r:T0017-0017" for r in out_rels["CONTROLS"])


def test_a_must_keep_piece_larger_than_the_target_is_still_kept():
    nodes, rels = plain_world(10)
    nodes["Company"] += [company(400 + i) for i in range(6)]
    rels["CONTROLS"] += [{"id": f"r:T{400 + i}-{401 + i}", "src": f"c:T{400 + i:04d}", "dst": f"c:T{401 + i:04d}", "bands": "75-100"} for i in range(5)]
    out_nodes, _ = subset.cut_rows(nodes, rels, must_keep=["c:T0403"], target=3)
    assert {f"c:T{400 + i:04d}" for i in range(6)} <= ids(out_nodes), "all 6 of the piece"
    assert count(out_nodes) == 6, "and nothing else: the target is already passed"


def test_an_id_that_is_not_in_the_world_is_ignored():
    nodes, rels = plain_world(5)
    out_nodes, out_rels = subset.cut_rows(nodes, rels, must_keep=["c:ZZ999999"], target=4)
    check_only_dropped(nodes, rels, out_nodes, out_rels)
    assert count(out_nodes) <= 4


# ---- the same input gives the same output -----------------------------------------------------------------------------------------


def test_same_input_same_output():
    nodes, rels = plain_world(60)
    add_loop(nodes, rels, 100, 101)
    add_nominee(nodes, rels, 200, 201)
    a = subset.cut_rows(copy.deepcopy(nodes), copy.deepcopy(rels), must_keep=["c:T0005"], target=24)
    b = subset.cut_rows(copy.deepcopy(nodes), copy.deepcopy(rels), must_keep=["c:T0005"], target=24)
    assert json.dumps(a, sort_keys=True) == json.dumps(b, sort_keys=True)


def test_the_row_order_of_the_input_does_not_change_what_is_kept():
    nodes, rels = plain_world(60)
    add_loop(nodes, rels, 100, 101)
    add_nominee(nodes, rels, 200, 201)
    flipped_nodes = {k: list(reversed(v)) for k, v in nodes.items()}
    flipped_rels = {k: list(reversed(v)) for k, v in rels.items()}
    a, _ = subset.cut_rows(nodes, rels, must_keep=["c:T0005"], target=24)
    b, _ = subset.cut_rows(flipped_nodes, flipped_rels, must_keep=["c:T0005"], target=24)
    assert ids(a) == ids(b)


# ---- the filler is a fixed cross-section, and a salt picks another one ---------------------------------------------------------------------


def test_a_salt_changes_the_filler_and_nothing_else_about_the_rules():
    """Step 4 (the filler) and the tie-break of the coverage pass order pieces by sha256(salt + smallest id). A different salt is another fixed
    cross-section of the same world: it may keep other filler pieces, but the rules (only dropped, must-keep whole, target, loop and nominee
    kept) hold for every salt, and each salt on its own gives the same answer every time."""
    nodes, rels = plain_world(80)
    add_loop(nodes, rels, 500, 501)
    add_nominee(nodes, rels, 600, 601)
    kept = {}
    for salt in ("", "a", "b", "c", "d"):
        out_nodes, out_rels = subset.cut_rows(nodes, rels, must_keep=["c:T0001"], target=30, salt=salt)
        again, _ = subset.cut_rows(nodes, rels, must_keep=["c:T0001"], target=30, salt=salt)
        assert ids(out_nodes) == ids(again), "the same salt gives the same cut"
        check_only_dropped(nodes, rels, out_nodes, out_rels)
        assert count(out_nodes) <= 30 and "c:T0001" in ids(out_nodes)
        assert {"c:T0500", "c:T0501"} <= ids(out_nodes) and any(r.get("nominee") for r in out_rels["OFFICER_OF"])
        kept[salt] = frozenset(ids(out_nodes))
    assert len(set(kept.values())) > 1, "a salt is a real choice: not every salt gives the same filler"


# ---- the target is respected ---------------------------------------------------------------------------------------------------------


@pytest.mark.parametrize("target", [2, 3, 10, 25, 61, 400])
def test_target_is_respected(target):
    nodes, rels = plain_world(100)
    add_loop(nodes, rels, 500, 501)
    out_nodes, _ = subset.cut_rows(nodes, rels, must_keep=["c:T0001"], target=target)
    assert count(out_nodes) <= max(target, 2), "never over the target while the must-keep piece fits"
    assert count(out_nodes) >= min(target, count(nodes)) - 1, "and the budget is used, not left over"


def test_a_target_over_the_world_keeps_everything():
    nodes, rels = plain_world(8)
    out_nodes, out_rels = subset.cut_rows(nodes, rels, must_keep=[], target=1000)
    assert out_nodes == nodes and out_rels == rels


# ---- the tags keep what the world plants ---------------------------------------------------------------------------------------------


@pytest.mark.parametrize("base", [1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000])
def test_tags_cover_a_loop_and_a_nominee(base):
    """40 plain pieces and one loop and one nominee piece, room for 3 pieces: the loop and the nominee are in, whatever the ids hash to."""
    nodes, rels = plain_world(40, base=base)
    add_loop(nodes, rels, 9000 + base, 9001 + base)
    add_nominee(nodes, rels, 9100 + base, 9101 + base)
    out_nodes, out_rels = subset.cut_rows(nodes, rels, must_keep=[f"c:T{base:04d}"], target=6)
    assert {f"c:T{9000 + base}", f"c:T{9001 + base}"} <= ids(out_nodes), "the control loop is kept"
    assert any(r.get("nominee") for r in out_rels["OFFICER_OF"]), "the nominee link is kept"
    assert count(out_nodes) <= 6


def test_every_protected_person_is_its_own_coverage():
    """Protected persons carry no field but their kind; the cut still keeps as many of them as it has room for, before plain filler."""
    nodes, rels = plain_world(60)
    add_protected(nodes, rels, 10)
    out_nodes, _ = subset.cut_rows(nodes, rels, must_keep=["c:T0001"], target=2 + 2 * 10)
    protected = [r["id"] for r in out_nodes["Person"] if r["kind"] == "protected"]
    assert len(protected) == 10, "room for ten pieces after the must-keep one, all ten are protected persons"


def influence_world(protected: int) -> tuple[dict, dict]:
    """40 plain two-node pieces with majority bands, `protected` protected-person pieces, and the must-keep piece c:T0001, which already holds
    every tag the pieces below have (majority bands, a chain of depth 2, an influence-only link as the LAST link of a chain)."""
    nodes, rels = plain_world(40, base=10)
    for r in rels["CONTROLS"]:
        r["bands"] = ["shares_50_75", "votes_50_75"]
    nodes["Person"].append(person(1))
    nodes["Company"] += [company(1), company(2), company(3)]
    rels["CONTROLS"] += [
        {"id": "r:T1-1", "src": "p:T0001", "dst": "c:T0001", "bands": ["shares_50_75", "votes_50_75"]},
        {"id": "r:T1-2", "src": "c:T0001", "dst": "c:T0002", "bands": ["shares_50_75", "votes_50_75"]},
        {"id": "r:T1-3", "src": "p:T0001", "dst": "c:T0003", "bands": ["significant_influence"]},
    ]
    add_protected(nodes, rels, protected)
    return nodes, rels


@pytest.mark.parametrize("base", [1000, 2000, 3000, 4000])
def test_every_spelling_of_an_entity_country_is_kept(base):
    """The Insights map groups five spellings of the United States into one place: a cut that drops the entities that carry them leaves that
    grouping with nothing to group. Each distinct `country` of an entity is a tag."""
    nodes, rels = plain_world(40, base=base)
    spellings = ["United States", "USA", "U.S.A.", "Delaware", "State of Delaware", "Cayman Islands"]
    for i, name in enumerate(spellings):  # one entity per spelling, each holding one company (2 nodes a piece)
        nodes["Entity"].append({"id": f"e:T{base + 500 + i:04d}", "kind": "corporate", "name": f"Entity {i}", "country": name})
        nodes["Company"].append(company(base + 500 + i))
        rels["CONTROLS"].append({"id": f"r:E{base + 500 + i}", "src": f"e:T{base + 500 + i:04d}", "dst": f"c:T{base + 500 + i:04d}", "bands": "25-50"})
    out_nodes, _ = subset.cut_rows(nodes, rels, must_keep=[f"c:T{base:04d}"], target=2 + 2 * len(spellings))
    assert sorted(e["country"] for e in out_nodes["Entity"]) == sorted(spellings)


@pytest.mark.parametrize("base", [1000, 2000, 3000, 4000, 5000, 6000])
def test_the_nominee_flag_alone_is_coverage(base):
    """Every piece has an officer link in the same role; one of them is a nominee. Only the flag tells it apart, and the cut keeps it."""
    nodes, rels = plain_world(40, base=base)
    for i in range(base, base + 40):
        rels["OFFICER_OF"].append({"id": f"o:T{i:04d}-{i:04d}", "src": f"p:T{i:04d}", "dst": f"c:T{i:04d}", "role": "director", "nominee": False})
    nodes["Company"].append(company(9101 + base))
    nodes["Person"].append(person(9100 + base))
    rels["OFFICER_OF"].append({"id": "o:TN", "src": f"p:T{9100 + base:04d}", "dst": f"c:T{9101 + base:04d}", "role": "director", "nominee": True})
    out_nodes, out_rels = subset.cut_rows(nodes, rels, must_keep=[f"c:T{base:04d}"], target=4)
    assert any(r.get("nominee") for r in out_rels["OFFICER_OF"]), "the nominee link is kept"
    assert count(out_nodes) <= 4


@pytest.mark.parametrize("base", [1000, 2000, 3000, 4000])
def test_every_size_of_control_loop_is_kept(base):
    """Insights draws a bar for each ring size (2, 3, 4, 5 companies): a loop of each size is its own coverage, not just 'has a loop'."""
    nodes, rels = plain_world(40, base=base)
    for size, first in ((2, 600), (3, 700), (4, 800), (5, 900)):
        ring = [base + first + i for i in range(size)]
        for c in ring:
            nodes["Company"].append(company(c))
        for i, c in enumerate(ring):
            d = ring[(i + 1) % size]
            rels["CONTROLS"].append({"id": f"r:T{c}-{d}", "src": f"c:T{c:04d}", "dst": f"c:T{d:04d}", "bands": "50-75"})
    out_nodes, out_rels = subset.cut_rows(nodes, rels, must_keep=[f"c:T{base:04d}"], target=2 + 2 + 3 + 4 + 5)
    assert subset._loop_sizes([(r["src"], r["dst"]) for r in out_rels["CONTROLS"]]) == {2, 3, 4, 5}


@pytest.mark.parametrize("base", [1000, 2000, 3000, 4000])
def test_the_deepest_chain_that_starts_at_a_person_is_kept(base):
    """Insights counts chains from a person down (a chain of 3 to 8 links). A deep chain that starts at an entity is not that chain: the depth of
    chains from a person is its own coverage."""
    nodes, rels = plain_world(40, base=base)

    def chain(first: int, size: int, top_kind: str) -> None:
        ids_ = [base + first + i for i in range(size)]
        top = f"{top_kind}:T{ids_[0]:04d}"
        nodes["Person" if top_kind == "p" else "Entity"].append({"id": top, "kind": "named"} if top_kind == "p" else {"id": top, "kind": "corporate", "name": "E"})
        for c in ids_[1:]:
            nodes["Company"].append(company(c))
        names = [top] + [f"c:T{c:04d}" for c in ids_[1:]]
        for a_, b_ in zip(names, names[1:]):
            rels["CONTROLS"].append({"id": f"r:{a_}-{b_}", "src": a_, "dst": b_, "bands": "50-75"})

    chain(600, 6, "e")  # an entity at the top of a chain of 5 links: the must-keep piece
    chain(700, 6, "p")  # a person at the top of a chain of 5 links
    out_nodes, out_rels = subset.cut_rows(nodes, rels, must_keep=[f"c:T{base:04d}", f"c:T{base + 601:04d}"], target=2 + 6 + 6)
    assert f"p:T{base + 700:04d}" in {r["id"] for r in out_nodes["Person"]}


def test_loop_sizes_are_the_sizes_of_the_strongly_connected_groups():
    assert subset._loop_sizes([("a", "b"), ("b", "a")]) == {2}
    assert subset._loop_sizes([("a", "b"), ("b", "c"), ("c", "a"), ("c", "d")]) == {3}
    assert subset._loop_sizes([("a", "b"), ("b", "c")]) == set(), "a chain is no loop"
    assert subset._loop_sizes([("a", "a")]) == set(), "a company that holds itself is not a ring of companies"
    assert subset._loop_sizes([("a", "b"), ("b", "a"), ("b", "c"), ("c", "d"), ("d", "c")]) == {2}
    assert subset._loop_sizes([]) == set()


def test_an_influence_only_link_inside_a_chain_is_kept_before_protected_persons():
    """The register test reads a chain with an influence-only link that is not its last as connected (Insights, Trace): the cut keeps one such
    chain, ahead of the protected persons, which take what room is left."""
    nodes, rels = influence_world(8)
    add_influence_chain(nodes, rels, 800, 800, 801)
    out_nodes, _ = subset.cut_rows(nodes, rels, must_keep=["c:T0001"], target=5 + 3 + 14)
    assert {"p:T0800", "c:T0800", "c:T0801"} <= ids(out_nodes), "the influence chain is in"
    assert sum(1 for r in out_nodes["Person"] if r["kind"] == "protected") == 7, "and the room it did not take went to protected persons"


def test_an_influence_link_that_is_the_last_of_its_chain_is_not_a_shape_of_its_own():
    nodes, rels = influence_world(8)
    nodes["Person"].append(person(900))
    nodes["Company"].append(company(900))
    rels["CONTROLS"].append({"id": "r:T900", "src": "p:T0900", "dst": "c:T0900", "bands": ["significant_influence"]})
    out_nodes, _ = subset.cut_rows(nodes, rels, must_keep=["c:T0001"], target=5 + 16)
    assert "c:T0900" not in ids(out_nodes), "a plain influence link: its piece has no tag the other pieces lack"
    assert sum(1 for r in out_nodes["Person"] if r["kind"] == "protected") == 8


def test_an_influence_link_inside_a_control_loop_is_not_a_chain():
    """A chain does not turn back on itself: an influence link that closes a loop is no chain with a weak link in the middle."""
    persons = {"p:A"}
    loop = [
        {"id": "r1", "src": "p:A", "dst": "c:1", "bands": ["shares_25_50"]},
        {"id": "r2", "src": "c:1", "dst": "c:2", "bands": ["shares_50_75"]},
        {"id": "r3", "src": "c:2", "dst": "c:1", "bands": ["significant_influence"]},
    ]
    assert subset._influence_mid_chain(loop, persons) is False
    chain = [
        {"id": "r1", "src": "p:A", "dst": "c:1", "bands": ["shares_50_75"]},
        {"id": "r2", "src": "c:1", "dst": "c:2", "bands": ["significant_influence"]},
        {"id": "r3", "src": "c:2", "dst": "c:3", "bands": ["shares_50_75"]},
    ]
    assert subset._influence_mid_chain(chain, persons) is True
    assert subset._influence_mid_chain(chain[:2], persons) is False, "the influence link is the last link"
    assert subset._influence_mid_chain(chain, set()) is False, "no person at the top"


def test_protected_persons_do_not_displace_a_must_keep_piece():
    nodes, rels = plain_world(10)
    add_protected(nodes, rels, 5)
    out_nodes, _ = subset.cut_rows(nodes, rels, must_keep=["c:T0002"], target=4)
    assert {"c:T0002", "p:T0002"} <= ids(out_nodes)
    assert count(out_nodes) <= 4


# ---- the real worlds -----------------------------------------------------------------------------------------------------------------


def build_uncut(mod):
    """A world before the cut: the cut is switched off for this one build only (world_rows() keeps caching the cut world)."""
    with pytest.MonkeyPatch.context() as mp:
        mp.setattr(mod, "_cut_to_subset", (lambda n, r, f: (n, r, f)) if mod is world else (lambda n, r: (n, r)))
        return mod._build(mod.SEED)


@pytest.fixture(scope="module")
def full_demo():
    nodes, rels, _ = build_uncut(world)
    return nodes, rels


@pytest.fixture(scope="module")
def full_second():
    nodes, rels = build_uncut(world2)
    return nodes, rels


def test_the_demo_cut_only_drops_rows(full_demo):
    nodes, rels = full_demo
    cut_nodes, cut_rels = world.world_rows()
    check_only_dropped(nodes, rels, cut_nodes, cut_rels)
    assert count(nodes) > 9000, "the full world is the big one"


def test_the_demo_cut_is_800_nodes_or_fewer_and_deterministic():
    nodes, rels = world.world_rows()
    assert count(nodes) <= world.SUBSET_NODES == 800
    again = world._build(world.SEED)
    assert json.dumps([nodes, rels], sort_keys=True) == json.dumps(list(again[:2]), sort_keys=True)


def test_the_second_cut_is_1000_nodes_or_fewer():
    nodes, _ = world2.world_rows()
    assert count(nodes) <= world2.SUBSET_NODES == 1000


def test_the_demo_cut_keeps_most_of_the_protected_persons(full_demo):
    """Owner call: the deliberate 45 protected persons stay about 45, not 3. The cut holds 36: the rest of the room goes to the planted kinds and shapes first."""
    full = sum(1 for r in full_demo[0]["Person"] if r["kind"] == "protected")
    kept = sum(1 for r in world.world_rows()[0]["Person"] if r["kind"] == "protected")
    assert full == 45
    assert kept >= 36, f"{kept} of {full} protected persons"


def test_both_cuts_keep_every_country_spelling_of_the_entities(full_demo, full_second):
    """The map and the countries cards group the spellings (five for the United States): none may be lost to the cut."""
    for full, cut in ((full_demo, world.world_rows()), (full_second, world2.world_rows())):
        spellings = {e["country"] for e in full[0]["Entity"]}
        assert spellings <= {e["country"] for e in cut[0]["Entity"]}, spellings - {e["country"] for e in cut[0]["Entity"]}


def test_every_named_id_survives_in_both_cuts():
    keep = json.loads((REPO / "src" / "ubograph" / "fixtures" / "subset_keep.json").read_text(encoding="utf-8"))
    demo, second = ids(world.world_rows()[0]), ids(world2.world_rows()[0])
    assert not [i for i in keep["demo"] if i not in demo], "demo ids missing from the cut"
    assert not [i for i in keep["second"] if i not in second], "second-sample ids missing from the cut"


def test_the_worked_example_is_in_the_cut():
    """AGENTS.md: Brindle Property Ltd (c:ZZ030010), one two-link path and one direct path, and the Zorvex agent with its 120 links."""
    nodes, rels = world.world_rows()
    names = {r["id"]: r["name"] for r in nodes["Company"]}
    assert names["c:ZZ030010"] == "Brindle Property Ltd"
    into = {r["src"] for r in rels["CONTROLS"] if r["dst"] == "c:ZZ030010"}
    assert into == {"c:ZZ030008", "p:W0002"}, into
    assert sum(1 for r in rels["CONTROLS"] if r["src"] == "p:W0009") == 120


def test_user_facing_files_name_no_id_the_cut_dropped(full_demo, full_second):
    """Every company, entity or person id that README, AGENTS, the Ask prompts, the Trace examples or the disclosure name is in the cut, when
    the full world holds it (an id the full world never had, such as the labelled hand illustration, is not this test's business)."""
    full = ids(full_demo[0]) | ids(full_second[0])
    cut = ids(world.world_rows()[0]) | ids(world2.world_rows()[0])
    pat = re.compile(r"\b[cepg]:[A-Z]{1,2}\d{3,6}\b")
    named: dict[str, str] = {}
    for rel in ("README.md", "AGENTS.md", "docs/DISCLOSURE.md", "contracts/report_examples.json", "contracts/ui_text.json",
                "web/src/fixtures/try_asking.json"):
        for i in pat.findall((REPO / rel).read_text(encoding="utf-8")):
            named.setdefault(i, rel)
    lost = {i: f for i, f in named.items() if i in full and i not in cut}
    assert not lost, lost


def test_the_live_ask_prompts_name_a_company_the_demo_holds():
    """NUMBERS-998-CX: the live prompts named Brindle Mill Foods Ltd (c:ZZ000501), a company neither the full nor the cut demo holds."""
    names = {r["name"] for r in world.world_rows()[0]["Company"]}
    ask = json.loads((REPO / "web" / "src" / "fixtures" / "try_asking.json").read_text(encoding="utf-8"))["items"][0]["text"]
    scope = json.loads((REPO / "contracts" / "ui_text.json").read_text(encoding="utf-8"))["agent"]["scope_line"]
    m = re.search(r"Who controls ([^?]+)\?", ask)
    assert m and m.group(1) in names, f"{ask!r}: {m and m.group(1)!r} is not a company of the demo"
    # OWNER-1039: the scope line is shown on an uploaded file too, so it names no company at all
    assert "Who controls" not in scope and "Brindle" not in scope, scope
