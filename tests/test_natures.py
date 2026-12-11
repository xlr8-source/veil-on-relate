"""S1a: PSC nature-of-control strings to strength, bands and held_via (design 4.1).

The 80 strings are the public enum values seen in the UK register PSC bulk (parts 1 and 30, sample of 7 Nov 2026).
They are vocabulary, not personal data. The expected values below are written by hand from the design rule, in a different
shape from the module (a table per base and a table per suffix), so the test is not a copy of the code.
"""
import re
from collections import Counter

import pytest

from ubograph import snapshot
from ubograph.vocab import natures

NATURES_80 = (
    "ownership-of-shares-25-to-50-percent",
    "ownership-of-shares-25-to-50-percent-as-firm",
    "ownership-of-shares-25-to-50-percent-as-trust",
    "ownership-of-shares-50-to-75-percent",
    "ownership-of-shares-50-to-75-percent-as-firm",
    "ownership-of-shares-50-to-75-percent-as-trust",
    "ownership-of-shares-75-to-100-percent",
    "ownership-of-shares-75-to-100-percent-as-firm",
    "ownership-of-shares-75-to-100-percent-as-trust",
    "ownership-of-shares-more-than-25-percent-as-control-over-firm-registered-overseas-entity",
    "ownership-of-shares-more-than-25-percent-as-control-over-trust-registered-overseas-entity",
    "ownership-of-shares-more-than-25-percent-as-firm-registered-overseas-entity",
    "ownership-of-shares-more-than-25-percent-as-trust-registered-overseas-entity",
    "ownership-of-shares-more-than-25-percent-registered-overseas-entity",
    "part-right-to-share-surplus-assets-25-to-50-percent",
    "part-right-to-share-surplus-assets-25-to-50-percent-as-firm",
    "part-right-to-share-surplus-assets-25-to-50-percent-as-trust",
    "part-right-to-share-surplus-assets-50-to-75-percent",
    "part-right-to-share-surplus-assets-50-to-75-percent-as-firm",
    "part-right-to-share-surplus-assets-75-to-100-percent",
    "part-right-to-share-surplus-assets-75-to-100-percent-as-firm",
    "part-right-to-share-surplus-assets-75-to-100-percent-as-trust",
    "registered-owner-as-nominee-another-entity-england-wales-registered-overseas-entity",
    "registered-owner-as-nominee-another-entity-scotland-registered-overseas-entity",
    "registered-owner-as-nominee-person-england-wales-registered-overseas-entity",
    "registered-owner-as-nominee-person-scotland-registered-overseas-entity",
    "right-to-appoint-and-remove-directors",
    "right-to-appoint-and-remove-directors-as-control-over-firm-registered-overseas-entity",
    "right-to-appoint-and-remove-directors-as-control-over-trust-registered-overseas-entity",
    "right-to-appoint-and-remove-directors-as-firm",
    "right-to-appoint-and-remove-directors-as-trust",
    "right-to-appoint-and-remove-directors-as-trust-registered-overseas-entity",
    "right-to-appoint-and-remove-directors-registered-overseas-entity",
    "right-to-appoint-and-remove-members-as-firm-limited-liability-partnership",
    "right-to-appoint-and-remove-members-as-trust-limited-liability-partnership",
    "right-to-appoint-and-remove-members-limited-liability-partnership",
    "right-to-appoint-and-remove-person",
    "right-to-appoint-and-remove-person-as-firm",
    "right-to-appoint-and-remove-person-as-trust",
    "right-to-share-surplus-assets-25-to-50-percent-as-firm-limited-liability-partnership",
    "right-to-share-surplus-assets-25-to-50-percent-as-trust-limited-liability-partnership",
    "right-to-share-surplus-assets-25-to-50-percent-limited-liability-partnership",
    "right-to-share-surplus-assets-50-to-75-percent-as-firm-limited-liability-partnership",
    "right-to-share-surplus-assets-50-to-75-percent-as-trust-limited-liability-partnership",
    "right-to-share-surplus-assets-50-to-75-percent-limited-liability-partnership",
    "right-to-share-surplus-assets-75-to-100-percent-as-firm-limited-liability-partnership",
    "right-to-share-surplus-assets-75-to-100-percent-as-trust-limited-liability-partnership",
    "right-to-share-surplus-assets-75-to-100-percent-limited-liability-partnership",
    "significant-influence-or-control",
    "significant-influence-or-control-as-control-over-firm-registered-overseas-entity",
    "significant-influence-or-control-as-control-over-trust-registered-overseas-entity",
    "significant-influence-or-control-as-firm",
    "significant-influence-or-control-as-firm-limited-liability-partnership",
    "significant-influence-or-control-as-trust",
    "significant-influence-or-control-as-trust-limited-liability-partnership",
    "significant-influence-or-control-as-trust-registered-overseas-entity",
    "significant-influence-or-control-limited-liability-partnership",
    "significant-influence-or-control-registered-overseas-entity",
    "voting-rights-25-to-50-percent",
    "voting-rights-25-to-50-percent-as-firm",
    "voting-rights-25-to-50-percent-as-firm-limited-liability-partnership",
    "voting-rights-25-to-50-percent-as-trust",
    "voting-rights-25-to-50-percent-as-trust-limited-liability-partnership",
    "voting-rights-25-to-50-percent-limited-liability-partnership",
    "voting-rights-50-to-75-percent",
    "voting-rights-50-to-75-percent-as-firm",
    "voting-rights-50-to-75-percent-as-firm-limited-liability-partnership",
    "voting-rights-50-to-75-percent-as-trust",
    "voting-rights-50-to-75-percent-as-trust-limited-liability-partnership",
    "voting-rights-50-to-75-percent-limited-liability-partnership",
    "voting-rights-75-to-100-percent",
    "voting-rights-75-to-100-percent-as-firm",
    "voting-rights-75-to-100-percent-as-firm-limited-liability-partnership",
    "voting-rights-75-to-100-percent-as-trust",
    "voting-rights-75-to-100-percent-as-trust-limited-liability-partnership",
    "voting-rights-75-to-100-percent-limited-liability-partnership",
    "voting-rights-more-than-25-percent-as-control-over-firm-registered-overseas-entity",
    "voting-rights-more-than-25-percent-as-control-over-trust-registered-overseas-entity",
    "voting-rights-more-than-25-percent-as-trust-registered-overseas-entity",
    "voting-rights-more-than-25-percent-registered-overseas-entity",
)

