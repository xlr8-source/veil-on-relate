"""The second invented world (OWNER-966-DATA): the richer file the owner uploads with "Upload your .rl file" and demos.

It is a different world from the demo in `world.py`, not a copy with other numbers: another seed, other company and person names, other
jurisdictions and sectors, and other shapes (deeper chains, rings of up to five companies, wide dormant holding groups, planted
multi-flag companies). It is built from the same primitives as the demo (the `_Builder` of world.py: bands, control links, officers, the
100-percent rule), so the same snapshot rules, privacy gate and Relate load apply to it. It may be at most 50 percent bigger than the
demo in nodes and in links, and is built to about 1.4 times: about 7,000 companies, 5,200 persons and 840 entities.

The people, companies and holdings are invented. Company numbers are `ZZ07NNNN` and entity registration numbers start with ZZ, so none
can read as a real register number. Names come from the short lists below. Person nationality and residence use real places, with a
different list and weights from the demo.
Persons follow the demo's rules: a forename and one initial, and no person links across companies except the reach persons.

Richer register-style fields (D-75, owner #790), all on rows the demo already has, so no schema, load template or demo pin moves:
- Company.district is filled with an invented postcode outward code (the letters Q, V and X start no UK postcode area);
- CONTROLS.notified_on is set on about 90 percent of links, never before the PSC register opened (6 April 2016) or the company existed;
- OFFICER_OF.appointed_on is set on about 93 percent of appointments, never before the company existed;
- Entity.reg_number is set on every named entity.
Birth month and year (R2) are left out on purpose: the demo's privacy tests pin "no birth field" on a Person.

Each Insights chart tells one visible story: a boom year of incorporations (2018) with a dip after it; one dominant SIC section
(transport and storage) with a long tail; a broad nationality mix and one hub of residence; a dominant 75-100 band; Isle of Man first
among the offshore places; chains from 3 to 8 links; rings of 2 to 5 companies; and a long tail of planted multi-flag companies (5 to 7 of
the 9 flags at the top, many with 2 to 4).

Run `python -m ubograph.fixtures.world2 DIR` to write the snapshot; `make second-demo` builds samples/second-demo.rl from it.
"""
from __future__ import annotations

import collections
import hashlib
import json
import sys
import tempfile
from datetime import date
from functools import lru_cache
from pathlib import Path

from .. import names as _names
from .. import snapshot
from ..canonical import canonical
from ..vocab import registers
from . import subset
from . import world as _w

SEED = 20261204
SNAPSHOT_NAME = "second-demo"
CREATED_AT = "2026-12-04T00:00:00Z"
BUILDER = {"version": "0.1.0", "git_commit": None}  # fixed on purpose: the committed bytes must not move with releases

N_COMPANIES = 7000
N_PERSONS = 5200
N_ENTITIES = 840
GROUP_COMPANIES = 1450
GROUP_LEVELS = 4
N_NOT_FETCHED = 140
N_PROTECTED = 60
N_BENEFICIAL = 28
N_NO_PSC, N_NO_DATA, N_EXEMPT, N_UNDISCLOSED_PAIRS = 110, 55, 20, 45
N_FAMILIES = 48
N_NUMBER_MATCHES = 12
FLAT_ENTITY_OWNED = 720
REACH_TARGETS = (9, 8, 7, 6, 6, 5, 5, 4, 4, 3, 3, 2)  # companies each reach person controls (2 to 8 plus the stories), story companies included
AGENT_COMPANIES = 135  # the formation agent: more than REACH_CAP (100), so it is not_ranked
OFFSHORE_OWNERS = 24
UNNAMED_OWNERS, UNKNOWN_COUNTRY_OWNERS = 18, 14
SECRETARY_FIRMS = (("Cardovane Secretarial Services Limited", 45), ("Dolverick Corporate Registrars Limited", 46),
                   ("Ellarvane Company Services Limited", 44))
ENTITY_DIRECTORS, NOMINEE_ENTITIES, UNNAMED_OFFICERS = 70, 35, 25
_OFFICER_ENTITY_RESERVE = len(SECRETARY_FIRMS) + ENTITY_DIRECTORS + NOMINEE_ENTITIES + UNNAMED_OFFICERS

# FCDO pairs for the second sample. Keep each pair at its seeded weight index.
NATIONALITIES, RESIDENCES = zip(
    ("American", "United States"),
    ("British", "United Kingdom"),
    ("Canadian", "Canada"),
    ("Danish", "Denmark"),
    ("Portuguese", "Portugal"),
    ("Norwegian", "Norway"),
    ("Swedish", "Sweden"),
    ("Manx", "Isle of Man"),
    ("Belgian", "Belgium"),
    ("Irish", "Ireland"),
)
# Keep the total at 100 and the UK hub's draw range at 3–8. This keeps the number
# of residence draws per person unchanged, preserving the seeded graph.
NATIONALITY_WEIGHTS = tuple(zip(range(10), (3, 6, 10, 10, 10, 10, 12, 13, 13, 13)))
HOME_PERCENT = 78  # the rest live abroad, mostly in one hub
HUB = 1  # United Kingdom

FORENAMES = (
    "Aiden", "Beatriz", "Cormac", "Delphine", "Emeka", "Fiona", "Gael", "Haruki", "Ilse", "Jamal", "Kofi", "Leila", "Mateo", "Naveen",
    "Odette", "Pilar", "Quentin", "Rafael", "Saoirse", "Thabo", "Ulrich", "Valentina", "Wojtek", "Ximena", "Yannick", "Zainab", "Arvid",
    "Benedikt", "Chiara", "Dalia", "Emil", "Freya", "Gustavo", "Henrik", "Ines", "Jakub", "Kasia", "Lucian", "Mirela", "Nuno", "Oksana",
    "Paolo", "Rutger", "Sunita", "Tomas", "Ursula", "Vikram", "Willem", "Yasmin", "Zoran", "Amelie", "Bjorn", "Carmen", "Dorian", "Elif",
    "Florian", "Greta", "Hassan", "Imani", "Jorge", "Kamila", "Lorenzo", "Mina", "Niklas", "Olivia", "Rasmus", "Selma", "Teodor",
)
LETTERS = _w.LETTERS
# Coined given names for the reach persons: none is a name people really have (a test checks each against a list of common forenames).
REACH_FORENAMES = (
    "Arkenvane", "Bolvric", "Cressmark", "Dunvarrow", "Elsmerik", "Fenrovik", "Gallowmar", "Hestravane", "Ivolmark", "Jaskerel",
    "Kordevane", "Lissmarrow", "Morvelik", "Nestrovane", "Orlenmark", "Pellovik", "Quarnevane", "Rovelmark", "Sandrevik", "Torvelmar",
    "Ulmrevane", "Valkenmar", "Wendrovik", "Yarnelmark",
)
FORMATION_AGENT_DISPLAY = "Tavrenik W."  # made up, and not a name any person has

