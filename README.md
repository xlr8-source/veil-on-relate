# VEIL

Who is really behind this company? VEIL follows ownership chains to the people at the end of them. Load your own Relate file and Explore, Trace and Insights run on it in your browser tab, with nothing leaving your machine. An invented demo world ships with it so you can try it straight away.

powered by Relate

Site: https://veil-on-relate.pages.dev (no key needed; live Ask = run locally with your own key)

Every company, person and holding in the demo is invented. The world is built to mirror patterns found in public ownership registers: long chains, loops, offshore holders, nominee officers and formation agents. Any likeness to a real company or person is chance.

Built for public ownership registers such as the UK's persons with significant control register. The demo data is invented only to follow the contest rules, which ban other people's personal data without their permission (Section 11). You can use your real data: press "Upload your .rl file" on Explore or Insights and load your own Relate file, for example one built from a real register. It connects to no register itself: see [Why the data is invented](#why-the-data-is-invented).

What is in: see CHANGELOG.md.

## Use case

Someone has to find out who really controls a company: a compliance analyst, a journalist, a curious reader. The answer can run through several links: holding companies, foreign entities and nominee officers, and sometimes it loops back on itself.

Explore lets you open a Trace report on any company, in the demo graph or in your own file. When the tab store is ready, Relate runs the report's queries in your browser. VEIL draws the resulting chains and shows each query. Ask plays worked examples with no key. For live answers, run Ask locally with your own AI key or paste the key in the page (see Keys). Read the invented-data notice first: nothing here is a statement about a real company or person.

## For judges: where to find each criterion

| Criterion (weight) | What VEIL does | Where to see it |
| --- | --- | --- |
| Relate and connected context (30) | One Relate file holds the whole product: 800 nodes and 726 links. Queries follow owner chains up to eight layers deep. Relate runs as the CLI, as the Python package and as WebAssembly in the browser tab. | [How it uses Relate](#how-it-uses-relate), [Relate features used](#relate-features-used), [docs/STORE.md](docs/STORE.md) |
| Functionality (25) | Ask, Explore, Trace and Insights run on the invented world. `make verify` runs the worked example on the committed `.rl` file with the Relate CLI and prints two paths with the exact Cypher. Ask plays 11 recorded answers with no key. | [Features](#features), [Setup and run](#setup-and-run), [AGENTS.md](AGENTS.md) |
| Usefulness (20) | Answers "who really controls this company?" for analysts, journalists and investigators. You can load your own Relate file. Explore, Trace and Insights run on it, in your tab. The demo is invented only to follow the contest's privacy rule. | [Your own data](#your-own-data), [Why the data is invented](#why-the-data-is-invented) |
| Docs and reproducibility (15) | A fresh clone builds and runs with no Docker and no account. Each Relate feature links to the line that uses it. The tests run offline. | [Setup and run](#setup-and-run), [Relate features used](#relate-features-used), [docs/DATA.md](docs/DATA.md) |
| Creativity (10) | Ownership shown as a graph you can ask questions of: the answer lights up the chain, with its query under it. Any Relate file can be investigated the same way. | [Features](#features), [Your own data](#your-own-data) |

## Why the data is invented

VEIL is about who owns and runs companies, so a real ownership register is full of real people's names and personal data. The contest rules say, in Section 11 (Privacy) at https://relate.devpost.com/rules: "Do not include personal data of other people in your submission without their permission." We could not get that permission from the many people on any such register, so VEIL ships an invented world, only to follow that rule and stay eligible. Every company, person and holding is made up, built to mirror what real registers show (chains, loops, offshore holders, nominee officers and formation agents; see [docs/DATA.md](docs/DATA.md)).

The invented world is the demo. VEIL itself is a workbench for your own files. Load any Relate file, or the pack that `make pack` writes, and Explore, Trace and Insights run on it in your browser tab. Nothing leaves your machine. Ask on your own file needs your own AI key and sends query results to the AI provider you choose. See [Your own data](#your-own-data).

## Features

Every feature below is in the code. Items marked **local only** need the live Ask door on your own machine with your own AI key. The public site shows everything else with no key.

### Home

- **Ask box**: type a question and press Enter. Explore opens on it. A question like "Who controls Brindle Property Ltd?" opens the Trace report for that company with no key.
- **Live hero graph**: an ownership graph on the first screen that you can drag. A still picture holds its place until it loads.
- **Five-step example with Replay**: the question, the Cypher query, the engine, the ownership chain and the answer card, played one after the other. Replay plays them again.
- **Worked example run live**: the Brindle Property Ltd example runs on Relate in your browser tab once the tab store is ready.

### Explore: the graph

- **Ask and Trace tabs**: Ask is the chat. Trace is the ownership report. One switch moves between them.
- **Pan, zoom and drag**: drag the background to pan, use the wheel or the zoom buttons to zoom, drag a node to pull its neighbours with it, and use Fit to put the whole graph back in view.
- **Hover and pin**: hover a node for its name and kind. Click it to pin a detail card, such as a company's number and its controllers.
- **Legend and key**: a legend names the circles. The key explains control links, officer links and the lit chain.
- **Focus and Full**: Focus shows the neighbourhood of the company you asked about. Full shows the whole 800-node demo. A count says how many nodes and links are shown.
- **List view**: a browser with no WebGL 2 gets the graph as a paged list instead.
- **About this data**: the "?" button shows the counts of the loaded data and says nothing leaves your machine.
- **Resizable panel**: hide or show the side panel, or drag its edge to resize it. On a phone it is a bottom sheet you can open, make taller or shorter, and close.
- **Dark theme and menu**: a switch for dark theme, a link to the GitHub repository and a menu button on small screens.

### Explore: Ask

- **Recorded answers**: 11 real answers recorded from a live AI run, each played back with no key. Each says it is a recording.
- **Try asking**: five worked questions as chips, including one the data refuses on purpose. The chips fold to one row after the first answer, with More and Fewer.
- **Answer cards**: each answer can show an owner chain drawn on the graph, a mini graph, a sortable table (click a row to find it on the graph) or a band chart of share and vote bands. Hover a hop to light it on the graph. Click it to zoom to it.
- **Cypher under the card**: every data answer shows the query behind it, with a copy button.
- **Typed questions** (**local only**): ask in plain words. The AI reads the graph through fixed tools, and the Cypher it uses is checked as read-only before it runs.
- **Voice input** (**local only**): press the mic and say the question. It appears only where your browser has a speech engine. A popover asks first, because the browser sends the audio to its speech provider.
- **Add your AI key** (**local only**): on a local build, paste an Anthropic key in the page. It stays in that tab, goes only to Anthropic, and Forget key removes it.
- **Live Ask door** (**local only**): `ANTHROPIC_API_KEY=your-key make ai-dev` starts the local door. See Keys.

![Ask: "Are there ownership loops anywhere?" The three loops are listed and lit on the graph](docs/devpost/10-ask-ownership-loops.png)

![Ask: "Who holds the most companies?" The top holders are ranked and shown on the graph](docs/devpost/11-ask-most-companies.png)

![Ask: a chart of companies held from outside the UK, by country, on the full graph](docs/devpost/12-ask-chart-outside-uk.png)

![Ask: a chart of companies by filed status, as shares, on the full graph](docs/devpost/13-ask-chart-filed-status.png)

### Explore: Trace

- **Search**: find a company, person or holding by name or number.
- **Examples**: open a sample report for a company, a person, a holding, an officer or a formation agent.
- **Browse companies**: list every company and sort by name, number, sector, status, country, newest, oldest, most flags, most owners or longest chain.
- **Report sections**: a company report has 13 sections, including facts, direct holders, owner chains, officers, loops, owners outside the UK, group, sister companies, shared officers, a link to another company, similar names and signals. Person, holding, officer and formation agent reports have their own sections.
- **Layers**: choose how many layers up the owner chain to follow, up to eight.
- **Hover lights the chain**: hover a section and its nodes and links light up on the graph. Show on graph keeps the highlight.
- **Jump to section**: a menu that scrolls to any section of the report.
- **Cypher per section**: each section can show the query it ran, a Copy Cypher button and, on a live run, how long Relate took.
- **Back**: step back to the view you had before.
- **30-second Trace link**: `#/explore?mode=relate&subject=c%3AZZ030010` opens the Trace report for Brindle Property Ltd straight away. Put it after `https://veil-on-relate.pages.dev/`.

### Cases

- **Save case**: name the current view and keep it in this browser. It keeps the size step, the pinned card, the report subject and the worked example. The chat is kept only in your saved list, never in the address.
- **Saved cases**: a list of your cases. Open one to bring the view back, or remove it.
- **New case**: clear the chat and the report and start again. Undo brings the chat back.
- **Case address**: a case is one short address with `case=` in it. It opens from a bookmark with no account and no server.
- **Unsaved case bar**: if you reload with an unsaved case, a bar offers Restore, Save as case or Discard.

### Insights

- **Headline figures**: flagged companies, ownership loops, offshore control, companies with no recorded controller, crowded addresses and phoenix-style groups.
- **Jump bar**: go straight to any section of the page.
- **Dataset strip**: company status, incorporations by year, sector mix and control share bands.
- **Flag tiles**: six patterns, which are loops, long chains, offshore control, crowded addresses, phoenix-style groups and dormant or micro holdings. Each tile has its own chart and a Show in list button that filters the ranked list.
- **World map**: the offshore tile draws a map with one dot per jurisdiction, sized by the companies it reaches, with flows into the UK.
- **People**: five cards on control through layers, nominee officers, deepest hidden owners, people living outside their nationality's country and the nationality mix behind flagged companies. It shows only while Relate runs in your tab.
- **Ranked list**: every company, ordered by how many of the nine flags it carries. Filter it by flag. It is a count, not a risk score.
- **Company pane**: the selected company with its mini ownership graph, why each flag is on, Open in Explore and Copy name.
- **Relate query**: each card has a toggle that shows its read-only Cypher and how long Relate took.
- **Chart tooltips**: hover or use the arrow keys on a chart to read each part. Esc hides the tooltip.
- **Recorded rows**: if Relate cannot start in your tab, the page shows the recorded Relate rows of the demo, labelled as recorded, and offers Start Relate in this tab.

### Your own data

- **Upload your .rl file (use your real data)**: on Explore or Insights, open a Relate file saved in JSON format, or the `.jsonl.gz` pack that `make pack` writes. It is read in your tab and nothing leaves your machine. Trace and Insights then run on your file.
- **Plain refusals**: a file that is too big, damaged, not a Relate file or saved as Parquet is refused in plain words. For Parquet it shows the `relate clone` line to copy.
- **Second sample file**: the `samples` folder holds another invented world with 1,000 nodes. Upload it to try the button. See Setup and run for its name and how it is rebuilt.
- **Back to the demo**: return to the demo, then go Back to your file without uploading it again.
- **Ask on your file** (**local only**): with a key, Ask questions about the file. The page says that query results go to the AI provider you chose.
- **Schema tables**: the About page lists the labels, properties and link types your file needs, and gives a starter file.

### Pages and downloads

- **How it works**: where Relate runs, figures from the demo file, commands you can copy and a Trace walkthrough.
- **About**: the invented-data notice, the patterns the world mirrors and how it was built.
- **Downloads**: the footer links the single-file `.rl` database and a ZIP of the fictional data.
- **Report privately**: the footer links a private way to report a name that matches a real company or person.

### Terminal and tools

- **`make verify`**: runs the worked ownership example on the Relate CLI, read-only, and prints the Cypher, the rows and Relate's time.
- **`make insights-check`** and **`make parity-gate`**: check that the Relate CLI, the tab store and the recorded rows agree.
- **`make fresh-clone-check`**: builds a fresh copy and checks every page and demo question in a headless browser.
- **`make pack DB=your-file.rl`**: checks a Relate file and writes one pack file.
- **`make aura-push`**: builds a fresh bundle and runs Relate's push command as a dry run unless `PUSH=1`.
- **`ubograph` commands**: `build-store`, `stats`, `web-analytics`, `setup` and `verify-public` work. The agent, replay, eval, golden and MCP commands are stubs.

### Accessibility and the rest

- **Accessibility**: WCAG 2.2 AA colour contrast in light and dark, a visible focus ring, keyboard control of charts and menus, forced colours and more-contrast support, and reduced motion. See `docs/ACCESSIBILITY.md`.
- **Invented data only**: every company, person and holding is invented. A protected person shows a protected label, and the data holds no dates of birth.

## How it uses Relate

**Mode:** single file `.rl`. The shipped store is `web/public/data/demo/relate-demo.rl` (876,544 bytes, 0.84 MiB). A directory store is the second mode: `ubograph build-store snapshots/tiny store/tiny` builds one, and the demo `.rl` is built through a temporary directory store. In the browser, Relate WASM (`@relate/relate-wasm` 1.0.1) builds its own store from a pack exported from the same snapshot. It can reopen a cached copy read-only or use memory for ordinary fixed reads.

**Why this mode:** one file is one download. A judge opens it with `relate --database web/public/data/demo/relate-demo.rl --read-only` and needs no build step. A directory store lets several read-only processes (VEIL’s Python CLI and the Relate CLI) open the same data at once. The tab keeps its own store so the site needs no server to run Trace queries. Details: [docs/STORE.md](docs/STORE.md).

**What the graph models:**

| Node | Count | What it is |
| --- | --- | --- |
| `Company` | 488 | An invented company with a number. |
| `Entity` | 69 | An invented holder that is not a company on the register (for example a foreign company). |
| `Person` | 243 | An invented person, shown as a first name and an initial. A protected person uses a protected label instead. |

| Link | Count | What it is |
| --- | --- | --- |
| `CONTROLS` | 491 | Holder to company or entity, with share and vote bands and a strength from 0 to 3. |
| `OFFICER_OF` | 218 | Officer to company, with role, nominee flag and an optional appointment date. |
| `MAYBE_SAME` | 17 | Entity to company, matched by name trigrams or by company number. |

See [docs/STORE.md](docs/STORE.md) for the tested Relate constructs and [docs/AI-USE.md](docs/AI-USE.md) for the tools disclosure.

## Relate features used

These uses cover the app, the downloadable demo, and the build and verification tools. The demo data is fictional.

| Feature | Where VEIL uses it | Proof |
| --- | --- | --- |
| Relate WebAssembly in a browser worker | Explore can run Trace and graph queries in the browser tab. | `web/src/core/relate/client.ts:42`, `web/src/core/relate/exec.ts:55` |
| Bounded ownership paths | Explore Trace returns the node and relationship IDs along each path. | `contracts/relate_templates.json:16`, `web/src/pages/explore/runExample.ts:17` |
| Shortest paths with a tie-break | Explore Trace uses `ALL SHORTEST` and sorts ties by relationship IDs. | `contracts/relate_templates.json:32` |
| Ownership loops | Explore Trace and Ask’s ownership-loop tool look for paths that return to the starting company. | `contracts/relate_templates.json:47`, `web/src/relate/wholeTab.ts:79` |
| Jurisdiction filters | Explore Trace finds control paths from overseas entities for the outside-UK question. | `contracts/relate_templates.json:62` |
| Company-only paths and hop counts | Explore Trace follows company links to find group members and their minimum hop counts within eight links. | `contracts/relate_templates.json:77`, `web/src/relate/tabEngine.ts:168` |
| `NOT EXISTS` checks | For paths below the depth cap, Trace checks for a controller outside the path at its top. The snapshot build uses a separate check for companies with no controller. | `contracts/relate_templates.json:16`, `contracts/relate_analytics.json:60` |
| One-hop neighbour queries | Explore Focus reads neighbours. Ask can query incoming and outgoing links separately. | `web/src/graph/relatePlan.ts:63`, `web/src/relate/wholeTab.ts:120`, `web/src/relate/wholeTab.ts:121` |
| Node and relationship reads | Explore can read the node, control-link and officer-link projections from the tab store. | `web/src/graph/tabData.ts:31`, `web/src/graph/tabData.ts:32` |
| Counts and rankings | Explore counts nodes by label and links by type. The fixed Ask tools use separate node and link counts and can rank holders. | `web/src/pages/explore/useStoreCounts.ts:29`, `web/src/pages/explore/useStoreCounts.ts:30`, `web/src/core/relate/exec.ts:123`, `web/src/core/relate/exec.ts:124`, `web/src/core/relate/exec.ts:136` |
| Name and company number lookup | The Explore company picker uses a substring match. | `web/src/core/relate/exec.ts:131`, `web/src/relate/tabEngine.ts:107` |
| Fixed queries and typed parameters | Trace, the graph and Ask’s fixed tools can send known queries with validated parameters to the tab worker. | `web/src/core/relate/fixed.ts:164`, `web/src/core/relate/worker.ts:192` |
| Parsed read-only Cypher | Optional live Ask validates generated Cypher before it can run on a read-only browser store. | `web/src/relate/tabEngine.ts:134`, `web/src/core/relate/worker.ts:182`, `web/src/core/relate/worker.ts:183` |
| Completed reads for live answers | Optional live Ask requires a completed Relate read from its tools before accepting a data answer. | `web/src/agent/tools.ts:175`, `web/src/agent/loop.ts:127` |
| Query scheduling and timeouts | The browser worker chooses queued user queries before queued background work and can restart after a timeout. | `web/src/core/relate/client.ts:174`, `web/src/core/relate/client.ts:185` |
| Browser startup and dataset checks | Explore can start Relate for the worked example and checks the dataset and snapshot manifest before querying. | `web/src/pages/explore/runExample.ts:11`, `web/src/pages/explore/runExample.ts:14` |
| Downloadable `.rl` database | The site footer links to the single-file demo database. | `web/src/pages/shared/footer.tsx:22` |
| Read-only CLI queries and engine timing | The offline verifier runs the worked example with bound parameters and prints its rows and Relate's elapsed time. | `make verify`, `tools/verify.py:16`, `tools/verify.py:18`, `tools/verify.py:32`, `tools/verify.py:34` |
| Embedded native Relate | The Python store binds query parameters. File-backed readers open read-only by default. | `src/ubograph/store.py:152`, `src/ubograph/store.py:170`, `src/ubograph/store.py:202` |
| Store checkpoint and bundle clone | The builder checkpoints the temporary directory store before cloning a single-file bundle with the JSON snapshot format. | `src/ubograph/store.py:453`, `src/ubograph/store.py:514` |
| Batch loading and typed relationships | Native and browser loaders use `UNWIND` to load control links in batches. | `cypher/load/CONTROLS.cypher:2`, `src/ubograph/store.py:314`, `web/src/core/relate/loader.ts:322` |
| Property indexes and unique IDs | The build creates ID and company number indexes. It adds ID uniqueness constraints before cloning the downloadable bundle. | `cypher/schema.cypher:6`, `cypher/schema.cypher:9`, `src/ubograph/store.py:512` |
| Full-text search with scores | The snapshot build records a name search across companies and entities under the shared `Named` label. | `cypher/schema.cypher:13`, `cypher/load/Company.cypher:5`, `cypher/load/Entity.cypher:3`, `contracts/relate_analytics.json:94`, `src/ubograph/analytics.py:854` |
| Cosine vector search with scores | The snapshot build compares 128-value name vectors in a separate query and records its result count and time. | `cypher/load/Company.cypher:9`, `cypher/schema.cypher:14`, `contracts/relate_analytics.json:180`, `src/ubograph/analytics.py:879` |
| Native in-memory analytics | The snapshot build loads the data into a writable in-memory store and records query result counts and timings. | `src/ubograph/analytics.py:778`, `src/ubograph/analytics.py:793`, `src/ubograph/analytics.py:797` |
| Source manifest and checked browser pack | The build reads the manifest from the native store. The browser checks the pack’s raw hash before building from it. The pack leaves out some fields, including company district and control-link notification date. | `web/scripts/demo-store.mjs:24`, `web/scripts/build-tab-store.mjs:53`, `web/src/core/relate/loader.ts:226`, `web/src/core/relate/worker.ts:139` |
| Read-only browser cache and memory fallback | The browser can reopen a cached store read-only or use memory for ordinary fixed reads. | `web/src/core/relate/cache.ts:118`, `web/src/core/relate/cache.ts:97`, `web/src/core/relate/worker.ts:157` |
| Read-only fixed Insights queries | The internal Insights query layer runs its fixed queries only on a read-only tab store. | `web/src/core/relate/exec.ts:151`, `web/src/insights/run.ts:34`, `web/src/insights/run.ts:35` |
| Recorded Insights rows and parity checks | The recording command writes query hashes and rows. The parity command compares the recording with CLI and browser engine results. | `web/scripts/record-insights.mjs:44`, `web/e2e/insights-check.mjs:23`, [Verify Insights](#verify-insights) |
| Optional Aura export target | `make aura-push` builds a fresh bundle and calls Relate's push command in dry-run mode by default. | `Makefile:38`, `Makefile:42`, `Makefile:43` |

## Setup and run

From the repository root, `make verify` runs the offline verification tests and prints the worked ownership query, its rows and Relate's elapsed time. It needs Make, Python 3.11+ and the Relate 1.0.1 CLI. See [AGENTS.md](AGENTS.md) for archive setup and three queries to try.

Your own data: `make pack DB=your-file.rl` reads a Relate file read-only with the Relate CLI, checks its schema in plain words, and writes one pack file to `data/packs/` (the name is printed). It needs Make, node and the Relate CLI, and sends nothing anywhere. Then press "Upload your .rl file" on Explore or Insights and pick that pack file: the page reads it in your tab, shows it on both pages, and "Back to the demo" returns.

A second invented file, `samples/second-demo.rl`, is another world with richer data (1,000 nodes against the demo's 800, with register fields and planted multi-flag companies): press "Upload your .rl file" on Explore or Insights and pick it, no pack needed. `make second-demo` rebuilds it from a fixed seed.

**Docker:** this entry has no Dockerfile and no compose file. Use the path below. It needs no Docker.

**No Docker:** run the site on your own machine. No key, no account and no sign-up. You need Node.js 22.12 or newer, with npm. From the repo root:

<!-- fresh-clone:start -->
```
cd web
npm ci
npm run build:site
node e2e/serve.mjs dist-site 4983
```
<!-- fresh-clone:end -->

Then open http://127.0.0.1:4983/ in your browser. Stop the server with Ctrl+C.
This setup uses the committed demo data and the worked Ask examples. When the tab store is ready, Relate runs Trace queries and the worked
ownership example in your browser. If the tab store is unavailable, Explore shows saved Relate results for the worked ownership example.
The label says the tab is unavailable. `make fresh-clone-check` runs these steps on a fresh copy and checks every page and demo question.

For more detail, run these commands from the repository root. The first two use the Relate CLI.

```sh
RELATE_TELEMETRY=off relate --version
RELATE_TELEMETRY=off relate info --database web/public/data/demo/relate-demo.rl --json
make parity-gate
make fresh-clone-check
```

The parity check compares the demo answers with the shipped database. The fresh-copy check needs Chromium.

The Python side (tests, the store, the command line tool) is separate and needs Python 3.11 or newer:

```
make setup            # python venv in .venv, installs the package and the test tools (downloads packages)
make test             # offline: no internet, no key
./setup               # optional: configure an AI provider key
```

### Verify Insights

Use Make, Node.js 22.12 or newer with npm, and the Relate 1.0.1 CLI on your PATH. From the directory containing `Makefile`, install the web dependencies and run the check.

```sh
npm --prefix web ci
make insights-check
```

The install downloads packages. The check compares the Relate CLI, the tab store and the recorded Insights rows. When all checks match, the last line is `insights-check: PASS`. Without the web dependencies it stops at once with a message that names the install step, and exits nonzero.

## Where the data lives

The persistent store is the single file `web/public/data/demo/relate-demo.rl`, in the repo. Open it with `relate --database web/public/data/demo/relate-demo.rl --read-only`
or `ubograph stats` from the repository root. The source rows are in `snapshots/demo/` (and `snapshots/tiny/`, the small test world). The tab store is
`web/public/data/demo/tab-store.json` with the pack named in that descriptor, exported from the same snapshot. The pack omits some fields.

To regenerate it, run `ubograph build-store snapshots/demo web/public/data/demo/relate-demo.rl --overwrite`
with the Relate CLI on your PATH, then `npm --prefix web run build:data`, `make tab-store` and `node web/scripts/build-demo-example.mjs`.

Local working data lives outside the repo in `$UBOGRAPH_DATA_DIR` (default `~/relate-data`). The committed demo snapshot and stores
come from the invented world.

## Get the data

Use **Download the fictional data** in the site footer for the redacted Relate directory store, CSV and JSONL, with checksums and licence. From the extracted archive, run `relate --database store --read-only`. To rebuild the archive from the demo snapshot, run `make download` with the local Python environment set up. The original `relate-demo.rl` demo bundle is also available from the footer.

## Before and during the contest

Built during the contest. The idea, the name VEIL and the ownership know-how come from the author's earlier VEIL project. No code or data from it is in this repository. The full statement is [docs/DISCLOSURE.md](docs/DISCLOSURE.md).

| | From the earlier VEIL project | Built during the contest |
| --- | --- | --- |
| What | The idea, the name VEIL and the ownership know-how. The earlier project was a UK company-ownership graph on another database. | Everything in this repository: the Relate store build, the data contracts, the invented demo world, the Relate WASM tab engine, the web app, the agent and its checks, the tests and gates. |
| Code | None in this repository. | All of it. This repository holds no fetch or ingest code. |
| Data | None in this repository. | Invented data only: the demo world and every snapshot. |

## Keys

The demo above needs no API key. To ask your own questions, run Ask on your own machine with your own Anthropic API key (get one from the Anthropic console). These are all the steps from a fresh clone, run in the repository root.

1. Install the web dependencies once. This needs Node.js 22.12 or newer and a network connection.

```sh
npm --prefix web ci
```

2. Start the local Ask door with your key. Replace `your-key` with your Anthropic API key. The key stays in this shell's environment and is sent only to Anthropic's API. Leave this shell open: Ctrl+C stops the door.

```sh
ANTHROPIC_API_KEY=your-key make ai-dev
```

3. In a second shell, in the same folder, start the page, then open the local address Vite prints. Ask now answers live, with no key to paste.

```sh
VITE_AGENT_URL=http://127.0.0.1:8787 npm --prefix web run dev -- --host 127.0.0.1
```

The door uses **Anthropic** with model **`claude-haiku-5-5`**.

You can also paste a key in the page instead. On a build with no door (a clone), press **Add your AI key** in the Ask chat and paste an Anthropic API key. The key stays in that browser tab only and is sent only to Anthropic's API; Forget key removes it.

The public site has no AI and no key slot. It shows Trace and the recorded worked examples only. To use the AI, clone this repo and follow the steps above, or point your agent CLI at this repo and ask it to follow AGENTS.md (section "Run live Ask with your own key"). The checked-in Worker configuration keeps the door off (`LIVE = "off"` in `web/worker/wrangler.toml`), and `docs/DEPLOY-WORKER.md` records it as built but not deployed.

For the Python CLI, copy `.env.example` to the repository root as `.env` and
run `chmod 600 .env` before adding a key. Choose `anthropic` with
`ANTHROPIC_API_KEY`, or `openai_compat` with `OPENAI_API_KEY` and
`OPENAI_BASE_URL`. Set `UBOGRAPH_MODEL` to a model ID available from your provider.
The template has empty placeholders. Keep the filled `.env` out of Git.
`make check-secrets` checks the staged and unstaged tree for key material.

## Optional: see the same graph in Neo4j Aura

Install the Relate CLI on your PATH and run `make setup` from the repository root.
Save your Aura credentials in a private env file outside the repository and run
`chmod 600 ~/.config/relate-hackathon/aura.env` if you use the default path.
The CLI reads `NEO4J_URI`, `NEO4J_USERNAME`, `NEO4J_PASSWORD`, and optionally
`NEO4J_DATABASE` from that file.

```sh
make aura-push
# Or use your own credentials file:
make aura-push AURA_ENV="$HOME/.config/neo4j/aura.env"
# After reviewing the dry run, write the fictional demo graph to your instance:
make aura-push PUSH=1
```

Each run builds a fresh demo bundle with unique node IDs. Relate uses those IDs
as merge keys. The default run prints the plan without making remote changes.

## Layout

- `src/ubograph/` the package. `config.py` (keys, data directory), `canonical.py`, `names.py`, `snapshot.py`, `cli.py`.
- `contracts/` language-neutral contracts and golden vectors (the TypeScript port must pass the same files).
- `snapshots/tiny/` the hand-built invented graph that is the test spec (answers in `tests/expected/tiny_answers.json`).
- `tools/check_secrets.py` the pre-commit secret scan.
- `web/` the site: Explore, Trace, Insights, Ask and the Relate WASM tab engine.
- `tools/verify.py` the terminal verifier behind `make verify`.

## Try asking

<!-- try-asking:start -->
Explore offers these five questions with no key:

- Who controls Brindle Property Ltd?
- Who holds the most companies?
- Are there ownership loops anywhere?
- Which companies are held from outside the UK?
- What is Jane D.'s date of birth?

The first is the example `make verify` runs in a terminal. The last is refused on purpose: the data holds no dates of birth.
<!-- try-asking:end -->

The full catalogue of questions to try is not written yet. Explore offers the current set.

## What it could become

Because Explore, Trace and Insights run on any Relate file, VEIL could become a shared workbench: AI that turns PDFs and spreadsheets into Relate files, and a library where people share files and investigate them together. Contributions welcome.

## Docs

- [Relate](https://relatedb.ai) and [Relate documentation](https://relatedb.ai/docs/)

- [docs/DISCLOSURE.md](docs/DISCLOSURE.md) what this entry takes from the earlier project and what was built in the contest
- [docs/AI-USE.md](docs/AI-USE.md) Relate capabilities, third-party tools and AI tools used
- [docs/DATA.md](docs/DATA.md) the data pipeline and the privacy rule
- [docs/STORE.md](docs/STORE.md) the store and the graph schema
- The Python CLI agent tools, evidence checker, replay and eval are planned. Their commands are stubs.
- The MCP server is planned. The CLI command is a stub.
- The site runs Relate when the tab store is ready. Trace needs no server.
- [docs/AI-LOCAL-RUN.md](docs/AI-LOCAL-RUN.md) running the live Ask door on your machine
- [docs/DEPLOY-WORKER.md](docs/DEPLOY-WORKER.md) the Ask door Worker

## Licence

MIT. See `LICENSE`. Its exception lines list the files that are not MIT, among them the two VEIL lockups in `web/public/brand/` (all rights reserved).

The Python package is still called `ubograph`.

Country names: FCDO list, Open Government Licence v3.0.

World outline on the Insights map: Natural Earth 110m land, public domain.

Country names and company-number prefix formats are public reference lists.

## Builds and the brand assets

Every build ships three official brand files, unmodified: the Relate logo (`relate-lockup-light.svg`) and two poses of Archie, the Relate mascot
(`archie-relate-laptop.webp` beside the V on the Landing, `archie-mascot.png` as the chat avatar), all from `web/brand-neo4j/`. Beside them it carries, byte for byte, the Apache-2.0 text of the repository the files
come from (`LICENSE-relate-web-Apache-2.0.txt`) and the notice (`NOTICE.md`), as Apache-2.0 asks. The Relate logo credits the product VEIL runs on (three places only: the footer of every page, and on the Landing the strip under the hero and the credits tile, not the
header), each Archie pose has its own spot and is never drawn twice, and the footer says "Relate and Neo4j are trademarks of Neo4j, Inc. Not endorsed by
Neo4j." Neo4j and Cypher appear in words; a build from the author's private working copy includes the standalone Neo4j logo unmodified, once, on Home. The public tree (`make public-tree`) removes that file, so a build from it has no Neo4j logo. The files are not covered by the MIT licence (see
`LICENSE` and `web/brand-neo4j/NOTICE.md`).

The deployable site comes from one command, run from the repo root:

```
make web-public       # runs cd web && npm run build:public, then the wording check and the deploy-dist check
```

It builds `web/dist-public`, runs the bundle gate on it (inside `npm run build:public`), then runs the wording check and `tools/deploy/check-dist.mjs` on it. The bundle gate lets exactly the five files above through, by name and bytes, fails a build
that has the logo or Archie without the Apache text, the notice or one of the other official files, and fails any other file from the brand folder, any copy of a brand file elsewhere,
any copy of the Neo4j logo beyond its one allowed file, and any symlink. Deploy only `web/dist-public`, and
only after the command passed. `src/brandSwitch.ts` is the one place that turns the logo and Archie off.

Build the public tree from the last commit with `make public-tree OUT=<new folder outside the repo>`: it copies `git archive HEAD`, keeps the
five brand files (the three official files, the Apache-2.0 text and the notice), removes `SOURCES.json` of the brand folder and the Neo4j logo kept for
the gate, then runs the publish gate, which fails a tree that lacks either notice or an official file, or changed a byte of a brand file.
`make publish-check DIR=<folder>` runs the gate alone.
