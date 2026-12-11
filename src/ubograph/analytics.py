"""Build-time Relate analytics for the Insights, Company and Built on Relate pages (PAGES P1, design arch sec 2, 3, 6.4).

`ubograph web-analytics <snapshot_dir> <out_dir> [--digests PATH]` does this, in this order:
  1. verify-public on the snapshot (the one definition of the public-data rules). Anything but a clean pass stops the build with
     no file written (fail closed).
  2. Store.from_snapshot_memory: the shipped snapshot in a real Relate store.
  3. Every query of contracts/relate_analytics.json runs on it, timed. The dataset queries once, the seven company queries once
     per company. `us` in runs.json is the measured wall time of the call in whole microseconds, never rounded, never copied.
  4. Pure shaping (the functions below take rows and return plain data, so tests feed them hand-made rows).
  5. Self-checks (arch 6.4). A failed check raises AnalyticsError and nothing is written.
  6. Four files: insights.json, facts.json, runs.json in the out folder, and the test-only digests file.

Integers and strings only in insights.json and facts.json. No clock: `at` is the manifest date. The raw reach id (`k:...`) is read from the
snapshot rows, never from the store (the store holds none, so the store zip and the tab pack carry none), and never leaves this
module. A company query over the slow cap is recorded [null, null] but its rows are still used: no fact and no digest depends on the
clock. runs.json is the one file that differs between two builds, and only in its `us` numbers.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import resource
import sys
import time
from collections import Counter
from importlib import metadata
from pathlib import Path
from typing import Any, Callable, Mapping, Sequence

from . import countries, privacy, snapshot as sn
from .vocab.registers import norm_phrase
from .store import Store

REPO = Path(__file__).resolve().parents[2]
QUERIES_FILE = REPO / "contracts" / "relate_analytics.json"
TEMPLATES_FILE = REPO / "contracts" / "relate_templates.json"
UI_TEXT_FILE = REPO / "contracts" / "ui_text.json"

INSIGHTS_FORMAT = "ubograph-insights/1"
FACTS_FORMAT = "ubograph-facts/1"
RUNS_FORMAT = "ubograph-relate-runs/1"
DIGESTS_FORMAT = "ubograph-analytics-digests/1"

COMPANY_ORDER = ("company_facts", "holders", "owners", "loops", "outside", "group", "similar_names")
SLOW_MS = 2000
PATH_CAP = 200_000
TOP_N = 10
ITEMS_CAP = 20
LOOPS_CAP = 200
GROUPS_TOP = 8
COUNTRIES_TOP = 8
LONGEST_N = 5
STATEMENTS_CAP = 40
SIMILAR_MIN = 900      # per-mille: a score of 0.900 (cosine 0.8)
SIMILAR_TOP = 3
SAMPLE_CAP = 8
DATASET_IDS = ("demo",)

# ---- bands (port of web/src/graph/bands.mjs: one reading of a filed band, here and on the page) ----

BAND_INTERVALS: dict[str, tuple[int, int]] = {
    "shares_25_50": (2501, 5000), "votes_25_50": (2501, 5000),
    "shares_50_75": (5001, 7499), "votes_50_75": (5001, 7499),
    "shares_75_100": (7500, 10000), "votes_75_100": (7500, 10000),
    "shares_more_than_25": (2501, 10000), "votes_more_than_25": (2501, 10000),
    "appoints_directors": (5001, 10000),
    "significant_influence": (0, 2500),
    "other": (0, 2500),
}
PSC_MIN_BP = 2501
MAJORITY_MIN_BP = 5001
_SHARE_VOTE = re.compile(r"^(shares|votes)_")
_SHARE_WORDS = (("75_100", 7500, 10000), ("50_75", 5001, 7499), ("25_50", 2501, 5000), ("more_than_25", 2501, 10000))
TEXT_BANDS = ("significant_influence", "appoints_directors")


class AnalyticsError(Exception):
    """A build problem with a message that is safe to show (it names a field or a count, never a value of a person)."""


def edge_interval(bands: Sequence[str] | None) -> tuple[int, int]:
    """Element-wise maximum over the bands of one edge. No known band gives (0, 2500)."""
    lo = hi = 0
    known = False
    for b in bands or []:
        iv = BAND_INTERVALS.get(b, BAND_INTERVALS["other"])
        known = True
        lo, hi = max(lo, iv[0]), max(hi, iv[1])
    return (lo, hi) if known else (0, 2500)


def band_text(lo: int, hi: int, bands: Sequence[str] | None, words: Mapping[str, str]) -> str:
    """The owner-approved wording of an edge (ui_text `bands`), the same words build-data.mjs writes on the edge chip."""
    lst = list(bands or [])
    rights = []
    if "appoints_directors" in lst:
        rights.append(words["appoints_directors"])
    if "significant_influence" in lst:
        rights.append(words["significant_influence"])
    share = [b for b in lst if _SHARE_VOTE.match(b) and b in BAND_INTERVALS]
    if share:
        slo = max(BAND_INTERVALS[b][0] for b in share)
        shi = max(BAND_INTERVALS[b][1] for b in share)
        hit = next((w for w in _SHARE_WORDS if slo >= w[1] and shi <= w[2]), _SHARE_WORDS[3])
        return "; ".join([words[hit[0]], *rights])
    if rights:
        return "; ".join(rights)
    if lo >= 7500:
        return words["75_100"]
    if lo >= 5001 and hi <= 7499:
        return words["50_75"]
    if lo >= 5001:
        return words["appoints_directors"]
    if lo >= 2501:
        return words["25_50"]
    return words["other"]


def range_text(lo: int, hi: int, words: Mapping[str, str]) -> str:
    return words["range"].replace("{lo}", str(lo // 100)).replace("{hi}", str(hi // 100))


# ---- the one UBO rule (arch 5.1; pinned by contracts/golden/analytics/ubo_rule_vectors.json) ----

def chain_effective(ranges: Sequence[tuple[int | None, int | None]]) -> tuple[int, int]:
    """Port of web/src/graph/logic.ts chainEffective, top first. Majority passes, minority multiplies. Integer maths only."""
    lo = hi = 10000
    for rlo, rhi in ranges:
        pass_lo = 10000 if lo >= MAJORITY_MIN_BP else lo
        pass_hi = 10000 if hi >= MAJORITY_MIN_BP else hi
        lo = (pass_lo * (rlo or 0)) // 10000
        hi = (pass_hi * (rhi or 0) + 9999) // 10000
    return min(lo, 10000), min(hi, 10000)


def strongest(chains: Sequence[tuple[Sequence[str], Sequence[str]]], lo_of: Mapping[str, int]) -> tuple[list[str], list[str]]:
    """Of the chains to one owner keep the one whose weakest link is highest, then the one with fewer layers, then the one with the
    lower joined edge ids (graph/logic.ts `better`). `chains` are (nodes, edges) pairs, owner first."""
    best = min(chains, key=lambda c: (-min((lo_of[e] for e in c[1]), default=10000), len(c[1]), ",".join(c[1])))
    return list(best[0]), list(best[1])


def is_ubo(eff: tuple[int, int], layers: int, first_bands: Sequence[str] | None, *, not_ranked: bool, kind: str) -> bool:
    """True when a ranked person is a beneficial owner of the company at the end of one chain by our rule: not not_ranked, not
    protected, and either even the low end of the chain's effective range is over 25 percent, or the chain is one link long and
    that link is a text band (significant influence or the right to appoint directors). Each chain is judged on its own."""
    if not_ranked or kind == "protected":
        return False
    if eff[0] >= PSC_MIN_BP:
        return True
    return layers == 1 and any(b in TEXT_BANDS for b in (first_bands or []))


# ---- queries ----

def load_queries() -> dict[str, dict]:
    """contracts/relate_analytics.json as {id: item}; a `ref` item gets the template's text (tokens `$$name$$` still in it)."""
    doc = json.loads(QUERIES_FILE.read_text(encoding="utf-8"))
    templates = {t["id"]: t for t in json.loads(TEMPLATES_FILE.read_text(encoding="utf-8"))["items"]}
    out: dict[str, dict] = {}
    for item in doc["items"]:
        item = dict(item)
        if "ref" in item:
            _file, _sep, tid = item["ref"].partition("#")
            item["text"] = templates[tid]["cypher"]["text"]
        out[item["id"]] = item
    return out


