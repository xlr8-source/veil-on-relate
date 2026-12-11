# The store

Ubograph builds Relate stores from the source snapshots in `snapshots/<name>/`. The demo ships as the single file
`web/public/data/demo/relate-demo.rl`. The browser pack and graph projection are generated from that file.
The source snapshots let you rebuild stores when the storage format changes. This repo pins `relate-db==1.0.1`.

```
ubograph build-store snapshots/tiny store/tiny       # about 0.1 s for tiny
ubograph stats --store store/tiny                    # counts by label and type, plus the :Meta node
make store                                           # snapshots/demo -> web/public/data/demo/relate-demo.rl
ubograph stats                                       # read the demo .rl from the repository root
```

## Storage formats

Several read-only processes can open a directory store at the same time (the CLI, a judge's own `relate` CLI),
even while a writer holds it. The Parquet files open in a Parquet reader. A single `.rl` file holds the
same snapshot and WAL in one downloadable file. Close its writer before opening a second process. The WASM tab builds
its own store from the exported JSONL pack behind `tab-store.json`.

## Layout of `cypher/`

| File | What |
| --- | --- |
| `cypher/schema.cypher` | Index statements in two phases. `before_load`: the id indexes and `company_number` (an id index must exist before relationships load, or every `MATCH` by id scans all nodes). `after_load`: the full-text and vector indexes on the shared label `:Named`. |
| `cypher/load/{Company,Entity,Person}.cypher` | `UNWIND $rows` node templates. Company and Entity get the second label `:Named` and a `tri` vector. |
| `cypher/load/{CONTROLS,OFFICER_OF}.cypher` | Relationship templates with `$$LABEL_A$$`, chosen by the source id prefix (`c:` Company, `e:` Entity, `p:` Person). The CONTROLS target is a Company or an Entity (`$$LABEL_B$$`); the OFFICER_OF target is a Company. |
| `cypher/load/MAYBE_SAME.cypher` | Entity to Company only. |
| `cypher/load/Meta.cypher` | The one `:Meta` row. |
| `cypher/tools/*.cypher` | Reserved for named query files. This version ships no catalogue. |

The only text substitution anywhere is `$$DEPTH$$` (an int from 1 to 8), `$$LABEL_A$$` and `$$LABEL_B$$` (`Company`, `Entity`
or `Person`). `store.fill_tokens` validates every supplied token even when the text does not use it, and refuses a text
that still holds `$$` after filling. `tests/test_no_substitution.py` scans `cypher/` for any other token.

## Directory build steps (`store.build_store`)

1. Read and validate the snapshot (hashes, ids, referential checks), and take the sha256 of `manifest.json` before and after the
   read (a manifest that changes meanwhile fails the build). Nothing is written if this fails.
2. Clean up after earlier killed builds (see "Leftovers of a killed build" below), then refuse an existing target unless
   `overwrite=True`.
3. Create a fresh temp directory next to the target (`.tmp-<name>-<pid>`) and open it for writing.
4. Run the `before_load` indexes, load nodes (Company, Entity, Person) in batches (default 1000, `UNWIND $rows`), load
   relationships (CONTROLS, MAYBE_SAME, OFFICER_OF; one template per source label), run the `after_load` indexes, write `:Meta`.
5. Close (this checkpoints the WAL into the store files), reopen **read-only** and compare counts by label and type with the
   manifest, and `:Meta.manifest_sha256` with the snapshot's. A mismatch fails the build.
6. Rename the temp directory to the target (an old store is moved aside first and restored if the rename fails).
7. On any error the temp directory is removed and an existing store is untouched. A Relate error during the load (for example a
   bad value type in a future snapshot) comes out as a `StoreError`, so `ubograph build-store` prints one line and exits 1.

`--overwrite` is two renames (old store aside, new store in), not one atomic swap. For a moment there is no store, and a
reader that opens then gets "no store". A reader that is already open keeps answering from the deleted copy on Linux.
**Close any process using the store before running `build-store --overwrite`.**

For a `.rl` target, the builder first runs the public-data checks, builds a temporary directory store, and uses
`relate clone --to-snapshot-format json` to write the bundle. It reopens the bundle to check the counts and source manifest before publication.

### Leftovers of a killed build

A build killed by the OOM killer or an outage leaves `.tmp-<name>-<pid>` next to the target. A kill between the two renames
leaves `.old-<name>-<pid>` and no target. Every `build_store` therefore starts with:

- `recover_store(out)`: if the target is missing and `.old-<name>-<pid>` folders of dead processes exist, the newest (by
  modification time) is renamed back to the target and the others are deleted. `Store.open` on a missing target names the
  leftover folder in its error. A build without `--overwrite` restores the store and then refuses, as the target exists.
- every `.tmp-<name>-*` and `.old-<name>-*` of a process that is not alive is removed (our own pid counts as dead; a live pid
  is a build in progress and is never touched; other stores' leftovers are never touched).

A folder whose number cannot be a pid (for example `.tmp-<name>-` plus 20 digits) is skipped: never deleted, never restored from.
Run one build per target per process at a time: our own pid counts as dead, so two builds of the same target in one process
(two threads) would delete each other's live `.tmp-` folder. Build from one side of a bind mount only, the host or the
container: pid checks work inside one pid namespace, and each side would see the other's live pids as dead.

`.gitignore` must list `/store/.old-*/` next to `/store/.tmp-*/` (an S0 file; requested in the S1d-fix report), or `git add store/`
would stage a leftover.

### Load order (the WASM loader must copy it)

S1f and S3 load the same snapshot "by the same templates" into WASM. Relationship order decides which rows survive a variable-length
query that hits `LIMIT $path_cap`, so the browser loader **must load relationships in the same order as Python**:

1. Nodes: Company, Entity, Person; each label in snapshot order (sorted by `id`). Batches of `batch` rows (default 1000) with
   `UNWIND $rows`; the batch size does not change the final order.
2. Relationship types in this order: `CONTROLS`, `MAYBE_SAME`, `OFFICER_OF`.
3. Inside one type the snapshot rows (sorted by `id`) are split into groups by the source label taken from the id prefix
   (`c:` Company, `e:` Entity, `p:` Person), **in the order each label first appears** in those id-sorted rows. `MAYBE_SAME` is one group
   (Entity to Company). Each group runs its own template (`$$LABEL_A$$` = the source label), rows in id order, in batches.
4. Then the `after_load` indexes, then `:Meta`. Vectors are built per batch (`names.tri_vec`) with the same `names.norm`.

`tri` is computed in Python at load time with `names.tri_vec(names.norm(name))` (128 floats). The snapshot never holds
vectors. A node with no name (an Entity without one) gets no `tri` and is in neither search index.

`:Meta` holds `id`, `snapshot_name`, `snapshot_kind`, `preset`, `manifest_sha256`, `format`, `built_at`, `relate_version`,
`officers_source`. No value comes from the environment, and the `:Meta` row and the build report go through
`config.assert_clean` before they are written. `built_at` is the build time, so two stores built from one snapshot differ
only in `:Meta.built_at`. Anything that must be identical across builds (the evidence digests) must not read it.

Measured on this machine (4 GB RAM, WSL2): tiny (45 nodes, 41 relationships) builds in about 0.1 s. A synthetic
snapshot of 45,000 nodes (32,000 Company, 5,000 Entity, 8,000 Person) and 26,500 relationships (invented, built in scratch, never
committed) builds in about 19 s. Expect about a minute for the 50k preset.

Memory: `tri` is built per batch, not per label. On that synthetic build the Python peak for the node rows is 5 MB (tracemalloc)
instead of 148 MB when a whole label was prepared first, and the process peak (max RSS) of the whole build is 520 MB instead of
596 MB. At 50k with officers (about 100k named nodes) the old way would have held about 400 MB of vectors at once.

## The `Store` class

```python
Store.open(path, read_only=True)          # native directory or .rl file
Store.from_snapshot_memory(snapshot_dir)  # tests: same loader, in memory, writable
store.query(name, params, tokens=None)    # loads a named file from cypher/tools/ when present; none ship; -> QueryRun(name, text, params, rows, elapsed_ms)
store.run_cypher(text, params=None, row_cap=200)   # any Cypher, at most row_cap rows, plain JSON-able values
store.meta()                              # the :Meta node as a dict
store.close()                             # idempotent; also a context manager
build_store(snapshot_dir, out_dir, batch=1000, overwrite=False) -> report
store_counts(store) -> {"nodes": {...}, "rels": {...}}
```

- **Thread rule.** A Relate connection is thread-affine (using it from another thread raises `ProgrammingError`). `Store`
  owns one worker thread that opens, uses and closes the connection. Every public call is marshalled to it, so any thread may
  call a `Store`, and calls are serialised. The submit to the worker happens under the store's lock, so a `close` from another
  thread can never run before work that was already accepted, and a call after `close` is a `StoreError("the store is closed")`
  (never a raw Relate or executor error). A call or `close` made from the worker thread itself would wait for itself forever, so
  it raises `StoreError`.
- **Read-only.** `Store.open` is read-only by default and refuses a missing store (it never creates one). A write on a
  read-only store fails inside Relate (`WriteOnReadOnlyAccessDatabase`). Tests pin every kind: CREATE, MERGE, SET, DELETE,
  REMOVE, DETACH DELETE, CREATE in a CALL, CREATE and DROP INDEX, full-text index, CREATE and DROP CONSTRAINT. They also pin that
  a read-only open, query, search, refused write and close changes no file of the store (size, mtime, sha256), so a committed
  `store/demo` stays clean in git. A source scan fails if `read_only=False` or `relate.connect(` appears in `src/` outside `store.py`.
  `run_cypher` does not parse statements. Python sends the text to Relate on the store's worker thread, and Relate rejects writes on a read-only handle.
- **Values.** Rows come back as plain data. A node is `{"labels", "properties"}`, a relationship `{"type", "properties"}`,
  a path `{"nodes", "relationships"}`, a vector a list of floats, a date an ISO string. Relate's internal ids are never exposed.
- **Writer elsewhere.** Opening for writing while another writer holds the store raises `StoreError` naming
  `<store>/.cypherlite.writer`. A read-only open beside a writer works.
- **Query names.** `^[a-z0-9_]+$` only, resolved inside `cypher/tools/`. Anything else is a `ValueError`.
- The loader looks for named query files under `cypher/tools/`, relative to the source tree (`cypher/` at the repo root). An editable install (`make setup`) works.
  A wheel install would not carry `cypher/`; nothing ships a wheel today (see the request in the S1d report).

## Files on disk and committing a store

After a clean close a store directory holds `manifest.json`, `nodes/*.parquet`, `relationships/*.parquet`,
`.cypherlite/schema/schema.cypher`, `.cypherlite.lock`, `.cypherlite.writer` (0 bytes) and `wal/` (an 8-byte empty log plus its
own lock and writer marker). The build leaves nothing else. Findings, checked by tests:

- A copied directory opens read-only. The copy still needs `.cypherlite.lock` and `wal/` (with its log file): without them
  Relate says "read-only open requires an existing database / WAL". The empty `.cypherlite.writer` marker may be left out.
- A read-only open never creates a store.
- `store/demo/` is committed once, near the release. Before that, list its files after a clean close (the build already
  closes first) and keep the lock file and the empty WAL in the commit.

## Relate 1.0.1 feature probe

`tests/test_relate_features.py` runs each construct below against the pinned Relate. **All of them work on 1.0.1. No
fallback is needed today.** The fallback column is what the design keeps in case a later patch breaks one (the probe test
then fails by name).

| Probe id | Construct | Verdict | Fallback if it ever breaks |
| --- | --- | --- | --- |
| `pattern_comprehension` | `[(x)-[:CONTROLS]->(top) \| x.id]` in `RETURN` (an engine probe only; the app's ownership query checks the top of each path with `NOT EXISTS`) | works | second query for the parents of each distinct top id |
| `exists_subquery` | `EXISTS { MATCH ... WHERE ... } = $flag`, `<> $flag`, bare `EXISTS {}`, with `NOT x:Person` and `o.nominee` inside | works | pre-query for the id set, then `IN` |
| `count_subquery` | `COUNT { (x)-[:CONTROLS]->(c) }` in `RETURN` | works | `OPTIONAL MATCH` plus `count(x)` |
| `named_multilabel_fulltext` | `CREATE FULLTEXT INDEX ... FOR (n:Named)` covers Company and Entity nodes (labels `[Company, Named]`) | works | one index per label, two SEARCH arms |
| `named_multilabel_vector` | `CREATE VECTOR INDEX ... FOR (n:Named) ON (n.tri)` covers both labels; a node with no `tri` is absent | works | one index per label, two SEARCH arms |
| `vector_in_unwind` | `vector(r.tri, 128, FLOAT32)` inside `UNWIND $rows ... CREATE` | works | second pass `MATCH ... SET n.tri = vector($v, 128, FLOAT32)` |
| `vector_null_guard` | `vector(null, 3, FLOAT32)` is null; `CASE WHEN r.tri IS NULL THEN null ELSE vector(...) END` stores no property | works | two loader templates (named and unnamed) |
| `varlen_limit` | `MATCH p = (a)-[:CONTROLS*1..N]->(b) WITH p LIMIT k` | works | cap rows in Python |
| `varlen_repeated_nodes` | variable-length paths repeat nodes (`c:2 -> c:1 -> c:2`) but never repeat a relationship id | works | none needed: confirms the design path rule (shaping drops rows with a repeated node id) |
| `limit_param` | `LIMIT $k` in `RETURN`, in `WITH p LIMIT $k` and inside `CALL (n) { ... WITH DISTINCT m LIMIT $k ... }` (every tool cap) | works | a literal `LIMIT` per tool file, or cap in Python |
| `cycle_same_var` | `(a)-[:CONTROLS*1..N]->(a)` returns the loops through `a`, including a figure of eight with a repeated inner node | works | match `(a)-[*1..N]->(b)` and keep rows where the last id equals the first, in Python |
| `null_order_last` | `ORDER BY d` (ascending) sorts null last (officers_of `appointed_on`); descending puts null first | works | `ORDER BY d IS NULL, d` |
| `shortest_path_literal_bound` | `shortestPath((a)-[:CONTROLS*..6]-(b))` with a literal bound | works | none needed (the bound cannot be a parameter, which is why `$$DEPTH$$` exists) |
| `readonly_two_processes` | two OS processes hold `relate.connect(dir, read_only=True)` on one **built** store (both search indexes) at once, proven by a file handshake (each waits for the other, and a missing partner fails with exit 3), and each runs a full-text and a vector SEARCH while both are open | works | none needed for a directory store |
| `readonly_beside_writer` | read-only open while a writer is open; a second writer gets "storage locked ... .cypherlite.writer" | works | none needed |
| `null_or_list_params` | `($ids IS NULL OR c.id IN $ids)` with a null, a list and an empty list; also inside `any(s IN c.sic WHERE s IN $sic)` | works | build the WHERE from present fields only (one file per shape) |
| `in_list_60k` | `c.id IN $ids` with a 60,000-item list parameter | works | chunk the list |
| `call_correlated` | `CALL (n) { MATCH (n)-[:CONTROLS*1..3]->(m) WITH DISTINCT m LIMIT 5 RETURN count(m) AS reach }` per row | works | one small query per candidate, up to 500 candidates |
| `starts_with_in_any` | `any(s IN c.sic WHERE any(p IN $sic WHERE s STARTS WITH p))` | works | expand the SIC prefixes in Python |
| `directory_store_files` | a copied store opens read-only if `.cypherlite.lock` and `wal/` are kept; the `.cypherlite.writer` marker may go; a read-only open creates nothing | works | none needed |
| `thread_affinity` | a connection used from another thread raises `ProgrammingError` | works (as a constraint) | `Store` worker thread |

Other Relate 1.0.1 behaviour seen while building this, useful to the next builders:

- **Vector SEARCH score is `(1 + cosine) / 2`**, so an orthogonal vector scores 0.5 and an identical one 1.0. Full-text scores are
  BM25 (small numbers, about 0.3 for a single-term hit). Do not mix the raw scores. The snapshot build runs full-text search and vector similarity as separate queries and does not fuse them.
- Full-text matching is case-insensitive and does not fold accents. `ALDER HOLDINGS LIMITED` is found by `alder`.
- `SEARCH` needs a `LIMIT`. Both indexes are built after the data is loaded and persist in the directory store.
- A `null` map value in `CREATE (:X {a: null})` stores no property; reading it back gives `null`.
- Rows come back as `Record` objects (`dict(row)` works); `cursor.fetchmany(n)` caps without reading the rest.
