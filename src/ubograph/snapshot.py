"""Snapshot directory: write, read, validate (design 4.1). ONE format for the native store, the browser loader and fixtures.

    snapshots/<name>/manifest.json
                     nodes/{Company,Entity,Person}.jsonl[.gz]
                     rels/{CONTROLS,MAYBE_SAME,OFFICER_OF}.jsonl[.gz]

One JSON object per line, rows sorted by id, keys exactly as the contract (extra or missing keys are a SnapshotError).
Every writer checks its bytes with config.assert_clean before anything is written.
"""
from __future__ import annotations

import datetime as _dt
import gzip
import hashlib
import io
import json
import re
import unicodedata
import zlib
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Mapping, MutableMapping, Sequence

from . import config, countries
from .canonical import canonical
from .names import DEFAULT_DIM, VECTOR_FN

FORMAT = "ubograph-snapshot/1"
NODE_LABELS = ("Company", "Entity", "Person")
REL_TYPES = ("CONTROLS", "MAYBE_SAME", "OFFICER_OF")
PRESETS = ("tiny", "demo", "1k", "10k", "50k")
OFFICERS_SOURCES = ("api", "invented", "none")

BANDS = ("shares_25_50", "shares_50_75", "shares_75_100", "votes_25_50", "votes_50_75", "votes_75_100",
         "shares_more_than_25", "votes_more_than_25",
         "appoints_directors", "significant_influence", "other")
# BAND_BASIS_POINTS: the meaning of every share/vote band, as an inclusive (low, high) interval in basis points
# (10000 = 100 percent). It follows the UK register wording (addendum D 17, authoritative): 25_50 is "more than 25%
# but not more than 50%" = 2501..5000, 50_75 is "more than 50% but less than 75%" = 5001..7499, 75_100 is "75% or more"
# = 7500..10000. "shares_more_than_25" and "votes_more_than_25" are the bands of overseas-entity holders filed only as
# "more than 25 percent" (design section 18): low 25 percent exclusive, high unknown, so up to 100 percent = 2501..10000.
# S2h reads band intervals from contracts/explore_vocab.json `band_intervals` (addendum D 17.1.2), which also gives the
# non-numeric bands (appoints_directors, significant_influence, other) their intervals; an S2h test pins that file to this
# table on the 8 share and vote bands. Only those 8 are listed here.
# Pinned together with contracts/snapshot.schema.json by tests/test_schemas.py.
BAND_BASIS_POINTS = {
    "shares_25_50": (2501, 5000), "shares_50_75": (5001, 7499), "shares_75_100": (7500, 10000),
    "votes_25_50": (2501, 5000), "votes_50_75": (5001, 7499), "votes_75_100": (7500, 10000),
    "shares_more_than_25": (2501, 10000), "votes_more_than_25": (2501, 10000),
}


def strength_of(bands):
    """CONTROLS.strength (0..3) of a list of bands: the strongest band wins. 75_100 = 3, 50_75 = 2, and 25_50,
    more_than_25 (shares or votes), appoints_directors, significant_influence = 1. Anything else (other) = 0."""
    s = set(bands)
    if s & {"shares_75_100", "votes_75_100"}:
        return 3
    if s & {"shares_50_75", "votes_50_75"}:
        return 2
    if s & {"shares_25_50", "votes_25_50", "shares_more_than_25", "votes_more_than_25",
            "appoints_directors", "significant_influence"}:
        return 1
    return 0


# The share, vote and control bands that are the UK register PSC conditions: more than 25 percent of shares or votes, the right to
# appoint or remove most of the directors, or significant influence or control. A person is called an ultimate beneficial owner (UBO) of
# a company only where a filed CONTROLS link carries one of these. "other" is not a condition. The label is never stored in the data: it
# is computed from `bands` by ubo_label (owner ruling 15 Nov), so no row can claim it.
UBO_BANDS = frozenset(b for b in BANDS if strength_of([b]) >= 1)


def ubo_label(rel_type, bands, src_label, *, not_ranked=False):
    """"ubo", "connected" or "officer" for one link (owner ruling 15 Nov): OFFICER_OF is "officer"; CONTROLS is "ubo" only when the
    source is a Person, a filed band is one of UBO_BANDS and the person is not flagged not_ranked, else "connected". Any other input is
    "connected". `src_label` is the node label of the link's source ("Person", "Company" or "Entity"): a company or entity that holds
    shares is a relevant legal entity, never an ultimate beneficial owner. A not_ranked person (a reach id over REACH_CAP companies) is
    shown neutrally on every company, because such a person is often a formation or nominee service. Computed here, never read from a row."""
    if rel_type == "OFFICER_OF":
        return "officer"
    if (rel_type == "CONTROLS" and src_label == "Person" and not_ranked is not True and isinstance(bands, (list, tuple))
            and any(b in UBO_BANDS for b in bands if isinstance(b, str))):
        return "ubo"
    return "connected"


