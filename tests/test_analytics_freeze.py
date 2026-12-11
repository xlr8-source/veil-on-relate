"""PAGES-P1 freeze: the committed demo analytics files are what `make web-analytics DS=demo` writes from snapshots/demo.

Always on (seconds): insights.json and the snapshot part of facts.json (companies, people, entities, loop and group) are rebuilt from
snapshots/demo in a Relate store (the 5 dataset queries, no per-company queries) and must equal the committed files, so a hand edit
of either file fails the default run. Only the `similar` lists and the timings need the per-company rebuild (gated below). The
committed files also belong to the committed snapshot (manifest sha, counts, every company), pass the
contract schema and reference rules, stay inside the 25 MiB cap and the arch budgets, and hold no reach key, officer path,
birth key or float.

Rebuild (minutes: one Relate query set per company): set UBOGRAPH_FREEZE_REBUILD=1. It rebuilds snapshots/demo into a temp folder
and requires insights.json, facts.json and the digests file to be byte-identical, and runs.json to be equal once every `us`
(measured microseconds, the one thing that differs between two runs) is set aside: format, dataset, engine, version, `at`, the
`rows` of every query, which runs were not run, and the recorded parameters must match exactly.
"""
from __future__ import annotations

import json
import os
import re
from pathlib import Path

import pytest

from ubograph import analytics as an, snapshot as sn

from test_analytics_contract import reference_problems, validator

REPO = Path(__file__).resolve().parent.parent
DEMO = REPO / "snapshots" / "demo"
DATA = REPO / "web" / "public" / "data" / "demo"
DIGESTS = REPO / "contracts" / "golden" / "analytics" / "demo.json"
CAP = 25 * 1024 * 1024
# Arch sec 2 budgets: insights 150 KB, facts 1.0 MB, runs 350 KB. They assume the 4,000-company uk slice, so the two per-company files
# are tested per company (facts 262 B, runs 89 B) and insights as a flat number. In absolute bytes the 5,000-company demo is over
# the facts and runs figures (reported in the P1 report); the 25 MiB cap is the hard limit and is far away.
# Orbit P1-SIZE (16 Nov): absolute limits for the demo on top of the per-company budgets, which stay the gate: facts 1.5 MB, runs 550 KB,
# a full build 10 minutes. A dataset over these sizes is sharded (P4 or D1-e) before it ships.
ABSOLUTE = {"facts.json": 1536 * 1024, "runs.json": 550 * 1024}
BUILD_SECONDS = 600
BUDGET_COMPANIES = 4000
BUDGET = {"insights.json": 150 * 1024, "facts.json": 1024 * 1024, "runs.json": 350 * 1024}
PER_COMPANY = {"facts.json", "runs.json"}
REACH_RX = re.compile(r"k:[a-z2-7]{26}")


def _no_float(text):
    raise ValueError("float in a shipped file: " + text)


def load(path):
    return json.loads(Path(path).read_text(encoding="utf-8"), parse_float=_no_float)


@pytest.fixture(scope="module")
def committed():
    return {n: load(DATA / n) for n in ("insights.json", "facts.json", "runs.json")}


@pytest.fixture(scope="module")
def manifest():
    return json.loads((DEMO / "manifest.json").read_text(encoding="utf-8"))


def test_the_committed_files_exist():
    for p in (DATA / "insights.json", DATA / "facts.json", DATA / "runs.json", DIGESTS):
        assert p.is_file(), p


def test_the_files_belong_to_the_committed_snapshot(committed, manifest):
    sha = sn.manifest_sha256(DEMO)
    for name, doc in committed.items():
        assert doc["dataset"] == {"id": "demo", "kind": "invented", "manifest_sha256": sha, "slice_rule": None}, name
    assert load(DIGESTS)["manifest_sha256"] == sha
    meta = load(DATA / "meta.json")
    assert meta["snapshot"]["manifest_sha256"] == sha, "graph.json and the analytics files come from one snapshot"
    c = committed["insights.json"]["counts"]
    assert (c["companies"], c["entities"], c["controls"]) == (
        manifest["counts"]["nodes"]["Company"], manifest["counts"]["nodes"]["Entity"], manifest["counts"]["rels"]["CONTROLS"])
    assert committed["runs.json"]["at"] == manifest["created_at"][:10], "at is the data date, not the clock"


@pytest.fixture(scope="module")
def static_rebuild():
    """insights and facts (without `similar`) rebuilt from the committed snapshot: the 5 dataset queries, no per-company query."""
    return an.static_documents(DEMO)


def test_insights_json_is_what_the_snapshot_gives_byte_for_byte(static_rebuild):
    assert (DATA / "insights.json").read_bytes() == an._dumps(static_rebuild["insights"]).encode("utf-8")


def test_the_snapshot_part_of_facts_json_is_what_the_snapshot_gives(committed, static_rebuild):
    have, want = committed["facts.json"], static_rebuild["facts"]
    assert set(have) == set(want)
    for key in ("format", "dataset", "persons", "entities", "reach"):
        assert have[key] == want[key], key
    assert set(have["companies"]) == set(want["companies"])
    for cid, f in have["companies"].items():
        assert {k: v for k, v in f.items() if k != "similar"} == want["companies"][cid], cid


def test_every_company_has_facts_and_seven_runs_and_no_one_else(committed):
    ids = {r["id"] for r in sn.read_snapshot(DEMO).nodes["Company"]}
    assert set(committed["facts.json"]["companies"]) == ids
    assert set(committed["runs.json"]["company_runs"]) == ids
    assert all(len(v) == 7 for v in committed["runs.json"]["company_runs"].values())
    assert committed["runs.json"]["company_order"] == list(an.COMPANY_ORDER)