# base nature -> (strength, bands)
BASES = {
    "ownership-of-shares-25-to-50-percent": (1, ["shares_25_50"]),
    "ownership-of-shares-50-to-75-percent": (2, ["shares_50_75"]),
    "ownership-of-shares-75-to-100-percent": (3, ["shares_75_100"]),
    "voting-rights-25-to-50-percent": (1, ["votes_25_50"]),
    "voting-rights-50-to-75-percent": (2, ["votes_50_75"]),
    "voting-rights-75-to-100-percent": (3, ["votes_75_100"]),
    "right-to-appoint-and-remove-directors": (1, ["appoints_directors"]),
    "significant-influence-or-control": (1, ["significant_influence"]),
    # S1a-fix ruling: the LLP forms read like their company twins (surplus assets = shares, appoint members = appoint directors)
    "right-to-share-surplus-assets-25-to-50-percent": (1, ["shares_25_50"]),
    "right-to-share-surplus-assets-50-to-75-percent": (2, ["shares_50_75"]),
    "right-to-share-surplus-assets-75-to-100-percent": (3, ["shares_75_100"]),
    "right-to-appoint-and-remove-members": (1, ["appoints_directors"]),
    # S1a-fix2 ruling 2: the partnership surplus-assets forms read like the LLP twins, appoint-a-person like appoint directors
    "part-right-to-share-surplus-assets-25-to-50-percent": (1, ["shares_25_50"]),
    "part-right-to-share-surplus-assets-50-to-75-percent": (2, ["shares_50_75"]),
    "part-right-to-share-surplus-assets-75-to-100-percent": (3, ["shares_75_100"]),
    "right-to-appoint-and-remove-person": (1, ["appoints_directors"]),
    # overseas-entity "more than 25 percent": the contract bands shares_more_than_25 / votes_more_than_25 (2501..10000), strength 1
    "ownership-of-shares-more-than-25-percent": (1, ["shares_more_than_25"]),
    "voting-rights-more-than-25-percent": (1, ["votes_more_than_25"]),
}
# Known bases that the band vocabulary has no slot for: band "other", strength 0 (a decision in the report).
OTHER_BASES = [
    "registered-owner-as-nominee-person-england-wales", "registered-owner-as-nominee-person-scotland",
    "registered-owner-as-nominee-another-entity-england-wales", "registered-owner-as-nominee-another-entity-scotland",
]
HOW = {"": "direct", "-as-trust": "trust", "-as-firm": "firm", "-as-control-over-trust": "control_over_trust",
       "-as-control-over-firm": "control_over_firm"}
