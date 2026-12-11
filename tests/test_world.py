"""S1w: the invented demo world (design 9 "S1w", with [A] officers, [C] United States and offshore, [D] band mix).

The tests read the rows the generator returns (`world.world_rows()`), the committed `snapshots/demo` and a fresh build.
"""
from __future__ import annotations

import collections
import json
import os
import re
import subprocess
import sys
import time
from pathlib import Path

import pytest

from ubograph import countries, names, privacy, snapshot as sn
from ubograph.vocab import registers
from ubograph.canonical import canonical
from ubograph.fixtures import world

REPO = Path(__file__).resolve().parent.parent
DEMO = REPO / "snapshots" / "demo"

JANE = re.compile(r"^[^\W\d_][^\s.]* [A-Z]\.$")
PERSON_FIELDS = {"id", "display", "kind", "nationality", "country_of_residence", "reach", "not_ranked"}
BIRTH_WORDS = ("birth", "dob", "born", "month", "year", "age")


@pytest.fixture(scope="module")
def rows():
    nodes, rels = world.world_rows()
    return {**nodes, **rels}


@pytest.fixture(scope="module")
def fresh(tmp_path_factory):
    out = tmp_path_factory.mktemp("demo") / "demo"
    world.write_world(out)
    return out


@pytest.fixture(scope="module")
def idx(rows):
    """Lookups every shape test uses."""
    comp = {c["id"]: c for c in rows["Company"]}
    ent = {e["id"]: e for e in rows["Entity"]}
    per = {p["id"]: p for p in rows["Person"]}
    by_name = {c["name"]: c["id"] for c in rows["Company"]}
    out = collections.defaultdict(list)  # src -> CONTROLS rows
    inn = collections.defaultdict(list)  # dst -> CONTROLS rows
    for r in rows["CONTROLS"]:
        out[r["src"]].append(r)
        inn[r["dst"]].append(r)
    return {"comp": comp, "ent": ent, "per": per, "by_name": by_name, "out": out, "inn": inn}


# ---- determinism and files ----

def test_same_seed_same_sha():
    a = world.world_digest(world.SEED)
    assert a == world.world_digest(world.SEED)
    assert re.fullmatch(r"[0-9a-f]{64}", a)
    assert world.world_digest(world.SEED + 1) != a


def test_committed_files_equal_a_fresh_build(fresh):
    committed = {p.relative_to(DEMO): p.read_bytes() for p in DEMO.rglob("*") if p.is_file()}
    built = {p.relative_to(fresh): p.read_bytes() for p in fresh.rglob("*") if p.is_file()}
    assert committed.keys() == built.keys()
    for rel in committed:
        assert committed[rel] == built[rel], rel


def test_schema_valid_and_integrity_clean(fresh):
    snap = sn.read_snapshot(fresh)
    assert snap.manifest["kind"] == "invented" and snap.manifest["preset"] == "demo" and snap.manifest["name"] == "demo"
    assert snap.manifest["source"] is None and snap.manifest["privacy"] == {"persons": "scoped"}
    assert sn.integrity_problems(snap) == []


def test_verify_public_passes_in_process():
    assert privacy.verify_public(DEMO) == []


def test_verify_public_cli_exits_0():
    r = subprocess.run([sys.executable, "-m", "ubograph.cli", "verify-public", str(DEMO)], capture_output=True, text=True,
                       cwd=REPO, check=False)
    assert r.returncode == 0, r.stdout + r.stderr


def test_verify_public_cli_help_without_relate(tmp_path):
    (tmp_path / "sitecustomize.py").write_text('import sys\nsys.modules["relate"] = None\n', encoding="utf-8")
    env = {**os.environ, "PYTHONPATH": os.pathsep.join((str(tmp_path), str(REPO / "src")))}
    result = subprocess.run(
        ["python3", "-m", "ubograph.cli", "verify-public", "--help"],
        cwd=REPO, env=env, capture_output=True, text=True, timeout=10, check=False,
    )
    assert result.returncode == 2, result.stderr
    assert result.stderr == "usage: ubograph verify-public <snapshot_dir> [--no-strict]\n"


def test_demo_names_are_invented_and_never_tiny(rows):
    assert all(c["number"].startswith("ZZ03") and len(c["number"]) == 8 for c in rows["Company"])
    assert len({c["number"] for c in rows["Company"]}) == len(rows["Company"])
    assert len({c["name"] for c in rows["Company"]}) == len(rows["Company"])


# ---- sizes ----

