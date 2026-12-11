"""PAGES-P0: the analytics contract (Insights, Company dossier, Built on Relate), checked from the Python side.

The TypeScript twin is web/src/analytics/contract.test.ts. Both read the SAME files:
  contracts/analytics.schema.json                      the closed schema of the three shipped artefacts and the two contract lists
  contracts/examples/analytics/*.json                  the worked examples (insights, facts, runs; the uk ones carry slice_rule)
  contracts/examples/analytics/negatives/mutations.json  the mutated copies that every reader must refuse
  contracts/relate_analytics.json, contracts/relate_features.json
  contracts/golden/analytics/ubo_rule_vectors.json     the one UBO rule, run here and in vitest
JSON Schema cannot say "every id a block names has a chip", so `reference_problems` and `query_problems` below do it, and the
negatives mark which refusals the schema owns (`schema: true`) and which only the readers own (`schema: false`).
Ints and strings only: the loader refuses any float, even 2.0.
"""
from __future__ import annotations

import copy
import json
import re
from pathlib import Path

import pytest
from jsonschema import Draft202012Validator, validators

from ubograph.vocab import statements as st

REPO = Path(__file__).resolve().parent.parent
C = REPO / "contracts"
EXAMPLES = C / "examples" / "analytics"
VECTORS = C / "golden" / "analytics" / "ubo_rule_vectors.json"

CAPABILITIES = ["path_query", "shortest_path", "one_hop", "index_lookup", "vector_search", "fulltext_search", "aggregation",
                "geospatial", "read_only_guard"]
COMPANY_QUERIES = ["company_facts", "holders", "owners", "loops", "outside", "group", "similar_names"]
NODE_QUERIES = [
    "officers_of", "siblings", "co_officed", "holds_person", "controls_down_person", "roles_of_person",
    "co_officers_person", "holds_entity", "controls_down_entity", "roles_of_entity", "co_officers_entity",
    "shares_with_person", "held_facts", "holders_up_entity", "entity_facts", "country_peers",
]
DATASET_QUERIES = ["ubo_paths", "cycles_all", "offshore_paths", "company_links", "no_controller", "counts", "path", "search"]
SIGNAL_CODES = ["no_psc_registered", "psc_statement", "undisclosed_controller", "single_controller_75", "chain_depth_3plus", "in_cycle",
                "controlled_through_loop", "control_outside_uk", "controller_unnamed", "address_shared_20plus", "status_not_active",
                "slice_edge"]
BLOCKS = {"ubo_ranking": "ubo_paths", "loops": "cycles_all", "offshore": "offshore_paths", "groups": "company_links",
          "unidentified": "no_controller"}
FORMATS = {"insights": "ubograph-insights/1", "facts": "ubograph-facts/1", "runs": "ubograph-relate-runs/1",
           "queries": "ubograph-analytics-queries/1", "features": "ubograph-relate-features/1"}
DEF_OF = {"insights": "Insights", "facts": "Facts", "runs": "Runs", "queries": "Queries", "features": "Features"}
BASE_FILE = {"insights": EXAMPLES / "insights.json", "facts": EXAMPLES / "facts.json", "runs": EXAMPLES / "runs.json",
             "queries": C / "relate_analytics.json", "features": C / "relate_features.json"}


def _no_float(text):
    raise ValueError("float in contract data: " + text)


def load_strict(path):
    return json.loads(Path(path).read_text(encoding="utf-8"), parse_float=_no_float)


def _is_int(checker, inst):
    return isinstance(inst, int) and not isinstance(inst, bool)


Strict = validators.extend(Draft202012Validator, type_checker=Draft202012Validator.TYPE_CHECKER.redefine("integer", _is_int))
SCHEMA = load_strict(C / "analytics.schema.json")


def validator(kind):
    return Strict({"$schema": SCHEMA["$schema"], "$ref": "#/$defs/" + DEF_OF[kind], "$defs": SCHEMA["$defs"]})


def kind_of(name):
    for k in ("insights", "facts", "runs"):
        if name.startswith(k):
            return k
    raise AssertionError(name)


def example_files():
    return sorted(EXAMPLES.glob("*.json"))


def walk(node):
    yield node
    if isinstance(node, dict):
        for v in node.values():
            yield from walk(v)
    elif isinstance(node, list):
        for v in node:
            yield from walk(v)


# ---------------------------------------------------------------------------------------------- what the schema cannot say

