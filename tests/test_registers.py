"""S1a: country class of a corporate owner (design 3.3): uk | cd_ot | foreign | unknown. Whole phrase only, never guess."""
import csv
from pathlib import Path

import pytest

from ubograph import snapshot
from ubograph.vocab import registers

DATA = Path(__file__).resolve().parent.parent / "src" / "ubograph" / "data"
VOCAB = DATA.parent / "vocab"

US_STATES = (
    "Alabama Alaska Arizona Arkansas California Colorado Connecticut Delaware Florida Georgia Hawaii Idaho Illinois Indiana "
    "Iowa Kansas Kentucky Louisiana Maine Maryland Massachusetts Michigan Minnesota Mississippi Missouri Montana Nebraska "
    "Nevada Ohio Oklahoma Oregon Pennsylvania Tennessee Texas Utah Vermont Virginia Washington Wisconsin Wyoming"
).split() + ["New Hampshire", "New Jersey", "New Mexico", "New York", "North Carolina", "North Dakota", "Rhode Island",
             "South Carolina", "South Dakota", "West Virginia", "District of Columbia"]

CROWN_AND_TERRITORIES = [
    "Jersey", "Guernsey", "Isle of Man", "Anguilla", "Bermuda", "British Antarctic Territory",
    "British Indian Ocean Territory", "British Virgin Islands", "Cayman Islands", "Falkland Islands", "Gibraltar",
    "Montserrat", "Pitcairn, Henderson, Ducie and Oeno Islands", "Saint Helena, Ascension and Tristan da Cunha",
    "South Georgia and the South Sandwich Islands", "Sovereign Base Areas of Akrotiri and Dhekelia",
    "Turks and Caicos Islands",
]


@pytest.mark.parametrize("text", ["United Kingdom", "UNITED KINGDOM", "  united   kingdom  ", "England", "Wales", "Scotland",
                                  "Northern Ireland", "UK", "U.K.", "Great Britain", "England & Wales", "England and Wales",
                                  "United Kingdom (Great Britain)", "Scotland/UK"])
def test_uk(text):
    assert registers.classify_country(text) == "uk"


@pytest.mark.parametrize("text", CROWN_AND_TERRITORIES + ["BVI", "Cayman Is", "Cayman", "St Helena", "Saint Helena", "Alderney",
                                                          "Sark", "Turks & Caicos", "Isle Of Man", "JERSEY", "Jersey, Channel Islands",
                                                          "Virgin Islands, British", "Bailiwick of Guernsey"])
def test_crown_dependencies_and_overseas_territories(text):
    assert registers.classify_country(text) == "cd_ot"


@pytest.mark.parametrize("text", ["Luxembourg", "France", "Germany", "United States", "USA", "U.S.A.", "US", "United States of America",
                                  "Ireland", "Republic of Ireland", "Hong Kong", "Cyprus", "Netherlands", "The Netherlands",
                                  "Switzerland", "Singapore", "China", "People's Republic of China", "Cote d'Ivoire",
                                  "Côte d'Ivoire", "Czechia", "Czech Republic", "Korea, South", "Republic of Korea", "Türkiye",
                                  "Turkey", "UAE", "United Arab Emirates", "Mauritius", "Panama", "Liechtenstein", "Malta",
                                  "United States Virgin Islands", "US Virgin Islands", "Puerto Rico", "Marshall Islands",
                                  "Seychelles", "Belize", "Samoa", "Georgia"])
def test_foreign(text):
    assert registers.classify_country(text) == "foreign"


@pytest.mark.parametrize("state", US_STATES)
def test_every_us_state_is_foreign(state):
    assert registers.classify_country(state) == "foreign"
    assert registers.classify_country("State of " + state) == "foreign"


def test_us_spellings_of_the_demo_story_agree():
    got = {registers.classify_country(s) for s in ("United States", "USA", "U.S.A.", "Delaware", "State of Delaware")}
    assert got == {"foreign"}


@pytest.mark.parametrize("text", [None, "", "   ", "N/A", "n/a", "NA", "None", "Not applicable", "Not Applicable", "-", "--", ".",
                                  "Unknown", "Nil", "Other", "TBC", "Not stated", "Not known", "Atlantis", "Narnia", "Europe",
                                  "London", "Registrar of Companies", 42, ["UK"]])
def test_placeholders_and_unmatched_are_unknown_never_raise(text):
    assert registers.classify_country(text) == "unknown"


@pytest.mark.parametrize("text", ["Jersey City", "Guernsey Gold", "United Kingdom of Narnia", "Wales Street", "Luxembourg City",
                                  "North of England", "Kingdom", "United", "Isle", "Virgin Islands", "Guinea Pig",
                                  "France and Germany", "Republic of France Ltd", "Scotland, Texas"])
def test_whole_phrase_only_never_substring(text):
    assert registers.classify_country(text) == "unknown", text


def test_placeholder_predicate():
    for s in ("N/A", "none", "Not Applicable", "-", "", None, "  "):
        assert registers.is_placeholder(s) is True, s
    for s in ("UK", "Atlantis", "Registrar of Companies for England and Wales"):
        assert registers.is_placeholder(s) is False, s


# ---- the register place is read only when the country is missing ----

@pytest.mark.parametrize("place", ["Registrar of Companies for the United Kingdom", "Companies Register for England and Wales", "Registrar of Companies for England and Wales",
                                   "Registrar of Companies for Scotland", "Registrar of Companies for Northern Ireland",
                                   "Registrar of Companies for England and Wales Cardiff", "Register of Companies England and Wales", "England and Wales"])