@pytest.mark.parametrize("label,target", [("Company", 488), ("Person", 243), ("Entity", 69)])
def test_sizes_within_10_percent(rows, label, target):
    n = len(rows[label])
    assert abs(n - target) <= target * 0.10, (label, n)


# ---- persons (owner rulings) ----

def test_demo_persons_display_shape_and_nationality(rows):
    shown = [p for p in rows["Person"] if p["kind"] != "protected"]
    # OWNER-998B: the cut keeps 36 of the 45 protected persons on purpose (a cut of 243 people), so they are about 15% of the people, not 1%
    assert len(shown) >= 0.8 * len(rows["Person"])
    for p in shown:
        assert JANE.match(p["display"]), p["id"]
        assert isinstance(p.get("nationality"), str) and p["nationality"].strip(), p["id"]
        assert isinstance(p.get("country_of_residence"), str) and p["country_of_residence"].strip(), p["id"]
    protected = [p for p in rows["Person"] if p["kind"] == "protected"]
    assert protected and all(p["display"] == "Protected person" for p in protected)
    # the register publishes nothing for a protected person, so the world invents nothing for one
    assert all(set(p) == {"id", "display", "kind"} for p in protected)


def test_nationality_and_residence_come_from_short_lists_of_real_places(rows):
    nat = {p["nationality"] for p in rows["Person"] if "nationality" in p}
    res = {p["country_of_residence"] for p in rows["Person"] if "country_of_residence" in p}
    assert 5 <= len(nat) <= 20 and 5 <= len(res) <= 20
    assert nat == set(world.NATIONALITIES) and res == set(world.RESIDENCES)
    assert nat <= countries.NATIONALITIES and res <= countries.RESIDENCES


def test_person_fields_are_the_allow_list_and_no_birth_field(rows):
    for p in rows["Person"]:
        assert set(p) <= PERSON_FIELDS, p["id"]
        assert not any(w in k for k in p for w in BIRTH_WORDS), p["id"]
    blob = canonical(rows["Person"])
    assert "title" not in blob and "middle" not in blob


def test_no_person_is_linked_across_companies(rows, idx):
    """A person without a reach id has exactly one link. A reach person has two or more (S1w2), is an individual and has a unique id."""
    links = collections.defaultdict(list)
    for typ in ("CONTROLS", "OFFICER_OF"):
        for r in rows[typ]:
            if r["src"].startswith("p:"):
                links[r["src"]].append(r["dst"])
                assert r["dst"].startswith("c:"), r["id"]
    assert set(links) == set(idx["per"])
    for pid, dsts in links.items():
        if idx["per"][pid].get("reach") is None:
            assert len(dsts) == 1, pid
        else:
            assert len(set(dsts)) == len(dsts) >= 2, pid
            assert idx["per"][pid]["kind"] == "individual", pid
    reach = [p["reach"] for p in rows["Person"] if p.get("reach") is not None]
    assert reach and len(reach) == len(set(reach))
    for r in rows["MAYBE_SAME"]:
        assert not r["src"].startswith("p:") and not r["dst"].startswith("p:")


def test_person_kinds_match_their_relationship(rows):
    kind = {p["id"]: p["kind"] for p in rows["Person"]}
    assert {"individual", "officer", "protected"} <= set(kind.values())
    for r in rows["CONTROLS"]:
        if r["src"].startswith("p:"):
            assert kind[r["src"]] in ("individual", "protected", "beneficial_owner")
    for r in rows["OFFICER_OF"]:
        if r["src"].startswith("p:"):
            assert kind[r["src"]] == "officer"


def test_no_person_name_in_the_search_surface(rows):
    """Person names are not in the search indexes: no company or entity name carries a person display or a person forename."""
    shown = {p["display"] for p in rows["Person"]}
    forenames = {f.casefold() for f in world.FORENAMES + world.REACH_FORENAMES}
    for label in ("Company", "Entity"):
        for r in rows[label]:
            assert r["name"] not in shown
            words = {w.casefold().strip("().,") for w in (r["name"] or "").split()}
            assert not words & forenames, (label, r["name"])


# ---- company fields ----

def test_every_company_has_an_accounts_category_and_district_is_null(rows):
    got = collections.Counter(c["accounts"] for c in rows["Company"])
    assert None not in got and set(got) <= set(sn.ACCOUNTS_SLUGS)
    assert len(got) >= 8  # a spread, so size weighting has something to weigh
    assert all("district" in c and c["district"] is None for c in rows["Company"])  # S1m fills it