def _fill(text: str, params: Mapping[str, Any]) -> str:
    """Write each `$$name$$` token as the int of the same name in params (only a validated int goes into the text)."""
    for token in set(re.findall(r"\$\$(\w+)\$\$", text)):
        val = params[token]
        if type(val) is not int or not 1 <= val <= 8:
            raise AnalyticsError("query token %s must be an int from 1 to 8" % token)
        text = text.replace("$$%s$$" % token, str(val))
    return text


def _statements(text: str) -> list[str]:
    return [s.strip() for s in text.split(";") if s.strip()]


class _Query:
    """One query ready to run: its statements with tokens filled, and the DB params its text really uses."""

    def __init__(self, item: Mapping[str, Any]) -> None:
        self.item = item
        self.statements = [_fill(s, item["params"]) for s in _statements(item["text"])]
        names = set()
        for s in self.statements:
            names |= set(re.findall(r"(?<!\$)\$([A-Za-z_]\w*)", s))
        self.names = names

    def params(self, values: Mapping[str, Any]) -> dict[str, Any]:
        out = {}
        for k in self.names:
            declared = self.item["params"].get(k)
            out[k] = values[k] if k in values else declared
            if isinstance(out[k], str) and out[k].startswith("$"):
                raise AnalyticsError("query %s: no value for $%s" % (self.item["id"], k))
        return out


# ---- digests (arch 2.4) ----

def derive_template(tid: str, rows: Sequence[Mapping], lo_of: Mapping[str, int], asked: str,
                    *, links: Sequence[Mapping] | None = None) -> tuple[list, set, set]:
    """From the rows Relate returns for a template, what the golden files name: (rows, nodes, edges). Equal to
    tests/test_relate_templates._derive. `links` (the company-to-company control links) gives the group's edges."""
    if tid == "group":
        ids = [r["id"] for r in rows]
        nodes = {asked, *ids} if ids else set()
        edges = {l["id"] for l in (links or []) if l["src"] in nodes and l["dst"] in nodes} if ids else set()
        return ids, nodes, edges
    if tid in ("owners", "outside"):
        by_top: dict[str, list] = {}
        for r in rows:
            by_top.setdefault(r["nodes"][0], []).append((r["nodes"], r["edges"]))
        kept = [strongest(c, lo_of) for c in by_top.values()]
        return sorted(by_top), {n for k in kept for n in k[0]}, {e for k in kept for e in k[1]}
    nodes = {n for r in rows for n in r["nodes"]}
    edges = {e for r in rows for e in r["edges"]}
    if tid == "path":
        return (list(rows[0]["nodes"]) if rows else []), nodes, edges
    return sorted(nodes - {asked}), nodes, edges  # loops


def digest(rows: Sequence[str], nodes: set[str] | Sequence[str], edges: set[str] | Sequence[str]) -> str:
    """First 16 hex of sha256 over `rows|nodes|edges`, each list sorted and comma-joined (a plain string, so the TypeScript side
    makes it with node:crypto and no canonical() port)."""
    text = ",".join(sorted(rows)) + "|" + ",".join(sorted(nodes)) + "|" + ",".join(sorted(edges))
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:16]


# ---- shaping: people ----

def person_sub(p: Mapping) -> str | None:
    """The line after a person's name: "British, lives in France"; either half alone; None when the register gave neither."""
    nat, res = p.get("nationality"), p.get("country_of_residence")
    if nat and res:
        return "%s, lives in %s" % (nat, res)
    if nat:
        return str(nat)
    if res:
        return "lives in %s" % res
    return None


def reach_groups(persons: Mapping[str, Mapping]) -> dict[str, int]:
    """{raw reach id: n} for the reach ids that two or more person nodes of this dataset carry (not_ranked people never count),
    n = the index in the sorted list of those ids. The page key of such a group is g<n>; the raw id never ships."""
    members: dict[str, int] = {}
    for p in persons.values():
        r = p.get("reach")
        if r and p.get("not_ranked") is not True:
            members[r] = members.get(r, 0) + 1
    return {r: i for i, r in enumerate(sorted(r for r, n in members.items() if n >= 2))}


def attach_reach(rows: Sequence[dict], persons: Mapping[str, Mapping]) -> None:
    """Put each person's reach id on the rows of `ubo_paths`. The public store holds no reach (the store zip and the tab pack must never
    carry a k: id), so the ranking reads it from the snapshot rows. The raw id stays inside this module."""
    for r in rows:
        r["reach"] = (persons.get(r["person"]) or {}).get("reach")


def count_controller_links(rows: Sequence[Mapping]) -> int:
    """counts.persons: the people registered as controllers, counted once per company (ui_text insights.glance.people). That is the
    number of distinct (person, company) pairs joined by one direct CONTROLS link in the rows of `ubo_paths`."""
    return len({(r["person"], r["company"]) for r in rows if len(r["edges"]) == 1})


