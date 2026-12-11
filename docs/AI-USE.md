# Relate capabilities, third-party tools and AI tools used

This text is written to be pasted unchanged on the Devpost page. Versions come from `pyproject.toml`, `web/package.json` and `web/THIRD-PARTY.md`.

How it was built: in a private repository from 14 Nov 2026, then published here as one snapshot. AI agents co-wrote most of the code, under review gates.

## Relate capabilities used

- Relate 1.0.1 as the database in three places: the Python package `relate-db==1.0.1` (store build, CLI), the `relate` CLI (`clone` writes the `.rl` file, `push` can copy the demo graph to Neo4j Aura) and `@relate/relate-wasm` 1.0.1 (the store that runs in the visitor's browser tab).
- Storage: a single `.rl` file (`web/public/data/demo/relate-demo.rl`) and directory stores, with read-only opens beside a writer.
- Cypher: variable-length paths with a row cap, `shortestPath`, `EXISTS` and `COUNT` subqueries, pattern comprehensions and correlated `CALL`. Every construct is probed by `tests/test_relate_features.py` and listed in `docs/STORE.md`.
- Indexes: id and company-number indexes, a full-text index on name and a 128-dimension cosine vector index on a name trigram vector (`cypher/schema.cypher`).
- Where it runs: Trace queries, the worked ownership example and the eight whole-graph tools run on Relate. The page shows the query that ran.

## Third-party tools

- Python: `anthropic` 2.8.0 (the live Ask door only), `mcp` 2.3.0 (declared in `pyproject.toml`, not used by any code yet; the MCP server is planned), `networkx` 3.7, `pydantic` 2.14.3; `pytest` and `jsonschema` for tests.
- Web runtime: Preact 11.2.0, Sigma 4.0.6, Graphology 0.26.0, d3-force 3.0.1, force-graph 1.52.1.
- Web build and test: Vite 7.3.8, Vitest 5.1.0, TypeScript 7.0.2, Playwright core 1.64.1.
- Door Worker: a Cloudflare Worker that holds the AI key and a spend cap. `docs/DEPLOY-WORKER.md` records it as built but not deployed, and the checked-in configuration keeps it closed (`LIVE = "off"`). It opens only between two set dates (`LIVE_FROM` and `LIVE_UNTIL`, both days counted, UTC), and a daily spend cap and a limit of 50 questions per visitor per day apply. The key is a Worker secret, never in the repo or the browser. `wrangler` is a deploy tool only and is never part of the site (`docs/DEPLOY-WORKER.md`).
- Fonts: Figtree, Bricolage Grotesque, JetBrains Mono and Courier Prime, all under the SIL Open Font Licence 1.1.
- Licences and exact versions: `web/THIRD-PARTY.md`.

## AI tools used

Two kinds of AI are involved. They are kept apart on purpose.

**In the product (optional).** The live Ask door uses Anthropic with model `claude-haiku-5-5`. The public site has no AI and no key slot: it shows the worked examples only. To use the AI, clone the repo and add your own key (see "Keys" in the README), either in the page on a clone with no door or through the local door. The checked-in configuration keeps the Worker closed, and `docs/DEPLOY-WORKER.md` records it as built but not deployed. With no key, the recorded replay in the repo still works. A live answer is shown only if a tool completed a Relate query for it, and the page shows that query.

**In the build.** The author directs a factory of AI agents and judges what comes back. The agents have roles: an architect who writes the design note, builders who work test first in their own git worktrees, reviewers in a fresh context, QA and security checks. Claude Code and the Codex CLI are the tools that run them. The author's work is the briefs, the gates and the decisions. The gates are the tests, the secret scan, the fresh-clone check and a second review by a different model.

Models used: Claude Opus 5.5, Claude Sonnet 5.5, Claude Haiku 5.5, Claude Fable 5.2 and Codex.

Significant parts of the code, tests and documents were written by these agents. The author reviewed the results and owns every line.