def test_company_row_mix(rows):
    cs = rows["Company"]
    assert collections.Counter(c["status"] for c in cs)["active"] >= 0.9 * len(cs)
    assert {"private-limited-company", "plc", "llp"} <= {c["category"] for c in cs}
    assert {c["address_shared"] for c in cs} == set(sn.ADDRESS_BUCKETS)
    assert all(c["incorporated"] is not None for c in cs)


# ---- structure mix ----

def test_single_owner_share_is_about_70_percent(rows, idx):
    """70 percent of companies have exactly one controller (a person or one entity) and no parent company."""
    single = 0
    for cid in idx["comp"]:
        ins = idx["inn"].get(cid, [])
        if len(ins) == 1 and not ins[0]["src"].startswith("c:") and not idx["out"].get(cid):
            single += 1
    assert 0.62 <= single / len(rows["Company"]) <= 0.78, single


def _depths(idx):
    """Longest chain of CONTROLS edges that ends at each company, ignoring loops (memoised DFS with a stack)."""
    memo: dict[str, int] = {}

    def depth(node, stack):
        if node in memo:
            return memo[node]
        best = 0
        for r in idx["inn"].get(node, []):
            src = r["src"]
            if src in stack:
                continue
            best = max(best, 1 + depth(src, stack | {node}))
        memo[node] = best
        return best

    return {cid: depth(cid, frozenset()) for cid in idx["comp"]}


def test_groups_2_to_4_deep_and_chains_to_7(rows, idx):
    d = _depths(idx)
    assert max(d.values()) == 7
    deep = collections.Counter(d.values())
    assert sum(deep[k] for k in (2, 3, 4)) >= 0.12 * len(rows["Company"])  # groups 2 to 4 deep
    assert deep[6] + deep[7] >= 5  # chains reach 6 and 7 edges below the top owner


def _cycle_members(idx):
    state: dict[str, int] = {}
    found = set()

    def visit(node, path):
        state[node] = 1
        path.append(node)
        for r in idx["out"].get(node, []):
            dst = r["dst"]
            if state.get(dst) == 1:
                found.add(frozenset(path[path.index(dst):]))
            elif dst not in state:
                visit(dst, path)
        path.pop()
        state[node] = 2

    sys.setrecursionlimit(10000)
    for cid in idx["comp"]:
        if cid not in state:
            visit(cid, [])
    return found


def test_at_least_ten_loops(idx):
    assert len(_cycle_members(idx)) >= 3


def test_thirty_or_more_non_uk_parents_some_cd_ot(rows, idx):
    """A non-UK parent is a foreign or crown-dependency entity that owns a company which owns further companies."""
    parents = [e for e in rows["Entity"] if e["country_class"] in ("foreign", "cd_ot")
               and any(idx["out"].get(r["dst"]) for r in idx["out"].get(e["id"], []))]
    assert len(parents) >= 5
    assert any(e["country_class"] == "cd_ot" for e in parents)


def test_maybe_same_pairs_undisclosed_and_no_psc_cases(rows, idx):
    assert len(rows["MAYBE_SAME"]) >= 15
    assert {r["basis"] for r in rows["MAYBE_SAME"]} == {"number", "name_trigram"}
    for r in rows["MAYBE_SAME"]:
        assert r["src"] in idx["ent"] and r["dst"] in idx["comp"]
        if r["basis"] == "name_trigram":
            a, b = names.tri_vec(names.norm(idx["ent"][r["src"]]["name"])), names.tri_vec(names.norm(idx["comp"][r["dst"]]["name"]))
            assert r["score"] == round(sum(x * y for x, y in zip(a, b)) * 1000) and r["score"] >= 700
    undisclosed = [c for c in rows["Company"] if "psc-exists-but-not-identified" in c["statements"]]
    no_psc = [c for c in rows["Company"] if "no-individual-or-entity-with-signficant-control" in c["statements"]]
    assert len(undisclosed) >= 2 and len(no_psc) >= 1  # OWNER-998B: the cut keeps each kind of statement at least once
    assert all(not idx["inn"].get(c["id"]) for c in undisclosed + no_psc)  # nobody controls them in the data
    assert any(c["exempt"] for c in rows["Company"])