def reference_problems(kind, doc):
    """Cross-reference rules, as a list of short problems. Empty for a good file. TypeScript twin: web/src/analytics/parse.ts."""
    bad = []
    if kind == "insights":
        nodes, edges = doc["nodes"], doc["edges"]
        bad += ["node key %s != chip id %s" % (k, v["id"]) for k, v in nodes.items() if k != v["id"]]
        bad += ["edge key %s != chip id %s" % (k, v["id"]) for k, v in edges.items() if k != v["id"]]
        bad += ["edge %s has no chip for %s" % (k, e) for k, v in edges.items() for e in (v["src"], v["dst"]) if e not in nodes]
        named_n, named_e = set(), set()
        for row in doc["blocks"]["ubo_ranking"]["items"]:
            named_n |= {i["company"] for i in row["items"]}
        for row in doc["blocks"]["loops"]["items"]:
            named_n |= set(row["nodes"])
            named_e |= set(row["edges"])
            if row["nodes"][0] != row["nodes"][-1] or len(row["nodes"]) != row["size"] + 1 or len(row["edges"]) != row["size"]:
                bad.append("loop is not closed or its size is wrong")
        for view in doc["blocks"]["offshore"]["items"]:
            for ch in view["longest"]:
                named_n |= {ch["top"], ch["company"], *ch["nodes"]}
                named_e |= set(ch["edges"])
                if len(ch["nodes"]) != ch["layers"] + 1 or len(ch["edges"]) != ch["layers"]:
                    bad.append("offshore chain length does not match layers")
        for row in doc["blocks"]["groups"]["items"]:
            named_n |= {row["label"], *row["sample"]}
        bad += ["no chip for named node %s" % n for n in sorted(named_n - set(nodes))]
        bad += ["no chip for named edge %s" % e for e in sorted(named_e - set(edges))]
        for bid, qid in BLOCKS.items():
            b = doc["blocks"][bid]
            if b["id"] != bid or b["query"] != qid:
                bad.append("block %s has the wrong id or query" % bid)
            if (b["status"] == "empty") != (len(b["items"]) == 0):
                bad.append("block %s: status does not match its items" % bid)
            if b["total"] < len(b["items"]):
                bad.append("block %s: total is smaller than the items listed" % bid)
        for i, row in enumerate(doc["blocks"]["ubo_ranking"]["items"]):
            if row["rank"] != i + 1:
                bad.append("ubo row %d has rank %d" % (i + 1, row["rank"]))
            if row["items_total"] < len(row["items"]):
                bad.append("ubo row %d: items_total is smaller than its items" % (i + 1))
    elif kind == "facts":
        for pid, p in doc["persons"].items():
            if "reach" in p and pid not in doc["reach"].get(str(p["reach"]), []):
                bad.append("person %s is not listed in its reach group" % pid)
        for rid, members in doc["reach"].items():
            bad += ["reach %s lists %s, which does not carry it" % (rid, m) for m in members if doc["persons"].get(m, {}).get("reach") != int(rid)]
    elif kind == "runs":
        if doc["company_order"] != COMPANY_QUERIES:
            bad.append("company_order is not the seven queries in order")
        bad += ["company %s has %d runs" % (c, len(r)) for c, r in doc["company_runs"].items() if len(r) != len(doc["company_order"])]
        for q in ("path", "search"):
            if q in doc["dataset_runs"] and q not in doc.get("dataset_params", {}):
                bad.append("dataset_runs has %s but dataset_params does not" % q)
    return bad


WRITE_WORDS = re.compile(r"\b(CREATE|MERGE|INSERT|SET|DELETE|DETACH|REMOVE|DROP|LOAD|CALL|FOREACH|USE|SHOW|EXPLAIN|PROFILE)\b", re.I)
TEMPLATES = {t["id"]: t for t in load_strict(C / "relate_templates.json")["items"]}


def resolved_text(item):
    if "ref" in item:
        file, _, tid = item["ref"].partition("#")
        return TEMPLATES[tid]["cypher"]["text"] if file == "relate_templates.json" and tid in TEMPLATES else None
    return item["text"]


