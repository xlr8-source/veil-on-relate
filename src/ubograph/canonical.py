"""Canonical JSON (design 4.3, 7.1, 14.3.6). One byte-exact form for Python and JS.

Rules (the JS port must match all of them, `contracts/canonical_vectors.json` pins them):
- No whitespace; separators "," and ":"; non-ASCII is written as is (ensure_ascii off).
- Control characters below U+0020 are escaped (\\b \\t \\n \\f \\r short forms, \\u00XX otherwise); `"` and `\\` are escaped.
  DEL (U+007F) and U+2028/U+2029 are not escaped. This is what JSON.stringify does too.
- Object keys are sorted by UTF-16 code unit (what a JS default sort does), not by code point.
- Integers only: a float is refused (TypeError), an integer beyond +/- (2**53 - 1) is refused (ValueError).
- A lone surrogate in a string is refused (ValueError): the two languages would write it differently.
"""
from __future__ import annotations

import hashlib
import json
from typing import Any

MAX_SAFE_INT = 2**53 - 1


def _check_str(s: str) -> str:
    try:
        s.encode("utf-8")
    except UnicodeEncodeError as e:
        raise ValueError("string holds a lone surrogate") from e
    return s


def _order(obj: Any) -> Any:
    if obj is None or isinstance(obj, bool):
        return obj
    if isinstance(obj, int):
        if abs(obj) > MAX_SAFE_INT:
            raise ValueError("integer outside the safe range")
        return obj
    if isinstance(obj, float):
        raise TypeError("floats are not allowed in canonical JSON")
    if isinstance(obj, str):
        return _check_str(obj)
    if isinstance(obj, (list, tuple)):
        return [_order(x) for x in obj]
    if isinstance(obj, dict):
        for k in obj:
            if not isinstance(k, str):
                raise TypeError("object keys must be strings")
            _check_str(k)
        return {k: _order(obj[k]) for k in sorted(obj, key=lambda k: k.encode("utf-16-be"))}
    raise TypeError("type not allowed in canonical JSON: %s" % type(obj).__name__)


def canonical(obj: Any) -> str:
    return json.dumps(_order(obj), ensure_ascii=False, separators=(",", ":"), allow_nan=False)


def canonical_bytes(obj: Any) -> bytes:
    return canonical(obj).encode("utf-8")


def sha256_hex(obj: Any) -> str:
    return hashlib.sha256(canonical_bytes(obj)).hexdigest()


def digest(envelope: dict) -> str:
    """sha256 of canonical({tool, args, ok, data, evidence, truncated, error, cypher_names}) (7.1).

    elapsed_ms and the Cypher text are not part of it."""
    body = {
        "tool": envelope["tool"],
        "args": envelope["args"],
        "ok": envelope["ok"],
        "data": envelope["data"],
        "evidence": envelope["evidence"],
        "truncated": envelope["truncated"],
        "error": envelope["error"],
        "cypher_names": [c["name"] for c in envelope.get("cypher", [])],
    }
    return sha256_hex(body)
