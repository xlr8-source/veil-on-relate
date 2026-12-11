import json
from pathlib import Path

import pytest
from jsonschema import Draft202012Validator

from ubograph import snapshot as sn

REPO = Path(__file__).resolve().parent.parent
C = REPO / "contracts"


def load(name):
    return json.loads((C / name).read_text(encoding="utf-8"))


@pytest.mark.parametrize("name", ["snapshot.schema.json", "envelope.schema.json", "replay.schema.json"])
def test_schema_files_are_valid_json_schema(name):
    schema = load(name)
    Draft202012Validator.check_schema(schema)
    assert schema["$schema"] == "https://json-schema.org/draft/2020-12/schema"


def validator(def_name):
    schema = load("snapshot.schema.json")
    return Draft202012Validator({"$ref": "#/$defs/" + def_name, "$defs": schema["$defs"]})


def test_tiny_rows_and_manifest_validate_against_snapshot_schema():
    snap = sn.read_snapshot(REPO / "snapshots" / "tiny")
    validator("Manifest").validate(snap.manifest)
    for label, rows in snap.nodes.items():
        v = validator(label)
        for row in rows:
            v.validate(row)
    for typ, rows in snap.rels.items():
        v = validator(typ)
        for row in rows:
            v.validate(row)


def test_snapshot_schema_rejects_extra_and_missing_keys():
    v = validator("Person")
    assert not v.is_valid({"id": "p:P1", "display": "Person A", "kind": "individual", "name": "x"})
    assert not v.is_valid({"id": "p:P1", "display": "Person A"})
    assert not v.is_valid({"id": "p:P1", "display": "Jane Smith", "kind": "individual"})
    assert not validator("CONTROLS").is_valid({"id": "r:1", "src": "p:P1", "dst": "p:P2", "strength": 3,
                                              "bands": ["shares_75_100"], "held_via": ["direct"],
                                              "notified_on": None})


def test_schema_and_python_validator_agree_on_vocabularies():
    s = load("snapshot.schema.json")["$defs"]
    assert set(s["CONTROLS"]["properties"]["bands"]["items"]["enum"]) == set(sn.BANDS)
    assert set(s["CONTROLS"]["properties"]["held_via"]["items"]["enum"]) == set(sn.HELD_VIA)
    assert set(s["Entity"]["properties"]["country_class"]["enum"]) == set(sn.COUNTRY_CLASSES)
    assert set(s["Person"]["properties"]["kind"]["enum"]) == set(sn.PERSON_KINDS)
    assert set(s["OFFICER_OF"]["properties"]["role_class"]["enum"]) == set(sn.ROLE_CLASSES)
    acc = s["Company"]["properties"]["accounts"]["enum"]
    assert acc[-1] is None and acc[:-1] == list(sn.ACCOUNTS_SLUGS)
    assert "accounts" in s["Company"]["required"]


def test_accounts_slugs_are_the_17_from_the_real_csv_and_point_to_the_weights_home():
    # 16 AccountCategory values counted in the real CH company CSV, plus "unknown" for anything else
    assert len(sn.ACCOUNTS_SLUGS) == 17 and len(set(sn.ACCOUNTS_SLUGS)) == 17
    assert "accounts-type-not-available" in sn.ACCOUNTS_SLUGS and "partial-exemption" in sn.ACCOUNTS_SLUGS
    assert sn.ACCOUNTS_SLUGS[-1] == "unknown"
    desc = load("snapshot.schema.json")["$defs"]["Company"]["properties"]["accounts"]["description"]
    assert "contracts/explore_vocab.json" in desc and "src/ubograph/data" not in desc


def test_company_schema_accounts_is_a_slug_or_null():
    v = validator("Company")
    base = {k: val for k, val in sn.read_snapshot(REPO / "snapshots" / "tiny").nodes["Company"][0].items()}
    assert base["accounts"] is None and v.is_valid(base)
    assert v.is_valid(dict(base, accounts="micro-entity"))
    assert not v.is_valid(dict(base, accounts="Micro Entity"))
    assert not v.is_valid(dict(base, accounts=""))
    assert not v.is_valid({k: x for k, x in base.items() if k != "accounts"})


