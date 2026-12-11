"""Offline checks for the downloadable database and the terminal worked example."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

import verify


class DemoVerificationTests(unittest.TestCase):
    def test_native_store_matches_snapshot_manifest(self):
        manifest = (verify.ROOT / "snapshots/demo/manifest.json").read_bytes()
        rows = verify.query(verify.STORE, "MATCH (m:Meta {id: 'meta'}) RETURN m.manifest_sha256 AS sha", {})["rows"]
        self.assertEqual(rows, [{"sha": hashlib.sha256(manifest).hexdigest()}])

    def test_example_matches_the_owners_template(self):
        templates = json.loads((verify.ROOT / "contracts/relate_templates.json").read_text())
        owners = next(item for item in templates["items"] if item["id"] == "owners")
        cards = json.loads(verify.EXAMPLE.read_text())["ui"]["components"]
        query, = next(card["queries"] for card in cards if card["kind"] == "cypher_block")
        self.assertEqual(query["text"], owners["cypher"]["text"].replace("$$max_depth$$", "8"))
        self.assertEqual(query["params"], {"id": "c:ZZ030010"})

    def test_missing_cli_and_missing_store_exit_nonzero(self):
        with tempfile.TemporaryDirectory() as directory:
            missing = Path(directory) / "missing.rl"
            for cli in (os.environ.get("RELATE_CLI") or "relate", str(Path(directory) / "missing-cli")):
                with self.subTest(cli=cli):
                    result = subprocess.run(
                        [sys.executable, verify.__file__, str(missing)],
                        env={**os.environ, "RELATE_CLI": cli}, capture_output=True, text=True,
                    )
                    self.assertNotEqual(result.returncode, 0)
                    self.assertIn("verify failed", result.stderr)
                    self.assertNotIn("elapsed_ms:", result.stdout)
                    self.assertFalse(missing.exists())

    def test_incomplete_or_wrong_results_fail(self):
        paths = [
            {"nodes": ["p:W0001", "c:ZZ030008", "c:ZZ030010"], "edges": ["r:00010", "r:00012"]},
            {"nodes": ["p:W0002", "c:ZZ030010"], "edges": ["r:00013"]},
        ]
        cases = [
            (True, paths, 1, "incomplete ownership paths"),
            (False, [], 1, "incomplete ownership paths"),
            (False, paths[:1], 1, "ownership paths differ"),
            (False, paths, None, "invalid elapsed time"),
        ]
        for truncated, rows, elapsed, error in cases:
            envelope = {"rows": rows, "truncated": truncated, "timings": {"elapsed_ms": elapsed}}
            with self.subTest(error=error), patch.object(verify, "query", return_value=envelope):
                with self.assertRaisesRegex(ValueError, error):
                    verify.verify(verify.STORE)
