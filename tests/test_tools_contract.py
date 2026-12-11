import re

import pytest
from jsonschema import Draft202012Validator, validators
from pydantic import ValidationError

from ubograph import stubs, tools

ID_RE = r"^[cepmro]:[A-Za-z0-9]{1,32}$"
TABLE = [  # name, arms, from design 7.1 in registry order
    ("find_company", {"graph", "onehop"}),
    ("describe", {"graph", "onehop"}),
    ("next_hop", {"graph", "onehop"}),
    ("officers_of", {"graph", "onehop"}),
    ("owners_of", {"graph"}),
    ("path_between", {"graph"}),
    ("cycles_of", {"graph"}),
    ("outside_uk", {"graph"}),
    ("siblings", {"graph"}),
    ("group_of", {"graph"}),
    ("signals", {"graph"}),
    ("possible_matches", {"graph"}),
    ("officer_roles", {"graph"}),
    ("graph_stats", {"graph"}),
    ("get_schema", {"cypher"}),
    ("read_cypher", {"cypher"}),
    ("submit_answer", {"graph", "onehop", "cypher"}),
]


def test_registry_order_and_arms():
    assert list(tools.TOOLS) == [n for n, _ in TABLE]
    for name, arms in TABLE:
        spec = tools.TOOLS[name]
        assert spec.name == name and set(spec.arms) == arms
        assert isinstance(spec.arms, frozenset)
        assert spec.description
        if stubs.is_stub(spec.fn):  # S2a removes the mark by replacing the stub with the real function
            with pytest.raises(NotImplementedError):
                spec.fn(None, spec.args_model.model_construct())


def test_toolspec_is_frozen_with_final_fields():
    import dataclasses

    assert [f.name for f in dataclasses.fields(tools.ToolSpec)] == ["name", "description", "args_model", "arms", "fn"]
    with pytest.raises(dataclasses.FrozenInstanceError):
        tools.TOOLS["describe"].name = "x"


def args(name, **kw):
    return tools.TOOLS[name].args_model(**kw)


def test_defaults_and_limits():
    assert args("find_company", q="alder").k == 10
    with pytest.raises(ValidationError):
        args("find_company", q="")
    with pytest.raises(ValidationError):
        args("find_company", q="x" * 121)
    with pytest.raises(ValidationError):
        args("find_company", q="ok", k=26)
    assert args("next_hop", id="c:ZZ000101", direction="up").limit == 25
    with pytest.raises(ValidationError):
        args("next_hop", id="c:ZZ000101", direction="sideways")
    with pytest.raises(ValidationError):
        args("next_hop", id="c:ZZ000101", direction="up", limit=101)
    assert args("officers_of", id="c:ZZ000101").limit == 50
    with pytest.raises(ValidationError):
        args("officers_of", id="c:ZZ000101", limit=201)
    assert args("owners_of", id="c:ZZ000101").max_depth == 8
    for bad in (0, 9):
        with pytest.raises(ValidationError):
            args("owners_of", id="c:ZZ000101", max_depth=bad)
    assert args("path_between", a="c:ZZ000101", b="c:ZZ000102").max_depth == 8
    assert args("siblings", id="c:ZZ000101").limit == 50
    assert args("group_of", id="c:ZZ000101").limit == 200
    with pytest.raises(ValidationError):
        args("group_of", id="c:ZZ000101", limit=501)
    assert args("officer_roles", id="e:E4").limit == 50
    assert args("read_cypher", statement="MATCH (n) RETURN n").parameters == {}
    args("graph_stats")
    args("get_schema")


@pytest.mark.parametrize("name", ["describe", "owners_of", "cycles_of", "outside_uk", "signals", "possible_matches"])
def test_id_pattern(name):
    for good in ("c:ZZ000101", "e:E1", "p:P1", "m:001", "r:001", "o:001"):
        args(name, id=good)
    for bad in ("x:1", "c:", "c:ZZ 01", "ZZ000101", "c:" + "A" * 33, "c:a/b", ""):
        with pytest.raises(ValidationError):
            args(name, id=bad)


def test_schemas_export_and_reject_extra():
    for name, _ in TABLE:
        schema = tools.TOOLS[name].args_model.model_json_schema()
        assert schema["type"] == "object"
    with pytest.raises(ValidationError):
        args("describe", id="c:ZZ000101", surprise=1)  # extra keys are refused


