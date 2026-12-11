import importlib
import inspect
import logging

import pytest

from ubograph import cli, stubs

import canary

BULK = ["verify-public"]
LANE2 = ["build-store", "stats", "tool", "ask", "replay", "eval", "mcp", "golden", "web-analytics"]
ALL = BULK + LANE2 + ["setup"]


def test_dispatch_table_is_fixed():
    assert sorted(cli.COMMANDS) == sorted(ALL)
    assert len(cli.COMMANDS) == 11
    assert not {"stage", "fetch", "ingest", "register"} & set(cli.COMMANDS)


@pytest.mark.parametrize("cmd", ALL)
def test_handler_exists_and_has_the_final_signature(cmd):
    module_name, func_name = cli.COMMANDS[cmd].split(":")
    fn = getattr(importlib.import_module(module_name), func_name)
    params = list(inspect.signature(fn).parameters)
    assert params == ["argv"]


def _load(cmd):
    module_name, func_name = cli.COMMANDS[cmd].split(":")
    return getattr(importlib.import_module(module_name), func_name)


# Only handlers that still carry the @stub mark are expected to exit 3. A lane that implements one deletes the `@stub`
# line in its own module and this list shrinks by itself: no line of this file changes.
STILL_STUBS = [c for c in ALL if stubs.is_stub(_load(c))]


@pytest.mark.parametrize("cmd", STILL_STUBS)
def test_stub_exits_with_not_implemented(cmd, capsys):
    code = cli.main([cmd])
    err = capsys.readouterr().err
    assert code == cli.EXIT_NOT_IMPLEMENTED == 3
    assert "not implemented" in err and cmd in err
    assert "Traceback" not in err


def test_argv_is_passed_to_the_handler(monkeypatch, capsys):
    got = {}

    def fake(argv):
        got["argv"] = argv
        return 0

    monkeypatch.setitem(cli.COMMANDS, "stats", "test_cli:_fake_handler")
    monkeypatch.setattr("test_cli._fake_handler", fake, raising=False)
    assert cli.main(["stats", "--store", "store/demo"]) == 0
    assert got["argv"] == ["--store", "store/demo"]


def test_unknown_command_and_help(capsys):
    assert cli.main(["nope"]) == 2
    assert "unknown command" in capsys.readouterr().err
    assert cli.main([]) == 2
    assert cli.main(["--help"]) == 0
    out = capsys.readouterr().out
    for cmd in ALL:
        assert cmd in out


def test_debug_flag_is_global_and_stripped(monkeypatch):
    seen = {}

    def fake(argv):
        seen["argv"] = argv
        seen["debug"] = logging.getLogger().level
        return 0

    monkeypatch.setitem(cli.COMMANDS, "stats", "test_cli:_fake_handler")
    monkeypatch.setattr("test_cli._fake_handler", fake, raising=False)
    assert cli.main(["--debug", "stats", "x"]) == 0
    assert seen["argv"] == ["x"]


def test_unexpected_error_is_redacted_and_has_no_traceback_without_debug(monkeypatch, capsys):
    def boom(argv):
        raise RuntimeError("upstream echoed " + canary.CANARY_ANTHROPIC)

    monkeypatch.setitem(cli.COMMANDS, "stats", "test_cli:_fake_handler")
    monkeypatch.setattr("test_cli._fake_handler", boom, raising=False)
    code = cli.main(["stats"])
    err = capsys.readouterr().err
    assert code == 1
    assert canary.CANARY_ANTHROPIC not in err and "Traceback" not in err and "<secret>" in err


def test_traceback_with_debug_is_redacted(monkeypatch, capsys):
    def boom(argv):
        raise RuntimeError("upstream echoed " + canary.CANARY_ANTHROPIC)

    monkeypatch.setitem(cli.COMMANDS, "stats", "test_cli:_fake_handler")
    monkeypatch.setattr("test_cli._fake_handler", boom, raising=False)
    code = cli.main(["--debug", "stats"])
    err = capsys.readouterr().err
    assert code == 1 and "Traceback" in err and canary.CANARY_ANTHROPIC not in err


def test_secret_leak_exits_2_without_value(monkeypatch, capsys):
    from ubograph import config

    def leak(argv):
        raise config.SecretLeak("replay writer")

    monkeypatch.setitem(cli.COMMANDS, "stats", "test_cli:_fake_handler")
    monkeypatch.setattr("test_cli._fake_handler", leak, raising=False)
    assert cli.main(["stats"]) == 2
    assert "replay writer" in capsys.readouterr().err