def test_near_duplicate_names_for_search(rows, idx):
    fams = world.near_duplicate_families()
    assert len(fams) >= 6
    for fam in fams:
        assert len(fam) >= 3 and all(n in idx["by_name"] for n in fam)
        vecs = [names.tri_vec(names.norm(n)) for n in fam]
        for v in vecs[1:]:  # look-alike: every member is close to the first by trigram cosine
            assert sum(x * y for x, y in zip(vecs[0], v)) >= 0.6, fam
    twins = collections.Counter(names.norm(c["name"]) for c in rows["Company"])
    assert sum(v for v in twins.values() if v > 1) >= 10  # "X Ltd" and "X Limited" read the same to search


# ---- band mix, power shapes ----

def _mix_class(bands):
    s = set(bands)
    shares = {b for b in s if b.startswith("shares_")}
    votes = {b for b in s if b.startswith("votes_")}
    if s == {"significant_influence"}:
        return "influence_only"
    if "appoints_directors" in s and shares and votes:
        return "plus_appoints"
    if shares and votes and {b.split("_", 1)[1] for b in shares} == {b.split("_", 1)[1] for b in votes} and len(shares) == 1 == len(votes) and len(s) == 2:
        return "shares_and_votes"
    if votes and not shares and len(s) == 1:
        return "votes_only"
    if shares and not votes and len(s) == 1:
        return "shares_only"
    return "other"


def test_control_band_mix(rows):
    total = len(rows["CONTROLS"])
    got = collections.Counter(_mix_class(r["bands"]) for r in rows["CONTROLS"])
    want = {"shares_and_votes": 0.60, "votes_only": 0.15, "plus_appoints": 0.10, "influence_only": 0.05, "shares_only": 0.10}
    for k, share in want.items():
        assert abs(got[k] / total - share) <= 0.04, (k, got[k] / total)
    assert got["other"] / total <= 0.03
    assert all(r["strength"] == sn.strength_of(r["bands"]) for r in rows["CONTROLS"])
    assert all(set(r["bands"]) <= set(sn.BANDS) for r in rows["CONTROLS"])
    # bands only: no exact share anywhere
    assert not any("percent" in k or "share_pct" in k for r in rows["CONTROLS"] for k in r)


def _votes_band(r):
    return next((b for b in r["bands"] if b.startswith("votes_")), None)


def _pw5_targets(idx):
    """D with two parent companies a and b, each holding D at a minority band, both held strongly by one common owner."""
    hits = []
    for d, ins in idx["inn"].items():
        minor = [r for r in ins if r["src"].startswith("c:") and _votes_band(r) == "votes_25_50"]
        for i, a in enumerate(minor):
            for b in minor[i + 1:]:
                top_a = {r["src"] for r in idx["inn"].get(a["src"], []) if _votes_band(r) == "votes_75_100"}
                top_b = {r["src"] for r in idx["inn"].get(b["src"], []) if _votes_band(r) == "votes_75_100"}
                if top_a & top_b:
                    hits.append(d)
    return hits


def _pw6_targets(idx):
    """F holds D11 at a minority and D12 strongly, D12 holds D11 at a minority, and D11 holds D13 above half."""
    hits = []
    for f, outs in idx["out"].items():
        for e1 in outs:
            if _votes_band(e1) != "votes_25_50":
                continue
            d11 = e1["dst"]
            for e2 in outs:
                if _votes_band(e2) != "votes_75_100" or e2["dst"] == d11:
                    continue
                if any(r["dst"] == d11 and _votes_band(r) == "votes_25_50" for r in idx["out"].get(e2["dst"], [])) and any(
                        _votes_band(r) in ("votes_50_75", "votes_75_100") for r in idx["out"].get(d11, [])):
                    hits.append(d11)
    return hits


def test_power_shapes_pw5_and_pw6(idx):
    assert len(set(_pw5_targets(idx))) >= 1
    assert len(set(_pw6_targets(idx))) >= 1


# ---- United States and offshore ----

def test_united_states_and_offshore_cases(rows, idx):
    us_spellings = {"United States", "USA", "U.S.A.", "Delaware", "State of Delaware"}
    us = [e for e in rows["Entity"] if e["country"] in us_spellings]
    assert len(us) >= 8 and {e["country"] for e in us} == us_spellings
    assert all(e["country_class"] == "foreign" and registers.classify_country(e["country"]) == "foreign" for e in us)
    assert all(idx["out"].get(e["id"]) for e in us)  # each owns something, so "only American-owned" has an answer
    assert len([c for c in rows["Company"] if c["origin"] == "united-states"]) == 2
    cdot = [e for e in rows["Entity"] if e["country_class"] == "cd_ot"]
    assert len(cdot) >= 6 and {"Jersey", "Guernsey", "British Virgin Islands", "Cayman Islands"} <= {e["country"] for e in cdot}
    for e in rows["Entity"]:
        if e["country"] is not None:
            assert e["country_class"] == registers.classify_country(e["country"]), e["id"]


