"""S1a: PSC statement codes (design 3.5 item 6, 6.1). Free text is never read; unknown codes become `other`."""
from collections import Counter

import pytest

from ubograph import snapshot
from ubograph.vocab import statements

EIGHTEEN = (
    "all-beneficial-owners-identified",
    "at-least-one-beneficial-owner-unidentified",
    "awaiting-confirmation-from-psc",
    "no-beneficial-owner-identified",
    "no-individual-or-entity-with-signficant-control",
    "no-individual-or-entity-with-signficant-control-partnership",
    "nobody-has-become-or-ceased-to-be-a-beneficial-owner",
    "psc-contacted-but-no-response",
    "psc-contacted-but-no-response-partnership",
    "psc-details-not-confirmed",
    "psc-exists-but-not-identified",
    "psc-has-failed-to-confirm-changed-details",
    "psc-has-failed-to-confirm-changed-details-partnership",
    "restrictions-notice-issued-to-psc",
    "restrictions-notice-issued-to-psc-partnership",
    "somebody-has-become-or-ceased-to-be-a-beneficial-owner",
    "steps-to-find-psc-not-yet-completed",
    "steps-to-find-psc-not-yet-completed-partnership",
)
# written out from design section 6.1, not read back from the module
UNDISCLOSED = {
    "psc-exists-but-not-identified", "psc-details-not-confirmed", "psc-contacted-but-no-response",
    "awaiting-confirmation-from-psc", "steps-to-find-psc-not-yet-completed", "at-least-one-beneficial-owner-unidentified",
    "no-beneficial-owner-identified", "psc-has-failed-to-confirm-changed-details", "restrictions-notice-issued-to-psc",
}


def test_there_are_18_codes():
    assert len(EIGHTEEN) == len(set(EIGHTEEN)) == 18
    assert tuple(statements.CODES) == EIGHTEEN
    assert "other" not in statements.CODES


@pytest.mark.parametrize("code", EIGHTEEN)
def test_each_code_maps_to_itself(code):
    assert statements.map_statement(code) == code


def test_the_misspelling_as_filed_is_kept():
    assert "no-individual-or-entity-with-signficant-control" in statements.CODES
    assert "no-individual-or-entity-with-significant-control" not in statements.CODES
    assert statements.map_statement("no-individual-or-entity-with-significant-control") == "other"


@pytest.mark.parametrize("raw", [None, "", "  ", "something-new", "John Smith has not replied", 7, "PSC-EXISTS-BUT-NOT-IDENTIFIED-ish",
                                 "psc-exists-but-not-identified; also free text"])
def test_unknown_maps_to_other_never_raises(raw):
    assert statements.map_statement(raw) == "other"


def test_case_and_space_are_forgiven_for_a_known_code():
    assert statements.map_statement("  PSC-Exists-But-Not-Identified ") == "psc-exists-but-not-identified"


def test_unknown_is_counted_by_string_and_other_free_text_is_not_kept_in_the_output():
    c = Counter()
    out = statements.map_statement("brand-new-code", c)
    statements.map_statement("brand-new-code", c)
    statements.map_statement("psc-exists-but-not-identified", c)
    assert out == "other" and c == Counter({"brand-new-code": 2})


# S1a-fix2 ruling 1: one accepted code beyond the 18 joins UNDISCLOSED
EXTRA = "information-not-provided-for-at-least-one-beneficial-owner"


# S1a-sec item 7: the combined overseas-entity filing code is accepted and undisclosed too
EXTRA2 = "at-least-one-beneficial-owner-unidentified-and-information-not-provided-for-at-least-one-beneficial-owner"


def test_undisclosed_set_is_the_design_set_plus_the_ruled_extras():
    assert set(statements.UNDISCLOSED) == UNDISCLOSED | {EXTRA, EXTRA2}
    assert UNDISCLOSED <= set(EIGHTEEN)
    assert EXTRA not in EIGHTEEN


