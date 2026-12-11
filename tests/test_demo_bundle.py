"""The downloadable native database and both browser projections have the same graph."""
import gzip
import json
from pathlib import Path

from ubograph.store import Store, store_counts


def test_demo_bundle_matches_the_tab_pack_and_graph():
    demo = Path(__file__).resolve().parents[1] / "web/public/data/demo"
    descriptor = json.loads((demo / "tab-store.json").read_text())
    with gzip.open(demo / descriptor["pack"]["path"], "rt", encoding="utf-8") as file:
        rows = [json.loads(line) for line in file]
    graph = json.loads((demo / "graph.json").read_text())

    with Store.open(demo / "relate-demo.rl") as store:
        assert store.meta()["manifest_sha256"] == descriptor["manifest_sha256"]
        assert store_counts(store) == descriptor["counts"]
        for label, count in descriptor["counts"]["nodes"].items():
            native = store.run_cypher(f"MATCH (n:{label}) RETURN n.id AS id", row_cap=count + 1)
            ids = sorted(row["id"] for row in native)
            assert len(ids) == count
            assert sorted(row["id"] for kind, row in rows if kind == label) == ids
            assert sorted(row["id"] for row in graph["nodes"] if row["label"] == label) == ids
        for kind, count in descriptor["counts"]["rels"].items():
            native = store.run_cypher(
                f"MATCH (a)-[r:{kind}]->(b) RETURN r.id AS id, a.id AS src, b.id AS dst",
                row_cap=count + 1,
            )
            ids = sorted((row["id"], row["src"], row["dst"]) for row in native)
            assert len(ids) == count
            assert sorted((row["id"], row["src"], row["dst"]) for label, row in rows if label == kind) == ids
            if kind != "MAYBE_SAME":
                assert sorted((row["id"], row["src"], row["dst"]) for row in graph["edges"] if row["type"] == kind) == ids