HELD_VIA = ("direct", "trust", "firm", "control_over_trust", "control_over_firm", "llp", "overseas_entity")
COUNTRY_CLASSES = ("uk", "cd_ot", "foreign", "unknown")
PERSON_KINDS = ("individual", "protected", "beneficial_owner", "officer")
ROLE_CLASSES = ("director", "secretary", "llp_member", "manager", "other")
ENTITY_KINDS = ("corporate", "legal")
ENTITY_SOURCES = ("psc", "officer", "both")
OFFICERS_STATUSES = ("fetched", "not_fetched", "failed")
ADDRESS_BUCKETS = ("1", "2-4", "5-19", "20+")
# Company.accounts: slug of the Accounts.AccountCategory column of the CH company CSV (null = not known / not staged).
# The size-weight table (slug to weight) lives in contracts/explore_vocab.json (created by S2h, addendum D 17.1.4); here
# only the allowed values: the 16 AccountCategory values counted in the real CH company CSV, plus "unknown". A raw value
# outside this list is staged as "unknown", never invented as a new slug.
ACCOUNTS_SLUGS = (
    "dormant", "micro-entity", "small", "total-exemption-small", "total-exemption-full", "unaudited-abridged",
    "audited-abridged", "medium", "full", "group", "audit-exemption-subsidiary", "filing-exemption-subsidiary",
    "initial", "no-accounts-filed", "accounts-type-not-available", "partial-exemption", "unknown",
)
MAYBE_BASES = ("number", "name_trigram")
SOURCE_KEYS = ("company_file", "psc_files", "psc_snapshot_date", "attribution", "terms_url")

COUNT_KEYS = ("individual_controllers", "individual_officers")

# Decompression cap. A .gz file may inflate to at most min(rows * MAX_ROW_BYTES, HARD_MAX_FILE_BYTES) bytes, where rows is
# the count the manifest declares for that file, and to at most rows + 1 newlines. A real row is a few hundred bytes;
# 16 KiB leaves a wide margin. The manifest sits beside the data, so rows is not trusted on its own: the hard maximum
# bounds a manifest that lies, and 256 MiB is above the largest real preset.
MAX_ROW_BYTES = 16 * 1024
HARD_MAX_FILE_BYTES = 256 << 20
_READ_STEP = 1 << 20
# Row ceiling. No file may hold more than HARD_MAX_ROWS (2,000,000) rows, whatever the manifest declares: a manifest that
# declares more is refused, and the .gz reader stops at HARD_MAX_ROWS + 1 newlines even when the declared count is higher or
# missing. It bounds the memory a file of tiny rows (a .gz of "{}" lines) can cost, because a row costs memory in proportion
# to its count, not to its bytes. The real presets are expected to stay far below it (50k companies). The value is near
# HARD_MAX_FILE_BYTES / 128 (2,097,152). The ceiling keeps memory near the byte cap only for minimal rows: a file of "{}"
# rows at the ceiling peaks at about 1.5 times the cap (measured by tests/test_privacy.py). Rows dense with keys or long
# lists can peak around 11x the cap. The bound that holds now is the row ceiling (HARD_MAX_ROWS) plus the byte cap; a tighter
# bound for such rows is not made yet, and no test asserts one.
HARD_MAX_ROWS = 2_000_000


class SnapshotError(ValueError):
    """The snapshot breaks the contract. The message names a file, a row id or a field, never a secret."""


# Every pattern is used with fullmatch and has no ^ or $: "$" also matches before a trailing newline, so "active\n" would pass.
# Size limits of the two arrays on a Company row (also maxItems in contracts/snapshot.schema.json, pinned by tests/test_harden2.py).
# sic: the fixture caps the SIC list at four. statements: codes come from the closed fixture vocabulary and are de-duplicated by mapping:
# 18 codes + accepted extras and partnership forms
# + "other" = 23 at most; 32 leaves room. A row above either limit is refused, so one row cannot carry an array of any size.
SIC_MAX_ITEMS = 4
STATEMENTS_MAX_ITEMS = 32
_ID = re.compile(r"[cepmro]:[A-Za-z0-9]{1,32}")
_DATE = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}")  # [0-9], not \d: \d matches full-width and other Unicode digits
_SLUG = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")
_SIC = re.compile(r"[0-9]{4,5}")
NAME_NOT_SHOWN = "Name not shown"  # fictional display used when no short role label is available
_DISPLAY = re.compile(r"(?:(?:Person|Director|Secretary|Member|Manager|Officer) [A-Z]{1,3}|Protected person|Name not shown)")
_SHA = re.compile(r"[0-9a-f]{64}")
_NUMBER = re.compile(r"[A-Za-z0-9]{1,32}")
_CREATED_AT = re.compile(r"[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}Z")
_DISTRICT = re.compile(r"[A-Z]{1,2}[0-9][0-9A-Z]?")  # postcode outward code

# Reach: a person may connect to several companies only when the fictional row carries a reach id. The demo builder derives that id from
# its fixed fixture seed; it is not sourced from an external person or register. It is written as "k:" plus 26 lowercase base32 letters.
# The value is separate from Person row ids and is used only to group links within this invented graph.
REACH_ID = re.compile(r"k:[a-z2-7]{26}")
# Reach applies to individual PSCs only. Officer reach waits for the officer appointments fetch (S1o) and joins the same way.
REACH_KINDS = ("individual",)
# A reach id that spans more than this many companies is not rankable (ruling B, threshold 100): the person still shows on each company.
REACH_CAP = 100

