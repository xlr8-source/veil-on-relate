"""S2u0: the UI payload contract (design note 17.4.2), its text file and its worked examples.

Lane 3 builds against these files from day one, so they are checked hard: every example validates, a float
fails (even 2.0), the payload is closed (no extra keys), ids carry the 4.1 prefixes, caps hold, and every id in
a component is listed in that component's refs. People are always shown as first name plus last-name initial.
"""
import json
import re
from pathlib import Path

import pytest
from jsonschema import Draft202012Validator, validators

REPO = Path(__file__).resolve().parent.parent
C = REPO / "contracts"
EXAMPLES = C / "examples" / "ui"
KIND_FILES = ["chain_card", "band_chart", "table", "mini_graph", "cypher_block", "answer", "notice", "agent_run"]
KINDS = ["chain_card", "band_chart", "table", "mini_graph", "cypher_block", "answer", "notice"]
ID_RE = re.compile(r"^[cepmro]:[A-Za-z0-9]{1,32}$")
NODE_ID_RE = re.compile(r"^[cep]:[A-Za-z0-9]{1,32}$")
EDGE_ID_RE = re.compile(r"^[rom]:[A-Za-z0-9]{1,32}$")


def _no_float(text):
    raise ValueError("float in contract data: " + text)


def load_strict(path):
    """json.load that refuses any float, even 2.0 (the float rule: ints and strings only)."""
    return json.loads(Path(path).read_text(encoding="utf-8"), parse_float=_no_float)


def _is_int(checker, inst):
    return isinstance(inst, int) and not isinstance(inst, bool)


Strict = validators.extend(Draft202012Validator, type_checker=Draft202012Validator.TYPE_CHECKER.redefine("integer", _is_int))

SCHEMA = load_strict(C / "ui_payload.schema.json")
V = Strict(SCHEMA)


def example(name):
    return load_strict(EXAMPLES / (name + ".json"))


def all_examples():
    return sorted(EXAMPLES.glob("*.json"))


def walk(node):
    """Yield every value in a JSON tree."""
    yield node
    if isinstance(node, dict):
        for v in node.values():
            yield from walk(v)
    elif isinstance(node, list):
        for v in node:
            yield from walk(v)


def strings(node):
    return [x for x in walk(node) if isinstance(x, str)]


def components(name, kind=None):
    comps = example(name)["components"]
    return [c for c in comps if kind is None or c["kind"] == kind]


# ---------------------------------------------------------------------------------------------- the schema file


def test_schema_is_valid_draft_2020_12_and_has_no_float_type():
    Draft202012Validator.check_schema(SCHEMA)
    assert SCHEMA["$schema"] == "https://json-schema.org/draft/2020-12/schema"
    assert not [x for x in walk(SCHEMA) if x == "number"], "the contract has integers and strings only"


def test_schema_has_one_def_per_component_kind_and_the_shared_shapes():
    defs = SCHEMA["$defs"]
    for name in ["NodeChip", "EdgeChip", "BandValue", "Action", "Refs", "Component", "NodeId", "EdgeId", "JsonValue"]:
        assert name in defs, name
    kinds = set()
    for branch in defs["Component"]["oneOf"]:
        target = defs[branch["$ref"].split("/")[-1]]
        kinds.add(target["properties"]["kind"]["const"])
    assert kinds == set(KINDS)


def test_every_required_example_file_exists():
    for name in KIND_FILES:
        assert (EXAMPLES / (name + ".json")).is_file(), name


# ---------------------------------------------------------------------------------------------- examples


@pytest.mark.parametrize("path", all_examples(), ids=lambda p: p.name)
def test_every_example_validates(path):
    V.validate(load_strict(path))


def test_each_kind_file_holds_its_kind():
    for name in KINDS:
        assert components(name, name), "%s.json holds no %s component" % (name, name)
    kinds = {c["kind"] for c in components("agent_run")}
    assert {"chain_card", "answer", "cypher_block"} <= kinds


def test_examples_cover_every_kind_and_variant():
    seen = set()
    for p in all_examples():
        for c in load_strict(p)["components"]:
            seen.add((c["kind"], c.get("variant") or c.get("mode") or c.get("layout")))
    want = {("chain_card", v) for v in ["owners", "path", "outside_uk"]}
    want |= {("band_chart", v) for v in ["band", "count"]}
    want |= {("table", v) for v in ["ranked", "list", "facts", "signals", "rows"]}
    want |= {("mini_graph", v) for v in ["tree", "force", "columns", "loop"]}
    want |= {("cypher_block", None), ("answer", None)}
    want |= {("notice", None)}
    assert want <= seen, sorted(want - seen, key=str)


