"""The hand-built tiny graph (design 6.3). The table there is the spec; this file encodes it exactly.

Companies c:ZZ0001NN (NN = the two-digit number in the table), persons p:P1..P6, entities e:E1..E5,
CONTROLS r:001.. in the order listed in the design, OFFICER_OF o:001..o:006, MAYBE_SAME m:001.
Invented data only. Company numbers use the ZZ prefix, which is not a real UK register prefix.

Run `python -m ubograph.fixtures.tiny snapshots/tiny` to regenerate the committed snapshot (the test compares bytes).
"""
from __future__ import annotations

import sys
from pathlib import Path

from .. import snapshot

CREATED_AT = "2026-11-15T00:00:00Z"
BUILDER = {"version": "0.1.0", "git_commit": None}  # fixed on purpose: the committed bytes must not move with releases


def cid(n: int) -> str:
    return "c:ZZ0001%02d" % n


_NAMES = {
    1: "Alder Retail Ltd", 2: "Alder Holdings Ltd", 3: "Birch Group Plc", 4: "Dune Logistics Ltd",
    5: "Elm Freight Ltd", 6: "Elm Storage Ltd", 7: "Elm Holdings Ltd", 8: "Fern Foods Ltd",
    9: "Fern Mid Ltd", 10: "Fern Holdings Ltd", 11: "Gorse Ltd", 12: "Heath Ltd", 13: "Ivy Ltd",
    14: "Moss One Ltd", 15: "Moss Two Ltd", 16: "Moss Three Ltd", 17: "Juniper Media Ltd",
    18: "Birch Services Ltd", 19: "Birch Property Ltd", 20: "Larch Dormant Ltd", 21: "Maple Ventures Ltd",
    22: "Oak Nominees Ltd", 23: "Nettle Ltd", 24: "Rowan Ltd",
}
_NAMES.update({n: "Stratum %d Ltd" % n for n in range(25, 35)})  # the depth chain C25..C34

_STATEMENTS = {
    20: ["no-individual-or-entity-with-signficant-control"],  # spelling in the closed vocabulary
    22: ["psc-exists-but-not-identified"],
}

_BANDS = {3: ["shares_75_100"], 2: ["shares_50_75"], 1: ["shares_25_50"]}


def companies() -> list[dict]:
    rows = []
    for n in range(1, 35):
        rows.append({
            "id": cid(n), "number": "ZZ0001%02d" % n, "name": _NAMES[n], "status": "active",
            "category": "public-limited-company" if n == 3 else "private-limited-company",
            "incorporated": "20%02d-0%d-1%d" % (10 + n % 12, 1 + n % 9, n % 9),
            "sic": ["64209"] if n in (2, 3, 7, 10, 12) else ["47110"],
            "origin": "united-kingdom", "address_shared": "1",
            "statements": list(_STATEMENTS.get(n, [])), "exempt": False, "accounts": None,
            "officers_status": "not_fetched" if n == 34 else "fetched",
        })
    return rows


def entities() -> list[dict]:
    return [
        {"id": "e:E1", "kind": "corporate", "name": "Cedar Capital SA", "country": "Luxembourg",
         "country_class": "foreign", "reg_number": "B100", "source": "psc"},
        {"id": "e:E2", "kind": "corporate", "name": "Kestrel Nominees Limited", "country": "Jersey",
         "country_class": "cd_ot", "reg_number": "9001", "source": "psc"},
        {"id": "e:E3", "kind": "corporate", "name": "ALDER HOLDINGS LIMITED", "country": None,
         "country_class": "unknown", "reg_number": "X77", "source": "psc"},
        {"id": "e:E4", "kind": "corporate", "name": "Northgate Secretaries Limited", "country": "United Kingdom",
         "country_class": "uk", "reg_number": "ZZ999999", "source": "officer"},
        {"id": "e:E5", "kind": "corporate", "name": None, "country": None,
         "country_class": "unknown", "reg_number": None, "source": "officer"},
    ]


