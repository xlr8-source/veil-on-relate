"""The closed vocabulary for a Person's nationality and country of residence (S1-country).

Source: the FCDO "Geographical names and information" country and territory names list on gov.uk.
Contains public sector information licensed under the Open Government Licence v3.0 (src/ubograph/data/countries.json carries the URL, the dates and the licence line). Nothing outside this vocabulary ships: a value
that is not on it is dropped, never kept as written, because free text in these two fields could hold a person's name.

Values come only from this closed list: the FCDO names, official names and citizen names (Briton and British
both stay), plus 10 UK forms (English, Welsh, Scottish, Northern Irish, England, Scotland, Wales, Northern Ireland, UK, Great Britain) that
are allowed as written, not mapped.

`nationality(raw)` and `residence(raw)` give the published form, or None. `is_nationality` and `is_residence` are the exact-form checks the
validators use. Matching of raw input folds case, spaces, full stops and the curly apostrophe to the listed spelling; an official name
without its leading "The" is written as the listed official name; the stored value is always a listed form.
"""
from __future__ import annotations

import json
import re
import unicodedata
from pathlib import Path
from typing import Any

_FILE = Path(__file__).resolve().parent / "data" / "countries.json"
_MAX_RAW = 100  # longer input cannot be a name on the list (the longest published form is under 70); it is refused before any folding

def _key(text: str) -> str:
    """The form two spellings are compared in: compatibility-folded, lower case, no full stops, one apostrophe, single spaces."""
    t = unicodedata.normalize("NFKC", text).casefold().replace("’", "'").replace(".", "")
    return re.sub(r"\s+", " ", t).strip()


def _build() -> tuple[dict[str, str], dict[str, str], dict]:
    data = json.loads(_FILE.read_text(encoding="utf-8"))
    nat: dict[str, str] = {}
    res: dict[str, str] = {}

    def put(table: dict[str, str], spelling: str, canonical: str) -> None:
        k = _key(spelling)
        if table.setdefault(k, canonical) != canonical:  # two places may never claim one spelling
            raise ValueError("countries.json: one spelling maps to two published names")

    for p in data["places"]:
        put(res, p["name"], p["name"])
    for p in data["places"]:  # an official name is a published form: kept as written, never shortened to the place name
        official = p["official_name"].strip()
        if _key(official) not in res:
            put(res, official, official)
    for p in data["places"]:  # the official name without its leading "The" is the same words: written as the listed official name
        official = p["official_name"].strip()
        bare = re.sub(r"^The\s+", "", official)
        if bare != official and _key(bare) not in res:  # a spelling that is a place name stays that place name
            put(res, bare, official)
        for c in p["citizens"]:
            put(nat, c, c)
    for kind, table in (("nationality", nat), ("residence", res)):
        for v in data["variants"][kind]:  # an allowed published form, kept as written
            put(table, v["form"], v["form"])
    return nat, res, data


_NATIONALITY_MAP, _RESIDENCE_MAP, _DATA = _build()
NATIONALITIES = frozenset([c for p in _DATA["places"] for c in p["citizens"]] + [v["form"] for v in _DATA["variants"]["nationality"]])
RESIDENCES = frozenset([p["name"] for p in _DATA["places"]] + [p["official_name"].strip() for p in _DATA["places"]]
                       + [v["form"] for v in _DATA["variants"]["residence"]])
SOURCE = _DATA["source"]


def _lookup(table: dict[str, str], raw: Any) -> str | None:
    if not isinstance(raw, str) or not raw.strip() or len(raw) > _MAX_RAW:
        return None
    return table.get(_key(raw))


def nationality(raw: Any) -> str | None:
    """The published citizen name for `raw`, or None when it is not on the list (or is not text)."""
    return _lookup(_NATIONALITY_MAP, raw)


def residence(raw: Any) -> str | None:
    """The published country or territory name for `raw`, or None when it is not on the list (or is not text)."""
    return _lookup(_RESIDENCE_MAP, raw)


def is_nationality(value: Any) -> bool:
    """True only for the exact published form of a citizen name."""
    return isinstance(value, str) and value in NATIONALITIES


def is_residence(value: Any) -> bool:
    """True only for the exact published form of a country or territory name."""
    return isinstance(value, str) and value in RESIDENCES