def test_examples_cover_all_three_notice_levels_and_all_three_verdicts_and_all_four_actions():
    levels, verdicts, actions = set(), set(), set()
    for p in all_examples():
        for x in walk(load_strict(p)):
            if isinstance(x, dict) and x.get("kind") == "notice":
                levels.add(x["level"])
            if isinstance(x, dict) and "verdict" in x:
                verdicts.add(x["verdict"])
            if isinstance(x, dict) and set(x) >= {"do"} and x["do"] in {"zoom", "highlight", "run", "copy"}:
                actions.add(x["do"])
    assert levels == {"info", "refused", "error"}
    assert verdicts == {"supported", "unsupported", "invalid"}
    assert actions == {"zoom", "highlight", "run", "copy"}


def test_example_with_a_float_fails():
    doc = example("band_chart")
    doc["components"][0]["scale_max"] = 10000.5
    assert not V.is_valid(doc)
    doc2 = example("band_chart")  # a whole-valued float is still a float: the strict check refuses it
    doc2["components"][0]["bars"][0]["lo"] = 2501.0
    assert not V.is_valid(doc2)


def test_example_file_with_a_float_in_free_data_fails_to_load(tmp_path):
    text = (EXAMPLES / "cypher_block.json").read_text(encoding="utf-8")
    assert '"count": 1' in text
    bad = tmp_path / "bad.json"
    bad.write_text(text.replace('"count": 1', '"count": 1.0', 1), encoding="utf-8")
    with pytest.raises(ValueError, match="float"):
        load_strict(bad)


def test_float_inside_cypher_params_or_command_is_refused_by_the_schema():
    doc = example("cypher_block")
    q = next(c for c in doc["components"] if c["kind"] == "cypher_block")["queries"][0]
    q["params"]["limit"] = 2.5
    assert not V.is_valid(doc)
    doc = example("table")
    rows = next(c for c in doc["components"] if c["kind"] == "table" and c["rows"])["rows"]
    rows[0]["on_click"] = {"do": "run", "command": {"op": "focus", "depth": 1.5}}
    assert not V.is_valid(doc)


def test_no_example_holds_a_float_anywhere():
    for p in all_examples():
        assert not [x for x in walk(load_strict(p)) if isinstance(x, float)]


# ---------------------------------------------------------------------------------------------- shape rules


def test_payload_is_closed_and_needs_every_top_level_key():
    for key in ["format", "source", "caption", "components", "sync", "mascot"]:
        doc = example("notice")
        del doc[key]
        assert not V.is_valid(doc), key
    doc = example("notice")
    doc["extra"] = 1
    assert not V.is_valid(doc)
    doc = example("notice")
    doc["format"] = "ubograph-ui/2"
    assert not V.is_valid(doc)


def test_component_is_closed_and_kind_is_one_of_the_seven():
    doc = example("notice")
    doc["components"][0]["unknown"] = "x"
    assert not V.is_valid(doc)
    doc = example("notice")
    doc["components"][0]["kind"] = "pie_chart"
    assert not V.is_valid(doc)
    doc = example("notice")
    del doc["components"][0]["refs"]
    assert not V.is_valid(doc)
    doc = example("notice")
    doc["components"][0]["key"] = "x0"
    assert not V.is_valid(doc)


def test_at_most_eight_components():
    doc = example("notice")
    one = doc["components"][0]
    doc["components"] = [dict(one, key="c%d" % i) for i in range(8)]
    assert V.is_valid(doc)
    doc["components"].append(dict(one, key="c8"))
    assert not V.is_valid(doc)


def test_ids_carry_the_prefixes_of_section_4_1():
    doc = example("chain_card")
    card = doc["components"][0]
    card["hops"][0]["node"]["id"] = "x:ZZ1"
    assert not V.is_valid(doc)
    doc = example("chain_card")
    doc["components"][0]["hops"][0]["edge"]["id"] = "c:ZZ000501"  # a node id where an edge id belongs
    assert not V.is_valid(doc)
    doc = example("chain_card")
    doc["components"][0]["refs"]["nodes"].append("c:" + "A" * 40)
    assert not V.is_valid(doc)
    doc = example("agent_run")
    doc["sync"]["focus"] = "r:501"  # focus is a node
    assert not V.is_valid(doc)


def test_band_values_are_integers_in_basis_points():
    doc = example("chain_card")
    doc["components"][0]["effective"]["hi"] = 10001
    assert not V.is_valid(doc)
    doc = example("chain_card")
    doc["components"][0]["effective"]["lo"] = -1
    assert not V.is_valid(doc)
    doc = example("chain_card")
    doc["components"][0]["hops"][0]["edge"]["lo"] = "7500"
    assert not V.is_valid(doc)


