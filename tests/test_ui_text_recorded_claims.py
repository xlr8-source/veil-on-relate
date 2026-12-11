"""FX0f (FX0 review2 MUST-1): a worked example's answer card never says "Backed by the register".

The examples were written by hand on an earlier small example set, so no register backs them. Their verdict chips use a recorded twin per
verdict (contract claims_recorded, read by web/src/genui/strings.ts as T.claimsRecorded). Words: Orbit 19 Nov for supported, the
other two on the same pattern. A real run keeps the register words (claims).
Additive keys only.
"""
import json
import re
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
UI_TEXT = json.loads((REPO / "contracts" / "ui_text.json").read_text(encoding="utf-8"))
STRINGS_TS = (REPO / "web" / "src" / "genui" / "strings.ts").read_text(encoding="utf-8")
ANSWER_TSX = (REPO / "web" / "src" / "genui" / "answer.tsx").read_text(encoding="utf-8")


def test_each_verdict_has_a_recorded_twin_with_the_agreed_words():
    assert set(UI_TEXT["claims_recorded"]) == set(UI_TEXT["claims"])
    assert UI_TEXT["claims_recorded"] == {
        "supported": "Example data, not the register",
        "unsupported": "Example data, no record found for this",
        "invalid": "Example data, does not match the record",
    }


def test_the_recorded_twins_say_example_data_and_never_claim_the_register_a_filing_or_the_demo_data():
    for key, words in UI_TEXT["claims_recorded"].items():
        assert words.startswith("Example data, "), key
        assert not re.search(r"backed|Companies House|filed|demo data", words, re.I), key


def test_the_real_words_are_unchanged():
    assert UI_TEXT["claims"] == {
        "supported": "Backed by this data",
        "unsupported": "No record in this data",
        "invalid": "Does not match this data",
    }


def test_the_answer_card_picks_the_twin_when_it_plays_a_recording():
    assert "claimsRecorded: uiText.claims_recorded" in STRINGS_TS
    assert re.search(r"recorded\s*\?\s*T\.claimsRecorded\[verdict\]\s*:\s*T\.claims\[verdict\]", ANSWER_TSX)
