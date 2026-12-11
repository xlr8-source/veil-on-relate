import json
import math
from pathlib import Path

import pytest

from ubograph import names

REPO = Path(__file__).resolve().parent.parent
GOLD = json.loads((REPO / "contracts" / "trigram_vectors.json").read_text(encoding="utf-8"))
QV = json.loads((REPO / "contracts" / "question_vectors.json").read_text(encoding="utf-8"))


def test_golden_shape():
    assert GOLD["fn"] == "tri-fnv1a-signed/1" and GOLD["dim"] == 128
    assert len(GOLD["cases"]) == 26
    assert GOLD["suffix_table"] == [list(p) for p in names.SUFFIX_TABLE]


@pytest.mark.parametrize("case", GOLD["cases"], ids=lambda c: c["name"][:30])
def test_golden_vectors(case):
    n = names.norm(case["name"])
    assert n == case["norm"]
    vec = names.tri_vec(n, 128)
    if case["vector"] is None:
        assert vec is None
    else:
        assert [round(x, 6) for x in vec] == case["vector"]


@pytest.mark.parametrize("name,expected", [
    ("Alder Retail Ltd", "ALDER RETAIL LTD"),
    ("Alder Retail Limited", "ALDER RETAIL LTD"),
    ("ALDER HOLDINGS LIMITED", "ALDER HOLDINGS LTD"),
    ("Birch Group Public Limited Company", "BIRCH GROUP PLC"),
    ("Smith & Sons Limited Liability Partnership", "SMITH AND SONS LLP"),
    ("Acme Company", "ACME CO"),
    ("Acme Corporation", "ACME CORP"),
    ("Acme Incorporated", "ACME INC"),
    ("Cedar Societe Anonyme", "CEDAR SA"),
    ("Société Générale", "SOCIETE GENERALE"),
    ("Limited Edition Holdings", "LIMITED EDITION HOLDINGS"),  # only a TRAILING token is replaced
    ("Company Limited", "COMPANY LTD"),  # one pass: the trailing token only
    ("  A.B.C.   (UK)  Ltd. ", "A B C UK LTD"),
    ("LIMITED", "LTD"),
    ("", ""),
    ("!!!", ""),
])
def test_norm_table(name, expected):
    assert names.norm(name) == expected


def test_norm_no_partial_token():
    assert names.norm("Unlimited") == "UNLIMITED"
    assert names.norm("Xlimited") == "XLIMITED"


def test_tri_vec_properties():
    assert names.tri_vec("") is None
    v = names.tri_vec("ALDER HOLDINGS LTD")
    assert len(v) == 128
    assert math.isclose(math.sqrt(sum(x * x for x in v)), 1.0, rel_tol=1e-12)
    assert names.tri_vec("ALDER HOLDINGS LTD") == v  # deterministic
    # close names have a high cosine, unrelated ones a low one
    def cos(a, b):
        return sum(x * y for x, y in zip(a, b))
    assert cos(names.tri_vec("ALDER HOLDINGS LTD"), names.tri_vec("ALDER HOLDNGS LTD")) > 0.7
    assert cos(names.tri_vec("ALDER HOLDINGS LTD"), names.tri_vec("ZZZZ QQQQ XXXX")) < 0.3


def test_fnv1a_known_values():
    # standard FNV-1a 32-bit test values
    assert names.fnv1a32(b"") == 0x811C9DC5
    assert names.fnv1a32(b"a") == 0xE40C292C
    assert names.fnv1a32(b"foobar") == 0xBF9CF968


def test_dim_must_be_positive():
    with pytest.raises(ValueError):
        names.tri_vec("ABC", 0)


def test_question_vectors_shape():
    assert QV["format"] == "ubograph-question-vectors/1"
    assert len(QV["cases"]) >= 15


@pytest.mark.parametrize("case", QV["cases"], ids=lambda c: c["name"])
def test_normalize_question_vectors(case):
    if "error" in case:
        with pytest.raises(ValueError):
            names.normalize_question(case["input"])
    else:
        assert names.normalize_question(case["input"]) == case["output"]


