"""Shipped copy has no live-source claims; only the exact FCDO country-list attribution is permitted."""

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
NEUTRAL_LINE = (
    "Built for public ownership registers such as the UK's persons with significant control register. "
    "This entry ships invented data only and connects to no register."
)
FCDO_ATTRIBUTION = "Contains public sector information licensed under the Open Government Licence v3.0"
README_COUNTRY_LINE = "Country names: FCDO list, Open Government Licence v3.0."
BANNED = re.compile(
    r"companies\s+house|\bOGL\b|open\s+government\s+licen|"
    r"based\s+on\s+real|real\s+(?:cases|companies|people|example)|inspired\s+by",
    re.IGNORECASE,
)
# One exact exception per file. A phrase in any other file, or any additional variant, remains banned.
ATTRIBUTION_ALLOWLIST = {
    "src/ubograph/data/countries.json": (FCDO_ATTRIBUTION,),
    "src/ubograph/countries.py": (FCDO_ATTRIBUTION,),
    "contracts/snapshot.schema.json": (FCDO_ATTRIBUTION,),
    "README.md": (README_COUNTRY_LINE,),
    "tools/check_secrets.py": ("Companies House style API key",),
}
TEXT_SUFFIXES = {".md", ".txt", ".json", ".py", ".csv", ".toml", ".mk", ".example", ".mjs", ".js", ".ts", ".tsx", ".css", ".html", ".yaml", ".yml", ".sh"}


def shipped_text_files():
    paths = [ROOT / name for name in ("README.md", "pyproject.toml", "Makefile", ".env.example")]
    for folder in ("docs", "contracts", "src", "web/public", "tools"):
        paths.extend((ROOT / folder).rglob("*"))
    return sorted(p for p in paths if p.is_file() and (p.suffix.lower() in TEXT_SUFFIXES or p.name == "Makefile"))


def remove_allowlisted(rel, text):
    if rel == "README.md":
        text = text.replace(NEUTRAL_LINE, "")
    for allowed in ATTRIBUTION_ALLOWLIST.get(rel, ()):
        text = text.replace(allowed, "", 1)
    return text


def test_shipped_text_has_no_real_data_claims_or_sources():
    hits = []
    for path in shipped_text_files():
        rel = path.relative_to(ROOT).as_posix()
        text = path.read_text(encoding="utf-8")
        text = remove_allowlisted(rel, text)
        for match in BANNED.finditer(text):
            hits.append(f"{rel}:{text.count(chr(10), 0, match.start()) + 1}: {match.group(0)}")
    assert not hits, "forbidden real-data wording remains:\n" + "\n".join(hits)


def test_truth_gate_rejects_all_phrases_and_only_allows_the_named_attribution():
    for phrase in ("Companies" + " House", "O" + "GL", "Open Government" + " Licence", "based on real", "real example", "inspired by"):
        assert BANNED.search(phrase), phrase
    assert not BANNED.search(NEUTRAL_LINE)
    assert BANNED.search(FCDO_ATTRIBUTION)
    assert BANNED.search(remove_allowlisted("src/ubograph/data/countries.json", FCDO_ATTRIBUTION)) is None
    assert BANNED.search(remove_allowlisted("another/file.json", FCDO_ATTRIBUTION))
