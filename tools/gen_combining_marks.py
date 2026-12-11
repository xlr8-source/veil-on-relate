#!/usr/bin/env python3
"""Regenerate contracts/combining_marks.json: every code point whose Unicode general category starts with "M"
(Mn, Mc, Me), as merged inclusive ranges, from this Python's unicodedata.

Run only on purpose. The table is pinned: norm() in Python and in the TS port both read the file, so a newer Unicode
version never changes a name vector by itself. Changing the table changes golden vectors; re-record them too.
"""
from __future__ import annotations

import json
import sys
import unicodedata
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "contracts" / "combining_marks.json"


def ranges() -> list[list[int]]:
    out: list[list[int]] = []
    for cp in range(0x110000):
        if 0xD800 <= cp <= 0xDFFF or unicodedata.category(chr(cp))[0] != "M":
            continue
        if out and out[-1][1] == cp - 1:
            out[-1][1] = cp
        else:
            out.append([cp, cp])
    return out


def main() -> int:
    rs = ranges()
    doc = {
        "format": "ubograph-combining-marks/1",
        "rule": "norm() deletes every code point listed here (Unicode general category M: Mn, Mc, Me) after NFKD. "
                "It is NOT 'canonical combining class != 0': marks with class 0 (for example U+0903, U+20DD) are deleted too. "
                "Code points not listed are kept, whatever a newer Unicode version says.",
        "unicode_version": unicodedata.unidata_version,
        "count": sum(e - s + 1 for s, e in rs),
        "ranges": rs,
    }
    head = {k: v for k, v in doc.items() if k != "ranges"}
    lines = ["    [%d, %d]" % (s_, e_) for s_, e_ in rs]
    body = json.dumps(head, indent=2, ensure_ascii=False)[:-2]  # drop the closing "\n}"
    OUT.write_text(body + ',\n  "ranges": [\n' + ",\n".join(lines) + "\n  ]\n}\n", encoding="utf-8")
    sys.stdout.write("wrote %d ranges, %d code points\n" % (len(rs), doc["count"]))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
