"""OWNER-966-DATA: the second invented world and its Relate file, samples/second-demo.rl.

The owner uploads that file with "Upload your .rl file" and demos it. It is a different world from the demo (another seed, other
names, jurisdictions, sectors and shapes), with richer register-style fields and planted multi-flag companies, and it may be at most
50 percent bigger than the demo in nodes and in links. The demo on main is not touched: every test here reads the demo only to compare.

The tests read the rows the generator returns (`world2.world_rows()`), a fresh snapshot, the committed `samples/second-demo.rl` through the
Relate CLI, and `make pack` on that file. They skip, with a stated reason, when the Relate CLI, make or node is missing (as test_make_pack.py).
"""
from __future__ import annotations

import collections
import gzip
import hashlib
import json
import os
import re
import shutil
import subprocess
from pathlib import Path

import pytest

from ubograph import privacy, snapshot as sn
from ubograph.fixtures import world, world2
from test_world import COMMON_FORENAMES

REPO = Path(__file__).resolve().parent.parent
DEMO_RL = REPO / "web" / "public" / "data" / "demo" / "relate-demo.rl"
SECOND_RL = REPO / "samples" / "second-demo.rl"
CLI = os.environ.get("RELATE_CLI") or shutil.which("relate")
NODE = shutil.which("node") or str(Path.home() / ".local/node/bin/node")
MAKE = shutil.which("make")
NEEDS_CLI = pytest.mark.skipif(not (CLI and MAKE and Path(NODE).exists()), reason="needs relate, make and node")

NODE_LABELS = ("Company", "Entity", "Person")
LINK_TYPES = ("CONTROLS", "MAYBE_SAME", "OFFICER_OF")


def _env() -> dict[str, str]:
    env = dict(os.environ)
    env.update({"DO_NOT_TRACK": "1", "RELATE_TELEMETRY": "off", "RELATE_CLI": str(CLI)})
    env["PATH"] = f"{Path(NODE).parent}:{env['PATH']}"
    return env


def _cli(db: Path, text: str) -> list[dict]:
    r = subprocess.run([str(CLI), "--database", str(db), "--read-only", "--jsonl", "--max-rows", "0", "-c", text],
                       capture_output=True, text=True, timeout=120, env=_env())
    assert r.returncode == 0, r.stderr
    return [json.loads(x) for x in r.stdout.splitlines() if x.strip()]


def _counts(db: Path) -> dict[str, int]:
    out = {label: _cli(db, f"MATCH (n:{label}) RETURN count(n) AS c")[0]["c"] for label in NODE_LABELS}
    out.update({t: _cli(db, f"MATCH ()-[r:{t}]->() RETURN count(r) AS c")[0]["c"] for t in LINK_TYPES})
    return out


def _nodes(c: dict[str, int]) -> int:
    return sum(c[l] for l in NODE_LABELS)


def _links(c: dict[str, int]) -> int:
    return sum(c[t] for t in LINK_TYPES)


@pytest.fixture(scope="module")
def rows():
    nodes, rels = world2.world_rows()
    return {**nodes, **rels}


@pytest.fixture(scope="module")
def demo_rows():
    nodes, rels = world.world_rows()
    return {**nodes, **rels}


@pytest.fixture(scope="module")
def fresh(tmp_path_factory):
    out = tmp_path_factory.mktemp("second") / "second-demo"
    world2.write_world(out)
    return out


# ---- a different, deterministic world ----

def test_same_seed_same_digest_and_another_seed_differs():
    a = world2.world_digest(world2.SEED)
    assert a == world2.world_digest(world2.SEED)
    assert re.fullmatch(r"[0-9a-f]{64}", a)
    assert world2.world_digest(world2.SEED + 1) != a


def test_the_world_is_not_the_demo(rows, demo_rows):
    assert world2.SEED != world.SEED
    assert world2.world_digest() != world.world_digest()
    for label, key in (("Company", "number"), ("Company", "name"), ("Entity", "name"), ("Entity", "reg_number")):
        mine = {r[key] for r in rows[label] if r.get(key)}
        theirs = {r[key] for r in demo_rows[label] if r.get(key)}
        assert not mine & theirs, (label, key, sorted(mine & theirs)[:3])
    # other jurisdictions and other sectors, not the demo's
    mine = {r["country"] for r in rows["Entity"] if r["country"]}
    theirs = {r["country"] for r in demo_rows["Entity"] if r["country"]}
    assert len(mine - theirs) >= 8, sorted(mine - theirs)
    my_words = {w for r in rows["Company"] for w in r["name"].split()}
    assert len(my_words - {w for r in demo_rows["Company"] for w in r["name"].split()}) >= 150


