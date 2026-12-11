"""Register-style vocabulary. Number prefixes real registers use, so a test proves no invented number takes one.

Country class of a corporate owner (design 3.3): `uk`, `cd_ot`, `foreign` or `unknown`.

Inputs are the free text a company filed in `identification.country_registered` and `place_registered`. That text is a long
tail (misspellings, state names, placeholders), so:
- the country decides when it is present; the register place is read only when the country is missing;
- a match is a WHOLE phrase, never a substring ("Jersey City" is not Jersey);
- a placeholder ("N/A", "None", "-") counts as missing;
- anything unmatched is `unknown`. Nothing is guessed, and the three country tables never overlap.

Tables (`src/ubograph/data/`): country and territory names and register-style place vocabulary, with additions reviewed from build reports.
"""
from __future__ import annotations

import csv
import re
import unicodedata
from functools import lru_cache
from importlib import resources

from ..names import is_mark

_NON_ALNUM = re.compile(r"[^A-Z0-9]+")

# Text that means "no value". Whole phrase after norm_phrase.
_PLACEHOLDERS = frozenset({
    "N A", "NA", "NONE", "NIL", "NULL", "NOT APPLICABLE", "NOT KNOWN", "UNKNOWN", "NOT STATED", "NOT SPECIFIED",
    "NOT PROVIDED", "NOT AVAILABLE", "NOT GIVEN", "TBC", "TBA", "OTHER", "OTHERS", "NONE APPLICABLE",
})


def norm_phrase(text: object) -> str:
    """Upper-case, marks dropped, `&` as AND, anything outside A-Z0-9 as one space, trimmed. Not a string gives ''."""
    if not isinstance(text, str):
        return ""
    s = unicodedata.normalize("NFKD", text)
    s = "".join(ch for ch in s if not is_mark(ord(ch)))
    s = s.upper().replace("&", " AND ").replace("'", "").replace("’", "")
    return " ".join(_NON_ALNUM.sub(" ", s).split())


def data_rows(name: str) -> list[dict[str, str]]:
    """Rows of one CSV in the package data folder."""
    folder = "vocab" if name == "number_prefixes.csv" else "data"
    with resources.files("ubograph").joinpath(folder, name).open("r", encoding="utf-8", newline="") as f:
        return list(csv.DictReader(f))


@lru_cache(maxsize=None)
def _table(name: str, column: str) -> frozenset[str]:
    return frozenset(norm_phrase(r[column]) for r in data_rows(name) if r[column].strip())


def _countries() -> dict[str, frozenset[str]]:
    return {
        "uk": _table("uk_names.csv", "name"),
        "cd_ot": _table("cd_ot.csv", "name"),
        "foreign": _table("foreign_countries.csv", "name"),
    }


def is_placeholder(text: object) -> bool:
    n = norm_phrase(text)
    return n == "" or n in _PLACEHOLDERS or not re.search(r"[A-Z0-9]", n)


def is_real_number(text: object) -> bool:
    """True when `text` can be a registration number (S1a-fix B2; S1c and `verify_public` share this one rule).

    Not a number: anything that is not a string, a blank, a placeholder (`N/A`, `NA`, `NONE`, `UNKNOWN`, `-`, ...), text with
    no digit, and text whose digits are all zero (`0`, `00000000`). Filers often put such a filler in the number field of a
    corporate PSC whose name is really a person's, so a filler must never unlock a name.
    """
    if not isinstance(text, str) or is_placeholder(text):
        return False
    digits = [ch for ch in text if ch.isdigit()]
    return bool(digits) and any(ch != "0" for ch in "".join(norm_phrase(text).split()))


def _state_form(n: str) -> str:
    """'STATE OF DELAWARE' and 'THE STATE OF DELAWARE' read as 'DELAWARE'. Only a whole-phrase table hit counts after this."""
    for prefix in ("THE STATE OF ", "STATE OF ", "COMMONWEALTH OF "):
        if n.startswith(prefix):
            return n[len(prefix):]
    return n


def classify_country(country: object) -> str:
    """Class of a filed country text on its own. Placeholders, blanks and anything unmatched are `unknown`."""
    n = norm_phrase(country)
    if not n or is_placeholder(country):
        return "unknown"
    tables = _countries()
    for candidate in (n, _state_form(n)):
        for cls in ("uk", "cd_ot", "foreign"):
            if candidate in tables[cls]:
                return cls
    return "unknown"


def is_uk_register(place: object) -> bool:
    """True when the whole text is a known place name of a UK register (never the bare phrase 'Registrar of Companies')."""
    n = norm_phrase(place)
    return bool(n) and n in _table("number_prefixes.csv", "phrase")


def classify_entity(country_registered: object, place_registered: object) -> str:
    """Country class of a corporate owner. Country first; the UK register place only when the country is missing."""
    if is_placeholder(country_registered):
        return "uk" if is_uk_register(place_registered) else "unknown"
    return classify_country(country_registered)


def uk_evidence(country_registered: object, place_registered: object) -> bool:
    """UK register evidence (design 3.3): the country is a UK name, or the country is missing and the place is a UK register."""
    return classify_entity(country_registered, place_registered) == "uk"