ENTITY = {"": None, "-limited-liability-partnership": "llp", "-registered-overseas-entity": "overseas_entity"}
SPLIT = re.compile(r"^(?P<base>.+?)(?P<how>-as-control-over-trust|-as-control-over-firm|-as-firm|-as-trust)?"
                   r"(?P<ent>-limited-liability-partnership|-registered-overseas-entity)?$")


def expected(s):
    m = SPLIT.match(s)
    base, how, ent = m.group("base"), m.group("how") or "", m.group("ent") or ""
    strength, bands = BASES.get(base, (0, ["other"]))
    held = [HOW[how]] + ([ENTITY[ent]] if ENTITY[ent] else [])
    return strength, bands, held


def test_there_are_80_distinct_strings():
    assert len(NATURES_80) == 80 and len(set(NATURES_80)) == 80


def test_the_hand_tables_cover_all_22_bases():
    bases = {SPLIT.match(s).group("base") for s in NATURES_80}
    assert len(bases) == 22
    assert bases == set(BASES) | set(OTHER_BASES)


@pytest.mark.parametrize("s", NATURES_80)
def test_each_public_string(s):
    strength, bands, held = expected(s)
    n = natures.parse_nature(s)
    assert (n.strength, list(n.bands), list(n.held_via)) == (strength, bands, held), s
    assert n.known is True


def test_spot_checks_written_out_in_full():
    cases = {
        "ownership-of-shares-75-to-100-percent": (3, ["shares_75_100"], ["direct"]),
        "ownership-of-shares-75-to-100-percent-as-trust": (3, ["shares_75_100"], ["trust"]),
        "ownership-of-shares-50-to-75-percent-as-firm": (2, ["shares_50_75"], ["firm"]),
        "voting-rights-25-to-50-percent-as-trust-limited-liability-partnership": (1, ["votes_25_50"], ["trust", "llp"]),
        "voting-rights-50-to-75-percent-limited-liability-partnership": (2, ["votes_50_75"], ["direct", "llp"]),
        "right-to-appoint-and-remove-directors-as-control-over-trust-registered-overseas-entity":
            (1, ["appoints_directors"], ["control_over_trust", "overseas_entity"]),
        "right-to-appoint-and-remove-directors-as-control-over-firm-registered-overseas-entity":
            (1, ["appoints_directors"], ["control_over_firm", "overseas_entity"]),
        "significant-influence-or-control-registered-overseas-entity":
            (1, ["significant_influence"], ["direct", "overseas_entity"]),
        "significant-influence-or-control-as-firm-limited-liability-partnership":
            (1, ["significant_influence"], ["firm", "llp"]),
        "ownership-of-shares-more-than-25-percent-registered-overseas-entity":
            (1, ["shares_more_than_25"], ["direct", "overseas_entity"]),
        "voting-rights-more-than-25-percent-as-trust-registered-overseas-entity":
            (1, ["votes_more_than_25"], ["trust", "overseas_entity"]),
        "part-right-to-share-surplus-assets-75-to-100-percent-as-trust": (3, ["shares_75_100"], ["trust"]),
        "part-right-to-share-surplus-assets-25-to-50-percent-as-firm": (1, ["shares_25_50"], ["firm"]),
        "right-to-appoint-and-remove-person-as-firm": (1, ["appoints_directors"], ["firm"]),
        "right-to-share-surplus-assets-75-to-100-percent-limited-liability-partnership":
            (3, ["shares_75_100"], ["direct", "llp"]),
        "right-to-share-surplus-assets-50-to-75-percent-as-trust-limited-liability-partnership":
            (2, ["shares_50_75"], ["trust", "llp"]),
        "right-to-share-surplus-assets-25-to-50-percent-as-firm-limited-liability-partnership":
            (1, ["shares_25_50"], ["firm", "llp"]),
        "right-to-appoint-and-remove-members-limited-liability-partnership":
            (1, ["appoints_directors"], ["direct", "llp"]),
        "right-to-appoint-and-remove-members-as-firm-limited-liability-partnership":
            (1, ["appoints_directors"], ["firm", "llp"]),
        "registered-owner-as-nominee-person-scotland-registered-overseas-entity": (0, ["other"], ["direct", "overseas_entity"]),
    }
    for s, (strength, bands, held) in cases.items():
        n = natures.parse_nature(s)
        assert (n.strength, list(n.bands), list(n.held_via)) == (strength, bands, held), s