# ---- (a) size: at most 1.5 times the demo, and clearly bigger ----

def test_rows_are_between_one_and_a_fifth_and_one_and_a_half_times_the_demo(rows, demo_rows):
    nodes = sum(len(rows[l]) for l in NODE_LABELS)
    links = sum(len(rows[t]) for t in LINK_TYPES)
    demo_nodes = sum(len(demo_rows[l]) for l in NODE_LABELS)
    demo_links = sum(len(demo_rows[t]) for t in LINK_TYPES)
    assert 1.2 * demo_nodes <= nodes <= 1.5 * demo_nodes, (nodes, demo_nodes)
    assert 1.2 * demo_links <= links <= 1.5 * demo_links, (links, demo_links)


# ---- the snapshot is a valid, public-safe invented snapshot ----

def test_snapshot_is_valid_integrity_clean_and_public_safe(fresh):
    snap = sn.read_snapshot(fresh)
    assert snap.manifest["kind"] == "invented" and snap.manifest["name"] == "second-demo"
    assert snap.manifest["source"] is None and snap.manifest["privacy"] == {"persons": "scoped"}
    assert sn.integrity_problems(snap) == []
    assert privacy.verify_public(fresh) == []


def test_two_builds_write_the_same_bytes(fresh, tmp_path):
    again = tmp_path / "again"
    world2.write_world(again)
    a = {p.relative_to(fresh): p.read_bytes() for p in fresh.rglob("*") if p.is_file()}
    b = {p.relative_to(again): p.read_bytes() for p in again.rglob("*") if p.is_file()}
    assert a == b


# ---- richer register-style fields (D-75), all invented ----

def test_company_district_is_filled_with_invented_outward_codes(rows):
    districts = [c["district"] for c in rows["Company"]]
    assert all(isinstance(d, str) and re.fullmatch(r"[QVX][A-Z][0-9][0-9A-Z]?", d) for d in districts)  # Q, V and X are no UK postcode area
    counts = collections.Counter(districts)
    assert 30 <= len(counts) <= 80
    assert min(counts.values()) >= 1 and counts.most_common(1)[0][1] > 3 * counts.most_common()[-1][1]


def test_controls_carry_notified_dates_and_officers_appointed_dates(rows):
    controls, officers = rows["CONTROLS"], rows["OFFICER_OF"]
    assert sum(1 for r in controls if r["notified_on"]) >= 0.85 * len(controls)
    assert all(r["notified_on"] >= "2016-04-06" for r in controls if r["notified_on"])  # the PSC register opened in April 2016
    assert sum(1 for r in officers if r["appointed_on"]) >= 0.85 * len(officers)


def test_named_entities_carry_an_invented_registration_number(rows):
    named = [e for e in rows["Entity"] if e["name"] and e["source"] != "officer"]
    assert sum(1 for e in named if e["reg_number"]) >= 0.9 * len(named)
    # (an entity matched to a company by number carries that company's number in lower case: zz07...)
    assert all(e["reg_number"].lower().startswith("zz") for e in rows["Entity"] if e["reg_number"])


def test_no_birth_field_is_used(rows):
    for p in rows["Person"]:
        assert set(p) <= {"id", "display", "kind", "nationality", "country_of_residence", "reach", "not_ranked"}, p["id"]


# ---- invented only ----

def test_every_name_and_number_is_invented(rows):
    assert all(re.fullmatch(r"ZZ07[0-9]{4}", c["number"]) for c in rows["Company"])
    assert len({c["number"] for c in rows["Company"]}) == len(rows["Company"])
    assert len({c["name"] for c in rows["Company"]}) == len(rows["Company"])
    shown = [p for p in rows["Person"] if p["kind"] != "protected"]
    assert all(sn.forename_initial_ok(p["display"]) for p in shown)
    assert {p["nationality"] for p in shown} == set(world2.NATIONALITIES)
    assert {p["country_of_residence"] for p in shown} == set(world2.RESIDENCES)
    assert not {f.casefold() for f in world2.REACH_FORENAMES} & COMMON_FORENAMES
    assert not {f.casefold() for f in world2.REACH_FORENAMES} & {f.casefold() for f in world.REACH_FORENAMES}