def test_submit_answer_shape():
    a = args("submit_answer", answer="x", controllers=["e:E1"], layers=3,
             claims=[{"text": "t", "edges": ["r:001"], "nodes": ["e:E1", "c:ZZ000103"]}])
    assert a.claims[0].edges == ["r:001"]
    with pytest.raises(ValidationError):
        args("submit_answer", answer="x", controllers=["bad id"], layers=3, claims=[])
    with pytest.raises(ValidationError):
        args("submit_answer", answer="x", controllers=[], layers=3, claims=[{"text": "t", "edges": ["zzz"], "nodes": []}])


def test_call_tool_stub():
    if stubs.is_stub(tools.call_tool):
        with pytest.raises(NotImplementedError):
            tools.call_tool(None, "owners_of", {})
    assert tools.ID_PATTERN == ID_RE


# ---- S-3: strict argument models (no coercion), so Python and the TS runner agree ----

@pytest.mark.parametrize("name,kw", [
    ("find_company", {"q": "alder", "k": "5"}),
    ("find_company", {"q": "alder", "k": 5.0}),
    ("find_company", {"q": "alder", "k": True}),
    ("owners_of", {"id": "c:ZZ000101", "max_depth": True}),
    ("owners_of", {"id": "c:ZZ000101", "max_depth": "3"}),
    ("path_between", {"a": "c:ZZ000101", "b": "c:ZZ000102", "max_depth": 2.0}),
    ("next_hop", {"id": "c:ZZ000101", "direction": "up", "limit": "25"}),
    ("officers_of", {"id": "c:ZZ000101", "limit": 5.0}),
    ("siblings", {"id": "c:ZZ000101", "limit": True}),
    ("group_of", {"id": "c:ZZ000101", "limit": "9"}),
    ("officer_roles", {"id": "c:ZZ000101", "limit": "9"}),
    ("submit_answer", {"answer": "x", "controllers": [], "layers": "3", "claims": []}),
    ("submit_answer", {"answer": "x", "controllers": [], "layers": True, "claims": []}),
    ("submit_answer", {"answer": "x", "controllers": [], "layers": 3.0, "claims": []}),
    ("find_company", {"q": 5}),
    ("describe", {"id": 5}),
])
def test_tool_args_are_strict_no_coercion(name, kw):
    with pytest.raises(ValidationError):
        args(name, **kw)


# ---- N-A: the JSON Schema side of the same rule (an integral float is not an int) ----

def _strict_validator(schema):
    """A Draft 2020-12 validator whose `integer` means a Python int (not bool, not 5.0).
    Plain JSON Schema calls 5.0 an integer; this is the Python-side validator the loop and the tests use."""
    checker = Draft202012Validator.TYPE_CHECKER.redefine("integer", lambda _c, v: type(v) is int)
    return validators.extend(Draft202012Validator, type_checker=checker)(schema)


FLOAT_CASES = [
    ("find_company", {"q": "alder"}, "k"),
    ("owners_of", {"id": "c:ZZ000101"}, "max_depth"),
    ("path_between", {"a": "c:ZZ000101", "b": "c:ZZ000102"}, "max_depth"),
    ("next_hop", {"id": "c:ZZ000101", "direction": "up"}, "limit"),
    ("officers_of", {"id": "c:ZZ000101"}, "limit"),
    ("siblings", {"id": "c:ZZ000101"}, "limit"),
    ("group_of", {"id": "c:ZZ000101"}, "limit"),
    ("officer_roles", {"id": "c:ZZ000101"}, "limit"),
    ("submit_answer", {"answer": "x", "controllers": [], "claims": []}, "layers"),
]


@pytest.mark.parametrize("name,base,field", FLOAT_CASES, ids=[c[0] + "." + c[2] for c in FLOAT_CASES])
def test_json_schema_rejects_integral_float_like_pydantic_strict_mode(name, base, field):
    model = tools.TOOLS[name].args_model
    strict = _strict_validator(model.model_json_schema())
    good, as_float = dict(base, **{field: 3}), dict(base, **{field: 3.0})
    # both sides accept the int
    model.model_validate(good)
    assert strict.is_valid(good)
    # both sides reject 3.0, and a bool
    with pytest.raises(ValidationError):
        model.model_validate(as_float)
    assert not strict.is_valid(as_float)
    assert not strict.is_valid(dict(base, **{field: True}))


def test_plain_json_schema_still_accepts_integral_float_known_one_way_limit():
    """Pins the limit: in plain JSON Schema (and in JS after JSON.parse) 5.0 is the integer 5, so only the Python
    side can tell them apart. The strict validator above and pydantic strict mode are the Python rules."""
    schema = tools.TOOLS["find_company"].args_model.model_json_schema()
    assert Draft202012Validator(schema).is_valid({"q": "alder", "k": 5.0})
    assert not _strict_validator(schema).is_valid({"q": "alder", "k": 5.0})