# A title is not a forename. The list is short on purpose: the shape rule does the main work.
_TITLES = frozenset({"mr", "mrs", "ms", "miss", "mx", "dr", "prof", "professor", "sir", "dame", "lord", "lady", "rev", "reverend",
                     "hon", "honourable", "master", "madam", "madame", "monsieur", "herr", "frau", "sheikh", "imam",
                     "col", "colonel", "capt", "captain", "lt", "lieutenant", "maj", "major", "gen", "general", "sgt", "cdr", "cmdr",
                     "adm", "admiral", "brig", "brigadier", "baron", "baroness", "viscount", "viscountess", "earl", "count",
                     "countess", "marquess", "marquis", "duke", "duchess", "rt", "right"})


def forename_initial_ok(v: Any) -> bool:
    """True for exactly one forename token, a space, one uppercase letter of any script and a full stop ("Jane D.").

    The token is letters and combining marks with hyphens and apostrophes inside, starts and ends with a letter, holds no space, digit
    or full stop, and is not a title. A caseless letter (Arabic, Chinese) counts as an uppercase letter. NFC text only."""
    if not isinstance(v, str) or not 4 <= len(v) <= 66 or v[-1] != "." or v[-3] != " ":
        return False
    token, initial = v[:-3], v[-2]
    if unicodedata.category(initial) not in ("Lu", "Lt", "Lo") or unicodedata.normalize("NFC", v) != v:
        return False
    cats = [unicodedata.category(ch) for ch in token]
    if not cats[0].startswith("L") or not cats[-1][0] in "LM":
        return False
    for ch, cat in zip(token, cats):
        if not (cat[0] in "LM" or ch in "'\u2019-"):
            return False
    return token.casefold() not in _TITLES


# Reject identifier-shaped values in rows so a copied source token cannot enter a fixture unnoticed. A run of 27 or more
# [A-Za-z0-9_-] characters is flagged when it has mixed-case/digit structure characteristic of opaque identifiers. Ordinary lower-case
# slugs such as "section-30" are allowed.
_KEY_RUN = re.compile(r"[A-Za-z0-9_-]{27,}")
_KEY_CAPITAL_OR_UNDERSCORE = re.compile(r"[A-Z_]")
_LETTER = re.compile(r"[a-z]")
_DIGIT = re.compile(r"[0-9]")


def _run_is_key(run: str) -> bool:
    """True for one run of 27 or more key characters that reads as a UK register key (see _KEY_RUN)."""
    return bool(_KEY_CAPITAL_OR_UNDERSCORE.search(run)) or any(_LETTER.search(p) and _DIGIT.search(p) for p in run.split("-"))


def looks_like_ch_key(text: Any) -> bool:
    """True when `text` holds something shaped like a UK register key (see _KEY_RUN). Never raises; a non-string is False."""
    return isinstance(text, str) and any(_run_is_key(m.group()) for m in _KEY_RUN.finditer(text))


ID_WITHHELD = "(id withheld)"


def safe_ref(value: Any) -> str:
    """An id as a message may print it: only a string with the contract id shape that does not look like a UK register key.
    Anything else gives ID_WITHHELD, so a message never repeats a value that could be exactly what must not be shipped."""
    if isinstance(value, str) and _ID.fullmatch(value) and not looks_like_ch_key(value):
        return value
    return ID_WITHHELD


def _display_ok(v: Any) -> bool:
    return _is_str(v) and (bool(_DISPLAY.fullmatch(v)) or forename_initial_ok(v))


def _country_words(v: Any) -> bool:
    """A nationality or country of residence from the closed list: words. 1 to 64 characters, each a letter, a combining mark,
    a space, a hyphen, an apostrophe, a full stop, a comma or a bracket. Never a digit: a birth month or year, and almost every
    27 character UK register key, holds one, so a field that refuses digits cannot carry either."""
    if not (_is_str(v) and 1 <= len(v) <= 64):
        return False
    return all(unicodedata.category(ch)[0] in "LM" or ch in " -'\u2019.,()" for ch in v)


def _is_int(v: Any) -> bool:
    return isinstance(v, int) and not isinstance(v, bool)


def _is_str(v: Any) -> bool:
    return isinstance(v, str)


def _date_ok(v: Any) -> bool:
    if not (_is_str(v) and _DATE.fullmatch(v)):
        return False
    try:
        _dt.date.fromisoformat(v)
    except ValueError:
        return False
    return True


def _date_or_null(v: Any) -> bool:
    return v is None or _date_ok(v)


def _str_or_null(v: Any) -> bool:
    return v is None or _is_str(v)


def _list_of(pred, max_items=None):
    return lambda v: isinstance(v, list) and (max_items is None or len(v) <= max_items) and all(pred(x) for x in v)


def _enum(values):
    return lambda v: _is_str(v) and v in values


def _prefix_id(*prefixes):
    return lambda v: _is_str(v) and bool(_ID.fullmatch(v)) and v[0] in prefixes