def test_the_extra_code_is_accepted_but_not_one_of_the_18():
    assert tuple(statements.CODES) == EIGHTEEN and len(statements.CODES) == 18
    assert EXTRA in statements.ACCEPTED and EXTRA not in statements.CODES
    c = Counter()
    assert statements.map_statement(EXTRA, c) == EXTRA and not c
    assert statements.map_statement("  " + EXTRA.upper() + " ") == EXTRA
    assert statements.is_undisclosed([EXTRA]) is True
    assert statements.is_undisclosed(statements.map_statements([EXTRA])) is True
    assert statements.map_statements(EXTRA) == [EXTRA]
    snapshot.validate_row("Company", {"id": "c:ZZ000001", "number": "ZZ000001", "name": "X", "status": "active",
                                      "category": "llp", "incorporated": None, "sic": [], "origin": None,
                                      "address_shared": None, "statements": [EXTRA], "exempt": False,
                                      "accounts": None, "officers_status": "not_fetched"})


def test_the_combined_extra_code_is_accepted_undisclosed_and_unverified():
    assert EXTRA2 not in EIGHTEEN and EXTRA2 in statements.ACCEPTED and EXTRA2 not in statements.CODES
    c = Counter()
    assert statements.map_statement(EXTRA2, c) == EXTRA2 and not c
    assert statements.map_statement("  " + EXTRA2.upper() + " ") == EXTRA2
    assert statements.is_undisclosed([EXTRA2]) is True
    assert statements.is_undisclosed(statements.map_statements([EXTRA2])) is True
    assert statements.map_statements(EXTRA2) == [EXTRA2]
    assert statements.is_verified(EXTRA2) is False and EXTRA2 in statements.UNVERIFIED
    assert statements.map_statement(EXTRA2 + "-partnership") == "other"
    assert statements.is_undisclosed([EXTRA2 + "-partnership"]) is False


def test_the_extra_code_is_flagged_unverified_until_real_data_shows_it():
    assert statements.is_verified(EXTRA) is False and EXTRA in statements.UNVERIFIED


def test_the_extra_code_has_no_partnership_form():
    c = Counter()
    assert statements.map_statement(EXTRA + "-partnership", c) == "other" and sum(c.values()) == 1
    assert statements.is_undisclosed([EXTRA + "-partnership"]) is False


# illustrative overseas-entity filing codes (the exact spellings are not pinned here): not accepted, so other and counted
@pytest.mark.parametrize("raw", ["change-to-beneficial-owner-details", "no-change-to-beneficial-owner-details",
                                 "no-change-overseas-entity", "change-overseas-entity-details"])
def test_overseas_entity_change_codes_map_to_other_and_are_counted(raw):
    c = Counter()
    assert statements.map_statement(raw, c) == "other"
    assert c == Counter({raw: 1})
    assert statements.is_undisclosed(statements.map_statements([raw])) is False


@pytest.mark.parametrize("code", EIGHTEEN)
def test_is_undisclosed_per_code(code):
    # S1a-fix ruling: a "-partnership" variant is undisclosed exactly when its base code is
    base = code[: -len("-partnership")] if code.endswith("-partnership") else code
    assert statements.is_undisclosed([code]) is (base in UNDISCLOSED)


def test_is_undisclosed_over_a_list():
    assert statements.is_undisclosed(["all-beneficial-owners-identified", "psc-exists-but-not-identified"]) is True
    assert statements.is_undisclosed([]) is False
    assert statements.is_undisclosed(["other"]) is False
    assert statements.is_undisclosed(["no-individual-or-entity-with-signficant-control"]) is False


