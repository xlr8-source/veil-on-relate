"""Test isolation (design 9 and 15.1, 15.5).

Every test runs with HOME, UBOGRAPH_DATA_DIR and UBOGRAPH_ENV_FILE pointing into a tmp folder, so no
test can reach the owner's local data directory, .env or key files. The canary keys are
planted in the process environment for every test. After the session, a scan fails the whole run if
a canary form is found in any file under pytest's base temp dir or the repo's output folders.
"""
from __future__ import annotations

import os
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))
import canary  # noqa: E402

REPO = Path(__file__).resolve().parent.parent
_ENV_NAMES = (
    "ANTHROPIC_API_KEY", "OPENAI_API_KEY", "UBOGRAPH_PROVIDER",
    "UBOGRAPH_MODEL", "OPENAI_BASE_URL", "UBOGRAPH_DATA_DIR", "UBOGRAPH_ENV_FILE",
    "UBOGRAPH_OPENAI_TOKENS_PARAM", "UBOGRAPH_OPENAI_NO_TEMPERATURE",
)
_state: dict[str, Path | None] = {"basetemp": None}


@pytest.fixture(scope="session", autouse=True)
def _record_basetemp(tmp_path_factory):
    _state["basetemp"] = tmp_path_factory.getbasetemp()
    yield


@pytest.fixture(autouse=True)
def isolated_env(tmp_path, monkeypatch):
    home = tmp_path / "home"
    home.mkdir()
    for name in _ENV_NAMES:
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("HOME", str(home))
    monkeypatch.setenv("UBOGRAPH_DATA_DIR", str(tmp_path / "data"))
    monkeypatch.setenv("UBOGRAPH_ENV_FILE", str(tmp_path / "cfg" / ".env"))
    for name, value in canary.CANARIES.items():
        monkeypatch.setenv(name, value)
    from ubograph import config

    config.reset_state()
    yield
    config.reset_state()


@pytest.fixture
def no_outbound_calls(monkeypatch):
    """Any attempt to resolve a host or open a socket raises AssertionError. Yields the list of attempts (names only).
    S2d uses it to prove the MCP server makes no outbound call that uses a key (design 15.5.3 item 8)."""
    import socket

    attempts: list[str] = []

    def blocked(name):
        def refuse(*args, **kwargs):
            attempts.append(name)
            raise AssertionError("outbound network call attempted: %s" % name)

        return refuse

    for attr in ("create_connection", "getaddrinfo", "gethostbyname"):
        monkeypatch.setattr(socket, attr, blocked(attr))
    for attr in ("connect", "connect_ex"):
        monkeypatch.setattr(socket.socket, attr, blocked("socket." + attr))
    yield attempts


@pytest.fixture
def scrubbed_env(monkeypatch):
    """No key names at all in the environment (the no-key mode)."""
    for name in canary.CANARIES:
        monkeypatch.delenv(name, raising=False)


def pytest_sessionfinish(session, exitstatus):
    roots = [REPO / d for d in ("snapshots", "store", "runs", "eval", "contracts/golden")]
    if _state["basetemp"] is not None:
        roots.insert(0, _state["basetemp"])
    hits = canary.scan_dirs(roots)
    if hits:
        sys.stderr.write("\nCANARY LEAK: a canary key form was found in %d file(s):\n" % len(hits))
        for h in hits:
            sys.stderr.write("  %s\n" % h)
        session.exitstatus = int(pytest.ExitCode.TESTS_FAILED)
