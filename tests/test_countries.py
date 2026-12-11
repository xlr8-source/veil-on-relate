"""S1-country: nationality and country of residence come from a CLOSED FCDO country and territory list.
A value that is not on it is dropped at snapshot build (never kept raw) and refused by verify-public."""
import json
import re
import sys
import tomllib
from pathlib import Path

import pytest

from ubograph import countries, privacy, snapshot as sn
from ubograph.fixtures import world, world2

sys.path.insert(0, str(Path(__file__).resolve().parent))
from test_privacy import load, real, rewrite, snap  # noqa: E402,F401
from test_snapshot import person, write  # noqa: E402

REPO = Path(__file__).resolve().parent.parent
DATA = json.loads((REPO / "src" / "ubograph" / "data" / "countries.json").read_text(encoding="utf-8"))
RESIDENCE_PIN = 213 + 177 + 6
NAME_SHAPED = ["Jane Doe", "Smith", "Jane D.", "Doe", "Mary-Jane O'Neil", "Omar Khan", "Zoe"]


# ---- the data file: provenance, size, shape ----

def test_the_data_file_carries_its_source_dates_and_licence():
    s = DATA["source"]
    assert s["page"] == "https://www.gov.uk/government/publications/geographical-names-and-information"
    assert len(s["files"]) == 3 and all(re.fullmatch(r"https://assets\.publishing\.service\.gov\.uk/media/[0-9a-f]+/[^/]+\.csv", u) for u in s["files"])
    for key in ("first_published", "last_updated", "retrieved"):
        assert re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", s[key]), key
    assert s["licence"] == "Contains public sector information licensed under the Open Government Licence v3.0"
    assert "open-government-licence/version/3" in s["licence_url"]


def test_the_list_has_the_published_number_of_places():
    by = {}
    for p in DATA["places"]:
        by.setdefault(p["list"], []).append(p)
    assert {k: len(v) for k, v in by.items()} == {"countries": 196, "crown_dependencies": 3, "overseas_territories": 14}


def test_every_place_and_citizen_name_is_words_and_the_names_are_unique():
    names = [p["name"] for p in DATA["places"]]
    assert len(set(names)) == len(names)
    for p in DATA["places"]:
        for text in [p["name"]] + p["citizens"]:
            assert sn._country_words(text), text  # noqa: SLF001 - the structural rule still sits under the vocabulary


def test_every_citizen_name_is_cut_from_the_published_text():
    for p in DATA["places"]:
        for c in p["citizens"]:
            assert c in p["citizen_names"], (p["name"], c)
        if p["citizen_names"].strip().lower() == "not applicable":
            assert p["citizens"] == [], p["name"]


def test_the_vocabulary_sizes_are_pinned():
    assert len(countries.NATIONALITIES) == 225 and len(countries.RESIDENCES) == RESIDENCE_PIN
    # nationalities: 221 published citizen names + 4 UK variants. residences: 213 names + 177 official names that differ from the name +
    # 6 UK variants. Every one is kept as written.


def test_package_data_ships_the_json_file():
    cfg = tomllib.loads((REPO / "pyproject.toml").read_text())
    assert "data/*.json" in cfg["tool"]["setuptools"]["package-data"]["ubograph"]


# ---- normalising: known demonyms and names map, unknown goes to None ----

@pytest.mark.parametrize("raw,want", [("British", "British"), ("French", "French"), ("Afghan", "Afghan"), ("Congolese (DRC)", "Congolese (DRC)"),
                                      ("british", "British"), ("  BRITISH ", "British"), ("Irish", "Irish"), ("Manx", "Manx"),
                                      ("Cayman Islander", "Cayman Islander"), ("Citizen of St Christopher (St Kitts) and Nevis",
                                                                               "Citizen of St Christopher (St Kitts) and Nevis")])
def test_a_known_demonym_maps_to_its_published_form(raw, want):
    assert countries.nationality(raw) == want


@pytest.mark.parametrize("raw,want", [("France", "France"), ("united kingdom", "United Kingdom"), ("Congo (Democratic Republic)", "Congo (Democratic Republic)"),
                                      ("Guernsey, Alderney, Sark", "Guernsey, Alderney, Sark"), ("St. Kitts and Nevis", "St Kitts and Nevis"),
                                      ("Isle of Man", "Isle of Man")])
def test_a_known_country_name_maps_to_its_published_form(raw, want):
    assert countries.residence(raw) == want


@pytest.mark.parametrize("raw", ["Briton", "British", "Turk", "Turkish"])
def test_both_fcdo_citizen_names_stay_as_written(raw):
    """FCDO lists 'Briton, British' for GB and 'Turk, Turkish' for TR: both are published, neither is rewritten into the other."""
    assert countries.nationality(raw) == raw and countries.is_nationality(raw)