def check_row_cap(qid: str, rows: int, cap: int) -> None:
    """A query that fills the cap may have been cut (fetchmany stops silently, and not every query has a LIMIT): fail loud. Every
    query is checked, whether its text takes the cap as a parameter or not."""
    if rows >= cap:
        raise AnalyticsError("the query %s returned %d rows, the cap: raise the cap or narrow the snapshot" % (qid, rows))


def _ubo_groups(rows: Sequence[Mapping], lo_hi: Mapping[str, tuple[int, int]], reach_index: Mapping[str, int],
                persons: Mapping[str, Mapping] | None, words: Mapping[str, str] | None) -> dict[str, dict]:
    """{group key: {"person": id, "items": {company: entry}}} for every group with at least one company where it is a UBO."""
    chains: dict[tuple[str, str], list[tuple[list[str], list[str], list[list[str]]]]] = {}
    who: dict[str, tuple[str | None, bool, str]] = {}
    for r in rows:
        who[r["person"]] = (r.get("reach"), bool(r.get("not_ranked")), r.get("kind") or "individual")
        chains.setdefault((r["person"], r["company"]), []).append((r["nodes"], r["edges"], r.get("bands") or []))
    lo_of = {e: iv[0] for e, iv in lo_hi.items()}
    groups: dict[str, dict] = {}
    for (person, company), cands in sorted(chains.items()):
        nodes, edges = strongest([(c[0], c[1]) for c in cands], lo_of)
        bands = next(c[2] for c in cands if c[1] == edges)
        eff = chain_effective([lo_hi[e] for e in edges])
        reach, not_ranked, kind = who[person]
        first = bands[0] if bands else []
        if not is_ubo(eff, len(edges), first, not_ranked=not_ranked, kind=kind):
            continue
        key = "g%d" % reach_index[reach] if reach in reach_index else person
        if len(edges) == 1:
            lo, hi = lo_hi[edges[0]]
            text = band_text(lo, hi, first, words) if words else ""
        else:
            text = range_text(eff[0], eff[1], words) if words else ""
        entry = {"company": company, "band": {"lo": eff[0], "hi": eff[1], "text": text}, "layers": len(edges),
                 "majority": eff[0] >= MAJORITY_MIN_BP, "person": person}
        g = groups.setdefault(key, {"person": person, "items": {}})
        cur = g["items"].get(company)
        if cur is None or (-entry["band"]["lo"], entry["layers"], person) < (-cur["band"]["lo"], cur["layers"], cur["person"]):
            g["items"][company] = entry
        if person < g["person"]:
            g["person"] = person
    return groups


def ubo_counts(rows: Sequence[Mapping], lo_hi: Mapping[str, tuple[int, int]], reach_index: Mapping[str, int]) -> dict[str, int]:
    """{group key: number of companies it is a UBO of}, for every group with at least one (the digests file: the page test checks
    the whole table, not only the top 10)."""
    groups = _ubo_groups(rows, lo_hi, reach_index, None, None)
    return {k: len(g["items"]) for k, g in sorted(groups.items())}


def ubo_ranking(rows: Sequence[Mapping], lo_hi: Mapping[str, tuple[int, int]], reach_index: Mapping[str, int],
                persons: Mapping[str, Mapping], words: Mapping[str, str]) -> dict:
    """The Insights UBO ranking from the rows of `ubo_paths`. Per (person, company) the strongest chain; a group is the reach group
    (else the person); not_ranked and protected people never count. Measure per group: companies where the label is UBO, then how
    many of those are a certain majority (eff.lo >= 5001). Groups with fewer than 2 companies drop; order companies desc, majority
    desc, key asc; top 10. Items per row: eff.lo desc, layers asc, company id; at most 20 with items_total."""
    groups = _ubo_groups(rows, lo_hi, reach_index, persons, words)
    ranked = []
    for key, g in groups.items():
        items = sorted(g["items"].values(), key=lambda e: (-e["band"]["lo"], e["layers"], e["company"]))
        if len(items) < 2:
            continue
        ranked.append((key, g["person"], items))
    ranked.sort(key=lambda t: (-len(t[2]), -sum(1 for e in t[2] if e["majority"]), t[0]))
    out_items = []
    for i, (key, pid, items) in enumerate(ranked[:TOP_N]):
        p = persons[pid]
        out_items.append({
            "rank": i + 1,
            "person": {"key": key, "text": p["display"], "sub": person_sub(p)},
            "companies": len(items), "majority": sum(1 for e in items if e["majority"]), "items_total": len(items),
            "items": [{k: e[k] for k in ("company", "band", "layers", "majority")} for e in items[:ITEMS_CAP]],
        })
    return _block("ubo_ranking", "ubo_paths", len(ranked), out_items)


def _block(bid: str, query: str, total: int, items: list) -> dict:
    return {"id": bid, "query": query, "status": "ok" if items else "empty", "total": total, "notes": [], "items": items}


# ---- shaping: loops ----

def compute_loops(rows: Sequence[Mapping]) -> list[dict]:
    """Every loop once: rotated to start at its smallest company id, repeats dropped, sorted by size then ids."""
    seen: dict[tuple, dict] = {}
    for r in rows:
        nodes, edges = list(r["nodes"]), list(r["edges"])
        body = nodes[:-1]
        m = body.index(min(body))
        rot_nodes = body[m:] + body[:m]
        rot_nodes.append(rot_nodes[0])
        rot_edges = edges[m:] + edges[:m]
        seen.setdefault((tuple(rot_nodes), tuple(rot_edges)), {"size": len(rot_edges), "nodes": rot_nodes, "edges": rot_edges})
    return sorted(seen.values(), key=lambda l: (l["size"], ",".join(l["nodes"]), ",".join(l["edges"])))


def loops(rows: Sequence[Mapping]) -> dict:
    """Insights loops block: the first 200 of all loops, in order; `total` says how many exist."""
    allv = compute_loops(rows)
    return _block("loops", "cycles_all", len(allv), allv[:LOOPS_CAP])


# ---- shaping: owners outside the UK ----

# `countries.residence` knows the listed names only, so "USA", "U.S.A." and "Delaware" stay as written there. A fixture entity can use
# any of them, so United States forms and US state names read as one country here (the table of
# data/foreign_countries.csv: its United States block and its US state names; Georgia is not in them).
_US_FORMS = frozenset(norm_phrase(x) for x in (
    "United States", "United States of America", "USA", "U.S.A.", "US", "U.S.", "America", "The United States",
    "The United States of America", "United States (USA)"))
