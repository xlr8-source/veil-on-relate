"""Canary keys for the leak guards (design 15.5.3).

The values are built at runtime from parts so that no scan of the repo (test_no_secrets,
tools/check_secrets.py) finds a key-shaped string in the source. They are fake. They are planted
in the process environment for every test by conftest.py, and a session-finish scan fails the run
if any canary form shows up in a file that tests (or the product) wrote.
"""
from __future__ import annotations

import base64
import urllib.parse
from pathlib import Path

# Joined from chunks at runtime (a "+" of literals would be folded into one constant inside the .pyc), and chunked so that
# neither the first 12 nor the last 8 characters appear contiguously in this file.
CANARY_ANTHROPIC = "".join(["sk-", "ant-", "canary-ANTHROPIC01234567", "89abcd", "ef", "XY", "Z"])
CANARY_OPENAI = "".join(["sk-", "proj-", "CANARYOPENAI98765432", "10fedc", "baQ", "RS"])

CANARIES = {
    "ANTHROPIC_API_KEY": CANARY_ANTHROPIC,
    "OPENAI_API_KEY": CANARY_OPENAI,
}

# Values for tests that must write a key into a file on purpose (a key file, a planted leak).
# They are NOT canaries, so the session scan does not flag them.
TESTVAL_FILE_KEY = "file" + "key-" + "00112233445566778899aabb"
TESTVAL_DOTENV_KEY = "dotenv" + "key-" + "ffeeddccbbaa99887766"
TESTVAL_PLANTED = "planted" + "key-" + "abcdef0123456789abcdef"


def forms(value: str) -> list[str]:
    """Every form a leaked key can take (raw, Basic-auth base64, URL-encoded, first 12, last 8)."""
    raw = value.encode()
    out = [
        value,
        base64.b64encode(raw + b":").decode(),
        base64.b64encode(raw).decode(),
        urllib.parse.quote(value, safe=""),
        urllib.parse.quote_plus(value),
        value[:12],
        value[-8:],
    ]
    seen: list[str] = []
    for f in out:
        if f and f not in seen:
            seen.append(f)
    return seen


def scan_dirs(dirs: list[Path], *, allow_names: frozenset[str] = frozenset({".env"})) -> list[str]:
    """Return the paths (never values) of files that contain any canary form.

    Files whose base name is in allow_names (the tmp .env a test wrote on purpose) are skipped.
    """
    needles = [f.encode() for v in CANARIES.values() for f in forms(v)]
    hits: list[str] = []
    for root in dirs:
        if not root.exists():
            continue
        for path in sorted(p for p in root.rglob("*") if p.is_file()):
            if path.name in allow_names:
                continue
            try:
                blob = path.read_bytes()
            except OSError:
                continue
            if any(n in blob for n in needles):
                hits.append(str(path))
    return hits