def test_map_statements_dedupes_sorts_and_fits_the_company_row():
    out = statements.map_statements(["psc-exists-but-not-identified", "zzz", "all-beneficial-owners-identified",
                                     "psc-exists-but-not-identified", None])
    assert out == ["all-beneficial-owners-identified", "other", "psc-exists-but-not-identified"]
    row = {"id": "c:ZZ000001", "number": "ZZ000001", "name": "X Ltd", "status": "active", "category": "private-limited-company",
           "incorporated": None, "sic": [], "origin": None, "address_shared": None, "statements": out, "exempt": False,
           "accounts": None, "officers_status": "not_fetched"}
    snapshot.validate_row("Company", row)
    assert statements.map_statements([]) == [] and statements.map_statements(None) == []


# ---- S1a-fix: partnership variants, unverified flag, bare strings ----
# the seven base statements that UK register documents with a "-partnership" form
SEVEN = ("no-individual-or-entity-with-signficant-control", "psc-exists-but-not-identified", "psc-details-not-confirmed",
         "steps-to-find-psc-not-yet-completed", "psc-contacted-but-no-response", "psc-has-failed-to-confirm-changed-details",
         "restrictions-notice-issued-to-psc")


@pytest.mark.parametrize("base", SEVEN)
def test_a_partnership_variant_maps_like_its_base(base):
    variant = base + "-partnership"
    assert statements.map_statement(variant) == variant  # a known code, not "other", and not collapsed into its base
    c = Counter()
    statements.map_statement(variant, c)
    assert not c
    assert statements.is_undisclosed([variant]) is statements.is_undisclosed([base])
    assert statements.is_undisclosed([variant]) is (base in UNDISCLOSED)
    snapshot.validate_row("Company", {"id": "c:ZZ000001", "number": "ZZ000001", "name": "X", "status": "active",
                                      "category": "llp", "incorporated": None, "sic": [], "origin": None,
                                      "address_shared": None, "statements": [variant], "exempt": False,
                                      "accounts": None, "officers_status": "not_fetched"})


@pytest.mark.parametrize("raw", ["psc-exists-but-not-identified-partnership", "psc-details-not-confirmed-partnership",
                                 "PSC-Contacted-But-No-Response-Partnership "])
def test_partnership_variants_are_undisclosed_where_the_base_is(raw):
    assert statements.is_undisclosed(statements.map_statements([raw])) is True


def test_partnership_of_a_code_that_has_no_partnership_form_is_unknown():
    c = Counter()
    assert statements.map_statement("all-beneficial-owners-identified-partnership", c) == "other"
    assert statements.map_statement("psc-exists-but-not-identified-partnership-partnership", c) == "other"
    assert sum(c.values()) == 2


def test_no_partnership_undisclosed_code_is_missed():
    for code in statements.UNDISCLOSED:
        assert statements.is_undisclosed([code + "-partnership"]) is (code in SEVEN)


def test_unseen_codes_are_flagged_unverified_and_seen_codes_are_not():
    seen_14 = {c for c in EIGHTEEN if not c.endswith("-partnership")} | {
        "no-individual-or-entity-with-signficant-control-partnership"}
    assert statements.is_verified("psc-exists-but-not-identified") is True
    assert statements.is_verified("no-individual-or-entity-with-signficant-control-partnership") is True
    for code in EIGHTEEN:
        assert statements.is_verified(code) is (code in seen_14), code
    assert statements.is_verified("psc-exists-but-not-identified-partnership") is False
    assert statements.is_verified("psc-details-not-confirmed-partnership") is False
    assert statements.is_verified("something-new") is False
    assert statements.UNVERIFIED == {c for c in statements.ACCEPTED if not statements.is_verified(c)}
    assert statements.UNVERIFIED <= set(statements.ACCEPTED) and not (statements.UNVERIFIED & seen_14)


def test_a_bare_string_is_one_statement_not_a_list_of_characters():
    c = Counter()
    assert statements.map_statements("psc-exists-but-not-identified", c) == ["psc-exists-but-not-identified"]
    assert not c
    assert statements.map_statements("zzz", c) == ["other"] and c == Counter({"zzz": 1})
    assert statements.map_statements("", c) == [] and statements.map_statements(b"x") == []