_US_STATES = frozenset(norm_phrase(x) for x in (
    "Alabama", "Alaska", "Arizona", "Arkansas", "California", "Colorado", "Connecticut", "Delaware", "Florida", "Hawaii", "Idaho",
    "Illinois", "Indiana", "Iowa", "Kansas", "Kentucky", "Louisiana", "Maine", "Maryland", "Massachusetts", "Michigan", "Minnesota",
    "Mississippi", "Missouri", "Montana", "Nebraska", "Nevada", "New Hampshire", "New Jersey", "New Mexico", "New York",
    "North Carolina", "North Dakota", "Ohio", "Oklahoma", "Oregon", "Pennsylvania", "Rhode Island", "South Carolina", "South Dakota",
    "Tennessee", "Texas", "Utah", "Vermont", "Virginia", "Washington", "West Virginia", "Wisconsin", "Wyoming", "District of Columbia"))


def country_name(raw: Any) -> str:
    """One name for the country on an entity: United States forms and state names read "United States";
    otherwise use a listed spelling (`countries.residence`) or trimmed input."""
    n = norm_phrase(raw)
    for prefix in ("THE STATE OF ", "STATE OF ", "COMMONWEALTH OF "):
        if n.startswith(prefix):
            n = n[len(prefix):]
            break
    if n in _US_FORMS or n in _US_STATES:
        return "United States"
    return countries.residence(raw) or (raw.strip() if isinstance(raw, str) else "")


def offshore(rows: Sequence[Mapping], lo_hi: Mapping[str, tuple[int, int]]) -> dict:
    """Insights offshore block from the rows of `offshore_paths`: the strongest chain per (entity, company); countries merged by name
    (`country_name`: the United States forms and states read as one, else the published spelling), top 8 by companies then country plus one `other` row; the 5
    longest chains by layers desc, then entity, company."""
    lo_of = {e: iv[0] for e, iv in lo_hi.items()}
    cands: dict[tuple[str, str], list] = {}
    meta: dict[str, tuple[str, str]] = {}
    for r in rows:
        cands.setdefault((r["entity"], r["company"]), []).append((r["nodes"], r["edges"]))
        meta[r["entity"]] = (r.get("country") or "", r["class"])
    chains = []
    for (entity, company), c in sorted(cands.items()):
        nodes, edges = strongest(c, lo_of)
        chains.append({"top": entity, "company": company, "nodes": nodes, "edges": edges, "layers": len(edges)})
    if not chains:
        return _block("offshore", "offshore_paths", 0, [])
    by: dict[str, dict] = {}
    for ch in chains:
        raw, klass = meta[ch["top"]]
        name = country_name(raw) or "unknown"
        row = by.setdefault(name, {"classes": set(), "companies": set(), "owners": set()})
        row["classes"].add(klass)
        row["companies"].add(ch["company"])
        row["owners"].add(ch["top"])
    order = sorted(by.items(), key=lambda kv: (-len(kv[1]["companies"]), kv[0]))
    rows_out = [{"country": n, "class": "cd_ot" if "cd_ot" in v["classes"] else "foreign", "companies": len(v["companies"]),
                 "owners": len(v["owners"])} for n, v in order[:COUNTRIES_TOP]]
    rest = order[COUNTRIES_TOP:]
    if rest:
        rows_out.append({"country": "other", "class": "other", "companies": len({c for _n, v in rest for c in v["companies"]}),
                         "owners": len({o for _n, v in rest for o in v["owners"]})})
    longest = sorted(chains, key=lambda c: (-c["layers"], c["top"], c["company"]))[:LONGEST_N]
    total = len({c["company"] for c in chains})
    return _block("offshore", "offshore_paths", total, [{"by_country": rows_out, "longest": longest}])


# ---- shaping: groups ----

def compute_groups(link_rows: Sequence[Mapping]) -> list[dict]:
    """Every company group of 2 or more, by union-find over company-to-company control links (people never join). Sorted by members
    desc then label; key G1.. in that order. Label: of the members with no company parent the one with the most members below it,
    ties by id; when every member has a parent (a loop), the smallest id."""
    parent: dict[str, str] = {}

    def find(x: str) -> str:
        parent.setdefault(x, x)
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    out_of: dict[str, set[str]] = {}
    for l in link_rows:
        a, b = l["src"], l["dst"]
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[max(ra, rb)] = min(ra, rb)
        if a != b:
            out_of.setdefault(a, set()).add(b)
    comps: dict[str, list[str]] = {}
    for x in list(parent):
        comps.setdefault(find(x), []).append(x)
    found = []
    for members in comps.values():
        if len(members) < 2:
            continue
        members = sorted(members)
        inside = set(members)
        has_parent = {b for a in members for b in out_of.get(a, ()) if b in inside}
        roots = [m for m in members if m not in has_parent]

        def below(start: str) -> int:
            seen, stack = {start}, [start]
            while stack:
                for nxt in out_of.get(stack.pop(), ()):
                    if nxt not in seen:
                        seen.add(nxt)
                        stack.append(nxt)
            return len(seen) - 1

        label = min(roots, key=lambda m: (-below(m), m)) if roots else members[0]
        found.append({"label": label, "members": members})
    found.sort(key=lambda g: (-len(g["members"]), g["label"]))
    for i, g in enumerate(found):
        g["key"] = "G%d" % (i + 1)
    return found


def groups(link_rows: Sequence[Mapping], companies: Mapping[str, Mapping]) -> dict:
    """Insights groups block: the 8 largest. `companies` maps a company id to its row; an optional `cut_below` count is summed over
    the members (uk only; absent or 0 gives null)."""
    allg = compute_groups(link_rows)
    items = []
    for g in allg[:GROUPS_TOP]:
        cut = sum(int(companies.get(m, {}).get("cut_below") or 0) for m in g["members"])
        items.append({"key": g["key"], "label": g["label"], "members": len(g["members"]),
                      "sample": [m for m in g["members"] if m != g["label"]][:SAMPLE_CAP], "cut_below": cut or None})
    return _block("groups", "company_links", len(allg), items)


# ---- shaping: no identified controller ----

def unidentified(rows: Sequence[Mapping]) -> dict:
    """Count the companies with no controller by the statement they filed, or `none_filed`."""
    counts: Counter[str] = Counter()
    for r in rows:
        sts = r.get("statements") or []
        if not sts:
            counts["none_filed"] += 1
        for code in sorted(set(sts)):
            counts[code] += 1
    items = [{"code": c, "companies": n} for c, n in sorted(counts.items(), key=lambda kv: (-kv[1], kv[0]))][:STATEMENTS_CAP]
    return _block("unidentified", "no_controller", len(rows), items)


# ---- chips (the same words and shapes build-data.mjs writes on graph.json) ----