# field name -> predicate, per row type (required keys; optional ones are listed separately)
_FIELDS: dict[str, dict[str, Any]] = {
    "Company": {
        "id": _prefix_id("c"), "number": lambda v: _is_str(v) and bool(_NUMBER.fullmatch(v)),
        "name": _is_str, "status": lambda v: _is_str(v) and bool(_SLUG.fullmatch(v)),
        "category": lambda v: _is_str(v) and bool(_SLUG.fullmatch(v)), "incorporated": _date_or_null,
        "sic": _list_of(lambda x: _is_str(x) and bool(_SIC.fullmatch(x)), SIC_MAX_ITEMS),
        "origin": lambda v: v is None or (_is_str(v) and bool(_SLUG.fullmatch(v))),
        "address_shared": lambda v: v is None or v in ADDRESS_BUCKETS,
        "statements": _list_of(lambda x: _is_str(x) and bool(_SLUG.fullmatch(x)), STATEMENTS_MAX_ITEMS),
        "exempt": lambda v: isinstance(v, bool), "accounts": lambda v: v is None or _enum(ACCOUNTS_SLUGS)(v),
        "officers_status": _enum(OFFICERS_STATUSES),
    },
    "Entity": {
        "id": _prefix_id("e"), "kind": _enum(ENTITY_KINDS), "name": _str_or_null, "country": _str_or_null,
        "country_class": _enum(COUNTRY_CLASSES), "reg_number": _str_or_null, "source": _enum(ENTITY_SOURCES),
    },
    "Person": {
        "id": _prefix_id("p"), "display": _display_ok, "kind": _enum(PERSON_KINDS),
    },
    "CONTROLS": {
        "id": _prefix_id("r"), "src": _prefix_id("p", "c", "e"), "dst": _prefix_id("c", "e"),
        "strength": lambda v: _is_int(v) and 0 <= v <= 3,
        "bands": lambda v: isinstance(v, list) and len(v) >= 1 and all(x in BANDS for x in v),
        "held_via": lambda v: isinstance(v, list) and len(v) >= 1 and all(x in HELD_VIA for x in v),
        "notified_on": _date_or_null,
    },
    "MAYBE_SAME": {
        "id": _prefix_id("m"), "src": _prefix_id("e"), "dst": _prefix_id("c"),
        "score": lambda v: _is_int(v) and 0 <= v <= 1000, "basis": _enum(MAYBE_BASES),
    },
    "OFFICER_OF": {
        "id": _prefix_id("o"), "src": _prefix_id("p", "c", "e"), "dst": _prefix_id("c"),
        "role": lambda v: _is_str(v) and bool(_SLUG.fullmatch(v)), "role_class": _enum(ROLE_CLASSES),
        "nominee": lambda v: isinstance(v, bool), "appointed_on": _date_or_null,
    },
}
_OPTIONAL = {"Company": {k: _is_int for k in COUNT_KEYS}}
# Company.district (design 4.4): optional in every mode. Absent or null = no district; else a postcode outward code. The
# "at least 10 companies of the same preset share it" rule needs the whole preset, so verify-public enforces it, not here.
# Person (R1 from S1w, fixture data rule): nationality and country of residence come from a closed vocabulary (absent or null,
# else a plain string); reach and not_ranked are set at ingest and checked against the links by reach_problems.
_ALWAYS_OPTIONAL = {
    "Company": {"district": lambda v: v is None or (_is_str(v) and bool(_DISTRICT.fullmatch(v)))},
    "Person": {
        "nationality": lambda v: v is None or _country_words(v), "country_of_residence": lambda v: v is None or _country_words(v),
        "reach": lambda v: _is_str(v) and bool(REACH_ID.fullmatch(v)), "not_ranked": lambda v: isinstance(v, bool),
    },
}
# The allow-list of fictional Person fields. Never a title, a middle name, an address or a birth field.
PERSON_ALLOW_LIST = ("id", "display", "kind", "nationality", "country_of_residence", "reach", "not_ranked")


def validate_row(kind: str, row: Any, *, persons: str = "scoped") -> None:
    """Raise SnapshotError unless `row` has exactly the keys of `kind` with valid values. Person country fields use the closed list."""
    if not isinstance(row, dict):
        raise SnapshotError("%s row is not an object" % kind)
    spec = _FIELDS[kind]
    optional = _OPTIONAL.get(kind, {})
    rid = safe_ref(row.get("id")) if "id" in row else "?"
    keys = set(row)
    missing = set(spec) - keys
    if missing:
        raise SnapshotError("%s %s: missing key(s) %s" % (kind, rid, sorted(missing)))
    if kind == "Company" and persons == "counts":
        want_optional = set(COUNT_KEYS)
    else:
        want_optional = set()
    if kind == "Company":
        absent = want_optional - keys
        if absent:
            raise SnapshotError("Company %s: counts mode needs key(s) %s" % (rid, sorted(absent)))
    always = _ALWAYS_OPTIONAL.get(kind, {})
    extra = keys - set(spec) - want_optional - set(always)
    if extra:
        # a key name is row data (it can be a UK register key or a person's name), so only the count is printed
        raise SnapshotError("%s %s: unknown key(s), %d not in the contract" % (kind, rid, len(extra)))
    for name, pred in spec.items():
        if not pred(row[name]):
            raise SnapshotError("%s %s: bad value for %s" % (kind, rid, name))
    for name in want_optional:
        if not optional[name](row[name]) or row[name] < 0:
            raise SnapshotError("%s %s: bad value for %s" % (kind, rid, name))
    for name, pred in always.items():
        if name in row and not pred(row[name]):
            raise SnapshotError("%s %s: bad value for %s" % (kind, rid, name))
    if kind == "Person":
        # the words rule above is the structure; this is the vocabulary: free text in these two fields could be a person's name
        for name, known in (("nationality", countries.is_nationality), ("country_of_residence", countries.is_residence)):
            if row.get(name) is not None and not known(row[name]):
                raise SnapshotError("%s %s: bad value for %s" % (kind, rid, name))
    if kind == "Company" and row["id"] != "c:" + row["number"]:
        raise SnapshotError("Company %s: id must be c:<number>" % rid)