def test_runs_hold_measured_whole_microseconds_and_every_card_has_a_recorded_run(committed):
    runs = committed["runs.json"]
    assert set(runs["dataset_runs"]) == {"ubo_paths", "cycles_all", "offshore_paths", "company_links", "no_controller", "counts", "path", "search"}
    assert set(runs["dataset_params"]) == {"path", "search"}
    for r in runs["dataset_runs"].values():
        assert type(r["us"]) is int and r["us"] > 0 and type(r["rows"]) is int
    for rows in runs["company_runs"].values():
        for rec in rows:
            assert rec == [None, None] or (type(rec[0]) is int and type(rec[1]) is int and rec[1] > 0)
    assert runs["relate"] == "1.0.1" and runs["where"] == "build" and runs["engine"] == "relate-db"


def test_a_company_not_run_is_counted_and_no_run_is_over_the_slow_cap(committed):
    slow = an.SLOW_MS * 1000
    runs = committed["runs.json"]["company_runs"]
    assert all(rec[1] is None or rec[1] <= slow for rows in runs.values() for rec in rows)
    not_run = sum(1 for rows in runs.values() for rec in rows if rec == [None, None])
    print("company queries not run (over %d ms): %d" % (an.SLOW_MS, not_run))
    assert not_run == 0  # the demo has none; a nonzero count here is a finding for Orbit (Q10), not something to hide


def test_the_loop_and_group_rows_agree_with_the_facts(committed):
    facts, runs = committed["facts.json"]["companies"], committed["runs.json"]["company_runs"]
    order = list(an.COMPANY_ORDER)
    loops_i, group_i = order.index("loops"), order.index("group")
    for cid, f in facts.items():
        assert (runs[cid][loops_i][0] > 0) == (f.get("loop") == 1), cid
        assert (runs[cid][group_i][0] > 0) == ("group" in f), cid


def test_the_digests_cover_every_company_with_four_templates(committed):
    d = load(DIGESTS)
    assert set(d["companies"]) == set(committed["facts.json"]["companies"])
    assert all(set(v) == {"owners", "loops", "outside", "group"} for v in d["companies"].values())
    assert all(re.fullmatch(r"[0-9a-f]{16}", x) for v in d["companies"].values() for x in v.values())
    ranking = committed["insights.json"]["blocks"]["ubo_ranking"]["items"]
    for row in ranking:
        assert d["ubo_counts"][row["person"]["key"]] == row["companies"]


def test_the_files_pass_the_contract_schema_and_the_reference_rules(committed):
    for name, kind in (("insights.json", "insights"), ("facts.json", "facts"), ("runs.json", "runs")):
        errors = sorted(validator(kind).iter_errors(committed[name]), key=lambda e: list(e.path))
        assert not errors, [e.message[:100] for e in errors[:3]]
        assert reference_problems(kind, committed[name]) == []


def test_each_file_is_under_25_mib_and_the_arch_budget(committed):
    companies = len(committed["facts.json"]["companies"])
    for name, budget in BUDGET.items():
        size = (DATA / name).stat().st_size
        allowed = budget * companies // BUDGET_COMPANIES if name in PER_COMPANY else budget
        print("%s: %d bytes for %d companies (budget %d at 4,000 companies, allowed here %d)" % (name, size, companies, budget, allowed))
        assert size < CAP, name
        assert size <= allowed, "%s is %d bytes, over its arch budget of %d" % (name, size, allowed)
    assert DIGESTS.stat().st_size < CAP


def test_the_demo_files_are_under_the_absolute_limits_orbit_set():
    for name, limit in ABSOLUTE.items():
        assert (DATA / name).stat().st_size <= limit, "%s is over %d bytes" % (name, limit)


def test_no_shipped_file_holds_a_reach_key_an_officer_path_or_a_birth_key():
    for p in (DATA / "insights.json", DATA / "facts.json", DATA / "runs.json"):
        text = p.read_text(encoding="utf-8")
        assert not REACH_RX.search(text) and "/officers/" not in text and "/persons-with-significant-control/" not in text, p.name
        assert not re.search(r'"[a-z_]*(birth|dob)[a-z_]*"\s*:', text, re.I), p.name
    reach = {p["reach"] for p in sn.read_snapshot(DEMO).nodes["Person"] if p.get("reach")}
    text = "".join((DATA / n).read_text(encoding="utf-8") for n in ("insights.json", "facts.json", "runs.json"))
    assert not any(r in text for r in reach)


def test_the_files_are_compact_json_with_a_final_newline():
    for n in ("insights.json", "facts.json", "runs.json"):
        text = (DATA / n).read_text(encoding="utf-8")
        assert text.endswith("}\n") and "\n" not in text[:-1]


@pytest.mark.skipif(os.environ.get("UBOGRAPH_FREEZE_REBUILD") != "1", reason="the full demo rebuild takes minutes: UBOGRAPH_FREEZE_REBUILD=1")
def test_a_rebuild_of_the_demo_gives_the_same_bytes_except_the_timings(tmp_path):
    out = tmp_path / "out"
    digests = tmp_path / "demo.json"
    report = an.build(DEMO, out, digests_path=digests)
    assert report["build_s"] <= BUILD_SECONDS, "the demo build took %.0f s, the limit is %d s" % (report["build_s"], BUILD_SECONDS)
    for name in ("insights.json", "facts.json"):
        assert (out / name).read_bytes() == (DATA / name).read_bytes(), name
    assert digests.read_bytes() == DIGESTS.read_bytes()
    a, b = load(out / "runs.json"), load(DATA / "runs.json")
    for doc in (a, b):
        for r in doc["dataset_runs"].values():
            r["us"] = None
        for rows in doc["company_runs"].values():
            for rec in rows:
                rec[1] = None
    assert a == b
