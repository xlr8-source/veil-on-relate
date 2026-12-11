"""FX0d (Orbit FX0 rule 3, FX0c ruling a): a recorded run was made on an earlier small example set, not on the demo data the site draws.

The chain-card kickers and the source line of a recorded card have a third twin that says so. Additive keys only; the real and demo wording
stay pinned in tests/test_voice.py and tests/test_ui_text_demo_kickers.py.
"""
import json
import re
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
UI_TEXT = json.loads((REPO / "contracts" / "ui_text.json").read_text(encoding="utf-8"))
STRINGS_TS = (REPO / "web" / "src" / "genui" / "strings.ts").read_text(encoding="utf-8")
GENUI = UI_TEXT["genui"]
KEYS = ("owners_kicker_recorded", "connected_kicker_recorded", "source_recorded")


def test_the_recorded_twins_are_in_the_contract_with_the_agreed_words():
    assert GENUI["owners_kicker_recorded"] == "Beneficial owner (by the register's test, in an earlier small example set)"  # AI-T2c (Orbit): the register's test
    assert GENUI["connected_kicker_recorded"] == "Connected, in an earlier small example set"
    assert GENUI["source_recorded"] == "an earlier small example set"


def test_the_recorded_twins_never_name_the_demo_data_or_a_filing():
    for key in KEYS:
        assert not re.search(r"demo data|Companies House|as filed|filed", GENUI[key], re.I), key


def test_the_cards_hold_the_same_recorded_words_as_the_contract():
    for key in KEYS:
        if key == "source_recorded":
            continue
        assert "uiText.genui.%s" % key in STRINGS_TS, key


def test_the_fictional_and_recorded_twins_remain_distinct():
    assert GENUI["owners_kicker_demo"] == "Beneficial owner (by the register's test, in the demo data)"
    assert GENUI["connected_kicker_demo"] == "Connected, in the demo data"
    assert GENUI["source_demo"] == "demo data"
    assert "owners_kicker" not in GENUI