def normalise_person(row: Mapping, *, dropped: MutableMapping[str, int] | None = None) -> dict:
    """A copy of a Person row with nationality and country of residence on the closed vocabulary: a listed form (folded to its listed
    spelling) is kept as published; anything else (free text, a name, a non-string) is dropped, never kept as written. When `dropped` is
    given, each dropped value adds 1 to its field name there (counts only, never the value). A null is left out and not counted."""
    out = dict(row)
    for name, fn in (("nationality", countries.nationality), ("country_of_residence", countries.residence)):
        if name in out:
            canon = fn(out[name])
            if canon is None:
                if dropped is not None and out[name] is not None:
                    dropped[name] = dropped.get(name, 0) + 1
                del out[name]
            else:
                out[name] = canon
    return out


def is_rankable(person: Mapping) -> bool:
    """False for a person flagged not_ranked (a reach id over REACH_CAP companies). Every ranking must go through this."""
    return person.get("not_ranked") is not True


def rankable_people(people: Sequence[Mapping]) -> list[Mapping]:
    """The people a ranking may list: all but the not_ranked ones, in the order given."""
    return [p for p in people if is_rankable(p)]


def reach_problems(persons: Sequence[Mapping], companies_of: Mapping[str, Any]) -> list[tuple[str, str]]:
    """The reach rules for Person rows as (code, person id) pairs. `companies_of` maps a person id to the set of companies it links to.

    reach_kind: a reach id on a kind other than REACH_KINDS. reach_duplicate: one reach id on more than one Person row (one person is one
    row). reach_two_kinds: one reach id on rows of different kinds. not_ranked_without_reach: not_ranked on a person with no reach id.
    not_ranked_missing: a reach id over REACH_CAP companies in THIS snapshot that is not flagged True.

    The flag is one-way. A fixture may keep the flag after a graph edit reduces a person's links; that is allowed. Only a missing flag
    above REACH_CAP is a violation."""
    out: list[tuple[str, str]] = []
    by_reach: dict[str, list[Mapping]] = {}
    for p in persons:
        pid = p.get("id")
        reach = p.get("reach")
        if reach is not None:
            if p.get("kind") not in REACH_KINDS:
                out.append(("reach_kind", pid))
            if isinstance(reach, str):
                by_reach.setdefault(reach, []).append(p)
        if "not_ranked" in p:
            if reach is None:
                out.append(("not_ranked_without_reach", pid))
            else:
                if len(companies_of.get(pid, ())) > REACH_CAP and p["not_ranked"] is not True:
                    out.append(("not_ranked_missing", pid))
        elif reach is not None and len(companies_of.get(pid, ())) > REACH_CAP:
            out.append(("not_ranked_missing", pid))
    for rows in by_reach.values():
        if len(rows) > 1:
            kinds = {r.get("kind") for r in rows}
            for r in rows:
                out.append(("reach_duplicate", r.get("id")))
                if len(kinds) > 1:
                    out.append(("reach_two_kinds", r.get("id")))
    return out


# ---- manifest ----

def _validate_source(kind: str, source: Any) -> None:
    if kind != "invented" or source is not None:
        raise SnapshotError("only invented snapshots with a null source are supported")


def _officers_counts(companies: Sequence[Mapping]) -> dict[str, int]:
    counts = {s: 0 for s in OFFICERS_STATUSES}
    for c in companies:
        counts[c["officers_status"]] += 1
    return counts


def _file_name(group: str, label: str, gz: bool) -> str:
    return "%s/%s.jsonl%s" % (group, label, ".gz" if gz else "")


def _encode_rows(rows: Sequence[Mapping]) -> bytes:
    return "".join(canonical(r) + "\n" for r in rows).encode("utf-8")


def _gzip_bytes(blob: bytes) -> bytes:
    buf = io.BytesIO()
    with gzip.GzipFile(fileobj=buf, mode="wb", mtime=0, compresslevel=9) as gz:
        gz.write(blob)
    return buf.getvalue()


