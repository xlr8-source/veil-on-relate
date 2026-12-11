"""Name functions (design 4.3). Golden-tested in `contracts/trigram_vectors.json` and ported to TS in S3.

- norm(name): the normal form used for search and for the name vector. Marks are dropped by the pinned table in
  `contracts/combining_marks.json` (Unicode category M), see `is_mark`.
- tri_vec(norm_name, dim): signed hashed character-trigram vector (FNV-1a), L2-normalised.
- normalize_question(q): the canonical form of a user question (14.3.3). It lives here, next to the other pure text
  functions, so the loop (S2c) re-exports it instead of writing a second copy. `contracts/question_vectors.json` pins it.
"""
from __future__ import annotations

import bisect
import json
import math
import re
import unicodedata
from pathlib import Path

VECTOR_FN = "tri-fnv1a-signed/1"
DEFAULT_DIM = 128

# (phrase, replacement). A TRAILING run of whole tokens equal to a phrase is replaced, once, longest phrase first.
SUFFIX_TABLE: tuple[tuple[str, str], ...] = (
    ("LIMITED", "LTD"),
    ("PUBLIC LIMITED COMPANY", "PLC"),
    ("LIMITED LIABILITY PARTNERSHIP", "LLP"),
    ("COMPANY", "CO"),
    ("CORPORATION", "CORP"),
    ("INCORPORATED", "INC"),
    ("SOCIETE ANONYME", "SA"),
)

_NON_ALNUM = re.compile(r"[^A-Z0-9]+")


def _load_mark_ranges() -> tuple[tuple[int, int], ...]:
    """The pinned set of "combining marks" (Unicode general category M), read from contracts/combining_marks.json.

    The TS port reads the same file, so neither language depends on its own Unicode version or on the engine default
    (Python's combining class vs JS's \\p{M} disagree on marks with class 0).
    """
    path = Path(__file__).resolve().parents[2] / "contracts" / "combining_marks.json"
    try:
        doc = json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError as e:  # not an editable install of the repo
        raise RuntimeError("contracts/combining_marks.json not found next to the source tree") from e
    return tuple((int(a), int(b)) for a, b in doc["ranges"])


COMBINING_MARK_RANGES: tuple[tuple[int, int], ...] = _load_mark_ranges()
_MARK_STARTS = [a for a, _ in COMBINING_MARK_RANGES]


def is_mark(cp: int) -> bool:
    i = bisect.bisect_right(_MARK_STARTS, cp) - 1
    return i >= 0 and cp <= COMBINING_MARK_RANGES[i][1]


def norm(name: str) -> str:
    s = unicodedata.normalize("NFKD", name)
    s = "".join(ch for ch in s if not is_mark(ord(ch)))
    s = s.upper().replace("&", " AND ")
    tokens = _NON_ALNUM.sub(" ", s).split()
    best: tuple[int, str] | None = None
    for phrase, abbr in SUFFIX_TABLE:
        words = phrase.split()
        k = len(words)
        if len(tokens) >= k and tokens[-k:] == words and (best is None or k > best[0]):
            best = (k, abbr)
    if best is not None:
        tokens = tokens[: len(tokens) - best[0]] + [best[1]]
    return " ".join(tokens)


def fnv1a32(data: bytes) -> int:
    h = 0x811C9DC5
    for b in data:
        h ^= b
        h = (h * 0x01000193) & 0xFFFFFFFF
    return h


def tri_vec(norm_name: str, dim: int = DEFAULT_DIM) -> list[float] | None:
    """Pad with one space each side; every character trigram; bucket = fnv1a32 % dim; sign = +1 if bit 31 is 0 else -1;
    sum; L2-normalise. Empty input (or an all-zero sum) returns None: such a node gets no `tri` property."""
    if dim <= 0:
        raise ValueError("dim must be positive")
    if not norm_name:
        return None
    padded = " " + norm_name + " "
    vec = [0] * dim
    chars = list(padded)  # code points
    for i in range(len(chars) - 2):
        h = fnv1a32("".join(chars[i : i + 3]).encode("utf-8"))
        vec[h % dim] += 1 if (h >> 31) == 0 else -1
    length = math.sqrt(sum(x * x for x in vec))
    if length == 0:
        return None
    return [x / length for x in vec]


# ---- question normal form ----

MAX_QUESTION_CODEPOINTS = 300
_WS_RUN = re.compile("[\t\n\x0b\x0c\r \x85  ]+")


def normalize_question(q: str) -> str:
    """NFKC, then runs of [U+0009-U+000D, U+0020, U+0085, U+2028, U+2029] become one space, trim, lowercase.

    The whitespace set is spelled out because Python's str.split and JS's \\s disagree at the edges.
    More than 300 code points (not UTF-16 units), or an empty result, raises ValueError."""
    if not isinstance(q, str):
        raise ValueError("question must be a string")
    s = unicodedata.normalize("NFKC", q)
    s = _WS_RUN.sub(" ", s).strip(" ")
    s = s.lower()
    if not s:
        raise ValueError("question is empty")
    if len(s) > MAX_QUESTION_CODEPOINTS:
        raise ValueError("question longer than %d characters" % MAX_QUESTION_CODEPOINTS)
    return s
