"""Key file read/write/status and the Settings panel functions (design 15.3.4 and 15.4). S0 ships signatures; S2f fills in.

Probe results use fixed messages only and never include an upstream response body.
"""
from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path
from .stubs import stub


@dataclass(frozen=True)
class ProbeResult:
    ok: bool
    code: str  # ok | rejected | model_not_found | bad_request | unsupported | unreachable | rate_limited
    http: int | None
    detail: str  # from the fixed message table only, never from an upstream body


@stub
def status() -> dict:
    """The GET /api/settings payload. Never contains a secret value, not even a masked part."""
    raise NotImplementedError("keys.status")


@stub
def validate(values: dict[str, str]) -> dict[str, ProbeResult]:
    """One probe call per provider group present. Saves nothing."""
    raise NotImplementedError("keys.validate")


@stub
def save(set: dict[str, str], unset: list[str], *, verify: bool = True) -> dict:  # noqa: A002 - name fixed by the contract
    """Validate, then write_env. Returns status()."""
    raise NotImplementedError("keys.save")


@stub
def write_env(path: str | Path, updates: dict[str, str | None]) -> None:
    """Atomic, owner-only write of managed lines in .env (15.3.4). None removes the line."""
    raise NotImplementedError("keys.write_env")