def test_no_company_or_entity_name_carries_a_person_forename(rows):
    forenames = {f.casefold() for f in world2.FORENAMES + world2.REACH_FORENAMES + world.FORENAMES + world.REACH_FORENAMES}
    for label in ("Company", "Entity"):
        for r in rows[label]:
            words = {w.casefold().strip("().,") for w in (r["name"] or "").split()}
            assert not words & forenames, (label, r["name"])


# Words that read as a famous real company or brand. The uploaded file shows no "Fictional data" footer, so a name alone must not look
# real: no company or entity name may contain one of these as a word (OWNER-966-DATA-FIX1, review P1-1).
BRAND_WORDS = frozenset(w.casefold() for w in (
    # named by the review of the first build (the stems of that build, and the industries they were paired with)
    "Delta", "Vertex", "Horizon", "Summit", "Keystone", "Citadel", "Jubilee", "Monolith", "Equinox", "Borealis", "Dynamo", "Alpine",
    "Northgate", "Foundry", "Nimbus", "Anvil", "Vantage", "Zenith", "Turbine",
    # the obvious ones
    "Apex", "Atlas", "Pinnacle", "Titan", "Phoenix", "Nova", "Orion", "Global", "United", "General", "National", "American", "British",
    "Royal", "Sterling", "Vanguard", "Meridian", "Sovereign", "Liberty", "Heritage", "Frontier", "Genesis", "Omega", "Alpha", "Sigma",
    "Premier", "Cairn", "Halyard", "Mesa", "Quartz", "Ironclad", "Bastion", "Tidal",
    # named by the recheck (OWNER-966-DATA-FIX2), and the foreign words that are a brand, a given name or a dictionary word
    "Kiln", "Lantern", "Jetty", "Fathom", "Corelle", "Marelle", "Estelle", "Haldor", "Xerarch",
))


def _brand_hits(names) -> list[str]:
    return sorted({n for n in names if n and {w.casefold() for w in re.findall(r"[A-Za-z]+", n)} & BRAND_WORDS})


def test_no_company_or_entity_name_reads_as_a_famous_brand(rows):
    names = [r["name"] for label in ("Company", "Entity") for r in rows[label]]
    assert len(names) > 600  # OWNER-998: the second sample is a cut of at most 1,000 nodes (was 7,000)
    hits = _brand_hits(names)
    assert not hits, (len(hits), hits[:12])


@NEEDS_CLI
def test_the_shipped_file_has_no_company_or_entity_name_that_reads_as_a_famous_brand():
    names = [r["name"] for label in ("Company", "Entity") for r in _cli(SECOND_RL, f"MATCH (n:{label}) RETURN n.name AS name")]
    assert len(names) > 600  # OWNER-998: the second sample is a cut of at most 1,000 nodes (was 7,000)
    hits = _brand_hits(names)
    assert not hits, (len(hits), hits[:12])


