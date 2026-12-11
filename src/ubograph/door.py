"""Python reference of the Worker logic (design 14.3.4). S0 ships the final signatures; S2e builds them."""
from __future__ import annotations

from dataclasses import dataclass
from .stubs import stub

SITE_ARMS: frozenset[str] = frozenset({"graph"})


@dataclass(frozen=True)
class DoorCfg:
    model: str
    max_tokens: int
    prompt_version: str
    tool_schema: str
    stores: frozenset[str]


@stub
def validate_turn(payload: dict, cfg: DoorCfg, *, sig_key: bytes, body_bytes: int) -> dict | None:
    """Returns {"code", "http", "message"} for the first failure, or None."""
    raise NotImplementedError("door.validate_turn")


@stub
def upstream_request(payload: dict, cfg: DoorCfg) -> dict:
    """= loop.build_request("graph", payload["messages"], ...)."""
    raise NotImplementedError("door.upstream_request")


@stub
def turn_cache_key(store_sha: str, upstream: dict) -> str:
    raise NotImplementedError("door.turn_cache_key")


@stub
def turn_sig(sig_key: bytes, store_sha: str, arm: str, messages: list[dict]) -> str:
    raise NotImplementedError("door.turn_sig")


@stub
def cost_micro_usd(usage: dict, prices: dict) -> int:
    """Ints only."""
    raise NotImplementedError("door.cost_micro_usd")


@stub
def project_fragment(number: str, profile: dict, psc_items: list[dict], officer_items: list[dict], *,
                     person_key: bytes, fetched_at: str) -> dict:
    raise NotImplementedError("door.project_fragment")