def sample_envelope():
    return {
        "schema": "ubograph-envelope/1", "tool": "owners_of", "args": {"id": "c:ZZ000101", "max_depth": 8},
        "ok": True, "data": {"tops": []},
        "evidence": {"nodes": [{"id": "c:ZZ000101", "label": "Company", "name": "Alder Retail Ltd",
                                "number": "ZZ000101", "status": "active"},
                               {"id": "p:P1", "label": "Person", "display": "Person A", "kind": "individual"}],
                     "edges": [{"id": "r:004", "type": "CONTROLS", "src": "p:P1", "dst": "c:ZZ000101", "strength": 1},
                               {"id": "o:001", "type": "OFFICER_OF", "src": "p:P5", "dst": "c:ZZ000101",
                                "role_class": "director", "nominee": False}]},
        "truncated": False,
        "cypher": [{"name": "owners_paths", "text": "MATCH (c:Company {id: $id}) RETURN c",
                    "params": {"id": "c:ZZ000101", "path_cap": 2000}}],
        "elapsed_ms": 4.2, "error": None,
    }


def test_envelope_schema_accepts_sample_and_rejects_bad():
    v = Draft202012Validator(load("envelope.schema.json"))
    v.validate(sample_envelope())
    bad = sample_envelope()
    bad["error"] = {"code": "boom", "message": "x"}
    bad["ok"] = False
    assert not v.is_valid(bad)
    bad = sample_envelope()
    bad["evidence"]["nodes"][1]["name"] = "Jane Smith"  # a Person node carries id, label, display, kind only
    assert not v.is_valid(bad)
    bad = sample_envelope()
    del bad["truncated"]
    assert not v.is_valid(bad)
    ok_err = sample_envelope()
    ok_err.update(ok=False, data={}, error={"code": "bad_args", "message": "id must match"})
    v.validate(ok_err)


def test_envelope_controls_may_end_at_an_entity_but_never_at_a_person_and_officer_of_stays_a_company():
    v = Draft202012Validator(load("envelope.schema.json"))
    held = sample_envelope()
    held["evidence"]["edges"].append({"id": "r:04861", "type": "CONTROLS", "src": "e:W0601", "dst": "e:W0602", "strength": 1})
    v.validate(held)  # an Entity holding an Entity: the annex's first link of this kind
    person = sample_envelope()
    person["evidence"]["edges"][0]["dst"] = "p:P1"
    assert not v.is_valid(person)
    officer = sample_envelope()
    officer["evidence"]["edges"][1]["dst"] = "e:W0602"
    assert not v.is_valid(officer)


def sample_replay():
    return {
        "format": "ubograph-replay/1", "run_id": "demo-q07-graph-20261124T120000Z",
        "question": "Who ultimately controls Halden Rope Ltd?", "arm": "graph", "model": "m", "provider": "anthropic",
        "door": "repo", "prompt_version": "0123456789abcdef", "created_at": "2026-11-24T12:00:00Z",
        "store": {"snapshot_name": "demo", "manifest_sha256": "a" * 64}, "tool_schema": "b" * 64,
        "steps": [
            {"i": 0, "type": "model_turn", "request_sha": "c" * 64, "stop_reason": "tool_use", "cache": "none"},
            {"i": 1, "type": "assistant_text", "text": "Looking up."},
            {"i": 2, "type": "tool_call", "tool": "find_company", "args": {"q": "Halden Rope"}, "digest": "d" * 64,
             "envelope": sample_envelope()},
        ],
        "answer": {"answer": "x", "controllers": [], "layers": 0, "claims": []}, "check": {},
        "end": "answered",
        "usage": {"input_tokens": 1, "output_tokens": 2, "cache_read_tokens": 0},
    }