# ---- the closed world: every distinctive word of a name is one we coined (OWNER-966-DATA-FIX2, recheck) ----
# The denylist above is open: a real word nobody thought of passes it (Kiln Insurance, Lantern Pharma). This list is closed: the first
# word of every company and entity name must be one of these, or the test fails. The words are coined blends, none a dictionary word,
# a place, a surname or a brand. Adding a stem to the generator means adding it here, by hand, after checking it reads as nothing real.
COINED_STEMS = frozenset(w.casefold() for w in (
    "Ashtavel", "Bresolt", "Skovarel", "Tavrel", "Eldrith", "Falmerrick", "Galdreth", "Haldrow", "Imberlow", "Jostrel", "Kerrowin",
    "Lorvenick", "Mereddow", "Norvenne", "Olverrow", "Sennick", "Rennowick", "Sarveth", "Kelwarr", "Ulvandor", "Brenhollow", "Wennarow",
    "Cassarow", "Dovrick", "Fyrnwell", "Garsolt", "Drenmoor", "Eskavane", "Forvelle", "Garrowick", "Helvorth", "Indravel", "Jessarow",
    "Kolvarre", "Lethorrin", "Sorrenvik", "Ilverick", "Ormerrow", "Pelvarrow", "Mirrovane", "Rothelmar", "Jorrow", "Lornack", "Struthane",
    "Merrowick", "Wexlorran", "Zarvenne", "Nethrall", "Orlsay", "Penrick", "Quorrin", "Rathlow", "Grelmoor", "Strennick", "Tolvern",
    "Uldrin", "Varnock", "Lanforrick", "Merlovane", "Wyndarrow",
))
# The words of the names written out by hand in the generator (the story companies, the planted multi-flag stacks, the secretary firms,
# the US entities and the search family), also coined. A look-alike entity is a company name in capitals with its first A written E.
FIXED_WORDS = frozenset(w.casefold() for w in (
    "Tarnholt", "Colbrenn", "Lanvarrow", "Weskarrow", "Gryvenick", "Brevanmoor", "Valdrake",
    "Orrelby", "Skarmoor", "Velmorrin", "Dunmarrow", "Pellorin", "Harnsey", "Ostmere", "Calverne", "Brisklow", "Thorvane", "Merrovik",
    "Selwend", "Cardovane", "Dolverick", "Ellarvane",
    "Brannoch", "Corvane", "Dalmeric", "Estavane", "Garrowen", "Hallvik", "Isendor", "Jarrelt",
))


def _outside_the_closed_world(names) -> list[str]:
    allowed = COINED_STEMS | FIXED_WORDS | {s + x for s in COINED_STEMS for x in world2.SECOND} | {f.casefold() for f in world2.FOREIGN_STEMS}
    out = set()
    for n in names:
        if not n:
            continue
        word = re.match(r"[A-Za-z]+", n).group(0).casefold()
        lookalike = n.isupper() and any(word[:i] + "a" + word[i + 1:] in allowed for i, ch in enumerate(word) if ch == "e")
        if word not in allowed and not lookalike:
            out.add(n)
    return sorted(out)


def test_the_stems_are_exactly_the_reviewed_coined_words_and_keep_their_count():
    assert len(world2.STEMS) == 60 and len(set(world2.STEMS)) == 60  # the RNG draws one of these: a new length moves every later draw
    assert {s.casefold() for s in world2.STEMS} == COINED_STEMS
    assert not COINED_STEMS & FIXED_WORDS
    assert not COINED_STEMS & BRAND_WORDS and not FIXED_WORDS & BRAND_WORDS
    assert not {w.casefold() for w in world2.FOREIGN_STEMS} & BRAND_WORDS


def test_every_company_and_entity_name_starts_with_a_coined_word(rows):
    names = [r["name"] for label in ("Company", "Entity") for r in rows[label]]
    assert len(names) > 600  # OWNER-998: the second sample is a cut of at most 1,000 nodes (was 7,000)
    outside = _outside_the_closed_world(names)
    assert not outside, (len(outside), outside[:12])


@NEEDS_CLI
def test_the_shipped_file_has_only_names_that_start_with_a_coined_word():
    names = [r["name"] for label in ("Company", "Entity") for r in _cli(SECOND_RL, f"MATCH (n:{label}) RETURN n.name AS name")]
    assert len(names) > 600  # OWNER-998: the second sample is a cut of at most 1,000 nodes (was 7,000)
    outside = _outside_the_closed_world(names)
    assert not outside, (len(outside), outside[:12])


def test_the_closed_world_check_catches_a_real_word_and_a_joined_one():
    assert _outside_the_closed_world(["Kiln Insurance Ltd", "Lantern Pharma Ltd", "Lanternbay Marine Ltd", "Mereddow Pharma Ltd"]) == [
        "Kiln Insurance Ltd", "Lantern Pharma Ltd", "Lanternbay Marine Ltd"]
    assert _outside_the_closed_world(["Mereddowbay Marine Ltd", "MEREDDOWBEY MARINE LTD", None]) == []