def _inflate_capped(blob: bytes, limit: int, path: str, max_lines: int | None = None) -> bytearray:
    """Decompress a gzip blob, refusing to produce more than `limit` bytes or more than `max_lines` newlines (and never more
    than HARD_MAX_ROWS + 1 newlines, which is also the bound when `max_lines` is None). Reads in steps and stops as soon as
    either bound is passed, so a decompression bomb costs at most limit + one step of memory and a newline payload costs
    one step. Returns the bytearray itself, not a copy."""
    out = bytearray()
    lines = 0
    bound = HARD_MAX_ROWS + 1 if max_lines is None else min(max_lines, HARD_MAX_ROWS + 1)  # the row ceiling always applies
    try:
        with gzip.GzipFile(fileobj=io.BytesIO(blob), mode="rb") as gz:
            while True:
                chunk = gz.read(min(_READ_STEP, limit + 1 - len(out)))
                if not chunk:
                    break
                out += chunk
                if len(out) > limit:
                    raise SnapshotError("%s inflates to more than %d bytes, larger than the manifest allows"
                                        % (path, limit))
                lines += chunk.count(b"\n")
                if lines > bound:
                    if max_lines is not None and max_lines <= HARD_MAX_ROWS + 1:
                        raise SnapshotError("%s holds more lines than the manifest allows (%d rows declared)"
                                            % (path, max_lines - 1))
                    raise SnapshotError("%s holds more lines than the row ceiling allows (%d rows)"
                                        % (path, HARD_MAX_ROWS))
    except (OSError, EOFError, zlib.error) as e:  # BadGzipFile is an OSError
        raise SnapshotError("%s is not a valid gzip stream" % path) from e
    return out


def _sha(blob: bytes) -> str:
    return hashlib.sha256(blob).hexdigest()


