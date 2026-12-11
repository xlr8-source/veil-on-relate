"""The mascot manifest contract: seven states.

The V is one swappable asset behind one manifest shape. A manifest must name all seven states, give each an
`alt` text and a file, be our own art by default, and never carry a Neo4j character or the hex logo (id, name or
any file name matching neo4j, hex or logo is refused).
"""
import copy
import json
import re
from pathlib import Path

import pytest
from jsonschema import Draft202012Validator, validators

REPO = Path(__file__).resolve().parent.parent
C = REPO / "contracts"
STATES = ["asleep", "waking", "listening", "thinking", "highlighting", "done", "error"]
FORBIDDEN = re.compile(r"neo4j|hex|logo", re.I)


def _no_float(text):
    raise ValueError("float in contract data: " + text)


def load_strict(path):
    return json.loads(Path(path).read_text(encoding="utf-8"), parse_float=_no_float)


def _is_int(checker, inst):
    return isinstance(inst, int) and not isinstance(inst, bool)


Strict = validators.extend(Draft202012Validator, type_checker=Draft202012Validator.TYPE_CHECKER.redefine("integer", _is_int))
SCHEMA = load_strict(C / "mascot.schema.json")
V = Strict(SCHEMA)
MANIFEST_PATH = C / "examples" / "mascot" / "own-v1.manifest.json"


def manifest():
    return load_strict(MANIFEST_PATH)


def test_schema_is_valid_json_schema_with_integers_and_strings_only():
    Draft202012Validator.check_schema(SCHEMA)
    assert SCHEMA["$schema"] == "https://json-schema.org/draft/2020-12/schema"

    def walk(n):
        yield n
        for v in (n.values() if isinstance(n, dict) else n if isinstance(n, list) else []):
            yield from walk(v)

    assert "number" not in list(walk(SCHEMA))


def test_example_manifest_validates_and_is_our_own_default():
    m = manifest()
    V.validate(m)
    assert m["id"] == "own-v1" and m["licence"] == "own"
    assert set(m["states"]) == set(STATES) and set(m["alt"]) == set(STATES)


def test_schema_names_exactly_the_seven_states():
    states = SCHEMA["properties"]["states"]
    assert list(states["required"]) == STATES or set(states["required"]) == set(STATES)
    assert set(states["properties"]) == set(STATES)
    assert states["additionalProperties"] is False
    assert set(SCHEMA["properties"]["alt"]["required"]) == set(STATES)


@pytest.mark.parametrize("state", STATES)
def test_manifest_without_a_state_fails(state):
    m = manifest()
    del m["states"][state]
    assert not V.is_valid(m)


@pytest.mark.parametrize("state", STATES)
def test_manifest_without_an_alt_for_a_state_fails(state):
    m = manifest()
    del m["alt"][state]
    assert not V.is_valid(m)
    m = manifest()
    m["alt"][state] = ""
    assert not V.is_valid(m), "an empty alt is no alt"


def test_the_old_six_state_names_and_unknown_states_fail():
    m = manifest()
    m["states"]["idle"] = m["states"]["asleep"]
    assert not V.is_valid(m)
    m = manifest()
    m["alt"]["gesturing"] = "V points."
    assert not V.is_valid(m)


@pytest.mark.parametrize("bad", ["neo4j", "Neo4j-v1", "NEO4J", "hex", "hexagon-v", "my-HEX", "logo", "V-Logo", "xlogox"])
def test_asset_id_matching_forbidden_words_fails(bad):
    m = manifest()
    m["id"] = bad
    assert not V.is_valid(m)
    assert FORBIDDEN.search(m["id"])


@pytest.mark.parametrize("bad", ["Neo4j mascot", "Hex", "The Logo"])
def test_asset_name_matching_forbidden_words_fails(bad):
    m = manifest()
    m["name"] = bad
    assert not V.is_valid(m)


@pytest.mark.parametrize("bad", ["neo4j.svg", "hex.svg#asleep", "assets/logo.svg", "v-LOGO.svg#done", "hexagon.json"])
def test_file_name_matching_forbidden_words_fails(bad):
    m = manifest()
    m["states"]["done"]["file"] = bad
    assert not V.is_valid(m)