def query_problems(doc):
    """The rules on relate_analytics.json that the schema leaves to code. Empty for a good file."""
    bad = []
    seen = [i["id"] for i in doc["items"]]
    if sorted(seen) != sorted(COMPANY_QUERIES + DATASET_QUERIES + NODE_QUERIES) or len(set(seen)) != len(seen):
        bad.append("ids do not list every query, once each")
    for item in doc["items"]:
        iid = item["id"]
        text = resolved_text(item)
        if text is None:
            bad.append("%s: its ref does not resolve" % iid)
            continue
        if ("ref" in item) == ("text" in item):
            bad.append("%s: needs exactly one of text and ref" % iid)
        if item["scope"] != ("company" if iid in COMPANY_QUERIES else "node" if iid in NODE_QUERIES else "dataset"):
            bad.append("%s: wrong scope" % iid)
        for statement in filter(None, (s.strip() for s in re.sub(r"'[^']*'", "''", text).split(";"))):
            if WRITE_WORDS.search(statement):
                bad.append("%s: a write word in a shown query" % iid)
        used = set(re.findall(r"(?<!\$)\$([A-Za-z_]\w*)", text)) | set(re.findall(r"\$\$(\w+)\$\$", text))
        if used != set(item["params"]):
            bad.append("%s: params %s are not the ones the text uses %s" % (iid, sorted(item["params"]), sorted(used)))
        if item["capability"] in ("path_query", "shortest_path"):
            if ":CONTROLS" not in text:
                bad.append("%s: a path query must name :CONTROLS" % iid)
            for bound in re.findall(r"\*1\.\.(\w+|\$\$\w+\$\$)", text):
                n = item["params"].get(bound.strip("$"), bound) if not bound.isdigit() else int(bound)
                if not isinstance(n, int) or n > 8:
                    bad.append("%s: path bound %s is over 8" % (iid, bound))
    return bad


def apply_mutation(doc, m):
    out = copy.deepcopy(doc)
    node = out
    for step in m["path"][:-1]:
        node = node[step]
    last = m["path"][-1]
    if m["op"] == "delete":
        del node[last]
    else:
        node[last] = copy.deepcopy(m["value"])
    return out


MUTATIONS = json.loads((EXAMPLES / "negatives" / "mutations.json").read_text(encoding="utf-8"))


def problems_of(kind, doc):
    if kind == "queries":
        return query_problems(doc)
    if kind == "features":
        return []
    return reference_problems(kind, doc)


# ---------------------------------------------------------------------------------------------- the examples

def test_the_example_folder_holds_only_the_invented_dataset():
    assert [p.name for p in example_files()] == ["facts.json", "insights.json", "runs.json"]


@pytest.mark.parametrize("path", example_files(), ids=lambda p: p.name)
def test_every_example_validates_against_the_schema(path):
    doc = load_strict(path)
    kind = kind_of(path.name)
    errors = sorted(validator(kind).iter_errors(doc), key=lambda e: list(e.path))
    assert errors == [], [(list(e.path), e.message[:120]) for e in errors[:3]]
    assert doc["format"] == FORMATS[kind]
    assert reference_problems(kind, doc) == []


def test_the_invented_example_has_no_slice_rule():
    assert load_strict(EXAMPLES / "insights.json")["dataset"]["slice_rule"] is None
    assert load_strict(EXAMPLES / "insights.json")["dataset"]["kind"] == "invented"


def test_every_optional_company_fact_is_shown_by_an_example():
    seen = {k for f in ("facts.json",) for c in load_strict(EXAMPLES / f)["companies"].values() for k in c}
    assert {"loop", "group", "similar"} <= seen
    insights = load_strict(EXAMPLES / "insights.json")
    assert any("cut_below" in item for item in insights["blocks"]["groups"]["items"])


def test_the_examples_hold_no_person_key_path_or_birth_word_and_no_float():
    bad = re.compile(r"k:[a-z2-7]{26}|/officers/|/persons-with-significant-control/|born|birth|date_of|\bdob\b", re.I)
    for p in example_files():
        text = p.read_text(encoding="utf-8")
        assert not bad.search(text), p.name
        for x in walk(load_strict(p)):
            assert not isinstance(x, float)


def test_the_examples_name_no_one_but_first_name_and_initial():
    for p in example_files():
        for x in walk(load_strict(p)):
            if isinstance(x, dict) and x.get("label") == "Person":
                assert re.fullmatch(r"[A-Z][a-z]+ [A-Z]\.", x["text"]), x
            if isinstance(x, dict) and set(x) == {"key", "text", "sub"}:
                assert re.fullmatch(r"[A-Z][a-z]+ [A-Z]\.", x["text"]), x
                assert re.fullmatch(r"g\d+|p:[A-Za-z0-9]{1,32}", x["key"]), x


def test_the_examples_never_use_an_officer_edge_or_a_maybe_same_edge():
    for p in example_files():
        for x in walk(load_strict(p)):
            if isinstance(x, dict) and "type" in x and "src" in x:
                assert x["type"] == "CONTROLS" and x["id"].startswith("r:"), x


