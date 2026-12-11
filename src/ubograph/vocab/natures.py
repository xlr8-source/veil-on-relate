"""Register-style vocabulary: PSC `natures_of_control` strings to edge strength, bands and held_via (design 4.1).

The strings are a public UK register vocabulary (80 distinct values seen, and the set is not closed), so the mapping is total:
whatever comes in, the answer is a valid band list and a strength from 0 to 3, nothing raises, and a string whose base we do
not know is counted by its text so the build report can list it.

Rules (written new for this project):
- Strip the entity suffix from the end (`-limited-liability-partnership` is `llp`, `-registered-overseas-entity` is
  `overseas_entity`), then the how-suffix (`-as-control-over-trust`, `-as-control-over-firm`, `-as-firm`, `-as-trust`).
  Matching is on the whole remaining string, never on a substring.
- The BASE sets the band and the strength. A suffix never changes either. `held_via` is the how-suffix (`direct` when there is
  none) plus the entity suffix when there is one.
- strength: 3 for shares or votes 75 to 100, 2 for 50 to 75, 1 for 25 to 50, appoint directors or significant influence, else 0.
- LLP rule (orchestrator ruling, S1a-fix): right to share surplus assets of an LLP `<band>` is the same band and strength as
  owning shares `<band>`; the right to appoint and remove members is the right to appoint directors.
- S1a-fix2: partnership surplus assets are the shares band, appoint-and-remove a person is appoint directors (strength 1).
- S1a-sec: overseas-entity "more than 25 percent" maps to the contract bands shares_more_than_25 / votes_more_than_25.
- Strength is snapshot.strength_of(bands), the contract's own rule; this module keeps no band table of its own.
- The only known bases left at strength 0 are the four `registered-owner-as-nominee-*` ones: band `other`, NOT counted as unknown.
"""
from __future__ import annotations

from collections import Counter
from dataclasses import dataclass
from typing import Iterable

from ..snapshot import BANDS, HELD_VIA, strength_of

_ENTITY_SUFFIX = (
    ("-limited-liability-partnership", "llp"),
    ("-registered-overseas-entity", "overseas_entity"),
)
_HOW_SUFFIX = (
    ("-as-control-over-trust", "control_over_trust"),
    ("-as-control-over-firm", "control_over_firm"),
    ("-as-firm", "firm"),
    ("-as-trust", "trust"),
)

# base -> band. The strength of a base is the contract's snapshot.strength_of([band]), never a number kept here.
_BANDED: dict[str, str] = {}
for _label, _prefix in (("shares", "ownership-of-shares"), ("votes", "voting-rights")):
    for _lo, _hi in ((25, 50), (50, 75), (75, 100)):
        _BANDED["%s-%d-to-%d-percent" % (_prefix, _lo, _hi)] = "%s_%d_%d" % (_label, _lo, _hi)
_BANDED["right-to-appoint-and-remove-directors"] = "appoints_directors"
_BANDED["significant-influence-or-control"] = "significant_influence"
# S1a-fix ruling: the LLP forms read like their company twins. The right to share surplus assets of an LLP is the same band as
# owning that share of the company, and the right to appoint or remove members is the right to appoint directors. The base
# sets band and strength whatever the entity suffix, so no LLP nature is 0 unless its company twin is.
for _lo, _hi in ((25, 50), (50, 75), (75, 100)):
    _BANDED["right-to-share-surplus-assets-%d-to-%d-percent" % (_lo, _hi)] = "shares_%d_%d" % (_lo, _hi)
_BANDED["right-to-appoint-and-remove-members"] = "appoints_directors"
# S1a-fix2 rulings: the partnership surplus-assets forms are the shares band like their LLP twins, and the right to appoint and
# remove a person is the right to appoint directors.
for _lo, _hi in ((25, 50), (50, 75), (75, 100)):
    _BANDED["part-right-to-share-surplus-assets-%d-to-%d-percent" % (_lo, _hi)] = "shares_%d_%d" % (_lo, _hi)
_BANDED["right-to-appoint-and-remove-person"] = "appoints_directors"
# S1a-sec: overseas-entity "more than 25 percent" holders have the contract's own bands (2501..10000, strength 1).
_BANDED["ownership-of-shares-more-than-25-percent"] = "shares_more_than_25"
_BANDED["voting-rights-more-than-25-percent"] = "votes_more_than_25"

# Bases seen in the public data that still have no band: the registered owner as nominee. Known, so not "unknown"; strength 0,
# band other (design 4.1: a nominee is not itself a controller).
_KNOWN_OTHER = frozenset(
    "registered-owner-as-nominee-%s-%s" % (who, where)
    for who in ("person", "another-entity") for where in ("england-wales", "scotland")
)

_UNKNOWN_KEY = "<not a string>"


@dataclass(frozen=True)
class Nature:
    strength: int
    bands: tuple[str, ...]
    held_via: tuple[str, ...]
    known: bool


_UNKNOWN = Nature(0, ("other",), ("direct",), False)


def parse_nature(raw: object, unknown: Counter | None = None) -> Nature:
    """One nature string to a `Nature`. Never raises. A string whose base is unknown is counted in `unknown` (by text)."""
    s = raw.strip().lower() if isinstance(raw, str) else ""
    rest = s
    entity = None
    for suffix, via in _ENTITY_SUFFIX:
        if rest.endswith(suffix):
            rest, entity = rest[: -len(suffix)], via
            break
    how = "direct"
    for suffix, via in _HOW_SUFFIX:
        if rest.endswith(suffix):
            rest, how = rest[: -len(suffix)], via
            break
    if rest in _BANDED:
        band = _BANDED[rest]
    elif rest in _KNOWN_OTHER:
        band = "other"
    else:
        if unknown is not None:
            key = s if isinstance(raw, str) else _UNKNOWN_KEY
            if key:
                unknown[key] += 1
        return _UNKNOWN
    held = (how,) + ((entity,) if entity else ())
    return Nature(strength_of([band]), (band,), held, True)


def edge_from_natures(natures: Iterable[object] | str | None, unknown: Counter | None = None) -> dict:
    """The CONTROLS fields of one PSC record: strongest strength, union of bands and held_via in contract order.

    No usable nature gives strength 0, bands ["other"], held_via ["direct"] (the snapshot needs at least one of each).
    """
    if isinstance(natures, str):  # one string is one nature, never a list of characters
        natures = [natures]
    elif not isinstance(natures, (list, tuple, set, frozenset)) and natures is not None:
        natures = []
    parsed = [parse_nature(n, unknown) for n in (natures or []) if not (isinstance(n, str) and not n.strip())]
    if not parsed:
        return {"strength": 0, "bands": ["other"], "held_via": ["direct"]}
    bands = {b for p in parsed for b in p.bands}
    held = {h for p in parsed for h in p.held_via}
    return {
        "strength": max(p.strength for p in parsed),
        "bands": [b for b in BANDS if b in bands],
        "held_via": [h for h in HELD_VIA if h in held],
    }