def test_tool_args_strict_also_through_json_mode():
    # the same rule when the model output arrives as a JSON string
    model = tools.TOOLS["find_company"].args_model
    assert model.model_validate_json('{"q": "alder", "k": 5}').k == 5
    with pytest.raises(ValidationError):
        model.model_validate_json('{"q": "alder", "k": "5"}')
    with pytest.raises(ValidationError):
        model.model_validate_json('{"q": "alder", "k": 5.5}')


def test_strict_models_still_accept_plain_json_shapes():
    a = args("submit_answer", answer="x", controllers=["e:E1"], layers=3,
             claims=[{"text": "t", "edges": ["r:001"], "nodes": ["e:E1"]}])
    assert a.layers == 3 and a.claims[0].nodes == ["e:E1"]
    assert args("read_cypher", statement="RETURN 1", parameters={"a": 1, "b": [1, 2], "c": None}).parameters["a"] == 1


@pytest.mark.parametrize("layers", [-1, 65])
def test_submit_answer_layers_is_bounded(layers):
    with pytest.raises(ValidationError):
        args("submit_answer", answer="x", controllers=[], layers=layers, claims=[])
    assert args("submit_answer", answer="x", controllers=[], layers=0, claims=[]).layers == 0
    assert args("submit_answer", answer="x", controllers=[], layers=64, claims=[]).layers == 64


@pytest.mark.parametrize("kw", [
    {"answer": "x" * (tools.MAX_ANSWER_CHARS + 1), "controllers": [], "layers": 1, "claims": []},
    {"answer": "x", "controllers": ["e:E1"] * (tools.MAX_LIST_ITEMS + 1), "layers": 1, "claims": []},
    {"answer": "x", "controllers": [], "layers": 1,
     "claims": [{"text": "x" * (tools.MAX_CLAIM_CHARS + 1), "edges": [], "nodes": []}]},
    {"answer": "x", "controllers": [], "layers": 1,
     "claims": [{"text": "t", "edges": ["r:001"] * (tools.MAX_LIST_ITEMS + 1), "nodes": []}]},
    {"answer": "x", "controllers": [], "layers": 1,
     "claims": [{"text": "t", "edges": [], "nodes": ["c:ZZ000101"] * (tools.MAX_LIST_ITEMS + 1)}]},
    {"answer": "x", "controllers": [], "layers": 1,
     "claims": [{"text": "t", "edges": [], "nodes": []}] * (tools.MAX_CLAIMS + 1)},
])
def test_submit_answer_free_text_and_lists_are_bounded(kw):
    with pytest.raises(ValidationError):
        args("submit_answer", **kw)


def test_read_cypher_statement_is_bounded():
    args("read_cypher", statement="x" * tools.MAX_STATEMENT_CHARS)
    with pytest.raises(ValidationError):
        args("read_cypher", statement="x" * (tools.MAX_STATEMENT_CHARS + 1))
    with pytest.raises(ValidationError):
        args("read_cypher", statement="")


# ---- S1-harden3 N1: an id with a trailing newline is not an id ----

@pytest.mark.parametrize("bad", ["c:abc\n", "c:abc\r\n", "\nc:abc", "c:abc "])
def test_an_id_with_a_trailing_newline_or_blank_is_refused(bad):
    with pytest.raises(ValidationError):
        args("owners_of", id=bad)
    with pytest.raises(ValidationError):
        args("describe", id=bad)


def test_the_id_check_is_a_full_match_whatever_the_regex_engine_does():
    """ID_PATTERN stays ECMA-safe (it is exported to JSON schema, and \\Z is not ECMA nor Rust regex), so the Python rule is a fullmatch."""
    assert tools._id_fullmatch("c:abc") == "c:abc"
    for bad in ("c:abc\n", "c:abc\r", "c:\uff11\uff12"):
        with pytest.raises(ValueError):
            tools._id_fullmatch(bad)


# ---- S1-harden3-check nit: the AfterValidator is what holds under another regex engine ----

def test_the_id_type_refuses_a_trailing_newline_even_under_the_python_re_engine():
    """Without the AfterValidator on tools.Id, regex_engine="python-re" lets "c:abc\\n" through ("$" matches before a final newline)."""
    from pydantic import BaseModel, ConfigDict, ValidationError

    class M(BaseModel):
        model_config = ConfigDict(regex_engine="python-re")
        id: tools.Id

    assert M(id="c:abc").id == "c:abc"
    for bad in ("c:abc\n", "c:abc\r\n"):
        with pytest.raises(ValidationError):
            M(id=bad)
    # the pattern alone, under python-re, would have let it through: this is what the AfterValidator is for
    assert re.search(tools.ID_PATTERN, "c:abc\n")
