import ast
import inspect
from pathlib import Path

import pytest

import ubograph

from ubograph import keys, privacy, setup_cmd, store, stubs, tools, door


def params(fn):
    return list(inspect.signature(fn).parameters)


def test_store_api_signatures():
    assert params(store.Store.open) == ["path", "read_only"]
    assert params(store.Store.from_snapshot_memory) == ["snapshot_dir"]
    assert params(store.Store.query) == ["self", "name", "params", "tokens"]
    assert params(store.Store.run_cypher) == ["self", "text", "params", "row_cap"]
    assert params(store.Store.meta) == ["self"]
    assert params(store.Store.close) == ["self"]
    assert params(store.build_store) == ["snapshot_dir", "out_dir", "batch", "overwrite"]
    assert [f.name for f in __import__("dataclasses").fields(store.QueryRun)] == \
           ["name", "text", "params", "rows", "elapsed_ms"]


def _import_every_module():
    """Import every module of the package so each @stub decorator has run (the registry fills at import time)."""
    import importlib
    import pkgutil

    import ubograph

    for info in pkgutil.walk_packages(ubograph.__path__, "ubograph."):
        importlib.import_module(info.name)


def _dummy_call(fn):
    """Call fn with None for every parameter that has no default (a stub raises before it looks at any argument)."""
    args, kwargs = [], {}
    for name, p in inspect.signature(fn).parameters.items():
        if p.default is not inspect.Parameter.empty or p.kind in (p.VAR_POSITIONAL, p.VAR_KEYWORD):
            continue
        if p.kind is p.KEYWORD_ONLY:
            kwargs[name] = None
        else:
            args.append(None)
    return fn(*args, **kwargs)


def test_every_registered_stub_raises_not_implemented():
    """Table-driven from the registry: a lane implements a function by deleting its `@stub` line in its OWN source file.
    This test then stops seeing it. No line of this file changes."""
    _import_every_module()
    for fn in stubs.registered():  # an empty registry is the goal, so it is not an error
        assert stubs.is_stub(fn)
        with pytest.raises(NotImplementedError):
            _dummy_call(fn)


def test_stub_decorator_marks_and_registers(monkeypatch):
    monkeypatch.setattr(stubs, "_REGISTRY", [])

    @stubs.stub
    def f(x):
        raise NotImplementedError("f")

    def g(x):
        return x

    assert f.__ubograph_stub__ is True and stubs.is_stub(f) and not stubs.is_stub(g)
    assert stubs.registered() == (f,)


def test_an_implemented_function_is_not_in_the_registry(monkeypatch):
    """What a lane does: remove the decorator. The registry is rebuilt at import, so the entry is simply gone."""
    monkeypatch.setattr(stubs, "_REGISTRY", [])

    def implemented(argv):
        return 0

    assert not stubs.is_stub(implemented) and stubs.registered() == ()


def _raises_not_implemented(fn_node):
    """True when the function's own body (not a nested def or class) contains `raise NotImplementedError...`."""
    todo = list(fn_node.body)
    while todo:
        node = todo.pop()
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef, ast.Lambda)):
            continue
        if isinstance(node, ast.Raise) and node.exc is not None:
            exc = node.exc.func if isinstance(node.exc, ast.Call) else node.exc
            if isinstance(exc, ast.Name) and exc.id == "NotImplementedError":
                return True
        todo.extend(ast.iter_child_nodes(node))
    return False


def _is_stub_decorated(fn_node):
    for d in fn_node.decorator_list:
        d = d.func if isinstance(d, ast.Call) else d
        if (isinstance(d, ast.Name) and d.id == "stub") or (isinstance(d, ast.Attribute) and d.attr == "stub"):
            return True
    return False


def test_stub_mark_and_not_implemented_always_agree():
    """Source scan, no per-function list: every function that raises NotImplementedError carries @stub, and every
    @stub function raises it. True with 13 stubs, true with none, so no lane ever edits this test."""
    src = Path(ubograph.__file__).parent
    problems = []
    for path in sorted(src.rglob("*.py")):
        if path.name == "stubs.py":
            continue
        tree = ast.parse(path.read_text(encoding="utf-8"))
        for node in ast.walk(tree):
            if not isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
                continue
            raises, marked = _raises_not_implemented(node), _is_stub_decorated(node)
            if raises and not marked:
                problems.append("%s:%s raises NotImplementedError without @stub" % (path.name, node.name))
            if marked and not raises:
                problems.append("%s:%s has @stub but does not raise NotImplementedError" % (path.name, node.name))
    assert not problems, problems


def test_the_scan_catches_both_mismatches():
    """The scan itself is tested on two small snippets, so it cannot pass by finding nothing."""
    tree = ast.parse("@stub\ndef a():\n    return 1\n\ndef b():\n    raise NotImplementedError('b')\n"
                     "@stubs.stub\ndef c():\n    raise NotImplementedError\n")
    a, b, c = tree.body
    assert _is_stub_decorated(a) and not _raises_not_implemented(a)
    assert not _is_stub_decorated(b) and _raises_not_implemented(b)
    assert _is_stub_decorated(c) and _raises_not_implemented(c)


def test_keys_contract():
    assert [f.name for f in __import__("dataclasses").fields(keys.ProbeResult)] == ["ok", "code", "http", "detail"]
    assert params(keys.save) == ["set", "unset", "verify"]
    assert params(keys.write_env) == ["path", "updates"]
    assert params(setup_cmd.run) == ["argv"]


def test_door_contract():
    assert door.SITE_ARMS == frozenset({"graph"})
    assert [f.name for f in __import__("dataclasses").fields(door.DoorCfg)] == \
           ["model", "max_tokens", "prompt_version", "tool_schema", "stores"]
    assert params(door.validate_turn) == ["payload", "cfg", "sig_key", "body_bytes"]
    assert params(door.upstream_request) == ["payload", "cfg"]
    assert params(door.turn_cache_key) == ["store_sha", "upstream"]
    assert params(door.turn_sig) == ["sig_key", "store_sha", "arm", "messages"]
    assert params(door.cost_micro_usd) == ["usage", "prices"]
    assert params(door.project_fragment) == ["number", "profile", "psc_items", "officer_items", "person_key",
                                             "fetched_at"]


def test_other_signatures():
    assert params(privacy.verify_public) == ["snapshot_dir", "strict"]
    assert params(tools.call_tool) == ["store", "name", "args"]