def test_replay_schema_accepts_sample_and_rejects_bad():
    v = Draft202012Validator(load("replay.schema.json"))
    v.validate(sample_replay())
    for key, value in [("format", "ubograph-replay/2"), ("end", "crashed"), ("door", "cloud"), ("arm", "x")]:
        bad = sample_replay()
        bad[key] = value
        assert not v.is_valid(bad), key
    bad = sample_replay()
    bad["steps"][0]["type"] = "thought"
    assert not v.is_valid(bad)
    bad = sample_replay()
    bad["api_key"] = "x"  # no secret field, no unknown field, ever
    assert not v.is_valid(bad)
    bad = sample_replay()
    del bad["provider"]
    assert not v.is_valid(bad)


def test_relate_recording_leaves_model_metadata_empty():
    v = Draft202012Validator(load("replay.schema.json"))
    recording = json.loads((REPO / "web/src/fixtures/demo-owners.json").read_text())["replay"]
    v.validate(recording)
    for field in ("model", "provider", "prompt_version", "tool_schema"):
        assert recording[field] is None
        assert not v.is_valid({**recording, field: sample_replay()[field]})
        assert not v.is_valid({**sample_replay(), field: None})


def test_replay_arm_enum_accepts_explore_and_still_rejects_unknown_arms():
    """Addendum C follow-up 1: explore-arm runs (Explore window agent loop) validate; anything else still fails."""
    v = Draft202012Validator(load("replay.schema.json"))
    for arm in ("graph", "onehop", "cypher", "explore"):
        ok = sample_replay()
        ok["arm"] = arm
        v.validate(ok)
    for arm in ("translate", "Explore", "", "x", None, 1):
        bad = sample_replay()
        bad["arm"] = arm
        assert not v.is_valid(bad), arm


def test_replay_usage_accepts_the_four_keys_normalize_response_writes():
    """N-2: normalize_response (14.3.3) returns cache_write_tokens too; a writer may copy usage straight through."""
    v = Draft202012Validator(load("replay.schema.json"))
    ok = sample_replay()
    ok["usage"] = {"input_tokens": 1, "output_tokens": 2, "cache_read_tokens": 3, "cache_write_tokens": 4}
    v.validate(ok)
    v.validate(sample_replay())  # the three-key form stays valid (cache_write_tokens is optional)
    for bad_usage in ({"input_tokens": 1, "output_tokens": 2, "cache_read_tokens": 3, "cache_write_tokens": -1},
                      {"input_tokens": 1, "output_tokens": 2, "cache_read_tokens": 3, "cache_write_tokens": "4"},
                      {"input_tokens": 1, "output_tokens": 2, "cache_read_tokens": 3, "total": 6}):
        bad = sample_replay()
        bad["usage"] = bad_usage
        assert not v.is_valid(bad), bad_usage


def test_bands_pinned_between_python_and_schema_with_basis_points():
    s = load("snapshot.schema.json")["$defs"]
    enum = s["CONTROLS"]["properties"]["bands"]["items"]["enum"]
    assert list(enum) == list(sn.BANDS)  # same members, same order
    for b in ("shares_more_than_25", "votes_more_than_25", "shares_25_50", "votes_75_100"):
        assert b in sn.BANDS
    # the meaning table S2h's band_intervals reads: (low, high) in basis points, both ends inclusive
    assert sn.BAND_BASIS_POINTS["shares_more_than_25"] == (2501, 10000)
    assert sn.BAND_BASIS_POINTS["votes_more_than_25"] == (2501, 10000)
    assert sn.BAND_BASIS_POINTS["shares_25_50"] == (2501, 5000)
    assert sn.BAND_BASIS_POINTS["shares_50_75"] == (5001, 7499)
    assert sn.BAND_BASIS_POINTS["votes_75_100"] == (7500, 10000)
    # every share/vote band has an interval, and nothing else does
    assert set(sn.BAND_BASIS_POINTS) == {b for b in sn.BANDS if b.startswith(("shares_", "votes_"))}


def test_more_than_25_bands_valid_in_schema_and_python():
    v = validator("CONTROLS")
    for b in ("shares_more_than_25", "votes_more_than_25"):
        row = {"id": "r:001", "src": "p:P1", "dst": "c:ZZ000001", "strength": 1, "bands": [b],
               "held_via": ["overseas_entity"], "notified_on": None}
        assert v.is_valid(row), b
    assert not v.is_valid({"id": "r:001", "src": "p:P1", "dst": "c:ZZ000001", "strength": 1,
                           "bands": ["shares_more_than_50"], "held_via": ["direct"], "notified_on": None})


