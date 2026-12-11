"""`ubograph setup` (design 15.3). S0 ships the entry; S2f writes the handler.

There is NO flag that takes a key value: keys come from a hidden prompt or the process environment only.
"""
from __future__ import annotations

from .stubs import stub


@stub
def run(argv: list[str]) -> int:
    raise NotImplementedError("setup")
