"""G1b v2 chat lane (rulings T6, T7, G4): the card words that are true on the fictional demo world, and the Cypher copy button.

Additive keys only: every existing contract value stays (pinned in tests/test_voice.py and tests/test_ui_text_demo_kickers.py).
The key, the exact words and the door each key is drawn on are in the lane report.
"""
import json
import re
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
UI_TEXT = json.loads((REPO / "contracts" / "ui_text.json").read_text(encoding="utf-8"))
STRINGS_TS = (REPO / "web" / "src" / "genui" / "strings.ts").read_text(encoding="utf-8")
GENUI = UI_TEXT["genui"]

NEW_KEYS = {
    "effective_demo": "Effective control, from the control bands",
    "range_note_demo": "a range from the bands, not an exact figure",
    "badge_target_landing": "Asked about",
    "badge_top_owner": "Top owner",
    "origin_typed_label": "fixed query",
    "source_owners_query": "the owners query",
    "source_other_query": "the query",
    "source_demo": "demo data",
    "copy_cypher": "Copy Cypher",
}


def test_the_new_card_words_are_in_the_contract_with_the_agreed_text():
    for key, text in NEW_KEYS.items():
        assert GENUI[key] == text, key


def test_the_only_control_words_and_the_typed_origin_are_fictional_data_copy():
    assert GENUI["effective"] == "Effective control, from the control bands"
    assert GENUI["range_note"] == "a range from the bands, not an exact figure"
    assert UI_TEXT["badges"]["target"] == "You asked"
    assert UI_TEXT["badges"]["top"] == "Top"
    assert GENUI["origins"]["typed"] == "typed"  # ruling G4: the chip is drawn from origin_typed_label, this value stays
    assert set(GENUI["origins"]) == {"typed", "agent", "translator", "user"}
    assert GENUI["show_cypher"] == "Show Cypher" and GENUI["hide_cypher"] == "Hide Cypher"  # kept: the contract is additive only


def test_the_demo_words_make_no_claim_about_a_filing_or_a_register():
    for key in ("effective_demo", "range_note_demo", "source_demo", "source_owners_query", "source_other_query"):
        assert not re.search(r"filed|filing|Companies House", GENUI[key], re.I), key


def test_no_new_key_uses_the_ubo_term():
    for key in NEW_KEYS:
        assert not re.search(r"ultimate beneficial owner|\bUBOs?\b", GENUI[key], re.I), key


def test_the_cards_hold_the_same_words_as_the_contract():
    for key, text in NEW_KEYS.items():
        assert "'%s'" % text in STRINGS_TS, key


def test_no_tool_name_is_a_card_word():
    for key in ("source_owners_query", "source_other_query", "source_demo"):
        assert not re.search(r"\w_\w", GENUI[key]), key