def node_chip(label: str, row: Mapping) -> dict:
    if label == "Company":
        return {"id": row["id"], "label": "Company", "text": row.get("name") or row.get("number") or row["id"],
                "sub": row.get("number"), "badge": None}
    if label == "Entity":
        country = row.get("country")
        return {"id": row["id"], "label": "Entity", "text": row.get("name") or "Name not published",
                "sub": "Entity, %s" % country if country else "Entity", "badge": None}
    raise AnalyticsError("a %s never gets a chip on these pages" % label)


def edge_chip(row: Mapping, words: Mapping[str, str]) -> dict:
    lo, hi = edge_interval(row.get("bands"))
    return {"id": row["id"], "type": "CONTROLS", "src": row["src"], "dst": row["dst"], "lo": lo, "hi": hi,
            "text": band_text(lo, hi, row.get("bands"), words)}


# ---- shape allow-list and self-checks (arch 6.4) ----

_LEAF = None
_BLOCK_KEYS = {"id": _LEAF, "query": _LEAF, "status": _LEAF, "total": _LEAF, "notes": _LEAF}
_CHIP = {"id": _LEAF, "label": _LEAF, "text": _LEAF, "sub": _LEAF, "badge": _LEAF}
_EDGE = {"id": _LEAF, "type": _LEAF, "src": _LEAF, "dst": _LEAF, "lo": _LEAF, "hi": _LEAF, "text": _LEAF}
_DATASET = {"id": _LEAF, "kind": _LEAF, "manifest_sha256": _LEAF, "slice_rule": _LEAF}
_BAND = {"lo": _LEAF, "hi": _LEAF, "text": _LEAF}


def _blk(item: Any) -> dict:
    return {**_BLOCK_KEYS, "items": ("list", item)}


_SHAPE = {
    "insights": {
        "format": _LEAF, "dataset": _DATASET,
        "counts": {k: _LEAF for k in ("companies", "persons", "entities", "controls", "loops", "companies_in_loops",
                                      "offshore_companies", "groups", "no_identified_controller")},
        "nodes": ("map", _CHIP), "edges": ("map", _EDGE),
        "blocks": {
            "ubo_ranking": _blk({"rank": _LEAF, "person": {"key": _LEAF, "text": _LEAF, "sub": _LEAF}, "companies": _LEAF,
                                 "majority": _LEAF, "items_total": _LEAF,
                                 "items": ("list", {"company": _LEAF, "band": _BAND, "layers": _LEAF, "majority": _LEAF})}),
            "loops": _blk({"size": _LEAF, "nodes": _LEAF, "edges": _LEAF}),
            "offshore": _blk({"by_country": ("list", {"country": _LEAF, "class": _LEAF, "companies": _LEAF, "owners": _LEAF}),
                              "longest": ("list", {"top": _LEAF, "company": _LEAF, "nodes": _LEAF, "edges": _LEAF, "layers": _LEAF})}),
            "groups": _blk({"key": _LEAF, "label": _LEAF, "members": _LEAF, "sample": _LEAF, "cut_below": _LEAF}),
            "unidentified": _blk({"code": _LEAF, "companies": _LEAF}),
        },
    },
    "facts": {
        "format": _LEAF, "dataset": _DATASET,
        "companies": ("map", {k: _LEAF for k in ("status", "category", "incorporated", "sic", "statements", "address_shared", "origin",
                                                 "loop", "group", "similar", "cut_below")}),
        "persons": ("map", {"reach": _LEAF, "not_ranked": _LEAF, "protected": _LEAF}),
        "entities": ("map", {"unnamed": _LEAF}),
        "reach": ("map", _LEAF),
    },
    "runs": {
        "format": _LEAF, "dataset": _DATASET, "engine": _LEAF, "relate": _LEAF, "where": _LEAF, "at": _LEAF,
        "dataset_runs": ("map", {"rows": _LEAF, "us": _LEAF}),
        "dataset_params": ("map", ("map", _LEAF)),
        "company_order": _LEAF, "company_runs": ("map", _LEAF),
    },
}
_FORBIDDEN_TEXT = (re.compile(r"k:[a-z2-7]{26}"), re.compile(r"/officers/"), re.compile(r"/persons-with-significant-control/"))
_ID_KEY = re.compile(r"^[cepr]:[A-Za-z0-9]+$")
_FORBIDDEN_KEY = re.compile(r"birth|dob|born|officer|notified_on|held_via|reg_number|district", re.I)


def _scan(node: Any, where: str) -> None:
    """Every key and every string of an output: no birth-like key, no reach key, no UK register path."""
    if isinstance(node, dict):
        for k, v in node.items():
            if not _ID_KEY.match(str(k)) and _FORBIDDEN_KEY.search(str(k)):
                raise AnalyticsError("self-check: the key %r must never ship (%s)" % (str(k)[:40], where))
            for rx in _FORBIDDEN_TEXT:
                if rx.search(str(k)):
                    raise AnalyticsError("self-check: a reach key or a UK register path in a key (%s)" % where)
            _scan(v, where)
    elif isinstance(node, list):
        for v in node:
            _scan(v, where)
    elif isinstance(node, str):
        for rx in _FORBIDDEN_TEXT:
            if rx.search(node):
                raise AnalyticsError("self-check: a reach key or a UK register path in a string (%s)" % where)
    elif isinstance(node, float):
        raise AnalyticsError("self-check: a float in %s (ints and strings only)" % where)


def _shape(node: Any, spec: Any, path: str) -> None:
    if spec is _LEAF:
        if isinstance(node, dict):
            raise AnalyticsError("self-check: an object where %s holds a plain value" % path)
        return
    if isinstance(spec, tuple):
        kind, inner = spec
        if kind == "map":
            if not isinstance(node, dict):
                raise AnalyticsError("self-check: %s must be an object" % path)
            for k, v in node.items():
                _shape(v, inner, path + "/*")
        else:
            if not isinstance(node, list):
                raise AnalyticsError("self-check: %s must be a list" % path)
            for v in node:
                _shape(v, inner, path + "[]")
        return
    if not isinstance(node, dict):
        raise AnalyticsError("self-check: %s must be an object" % path)
    extra = sorted(set(node) - set(spec))
    if extra:
        raise AnalyticsError("self-check: key %r is not in the allow-list at %s" % (extra[0], path))
    for k, v in node.items():
        _shape(v, spec[k], path + "/" + k)


