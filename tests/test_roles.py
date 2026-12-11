"""S1a: UK register `officer_role` values (design 4.1, 14.1.1). Public vocabulary, not personal data."""
import csv
from collections import Counter
from pathlib import Path

import pytest

from ubograph import snapshot
from ubograph.vocab import roles

DATA = Path(__file__).resolve().parent.parent / "src" / "ubograph" / "data"

# role -> (role_class, corporate, nominee), written by hand from the design
EXPECTED = {
    "director": ("director", False, False),
    "nominee-director": ("director", False, True),
    "corporate-director": ("director", True, False),
    "corporate-nominee-director": ("director", True, True),
    "secretary": ("secretary", False, False),
    "nominee-secretary": ("secretary", False, True),
    "corporate-secretary": ("secretary", True, False),
    "corporate-nominee-secretary": ("secretary", True, True),
    "llp-member": ("llp_member", False, False),
    "llp-designated-member": ("llp_member", False, False),
    "corporate-llp-member": ("llp_member", True, False),
    "corporate-llp-designated-member": ("llp_member", True, False),
    "cic-manager": ("manager", False, False),
    "managing-officer": ("manager", False, False),
    "corporate-managing-officer": ("manager", True, False),
    # EEIG roles as in the public UK register enumerations (api-enumerations, constants.yml, officer_role)
    "manager-of-an-eeig": ("manager", False, False),
    "corporate-manager-of-an-eeig": ("manager", True, False),
    "judicial-factor": ("other", False, False),
    "receiver-and-manager": ("other", False, False),
    "general-partner-in-a-limited-partnership": ("other", False, False),
    "limited-partner-in-a-limited-partnership": ("other", False, False),
    "corporate-general-partner-in-a-limited-partnership": ("other", True, False),
    "corporate-limited-partner-in-a-limited-partnership": ("other", True, False),
    "member-of-a-management-organ": ("other", False, False),
    "member-of-a-supervisory-organ": ("other", False, False),
    "member-of-an-administrative-organ": ("other", False, False),
    "corporate-member-of-a-management-organ": ("other", True, False),
    "corporate-member-of-a-supervisory-organ": ("other", True, False),
    "corporate-member-of-an-administrative-organ": ("other", True, False),
    "person-authorised-to-accept": ("other", False, False),
    "person-authorised-to-represent": ("other", False, False),
    "person-authorised-to-represent-and-accept": ("other", False, False),
}


@pytest.mark.parametrize("role", sorted(EXPECTED))
def test_each_known_role(role):
    r = roles.classify_role(role)
    assert (r.role_class, r.corporate, r.nominee) == EXPECTED[role], role
    assert r.known is True


def test_every_row_of_the_csv_is_in_the_expected_table_and_back():
    with (DATA / "officer_roles.csv").open(encoding="utf-8", newline="") as f:
        reader = csv.DictReader(f)
        assert reader.fieldnames == ["role", "role_class", "corporate", "nominee"]
        got = {row["role"]: (row["role_class"], row["corporate"] == "1", row["nominee"] == "1") for row in reader}
    assert got == EXPECTED


def test_every_corporate_prefixed_role_is_corporate():
    for role in EXPECTED:
        assert roles.classify_role(role).corporate is role.startswith("corporate-")


@pytest.mark.parametrize("raw", [None, "", " ", "wizard", "Director of Everything", 3, "directorx"])
def test_unknown_maps_to_other_never_raises(raw):
    r = roles.classify_role(raw)
    assert (r.role_class, r.nominee, r.known) == ("other", False, False)
    assert r.corporate is False


def test_unknown_corporate_prefix_is_still_corporate():
    r = roles.classify_role("corporate-grand-wizard")
    assert r.known is False and r.role_class == "other" and r.corporate is True and r.nominee is False


def test_nominee_in_an_unknown_role_is_read_from_the_prefix_words_only():
    r = roles.classify_role("nominee-wizard")
    assert r.known is False and r.nominee is True and r.role_class == "other"


def test_case_and_space_are_forgiven():
    assert roles.classify_role("  Corporate-Director ").role_class == "director"


def test_unknown_is_counted_by_string():
    c = Counter()
    roles.classify_role("wizard", c)
    roles.classify_role("wizard", c)
    roles.classify_role("director", c)
    assert c == Counter({"wizard": 2})


def test_role_slug_goes_into_an_officer_of_row():
    for role in EXPECTED:
        r = roles.classify_role(role)
        snapshot.validate_row("OFFICER_OF", {"id": "o:x1", "src": "c:ZZ000001", "dst": "c:ZZ000002", "role": role,
                                             "role_class": r.role_class, "nominee": r.nominee, "appointed_on": None})
    assert set(roles.ROLE_CLASSES) == set(snapshot.ROLE_CLASSES)


def test_the_design_corporate_test():
    # design 14.1.1: corporate if role starts with corporate-, or the role is in the corporate set, or identification present
    assert roles.is_corporate_role("corporate-managing-officer") is True
    assert roles.is_corporate_role("director") is False
    assert roles.is_corporate_role(None) is False


def test_the_old_long_eeig_spellings_are_not_in_the_table():
    for old in ("manager-of-a-european-economic-interest-grouping",
                "corporate-manager-of-a-european-economic-interest-grouping"):
        r = roles.classify_role(old)
        assert r.known is False
