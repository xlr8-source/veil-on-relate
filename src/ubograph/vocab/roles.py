"""Register-style vocabulary: officer role values to role_class, corporate and nominee (design 4.1, 14.1.1).

The role is a public vocabulary, not personal data. The table is `data/officer_roles.csv`
(`role,role_class,corporate,nominee`, the last two as 1 or 0). An unknown role maps to class `other`, is counted by text and
never raises. The values are the `officer_role` enumeration of the public UK register api-enumerations (checked 14 Nov 2026,
including `manager-of-an-eeig` and the corporate partner forms). For an unknown role only the words in its name are read: a `corporate-` prefix makes it corporate and a
`nominee-` word makes it a nominee; its class stays `other`.
"""
from __future__ import annotations

from collections import Counter
from dataclasses import dataclass
from functools import lru_cache

from ..snapshot import ROLE_CLASSES  # re-exported: the five classes of the snapshot contract
from .registers import data_rows

__all__ = ["ROLE_CLASSES", "Role", "classify_role", "is_corporate_role"]


@dataclass(frozen=True)
class Role:
    role_class: str
    corporate: bool
    nominee: bool
    known: bool


@lru_cache(maxsize=None)
def _table() -> dict[str, Role]:
    out: dict[str, Role] = {}
    for r in data_rows("officer_roles.csv"):
        if r["role_class"] not in ROLE_CLASSES:
            raise ValueError("officer_roles.csv: bad role_class for %s" % r["role"])
        out[r["role"]] = Role(r["role_class"], r["corporate"] == "1", r["nominee"] == "1", True)
    return out


def classify_role(raw: object, unknown: Counter | None = None) -> Role:
    """One `officer_role` value to a `Role`. Never raises."""
    s = raw.strip().lower() if isinstance(raw, str) else ""
    hit = _table().get(s)
    if hit is not None:
        return hit
    if unknown is not None and s:
        unknown[s] += 1
    words = s.split("-") if s else []
    return Role("other", bool(words) and words[0] == "corporate", "nominee" in words, False)


def is_corporate_role(raw: object) -> bool:
    """The role part of the corporate test (14.1.1): a `corporate-` role. The `identification` part is the caller's."""
    return classify_role(raw).corporate