def check_outputs(insights: dict, facts: dict, runs: dict, *, snapshot_ids: set[str], displays: Mapping[str, str]) -> None:
    """The arch 6.4 self-checks on the finished documents. Raises AnalyticsError on the first failure."""
    for name, doc in (("insights", insights), ("facts", facts), ("runs", runs)):
        _shape(doc, _SHAPE[name], name)
        _scan(doc, name + ".json")
    for rid, members in facts["reach"].items():
        if len(members) < 2:
            raise AnalyticsError("self-check: a reach group of fewer than 2 people in facts.reach")
    unknown = [c for c in facts["companies"] if c not in snapshot_ids]
    if unknown:
        raise AnalyticsError("self-check: %d company id(s) in facts are not in the snapshot" % len(unknown))
    for row in insights["blocks"]["ubo_ranking"]["items"]:
        key, text = row["person"]["key"], row["person"]["text"]
        if key in displays:
            own = {displays[key]}
        elif re.fullmatch(r"g\d+", key) and key[1:] in facts["reach"]:
            own = {displays[m] for m in facts["reach"][key[1:]] if m in displays}
        else:
            raise AnalyticsError("self-check: the ranking row key %r is an unknown group or person key" % key[:12])
        if text not in own:
            raise AnalyticsError("self-check: a ranking person text is not the display of that person")
    nodes = insights["nodes"]
    for k, chip in nodes.items():
        if chip["label"] == "Person":
            raise AnalyticsError("self-check: a person chip in insights")
    for e in insights["edges"].values():
        if e["src"] not in nodes or e["dst"] not in nodes:
            raise AnalyticsError("self-check: an edge chip without the chip of an end")


def check_counts(manifest_counts: Mapping, got: Mapping) -> None:
    """The counts query must equal the manifest counts."""
    if {"nodes": dict(got["nodes"]), "rels": dict(got["rels"])} != {"nodes": dict(manifest_counts["nodes"]), "rels": dict(manifest_counts["rels"])}:
        raise AnalyticsError("self-check: Relate counts %s are not the manifest counts %s" % (
            {"nodes": dict(got["nodes"]), "rels": dict(got["rels"])}, manifest_counts))


# ---- the build ----

def _dumps(doc: Any) -> str:
    return json.dumps(doc, ensure_ascii=False, separators=(",", ":")) + "\n"


def _us(t0: int, t1: int) -> int:
    return max(0, (t1 - t0) // 1000)


def _word(name: str | None) -> str | None:
    for w in re.findall(r"[A-Za-z]{3,}", name or ""):
        return w
    return None


def _farthest(link_rows: Sequence[Mapping], start: str, limit: int) -> str | None:
    """The company farthest from `start` over company links in either direction, within `limit` hops; ties go to the lowest id."""
    adj: dict[str, set[str]] = {}
    for l in link_rows:
        adj.setdefault(l["src"], set()).add(l["dst"])
        adj.setdefault(l["dst"], set()).add(l["src"])
    dist = {start: 0}
    frontier = [start]
    while frontier:
        nxt = []
        for n in frontier:
            for m in sorted(adj.get(n, ())):
                if m not in dist and dist[n] < limit:
                    dist[m] = dist[n] + 1
                    nxt.append(m)
        frontier = nxt
    far = max(dist.values())
    return min(c for c, d in dist.items() if d == far) if far > 0 else None


def static_documents(snapshot_dir: str | Path, *, dataset_id: str | None = None) -> dict:
    """insights.json and facts.json as the snapshot alone gives them: the dataset queries run in a Relate store, no per-company query.
    The facts hold everything but `similar` (which needs one vector query per company). The freeze test compares the committed files
    with this in seconds. Nothing is written."""
    docs, _info = _compute(snapshot_dir, per_company=False, dataset_id=dataset_id)
    return {"insights": docs["insights"], "facts": docs["facts"]}


def build(snapshot_dir: str | Path, out_dir: str | Path, *, digests_path: str | Path | None = None, path_cap: int = PATH_CAP,
          slow_ms: int = SLOW_MS, clock: Callable[[], int] | None = None, dataset_id: str | None = None,
          log: Callable[[str], None] | None = None) -> dict:
    """Run every query of contracts/relate_analytics.json on the snapshot and write insights.json, facts.json, runs.json to
    `out_dir` (and the digests file to `digests_path`). Returns a report: counts, sizes, build time, peak memory, timings.
    Verify-public runs first; a failed check writes nothing. `clock` (ns) is for tests: every `us` is a difference of two of its
    readings and nothing else. A company query over `slow_ms` is recorded [null, null] in runs.json; its rows are still used, so
    facts.json, insights.json and the digests never depend on the clock."""
    t_start = time.perf_counter()
    docs, info = _compute(snapshot_dir, per_company=True, path_cap=path_cap, slow_ms=slow_ms, clock=clock, dataset_id=dataset_id, log=log)
    insights, facts, runs, digests_doc = docs["insights"], docs["facts"], docs["runs"], docs["digests"]
    # ---- write (nothing before this line touches the disk) ----
    files = {"insights.json": _dumps(insights), "facts.json": _dumps(facts), "runs.json": _dumps(runs)}
    targets = {Path(out_dir) / name: text for name, text in files.items()}
    if digests_path is not None:
        targets[Path(digests_path)] = _dumps(digests_doc)
    _write_all(targets)
    return {
        "dataset": info["dataset"], "manifest_sha256": info["manifest_sha256"], "counts": insights["counts"], "companies": info["companies"],
        "sizes": {name: len(text.encode("utf-8")) for name, text in files.items()},
        "digests_bytes": len(_dumps(digests_doc).encode("utf-8")) if digests_path is not None else None,
        "not_run": info["not_run"], "build_s": round(time.perf_counter() - t_start, 1),
        "peak_rss_mb": round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1024, 1),
        "dataset_runs": runs["dataset_runs"], "ubo_groups": len(digests_doc["ubo_counts"]),
    }