def test_the_data_file_has_no_citizen_aliases():
    assert not any("citizen_aliases" in p for p in DATA["places"])


UK_NATIONALITIES = ["English", "Welsh", "Scottish", "Northern Irish"]
UK_RESIDENCES = ["England", "Scotland", "Wales", "Northern Ireland", "UK", "Great Britain"]


@pytest.mark.parametrize("raw", UK_NATIONALITIES)
def test_a_uk_nation_as_a_nationality_is_kept_as_written(raw):
    assert countries.nationality(raw) == raw and countries.is_nationality(raw)


@pytest.mark.parametrize("raw", UK_RESIDENCES)
def test_a_uk_nation_or_short_form_as_a_residence_is_kept_as_written(raw):
    assert countries.residence(raw) == raw and countries.is_residence(raw)


@pytest.mark.parametrize("raw,want", [("U.K.", "UK"), ("uk", "UK"), ("england", "England"), (" great  britain ", "Great Britain"),
                                      ("northern ireland", "Northern Ireland"), ("ENGLISH", "English"), ("northern irish", "Northern Irish")])
def test_case_spacing_and_full_stops_fold_to_the_listed_spelling(raw, want):
    got = countries.residence(raw) if want in UK_RESIDENCES else countries.nationality(raw)
    assert got == want


def test_a_uk_variant_is_not_mapped_to_british_or_the_united_kingdom():
    assert countries.nationality("English") != "British" and countries.residence("England") != "United Kingdom"
    assert not countries.is_residence("English") and not countries.is_nationality("England")


def test_every_variant_in_the_data_file_is_kept_as_written_and_has_a_reason():
    got = {k: sorted(v["form"] for v in vs) for k, vs in DATA["variants"].items()}
    assert got == {"nationality": sorted(UK_NATIONALITIES), "residence": sorted(UK_RESIDENCES)}
    for k, vs in DATA["variants"].items():
        for v in vs:
            assert set(v) == {"form", "reason"} and v["reason"].strip()
            assert (v["form"] in countries.NATIONALITIES) if k == "nationality" else (v["form"] in countries.RESIDENCES)


@pytest.mark.parametrize("raw", ["The Islamic Republic of Afghanistan", "Republic of T\u00fcrkiye", "Bailiwick of Jersey",
                                 "The United Kingdom of Great Britain and Northern Ireland", "The Central African Republic"])
def test_an_fcdo_official_name_stays_as_written(raw):
    assert countries.residence(raw) == raw and countries.is_residence(raw)


@pytest.mark.parametrize("raw,want", [("Islamic Republic of Afghanistan", "The Islamic Republic of Afghanistan"),
                                      ("United Kingdom of Great Britain and Northern Ireland", "The United Kingdom of Great Britain and Northern Ireland"),
                                      ("the islamic republic of afghanistan", "The Islamic Republic of Afghanistan")])
def test_the_official_name_without_its_leading_the_is_written_as_the_listed_official_name(raw, want):
    assert countries.residence(raw) == want


@pytest.mark.parametrize("raw,want", [("Afghanistan", "Afghanistan"), ("United Kingdom", "United Kingdom"), ("Turkey", "Turkey"),
                                      ("Central African Republic", "Central African Republic")])
def test_a_short_name_input_stays_the_short_name(raw, want):
    assert countries.residence(raw) == want


def test_every_official_name_is_a_published_residence_and_passes_the_words_rule():
    for p in DATA["places"]:
        official = p["official_name"].strip()
        assert countries.residence(official) == official, official
        assert countries.is_residence(official) and sn._country_words(official), official  # noqa: SLF001


def test_no_two_places_share_an_accepted_residence_spelling():
    seen: dict[str, str] = {}
    for key, name in countries._RESIDENCE_MAP.items():  # noqa: SLF001
        assert seen.setdefault(key, name) == name


@pytest.mark.parametrize("raw", NAME_SHAPED + ["", " ", "Atlantis", "x" * 100, "British; France", "British France", "Brit1sh", "France", "Frenchman"])
def test_an_unknown_value_is_none_never_the_raw_string(raw):
    assert countries.nationality(raw) is None


@pytest.mark.parametrize("raw", NAME_SHAPED + ["", " ", "Atlantis", "x" * 100, "British", "Franceland", "England, UK"])
def test_an_unknown_residence_is_none(raw):
    assert countries.residence(raw) is None


@pytest.mark.parametrize("raw", [None, 5, True, ["British"], {"a": 1}, b"British", 1.5])
def test_a_value_that_is_not_text_is_none(raw):
    assert countries.nationality(raw) is None and countries.residence(raw) is None