def test_example_manifest_has_no_forbidden_word_anywhere_in_id_name_or_files():
    m = manifest()
    names = [m["id"], m["name"]] + [s["file"] for s in m["states"].values()]
    for v in m.get("variants", {}).values():
        names.append(v["file"])
    for n in names:
        assert not FORBIDDEN.search(n), n


@pytest.mark.parametrize("bad", ["/etc/v.svg", "../v.svg", "a/../v.svg", "https://example.invalid/v.svg", "v.svg#", "", "C:\\v.svg"])
def test_file_must_be_a_relative_path_inside_the_asset_folder(bad):
    m = manifest()
    m["states"]["asleep"]["file"] = bad
    assert not V.is_valid(m)


def test_licence_is_own_or_licensed_and_source_note_is_required():
    m = manifest()
    m["licence"] = "licensed"
    assert V.is_valid(m)
    m["licence"] = "public"
    assert not V.is_valid(m)
    m = manifest()
    del m["source_note"]
    assert not V.is_valid(m)


def test_state_entry_shape():
    for key in ["file", "kind", "loop", "duration_ms"]:
        m = manifest()
        del m["states"]["thinking"][key]
        assert not V.is_valid(m), key
    m = manifest()
    m["states"]["thinking"]["kind"] = "gif"
    assert not V.is_valid(m)
    m = manifest()
    m["states"]["thinking"]["loop"] = "yes"
    assert not V.is_valid(m)
    m = manifest()
    m["states"]["thinking"]["extra"] = 1
    assert not V.is_valid(m)
    for kind in ["svg", "lottie", "sprite"]:
        m = manifest()
        m["states"]["thinking"]["kind"] = kind
        assert V.is_valid(m)


def test_float_anywhere_fails():
    m = manifest()
    m["states"]["error"]["duration_ms"] = 600.5
    assert not V.is_valid(m)
    m = manifest()
    m["states"]["error"]["duration_ms"] = 600.0  # whole-valued floats are floats too
    assert not V.is_valid(m)
    m = manifest()
    m["aim"]["max_angle_deg"] = 40.0
    assert not V.is_valid(m)
    m = manifest()
    m["hand_anchor_permille"]["x"] = 60.0
    assert not V.is_valid(m)


def test_a_float_in_the_manifest_file_fails_to_load(tmp_path):
    text = MANIFEST_PATH.read_text(encoding="utf-8")
    bad = tmp_path / "m.json"
    bad.write_text(re.sub(r'("duration_ms": )(\d+)', r"\1\2.0", text, count=1), encoding="utf-8")
    with pytest.raises(ValueError, match="float"):
        load_strict(bad)


def test_sizes_anchor_and_aim_rules():
    m = manifest()
    assert m["sizes"] == [48, 64, 96, 128]
    m["sizes"] = []
    assert not V.is_valid(m)
    m = manifest()
    m["hand_anchor_permille"] = {"x": 1001, "y": 0}
    assert not V.is_valid(m)
    m = manifest()
    m["hand_anchor_permille"] = {"x": 0}
    assert not V.is_valid(m)
    m = manifest()
    m["aim"] = {"supported": True, "max_angle_deg": 181}
    assert not V.is_valid(m)
    m = manifest()
    m["aim"] = {"supported": "yes", "max_angle_deg": 40}
    assert not V.is_valid(m)


def test_manifest_is_closed():
    m = manifest()
    m["extra_states"] = {"waking": m["states"]["waking"]}
    assert not V.is_valid(m)


def test_thinking_foot_tap_is_the_only_variant_a_manifest_may_add():
    """Plan 4.6: option {variant: foot_tap} on thinking. The manifest names its file as an optional variant."""
    m = manifest()
    assert "thinking_foot_tap" in m["variants"]
    V.validate(m)
    m2 = copy.deepcopy(m)
    m2["variants"]["highlighting_wave"] = m2["variants"]["thinking_foot_tap"]
    assert not V.is_valid(m2)
    m3 = copy.deepcopy(m)
    del m3["variants"]
    assert V.is_valid(m3), "variants are optional"


def test_manifest_example_has_a_plain_english_alt_without_wording_slips():
    m = manifest()
    for state, text in m["alt"].items():
        assert "\u2014" not in text and "!" not in text
        assert len(text.split()) <= 12