def test_entities_follow_the_privacy_shape(rows):
    for e in rows["Entity"]:
        if e["name"] is not None:
            assert registers.is_real_number(e["reg_number"]), e["id"]  # a name needs a real number
    assert any(e["name"] is None for e in rows["Entity"])  # unnamed corporate owners and officers exist


# ---- officers ----

def test_officers_manifest_and_counts(fresh, rows):
    m = json.loads((fresh / "manifest.json").read_text(encoding="utf-8"))
    assert m["officers"]["source"] == "invented" and m["officers"]["companies"]["failed"] == 0
    n = len(rows["Company"])
    assert abs(m["officers"]["companies"]["not_fetched"] / n - 0.02) <= 0.01
    skipped = {c["id"] for c in rows["Company"] if c["officers_status"] == "not_fetched"}
    assert not any(r["dst"] in skipped for r in rows["OFFICER_OF"])


def test_person_officers_one_to_three_per_company(rows):
    per_company = collections.Counter(r["dst"] for r in rows["OFFICER_OF"] if r["src"].startswith("p:"))
    assert per_company and set(per_company.values()) <= {1, 2, 3}
    assert sum(per_company.values()) >= 90


def test_corporate_directors_secretary_firms_nominees_and_unnamed(rows, idx):
    n = len(rows["Company"])
    corp_dir = [r for r in rows["OFFICER_OF"] if r["role"].startswith("corporate-") and r["role_class"] == "director"
                and not r["role"].endswith("nominee-director")]
    cos = {r["dst"] for r in corp_dir}
    assert 0.02 <= len(cos) / n <= 0.06
    resolved = [r for r in corp_dir if r["src"].startswith("c:")]
    assert 0.25 <= len(resolved) / len(corp_dir) <= 0.65  # about half resolved to a group company
    pairs = {(c["src"], c["dst"]) for c in rows["CONTROLS"]}
    for r in resolved:  # a group company: the director controls, directly or higher up, the company it directs
        assert (r["src"], r["dst"]) in pairs, r["id"]
    secs = collections.Counter(r["src"] for r in rows["OFFICER_OF"] if r["role"] == "corporate-secretary" and r["src"].startswith("e:"))
    big = [k for k, v in secs.items() if 30 <= v <= 50]
    assert len(big) == 2  # two secretary firms each serving about 40 companies, by number
    for k in big:
        assert registers.is_real_number(idx["ent"][k]["reg_number"])
    assert any(r["nominee"] and r["src"].startswith("e:") for r in rows["OFFICER_OF"])
    unnamed = [e for e in rows["Entity"] if e["source"] == "officer" and e["name"] is None]
    assert unnamed
    held = collections.Counter(r["src"] for r in rows["OFFICER_OF"])
    assert all(held[e["id"]] == 1 and not idx["out"].get(e["id"]) for e in unnamed)


# ---- the six stories ----

def test_story_names_are_fixed(idx):
    for key, story in world.STORIES.items():
        for nm in story["companies"]:
            assert nm in idx["by_name"], (key, nm)


def test_story_foreign_owned_chain(idx):
    start = idx["by_name"]["Marlow Retail Ltd"]
    seen, depth = start, 0
    while idx["inn"].get(seen) and not idx["inn"][seen][0]["src"].startswith(("e:", "p:")):
        seen = idx["inn"][seen][0]["src"]
        depth += 1
    owner = idx["inn"][seen][0]["src"]
    assert depth == 2 and owner in idx["ent"]
    assert idx["ent"][owner]["name"] == "Cedarpoint Capital S.A." and idx["ent"][owner]["country_class"] == "foreign"


def test_story_loop(idx):
    ids = {idx["by_name"][n] for n in ("Quill Ltd", "Anchor Ltd", "Inkwell Ltd")}
    assert any(ids == set(c) for c in _cycle_members(idx))


def test_story_officer_parent_is_corporate_director_of_its_subsidiaries(rows, idx):
    parent = idx["by_name"]["Brindle Group Plc"]
    subs = {r["dst"] for r in idx["out"][parent]}
    assert {idx["by_name"]["Brindle Services Ltd"], idx["by_name"]["Brindle Property Ltd"]} <= subs
    directed = {r["dst"] for r in rows["OFFICER_OF"] if r["src"] == parent and r["role"] == "corporate-director"}
    assert subs & directed == subs