def _bands_holding(bp, prefix):
    return [b for b, (lo, hi) in sn.BAND_BASIS_POINTS.items() if b.startswith(prefix) and lo <= bp <= hi]


def test_band_boundaries_follow_companies_house_wording():
    # "more than 25 but not more than 50", "more than 50 but less than 75", "75 or more"
    for prefix in ("shares_", "votes_"):
        assert _bands_holding(2500, prefix) == []
        assert _bands_holding(2501, prefix) == [prefix + "25_50", prefix + "more_than_25"]
        assert _bands_holding(5000, prefix) == [prefix + "25_50", prefix + "more_than_25"]
        assert _bands_holding(5001, prefix) == [prefix + "50_75", prefix + "more_than_25"]
        assert _bands_holding(7499, prefix) == [prefix + "50_75", prefix + "more_than_25"]  # 7499 is 50_75
        assert _bands_holding(7500, prefix) == [prefix + "75_100", prefix + "more_than_25"]  # 7500 is 75_100
        assert _bands_holding(10000, prefix) == [prefix + "75_100", prefix + "more_than_25"]
    assert sn.BAND_BASIS_POINTS["shares_50_75"] == (5001, 7499)
    assert sn.BAND_BASIS_POINTS["votes_75_100"] == (7500, 10000)
    desc = load("snapshot.schema.json")["$defs"]["CONTROLS"]["properties"]["bands"]["description"]
    assert "50_75 = 5001..7499" in desc and "75_100 = 7500..10000" in desc
    assert "7500" not in desc.replace("7500..10000", "")  # no stale 5001..7500 / 7501


def test_strength_of_new_bands_is_one_like_25_50():
    for b in ("shares_more_than_25", "votes_more_than_25", "shares_25_50", "votes_25_50"):
        assert sn.strength_of([b]) == 1, b
    assert sn.strength_of(["shares_50_75"]) == 2 and sn.strength_of(["votes_75_100"]) == 3
    assert sn.strength_of(["shares_more_than_25", "votes_50_75"]) == 2  # max over the bands
    assert sn.strength_of(["other"]) == 0


# ---- S1-harden3 S1: the schema patterns end in "$", which Python jsonschema reads with search semantics ----

def test_schema_says_validate_row_is_the_authority_on_a_trailing_newline():
    desc = load("snapshot.schema.json")["description"]
    assert "validate_row" in desc and "trailing newline" in desc


@pytest.mark.parametrize("field,good", [("incorporated", "2015-03-02"), ("sic", ["47110"]), ("status", "active")])
def test_a_trailing_newline_passes_the_schema_but_validate_row_refuses_it(field, good):
    """JSON Schema has no \\Z, so a "$" pattern also matches before a final newline in Python jsonschema. validate_row (fullmatch) is
    the gate. This pins both halves, so a change to either one is seen."""
    base = dict(sn.read_snapshot(REPO / "snapshots" / "tiny").nodes["Company"][0])
    base[field] = good
    sn.validate_row("Company", base)
    assert validator("Company").is_valid(base)
    bad = dict(base, **{field: (good + "\n") if isinstance(good, str) else [good[0] + "\n"]})
    assert validator("Company").is_valid(bad), "the schema is the weaker half: if this fails, update the note in the schema"
    with pytest.raises(sn.SnapshotError):
        sn.validate_row("Company", bad)


def test_replay_created_at_takes_ascii_digits_only():
    pat = load("replay.schema.json")["properties"]["created_at"]["pattern"]
    assert "\\d" not in pat
    v = Draft202012Validator(load("replay.schema.json")["properties"]["created_at"])
    assert v.is_valid("2026-11-15T10:00:00Z")
    assert not v.is_valid("\uff12\uff10\uff12\uff16-11-15T10:00:00Z")  # full-width digits