def _compute(snapshot_dir: str | Path, *, per_company: bool, path_cap: int = PATH_CAP, slow_ms: int = SLOW_MS,
             clock: Callable[[], int] | None = None, dataset_id: str | None = None, log: Callable[[str], None] | None = None) -> tuple[dict, dict]:
    """The whole build up to the finished documents, with nothing written. per_company=False skips the per-company queries (no runs,
    no digests, no `similar`)."""
    clock = clock or time.perf_counter_ns
    say = log or (lambda _m: None)
    snapshot_dir = Path(snapshot_dir)

    problems = privacy.verify_public(snapshot_dir)
    if problems:
        raise AnalyticsError("the snapshot did not pass verify-public; nothing was built.\n" + "\n".join(problems[:5]))
    sha = sn.manifest_sha256(snapshot_dir)
    snap = sn.read_snapshot(snapshot_dir)
    m = snap.manifest
    ds_id = dataset_id or m["name"]
    if ds_id not in DATASET_IDS:
        raise AnalyticsError("the dataset id must be one of %s (the snapshot is named %r)" % (list(DATASET_IDS), str(m["name"])[:40]))
    words = json.loads(UI_TEXT_FILE.read_text(encoding="utf-8"))["bands"]
    queries = load_queries()
    dataset_ref = {"id": ds_id, "kind": "invented", "manifest_sha256": sha, "slice_rule": None}

    comps = {r["id"]: r for r in snap.nodes["Company"]}
    ents = {r["id"]: r for r in snap.nodes["Entity"]}
    persons = {r["id"]: r for r in snap.nodes["Person"]}
    edge_rows = {r["id"]: r for r in snap.rels["CONTROLS"]}
    lo_hi = {e: edge_interval(r["bands"]) for e, r in edge_rows.items()}
    lo_of = {e: iv[0] for e, iv in lo_hi.items()}
    reach_index = reach_groups(persons)
    snapshot_ids = set(comps) | set(ents) | set(persons)

    store = Store.from_snapshot_memory(snapshot_dir)
    with store:
        if sn.manifest_sha256(snapshot_dir) != sha:
            raise AnalyticsError("the snapshot manifest changed while it was being read")
        timings: dict[str, int] = {}
        dataset_runs: dict[str, dict] = {}

        def timed(fn: Callable[[], Any]) -> tuple[Any, int]:
            t0 = clock()
            out = fn()
            return out, _us(t0, clock())

        def run_one(qid: str, values: Mapping[str, Any], cap: int) -> tuple[list[dict], int]:
            q = _Query(queries[qid])
            params = q.params(values)
            rows, us = timed(lambda: [r for s in q.statements for r in store.run_cypher(s, params, row_cap=cap + 1)])
            check_row_cap(qid, len(rows), cap)
            return rows, us

        def dataset(qid: str, values: Mapping[str, Any] | None = None) -> list[dict]:
            rows, us = run_one(qid, values or {"path_cap": path_cap}, path_cap)
            dataset_runs[qid] = {"rows": len(rows), "us": us}
            return rows

        say("relate: dataset queries")
        ubo_rows = dataset("ubo_paths")
        attach_reach(ubo_rows, persons)  # the store holds no reach (S5): the snapshot rows give it
        cyc_rows = dataset("cycles_all")
        off_rows = dataset("offshore_paths")
        link_rows = dataset("company_links")
        noc_rows = dataset("no_controller")
        # counts is two statements; the run is both
        q = _Query(queries["counts"])
        count_rows, us = timed(lambda: [r for s in q.statements for r in store.run_cypher(s, {}, row_cap=1000)])
        dataset_runs["counts"] = {"rows": len(count_rows), "us": us}
        got_nodes: Counter[str] = Counter()
        got_rels: Counter[str] = Counter()
        for r in count_rows:
            if "l" in r:
                for label in sn.NODE_LABELS:
                    if label in r["l"]:
                        got_nodes[label] += r["k"]
            else:
                got_rels[r["t"]] += r["k"]
        check_counts(m["counts"], {"nodes": {k: got_nodes.get(k, 0) for k in sn.NODE_LABELS},
                                   "rels": {k: got_rels.get(k, 0) for k in sn.REL_TYPES}})

        for r in ubo_rows:  # Relate's own bands per chain must say what the snapshot says
            for e, b in zip(r["edges"], r["bands"]):
                if edge_interval(b) != lo_hi[e]:
                    raise AnalyticsError("self-check: the bands Relate returned for %s are not the snapshot's" % e)

        # ---- shaping ----
        all_loops = compute_loops(cyc_rows)
        all_groups = compute_groups(link_rows)
        ranking = ubo_ranking(ubo_rows, lo_hi, reach_index, persons, words)
        loops_block = loops(cyc_rows)
        off_block = offshore(off_rows, lo_hi)
        groups_block = groups(link_rows, comps)
        unid_block = unidentified(noc_rows)
        in_loop = {n for l in all_loops for n in l["nodes"]}
        group_of = {mem: (g["key"], len(g["members"])) for g in all_groups for mem in g["members"]}
        ubo_by_group = ubo_counts(ubo_rows, lo_hi, reach_index)

        # ---- the two recorded one-example runs (arch 2.3) ----
        params_rec: dict[str, dict] = {}
        top_label = all_groups[0]["label"] if all_groups else None
        far = _farthest(link_rows, top_label, 8) if top_label else None
        if top_label and far:
            rows, us = run_one("path", {"a": top_label, "b": far}, path_cap)
            dataset_runs["path"] = {"rows": len(rows), "us": us}
            params_rec["path"] = {"a": top_label, "b": far}
        q_word = _word(comps[top_label].get("name")) if top_label else None
        if q_word is None:
            q_word = next((w for w in (_word(c.get("name")) for c in comps.values()) if w), None)
        if q_word:
            rows, us = run_one("search", {"q": q_word}, path_cap)
            dataset_runs["search"] = {"rows": len(rows), "us": us}
            params_rec["search"] = {"q": q_word}

        # ---- per company ----
        say("relate: company queries (%d companies)" % len(comps) if per_company else "relate: facts from the snapshot rows")
        facts_companies: dict[str, dict] = {}
        company_runs: dict[str, list] = {}
        digests: dict[str, dict] = {}
        not_run = 0
        qs = {qid: _Query(queries[qid]) for qid in COMPANY_ORDER}
        slow_us = slow_ms * 1000
        for n, cid in enumerate(sorted(comps), 1):
            runs_row: list = []
            dig: dict[str, str] = {}
            cfacts = None
            similar = None
            for qid in COMPANY_ORDER if per_company else ():
                q = qs[qid]
                if qid == "similar_names":
                    def unit() -> list[dict]:
                        v = store.run_cypher(q.statements[0], {"id": cid}, row_cap=2)
                        vec = v[0]["v"] if v else None
                        if vec is None:
                            return []
                        return store.run_cypher(q.statements[1], {"v": vec}, row_cap=path_cap + 1)
                else:
                    params = q.params({"id": cid, "limit": 200})

                    def unit() -> list[dict]:
                        return store.run_cypher(q.statements[0], params, row_cap=path_cap + 1)
                rows, us = timed(unit)
                check_row_cap(qid, len(rows), path_cap)
                # The rows are used whatever the clock said, so no fact and no digest depends on it (S2). Only the record of a run
                # over the slow cap changes: [null, null], "not run".
                if us > slow_us:
                    runs_row.append([None, None])
                    not_run += 1
                else:
                    runs_row.append([len(rows), us])
                if qid == "company_facts":
                    cfacts = rows[0] if rows else None
                elif qid == "similar_names":
                    hits = [(r["id"], int(r["s"] * 1000)) for r in rows if r["id"] != cid]
                    similar = [[i, s] for i, s in hits if s >= SIMILAR_MIN][:SIMILAR_TOP]
                elif qid in ("owners", "loops", "outside", "group"):
                    d_rows, d_nodes, d_edges = derive_template(qid, rows, lo_of, cid, links=link_rows)
                    dig[qid] = digest(d_rows, d_nodes, d_edges)
                    if qid == "loops" and bool(rows) != (cid in in_loop):
                        raise AnalyticsError("self-check: the loops of one company and cycles_all disagree")
            if per_company:
                company_runs[cid] = runs_row
            if dig:
                digests[cid] = dig
            row = comps[cid]
            f = {"status": row["status"], "category": row.get("category"), "incorporated": row.get("incorporated"),
                 "sic": list(row.get("sic") or []), "statements": list(row.get("statements") or []),
                 "address_shared": row.get("address_shared"), "origin": row.get("origin")}
            if cfacts is not None and {k: (list(v) if isinstance(v, list) else v) for k, v in cfacts.items()} != f:
                raise AnalyticsError("self-check: the facts Relate returned for a company are not the snapshot's")
            if cid in in_loop:
                f["loop"] = 1
            if cid in group_of:
                f["group"] = list(group_of[cid])
            if similar:
                f["similar"] = similar
            facts_companies[cid] = f
            if n % 1000 == 0:
                say("relate: %d companies" % n)

    # ---- facts: people and entities (from the snapshot rows, nothing of a person beyond flags) ----
    persons_facts: dict[str, dict] = {}
    reach_map: dict[str, list[str]] = {}
    for pid in sorted(persons):
        p = persons[pid]
        flags: dict[str, int] = {}
        if p.get("not_ranked") is True:
            flags["not_ranked"] = 1
        elif p.get("kind") == "protected":
            flags["protected"] = 1
        elif p.get("reach") in reach_index:
            n = reach_index[p["reach"]]
            flags["reach"] = n
            reach_map.setdefault(str(n), []).append(pid)
        if flags:
            persons_facts[pid] = flags
    entities_facts = {eid: {"unnamed": 1} for eid in sorted(ents) if not ents[eid].get("name")}

    # ---- chips for every id a block names ----
    named_n: set[str] = set()
    named_e: set[str] = set()
    for row in ranking["items"]:
        named_n |= {i["company"] for i in row["items"]}
    for row in loops_block["items"]:
        named_n |= set(row["nodes"])
        named_e |= set(row["edges"])
    for view in off_block["items"]:
        for ch in view["longest"]:
            named_n |= {ch["top"], ch["company"], *ch["nodes"]}
            named_e |= set(ch["edges"])
    for row in groups_block["items"]:
        named_n |= {row["label"], *row["sample"]}
    for e in named_e:
        named_n |= {edge_rows[e]["src"], edge_rows[e]["dst"]}
    chips = {i: node_chip("Company" if i in comps else "Entity", comps.get(i) or ents[i]) for i in sorted(named_n)}
    edge_chips = {e: edge_chip(edge_rows[e], words) for e in sorted(named_e)}

    counts = {"companies": len(comps), "persons": count_controller_links(ubo_rows), "entities": len(ents), "controls": len(edge_rows),
              "loops": len(all_loops), "companies_in_loops": len(in_loop),
              "offshore_companies": off_block["total"], "groups": len(all_groups), "no_identified_controller": len(noc_rows)}
    insights = {"format": INSIGHTS_FORMAT, "dataset": dataset_ref, "counts": counts, "nodes": chips, "edges": edge_chips,
                "blocks": {"ubo_ranking": ranking, "loops": loops_block, "offshore": off_block, "groups": groups_block,
                           "unidentified": unid_block}}
    facts = {"format": FACTS_FORMAT, "dataset": dataset_ref, "companies": facts_companies, "persons": persons_facts,
             "entities": entities_facts, "reach": reach_map}
    runs = {"format": RUNS_FORMAT, "dataset": dataset_ref, "engine": "relate-db", "relate": metadata.version("relate-db"),
            "where": "build", "at": m["created_at"][:10], "dataset_runs": dataset_runs, "dataset_params": params_rec,
            "company_order": list(COMPANY_ORDER), "company_runs": company_runs}
    digests_doc = {"format": DIGESTS_FORMAT, "manifest_sha256": sha, "companies": digests, "ubo_counts": ubo_by_group}

    check_outputs(insights, facts, runs, snapshot_ids=snapshot_ids, displays={p: r["display"] for p, r in persons.items()})
    if not runs["dataset_params"]:
        del runs["dataset_params"]

    return ({"insights": insights, "facts": facts, "runs": runs, "digests": digests_doc},
            {"dataset": ds_id, "manifest_sha256": sha, "companies": len(comps), "not_run": not_run})