# ---------------------------------------------------------------------------------------------- the negatives

def test_the_negatives_cover_the_eight_the_note_names():
    ids = {m["id"] for m in MUTATIONS["items"]}
    assert {"extra_key", "float", "k_string", "birth_key", "unknown_format", "unknown_capability", "unknown_query_id",
            "missing_chip"} <= ids


@pytest.mark.parametrize("m", MUTATIONS["items"], ids=lambda m: m["id"])
def test_every_negative_is_refused_and_by_the_layer_it_names(m):
    kind = m["target"]
    good = load_strict(BASE_FILE[kind])
    assert validator(kind).is_valid(good) and problems_of(kind, good) == []
    bad = apply_mutation(good, m)
    assert bad != good
    schema_says_no = not validator(kind).is_valid(bad)
    assert schema_says_no == m["schema"], (m["id"], "schema")
    if not m["schema"]:
        assert problems_of(kind, bad) != [], (m["id"], "readers")


def test_a_whole_valued_float_is_refused_by_the_loader():
    with pytest.raises(ValueError):
        json.loads('{"us": 2.0}', parse_float=_no_float)


# ---------------------------------------------------------------------------------------------- vocabularies

def test_the_vocabularies_equal_the_schema_enums():
    defs = SCHEMA["$defs"]
    assert defs["Capability"]["enum"] == CAPABILITIES
    assert defs["CompanyQueryId"]["enum"] == COMPANY_QUERIES
    assert defs["DatasetQueryId"]["enum"] == DATASET_QUERIES
    for kind, fmt in FORMATS.items():
        assert defs[DEF_OF[kind]]["properties"]["format"]["const"] == fmt


# ---------------------------------------------------------------------------------------------- the query file

QUERIES = load_strict(C / "relate_analytics.json")


def test_the_query_file_validates_and_holds_every_query_once():
    assert QUERIES["format"] == FORMATS["queries"]
    assert validator("queries").is_valid(QUERIES)
    assert query_problems(QUERIES) == []


def test_every_ref_is_the_template_text_byte_for_byte():
    refs = [i for i in QUERIES["items"] if "ref" in i]
    assert {i["id"] for i in refs} == {"owners", "loops", "outside", "group", "path"}
    for item in refs:
        assert resolved_text(item) == TEMPLATES[item["ref"].split("#")[1]]["cypher"]["text"]


def test_every_dataset_path_query_names_the_cap_and_the_cap_is_the_build_cap():
    for item in QUERIES["items"]:
        if item["scope"] == "dataset" and item["capability"] == "path_query":
            assert "LIMIT $path_cap" in item["text"], item["id"]
            assert item["params"] == {"path_cap": 200000}, item["id"]


def test_the_similar_names_query_never_filters_after_search():
    text = next(i["text"] for i in QUERIES["items"] if i["id"] == "similar_names")
    assert "SEARCH" in text and "VECTOR INDEX named_tri" in text
    assert not re.search(r"SCORE AS s\s+WHERE", text)


def test_the_query_checker_refuses_a_write_an_unused_param_and_a_long_bound():
    good = load_strict(C / "relate_analytics.json")

    def item(doc, iid):
        return next(i for i in doc["items"] if i["id"] == iid)

    for edit, word in ((lambda d: item(d, "ubo_paths").update(text="CREATE (n:Company) RETURN n"), "write"),
                       (lambda d: item(d, "ubo_paths").update(text="INSERT (:Meta {id: 'x'}) WITH 1 AS one MATCH (n) RETURN n.id AS id"), "write"),
                       (lambda d: item(d, "ubo_paths")["params"].update(extra="x"), "params"),
                       (lambda d: item(d, "cycles_all").update(text=item(d, "cycles_all")["text"].replace("*1..8", "*1..9")), "over 8")):
        doc = copy.deepcopy(good)
        edit(doc)
        assert any(word in p for p in query_problems(doc)), word


# ---------------------------------------------------------------------------------------------- the feature file

FEATURES = load_strict(C / "relate_features.json")


def test_the_feature_file_validates_and_each_item_is_consistent():
    assert FEATURES["format"] == FORMATS["features"]
    assert validator("features").is_valid(FEATURES)
    ids = [f["id"] for f in FEATURES["items"]]
    assert len(set(ids)) == len(ids)
    assert {"chains", "loops", "outside", "group", "path", "ubo_ranking", "similar_names", "search", "store", "mcp", "agent_lock",
            "map"} == set(ids)
    known = set(COMPANY_QUERIES + DATASET_QUERIES)
    for f in FEATURES["items"]:
        assert all(q in known for q in f["queries"]), f["id"]
        if f["status"] == "not_built":
            assert f["runs"] == [] and f["proof"] == [] and f["queries"] == [], f["id"]
        else:
            assert f["runs"] and f["proof"] and f["queries"], f["id"]