def write_snapshot(
    out_dir: str | Path,
    *,
    name: str,
    kind: str,
    preset: str,
    nodes: Mapping[str, Sequence[Mapping]],
    rels: Mapping[str, Sequence[Mapping]],
    persons: str = "scoped",
    source: dict | None = None,
    officers_source: str = "none",
    fetched_from: str | None = None,
    fetched_to: str | None = None,
    created_at: str | None = None,
    builder: dict | None = None,
    gz: bool = False,
    overwrite: bool = False,
    dropped: MutableMapping[str, int] | None = None,
) -> dict:
    """Validate, sort by id, check for leaked keys, then write. Returns the manifest. Nothing is written on any error.

    `dropped` is an out-param: when given, it is filled with how many nationality / country_of_residence values were not on the closed
    list and so left out, per field (counts only, never the value). It is not in the manifest, so the snapshot bytes do not depend on it."""
    out = Path(out_dir)
    if kind != "invented":
        raise SnapshotError("kind must be invented")
    if preset not in PRESETS:
        raise SnapshotError("preset must be one of %s" % list(PRESETS))
    if persons not in ("scoped", "counts"):
        raise SnapshotError("persons must be scoped or counts")
    if officers_source not in OFFICERS_SOURCES:
        raise SnapshotError("officers source must be one of %s" % list(OFFICERS_SOURCES))
    _validate_source(kind, source)
    counts: dict[str, int] = {}
    sorted_nodes: dict[str, list[dict]] = {}
    sorted_rels: dict[str, list[dict]] = {}
    for label in NODE_LABELS:
        rows = [dict(r) for r in nodes.get(label, [])]
        if label == "Person":
            rows = [normalise_person(r, dropped=counts) for r in rows]
        for r in rows:
            validate_row(label, r, persons=persons)
        sorted_nodes[label] = sorted(rows, key=lambda r: r["id"])
    for typ in REL_TYPES:
        rows = [dict(r) for r in rels.get(typ, [])]
        for r in rows:
            validate_row(typ, r)
        sorted_rels[typ] = sorted(rows, key=lambda r: r["id"])
    if persons == "counts" and (sorted_nodes["Person"] or any(r["src"].startswith("p:") for t in ("CONTROLS", "OFFICER_OF") for r in sorted_rels[t])):
        raise SnapshotError("counts mode has no Person rows and no person relationships")
    seen: set[str] = set()
    for rows in list(sorted_nodes.values()) + list(sorted_rels.values()):
        for r in rows:
            if r["id"] in seen:
                raise SnapshotError("duplicate id %s" % safe_ref(r["id"]))
            seen.add(r["id"])

    files = []
    blobs: dict[str, bytes] = {}
    for group, label, rows, kind_name in (
        [("nodes", l, sorted_nodes[l], "node") for l in NODE_LABELS]
        + [("rels", t, sorted_rels[t], "rel") for t in REL_TYPES]
    ):
        raw = _encode_rows(rows)
        blob = _gzip_bytes(raw) if gz else raw
        rel = _file_name(group, label, gz)
        blobs[rel] = blob
        files.append({"path": rel, "kind": kind_name, "label": label, "rows": len(rows), "sha256": _sha(blob)})
        config.assert_clean(raw, "snapshot file %s" % rel)

    manifest = {
        "format": FORMAT,
        "name": name, "kind": kind, "preset": preset,
        "created_at": created_at or _dt.datetime.now(_dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "builder": builder or {"version": "0.0.0", "git_commit": None},
        "source": source,
        "privacy": {"persons": persons},
        "vector": {"fn": VECTOR_FN, "dim": DEFAULT_DIM},
        "officers": {"source": officers_source, "fetched_from": fetched_from, "fetched_to": fetched_to,
                     "companies": _officers_counts(sorted_nodes["Company"])},
        "files": files,
        "counts": {"nodes": {l: len(sorted_nodes[l]) for l in NODE_LABELS},
                   "rels": {t: len(sorted_rels[t]) for t in REL_TYPES}},
    }
    _validate_manifest(manifest)
    text = json.dumps(manifest, indent=2, ensure_ascii=False) + "\n"
    config.assert_clean(text, "snapshot manifest")

    if out.exists() and any(out.iterdir()) and not overwrite:
        raise FileExistsError("snapshot directory is not empty: %s (pass overwrite=True)" % out.name)
    for rel, blob in blobs.items():
        target = out / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(blob)
    (out / "manifest.json").write_text(text, encoding="utf-8")
    if dropped is not None:
        dropped.update(counts)
    return manifest


def _validate_manifest(m: Any) -> None:
    if not isinstance(m, dict):
        raise SnapshotError("manifest is not an object")
    want = {"format", "name", "kind", "preset", "created_at", "builder", "source", "privacy", "vector", "officers",
            "files", "counts"}
    if set(m) != want:
        raise SnapshotError("manifest keys differ from the contract: %s" % sorted(set(m) ^ want))
    if m["format"] != FORMAT:
        raise SnapshotError("manifest format is %r, expected %r" % (m["format"], FORMAT))
    if m["kind"] != "invented" or m["preset"] not in PRESETS:
        raise SnapshotError("manifest kind or preset is not in the contract")
    if not (_is_str(m["name"]) and _CREATED_AT.fullmatch(str(m["created_at"]))):
        raise SnapshotError("manifest name or created_at is malformed")
    b = m["builder"]
    if not (isinstance(b, dict) and set(b) == {"version", "git_commit"} and _is_str(b["version"])
            and _str_or_null(b["git_commit"])):
        raise SnapshotError("manifest builder block is malformed")
    _validate_source(m["kind"], m["source"])
    if m["privacy"] not in ({"persons": "scoped"}, {"persons": "counts"}):
        raise SnapshotError("manifest privacy block is malformed")
    if m["vector"] != {"fn": VECTOR_FN, "dim": DEFAULT_DIM}:
        raise SnapshotError("manifest vector block differs from the contract")
    o = m["officers"]
    if not (isinstance(o, dict) and set(o) == {"source", "fetched_from", "fetched_to", "companies"}
            and o["source"] in OFFICERS_SOURCES and _date_or_null(o["fetched_from"])
            and _date_or_null(o["fetched_to"]) and isinstance(o["companies"], dict)
            and set(o["companies"]) == set(OFFICERS_STATUSES) and all(_is_int(v) for v in o["companies"].values())):
        raise SnapshotError("manifest officers block is malformed")
    files = m["files"]
    expect = [("node", l) for l in NODE_LABELS] + [("rel", t) for t in REL_TYPES]
    if not isinstance(files, list) or [(f.get("kind"), f.get("label")) for f in files] != expect:
        raise SnapshotError("manifest files block must list the six files in contract order")
    for f in files:
        if set(f) != {"path", "kind", "label", "rows", "sha256"} or not _is_int(f["rows"]) or not _SHA.fullmatch(str(f["sha256"])):
            raise SnapshotError("manifest file entry is malformed")
        group = "nodes" if f["kind"] == "node" else "rels"
        if f["path"] not in (_file_name(group, f["label"], False), _file_name(group, f["label"], True)):
            raise SnapshotError("manifest file path is not in the contract: %s" % f["path"])
        if f["rows"] > HARD_MAX_ROWS:
            raise SnapshotError("manifest file entry has more rows than the row ceiling allows")
    c = m["counts"]
    if not (isinstance(c, dict) and set(c) == {"nodes", "rels"} and set(c["nodes"]) == set(NODE_LABELS)
            and set(c["rels"]) == set(REL_TYPES)):
        raise SnapshotError("manifest counts block is malformed")
    for f in files:
        group = "nodes" if f["kind"] == "node" else "rels"
        if c[group][f["label"]] != f["rows"]:
            raise SnapshotError("manifest count for %s does not match its files entry" % f["label"])


# ---- reading ----

@dataclass
class Snapshot:
    path: Path
    manifest: dict
    nodes: dict[str, list[dict]] = field(default_factory=dict)
    rels: dict[str, list[dict]] = field(default_factory=dict)


def manifest_sha256(snapshot_dir: str | Path) -> str:
    """The identity of a snapshot: sha256 of the manifest.json bytes."""
    return _sha((Path(snapshot_dir) / "manifest.json").read_bytes())


def read_snapshot(snapshot_dir: str | Path, *, verify_files: bool = True) -> Snapshot:
    """Read and fully validate a snapshot directory. verify_files=False skips only the sha256 check of the files."""
    root = Path(snapshot_dir)
    try:
        manifest = json.loads((root / "manifest.json").read_text(encoding="utf-8"))
    except FileNotFoundError as e:
        raise SnapshotError("no manifest.json in %s" % root.name) from e
    except (json.JSONDecodeError, RecursionError) as e:  # RecursionError: a manifest nested far too deep
        raise SnapshotError("manifest.json is not valid JSON") from e
    _validate_manifest(manifest)
    persons = manifest["privacy"]["persons"]
    snap = Snapshot(path=root, manifest=manifest)
    for f in manifest["files"]:
        path = root / f["path"]
        try:
            blob = path.read_bytes()
        except FileNotFoundError as e:
            raise SnapshotError("file listed in the manifest is missing: %s" % f["path"]) from e
        if verify_files and _sha(blob) != f["sha256"]:
            raise SnapshotError("sha256 mismatch for %s" % f["path"])
        if f["path"].endswith(".gz"):
            limit = min(max(f["rows"], 0) * MAX_ROW_BYTES, HARD_MAX_FILE_BYTES)
            raw = _inflate_capped(blob, limit, f["path"], max(f["rows"], 0) + 1)
        else:
            raw = blob
        rows = []
        # Split on "\n" only: str.splitlines() also splits on U+0085, U+2028 and U+2029, which canonical() leaves
        # unescaped inside strings. The file must end in "\n"; a carriage return anywhere is an error.
        # The checks run on the bytes and each line is decoded on its own, so no full-size str or list of lines is built.
        if b"\r" in raw:
            raise SnapshotError("%s holds a carriage return (line endings must be LF)" % f["path"])
        if raw and raw[-1:] != b"\n":
            raise SnapshotError("%s does not end with a newline" % f["path"])
        pos, n = 0, 0
        while pos < len(raw):
            end = raw.find(b"\n", pos)
            n += 1
            try:
                line = raw[pos:end].decode("utf-8")
            except UnicodeDecodeError as e:
                raise SnapshotError("%s line %d is not valid UTF-8" % (f["path"], n)) from e
            pos = end + 1
            if not line.strip():
                raise SnapshotError("%s line %d is blank" % (f["path"], n))
            try:
                row = json.loads(line)
            except (json.JSONDecodeError, RecursionError) as e:
                raise SnapshotError("%s line %d is not valid JSON" % (f["path"], n)) from e
            validate_row(f["label"], row, persons=persons)
            rows.append(row)
        if len(rows) != f["rows"]:
            raise SnapshotError("%s has %d rows, the manifest says %d" % (f["path"], len(rows), f["rows"]))
        ids = [r["id"] for r in rows]
        if ids != sorted(ids):
            raise SnapshotError("%s is not sorted by id" % f["path"])
        if len(set(ids)) != len(ids):
            raise SnapshotError("%s has duplicate ids" % f["path"])
        (snap.nodes if f["kind"] == "node" else snap.rels)[f["label"]] = rows
    all_ids = [r["id"] for rows in list(snap.nodes.values()) + list(snap.rels.values()) for r in rows]
    if len(all_ids) != len(set(all_ids)):
        raise SnapshotError("an id appears in more than one file")
    got = _officers_counts(snap.nodes["Company"])
    if got != manifest["officers"]["companies"]:
        raise SnapshotError("manifest officers counts %s do not match the Company rows %s"
                            % (manifest["officers"]["companies"], got))
    if persons == "counts" and snap.nodes["Person"]:
        raise SnapshotError("counts mode has no Person rows")
    return snap


def integrity_problems(snap: Snapshot) -> list[str]:
    """Referential checks the row validator cannot do: endpoints exist, and (scoped mode) each Person has exactly one outgoing
    CONTROLS or OFFICER_OF, unless it carries a reach id (then one or more, to any companies), plus the reach rules of
    reach_problems. Returns a list of messages; empty means clean."""
    problems: list[str] = []
    ids = {r["id"] for rows in snap.nodes.values() for r in rows}
    out_degree: dict[str, int] = {}
    companies_of: dict[str, set[str]] = {}
    for typ in REL_TYPES:
        for r in snap.rels[typ]:
            for end in ("src", "dst"):
                if r[end] not in ids:
                    problems.append("%s %s: %s %s does not exist" % (typ, safe_ref(r["id"]), end, safe_ref(r[end])))
            if typ in ("CONTROLS", "OFFICER_OF"):
                out_degree[r["src"]] = out_degree.get(r["src"], 0) + 1
                companies_of.setdefault(r["src"], set()).add(r["dst"])
    if snap.manifest["privacy"]["persons"] == "scoped":
        for p in snap.nodes["Person"]:
            n = out_degree.get(p["id"], 0)
            if p.get("reach") is not None:
                if n < 1:
                    problems.append("Person %s carries a reach id but has no relationship" % safe_ref(p["id"]))
            elif n != 1:
                problems.append("Person %s must have exactly one relationship (it carries no reach id), has %d" % (safe_ref(p["id"]), n))
    for code, pid in reach_problems(snap.nodes["Person"], companies_of):
        problems.append("Person %s: reach rule %s" % (safe_ref(pid), code))
    return problems
