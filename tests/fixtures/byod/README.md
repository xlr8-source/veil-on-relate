# Fixtures for bring your own data (17c)

- `small.rl`: a second small, valid database with the same schema as the demo and different numbers (46 nodes: 34 Company, 5 Entity, 6 Person and 1 Meta; 41 links).
  Built from the tracked tiny source with the shared Relate 1.0.1 CLI:
  `ubograph build-store snapshots/tiny small.rl`
- `wrong-schema.rl`: a valid Relate file that does not hold the ownership schema. One node with the label `Thing`.
  Built with the CLI in two steps: `relate query -d store "CREATE (:Thing {id: 't1', name: 'x'})"`, then
  `relate clone --to-snapshot-format json store wrong-schema.rl`.
- `parquet-codec.rl`: `small.rl` saved in the Parquet snapshot format (the Relate CLI default), for the test that the tab refuses it.
  Built with `relate clone --to-snapshot-format parquet small.rl parquet-codec.rl`. Its two shard names hold a 32 hex character hash, so the
  first character of each hash was changed to `g` (same length) to keep the key scan quiet. The CLI therefore no longer opens it
  ("invalid manifest shard path"); only the tab's codec guard reads it, and the guard refuses before anything else.

The three files are invented. They are only read, never written, by the tests.

Write every `.rl` store in the json snapshot format, as the demo store is. The one exception is `parquet-codec.rl`, named above. The default parquet format names its shards with a 32 hex
character content hash, which the key scan (`tools/check_secrets.py`) reads as a key. `tests/test_check_secrets.py` pins this.