def test_each_tests_proof_names_a_real_test_function():
    for f in FEATURES["items"]:
        if "tests" not in f["runs"]:
            continue
        named = [p for p in f["proof"] if "::" in p]
        assert named, f["id"]
        for p in named:
            file, _, fn = p.partition("::")
            assert re.search(r"^def %s\(" % re.escape(fn), (REPO / file).read_text(encoding="utf-8"), re.M), p


def test_every_build_proof_names_a_query_the_feature_lists():
    for f in FEATURES["items"]:
        if "build" in f["runs"]:
            assert set(f["queries"]) & set(f["proof"]), f["id"]


# ---------------------------------------------------------------------------------------------- the one UBO rule

PSC_MIN, MAJORITY_MIN = 2501, 5001
SIGNIFICANT_INFLUENCE_BANDS = {"significant_influence", "appoints_directors"}


def chain_effective(hops):
    """Port of web/src/graph/logic.ts chainEffective. Majority passes, minority multiplies; integer maths only."""
    lo = hi = 10000
    for h in hops:
        pass_lo = 10000 if lo >= MAJORITY_MIN else lo
        pass_hi = 10000 if hi >= MAJORITY_MIN else hi
        lo = (pass_lo * (h["lo"] or 0)) // 10000
        hi = (pass_hi * (h["hi"] or 0) + 9999) // 10000
    return [min(lo, 10000), min(hi, 10000)]


def label_of(case):
    """The reference rule of arch note 5.1 (genui/psc.ts ownerLabel on the chain card). TODO P1: run analytics.is_ubo here as well."""
    if case["person"] != "ranked":
        return case["person"]
    eff = chain_effective(case["hops"])
    if eff[0] >= PSC_MIN:
        return "ubo"
    if case["layers"] == 1 and case["hops"][0]["band"] in SIGNIFICANT_INFLUENCE_BANDS:
        return "ubo"
    return "connected"


VECTOR_FILE = load_strict(VECTORS)


def test_the_vector_file_shape():
    assert VECTOR_FILE["format"] == "ubograph-ubo-rule-vectors/1"
    cases = VECTOR_FILE["cases"]
    assert len(cases) == 40
    assert len({c["id"] for c in cases}) == 40
    assert {c["expected"] for c in cases} == {"ubo", "connected", "not_ranked", "protected"}
    for c in cases:
        assert c["layers"] == len(c["hops"]) and 1 <= c["layers"] <= 8, c["id"]
        assert c["person"] in ("ranked", "not_ranked", "protected")
        assert all(set(h) == {"lo", "hi", "band"} for h in c["hops"])


@pytest.mark.parametrize("case", VECTOR_FILE["cases"], ids=lambda c: c["id"])
def test_the_ubo_rule_gives_the_expected_label_on_every_vector(case):
    assert chain_effective(case["hops"]) == case["eff"], "chain_effective port"
    assert label_of(case) == case["expected"]


def test_the_vectors_separate_the_conservative_rule_from_the_upper_bound_rule():
    """The rule is eff.lo >= 2501 (psc.ts). graph/logic.ts ubos() still uses eff.hi >= 2501; P2 aligns or removes it."""
    differs = [c["id"] for c in VECTOR_FILE["cases"]
               if c["person"] == "ranked" and (c["eff"][1] >= PSC_MIN) != (c["expected"] == "ubo") and c["layers"] > 1]
    assert differs, "the vectors must hold cases where lo and hi disagree"


# ---------------------------------------------------------------------------------------------- ui_text.json `analytics`

UI_TEXT = load_strict(C / "ui_text.json")


def test_the_analytics_text_section_has_the_arch_keys():
    a = UI_TEXT["analytics"]
    for key in ("scope", "run_on_relate", "statements", "signals", "similar_note", "signals_note", "data_notice_snapshot", "privacy",
                "states", "insights", "company", "relate"):
        assert key in a, key
    assert set(a["scope"]) == {"demo"}
    assert set(a["privacy"]) >= {"replay_only", "hosted", "byok", "voice"}