def test_action_has_exactly_four_forms():
    action = {"$ref": "#/$defs/Action", "$defs": SCHEMA["$defs"]}
    av = Strict(action)
    assert av.is_valid({"do": "zoom", "node": "c:ZZ000501"})
    assert av.is_valid({"do": "highlight", "nodes": ["c:ZZ000501"], "edges": ["r:501"]})
    assert av.is_valid({"do": "run", "command": {"op": "focus", "node": {"id": "c:ZZ000501"}}})
    assert av.is_valid({"do": "copy", "text": "MATCH (c:Company) RETURN c LIMIT 1"})
    assert not av.is_valid({"do": "open", "url": "https://example.invalid"})
    assert not av.is_valid({"do": "zoom", "node": "r:501"})
    assert not av.is_valid({"do": "zoom", "node": "c:ZZ000501", "extra": 1})
    assert not av.is_valid({"do": "run", "command": {"node": {"id": "c:ZZ000501"}}}), "run.command needs an op"
    assert not av.is_valid({"do": "run", "command": "focus c:ZZ000501"})
    assert not av.is_valid({"do": "copy"})


def test_run_command_is_an_object_with_op_until_s2u_tightens_it():
    d = SCHEMA["$defs"]
    run = next(b for b in d["Action"]["oneOf"] if b["properties"]["do"]["const"] == "run")
    cmd = d[run["properties"]["command"]["$ref"].split("/")[-1]] if "$ref" in run["properties"]["command"] else run["properties"]["command"]
    assert cmd["type"] == "object" and "op" in cmd["required"]


def test_mini_graph_caps_are_60_nodes_and_120_edges():
    doc = example("mini_graph")
    g = doc["components"][0]
    node = g["nodes"][0]
    edge = g["edges"][0]
    g["nodes"] = [dict(node, id="c:N%d" % i) for i in range(60)]
    g["edges"] = [dict(edge, id="r:E%d" % i) for i in range(120)]
    assert V.is_valid(doc)
    g["nodes"].append(dict(node, id="c:N60"))
    assert not V.is_valid(doc)
    g["nodes"].pop()
    g["edges"].append(dict(edge, id="r:E120"))
    assert not V.is_valid(doc)


def test_mini_graph_groups_are_id_and_member_list_pairs():
    doc = example("mini_graph")
    g = next(c for c in doc["components"] if c["layout"] == "tree")
    g["groups"] = [["c:ZZ000501", ["c:ZZ000502"]]]
    assert V.is_valid(doc)
    g["groups"] = [["c:ZZ000501", "c:ZZ000502"]]
    assert not V.is_valid(doc)
    g["groups"] = [["c:ZZ000501", ["c:ZZ000502"], "extra"]]
    assert not V.is_valid(doc)


def test_cypher_block_origin_and_none_reason_are_closed_sets():
    doc = example("cypher_block")
    blk = next(c for c in doc["components"] if c["kind"] == "cypher_block" and c["queries"])
    blk["queries"][0]["origin"] = "magic"
    assert not V.is_valid(doc)
    doc = example("cypher_block")
    blk = next(c for c in doc["components"] if c["kind"] == "cypher_block")
    blk["none_reason"] = "magic"  # null, restored_view and no_rows only (owner G1 pick 7 added no_rows)
    assert not V.is_valid(doc)


def test_none_reason_no_rows_validates():
    doc = example("cypher_block_no_rows")
    assert V.is_valid(doc)
    blk = doc["components"][0]
    assert blk["none_reason"] == "no_rows"
    blk["none_reason"] = "restored_view"
    assert not V.is_valid(doc)  # a restored view ran no query: the schema pairs it with queries []
    blk["queries"], blk["copy_text"] = [], ""
    assert V.is_valid(doc)


def test_answer_claim_verdicts_are_closed():
    doc = example("answer")
    claim = components("answer", "answer")[0]["claims"][0]
    assert claim["verdict"] in {"supported", "unsupported", "invalid"}
    doc["components"][next(i for i, c in enumerate(doc["components"]) if c["kind"] == "answer")]["claims"][0]["verdict"] = "maybe"
    assert not V.is_valid(doc)


def test_notice_level_is_closed():
    doc = example("notice")
    doc["components"][0]["level"] = "warning"
    assert not V.is_valid(doc)


def test_mascot_field_is_null_or_one_gesture_at_a_node():
    doc = example("agent_run")
    assert doc["mascot"] == {"event": "gesture", "target": doc["mascot"]["target"]}
    assert NODE_ID_RE.match(doc["mascot"]["target"])
    doc["mascot"]["event"] = "wave"
    assert not V.is_valid(doc)
    doc = example("agent_run")
    doc["mascot"] = None
    assert V.is_valid(doc)
    doc["mascot"] = {"event": "gesture", "target": "r:501"}
    assert not V.is_valid(doc)


def test_source_digests_are_sha256_hex():
    doc = example("agent_run")
    assert doc["source"]["digests"], "the full run names the digests it came from"
    doc["source"]["digests"] = ["sample-0"]
    assert not V.is_valid(doc)


# ---------------------------------------------------------------------------------------------- consistency inside examples


@pytest.mark.parametrize("path", all_examples(), ids=lambda p: p.name)
def test_keys_run_c0_upwards_in_order(path):
    comps = load_strict(path)["components"]
    assert [c["key"] for c in comps] == ["c%d" % i for i in range(len(comps))]


