"""Run Explore's worked ownership example on the native demo store."""
import json
import math
import os
from pathlib import Path
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
STORE = ROOT / "web/public/data/demo/relate-demo.rl"
EXAMPLE = ROOT / "web/src/fixtures/demo-owners.json"


def query(database, text, params):
    args = [os.environ.get("RELATE_CLI") or "relate", "query", "--database", str(database),
            "--read-only", "--mode", "envelope", "--max-rows", "0"]
    for key, value in params.items():
        args.extend(["--param", f"{key}={json.dumps(value)}"])
    result = subprocess.run(
        [*args, "-c", text], capture_output=True, text=True, timeout=120,
        env={**os.environ, "DO_NOT_TRACK": "1", "RELATE_TELEMETRY": "off"},
    )
    if result.returncode:
        raise ValueError(f"Relate exited {result.returncode} reading {database}: {result.stderr.strip()}")
    return json.loads(result.stdout)


def verify(database):
    example = json.loads(EXAMPLE.read_text(encoding="utf-8"))
    cards = example["ui"]["components"]
    cypher, = next(card["queries"] for card in cards if card["kind"] == "cypher_block")
    result = query(database, cypher["text"], cypher["params"])
    rows = result["rows"]
    elapsed = result["timings"]["elapsed_ms"]
    if result["truncated"] or not rows:
        raise ValueError("Relate returned incomplete ownership paths")
    if type(elapsed) not in (int, float) or not math.isfinite(elapsed) or elapsed < 0:
        raise ValueError("Relate returned an invalid elapsed time")

    # Each owner in this demo has a single path. The table highlights its nodes and edges.
    table = next(card for card in cards if card["kind"] == "table")
    expected = [{key: item["on_hover"][key] for key in ("nodes", "edges")} for item in table["rows"]]
    if sorted(rows, key=lambda row: row["nodes"]) != sorted(expected, key=lambda row: row["nodes"]):
        raise ValueError("Relate's ownership paths differ from the worked example")

    print(example["replay"]["question"])
    print(f"Database: {database}")
    print("Cypher:", cypher["text"], sep="\n")
    print("Parameters:", json.dumps(cypher["params"]))
    print(f"Rows ({len(rows)}):")
    for row in rows:
        print(json.dumps(row))
    print(f"Relate elapsed_ms: {elapsed}")


if __name__ == "__main__":
    try:
        verify(Path(sys.argv[1]) if len(sys.argv) > 1 else STORE)
    except (OSError, ValueError, KeyError, TypeError, StopIteration, subprocess.TimeoutExpired) as exc:
        sys.exit(f"verify failed: {exc}")