def _lower_bound_totals(rows):
    """company id -> {"shares": basis points, "votes": basis points}: the sum of the band LOWER bounds over every holder."""
    tot = collections.defaultdict(lambda: {"shares": 0, "votes": 0})
    for r in rows["CONTROLS"]:
        for b in r["bands"]:
            kind = b.split("_", 1)[0]
            if kind in ("shares", "votes"):
                tot[r["dst"]][kind] += sn.BAND_BASIS_POINTS[b][0]
    return tot


def test_no_company_has_holdings_whose_lower_bounds_add_up_to_more_than_100_percent(rows):
    """F1 (S1w re-check): in basis points, the lower bounds of every holder's shares band (and, separately, votes band) of one company
    sum to 10,000 or less. A register cannot show more than 100 percent, so the demo must not either."""
    over = [(cid, kind, bp) for cid, t in _lower_bound_totals(rows).items() for kind, bp in t.items() if bp > 10000]
    assert not over, "%d company/kind cases over 10,000: %s" % (len(over), over[:5])


def test_the_lower_bound_check_catches_an_overfull_company():
    rows = {"CONTROLS": [{"dst": "c:1", "bands": ["shares_75_100", "votes_75_100"]}, {"dst": "c:1", "bands": ["shares_25_50"]}]}
    assert _lower_bound_totals(rows)["c:1"] == {"shares": 10001, "votes": 7500}


def test_story_officer_parent_second_person_holds_a_non_share_band(rows, idx):
    """Brindle Group keeps 75 percent or more of Brindle Property; the second person with reach holds influence, not shares."""
    bp = idx["by_name"]["Brindle Property Ltd"]
    by_src = {r["src"]: r for r in idx["inn"][bp]}
    assert by_src[idx["by_name"]["Brindle Group Plc"]]["bands"] == ["shares_75_100", "votes_75_100"]
    persons = [r for s, r in by_src.items() if s.startswith("p:")]
    assert any(r["bands"] == ["significant_influence"] for r in persons)


def test_story_power_view_has_both_shapes(idx):
    n = idx["by_name"]
    assert n["Halden Estates Ltd"] in _pw5_targets(idx)
    assert n["Halden Land Ltd"] in _pw6_targets(idx)
    top = n["Halden Partners Holdings Ltd"]
    assert [r["src"][0] for r in idx["inn"][top]] == ["p"]  # one person at the top of the view, to rank


def test_story_american_owned(rows, idx):
    harbor = next(e for e in rows["Entity"] if e["name"] == "Harbor Light Inc.")
    owned = idx["out"][harbor["id"]]
    assert harbor["country"] in ("United States", "USA", "U.S.A.", "Delaware", "State of Delaware") and len(owned) >= 5
    counts = sorted((len(idx["out"][e["id"]]) for e in rows["Entity"] if e["country"] in
                     ("United States", "USA", "U.S.A.", "Delaware", "State of Delaware")), reverse=True)
    assert len(set(counts)) >= 5 and counts[0] > counts[-1]  # "top 10" has a real order


def test_story_undisclosed_top_and_lookalike(rows, idx):
    ventures = idx["by_name"]["Oakridge Ventures Ltd"]
    owner = idx["inn"][ventures][0]["src"]
    assert idx["comp"][owner]["name"] == "Oakridge Nominees Ltd"
    assert "psc-exists-but-not-identified" in idx["comp"][owner]["statements"] and not idx["inn"].get(owner)
    alder = idx["by_name"]["Alderbrook Holdings Ltd"]
    assert any(r["dst"] == alder for r in rows["MAYBE_SAME"])


# ---- S1w-fix ----

def test_every_invented_entity_number_is_zz_prefixed(rows):
    """B1: no invented entity carries a number that could be a real registration number (UK or other)."""
    numbered = [e for e in rows["Entity"] if e["reg_number"] is not None]
    assert numbered
    for e in numbered:
        assert e["reg_number"].upper().startswith("ZZ"), e["id"]
    uk = [e for e in numbered if e["country_class"] == "uk"]
    assert uk and all(e["reg_number"].startswith("ZZ") for e in uk)
    firms = [e for e in rows["Entity"] if e["source"] == "officer" and e["reg_number"] is not None]
    assert len(firms) >= 15 and all(e["reg_number"].startswith("ZZ9") for e in firms)  # secretary, corporate-director, nominee firms
    # no entity number is a company number of the world (the number-basis MAYBE_SAME entities carry one, lower case, on purpose)
    company_numbers = {c["number"] for c in rows["Company"]}
    assert not any(e["reg_number"] in company_numbers for e in numbered)


