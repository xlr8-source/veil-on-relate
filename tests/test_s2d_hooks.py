"""Hooks for the S2d test of the MCP rule (design 15.5.3 item 8, option A):
"the MCP server never reveals, returns or sends a key, and makes no outbound call that uses one".

S2d writes its test like this (the three helpers all live in S0 files, so S2d edits none of them):

    def test_mcp_server_never_touches_a_key(no_outbound_calls):
        with config.forbid_reveal():
            payloads = run_the_server_and_call_every_tool()      # S2d code
        config.assert_clean(payloads, "mcp tool results")         # never returns a key
        assert config.reveal_calls() == before                    # never reveals one

This file proves the helpers work.
"""
import socket
import urllib.request

import pytest

from ubograph import config

import canary


@pytest.mark.network
def test_no_outbound_calls_blocks_sockets_and_urllib(no_outbound_calls):
    with pytest.raises(AssertionError, match="outbound"):
        socket.create_connection(("example.invalid", 80), timeout=1)
    with pytest.raises(AssertionError, match="outbound"):
        socket.socket().connect(("127.0.0.1", 9))
    with pytest.raises(AssertionError, match="outbound"):
        socket.getaddrinfo("example.invalid", 80)
    with pytest.raises(AssertionError, match="outbound"):
        urllib.request.urlopen("http://example.invalid/", timeout=1)


def test_outbound_attempts_are_recorded(no_outbound_calls):
    with pytest.raises(AssertionError):
        socket.getaddrinfo("example.invalid", 80)
    assert no_outbound_calls == ["getaddrinfo"]


def test_helpers_together_for_the_mcp_rule(no_outbound_calls):
    before = config.reveal_calls()
    key = config.secret("ANTHROPIC_API_KEY")  # allowed: the lazy guard and any caller may hold the wrapper
    with config.forbid_reveal():
        payload = {"ok": True, "data": {"note": "no key here"}}
        config.assert_clean(payload, "tool result")
        with pytest.raises(config.SecretLeak):
            key.reveal()
    assert config.reveal_calls() == before and no_outbound_calls == []
    with pytest.raises(config.SecretLeak):
        config.assert_clean({"data": canary.CANARY_ANTHROPIC}, "tool result")
