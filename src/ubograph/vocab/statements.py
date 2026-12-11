"""Closed vocabulary for the invented fixture's PSC-style statement codes.

The fixture maps a fixed list of 18 codes and the explicitly accepted partnership variants. Unknown codes map to `other` and are counted;
free text and any linked person name are never read. `UNVERIFIED` marks accepted values that the fixture scenarios do not exercise.
The misspelling `signficant` is retained because it is part of the chosen vocabulary.
"""
from __future__ import annotations

from collections import Counter
from typing import Iterable

CODES: tuple[str, ...] = (
    "all-beneficial-owners-identified",
    "at-least-one-beneficial-owner-unidentified",
    "awaiting-confirmation-from-psc",
    "no-beneficial-owner-identified",
    "no-individual-or-entity-with-signficant-control",
    "no-individual-or-entity-with-signficant-control-partnership",
    "nobody-has-become-or-ceased-to-be-a-beneficial-owner",
    "psc-contacted-but-no-response",
    "psc-contacted-but-no-response-partnership",
    "psc-details-not-confirmed",
    "psc-exists-but-not-identified",
    "psc-has-failed-to-confirm-changed-details",
    "psc-has-failed-to-confirm-changed-details-partnership",
    "restrictions-notice-issued-to-psc",
    "restrictions-notice-issued-to-psc-partnership",
    "somebody-has-become-or-ceased-to-be-a-beneficial-owner",
    "steps-to-find-psc-not-yet-completed",
    "steps-to-find-psc-not-yet-completed-partnership",
)
OTHER = "other"
PARTNERSHIP = "-partnership"

# The 7 statements that have a "-partnership" form in the public enumeration.
PARTNERSHIP_BASES: frozenset[str] = frozenset({
    "no-individual-or-entity-with-signficant-control",
    "psc-exists-but-not-identified",
    "psc-details-not-confirmed",
    "steps-to-find-psc-not-yet-completed",
    "psc-contacted-but-no-response",
    "psc-has-failed-to-confirm-changed-details",
    "restrictions-notice-issued-to-psc",
})
# Accepted beyond the 18 (orchestrator ruling, S1a-fix2): it maps to itself and counts as undisclosed. CODES stays the design's 18.
EXTRA_ACCEPTED: frozenset[str] = frozenset({
    "information-not-provided-for-at-least-one-beneficial-owner",
    "at-least-one-beneficial-owner-unidentified-and-information-not-provided-for-at-least-one-beneficial-owner",
})
# Every code that maps to itself: the 18, the partnership form of each of the 7 bases, and the extra accepted codes.
ACCEPTED: frozenset[str] = frozenset(CODES) | frozenset(b + PARTNERSHIP for b in PARTNERSHIP_BASES) | EXTRA_ACCEPTED
# Accepted by the mapping, but not covered by fixture scenarios yet.
UNVERIFIED: frozenset[str] = frozenset({
    "psc-contacted-but-no-response-partnership",
    "psc-has-failed-to-confirm-changed-details-partnership",
    "restrictions-notice-issued-to-psc-partnership",
    "steps-to-find-psc-not-yet-completed-partnership",
    "psc-exists-but-not-identified-partnership",
    "psc-details-not-confirmed-partnership",
    "information-not-provided-for-at-least-one-beneficial-owner",
    "at-least-one-beneficial-owner-unidentified-and-information-not-provided-for-at-least-one-beneficial-owner",
})

# Statements that say a controller exists or may exist but is not shown (design 6.1). Tools say "reported controller".
UNDISCLOSED: frozenset[str] = frozenset({
    "psc-exists-but-not-identified",
    "psc-details-not-confirmed",
    "psc-contacted-but-no-response",
    "awaiting-confirmation-from-psc",
    "steps-to-find-psc-not-yet-completed",
    "at-least-one-beneficial-owner-unidentified",
    "no-beneficial-owner-identified",
    "psc-has-failed-to-confirm-changed-details",
    "restrictions-notice-issued-to-psc",
    "information-not-provided-for-at-least-one-beneficial-owner",
    "at-least-one-beneficial-owner-unidentified-and-information-not-provided-for-at-least-one-beneficial-owner",
})

_KNOWN = ACCEPTED


def map_statement(raw: object, unknown: Counter | None = None) -> str:
    """One raw statement code to one of the 18 codes, else `other`. Never raises. Unknown text is counted, never kept."""
    s = raw.strip().lower() if isinstance(raw, str) else ""
    if s in _KNOWN:
        return s
    if unknown is not None and isinstance(raw, str) and s:
        unknown[s] += 1
    return OTHER


def is_verified(code: object) -> bool:
    """True for an accepted, verified fixture code; false for unverified codes and other text."""
    return isinstance(code, str) and code in ACCEPTED and code not in UNVERIFIED


def map_statements(raw: Iterable[object] | str | None, unknown: Counter | None = None) -> list[str]:
    """The `Company.statements` list: mapped, de-duplicated, sorted. A missing value (None, a blank code) is dropped
    unless it was a non-blank unknown, which becomes `other`. A single string is one code, never a list of characters."""
    if isinstance(raw, str):
        raw = [raw]
    elif not isinstance(raw, (list, tuple, set, frozenset)) and raw is not None:
        raw = []
    out: set[str] = set()
    for r in raw or []:
        if r is None or (isinstance(r, str) and not r.strip()):
            continue
        out.add(map_statement(r, unknown))
    return sorted(out)


def _base(code: str) -> str:
    """`X-partnership` reads as `X` when X is one of the 7 partnership bases; any other code reads as itself."""
    if code.endswith(PARTNERSHIP) and code[: -len(PARTNERSHIP)] in PARTNERSHIP_BASES:
        return code[: -len(PARTNERSHIP)]
    return code


def is_undisclosed(codes: Iterable[str] | str | None) -> bool:
    """True when a code says a controller exists or may exist but is not shown. A partnership variant counts like its base."""
    if isinstance(codes, str):
        codes = [codes]
    return any(isinstance(c, str) and _base(c) in UNDISCLOSED for c in (codes or []))