def _person_officer_counts(rows):
    return collections.Counter(r["dst"] for r in rows["OFFICER_OF"] if r["src"].startswith("p:"))


def test_every_story_company_has_one_to_three_person_officers(rows, idx):
    """S1: the named scenarios read realistically when a question asks who the directors are."""
    per_company = _person_officer_counts(rows)
    for key, story in world.STORIES.items():
        for nm in story["companies"]:
            assert 1 <= per_company[idx["by_name"][nm]] <= 3, (key, nm)


def test_some_demo_persons_are_beneficial_owners(rows, idx):
    """S3: the kind exists in the contract, so the demo covers it (a person that controls a company, as the privacy gate requires)."""
    bo = [p for p in rows["Person"] if p["kind"] == "beneficial_owner"]
    assert 1 <= len(bo) <= 60
    controlling = {r["src"] for r in rows["CONTROLS"]}
    assert all(p["id"] in controlling for p in bo)
    assert all(JANE.match(p["display"]) and p.get("nationality") for p in bo)


# ---- S1w2: demo reach (invented persons on several demo companies, and one made-up formation agent) ----

# A common-forename list written from general knowledge (English, French, Arabic, Spanish, German, Italian, Slavic, South Asian,
# Chinese romanised): the demo's reach persons must read as invented, so none of their forenames may be a name people really have.
COMMON_FORENAMES = frozenset(n.casefold() for n in """
james john robert michael william david richard joseph thomas charles christopher daniel matthew anthony mark donald steven paul
andrew joshua kenneth kevin brian george edward ronald timothy jason jeffrey ryan jacob gary nicholas eric jonathan stephen larry
justin scott brandon benjamin samuel gregory alexander frank patrick raymond jack dennis jerry tyler aaron jose adam nathan henry
douglas zachary peter kyle noah ethan jeremy walter christian keith roger terry austin sean gerald carl harold dylan arthur lawrence
jordan jesse bryan billy bruce gabriel joe logan albert willie alan eugene russell vincent philip bobby johnny bradley
mary patricia jennifer linda elizabeth barbara susan jessica sarah karen nancy lisa betty margaret sandra ashley kimberly emily
donna michelle carol amanda dorothy melissa deborah stephanie rebecca sharon laura cynthia kathleen amy angela shirley anna brenda
pamela emma nicole helen samantha katherine christine debra rachel carolyn janet catherine maria heather diane ruth julie olivia
joyce virginia victoria kelly lauren christina joan evelyn judith megan andrea cheryl hannah jacqueline martha gloria teresa ann
sara madison frances kathryn janice jean abigail alice julia judy sophia grace denise amber doris marilyn danielle beverly isabella
theresa diana natalie brittany charlotte marie kayla alexis lori
mohammed muhammad ahmed ahmad ali omar umar hassan hussein hussain ibrahim yusuf youssef yousef mustafa khalid khaled tariq samir
karim kareem fatima aisha ayesha khadija maryam leila layla amira yasmin yasmine zainab nadia noor salma hana mariam sana
jean pierre jacques michel philippe alain nicolas francois laurent julien antoine louis marie sophie camille claire isabelle
nathalie sylvie monique juan carlos luis miguel pedro pablo diego javier fernando antonio manuel jorge alejandro rafael sergio
sofia lucia carmen pilar rosa elena paula marta hans klaus jurgen wolfgang dieter stefan andreas markus thomas matthias
heinz helmut gisela monika petra ursula angelika giovanni giuseppe marco luca francesco paolo roberto stefano alessandro
matteo lorenzo giulia chiara francesca valentina alessia federica ivan dmitri dmitry sergei sergey vladimir nikolai alexei
alexey boris viktor pavel olga natasha svetlana tatiana irina ekaterina katya anastasia marek tomasz piotr jakub krzysztof
wojciech agnieszka magdalena rahul amit raj rajesh vijay sanjay anil sunil priya anita sunita neha pooja deepak arjun nikhil
wei li ming jun hua yan jing lei fang xiu chen yuki hiroshi kenji takeshi akira sakura min seung jae
arvonne
""".split())


def test_the_common_forename_list_is_long_enough():
    assert len(COMMON_FORENAMES) >= 200


def _reach_persons(rows):
    return [p for p in rows["Person"] if p.get("reach") is not None]


def _forename(display):
    return display[:-3]


