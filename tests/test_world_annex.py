"""The annex appends a disconnected, seeded story to the existing fictional world.

OWNER-998: the world is a cut subset (subset.py), so the pinned original rows are the first N rows of the cut file, N the cut's count minus the annex."""
import hashlib
from pathlib import Path

from ubograph.fixtures.world import world_rows

BASE = {
    "Company": (485, "9bda7dad00b8ad5b6868d40bdc7a38bf88125172082664a88e66e2e78f88ea77"),
    "Person": (243, "c5822b5d6128b5c0136ff360c0012069b9a84e4769519b0c093c592ade08a7ff"),
    "Entity": (66, "57a7f4003ddeb4e060e9f6caa645e56561557ca088d4a3e678358f434c98e293"),
    "CONTROLS": (487, "cdae182a04a3d9330136895871dc0f85a5a46ff45595360bc4dc8595a2f943f1"),
    "OFFICER_OF": (212, "9dd5ec90f9f64f937fba08d6b92f933943c2a82809adffb2445585a1df9a528c"),
}


def test_showcase_and_original_rows():
    nodes, rels = world_rows()
    assert [len(nodes[k]) for k in ("Company", "Person", "Entity")] == [488, 243, 69]
    companies = [r["id"] for r in nodes["Company"][-3:]]
    root, middle, officer = [r["id"] for r in nodes["Entity"][-3:]]
    assert [(r["src"], r["dst"]) for r in rels["CONTROLS"][-4:]] == [
        (root, middle), (middle, companies[0]), (companies[0], companies[1]), (companies[0], companies[2])]
    assert {r["dst"] for r in rels["OFFICER_OF"] if r["src"] == officer and r["nominee"]} == set(companies)
    for label, (count, digest) in BASE.items():
        directory = "nodes" if label in nodes else "rels"
        lines = (Path(__file__).resolve().parents[1] / "snapshots/demo" / directory / (label + ".jsonl")).read_bytes().splitlines(True)
        assert hashlib.sha256(b"".join(lines[:count])).hexdigest() == digest