def test_suffix_never_changes_the_band():
    for s in NATURES_80:
        base = SPLIT.match(s).group("base")
        assert natures.parse_nature(s).bands == natures.parse_nature(base).bands, s


def test_matching_is_whole_string_not_substring():
    # a known string with junk around it is unknown, never matched by substring
    for s in ("xownership-of-shares-75-to-100-percent", "ownership-of-shares-75-to-100-percent-and-more",
              "my-voting-rights-75-to-100-percent", "ownership-of-shares-75-to-100-percent-as-trustee"):
        n = natures.parse_nature(s)
        assert n.known is False and n.strength == 0 and list(n.bands) == ["other"], s


@pytest.mark.parametrize("s", ["", "   ", "nonsense", "ownership-of-shares-100-to-200-percent", None, 5, "-as-trust",
                               "ownership-of-shares-75-to-100-percent-as-trust-as-firm"])
def test_unknown_maps_to_other_and_never_raises(s):
    n = natures.parse_nature(s)
    assert n.strength == 0 and list(n.bands) == ["other"] and n.known is False
    assert list(n.held_via) == ["direct"]  # nothing is read from an unknown string


def test_case_and_space_are_forgiven():
    assert natures.parse_nature("  Ownership-Of-Shares-75-To-100-Percent  ").strength == 3


def test_unknown_strings_are_counted_by_string():
    c = Counter()
    natures.parse_nature("weird-thing", c)
    natures.parse_nature("weird-thing", c)
    natures.parse_nature("ownership-of-shares-75-to-100-percent", c)
    natures.parse_nature("right-to-appoint-and-remove-person", c)  # known, just outside the bands: not "unknown"
    assert c == Counter({"weird-thing": 2})


def test_edge_takes_the_strongest_and_the_union():
    e = natures.edge_from_natures(["voting-rights-25-to-50-percent", "ownership-of-shares-75-to-100-percent-as-trust",
                                   "right-to-appoint-and-remove-directors"])
    assert e == {"strength": 3, "bands": ["shares_75_100", "votes_25_50", "appoints_directors"],
                 "held_via": ["direct", "trust"]}
    # bands and held_via follow the order of the contract vocabularies
    assert e["bands"] == sorted(e["bands"], key=snapshot.BANDS.index)
    assert e["held_via"] == sorted(e["held_via"], key=snapshot.HELD_VIA.index)


def test_edge_is_deterministic_and_deduplicated():
    a = natures.edge_from_natures(["voting-rights-25-to-50-percent", "ownership-of-shares-25-to-50-percent",
                                   "voting-rights-25-to-50-percent"])
    b = natures.edge_from_natures(["ownership-of-shares-25-to-50-percent", "voting-rights-25-to-50-percent"])
    assert a == b and a["bands"] == ["shares_25_50", "votes_25_50"] and a["strength"] == 1


@pytest.mark.parametrize("empty", [[], None, (), [""]])
def test_edge_with_no_nature_is_strength_zero_other_direct(empty):
    assert natures.edge_from_natures(empty) == {"strength": 0, "bands": ["other"], "held_via": ["direct"]}


def test_edge_with_only_unknowns_is_other_and_counted():
    c = Counter()
    e = natures.edge_from_natures(["mystery"], c)
    assert e == {"strength": 0, "bands": ["other"], "held_via": ["direct"]} and c == Counter({"mystery": 1})


def test_edge_rows_pass_the_snapshot_validator_for_all_80():
    for s in NATURES_80:
        e = natures.edge_from_natures([s])
        snapshot.validate_row("CONTROLS", {"id": "r:x1", "src": "c:ZZ000001", "dst": "c:ZZ000002", "notified_on": None, **e})