def test_the_run_on_relate_copy_is_complete_and_has_no_details_toggle():
    r = UI_TEXT["analytics"]["run_on_relate"]
    assert set(r["capability"]) == set(CAPABILITIES)
    assert all(set(v) == {"label", "line"} for v in r["capability"].values())
    for key in ("name", "state", "state_sr", "recorded", "live_tab", "live_local", "not_run_too_slow", "not_built", "facts_recorded",
                "facts_not_run", "facts_not_built", "rows", "copy", "matches_checked", "shaping", "also_read", "how_title"):
        assert key in r, key
    text = json.dumps(r).lower()
    for word in ("details", "show cypher", "hide cypher", "expand", "collapse"):
        assert word not in text, word  # Orbit PAGES-UX Q1: the full Cypher is always visible, there is no toggle
    for k in ("recorded", "not_run_too_slow", "not_built", "facts_recorded", "facts_not_run", "facts_not_built"):
        assert "tab" not in r[k].lower() and "live" not in r[k].lower(), k  # "in your tab" and "live" belong to the live state only
    assert "{relate}" in r["recorded"] and "{rows}" in r["recorded"] and "{ms}" in r["recorded"]
    assert "when this snapshot was built" in r["recorded"].lower()
    assert r["how_title"] == "How Relate got this"  # P2U-SPACE: the footnote under the data, one fixed heading


def test_every_statement_code_has_words_and_the_none_filed_and_other_lines():
    s = UI_TEXT["analytics"]["statements"]
    assert set(s) == set(st.ACCEPTED) | {"other", "none_filed"}
    assert all(isinstance(v, str) and v for v in s.values())


def test_every_signal_code_has_a_neutral_line():
    sig = UI_TEXT["analytics"]["signals"]
    assert list(sig) == SIGNAL_CODES
    assert not re.search(r"officer|duplicate|fraud|suspicious|launder|criminal|risk|score", json.dumps(sig), re.I)


def test_the_snapshot_notice_uses_fictional_copy_without_live_source_fills():
    n = UI_TEXT["analytics"]["data_notice_snapshot"]
    assert n == UI_TEXT["data_label"]["long"] and "invented" in n.lower()
    assert not any(token in n for token in ("{psc_date}", "{companies_date}", "{companies_n}", "UK register"))
    assert "VEIL" not in json.dumps(UI_TEXT["analytics"])


# ---------------------------------------------------------------------------------------------- PAGES-P0 fix1 (review FIX)

A_TEXT = UI_TEXT["analytics"]


def _pairs(node, path=""):
    """Every (dotted path, string) under a node. Lists use the index."""
    if isinstance(node, str):
        yield path, node
    elif isinstance(node, dict):
        for k, v in node.items():
            yield from _pairs(v, path + "." + k if path else k)
    elif isinstance(node, list):
        for i, v in enumerate(node):
            yield from _pairs(v, "%s.%d" % (path, i))


def test_the_snapshot_notice_is_the_orbit_o7_notice_in_short_sentences():
    n = A_TEXT["data_notice_snapshot"]
    assert n == UI_TEXT["data_label"]["long"] and "invented" in n.lower()
    assert not any(part in n.lower() for part in ("register filing", "cc0 1.0 v3.0", "companies_date", "private contact"))


def test_the_ubo_how_rule_note_and_shaping_all_name_direct_significant_influence():
    assert "significant influence" in A_TEXT["insights"]["ubo"]["how"]
    assert "significant influence" in A_TEXT["company"]["pscs"]["rule_note"].lower()
    shaping = " ".join(next(i for i in QUERIES["items"] if i["id"] == "ubo_paths")["shaping"])
    assert "significant influence" in shaping


def test_the_address_signal_never_guesses_the_scope():
    assert "{scope}" not in A_TEXT["signals"]["address_shared_20plus"]
    assert "{address_scope}" in A_TEXT["signals"]["address_shared_20plus"]
    assert set(A_TEXT["address_scope"]) == {"demo"}


def test_query_shaping_describes_only_the_invented_data():
    no_controller = next(item for item in QUERIES["items"] if item["id"] == "no_controller")
    holders = next(item for item in QUERIES["items"] if item["id"] == "holders")
    assert no_controller["shaping"] == ["Count companies by the statement value in this data, or by none."]
    assert holders["shaping"] == ["List each direct holder with its band from this data. People get the first-name-and-initial line."]


def test_no_psc_registered_does_not_deny_a_filed_statement():
    assert "statement" not in A_TEXT["signals"]["no_psc_registered"]
    assert A_TEXT["signals"]["no_psc_registered"] == "No controller is in this data for this company."