@pytest.mark.parametrize("path", all_examples(), ids=lambda p: p.name)
def test_every_id_in_a_component_is_in_that_components_refs(path):
    """17.4.3: every id in refs, rows, hops, bars and actions must be in the source evidence. For the examples,
    the closest local rule: every id a component mentions is listed in its own refs (cypher_block excepted: its
    params carry ids but it has no refs)."""
    for comp in load_strict(path)["components"]:
        if comp["kind"] == "cypher_block":
            assert comp["refs"] == {"nodes": [], "edges": []}
            continue
        refs = comp["refs"]
        listed = set(refs["nodes"]) | set(refs["edges"])
        body = {k: v for k, v in comp.items() if k != "refs"}
        mentioned = {s for s in strings(body) if ID_RE.match(s)}
        assert mentioned <= listed, (path.name, comp["key"], sorted(mentioned - listed))
        assert all(NODE_ID_RE.match(i) for i in refs["nodes"])
        assert all(EDGE_ID_RE.match(i) for i in refs["edges"])


@pytest.mark.parametrize("path", all_examples(), ids=lambda p: p.name)
def test_sync_and_mascot_ids_come_from_the_components(path):
    doc = load_strict(path)
    nodes, edges = set(), set()
    for comp in doc["components"]:
        nodes |= set(comp["refs"]["nodes"])
        edges |= set(comp["refs"]["edges"])
    s = doc["sync"]
    assert set(s["highlight"]["nodes"]) <= nodes
    assert set(s["highlight"]["edges"]) <= edges
    assert set(s["glow"]) <= nodes
    assert s["focus"] is None or s["focus"] in nodes
    if doc["mascot"]:
        assert doc["mascot"]["target"] in nodes


def test_edge_destinations_match_the_link_type():
    """Company officers and owners can appear in the UI, including owners of entities."""
    for p in all_examples():
        for x in walk(load_strict(p)):
            if isinstance(x, dict) and x.get("type") in {"CONTROLS", "OFFICER_OF"} and "dst" in x:
                prefixes = ("c:", "e:") if x["type"] == "CONTROLS" else ("c:",)
                assert x["dst"].startswith(prefixes), (p.name, x["id"], x["dst"])


def test_edge_chip_dst_schema_allows_entities_as_holdings_and_refuses_persons():
    doc = example("chain_card")
    edge = doc["components"][0]["hops"][0]["edge"]
    assert V.is_valid(doc)
    edge["dst"] = "e:E501"
    assert V.is_valid(doc)
    edge["type"] = "OFFICER_OF"
    assert not V.is_valid(doc)
    edge["type"] = "CONTROLS"
    edge["dst"] = "p:P501"
    assert not V.is_valid(doc)


def test_mini_graph_refs_are_exactly_its_chips():
    for p in all_examples():
        for comp in load_strict(p)["components"]:
            if comp["kind"] == "mini_graph":
                assert set(comp["refs"]["nodes"]) == {n["id"] for n in comp["nodes"]}
                assert set(comp["refs"]["edges"]) == {e["id"] for e in comp["edges"]}
                ends = {e["src"] for e in comp["edges"]} | {e["dst"] for e in comp["edges"]}
                assert ends <= {n["id"] for n in comp["nodes"]}


def _pass(r):
    """DN 17.1.3: a majority range (lo >= 5001) passes control up the chain as a full hold."""
    return [10000 if r[0] >= 5001 else r[0], 10000 if r[1] >= 5001 else r[1]]