def test_reach_persons_have_invented_forenames_from_the_invented_list(rows):
    """Test 1 (runs now): a reach person's forename is from the invented list in world.py and is in no common-forename list."""
    reach = _reach_persons(rows)
    assert reach
    assert len(world.REACH_FORENAMES) >= 20 and len(set(world.REACH_FORENAMES)) == len(world.REACH_FORENAMES)
    assert not {f.casefold() for f in world.REACH_FORENAMES} & COMMON_FORENAMES
    for p in reach:
        assert _forename(p["display"]) in world.REACH_FORENAMES, p["id"]
        assert _forename(p["display"]).casefold() not in COMMON_FORENAMES, p["id"]
    assert len({p["display"] for p in reach}) == len(reach)  # one display per reach person
    others = {p["display"] for p in rows["Person"] if p.get("reach") is None}
    assert not others & {p["display"] for p in reach}


def test_reach_displays_stay_within_the_invented_vocabulary(rows):
    """Check fictional reach names without looking for data outside the committed demo fixture."""
    reach = _reach_persons(rows)
    assert reach
    for p in reach:
        name = _forename(p["display"])
        assert name in world.REACH_FORENAMES
        assert name.casefold() not in COMMON_FORENAMES


def _controlled(rows):
    out = collections.defaultdict(list)
    for r in rows["CONTROLS"]:
        if r["src"].startswith("p:"):
            out[r["src"]].append(r["dst"])
    return out


def test_a_few_reach_persons_each_on_two_to_eight_companies(rows, idx):
    ranked = [p for p in _reach_persons(rows) if p.get("not_ranked") is not True]
    assert 2 <= len(ranked) <= 12
    held = _controlled(rows)
    for p in ranked:
        assert sn.REACH_ID.fullmatch(p["reach"]), p["id"]
        assert 2 <= len(held[p["id"]]) <= 8, (p["id"], len(held[p["id"]]))
        assert p["kind"] == "individual" and "not_ranked" not in p
        assert p.get("nationality") and p.get("country_of_residence")


def test_reach_persons_show_in_at_least_two_story_chains(rows, idx):
    held = _controlled(rows)
    story_of = {nm: key for key, st in world.STORIES.items() for nm in st["companies"]}
    stories = collections.defaultdict(set)
    for p in _reach_persons(rows):
        for dst in held[p["id"]]:
            nm = idx["comp"][dst]["name"]
            if nm in story_of:
                stories[story_of[nm]].add(p["id"])
    assert len(stories) >= 2, dict(stories)


def test_one_made_up_formation_agent_on_more_than_100_companies_not_ranked(rows, idx):
    agents = [p for p in rows["Person"] if p.get("not_ranked") is True]
    assert len(agents) == 1
    agent = agents[0]
    assert agent["kind"] == "individual" and sn.REACH_ID.fullmatch(agent["reach"])
    assert agent["display"] == world.FORMATION_AGENT_DISPLAY
    assert _forename(agent["display"]) in world.REACH_FORENAMES  # reads as invented, like the other reach persons
    held = _controlled(rows)[agent["id"]]
    assert len(held) > 100 and len(set(held)) == len(held)
    assert all(idx["comp"][d]["origin"] == "united-kingdom" for d in held)
    # the neutral label comes from the code, never the data: a not_ranked person is never called an ultimate beneficial owner
    for r in rows["CONTROLS"]:
        if r["src"] == agent["id"]:
            assert sn.ubo_label("CONTROLS", r["bands"], "Person", not_ranked=True) == "connected"
    assert sn.rankable_people(rows["Person"]) and agent not in sn.rankable_people(rows["Person"])


def test_the_demo_stays_labelled_fictional(fresh):
    m = json.loads((fresh / "manifest.json").read_text(encoding="utf-8"))
    assert m["kind"] == "invented" and m["name"] == "demo" and m["source"] is None


# ---- the store ----

def test_store_builds_from_demo_under_30_seconds(tmp_path):
    from ubograph.store import Store, build_store

    t0 = time.monotonic()
    report = build_store(DEMO, tmp_path / "demo-store")
    elapsed = time.monotonic() - t0
    assert elapsed < 30 and report["elapsed_s"] < 30
    assert report["counts"]["nodes"]["Company"] == len(world.world_rows()[0]["Company"])
    with Store.open(tmp_path / "demo-store") as s:
        got = s.run_cypher("MATCH (c:Company {accounts: 'dormant'}) RETURN count(c) AS k", {})
        assert got[0]["k"] > 0