def test_register_dates_refuse_a_company_incorporated_after_the_register_cutoff():
    class _Late:  # the parts of the builder that register_dates reads: controls into a company incorporated after 28 October 2026
        controls = [{"dst": "c:ZZ070001"} for _ in range(40)]  # a date is drawn for about 90 percent of them: at least one is certain
        officers: list[dict] = []
        _by_id = {"c:ZZ070001": {"id": "c:ZZ070001", "incorporated": "2027-03-01"}}

    with pytest.raises(AssertionError):
        world2._Builder2.register_dates(_Late(), world2.SEED)


def test_no_register_date_falls_before_the_company_was_incorporated(rows):
    inc = {c["id"]: c["incorporated"] for c in rows["Company"]}
    early = [r["id"] for r in rows["CONTROLS"] if r["notified_on"] and r["dst"] in inc and r["notified_on"] < inc[r["dst"]]]
    early += [r["id"] for r in rows["OFFICER_OF"] if r["appointed_on"] and r["appointed_on"] < inc[r["dst"]]]
    assert not early, (len(early), early[:5])


def test_no_person_is_linked_across_companies_except_reach_persons(rows):
    per = {p["id"]: p for p in rows["Person"]}
    links = collections.defaultdict(list)
    for typ in ("CONTROLS", "OFFICER_OF"):
        for r in rows[typ]:
            if r["src"].startswith("p:"):
                links[r["src"]].append(r["dst"])
    assert set(links) == set(per)
    for pid, dsts in links.items():
        if per[pid].get("reach") is None:
            assert len(dsts) == 1, pid
        else:
            assert len(set(dsts)) == len(dsts) >= 2, pid
    assert sum(1 for p in per.values() if p.get("reach")) >= 6
    assert sum(1 for p in per.values() if p.get("not_ranked")) == 1  # the formation agent: more than 100 companies, never ranked


# ---- (b) the file itself ----

@NEEDS_CLI
def test_the_shipped_file_is_this_world_and_within_the_size_cap(fresh):
    mine, demo = _counts(SECOND_RL), _counts(DEMO_RL)
    nodes, links = _nodes(mine), _links(mine)
    assert nodes <= 1.5 * _nodes(demo) and links <= 1.5 * _links(demo), (mine, demo)
    assert nodes >= 1.2 * _nodes(demo) and links >= 1.2 * _links(demo), (mine, demo)
    manifest = json.loads((fresh / "manifest.json").read_text())
    assert {l: mine[l] for l in NODE_LABELS} == manifest["counts"]["nodes"]
    assert {t: mine[t] for t in LINK_TYPES} == manifest["counts"]["rels"]
    meta = _cli(SECOND_RL, "MATCH (m:Meta) RETURN m.snapshot_name AS name, m.manifest_sha256 AS sha")
    assert meta == [{"name": "second-demo", "sha": hashlib.sha256((fresh / "manifest.json").read_bytes()).hexdigest()}]


@NEEDS_CLI
def test_relate_info_opens_the_shipped_file():
    r = subprocess.run([str(CLI), "info", "--database", str(SECOND_RL), "--json"], capture_output=True, text=True, timeout=60, env=_env())
    assert r.returncode == 0, r.stderr
    info = json.loads(r.stdout)
    assert info["codec"] == "json" and info["layout"] == "bundle"  # the tab reads only the JSON codec


@NEEDS_CLI
def test_make_pack_on_the_shipped_file_gives_the_relate_counts(tmp_path):
    out = tmp_path / "packs"
    r = subprocess.run([MAKE, "pack", f"DB={SECOND_RL}", f"PACK_DIR={out}"], cwd=REPO, capture_output=True, text=True, timeout=300, env=_env())
    assert r.returncode == 0, r.stdout + r.stderr
    files = sorted(out.glob("store-*.jsonl.gz"))
    assert len(files) == 1 and files[0].name in r.stdout
    got = collections.Counter(json.loads(x)[0] for x in gzip.decompress(files[0].read_bytes()).decode().splitlines())
    want = _counts(SECOND_RL)
    assert {k: v for k, v in got.items() if k != "Meta"} == want and got["Meta"] == 1


def test_the_readme_says_what_the_file_is_and_how_to_open_it():
    text = (REPO / "README.md").read_text(encoding="utf-8")
    lines = [l for l in text.splitlines() if "samples/second-demo.rl" in l]
    assert len(lines) == 1, lines
    assert "Upload your .rl file" in lines[0] and "make second-demo" in lines[0]
