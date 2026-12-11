"""The chain-card kickers use fictional wording on every app door."""
import json
import re
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
UI_TEXT = json.loads((REPO / "contracts" / "ui_text.json").read_text(encoding="utf-8"))
STRINGS_TS = (REPO / "web" / "src" / "genui" / "strings.ts").read_text(encoding="utf-8")
GENUI = UI_TEXT["genui"]


def test_the_demo_kickers_are_in_the_contract_with_the_agreed_words():
    assert GENUI["owners_kicker_demo"] == "Beneficial owner (by the register's test, in the demo data)"  # AI-T2c (Orbit): the register's test
    assert GENUI["connected_kicker_demo"] == "Connected, in the demo data"


def test_the_demo_kickers_make_no_claim_about_a_filing():
    for key in ("owners_kicker_demo", "connected_kicker_demo"):
        assert not re.search(r"Companies House|as filed", GENUI[key], re.I), key


def test_source_specific_kickers_are_removed():
    assert "owners_kicker" not in GENUI
    assert "connected_kicker" not in GENUI


def test_the_cards_hold_the_same_demo_words_as_the_contract():
    for key in ("owners_kicker_demo", "connected_kicker_demo"):
        assert "uiText.genui.%s" % key in STRINGS_TS, key