def test_the_normalised_value_is_always_in_the_closed_set_and_passes_the_words_rule():
    for raw in ["british", "ENGLISH", "Turk", "Welsh", "Briton"]:
        out = countries.nationality(raw)
        assert out in countries.NATIONALITIES and sn._country_words(out)  # noqa: SLF001
    for raw in ["england", "UK", "The French Republic", "French Republic"]:
        assert countries.residence(raw) in countries.RESIDENCES


def test_nationality_and_residence_are_separate_vocabularies():
    assert countries.is_nationality("British") and not countries.is_residence("British")
    assert countries.is_residence("France") and not countries.is_nationality("France")


def test_only_the_exact_published_form_is_canonical():
    assert countries.is_nationality("British") and not countries.is_nationality("british") and countries.is_nationality("English")
    assert countries.is_residence("United Kingdom") and countries.is_residence("England") and not countries.is_residence("uk")
    assert not countries.is_residence("French Republic") and countries.is_residence("The French Republic")


@pytest.mark.parametrize("fixture,expected_abroad", [(world, 58), (world2, 54)])
def test_sample_people_use_real_countries_and_have_the_expected_abroad_count(fixture, expected_abroad):
    nodes, _ = fixture.world_rows()
    home_country = {citizen: place["name"] for place in DATA["places"] for citizen in place["citizens"]}
    known = [(p["nationality"], p["country_of_residence"]) for p in nodes["Person"] if p["kind"] != "protected"]
    nationalities = {nationality for nationality, _ in known}
    residences = {residence for _, residence in known}
    assert nationalities <= home_country.keys()
    assert residences == {home_country[nationality] for nationality in nationalities}
    assert len(residences) == 10
    assert sum(home_country[nationality] != residence for nationality, residence in known) == expected_abroad


def test_the_two_samples_use_a_different_mix_of_countries():
    demo, _ = world.world_rows()
    second, _ = world2.world_rows()
    demo_residences = {p.get("country_of_residence") for p in demo["Person"]}
    second_residences = {p.get("country_of_residence") for p in second["Person"]}
    assert demo_residences != second_residences


# ---- validate_row, write_snapshot, verify-public ----

@pytest.mark.parametrize("field", ["nationality", "country_of_residence"])
@pytest.mark.parametrize("bad", NAME_SHAPED + ["Atlantis"])
def test_validate_row_refuses_a_name_shaped_value(field, bad):
    with pytest.raises(sn.SnapshotError):
        sn.validate_row("Person", person(1, **{field: bad}))


def test_validate_row_takes_the_canonical_forms_only():
    sn.validate_row("Person", person(1, nationality="British", country_of_residence="United Kingdom"))
    sn.validate_row("Person", person(1, nationality=None, country_of_residence=None))
    sn.validate_row("Person", person(1, nationality="English", country_of_residence="England"))
    sn.validate_row("Person", person(1, nationality="Briton", country_of_residence="The French Republic"))
    for kw in ({"nationality": "british"}, {"country_of_residence": "France "}, {"country_of_residence": "uk"},
               {"country_of_residence": "French Republic"}):
        with pytest.raises(sn.SnapshotError):
            sn.validate_row("Person", person(1, **kw))


def test_the_message_does_not_print_the_refused_value():
    with pytest.raises(sn.SnapshotError) as e:
        sn.validate_row("Person", person(1, nationality="Jane Doe"))
    assert "Jane" not in str(e.value) and "Doe" not in str(e.value)


@pytest.mark.parametrize("field", ["nationality", "country_of_residence"])
@pytest.mark.parametrize("bad", NAME_SHAPED)
def test_a_name_shaped_value_is_dropped_at_build_not_kept(tmp_path, field, bad):
    nodes, rels = _world(**{field: bad})
    for kind in ("invented",):
        out, _ = write(tmp_path / kind, nodes=nodes, rels=rels, **_kind_args(kind))
        row = json.loads((out / "nodes" / "Person.jsonl").read_text(encoding="utf-8").splitlines()[0])
        assert field not in row, (kind, row)
    assert nodes["Person"][0][field] == bad  # the caller's rows are not changed


@pytest.mark.parametrize("nat,res,want", [
    ("Scottish", "England", ("Scottish", "England")), ("Briton", "UK", ("Briton", "UK")),
    ("Turk", "Republic of T\u00fcrkiye", ("Turk", "Republic of T\u00fcrkiye")), ("BRITISH", "U.K.", ("British", "UK")),
    ("English", "The United Kingdom of Great Britain and Northern Ireland", ("English", "The United Kingdom of Great Britain and Northern Ireland"))])
def test_a_variant_and_an_official_name_are_written_as_published(tmp_path, nat, res, want):
    nodes, rels = _world(nationality=nat, country_of_residence=res)
    out, _ = write(tmp_path, nodes=nodes, rels=rels, **_kind_args("invented"))
    row = json.loads((out / "nodes" / "Person.jsonl").read_text(encoding="utf-8").splitlines()[0])
    assert (row["nationality"], row["country_of_residence"]) == want