# ---- S-4: "drop combining marks" means Unicode general category M, from a pinned table ----

MARKS = json.loads((REPO / "contracts" / "combining_marks.json").read_text(encoding="utf-8"))


def test_marks_table_shape_and_order():
    import unicodedata

    assert MARKS["format"] == "ubograph-combining-marks/1"
    assert "category M" in MARKS["rule"]
    assert MARKS["unicode_version"] == "15.0.0"
    ranges = MARKS["ranges"]
    assert ranges, "the table must not be empty"
    prev_end = -1
    for start, end in ranges:
        assert isinstance(start, int) and isinstance(end, int) and 0 <= start <= end <= 0x10FFFF
        assert start > prev_end + 1, "ranges must be sorted, disjoint and merged"
        prev_end = end
    assert MARKS["count"] == sum(e - s + 1 for s, e in ranges)
    # a newer Python only ADDS marks: every pinned code point must still be a mark there
    for start, end in ranges:
        for cp in range(start, end + 1):
            assert unicodedata.category(chr(cp))[0] == "M", hex(cp)
    if unicodedata.unidata_version == MARKS["unicode_version"]:
        every = sum(1 for cp in range(0x110000) if unicodedata.category(chr(cp))[0] == "M")
        assert every == MARKS["count"]


def test_python_reads_the_pinned_table():
    assert names.COMBINING_MARK_RANGES == tuple((s, e) for s, e in MARKS["ranges"])
    assert names.is_mark(0x20DD) and names.is_mark(0x0903) and names.is_mark(0x0301)
    assert not names.is_mark(ord("A")) and not names.is_mark(ord(" ")) and not names.is_mark(0x0300 - 1)


@pytest.mark.parametrize("name,expected", [
    ("AB\u0903C Ltd", "ABC LTD"),  # Mc, combining class 0: dropped, not turned into a space
    ("AB\u20ddC Ltd", "ABC LTD"),  # Me, combining class 0
    ("Cafe\u0301 Ltd", "CAFE LTD"),  # Mn, class 230
    ("A\U00011300B", "AB"),  # astral Mn, class 0
    ("A\U0001d165B", "AB"),  # astral Mc, class 216
])
def test_marks_are_dropped_by_category_not_by_combining_class(name, expected):
    assert names.norm(name) == expected


def test_marks_vectors_are_in_the_golden_file():
    by_name = {c["name"]: c for c in GOLD["cases"]}
    assert by_name["AB\u0903C Ltd"]["norm"] == "ABC LTD"
    assert by_name["AB\u20ddC Ltd"]["norm"] == "ABC LTD"
    assert "category M" in GOLD["rules"] and "combining_marks.json" in GOLD["rules"]


# ---- normalize_question is idempotent (the Worker rule: first text equals its own normalize_question) ----

IDEMPOTENCE_SAMPLES = [
    "  Who  OWNS\tAlder Holdings?  ", "\u00c5ngstr\u00f6m", "\ufb01nal", "\u2126 ohm", "\u1e9e", "\u0130stanbul",
    "a\u0085b\u2028c\u2029d", "\u00a0nbsp\u00a0", "\ufdfa", "\u3000wide\u3000", "Stra\u00dfe", "\u03a3\u03a3",
    "\ua7f8 \u2160 \u2461 \u00bd", "x" * 300,
]


@pytest.mark.parametrize("q", IDEMPOTENCE_SAMPLES)
def test_normalize_question_is_idempotent_on_samples(q):
    once = names.normalize_question(q)
    assert names.normalize_question(once) == once


def test_normalize_question_is_idempotent_over_every_code_point():
    bad = []
    for cp in range(0x110000):
        if 0xD800 <= cp <= 0xDFFF:
            continue
        q = "a" + chr(cp) + "b"
        try:
            once = names.normalize_question(q)
        except ValueError:
            continue
        if names.normalize_question(once) != once:
            bad.append(hex(cp))
    assert bad == []
