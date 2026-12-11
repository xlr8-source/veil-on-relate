"""S1-harden2: anchors (items 1), digits (2) and schema limits (3). Items 4 and 6 are in test_privacy.py, 5 in test_snapshot.py, 7 in
test_naming_rules.py."""
import copy
import json
from pathlib import Path

import pytest

from ubograph import config, snapshot as sn, store as st
from ubograph.store import Store, build_store

REPO = Path(__file__).resolve().parent.parent
TINY = REPO / "snapshots" / "tiny"
SCHEMA = json.loads((REPO / "contracts" / "snapshot.schema.json").read_text(encoding="utf-8"))
FULL_WIDTH_DATE = "２０１５-０３-０２"  # 2015-03-02 in full-width digits
FULL_WIDTH_STAMP = "２０２６-11-15T00:00:00Z"


# ---- item 1: "$" matches before a trailing newline; a full match is meant ----

def test_the_env_file_name_pattern_refuses_a_trailing_newline():
    assert config._NAME_RE.match("OPENAI_API_KEY")
    assert config._NAME_RE.match("OPENAI_API_KEY\n") is None
    assert config._NAME_RE.fullmatch("OPENAI_API_KEY\n") is None


def test_the_query_name_pattern_refuses_a_trailing_newline(tmp_path):
    assert st._QUERY_NAME.match("count_c")
    assert st._QUERY_NAME.match("count_c\n") is None
    out = tmp_path / "tiny"
    build_store(TINY, out)
    with Store.open(out) as s:
        with pytest.raises(ValueError, match="lowercase letters"):
            s.query("up\n", {})


def test_a_leftover_folder_name_with_a_trailing_newline_is_not_a_leftover(tmp_path):
    (tmp_path / ".tmp-tiny-123").mkdir()
    (tmp_path / ".tmp-tiny-456\n").mkdir()
    assert [pid for pid, _ in st._leftovers(tmp_path, "tmp", "tiny")] == [123]


# ---- item 2: \d matches any Unicode digit; the contract means 0-9 ----

def test_the_date_and_created_at_patterns_are_ascii():
    assert sn._DATE.fullmatch("2015-03-02") and sn._CREATED_AT.fullmatch("2026-11-15T00:00:00Z")
    assert sn._DATE.fullmatch(FULL_WIDTH_DATE) is None
    assert sn._CREATED_AT.fullmatch(FULL_WIDTH_STAMP) is None


def _company():
    return copy.deepcopy(sn.read_snapshot(TINY).nodes["Company"][0])


def test_a_full_width_date_in_a_row_is_refused():
    sn.validate_row("Company", _company())
    with pytest.raises(sn.SnapshotError):  # already refused today by date.fromisoformat; pinned so a Python change cannot reopen it
        sn.validate_row("Company", dict(_company(), incorporated=FULL_WIDTH_DATE))


def test_a_full_width_created_at_in_a_manifest_is_refused():
    m = copy.deepcopy(sn.read_snapshot(TINY).manifest)
    sn._validate_manifest(m)
    with pytest.raises(sn.SnapshotError):
        sn._validate_manifest(dict(m, created_at=FULL_WIDTH_STAMP))


def test_the_json_schema_dates_are_ascii_too():
    from jsonschema import Draft202012Validator
    v = Draft202012Validator({"$ref": "#/$defs/Company", "$defs": SCHEMA["$defs"]})
    row = _company()
    assert v.is_valid(row) and not v.is_valid(dict(row, incorporated=FULL_WIDTH_DATE))
    m = Draft202012Validator({"$ref": "#/$defs/Manifest", "$defs": SCHEMA["$defs"]})
    manifest = sn.read_snapshot(TINY).manifest
    assert m.is_valid(manifest) and not m.is_valid(dict(manifest, created_at=FULL_WIDTH_STAMP))


# ---- item 3: the arrays on a Company row have a stated size limit ----

def test_the_limits_are_stated_and_the_schema_says_the_same():
    assert sn.SIC_MAX_ITEMS == 4  # UK register publishes SicText_1 to SicText_4
    assert sn.STATEMENTS_MAX_ITEMS == 32  # 23 distinct codes at most (bulk/statements.py), with room
    props = SCHEMA["$defs"]["Company"]["properties"]
    assert props["sic"]["maxItems"] == sn.SIC_MAX_ITEMS
    assert props["statements"]["maxItems"] == sn.STATEMENTS_MAX_ITEMS


def test_sic_and_statements_at_the_limit_pass_and_over_it_fail():
    from jsonschema import Draft202012Validator
    v = Draft202012Validator({"$ref": "#/$defs/Company", "$defs": SCHEMA["$defs"]})
    base = _company()
    at_sic = ["%05d" % (47000 + i) for i in range(sn.SIC_MAX_ITEMS)]
    at_st = ["code-%d" % i for i in range(sn.STATEMENTS_MAX_ITEMS)]
    for ok in (dict(base, sic=at_sic), dict(base, statements=at_st)):
        sn.validate_row("Company", ok)
        assert v.is_valid(ok)
    for bad in (dict(base, sic=at_sic + ["99999"]), dict(base, statements=at_st + ["one-more"]),
                dict(base, sic=["47110"] * 100000)):
        assert not v.is_valid(bad)
        with pytest.raises(sn.SnapshotError):
            sn.validate_row("Company", bad)