def test_the_voice_line_says_the_browser_sends_the_audio_away():
    v = A_TEXT["privacy"]["voice"]
    assert "audio" in v and "provider" in v and "only after you agree" in v


def test_the_not_run_sentence_does_not_point_at_a_position_on_the_page():
    s = A_TEXT["run_on_relate"]["not_run_too_slow"]
    assert "The result above" not in s and "The result on this card is the page's own walk of the same links." in s


def test_a_chip_that_caps_a_list_says_how_many_are_shown_not_the_cap():
    assert A_TEXT["insights"]["ubo"]["chip"] == "Top {shown} of {total}"
    assert A_TEXT["insights"]["groups"]["chip"] == "Top {shown} of {total}"


COUNT_FORMS = ["insights.ubo.layers", "insights.ubo.more", "insights.loops.chip", "insights.loops.row", "insights.offshore.chip",
               "insights.offshore.owners", "insights.offshore.chain", "insights.unidentified.chip", "insights.groups.cut_below",
               "company.owners.chip", "company.pscs.also_more"]


def _at(path):
    node = A_TEXT
    for k in path.split("."):
        node = node[k]
    return node


@pytest.mark.parametrize("path", COUNT_FORMS)
def test_each_counted_phrase_has_a_one_form_and_a_many_form(path):
    forms = _at(path)
    assert set(forms) == {"one", "many"}, path
    assert "{n}" not in forms["one"] and "1" in forms["one"], path  # the one form carries its own 1
    assert "{n}" in forms["many"], path


def test_the_cut_below_and_glance_wording_follows_the_review():
    g = A_TEXT["insights"]["groups"]["cut_below"]
    assert g["many"] == "{n} more companies they control are not in this snapshot"
    assert A_TEXT["insights"]["glance"]["people"] == "people linked as controllers, counted once per company"


def test_the_relate_page_copy_makes_no_claim_the_build_does_not_back():
    r = A_TEXT["relate"]
    assert r["lede"] == ("Every company, person and control link of this snapshot is in one Relate graph store. When this snapshot was "
                         "built, Relate ran the queries behind the chains, loops and rankings. The build recorded the result count "
                         "and time of each run.")
    assert r["steps"][0]["line"] == "from the source files, frozen with a manifest"
    assert r["take"]["open_steps"][0] == "Install the Relate CLI {relate}."
    assert r["take"]["open_steps"][2] == "Paste the Cypher and its parameters from any card. You should get the same rows."
    assert "command line" not in r["why"]["cards"][2]["body"]
    # R2 W5b fix1 (Orbit): the "later" card says only what is true at merge, with no promise of "Live"
    assert r["where"]["later"]["title"] == "The graph and the AI in your tab"
    # WOA-WORDING reconcile: the two ways to explore are named Trace and Ask, and the card keeps "once it has started" (R2 recheck N-b)
    assert r["where"]["later"]["body"] == ("On Explore, Trace's answers already run on Relate in your tab once it has started. The graph and "
                                           "Ask's answers do not run on it there yet.")


def test_the_analytics_copy_makes_no_relate_claim_the_code_does_not_back():
    """DOCS-OVERCLAIM (row 21): the snapshot build loads a writable in-memory store (Store.from_snapshot_memory), counts take two
    statements, a lookup is by company id or a not-exists check (no plan evidence for 'no scan'), and the pages that would show the
    runs are not mounted, so no copy says a page draws or shows them."""
    text = json.dumps(A_TEXT)
    for gone in ("no scan of the graph", "in one pass", "opened read-only by every reader", "Each card shows that run", "draws the results",
                 "This page shows what it ran", "The page draws the recorded results", "Index lookup", "opens the store read-only",
                 "hold the same data", "Each of those cards shows its own run"):
        assert gone not in text, gone
    r = A_TEXT["relate"]
    assert r["steps"][1]["line"] == "Relate {relate} on the build machine, in writable memory"
    assert "writable in-memory store" in r["where"]["build"]["body"]
    assert "read-only" not in r["where"]["build"]["body"]
    assert "Explore runs its fixed queries in a separate browser store" in r["why"]["cards"][2]["body"]
    assert "read-only when the browser can cache it" in r["features"]["sentence"]["store"]
    assert "leaves out" in r["features"]["sentence"]["store"]
    caps = A_TEXT["run_on_relate"]["capability"]
    assert caps["index_lookup"]["label"] == "Company lookup"
    assert caps["aggregation"]["line"] == "Counts nodes by label and links by type, with two queries."


