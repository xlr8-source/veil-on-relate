"""Skeleton markers (S0). A function that still raises NotImplementedError carries `@stub`.

How a lane marks a function as implemented: delete the `@stub` line above it (and the import if it was the last use) in
the lane's own source file, then write the body. Nothing else changes: the stub tests are table-driven from this registry,
so they stop expecting NotImplementedError from it by themselves, and the CLI test stops expecting exit 3 for it.

The registry fills at import time, so it only ever lists functions that are still stubs.
"""
from __future__ import annotations

from typing import Callable, TypeVar

F = TypeVar("F", bound=Callable)

_REGISTRY: list[Callable] = []


def stub(fn: F) -> F:
    fn.__ubograph_stub__ = True  # type: ignore[attr-defined]
    _REGISTRY.append(fn)
    return fn


def is_stub(fn: Callable) -> bool:
    return getattr(fn, "__ubograph_stub__", False) is True


def registered() -> tuple[Callable, ...]:
    return tuple(_REGISTRY)