# Coined words only: blends that are no dictionary word, place, surname or brand. The uploaded file shows no "Fictional data" footer, so a
# name alone must not read as a real company, and a real word paired with its own sector (a "Kiln Insurance") does. A test holds the same
# list by hand and fails on any distinctive word of a name that is not in it (closed world, not a list of words to avoid). The list has
# 60 entries and the RNG draws one of them: replace a word in place, never add or drop one, or every later draw and count moves.
STEMS = (
    "Ashtavel", "Bresolt", "Skovarel", "Tavrel", "Eldrith", "Falmerrick", "Galdreth", "Haldrow", "Imberlow", "Jostrel", "Kerrowin",
    "Lorvenick", "Mereddow", "Norvenne", "Olverrow", "Sennick", "Rennowick", "Sarveth", "Kelwarr", "Ulvandor", "Brenhollow", "Wennarow",
    "Cassarow", "Dovrick", "Fyrnwell", "Garsolt", "Drenmoor", "Eskavane", "Forvelle", "Garrowick", "Helvorth", "Indravel", "Jessarow",
    "Kolvarre", "Lethorrin", "Sorrenvik", "Ilverick", "Ormerrow", "Pelvarrow", "Mirrovane", "Rothelmar", "Jorrow", "Lornack", "Struthane",
    "Merrowick", "Wexlorran", "Zarvenne", "Nethrall", "Orlsay", "Penrick", "Quorrin", "Rathlow", "Grelmoor", "Strennick", "Tolvern",
    "Uldrin", "Varnock", "Lanforrick", "Merlovane", "Wyndarrow",
)
SECOND = (
    "point", "haven", "ness", "sound", "strand", "bay", "cove", "spit", "isle", "reach", "sands", "shore", "wharf", "dock", "yard",
    "works", "side", "rise", "fell", "crest", "pass", "gully", "terrace", "landing", "heights", "basin", "run", "bend",
)
SECTORS = (
    "Aquaculture", "Shipping", "Mining", "Pharma", "Aerospace", "Telecom", "Vineyards", "Recycling", "Robotics", "Solar", "Dairy",
    "Fisheries", "Timber", "Ceramics", "Chemicals", "Steel", "Cement", "Cruises", "Biotech", "Hydrogen", "Batteries", "Wind", "Salvage",
    "Ports", "Rail", "Aviation", "Semiconductors", "Medical", "Dental", "Gaming", "Studios", "Publishing", "Insurance", "Brokerage",
    "Leasing", "Bonds", "Trust", "Freight", "Cold Storage", "Marine",
)
# (percent of companies, SIC codes): section H (transport and storage) is the dominant story, with a long tail
SIC_GROUPS = (
    (26, ("50100", "50200", "52100", "52243", "49410", "52290", "51101")),
    (17, ("21100", "24100", "23510", "30300", "27900", "13100", "16100", "23410", "20130")),
    (12, ("64209", "64999", "66220", "64303")),
    (10, ("68100", "68209", "68320")),
    (9, ("46900", "47110", "45200")),
    (7, ("41100", "43210", "42110")),
    (6, ("70100", "71111", "72190", "74909")),
    (4, ("62012", "61100", "63110")),
    (3, ("03210", "03110", "01410", "01210")),
    (3, ("35110", "38320")),
    (3, ("86900", "85590", "93110", "79110")),
)
# companies incorporated per year: a slow climb, one boom year (2018) with a build-up before it, and a dip after it
_BOOM = {2017: 9, 2018: 30, 2019: 12, 2020: 4, 2021: 5, 2022: 4, 2023: 3, 2024: 3, 2025: 2}
YEAR_WEIGHTS = tuple((y, _BOOM.get(y, 2 + (y - 1989) // 4)) for y in range(1989, 2026))
ACCOUNTS_NORMAL = (("micro-entity", 31), ("small", 20), ("dormant", 10), ("total-exemption-full", 8), ("total-exemption-small", 7),
                   ("unaudited-abridged", 6), ("medium", 4), ("full", 3), ("group", 2), ("audited-abridged", 2),
                   ("no-accounts-filed", 4), ("initial", 1), ("accounts-type-not-available", 1), ("partial-exemption", 1))
ACCOUNTS_TOP = (("full", 25), ("group", 25), ("medium", 20), ("audited-abridged", 10), ("small", 10), ("total-exemption-full", 10))
ADDRESS_MIX = (("1", 52), ("2-4", 27), ("5-19", 13), ("20+", 8))
BAND_LEVELS = (("25_50", 18), ("50_75", 27), ("75_100", 55))
BAND_MIX = (("shares_and_votes", 58), ("votes_only", 14), ("plus_appoints", 12), ("influence_only", 6), ("shares_only", 10))
# invented postcode outward codes: Q, V and X start no UK postcode area, so none is a real district. A few are crowded, many are quiet.
DISTRICTS = tuple("%s%s%d" % (a, b, n) for a in "QVX" for b in "ABDEFHKLMNPRSTWY" for n in (1, 4, 7))[:45]
CROWDED_DISTRICTS = DISTRICTS[:6]
DISTRICT_WEIGHTS = tuple((d, max(2, 30 - 2 * i) if i < 12 else 3 if i < 30 else 1) for i, d in enumerate(DISTRICTS))

# Coined names of foreign owners, joined from two lists of syllables (500 words: enough for every foreign owner to have its own name).
_SYLLABLES_1 = ("Aur", "Bran", "Cor", "Dal", "Est", "Gar", "Hal", "Isen", "Jar", "Kes", "Lom", "Mar", "Nor", "Ost", "Pav", "Quill", "Ras", "Sel",
                "Tarn", "Uly", "Val", "Wes", "Xer", "Yar", "Zeph")
_SYLLABLES_2 = ("elvik", "noch", "vane", "meric", "avane", "rowen", "dor", "relt", "trane", "arch", "vend", "solt", "elle", "enor", "lane",
                "tvik", "moor", "ovik", "verane", "drake")
_PERSON_WORDS = {f.casefold() for f in _w.FORENAMES + _w.REACH_FORENAMES + FORENAMES + REACH_FORENAMES}
# Joins that are, or read as, a real brand, given name or dictionary word (Corelle is dinnerware, Marelle a product line, Estelle a name,
# Haldor a Danish chemicals firm, Xerarch a botanical term). Swapped in place, so the list keeps its length and order and no draw moves.
_FOREIGN_STEM_REPLACEMENTS = {
    ("Cor", "elle"): "Corlenne", ("Mar", "elle"): "Marvolle", ("Est", "elle"): "Estvolle",
    ("Hal", "dor"): "Haltoran", ("Xer", "arch"): "Xerlenne",
    ("Hal", "verane"): "Helverane",  # Avoid the retired demo nationality prefix.
}
# Keep the original excluded syllable pair so a change to the demo's reach-name pool cannot shift the second sample's draws.
FOREIGN_STEMS = tuple(
    _FOREIGN_STEM_REPLACEMENTS.get((a, b), a + b)
    for a in _SYLLABLES_1 for b in _SYLLABLES_2
    if (a, b) != ("Hal", "vane") and (a + b).casefold() not in _PERSON_WORDS
)  # no company reads as a person
FOREIGN_SECTORS = ("Maritime", "Resources", "Equity", "Trust Services", "Shipping", "Minerals", "Energy", "Logistics", "Wealth",
                   "Real Estate", "Commodities", "Holding")
# (country as the register writes it, name suffixes, registration number prefix, weight): Belgium first, a long tail after it
FOREIGN_COUNTRIES = (
    ("Belgium", ("NV", "BV"), "BE", 22), ("Portugal", ("Lda", "S.A."), "PT", 16), ("Denmark", ("ApS", "A/S"), "DK", 12),
    ("Sweden", ("AB",), "SE", 10), ("Poland", ("Sp. z o.o.", "S.A."), "PL", 9), ("Austria", ("GmbH", "AG"), "AT", 8),
    ("Liechtenstein", ("AG", "Anstalt"), "LI", 6), ("Monaco", ("S.A.M.",), "MC", 5), ("Greece", ("S.A.", "E.P.E."), "GR", 4),
    ("Canada", ("Inc.", "Corp."), "CA", 4), ("Bahamas", ("Ltd", "Limited"), "BS", 2), ("Israel", ("Ltd",), "IL", 2),
)
US_SPELLINGS = ("United States", "USA", "U.S.A.", "Delaware", "State of Delaware")
# offshore places and their weights: Isle of Man first, then Gibraltar, with a long tail of the others
CDOT_COUNTRIES = (("Isle of Man", 34), ("Gibraltar", 20), ("Bermuda", 14), ("British Virgin Islands", 10), ("Turks and Caicos Islands", 8),
                  ("Cayman Islands", 6), ("Anguilla", 5), ("Jersey", 3))
US_ENTITIES = ("Brannoch Freight Inc.", "Corvane Marine LLC", "Dalmeric Leasing Corp.", "Estavane Cargo Inc.", "Garrowen Harbor LP",
               "Hallvik Dairy LLC", "Isendor Capital Inc.", "Jarrelt Medical LLC")
US_COUNTS = (6, 5, 4, 3, 3, 2, 2, 1)

STORIES = {
    "seven_layers": {
        "companies": ["Tarnholt Marine Group Plc", "Tarnholt Marine Holdings Ltd", "Tarnholt Shipping Ltd", "Tarnholt Port Services Ltd",
                      "Tarnholt Cold Storage Ltd", "Tarnholt Salvage Ltd", "Tarnholt Pilots Ltd", "Tarnholt Chandlery Ltd"],
        "entities": ["Valdrake Trust Anstalt"],
    },
    "five_ring": {
        "companies": ["Colbrenn Quay Property Ltd", "Colbrenn Quay Freight Ltd", "Colbrenn Quay Storage Ltd", "Colbrenn Quay Leasing Ltd",
                      "Colbrenn Quay Trading Ltd"],
        "entities": [],
    },
    "officer_parent": {"companies": ["Lanvarrow Group Plc", "Lanvarrow Services Ltd", "Lanvarrow Estates Ltd", "Lanvarrow Marine Ltd"], "entities": []},
    "power_view": {
        "companies": ["Weskarrow Partners Holdings Ltd", "Weskarrow East Ltd", "Weskarrow West Ltd", "Weskarrow Estates Ltd", "Weskarrow Quay Ltd",
                      "Weskarrow Trading Ltd", "Weskarrow Leasing Ltd"],
        "entities": [],
    },
    "undisclosed_top": {"companies": ["Gryvenick Nominees Ltd", "Gryvenick Ventures Ltd"], "entities": []},
}
# (stem, companies below the ring, flags): the planted multi-flag companies. A ring of three plus the tail below it. A flag is planted
# only if listed; the long tail of the queue (5 to 7 flags at the top, fewer lower down) comes from how many flags each stack lists.
FLAG_STACKS = (
    ("Orrelby", 2, {"loop", "chain", "offshore", "address", "phoenix", "holding", "officer", "match", "psc"}),
    ("Skarmoor", 1, {"loop", "chain", "offshore", "address", "phoenix", "holding", "officer"}),
    ("Velmorrin", 1, {"loop", "chain", "address", "phoenix", "officer", "psc"}),
    ("Dunmarrow", 1, {"loop", "chain", "offshore", "address", "officer"}),
    ("Pellorin", 1, {"loop", "chain", "address", "phoenix", "holding"}),
    ("Harnsey", 1, {"loop", "chain", "offshore", "phoenix", "psc"}),
    ("Ostmere", 1, {"loop", "offshore", "address", "officer"}),
    ("Calverne", 1, {"loop", "chain", "address", "phoenix", "match"}),
    ("Brisklow", 1, {"chain", "offshore", "address", "officer"}),
    ("Thorvane", 1, {"loop", "address", "phoenix", "psc"}),
    ("Merrovik", 1, {"chain", "offshore", "officer"}),
    ("Selwend", 1, {"loop", "address", "officer"}),
)
STACK_SECTORS = ("Holdings", "Freight", "Storage", "Leasing", "Trading", "Services", "Marine", "Property")

_NOTIFIED_SEED = 2026120401
_APPOINTED_SEED = 2026120402


class _Builder2(_w._Builder):
    """The demo's builder with this world's words, years, districts and shapes."""

    # ---- primitives ----

    def _year_date(self, year: int) -> str:
        return "%04d-%02d-%02d" % (year, self.r.between(1, 10 if year == 2026 else 12), self.r.between(1, 28))

    def _fresh_company_name(self, category: str) -> str:
        suffix = "Plc" if category == "plc" else "LLP" if category == "llp" else self.r.weighted((("Ltd", 85), ("Limited", 15)))
        while True:
            if self.r.chance(40):
                core = "%s %s" % (self.r.choice(STEMS), self.r.choice(SECTORS))
            else:
                core = "%s %s %s" % (self.r.choice(STEMS), self.r.choice(SECOND).capitalize(), self.r.choice(SECTORS))
            name = "%s %s" % (core, suffix)
            if _names.norm(name) not in self._used_norm:
                return name

    def _sic(self) -> list[str]:
        out = set()
        for _ in range(self.r.between(1, 2)):
            codes = self.r.weighted([(codes, w) for w, codes in SIC_GROUPS])
            out.add(self.r.choice(codes))
        return sorted(out)

    def company(self, name: str | None = None, *, category: str | None = None, top: bool = False, accounts: str | None = None,
                statements=(), exempt: bool = False, origin: str = "united-kingdom", status: str | None = None,
                address: str | None = None) -> str:
        r = self.r
        category = category or r.weighted((("private-limited-company", 86), ("plc", 5), ("llp", 6), ("private-unlimited", 3)))
        if name is None:
            name = self._fresh_company_name(category)
        key = _names.norm(name)
        if key in self._used_norm and name not in self.family_names:
            raise AssertionError("duplicate company name %s" % name)
        self._used_norm.add(key)
        number = "ZZ07%04d" % (len(self.companies) + 1)
        address = address or r.weighted(ADDRESS_MIX)
        # a crowded address sits in one of a few districts; every other company sits in a district by weight
        district = r.choice(CROWDED_DISTRICTS) if address == "20+" else r.weighted(DISTRICT_WEIGHTS)
        row = {
            "id": "c:" + number, "number": number, "name": name,
            "status": status or r.weighted((("active", 93), ("liquidation", 4), ("dissolved", 3))), "category": category,
            "incorporated": self._year_date(r.weighted(YEAR_WEIGHTS)), "sic": self._sic(),
            "origin": origin, "address_shared": address, "statements": list(statements), "exempt": exempt,
            "accounts": accounts or r.weighted(ACCOUNTS_TOP if top else ACCOUNTS_NORMAL),
            "officers_status": "fetched", "district": district,
        }
        self.companies.append(row)
        self._by_id[row["id"]] = row
        return row["id"]

    def person(self, kind: str = "individual", *, reach: bool = False, display: str | None = None) -> str:
        r = self.r
        pid = "p:V%04d" % (len(self.persons) + 1)
        if kind == "protected":
            row = {"id": pid, "display": "Protected person", "kind": "protected"}
        else:
            k = r.weighted(NATIONALITY_WEIGHTS)
            home = k if r.chance(HOME_PERCENT) else HUB if r.chance(45) and k != HUB else r.below(len(RESIDENCES))
            row = {"id": pid, "display": display or "%s %s." % (r.choice(FORENAMES), r.choice(LETTERS)), "kind": kind,
                   "nationality": NATIONALITIES[k], "country_of_residence": RESIDENCES[home]}
            if reach:
                assert kind == "individual", kind
                row["reach"] = self._reach_id()
        self.persons.append(row)
        return pid

    def entity(self, name: str | None, country: str | None, *, source: str = "psc", kind: str = "corporate",
               prefix: str = "", number: str | None = "auto") -> str:
        eid = "e:V%04d" % (len(self.entities) + 1)
        if number == "auto":
            number = self._reg_number(prefix)
        if name is not None:
            self._used_entity_names.add(name)
        self.entities.append({
            "id": eid, "kind": kind, "name": name, "country": country,
            "country_class": registers.classify_country(country) if country is not None else "unknown",
            "reg_number": number, "source": source,
        })
        self._by_id[eid] = self.entities[-1]
        return eid

    def foreign_entity(self, country: str, *, suffixes: tuple, prefix: str, kind: str = "corporate", source: str = "psc") -> str:
        while True:
            if kind == "legal":
                name = "%s %s" % (self.r.choice(FOREIGN_STEMS), self.r.choice(("Foundation", "Trust", "Pension Fund")))
            else:
                name = "%s %s %s" % (self.r.choice(FOREIGN_STEMS), self.r.choice(FOREIGN_SECTORS), self.r.choice(suffixes))
            if name not in self._used_entity_names:
                return self.entity(name, country, prefix=prefix, kind=kind, source=source)

    def random_foreign(self, **kw) -> str:
        country, suffixes, prefix = self.r.weighted([((c, s, p), w) for c, s, p, w in FOREIGN_COUNTRIES])
        return self.foreign_entity(country, suffixes=suffixes, prefix=prefix, **kw)

    def _cdot_name(self) -> str:
        while True:
            name = "%s %s %s" % (self.r.choice(FOREIGN_STEMS), self.r.choice(("Nominees", "Holdings", "Trust Company", "Capital", "Reinsurance")),
                                 self.r.choice(("Limited", "Ltd", "Corp")))
            if name not in self._used_entity_names:
                return name

    def _offshore(self, **kw) -> str:
        return self.entity(self._cdot_name(), self.r.weighted(CDOT_COUNTRIES), prefix="", **kw)

    def bands(self) -> list[str]:
        b = self.r.weighted(BAND_LEVELS)
        mix = self.r.weighted(BAND_MIX)
        if mix == "shares_and_votes":
            return ["shares_" + b, "votes_" + b]
        if mix == "votes_only":
            return ["votes_" + b]
        if mix == "plus_appoints":
            return ["shares_" + b, "votes_" + b, "appoints_directors"]
        if mix == "influence_only":
            return ["significant_influence"]
        return ["shares_" + b]

    # ---- the named stories ----

    def make_reach_persons(self) -> None:
        pool = [f for f in REACH_FORENAMES if f != FORMATION_AGENT_DISPLAY[:-3]]
        self.r.shuffle(pool)
        self.reach_persons = [self.person(reach=True, display="%s %s." % (pool[i], self.r.choice(LETTERS))) for i in range(len(REACH_TARGETS))]
        self.agent = self.person(reach=True, display=FORMATION_AGENT_DISPLAY)
        self.persons[-1]["not_ranked"] = True  # it controls more than 100 companies: shown on each, never ranked

    def stories(self) -> None:
        self.make_reach_persons()
        rp = self.reach_persons
        # 1. seven layers: an offshore-style trust in Liechtenstein over eight companies, one below the other
        top = self.entity("Valdrake Trust Anstalt", "Liechtenstein", prefix="LI")
        names = STORIES["seven_layers"]["companies"]
        chain = [self.company(names[0], category="plc", top=True)] + [self.company(n, top=i < 2) for i, n in enumerate(names[1:])]
        self.control(top, chain[0], ["shares_75_100", "votes_75_100"], ["overseas_entity"])
        for a, b in zip(chain, chain[1:]):
            self.control(a, b, ["shares_75_100", "votes_75_100"])
        self.control(rp[1], chain[-1], ["shares_25_50", "votes_25_50"], fit=True)  # a person with reach holds a minority at the bottom (influence only when the 100 percent are used)
        # 2. a ring of five companies that hold each other in turn, with one person at the head
        ring = [self.company(n) for n in STORIES["five_ring"]["companies"]]
        self.control(rp[0], ring[0], ["shares_50_75", "votes_50_75"])
        for a, b in zip(ring, ring[1:] + ring[:1]):
            self.control(a, b, ["shares_25_50", "votes_25_50"], fit=True)
        # 3. a group whose parent is also corporate director of its subsidiaries
        names = STORIES["officer_parent"]["companies"]
        parent = self.company(names[0], category="plc", top=True)
        self.control(rp[2], parent, ["shares_75_100", "votes_75_100"])
        for n in names[1:]:
            child = self.company(n)
            self.control(parent, child, ["shares_75_100", "votes_75_100"])
            self.officer(parent, child, "corporate-director", "director")
        # 4. the two shapes PW5 and PW6 (design 17.7) below one person
        names = STORIES["power_view"]["companies"]
        h = self.company(names[0], top=True)
        self.control(rp[0], h, ["shares_75_100", "votes_75_100"])
        self._pw5(h, tuple(names[1:4]))
        self._pw6(h, tuple(names[4:7]))
        # 5. only United States owners, five spellings, uneven holdings
        for i, (nm, count) in enumerate(zip(US_ENTITIES, US_COUNTS)):
            eid = self.entity(nm, US_SPELLINGS[i % len(US_SPELLINGS)], prefix="")
            for _ in range(count):
                self.control(eid, self.company(), self.bands(), ["overseas_entity"] if self.r.chance(40) else None)
        # 6. an undisclosed top
        ok = self.company(STORIES["undisclosed_top"]["companies"][0], statements=["psc-exists-but-not-identified"])
        ov = self.company(STORIES["undisclosed_top"]["companies"][1])
        self.control(ok, ov, ["shares_75_100", "votes_75_100"])

    # ---- shapes ----

    def make_families(self) -> None:
        """Look-alike company names for search, and the targets of MAYBE_SAME."""
        r = self.r
        roots: list[tuple[str, str]] = [("Brevanmoor", "Holdings")]
        used = {"Brevanmoor"}
        while len(roots) < N_FAMILIES:
            root = r.choice(STEMS) + r.choice(SECOND)
            if root not in used:
                used.add(root)
                roots.append((root, r.choice(SECTORS)))
        for root, sector in roots:
            base = "%s %s" % (root, sector)
            plural = sector[:-1] if sector.endswith("s") else sector + "s"
            members = ["%s Ltd" % base, "%s Limited" % base, "%s %s Ltd" % (root, plural), "%s (UK) Ltd" % base]
            self.family_names.update(members)
            fam = []
            for nm in members:
                self.flat_person_company(name=nm)
                fam.append(nm)
            self.families.append(fam)

    def groups(self) -> None:
        r = self.r
        built = 0
        i = 0
        while built < GROUP_COMPANIES:
            n = min(r.weighted(((3, 22), (4, 30), (5, 24), (6, 14), (8, 6), (10, 4))), GROUP_COMPANIES - built)
            kind = r.weighted((("person", 80), ("foreign", 14), ("offshore", 6)))
            top = self.person() if kind == "person" else self.random_foreign() if kind == "foreign" else self._offshore()
            root = self.company(top=True)
            self.control(top, root, None, ["overseas_entity"] if top.startswith("e:") and r.chance(40) else None)
            levels = {root: 1}
            ids = [root]
            parent_of: dict[str, str] = {}
            while len(ids) < n:
                p = r.choice([x for x in ids if levels[x] < GROUP_LEVELS])
                c = self.company(top=levels[p] == 1 and r.chance(30))
                self.control(p, c)
                levels[c] = levels[p] + 1
                parent_of[c] = p
                ids.append(c)
            if i % 11 == 4 and len(ids) >= 4:  # a second parent for a leaf
                leaves = [x for x in ids if x in parent_of and x not in parent_of.values() and levels[x] >= 2]
                if leaves:
                    leaf = r.choice(leaves)
                    others = [x for x in ids if levels[x] < levels[leaf] and x != parent_of[leaf]]
                    if others:
                        self.control(r.choice(others), leaf, ["shares_25_50", "votes_25_50"], fit=True)
            built += len(ids)
            i += 1

    def holding_groups(self) -> None:
        """Four dormant or micro-entity holding companies with a wide reach below them: the holding flag and its tile."""
        r = self.r
        specs = (("Orlsay Reach Holdings Ltd", "dormant", 6, 7), ("Kelwarr Basin Holdings Ltd", "micro-entity", 5, 6),
                 ("Mereddow Heights Holdings Ltd", "dormant", 4, 6), ("Kolvarre Landing Holdings Ltd", "micro-entity", 3, 5))
        for name, accounts, branches, leaves_each in specs:
            top = self.person() if name.startswith(("Orlsay", "Mereddow")) else self.random_foreign()
            root = self.company(name, accounts=accounts)
            self.control(top, root, ["shares_50_75", "votes_50_75"], ["overseas_entity"] if top.startswith("e:") else None)
            for b in range(branches):
                branch = self.company(accounts="dormant" if b % 2 == 0 else "micro-entity")
                self.control(root, branch, ["shares_75_100", "votes_50_75"])
                for _ in range(leaves_each - (b % 3)):
                    self.control(branch, self.company(accounts="small"), ["shares_75_100"])

    def chains(self) -> None:
        for length in (8, 8) + (7,) * 4 + (6,) * 8 + (5,) * 12 + (4,) * 20:
            prev = self.person()
            for k in range(length):
                c = self.company(top=k == 0)
                self.control(prev, c)
                prev = c

    def loops(self) -> None:
        for size in (2,) * 14 + (3,) * 9 + (4,) * 5 + (5,) * 3:
            ids = [self.company() for _ in range(size)]
            self.control(self.person(), ids[0])
            for a, b in zip(ids, ids[1:] + ids[:1]):
                self.control(a, b, ["shares_25_50", "votes_25_50"], fit=True)

    def power_groups(self) -> None:
        for i in range(9):
            h = self.company(top=True)
            self.control(self.person(), h, ["shares_75_100", "votes_75_100"])
            (self._pw5 if i < 6 else self._pw6)(h)

    def undisclosed_and_empty(self) -> None:
        for _ in range(N_UNDISCLOSED_PAIRS):
            t = self.company(statements=["psc-exists-but-not-identified"])
            self.control(t, self.company())
        for _ in range(N_NO_PSC):
            self.company(statements=["no-individual-or-entity-with-signficant-control"])
        for _ in range(N_NO_DATA):
            self.company()
        for _ in range(N_EXEMPT):
            self.company(category="plc", exempt=True, top=True)

    def flag_stacks(self) -> None:
        """The long tail of the Insights queue: companies planted with 5 to 7 of the 9 flags, and fewer lower down.
        A stack is a ring of three companies with a tail below it. Each flag it lists is planted in the way its Insights read finds it."""
        r = self.r
        for stem, tails, flags in FLAG_STACKS:
            names = ["%s %s Ltd" % (stem, s) for s in STACK_SECTORS[:3 + tails]]
            last = len(names) - 1
            ids = []
            for i, nm in enumerate(names):
                holding = "holding" in flags
                accounts = ("dormant" if i == 0 else "micro-entity" if i == 1 else "small") if holding else "small"
                status = "dissolved" if "phoenix" in flags and i == last else "liquidation" if "phoenix" in flags and i == 1 else "active"
                ids.append(self.company(
                    nm, category="private-limited-company", accounts=accounts, status=status,
                    address="20+" if "address" in flags else r.weighted((("1", 60), ("2-4", 40))),
                    statements=["psc-exists-but-not-identified"] if "psc" in flags and i == last else (),
                ))
            ring, tail = ids[:3], ids[3:]
            if "offshore" in flags:
                self.control(self._offshore(), ring[0], ["shares_50_75", "votes_50_75"], ["overseas_entity"])
            if "chain" in flags or "offshore" not in flags:
                self.control(self.person(), ring[0], ["shares_25_50", "votes_25_50"], fit=True)
            self.control(ring[0], ring[1], ["shares_50_75", "votes_50_75"])
            self.control(ring[1], ring[2], ["shares_50_75", "votes_50_75"])
            if "loop" in flags:
                self.control(ring[2], ring[0], ["shares_25_50", "votes_25_50"], fit=True)
            below = ring[2]
            for t in tail:
                self.control(below, t, ["shares_75_100", "votes_75_100"])
                below = t
            if "officer" in flags:
                nominee = self.entity("%s Nominees Limited" % r.choice(FOREIGN_STEMS), r.choice(("Gibraltar", "United Kingdom", "Isle of Man")),
                                      source="officer", prefix="ZZ9")
                for cid in ids:
                    self.officer(nominee, cid, "corporate-nominee-director", "director", nominee=True)
            if "match" in flags:
                ename, score = self._lookalike(names[1], len(self.maybe))
                eid = self.entity(ename, None, prefix="X")
                self.control(eid, self.company())
                self.maybe.append({"id": "m:%03d" % (len(self.maybe) + 1), "src": eid, "dst": ids[1], "score": score, "basis": "name_trigram"})

    def reach_people(self) -> None:
        held = collections.Counter(c["src"] for c in self.controls if c["src"].startswith("p:"))
        for pid, target in zip(self.reach_persons, REACH_TARGETS):
            for _ in range(target - held[pid]):
                self.control(pid, self.company())
        for _ in range(AGENT_COMPANIES):
            self.control(self.agent, self.company())

    # ---- entities that own companies ----

    def entity_owned(self) -> None:
        r = self.r
        plan: list[tuple[str, int]] = []
        for _ in range(OFFSHORE_OWNERS):  # offshore owners, one to five companies each
            plan.append((self._offshore(), r.weighted(((1, 35), (2, 30), (3, 20), (4, 10), (5, 5)))))
        for _ in range(UNNAMED_OWNERS):
            plan.append((self.entity(None, None, number=None), 1))
        for _ in range(UNKNOWN_COUNTRY_OWNERS):
            plan.append((self.entity("%s %s" % (r.choice(FOREIGN_STEMS), r.choice(("Overseas Holdings", "Equity Partners", "Capital Trust"))),
                                     None, prefix="X"), 1 + r.below(2)))
        for k in range(N_FAMILIES):  # MAYBE_SAME: an entity that reads like a company of the world
            target_name = self.families[k % N_FAMILIES][0]
            target = next(c for c in self.companies if c["name"] == target_name)
            ename, score = self._lookalike(target_name, k)
            eid = self.entity(ename, None, prefix="X")
            plan.append((eid, 1))
            self.maybe.append({"id": "m:%03d" % (len(self.maybe) + 1), "src": eid, "dst": target["id"], "score": score, "basis": "name_trigram"})
        pool = [c for c in self.companies if c["name"] not in self.family_names and c["category"] != "plc"]
        for k in range(N_NUMBER_MATCHES):
            target = pool[(k * 331) % len(pool)]
            eid = self.entity("%s %s Limited" % (r.choice(FOREIGN_STEMS), r.choice(FOREIGN_SECTORS)), None, prefix="", number=target["number"].lower())
            plan.append((eid, 1))
            self.maybe.append({"id": "m:%03d" % (len(self.maybe) + 1), "src": eid, "dst": target["id"], "score": 1000, "basis": "number"})
        remaining = FLAT_ENTITY_OWNED - sum(n for _, n in plan)
        budget = max(0, N_ENTITIES - len(self.entities) - _OFFICER_ENTITY_RESERVE)
        others = min(remaining, budget)
        assert others > 0, "no entity budget left for the flat entity owners (remaining %d, budget %d)" % (remaining, budget)
        counts = [1] * others
        for k in range(remaining - others):
            counts[k % others] += 1
        for cnt in counts:
            plan.append((self.random_foreign(kind="legal") if r.chance(8) else self.random_foreign(), cnt))
        both = 0
        for eid, cnt in plan:
            ent = self._by_id[eid]
            held = ["overseas_entity"] if ent["country_class"] in ("foreign", "cd_ot") and r.chance(40) else None
            for j in range(cnt):
                cid = self.company()
                self.control(eid, cid, None, held)
                if j == 0 and both < 12 and ent["name"] is not None and registers.is_real_number(ent["reg_number"]) \
                        and ent["country_class"] == "foreign" and r.chance(8):
                    both += 1
                    ent["source"] = "both"
                    self.officer(eid, cid, "corporate-director", "director")

    # ---- fill, officers ----

    def fill_person_owned(self) -> None:
        todo = N_COMPANIES - len(self.companies)
        assert todo > 0, "the structures already hold %d companies" % len(self.companies)
        order = self.r.shuffle(list(range(todo)))
        protected = set(order[:N_PROTECTED])
        beneficial = set(order[N_PROTECTED:N_PROTECTED + N_BENEFICIAL])
        for i in range(todo):
            cid = self.company()
            self.control(self.person("protected" if i in protected else "beneficial_owner" if i in beneficial else "individual"), cid)

    def _unique_entity(self, make) -> str:
        while True:
            name = make()
            if name not in self._used_entity_names:
                return name

    def officers_phase(self) -> None:
        r = self.r
        story_names = {n for s in STORIES.values() for n in s["companies"]}
        story_ids = {c["id"] for c in self.companies if c["name"] in story_names}
        have_officers = {o["dst"] for o in self.officers}
        candidates = [c["id"] for c in self.companies if c["id"] not in story_ids and c["id"] not in have_officers]
        for cid in r.shuffle(list(candidates))[:N_NOT_FETCHED]:
            self._by_id[cid]["officers_status"] = "not_fetched"
        fetched = [c["id"] for c in self.companies if c["officers_status"] == "fetched"]

        order = r.shuffle(list(fetched))  # secretary firms, each about 45 companies
        pos = 0
        for nm, cnt in SECRETARY_FIRMS:
            eid = self.entity(nm, "United Kingdom", source="officer", prefix="ZZ9")
            for cid in order[pos:pos + cnt]:
                self.officer(eid, cid, "corporate-secretary", "secretary")
            pos += cnt
        # corporate directors: half resolved to a group company that controls the company
        group_pairs = [(c["src"], c["dst"]) for c in self.controls if c["src"].startswith("c:")
                       and self._by_id[c["dst"]]["officers_status"] == "fetched" and (c["src"], c["dst"], "corporate-director") not in self.officer_pairs]
        resolved_dst = {o["dst"] for o in self.officers if o["role"] == "corporate-director"}
        group_pairs = [p for p in r.shuffle(group_pairs) if p[1] not in resolved_dst]
        taken = set(resolved_dst)
        got = 0
        for src, dst in group_pairs:
            if got >= 95 - (len(resolved_dst) // 2):
                break
            if dst in taken:
                continue
            taken.add(dst)
            self.officer(src, dst, "corporate-director", "director")
            got += 1
        entity_dirs = [self.entity(self._unique_entity(lambda: "%s %s Limited" % (r.choice(STEMS), r.choice(
            ("Directors", "Corporate Services", "Management", "Advisory", "Secretaries")))), "United Kingdom", source="officer", prefix="ZZ9")
            for _ in range(ENTITY_DIRECTORS)]
        for k in range(ENTITY_DIRECTORS + 5):
            dst = fetched[(k * 67 + 11) % len(fetched)]
            while dst in taken:
                dst = fetched[(fetched.index(dst) + 1) % len(fetched)]
            taken.add(dst)
            self.officer(entity_dirs[k % len(entity_dirs)], dst, "corporate-director", "director")
        for k in range(NOMINEE_ENTITIES):  # nominee corporate directors and unnamed corporate officers
            country = ("Gibraltar", "United Kingdom", "Isle of Man")[k % 3]
            eid = self.entity(self._unique_entity(lambda: "%s Nominees Limited" % r.choice(FOREIGN_STEMS)), country, source="officer", prefix="ZZ9")
            dsts = []
            for j in range(r.between(1, 3)):
                d = fetched[(k * 131 + j * 977 + 5) % len(fetched)]
                if d not in dsts:
                    dsts.append(d)
            for dst in dsts:
                self.officer(eid, dst, "corporate-nominee-director", "director", nominee=True)
        for k in range(UNNAMED_OFFICERS):
            eid = self.entity(None, None, source="officer", number=None)
            role, rc = r.choice((("corporate-director", "director"), ("corporate-secretary", "secretary"), ("corporate-nominee-director", "director")))
            self.officer(eid, fetched[(k * 197 + 31) % len(fetched)], role, rc, nominee="nominee" in role)
        need = N_PERSONS - len(self.persons)
        assert need > 0, "persons already %d" % len(self.persons)
        seated: set[str] = set()
        for nm in sorted(story_names):  # every story company first gets 1 to 3 person officers (a plc at least 2)
            cid = next(c["id"] for c in self.companies if c["name"] == nm)
            assert self._by_id[cid]["officers_status"] == "fetched", nm
            k = r.between(2, 3) if self._by_id[cid]["category"] == "plc" else r.between(1, 3)
            self._seat_person_officers(cid, k)
            seated.add(cid)
            need -= k
        assert need > 0, "the story companies already use the persons quota"
        for cid in r.shuffle([c for c in fetched if c not in seated]):  # person officers fill the rest of the quota, 1 to 3 per company
            if need <= 0:
                break
            k = min(need, r.weighted(((1, 30), (2, 45), (3, 25))))
            self._seat_person_officers(cid, k)
            need -= k

    def _seat_person_officers(self, cid: str, k: int) -> None:
        r = self.r
        category = self._by_id[cid]["category"]
        for j in range(k):
            pid = self.person("officer")
            if category == "llp":
                role, rc, nom = r.choice((("llp-member", "llp_member", False), ("llp-designated-member", "llp_member", False)))
            elif j == 0 or (category == "plc" and j == 1):
                role, rc, nom = "director", "director", False
            else:
                role, rc, nom = _w._pick_role(r)
            self.officer(pid, cid, role, rc, nominee=nom)

    # ---- the dates of the register, from their own streams ----

    def register_dates(self, seed: int) -> None:
        """notified_on on about 90 percent of control links and appointed_on on about 93 percent of appointments, never before the PSC
        register opened or the company existed. Own streams, so no other draw moves when a rule here changes."""
        notified, appointed = _w._Rng(seed ^ _NOTIFIED_SEED), _w._Rng(seed ^ _APPOINTED_SEED)
        psc_opened, last = date(2016, 4, 6).toordinal(), date(2026, 10, 28).toordinal()  # the register cutoff: no date in the file is later

        def on_or_after(rng: _w._Rng, first: int) -> str:
            assert first <= last, "a company incorporated after the register cutoff (%s) cannot have a register date" % date.fromordinal(last)
            return date.fromordinal(rng.between(first, last)).isoformat()

        for row in self.controls:
            dst = self._by_id[row["dst"]]
            first = max(psc_opened, date.fromisoformat(dst["incorporated"]).toordinal()) if dst["id"].startswith("c:") else psc_opened
            row["notified_on"] = on_or_after(notified, first) if notified.chance(90) else None
        for row in self.officers:
            first = date.fromisoformat(self._by_id[row["dst"]]["incorporated"]).toordinal()
            row["appointed_on"] = on_or_after(appointed, first) if appointed.chance(93) else None

    def renumber_links(self) -> None:
        """Link ids carry a V so no id of this world is an id of the demo (a saved case never points at the wrong store)."""
        for prefix, rows in (("r", self.controls), ("o", self.officers), ("m", self.maybe)):
            for i, row in enumerate(rows, 1):
                row["id"] = "%s:V%05d" % (prefix, i)


def _build(seed: int) -> tuple[dict, dict]:
    b = _Builder2(seed)
    b.stories()
    b.make_families()
    b.groups()
    b.holding_groups()
    b.chains()
    b.loops()
    b.power_groups()
    b.undisclosed_and_empty()
    b.flag_stacks()
    b.reach_people()
    b.entity_owned()
    b.fill_person_owned()
    b.officers_phase()
    b.register_dates(seed)
    b.renumber_links()
    nodes = {"Company": b.companies, "Entity": b.entities, "Person": b.persons}
    rels = {"CONTROLS": b.controls, "MAYBE_SAME": b.maybe, "OFFICER_OF": b.officers}
    return _cut_to_subset(nodes, rels)


# OWNER-998 (owner yes #998): the second sample is a subset of the full generated world, at most 1,000 nodes, so that Explore draws
# every node of it live (LIVE_MAX 1,200) and the Full button needs no change to WHOLE_CAP. Rows are only dropped, never added or
# changed. Kept whole: the pieces that hold the formation agent p:V0013 (135 companies), the first company c:ZZ070001, every story,
# and every flag stack (the Insights queue). The rest is filled by subset.cut_rows up to SUBSET_NODES.
SUBSET_NODES = 1000
_TEST_NAMED = tuple(json.loads((Path(__file__).with_name("subset_keep.json")).read_text(encoding="utf-8"))["second"])
MUST_KEEP = _TEST_NAMED + ("c:ZZ070001", "p:V0013")


def _cut_to_subset(nodes: dict, rels: dict) -> tuple[dict, dict]:
    story_names = {n for s in STORIES.values() for k in ("companies", "entities") for n in s.get(k, ())}
    stems = tuple(stem + " " for stem, _, _ in FLAG_STACKS)
    named = tuple(
        r["id"] for label in ("Company", "Entity") for r in nodes[label]
        if r.get("name") in story_names or str(r.get("name", "")).startswith(stems)
    )
    return subset.cut_rows(nodes, rels, must_keep=MUST_KEEP + named, target=SUBSET_NODES)


@lru_cache(maxsize=2)
def _cached(seed: int) -> tuple[dict, dict]:
    return _build(seed)


def world_rows(seed: int = SEED) -> tuple[dict, dict]:
    """(nodes, rels) as the snapshot writer takes them. Shared and cached: treat the rows as read-only."""
    return _cached(seed)


def world_digest(seed: int = SEED) -> str:
    """sha256 over every row of the world in a fixed order (labels, then rows sorted by id), one canonical line per row."""
    nodes, rels = _build(seed)
    h = hashlib.sha256()
    for group in (nodes, rels):
        for label in sorted(group):
            for row in sorted(group[label], key=lambda r: r["id"]):
                h.update(canonical(row).encode("utf-8") + b"\n")
    return h.hexdigest()


def write_world(out_dir: str | Path, *, seed: int = SEED, overwrite: bool = False) -> dict:
    nodes, rels = world_rows(seed)
    return snapshot.write_snapshot(
        out_dir, name=SNAPSHOT_NAME, kind="invented", preset="demo", nodes=nodes, rels=rels, persons="scoped",
        source=None, officers_source="invented", created_at=CREATED_AT, builder=BUILDER, overwrite=overwrite,
    )


def build_rl(out_file: str | Path, *, seed: int = SEED) -> dict:
    """Write the snapshot to a temporary folder and build the Relate file `out_file` from it (an existing file is replaced)."""
    from ..store import build_store  # needs the Relate package, which the generator alone does not
    with tempfile.TemporaryDirectory() as tmp:
        write_world(Path(tmp) / "snapshot", seed=seed)
        return build_store(Path(tmp) / "snapshot", out_file, overwrite=True)


if __name__ == "__main__":
    usage = "usage: python -m ubograph.fixtures.world2 SNAPSHOT_DIR | --rl FILE.rl"
    if len(sys.argv) == 3 and sys.argv[1] == "--rl" and sys.argv[2].endswith(".rl"):
        report = build_rl(sys.argv[2])
        print("built %s: %d nodes, %d relationships" % (sys.argv[2], sum(report["counts"]["nodes"].values()), sum(report["counts"]["rels"].values())))
    elif len(sys.argv) == 2 and not sys.argv[1].startswith("-"):
        write_world(sys.argv[1], overwrite=True)
        print("wrote %s" % sys.argv[1])
    else:
        sys.exit(usage)