def test_the_docs_make_no_claim_for_the_mcp_server_the_catalogue_or_the_python_guard():
    """DOCS-OVERCLAIM (row 21): cmd_mcp and cmd_tool are stubs, cypher/tools holds no file, and the Python store runs no guard of its own."""
    readme = (REPO / "README.md").read_text(encoding="utf-8")
    store = (REPO / "docs" / "STORE.md").read_text(encoding="utf-8")
    assert "docs/MCP.md" not in readme and "The MCP server is planned. The CLI command is a stub." in readme
    for dead in ("docs/AGENT.md", "docs/DOORS.md", "docs/KEYS.md", "docs/TRY-ASKING.md"):
        assert dead not in readme, dead  # the four files do not exist; a link to one is a dead link
    assert "MCP" not in store
    for gone in ("killable child process", "the hybrid query fuses by rank", "One named query per file (S2a)", "(owners_of `top_parents`)"):
        assert gone not in store, gone
    assert "This version ships no catalogue." in store


def test_no_engine_version_is_baked_into_the_copy():
    baked = [p for p, s in _pairs(A_TEXT) if re.search(r"\b\d+\.\d+\.\d+\b", s)]
    assert baked == []


def test_the_dossier_words_follow_the_review():
    c = A_TEXT["company"]["pscs"]
    assert c["labels"]["connected"] == "Registered, not a beneficial owner by our rule"
    assert c["columns"]["also"] == "Also controls, in this data"
    assert A_TEXT["signals"]["psc_statement"] == "Statement in this data: {statement}."
    assert A_TEXT["signals"]["controller_unnamed"] == "An owner appears without a name in this data."
    assert A_TEXT["statements"]["psc-exists-but-not-identified"] == "The company believes someone has control but has not identified them"
    assert "believes" in A_TEXT["statements"]["psc-exists-but-not-identified-partnership"]
    shaping = next(i for i in QUERIES["items"] if i["id"] == "ubo_paths")["shaping"]
    assert shaping[2] == "Treat each person's entries across companies as one person. Leave out protected people and people who are not ranked."


def test_every_address_bucket_has_words_and_none_prints_one_companies():
    words = A_TEXT["company"]["glance"]["office_shared"]
    assert set(words) == {"1", "2-4", "5-19", "20+"}
    assert "{band}" not in json.dumps(words)


def test_status_and_category_codes_have_words_and_a_fallback():
    for key in ("company_status", "company_category"):
        words = A_TEXT[key]
        assert "other" in words and all(v and "-" not in v for v in words.values()), key
    for code in ("active", "dissolved", "liquidation"):
        assert code in A_TEXT["company_status"]
    for code in ("private-limited-company", "plc", "llp", "private-unlimited"):
        assert code in A_TEXT["company_category"]


def test_the_loop_cap_is_stated_not_hidden():
    loops = A_TEXT["insights"]["loops"]
    assert "{shown}" in loops["cut"] and "{total}" in loops["cut"] and "{shown}" in loops["chip_cut"]
    shaping = " ".join(next(i for i in QUERIES["items"] if i["id"] == "cycles_all")["shaping"])
    assert "200" in shaping


def test_each_feature_capability_is_one_a_listed_query_has():
    cap = {i["id"]: i["capability"] for i in QUERIES["items"]}
    for f in FEATURES["items"]:
        if f["queries"]:
            assert f["capability"] in {cap[q] for q in f["queries"]}, f["id"]


def _runs_example():
    return load_strict(EXAMPLES / "runs.json")


def test_runs_params_must_be_whole_numbers_or_text_and_exist_for_path_and_search():
    good = _runs_example()
    assert reference_problems("runs", good) == []
    nested = copy.deepcopy(good)
    nested["dataset_params"]["path"]["a"] = {"x": 1}
    assert not validator("runs").is_valid(nested)
    missing = copy.deepcopy(good)
    del missing["dataset_params"]["search"]
    assert reference_problems("runs", missing) != []
    none = copy.deepcopy(good)
    del none["dataset_params"]
    assert reference_problems("runs", none) != []


def test_a_block_total_covers_its_items_and_ranks_run_from_one():
    good = load_strict(EXAMPLES / "insights.json")
    assert reference_problems("insights", good) == []
    for fn in (lambda d: d["blocks"]["unidentified"].update(total=1),
               lambda d: d["blocks"]["ubo_ranking"]["items"][0].update(items_total=1),
               lambda d: d["blocks"]["ubo_ranking"]["items"][0].update(rank=3)):
        bad = copy.deepcopy(good)
        fn(bad)
        assert reference_problems("insights", bad) != []
