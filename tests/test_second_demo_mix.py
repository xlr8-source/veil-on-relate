"""Nationality limits for the second sample that ships with VEIL."""
from pathlib import Path

from ubograph.fixtures.world2 import FLAG_STACKS
from ubograph.store import Store


SECOND_DEMO = Path(__file__).resolve().parents[1] / "samples" / "second-demo.rl"


def test_no_nationality_exceeds_one_fifth_of_people_with_a_nationality():
    with Store.open(SECOND_DEMO, read_only=True) as store:
        rows = store.run_cypher(
            "MATCH (p:Person) WHERE p.nationality IS NOT NULL "
            "RETURN p.nationality AS nationality, count(*) AS people "
            "ORDER BY people DESC, nationality",
        )

    total = sum(row["people"] for row in rows)
    assert total > 0
    largest = rows[0]
    assert 5 * largest["people"] <= total, f"{largest['nationality']}: {largest['people']}/{total}"


def test_no_nationality_has_more_than_three_planted_direct_controllers():
    # Each stack starts with its Holdings company. Count the direct Person controllers
    # of those heads, including heads that also have a company or entity controller.
    heads = [f"{stem} Holdings Ltd" for stem, _, _ in FLAG_STACKS]
    with Store.open(SECOND_DEMO, read_only=True) as store:
        rows = store.run_cypher(
            "MATCH (p:Person)-[:CONTROLS]->(c:Company) WHERE c.name IN $heads "
            "RETURN p.nationality AS nationality, count(DISTINCT p) AS people "
            "ORDER BY people DESC, nationality",
            {"heads": heads},
        )

    assert sum(row["people"] for row in rows) == 11
    assert all(row["nationality"] is not None for row in rows)
    largest = rows[0]
    assert largest["people"] <= 3, f"{largest['nationality']}: {largest['people']}/11"
