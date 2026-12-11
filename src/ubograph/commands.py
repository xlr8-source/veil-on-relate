"""CLI handlers for lane 2 (store, tools, agent). S0 ships stubs; S2 fills them in. Signature: `cmd_*(argv) -> int`."""
from __future__ import annotations

import argparse
import json
import sys

from .snapshot import SnapshotError
from .store import DEMO_STORE, Store, StoreError, build_store, store_counts
from .stubs import stub


def _parse(parser: argparse.ArgumentParser, argv: list[str]):
    """Parse without letting argparse exit the process: returns (namespace, None) or (None, exit_code)."""
    try:
        return parser.parse_args(argv), None
    except SystemExit as e:
        return None, (e.code if isinstance(e.code, int) else 2)


def cmd_build_store(argv: list[str]) -> int:
    """`ubograph build-store SNAPSHOT_DIR STORE_DIR [--overwrite] [--batch N]` (design section 5). Exit 0, 1 error, 2 usage."""
    parser = argparse.ArgumentParser(prog="ubograph build-store", description="Build a Relate store from a snapshot.")
    parser.add_argument("snapshot", help="snapshot directory (for example snapshots/demo)")
    parser.add_argument("out", help="store directory or .rl bundle to create")
    parser.add_argument("--overwrite", action="store_true", help="replace an existing store (the old one stays if the build fails)")
    parser.add_argument("--batch", type=int, default=1000, help="rows per load statement (default 1000)")
    args, code = _parse(parser, argv)
    if args is None:
        return code
    if args.batch < 1:
        print("--batch must be 1 or more", file=sys.stderr)
        return 2
    try:
        report = build_store(args.snapshot, args.out, batch=args.batch, overwrite=args.overwrite)
    except (StoreError, SnapshotError, OSError) as e:
        print("build-store failed: %s" % e, file=sys.stderr)
        return 1
    nodes, rels = sum(report["counts"]["nodes"].values()), sum(report["counts"]["rels"].values())
    print("built %s: %d nodes, %d relationships in %.1f s (Relate %s)"
          % (report["snapshot"], nodes, rels, report["elapsed_s"], report["relate_version"]))
    return 0


def cmd_stats(argv: list[str]) -> int:
    """`ubograph stats [--store DIR] [--json]`: counts by label and relationship type, and the :Meta node."""
    parser = argparse.ArgumentParser(prog="ubograph stats", description="Show what is in a store.")
    parser.add_argument("--store", default=DEMO_STORE, help="store directory or .rl bundle (default: %(default)s)")
    parser.add_argument("--json", action="store_true", help="print one JSON object")
    args, code = _parse(parser, argv)
    if args is None:
        return code
    try:
        with Store.open(args.store) as s:
            counts, meta = store_counts(s), s.meta()
    except StoreError as e:
        print("stats failed: %s" % e, file=sys.stderr)
        return 1
    if args.json:
        print(json.dumps({"counts": counts, "meta": meta}, sort_keys=True))
        return 0
    print("nodes by label")
    for label, n in counts["nodes"].items():
        print("  %-12s %d" % (label, n))
    print("relationships by type")
    for typ, n in counts["rels"].items():
        print("  %-12s %d" % (typ, n))
    print("meta")
    for key, value in sorted(meta.items()):
        print("  %-16s %s" % (key, value))
    return 0


@stub
def cmd_tool(argv: list[str]) -> int:
    raise NotImplementedError("tool")


@stub
def cmd_ask(argv: list[str]) -> int:
    raise NotImplementedError("ask")


@stub
def cmd_replay(argv: list[str]) -> int:
    raise NotImplementedError("replay")


@stub
def cmd_eval(argv: list[str]) -> int:
    raise NotImplementedError("eval")


@stub
def cmd_mcp(argv: list[str]) -> int:
    raise NotImplementedError("mcp")


@stub
def cmd_golden(argv: list[str]) -> int:
    raise NotImplementedError("golden")