def _write_all(targets: Mapping[Path, str]) -> None:
    """Write every file to a temp name next to its target, then rename them all. A failure leaves the old files as they were."""
    tmps = []
    try:
        for path, text in targets.items():
            path.parent.mkdir(parents=True, exist_ok=True)
            tmp = path.with_name(".%s.tmp-%d" % (path.name, os.getpid()))
            tmp.write_text(text, encoding="utf-8")
            tmps.append((tmp, path))
        for tmp, path in tmps:
            os.replace(tmp, path)
    finally:
        for tmp, _path in tmps:
            if tmp.exists():
                tmp.unlink()


def cmd_web_analytics(argv: list[str]) -> int:
    """`ubograph web-analytics <snapshot_dir> <out_dir> [--digests PATH]`."""
    args = list(argv)
    digests = None
    if "--digests" in args:
        i = args.index("--digests")
        if i + 1 >= len(args):
            sys.stderr.write("usage: ubograph web-analytics <snapshot_dir> <out_dir> [--digests PATH]\n")
            return 2
        digests = args[i + 1]
        del args[i:i + 2]
    if len(args) != 2 or args[0].startswith("-") or args[1].startswith("-"):
        sys.stderr.write("usage: ubograph web-analytics <snapshot_dir> <out_dir> [--digests PATH]\n")
        return 2
    try:
        report = build(args[0], args[1], digests_path=digests, log=lambda m: sys.stdout.write(m + "\n"))
    except AnalyticsError as e:
        sys.stderr.write("web-analytics: %s\n" % e)
        return 1
    sys.stdout.write("web-analytics: ok (%s) %d companies, %d not run, files %s, %.1f s, peak %.0f MB\n" % (
        report["dataset"], report["companies"], report["not_run"],
        ", ".join("%s %d B" % kv for kv in report["sizes"].items()), report["build_s"], report["peak_rss_mb"]))
    return 0