def effective_from_links(links):
    """DN 17.1.3 along one chain: eff(top) = [10000, 10000]; each next company gets
    lo = pass_lo * link_lo // 10000 and hi = ceil(pass_hi * link_hi / 10000)."""
    eff = [10000, 10000]
    for lo, hi in links:
        p = _pass(eff)
        eff = [p[0] * lo // 10000, (p[1] * hi + 9999) // 10000]
    return eff


def test_effective_helper_follows_the_17_1_3_rule():
    assert effective_from_links([(5001, 7499), (5001, 7499)]) == [5001, 7499]  # majority hops pass control up
    assert effective_from_links([(5001, 7499), (2501, 5000)]) == [2501, 5000]
    assert effective_from_links([(2501, 5000), (2501, 5000)]) == [625, 2500]  # minority hops multiply
    assert effective_from_links([(5001, 7499)]) == [5001, 7499]


def test_every_owners_chain_effective_range_follows_17_1_3():
    seen = 0
    for p in all_examples():
        for comp in load_strict(p)["components"]:
            if comp["kind"] == "chain_card" and comp["variant"] == "owners":
                seen += 1
                links = [(h["edge"]["lo"], h["edge"]["hi"]) for h in comp["hops"] if h["edge"]]
                lo, hi = effective_from_links(links)
                assert (comp["effective"]["lo"], comp["effective"]["hi"]) == (lo, hi), (p.name, comp["effective"])
    assert seen >= 2  # chain_card.json and agent_run.json


def test_chain_cards_run_top_first_and_end_with_no_edge():
    for p in all_examples():
        for comp in load_strict(p)["components"]:
            if comp["kind"] == "chain_card":
                hops = comp["hops"]
                assert hops[-1]["edge"] is None
                assert all(h["edge"] is not None for h in hops[:-1])
                for a, b in zip(hops, hops[1:]):
                    assert a["edge"]["src"] == a["node"]["id"] and a["edge"]["dst"] == b["node"]["id"]
                assert comp["layers"] == len(hops) - 1


def test_cypher_block_copy_text_holds_every_query_and_params_cut_names_a_key():
    for p in all_examples():
        for comp in load_strict(p)["components"]:
            if comp["kind"] != "cypher_block":
                continue
            for q in comp["queries"]:
                assert q["text"] in comp["copy_text"]
                assert q["count"] >= 1
                for cut in q["params_cut"]:
                    assert cut["key"] in q["params"] and cut["total"] > len(q["params"][cut["key"]])
            if comp["none_reason"] == "restored_view":
                assert comp["queries"] == [] and comp["copy_text"] == ""
            if comp["none_reason"] is None:
                assert comp["queries"] and comp["copy_text"]


def test_restored_view_example_exists():
    reasons = [c["none_reason"] for p in all_examples() for c in load_strict(p)["components"] if c["kind"] == "cypher_block"]
    assert "restored_view" in reasons and "no_rows" in reasons and None in reasons


def test_no_rows_comes_with_a_query_and_restored_view_with_none():
    for p in all_examples():
        for c in load_strict(p)["components"]:
            if c["kind"] != "cypher_block":
                continue
            if c["none_reason"] == "no_rows":
                assert len(c["queries"]) >= 1 and all(q["count"] >= 1 for q in c["queries"])
                assert all(q["text"] in c["copy_text"] for q in c["queries"])
            if c["none_reason"] == "restored_view":
                assert c["queries"] == [] and c["copy_text"] == ""


def _block_with(reason, queries):
    doc = example("cypher_block_no_rows")
    blk = doc["components"][0]
    blk["none_reason"] = reason
    blk["queries"] = queries
    return doc


def test_schema_pairs_none_reason_with_queries():
    """The rule lives in the schema, so a Python or TS payload builder is held to it, not only the examples."""
    one = example("cypher_block_no_rows")["components"][0]["queries"]
    assert V.is_valid(_block_with("no_rows", one))
    assert not V.is_valid(_block_with("no_rows", []))
    assert V.is_valid(_block_with("restored_view", []))
    assert not V.is_valid(_block_with("restored_view", one))
    two = one + one
    two[1] = dict(two[1], count=2)
    assert V.is_valid(_block_with("no_rows", two))


def test_no_rows_example_uses_the_ui_text_notice():
    doc = example("cypher_block_no_rows")
    assert UI_TEXT["cypher"]["none_no_rows"] == "The query ran and found nothing."
    assert doc["caption"] == UI_TEXT["cypher"]["none_no_rows"]


# ---------------------------------------------------------------------------------------------- owner data rules in examples


# DN 17.1.5: a ranked person reads "<display> of <company name>"; elsewhere just "<display>".
PERSON_DISPLAY = re.compile(r"^[^\W\d_]+(?:[-'\u2019][^\W\d_]+)* [^\W\d_]\.( of \S.*)?$")
BIRTH_KEY = re.compile(r"birth|dob|born|date_of|(?<![a-z])age(?![a-z])", re.I)


@pytest.mark.parametrize("path", all_examples(), ids=lambda p: p.name)
def test_people_are_first_name_and_initial_and_no_birth_field(path):
    doc = load_strict(path)
    people = [x for x in walk(doc) if isinstance(x, dict) and x.get("label") == "Person" and "text" in x]
    for chip in people:
        assert PERSON_DISPLAY.match(chip["text"]), chip["text"]
    for x in walk(doc):
        if isinstance(x, dict):
            for k in x:
                assert not BIRTH_KEY.search(k), (path.name, k)


def test_birth_key_pattern_does_not_match_age_inside_other_words():
    for ok in ("page", "image", "stage", "percentage", "message"):
        assert not BIRTH_KEY.search(ok), ok
    for bad in ("age", "birth_year", "dob", "date_of_birth", "born", "age_band"):
        assert BIRTH_KEY.search(bad), bad


def test_person_display_pattern_takes_the_company_suffix():
    assert PERSON_DISPLAY.match("Jane D.")
    assert PERSON_DISPLAY.match("Jane D. of Brindle Mill Foods Ltd")
    assert PERSON_DISPLAY.match("Mary-Jane D. of Brindle Mill Foods Ltd")
    assert not PERSON_DISPLAY.match("Jane Doe")
    assert not PERSON_DISPLAY.match("Jane D. of ")


def test_ranked_person_rows_show_the_jane_d_display():
    """DN 17.1.5: two Person A rows on different companies never look like one person. Every ranked person row shows the
    "Jane D." display (PERSON_DISPLAY: first name, one initial, never a full surname). The "of <company>" suffix is not
    required, so a future reach row (one person matched by a UK register key across companies) can fit."""
    seen = 0
    for p in all_examples():
        for comp in load_strict(p)["components"]:
            if comp["kind"] == "table" and comp["variant"] == "ranked":
                for row in comp["rows"]:
                    chip = row["cells"]["who"]
                    if chip["label"] == "Person":
                        seen += 1
                        assert PERSON_DISPLAY.match(chip["text"]), (p.name, chip["text"])
    assert seen >= 2


def test_examples_show_at_least_one_person_with_nationality_and_residence():
    found = [x["sub"] for p in all_examples() for x in walk(load_strict(p))
             if isinstance(x, dict) and x.get("label") == "Person" and x.get("sub")]
    assert any("lives in" in s for s in found), found


def test_examples_have_no_email_path_or_key_shape():
    bad = re.compile(r"@[A-Za-z0-9-]+\.[A-Za-z]|/home/|/mnt/|[A-Za-z]:\\|sk-[A-Za-z0-9]{8}")
    for p in all_examples():
        text = p.read_text(encoding="utf-8")
        assert not bad.search(text), p.name


BANNED = re.compile(r"red flags?|tax haven|\bshell\b|suspicious|\bbuy\b|\bprice\b|pricing|waitlist", re.I)


@pytest.mark.parametrize("path", all_examples(), ids=lambda p: p.name)
def test_visible_example_text_follows_the_wording_rules(path):
    doc = load_strict(path)
    visible = []
    for comp in doc["components"]:
        if comp["kind"] == "cypher_block":
            visible += comp["shaping"]
            continue
        visible += strings(comp)
    visible += strings(doc["caption"]) if doc["caption"] else []
    for s in visible:
        if ID_RE.match(s):
            continue
        assert "\u2014" not in s and "!" not in s, s
        assert not BANNED.search(s), s


# ---------------------------------------------------------------------------------------------- ui_text.json

UI_TEXT = load_strict(C / "ui_text.json")


def leaves(node, path=()):
    if isinstance(node, dict):
        for k, v in node.items():
            yield from leaves(v, path + (k,))
    elif isinstance(node, list):
        for i, v in enumerate(node):
            yield from leaves(v, path + (i,))
    else:
        yield path, node


def test_ui_text_leaves_are_strings_or_ints_never_floats():
    assert UI_TEXT["format"] == "ubograph-ui-text/1"
    for path, v in leaves(UI_TEXT):
        assert isinstance(v, (str, int)) and not isinstance(v, bool), path


# Orbit ruling (S1r-fix2): the threshold notice is exactly two sentences, 19 and 17 words. No sentence in ui_text is over 20 words, and
# there is no exemption. The string lives in contracts/ui_text.json (reach_threshold_notice, and inside data_notice).
THRESHOLD_SENTENCES = (
    "Fictional people linked to over 100 companies appear on each company.",
    "They stand for formation or nominee services, not beneficial owners.",
)
THRESHOLD_SENTENCE = " ".join(THRESHOLD_SENTENCES)


def test_the_threshold_notice_is_two_short_sentences():
    assert UI_TEXT["reach_threshold_notice"] == THRESHOLD_SENTENCE
    assert all(len(s.split()) <= 20 for s in THRESHOLD_SENTENCES)
    assert [s for s in re.split(r"(?<=[.?;])\s+", UI_TEXT["reach_threshold_notice"])] == list(THRESHOLD_SENTENCES)


def test_no_sentence_in_ui_text_is_over_20_words():
    required_long = UI_TEXT["data_label"]["long"]
    long = [s for path, v in leaves(UI_TEXT) if isinstance(v, str) and path[-1] != "corrections_link" and v != required_long
            for s in re.split(r"(?<=[.?;])\s+", v) if len(s.split()) > 20]
    assert long == []


def test_ui_text_wording_rules():
    for path, v in leaves(UI_TEXT):
        if not isinstance(v, str) or path == ("format",) or path[-1] == "corrections_link" or v == UI_TEXT["data_label"]["long"]:
            continue
        assert "\u2014" not in v and "!" not in v, (path, v)
        assert not BANNED.search(v), (path, v)
        for sentence in re.split(r"(?<=[.?;])\s+", v):
            assert len(sentence.split()) <= 20, (path, sentence)


def test_ui_text_names_no_product():
    from ubograph import config

    text = (C / "ui_text.json").read_text(encoding="utf-8").lower()
    assert config.PRODUCT_NAME.lower() not in text


def test_data_notice_is_the_owners_wording():
    assert UI_TEXT["data_notice"] == UI_TEXT["data_label"]["long"]


def test_corrections_line_is_the_private_report_wording():
    assert UI_TEXT["corrections_line"] == "If a name here matches a real company or person, report it privately and we will review it."
    assert UI_TEXT["corrections_link"].endswith("/security/advisories/new")
    assert "/issues" not in UI_TEXT["corrections_link"]


def test_quota_line_uses_the_owner_cap_of_50():
    assert UI_TEXT["quota"]["cap"] == 50
    assert UI_TEXT["quota"]["left"] == "Questions left today: {left} of {cap}"


def test_ui_text_names_the_relate_line_and_the_neutral_claim_labels():
    assert UI_TEXT["cypher"]["relate_line"] == "ran in Relate, {ms} ms"
    assert set(UI_TEXT["claims"]) == {"supported", "unsupported", "invalid"}
    assert UI_TEXT["cypher"]["none_restored_view"] == "No query ran: this view was restored."


def test_ui_text_placeholders_are_named_and_balanced():
    for path, v in leaves(UI_TEXT):
        if isinstance(v, str) and path[-1] != "corrections_link":
            opens, closes = v.count("{"), v.count("}")
            assert opens == closes, (path, v)
            for name in re.findall(r"\{([^}]*)\}", v):
                assert re.fullmatch(r"[a-z_]+", name), (path, v)


# The band phrases: a band text in an example is a phrase from ui_text or the range template, never free text.
INTERVAL_TO_PHRASE = {(2501, 5000): "25_50", (5001, 7499): "50_75", (7500, 10000): "75_100", (2501, 10000): "more_than_25"}


def band_text(lo, hi):
    key = INTERVAL_TO_PHRASE.get((lo, hi))
    if key:
        return UI_TEXT["bands"][key]
    return UI_TEXT["bands"]["range"].format(lo=lo // 100, hi=hi // 100)


def test_band_phrases_follow_the_companies_house_wording():
    b = UI_TEXT["bands"]
    assert b["25_50"] == "more than 25 up to 50 percent"
    assert b["75_100"] == "75 percent or more"
    assert b["range"] == "between {lo} and {hi} percent"


@pytest.mark.parametrize("path", all_examples(), ids=lambda p: p.name)
def test_band_values_and_edge_texts_use_the_ui_text_phrases(path):
    for x in walk(load_strict(path)):
        if isinstance(x, dict) and set(x) == {"lo", "hi", "text"}:
            assert x["text"] == band_text(x["lo"], x["hi"]), x
        if isinstance(x, dict) and x.get("type") in {"CONTROLS", "OFFICER_OF"} and x.get("lo") is not None:
            assert x["text"] == band_text(x["lo"], x["hi"]), x


def test_example_titles_and_labels_come_from_ui_text():
    """Fixed texts (column labels, the Cypher and answer titles) are ui_text strings, so Python and the TS port emit
    the same bytes. Table and chain titles can name a company, so they are not checked here."""
    known = {v for _, v in leaves(UI_TEXT) if isinstance(v, str)}
    for p in all_examples():
        for comp in load_strict(p)["components"]:
            if comp["kind"] == "table":
                for col in comp["columns"]:
                    assert col["label"] in known, col["label"]
            if comp["kind"] == "cypher_block":
                assert comp["title"] in known
            if comp["kind"] == "answer":
                assert comp["title"] in known



def test_ui_text_has_the_count_classes_and_the_count_template():
    assert set(UI_TEXT["classes"]) == {"uk", "cd_ot", "foreign", "unknown"}
    assert UI_TEXT["count_text"] == "{count} companies"


def test_count_mode_bar_labels_and_texts_come_from_ui_text():
    seen = 0
    for p in all_examples():
        for comp in load_strict(p)["components"]:
            if comp["kind"] == "band_chart" and comp["mode"] == "count":
                for bar in comp["bars"]:
                    seen += 1
                    assert bar["label"] in set(UI_TEXT["classes"].values()), bar["label"]
                    assert bar["text"] == UI_TEXT["count_text"].format(count=bar["value"]), bar["text"]
    assert seen >= 2


def test_band_mode_bar_text_is_the_band_phrase_and_count_mode_bar_value_is_its_height():
    for p in all_examples():
        for comp in load_strict(p)["components"]:
            if comp["kind"] != "band_chart":
                continue
            for bar in comp["bars"]:
                if comp["mode"] == "band":
                    assert bar["text"] == band_text(bar["lo"], bar["hi"]), bar
                    assert bar["hi"] <= comp["scale_max"] == 10000
                else:
                    assert bar["value"] == bar["hi"] <= comp["scale_max"], bar


# ---------------------------------------------------------------------------------------------- S2u0-fix2 guards

@pytest.mark.parametrize("path", all_examples(), ids=lambda p: p.name)
def test_glow_stays_empty_unless_view_ubo_is_a_source_tool(path):
    """DN 17.4.3 ties glow to view_ubo. A chain, a path or a chart never glows."""
    doc = load_strict(path)
    if "view_ubo" not in doc["source"]["tools"]:
        assert doc["sync"]["glow"] == [], path.name


def test_no_python_file_holds_an_em_dash():
    dash = chr(0x2014)
    bad = []
    for top in ("src", "tests", "tools"):
        for f in sorted((REPO / top).rglob("*.py")):
            if ".venv" in f.parts or "egg-info" in str(f):
                continue
            if dash in f.read_text(encoding="utf-8"):
                bad.append(str(f.relative_to(REPO)))
    assert not bad, bad


def _control_edges():
    """Every CONTROLS edge in the examples, once per edge id."""
    edges = {}
    for p in all_examples():
        for x in walk(load_strict(p)):
            if isinstance(x, dict) and x.get("type") == "CONTROLS" and "dst" in x:
                edges[x["id"]] = x
    return edges


def test_every_edge_id_has_one_meaning_across_the_examples():
    seen = {}
    for p in all_examples():
        for x in walk(load_strict(p)):
            if isinstance(x, dict) and x.get("type") in {"CONTROLS", "OFFICER_OF"} and "dst" in x:
                key = (x["src"], x["dst"], x["lo"], x["hi"], x["text"])
                assert seen.setdefault(x["id"], key) == key, (p.name, x["id"])


def test_controller_bands_into_one_company_never_total_over_100_percent():
    """Share bands into one company: the lower bounds cannot add up to more than 10000 basis points (100 percent)."""
    lows = {}
    for e in _control_edges().values():
        if e["lo"] is not None:
            lows.setdefault(e["dst"], []).append(e["lo"])
    assert any(len(v) >= 2 for v in lows.values())
    for dst, v in lows.items():
        assert sum(v) <= 10000, (dst, v)


def test_table_controller_counts_match_the_edges_in_the_examples():
    into = {}
    for e in _control_edges().values():
        into.setdefault(e["dst"], set()).add(e["id"])
    seen = 0
    for p in all_examples():
        for comp in load_strict(p)["components"]:
            if comp["kind"] == "table" and any(c["key"] == "controllers" for c in comp["columns"]):
                for row in comp["rows"]:
                    seen += 1
                    assert row["cells"]["controllers"] == len(into[row["node"]]), (row["node"], row["cells"])
    assert seen >= 2


# Owner rule that stands (15 Nov): a UK register officer id, or an /officers/ or appointments path, never shows in a public
# output, and person ids are opaque. (Person reach itself is back on by owner decision; its shape is not designed yet, so no example
# shows it and no test pins it.)
CH_OFFICER_PATH = re.compile(r"officers?/|appointments", re.I)
CH_OFFICER_ID_SHAPE = re.compile(r"(?<![A-Za-z0-9_-])[A-Za-z0-9_-]{27}(?![A-Za-z0-9_-])")  # the 27-character key CH publishes


def ch_officer_leaks(doc):
    """Strings and dict key names in a JSON tree that carry a CH officer path, a CH officer id shape, or a person id that is not opaque."""
    out = []
    keys = [k for x in walk(doc) if isinstance(x, dict) for k in x]
    for s in strings(doc) + keys:
        if CH_OFFICER_PATH.search(s) or CH_OFFICER_ID_SHAPE.search(s):
            out.append(s)
        elif s.startswith("p:") and not re.fullmatch(r"p:[A-Za-z0-9]{1,24}", s):
            out.append(s)
    return out


@pytest.mark.parametrize("path", all_examples(), ids=lambda p: p.name)
def test_no_example_holds_a_ch_officer_id_or_path_and_person_ids_are_opaque(path):
    assert not ch_officer_leaks(load_strict(path)), path.name


def test_no_schema_default_or_ui_text_holds_a_ch_officer_id_or_path():
    assert not ch_officer_leaks(SCHEMA)
    assert not ch_officer_leaks(UI_TEXT)


def test_the_officer_guard_catches_planted_values():
    key = "abcdefghijklmnopqrstuvwxyz0"  # 27 characters, the CH key shape
    assert len(key) == 27
    assert ch_officer_leaks({"id": "p:" + key})
    assert ch_officer_leaks({"text": "https://api.example/officers/" + "x" + "/appointments"})
    assert ch_officer_leaks({"text": "see appointments"})
    assert ch_officer_leaks({"officer_appointments": 1})  # a key name is scanned too
    assert ch_officer_leaks({"props": {"ch_key": 1, "x/officers/y": 2}})
    assert ch_officer_leaks({"id": "p:a-b"})
    assert not ch_officer_leaks({"id": "p:P501", "text": "Jane D. of Hollow Oak Group Ltd"})


def test_person_notice_covers_only_a_person_with_no_reach_id():
    """The fictional reach id may link an invented person across example companies."""
    text = UI_TEXT["notices"]["person_across_companies"]
    assert text == "This person has no key that links companies in this data, so I cannot follow them to other companies."
    assert not re.search(r"kept per company|powerful|what else", text, re.I)
    assert len(text.split()) <= 25
