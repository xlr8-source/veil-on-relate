import hashlib
import json
from pathlib import Path

import pytest

from ubograph import canonical as cn

REPO = Path(__file__).resolve().parent.parent
VECTORS = json.loads((REPO / "contracts" / "canonical_vectors.json").read_text(encoding="utf-8"))


def test_vector_file_shape():
    assert VECTORS["format"] == "ubograph-canonical-vectors/1"
    assert len(VECTORS["cases"]) == 20
    names = [c["name"] for c in VECTORS["cases"]]
    assert len(set(names)) == 20
    assert VECTORS["negative"], "negative cases (inputs both languages must refuse) are part of the contract"


@pytest.mark.parametrize("case", VECTORS["cases"], ids=lambda c: c["name"])
def test_vectors(case):
    text = cn.canonical(case["input"])
    assert text == case["canonical"]
    assert cn.sha256_hex(case["input"]) == case["sha256"]
    assert hashlib.sha256(case["canonical"].encode("utf-8")).hexdigest() == case["sha256"]


def test_hand_written_literals():
    # independent of the vector file: written by hand from the rules
    assert cn.canonical({"b": 1, "a": [True, None, "x"]}) == '{"a":[true,null,"x"],"b":1}'
    assert cn.canonical("é") == '"é"'  # not escaped: ensure_ascii is off
    assert cn.canonical("\x01\n\"\\") == '"\\u0001\\n\\"\\\\"'
    assert cn.canonical({}) == "{}" and cn.canonical([]) == "[]"
    assert cn.canonical("\x7f") == '"\x7f"'  # DEL is not escaped by JSON.stringify either
    assert cn.canonical(" ") == '" "'


def test_keys_sorted_by_utf16_code_units_not_code_points():
    # U+FFFF (one unit 0xFFFF) vs U+10000 (units D800 DC00): JS sorts the astral key first.
    obj = {"￿": 1, "\U00010000": 2}
    assert cn.canonical(obj) == '{"\U00010000":2,"￿":1}'


def test_refusals():
    with pytest.raises(TypeError):
        cn.canonical({"x": 1.5})
    with pytest.raises(TypeError):
        cn.canonical({"x": 1.0})
    with pytest.raises(ValueError):
        cn.canonical({"x": 2**53})
    with pytest.raises(ValueError):
        cn.canonical("\ud800")
    with pytest.raises(TypeError):
        cn.canonical({1: "non-string key"})
    with pytest.raises(TypeError):
        cn.canonical({"x": {1, 2}})


def test_bool_is_not_int():
    assert cn.canonical([True, 1]) == "[true,1]"


def test_digest_excludes_elapsed_and_cypher_text():
    env = {
        "schema": "ubograph-envelope/1", "tool": "owners_of", "args": {"id": "c:ZZ000101"}, "ok": True,
        "data": {"n": 1}, "evidence": {"nodes": [], "edges": []}, "truncated": False, "error": None,
        "cypher": [{"name": "owners_paths", "text": "MATCH 1", "params": {"id": "c:ZZ000101"}}],
        "elapsed_ms": 4.2,
    }
    other = dict(env, elapsed_ms=99.9, cypher=[{"name": "owners_paths", "text": "MATCH 2", "params": {}}])
    assert cn.digest(env) == cn.digest(other)
    changed = dict(env, data={"n": 2})
    assert cn.digest(env) != cn.digest(changed)
    # exactly the documented member set
    expect = cn.canonical({"tool": "owners_of", "args": {"id": "c:ZZ000101"}, "ok": True, "data": {"n": 1},
                           "evidence": {"nodes": [], "edges": []}, "truncated": False, "error": None,
                           "cypher_names": ["owners_paths"]})
    assert cn.digest(env) == hashlib.sha256(expect.encode()).hexdigest()


@pytest.mark.parametrize("case", VECTORS["negative"], ids=lambda c: c["name"])
def test_negative_vectors_are_refused(case):
    with pytest.raises((TypeError, ValueError)):
        cn.canonical(json.loads(case["input_json"]))