def test_only_the_registered_owner_as_nominee_natures_are_still_strength_zero():
    zero = {s for s in NATURES_80 if natures.parse_nature(s).strength == 0}
    assert zero and all(SPLIT.match(s).group("base").startswith("registered-owner-as-nominee-") for s in zero)
    assert {SPLIT.match(s).group("base") for s in zero} == set(OTHER_BASES)
    for s in zero:
        n = natures.parse_nature(s)
        assert n.known is True and list(n.bands) == ["other"], s


def test_more_than_25_percent_is_at_least_a_quarter_not_zero():
    c = Counter()
    e = natures.edge_from_natures(["ownership-of-shares-more-than-25-percent-registered-overseas-entity",
                                   "voting-rights-more-than-25-percent-registered-overseas-entity"], c)
    assert e == {"strength": 1, "bands": ["shares_more_than_25", "votes_more_than_25"],
                 "held_via": ["direct", "overseas_entity"]} and not c


def test_more_than_25_percent_uses_the_contract_bands_in_every_overseas_form():
    forms = [s for s in NATURES_80 if "more-than-25-percent" in s]
    assert len(forms) == 9
    for s in forms:
        n = natures.parse_nature(s)
        want = "shares_more_than_25" if s.startswith("ownership-of-shares") else "votes_more_than_25"
        assert list(n.bands) == [want] and n.strength == 1 and "overseas_entity" in n.held_via, s
        assert want in snapshot.BANDS


def test_strength_is_the_contracts_strength_of_the_bands_for_every_nature():
    for s in NATURES_80:
        n = natures.parse_nature(s)
        assert n.strength == snapshot.strength_of(n.bands), s
    e = natures.edge_from_natures(list(NATURES_80))
    assert e["strength"] == snapshot.strength_of(e["bands"])


def test_natures_does_not_carry_its_own_band_table():
    import inspect
    assert "BAND_BASIS_POINTS" not in inspect.getsource(natures)


def test_vocabulary_is_inside_the_snapshot_contract():
    for s in NATURES_80:
        n = natures.parse_nature(s)
        assert set(n.bands) <= set(snapshot.BANDS) and set(n.held_via) <= set(snapshot.HELD_VIA)
        assert 0 <= n.strength <= 3


def test_no_llp_nature_has_strength_zero_unless_it_is_outside_the_bands():
    """S1a-fix ruling: an LLP nature is 0 only when its company twin is 0. Every surplus, voting, appoint-members and
    significant-influence LLP string is above 0, and the same band as the matching company string."""
    llp = [s for s in NATURES_80 if s.endswith("-limited-liability-partnership")]
    assert len(llp) == 24
    for s in llp:
        assert natures.parse_nature(s).strength >= 1, s
    surplus = natures.parse_nature("right-to-share-surplus-assets-50-to-75-percent-limited-liability-partnership")
    shares = natures.parse_nature("ownership-of-shares-50-to-75-percent")
    assert (surplus.strength, surplus.bands) == (shares.strength, shares.bands)
    members = natures.parse_nature("right-to-appoint-and-remove-members-limited-liability-partnership")
    directors = natures.parse_nature("right-to-appoint-and-remove-directors")
    assert (members.strength, members.bands) == (directors.strength, directors.bands)


def test_an_llp_majority_holder_outranks_a_quarter_voter():
    e = natures.edge_from_natures(["voting-rights-25-to-50-percent-limited-liability-partnership",
                                   "right-to-share-surplus-assets-75-to-100-percent-limited-liability-partnership"])
    assert e["strength"] == 3 and e["bands"] == ["shares_75_100", "votes_25_50"] and e["held_via"] == ["direct", "llp"]


def test_a_bare_string_is_one_nature_not_a_list_of_characters():
    c = Counter()
    e = natures.edge_from_natures("ownership-of-shares-75-to-100-percent", c)
    assert e == {"strength": 3, "bands": ["shares_75_100"], "held_via": ["direct"]} and not c
    e = natures.edge_from_natures("mystery", c)
    assert e["strength"] == 0 and c == Counter({"mystery": 1})
    assert natures.edge_from_natures(b"x") == {"strength": 0, "bands": ["other"], "held_via": ["direct"]}