def persons() -> list[dict]:
    return [
        {"id": "p:P1", "display": "Person A", "kind": "individual"},
        {"id": "p:P2", "display": "Person A", "kind": "individual"},
        {"id": "p:P3", "display": "Person A", "kind": "individual"},
        {"id": "p:P4", "display": "Protected person", "kind": "protected"},
        {"id": "p:P5", "display": "Director A", "kind": "officer"},
        {"id": "p:P6", "display": "Secretary A", "kind": "officer"},
    ]


def _edge_list() -> list[tuple[str, str, int]]:
    """(src, dst, strength) in the order of the design table, so r:001.. follows it."""
    c = cid
    edges = [
        ("e:E1", c(3), 2), (c(3), c(2), 3), (c(2), c(1), 3), ("p:P1", c(1), 1),  # chain + foreign top
        ("p:P2", c(7), 3), (c(7), c(5), 2), (c(7), c(6), 3), (c(5), c(4), 3), (c(6), c(4), 1),  # weakest link
        ("p:P3", c(10), 3), (c(10), c(9), 3), (c(9), c(8), 3), (c(10), c(8), 3),  # fewest layers
        (c(11), c(12), 3), (c(12), c(11), 3), (c(11), c(13), 2),  # two-loop
        (c(14), c(15), 2), (c(15), c(16), 2), (c(16), c(14), 2),  # three-loop
        ("e:E2", c(17), 3),  # crown dependency
        (c(3), c(18), 3), (c(3), c(19), 1),  # siblings
        (c(22), c(21), 3),  # undisclosed top
        ("p:P4", c(23), 3),  # protected
        ("e:E3", c(24), 1),  # possible duplicate
    ]
    edges += [(c(n + 1), c(n), 3) for n in range(25, 34)]  # depth limit: C26->C25 ... C34->C33
    return edges


def controls() -> list[dict]:
    rows = []
    for i, (src, dst, strength) in enumerate(_edge_list(), start=1):
        rows.append({
            "id": "r:%03d" % i, "src": src, "dst": dst, "strength": strength, "bands": list(_BANDS[strength]),
            "held_via": ["direct"], "notified_on": "2020-01-%02d" % (i % 28 + 1) if i % 3 else None,
        })
    return rows


def maybe_same() -> list[dict]:
    return [{"id": "m:001", "src": "e:E3", "dst": cid(2), "score": 930, "basis": "name_trigram"}]


def officer_of() -> list[dict]:
    def row(n, src, dst, role, role_class, nominee=False, appointed=None):
        return {"id": "o:%03d" % n, "src": src, "dst": dst, "role": role, "role_class": role_class,
                "nominee": nominee, "appointed_on": appointed}

    return [
        row(1, "p:P5", cid(1), "director", "director", appointed="2016-01-04"),
        row(2, "p:P6", cid(1), "secretary", "secretary", appointed="2016-01-04"),
        row(3, cid(3), cid(18), "corporate-director", "director", appointed="2018-06-01"),
        row(4, "e:E4", cid(18), "corporate-secretary", "secretary", appointed="2018-06-01"),
        row(5, "e:E4", cid(19), "corporate-secretary", "secretary"),
        row(6, "e:E5", cid(24), "corporate-nominee-director", "director", nominee=True),
    ]


def tiny_rows() -> tuple[dict, dict]:
    nodes = {"Company": companies(), "Entity": entities(), "Person": persons()}
    rels = {"CONTROLS": controls(), "MAYBE_SAME": maybe_same(), "OFFICER_OF": officer_of()}
    return nodes, rels


def write_tiny(out_dir: str | Path, *, overwrite: bool = False) -> dict:
    nodes, rels = tiny_rows()
    return snapshot.write_snapshot(
        out_dir, name="tiny", kind="invented", preset="tiny", nodes=nodes, rels=rels, persons="scoped",
        source=None, officers_source="invented", created_at=CREATED_AT, builder=BUILDER, overwrite=overwrite,
    )


if __name__ == "__main__":
    target = Path(sys.argv[1] if len(sys.argv) > 1 else "snapshots/tiny")
    write_tiny(target, overwrite=True)
    print("wrote %s" % target)
