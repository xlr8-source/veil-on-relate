# Verify VEIL from the terminal

VEIL helps people investigating company ownership trace who controls a company through other companies. The demo uses invented companies, people and holdings. Its worked example follows control paths into Brindle Property Ltd up to eight layers deep and returns the node and relationship IDs along each path.

## Run from a source archive

Unpack the source archive and change into the directory containing `Makefile`. Put Make, Python 3.11 or newer (`python3`), and the Relate 1.0.1 CLI (`relate`) on your PATH. The archive includes the database and the verification tests use the Python standard library. These three commands work offline.

```sh
RELATE_TELEMETRY=off relate --version
RELATE_TELEMETRY=off relate info --database web/public/data/demo/relate-demo.rl --json
make verify
```

The last command checks the store's source manifest and tests the verifier. It then executes the worked example read-only, prints the exact Cypher, its parameter, the returned rows and Relate's statement time in milliseconds. Expect one two-link path and one direct path. A failed check exits nonzero.

## Three queries to try

From the same directory, count companies, count relationships by type, and inspect the direct controllers of the example company. The third query shows the last link in each of the two paths.

```sh
export RELATE_TELEMETRY=off
db=web/public/data/demo/relate-demo.rl
relate query --database "$db" --read-only --jsonl 'MATCH (c:Company) RETURN count(c) AS companies'
relate query --database "$db" --read-only --jsonl 'MATCH ()-[r]->() RETURN type(r) AS kind, count(*) AS links ORDER BY kind'
relate query --database "$db" --read-only --jsonl --param id=c:ZZ030010 'MATCH (owner)-[r:CONTROLS]->(:Company {id: $id}) RETURN owner.id AS controller, r.id AS link ORDER BY link'
```

## Where Relate runs

- The Python store opens the native database and executes Cypher. [Store implementation](src/ubograph/store.py)
- Explore selects the worked example and sends its ownership template to the in-tab Relate runtime. [Example inputs](web/src/pages/explore/demoExample.ts) · [Tab execution](web/src/pages/explore/runExample.ts) · [Cypher templates](contracts/relate_templates.json)
- The terminal verifier reads the rendered Cypher and bindings from the example's query card and submits them to the Relate CLI on the committed database. [Query card](web/src/fixtures/demo-owners.json) · [Verifier](tools/verify.py)

## Run live Ask with your own key

Use this when the user asks you to run VEIL's live Ask (the AI) on their machine. The public site has no AI and no key slot; live Ask only runs from a clone, with the user's own Anthropic key. Run from the directory containing `Makefile`.

Key handling: take the key from the user's environment (`ANTHROPIC_API_KEY`). If it is not set, ask the user to set it in their shell. Never print, echo, log or commit the key, never write it to a file, and never put it on a command line you show back. `make check-secrets` checks the tree for key material.

1. Install the web dependencies once (Node.js 22.12 or newer, network needed).

```sh
npm --prefix web ci
```

2. Start the local door in one shell. It reads the key from the environment. Leave it running.

```sh
make ai-dev
```

If the user's key is not already exported, they run `ANTHROPIC_API_KEY=... make ai-dev` themselves.

3. In a second shell, start the page and open the address Vite prints. Ask now answers live.

```sh
VITE_AGENT_URL=http://127.0.0.1:8787 npm --prefix web run dev -- --host 127.0.0.1
```