def test_dropped_values_are_counted_per_field_and_never_hold_the_value(tmp_path):
    nodes, rels = _world(nationality="Jane Doe", country_of_residence="France")
    drops: dict = {}
    write(tmp_path, nodes=nodes, rels=rels, dropped=drops, **_kind_args("invented"))
    assert drops == {"nationality": 1}
    assert "Jane" not in repr(drops) and "Doe" not in repr(drops) and all(isinstance(v, int) for v in drops.values())


def test_dropped_counts_add_up_over_rows_and_both_fields(tmp_path):
    rows = [person(i, display="Jane D.", nationality=n, country_of_residence=r)
            for i, (n, r) in enumerate([("Smith", "Narnia"), ("British", "France"), ("Zoe", None), (None, "Doe")], start=1)]
    nodes, rels = {"Company": [], "Entity": [], "Person": rows}, {"CONTROLS": [], "MAYBE_SAME": [], "OFFICER_OF": []}
    drops: dict = {}
    write(tmp_path, nodes=nodes, rels=rels, dropped=drops, **_kind_args("invented"))
    assert drops == {"nationality": 2, "country_of_residence": 2}  # a null is left out, not counted as a drop of a value


def test_nothing_is_counted_when_nothing_is_dropped_and_the_manifest_has_no_counts(tmp_path):
    nodes, rels = _world(nationality="British", country_of_residence="England")
    drops: dict = {}
    _, manifest = write(tmp_path, nodes=nodes, rels=rels, dropped=drops, **_kind_args("invented"))
    assert drops == {} and "dropped" not in json.dumps(manifest)
    nodes, rels = _world(nationality="Jane Doe")
    _, manifest2 = write(tmp_path / "b", nodes=nodes, rels=rels, **_kind_args("invented"))  # the out-param is optional
    assert "dropped" not in json.dumps(manifest2)


def test_a_null_value_is_left_out_at_build(tmp_path):
    nodes, rels = _world(nationality=None)
    out, _ = write(tmp_path, nodes=nodes, rels=rels, **_kind_args("invented"))
    row = json.loads((out / "nodes" / "Person.jsonl").read_text(encoding="utf-8").splitlines()[0])
    assert "nationality" not in row


@pytest.mark.parametrize("field", ["nationality", "country_of_residence"])
@pytest.mark.parametrize("bad", NAME_SHAPED)
def test_read_snapshot_refuses_a_name_shaped_value_in_a_file(tmp_path, field, bad):
    out, _ = write(tmp_path, nodes=_world()[0], rels=_world()[1])
    persons = load(out, "Person")
    persons[0][field] = bad
    rewrite(out, Person=persons)
    with pytest.raises(sn.SnapshotError):
        sn.read_snapshot(out)


@pytest.mark.parametrize("field", ["nationality", "country_of_residence"])
@pytest.mark.parametrize("bad", NAME_SHAPED + ["british", "uk", "French Republic"])
def test_verify_public_refuses_a_value_not_on_the_list(real, field, bad):
    persons = load(real, "Person")
    persons[0][field] = bad
    rewrite(real, Person=persons)
    problems = privacy.verify_public(real, strict=False)
    assert "schema: Person p:P1: bad value for %s" % field in problems, problems
    assert bad not in "\n".join(problems)


def test_verify_public_takes_listed_values_in_a_demo_snapshot(real):
    persons = load(real, "Person")
    persons[0].update(nationality="British", country_of_residence="United Kingdom")
    persons[1].update(nationality="French", country_of_residence="France")
    rewrite(real, Person=persons)
    assert privacy.verify_public(real, strict=False) == []


@pytest.mark.parametrize("nat,res", [("English", "England"), ("Briton", "UK"), ("Turk", "Republic of T\u00fcrkiye"), ("Northern Irish", "Great Britain")])
def test_verify_public_takes_the_published_forms_as_written(real, nat, res):
    persons = load(real, "Person")
    persons[0].update(nationality=nat, country_of_residence=res)
    rewrite(real, Person=persons)
    assert privacy.verify_public(real, strict=False) == []


@pytest.mark.parametrize("snapshot", ["demo", "tiny"])
def test_the_committed_demo_and_tiny_snapshots_still_pass(snapshot):
    assert privacy.verify_public(REPO / "snapshots" / snapshot) == []


# ---- helpers ----

def _kind_args(kind):
    assert kind == "invented"
    return {}


def _world(**kw):
    p = person(1, display="Jane D.", **kw)
    return ({"Company": [], "Entity": [], "Person": [p]}, {"CONTROLS": [], "MAYBE_SAME": [], "OFFICER_OF": []})