def test_uk_register_places(place):
    assert registers.is_uk_register(place) is True
    assert registers.classify_entity(None, place) == "uk"
    assert registers.classify_entity("", place) == "uk"


@pytest.mark.parametrize("place", ["Registrar of Companies", "Registrar of Companies Luxembourg", "Luxembourg Business Registers",
                                   "Registrar of Companies Hong Kong", "Registrar of Companies, India", "", None, "N/A", "Register"])
def test_not_a_uk_register_place(place):
    assert registers.is_uk_register(place) is False
    assert registers.classify_entity(None, place) == "unknown"


def test_country_beats_place_when_present():
    assert registers.classify_entity("Luxembourg", "Registrar of Companies for England and Wales") == "foreign"
    assert registers.classify_entity("Jersey", "Registrar of Companies for England and Wales") == "cd_ot"
    assert registers.classify_entity("United Kingdom", "Registre de Commerce") == "uk"
    assert registers.classify_entity("Atlantis", "Registrar of Companies for England and Wales") == "unknown"  # present but unmatched: never overridden


def test_placeholder_country_counts_as_missing_for_the_place_rule():
    assert registers.classify_entity("N/A", "Registrar of Companies for the United Kingdom") == "uk"
    assert registers.classify_entity("N/A", None) == "unknown"
    assert registers.classify_entity("N/A", "Registrar of Companies") == "unknown"


def test_place_naming_a_country_is_not_read():
    # only the UK register table is used for the place: a foreign country in the place field stays unknown
    assert registers.classify_entity(None, "Luxembourg") == "unknown"
    assert registers.classify_entity(None, "Jersey") == "unknown"


def test_uk_evidence_predicate():
    assert registers.uk_evidence("England", None) is True
    assert registers.uk_evidence(None, "Registrar of Companies for the United Kingdom") is True
    assert registers.uk_evidence("Germany", "Registrar of Companies for the United Kingdom") is False
    assert registers.uk_evidence(None, None) is False


def test_results_stay_inside_the_snapshot_vocabulary():
    for t in ("UK", "Jersey", "France", "zzz", None):
        assert registers.classify_country(t) in snapshot.COUNTRY_CLASSES


# ---- the shipped tables ----

def rows(name, col):
    with ((VOCAB if name == "number_prefixes.csv" else DATA) / name).open(encoding="utf-8", newline="") as f:
        r = csv.DictReader(f)
        assert col in r.fieldnames, (name, r.fieldnames)
        return [row[col] for row in r]


@pytest.mark.parametrize("name,col", [("uk_names.csv", "name"), ("cd_ot.csv", "name"), ("foreign_countries.csv", "name"),
                                      ("number_prefixes.csv", "phrase")])
def test_tables_are_clean(name, col):
    vals = rows(name, col)
    assert vals and all(v == v.strip() and v for v in vals)
    normed = [registers.norm_phrase(v) for v in vals]
    assert all(normed)
    assert len(set(normed)) == len(normed), "duplicate phrase after normalisation in " + name


def test_the_three_country_tables_do_not_overlap():
    sets = {n: {registers.norm_phrase(v) for v in rows(n, "name")} for n in ("uk_names.csv", "cd_ot.csv", "foreign_countries.csv")}
    assert not sets["uk_names.csv"] & sets["cd_ot.csv"]
    assert not sets["uk_names.csv"] & sets["foreign_countries.csv"]
    assert not sets["cd_ot.csv"] & sets["foreign_countries.csv"]


def test_every_row_of_every_table_classifies_as_its_own_table():
    for name, want in (("uk_names.csv", "uk"), ("cd_ot.csv", "cd_ot"), ("foreign_countries.csv", "foreign")):
        for v in rows(name, "name"):
            assert registers.classify_country(v) == want, (name, v)
    for v in rows("number_prefixes.csv", "phrase"):
        assert registers.is_uk_register(v) is True, v


def test_foreign_table_is_wide_and_has_no_uk_or_dependency():
    assert len(rows("foreign_countries.csv", "name")) >= 250  # about 200 states and short forms, 50 US states, variants
    assert len(rows("cd_ot.csv", "name")) >= 17
    assert len(rows("uk_names.csv", "name")) >= 10


def test_the_bare_registrar_phrase_is_not_a_uk_register():
    assert "REGISTRAR OF COMPANIES" not in {registers.norm_phrase(v) for v in rows("number_prefixes.csv", "phrase")}


def test_cd_ot_table_has_a_group_column():
    with (DATA / "cd_ot.csv").open(encoding="utf-8", newline="") as f:
        r = csv.DictReader(f)
        assert r.fieldnames == ["name", "group"]
        assert {row["group"] for row in r} == {"crown_dependency", "overseas_territory"}


# ---- is_real_number (S1a-fix B2): the one rule S1c and verify_public share ----

@pytest.mark.parametrize("raw", [
    "N/A", "n/a", "NA", "N.A.", "NONE", "none", "UNKNOWN", "Not Applicable", "NIL", "TBC", "-", "--", "/", "0", "00000000",
    "0000 0000", "000-000", " ", "", "\t\n", None, 0, 12345678, ["12345678"],
])
def test_placeholders_and_zeros_are_not_real_numbers(raw):
    assert registers.is_real_number(raw) is False


@pytest.mark.parametrize("raw", ["12345678", "SC123456", "OC301234", " 01234567 ", "FC031234", "B-1234", "ZZ000001", "0A1"])
def test_ordinary_registration_numbers_are_real(raw):
    assert registers.is_real_number(raw) is True


def test_a_number_with_no_digit_is_not_real():
    assert registers.is_real_number("ABCDEFGH") is False
