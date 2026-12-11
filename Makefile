PY := .venv/bin/python
UBO := .venv/bin/ubograph
PRESET ?= 1k
DS ?= demo
DEMO_STORE := web/public/data/demo/relate-demo.rl
SECOND_DEMO := samples/second-demo.rl

.PHONY: second-demo insights-record insights-check aura-push setup keys test test-api check-secrets wasm-smoke store demo eval mcp web-test web-build web-public web-pages web-analytics tab-store fresh-clone-check parity-gate lock-gate public-tree publish-check ai-dev ai-mock web-hosted deploy-check pack

setup:
	python3 -m venv .venv && .venv/bin/pip install -e ".[dev]"

keys:
	$(UBO) setup

test:
	$(PY) -m pytest -q -m "not network and not api"

.PHONY: verify
verify:
	python3 -m unittest discover -s tools -p test_verify.py -v
	python3 tools/verify.py "$(DEMO_STORE)"

test-api:
	$(PY) -m pytest -q -m api


check-secrets:
	$(PY) tools/check_secrets.py

wasm-smoke:
	PATH=$$HOME/.local/node/bin:$$PATH node tools/wasm-smoke/smoke.mjs snapshots/tiny snapshots/demo

store:
	$(PY) -m ubograph.cli build-store snapshots/demo $(DEMO_STORE)

# Build a fresh bundle so it has the uniqueness constraints used as merge keys.
AURA_ENV ?= $(HOME)/.config/relate-hackathon/aura.env
aura-push:
	@set -eu; \
	work=$$(mktemp -d); trap 'rm -rf "$$work"' EXIT; \
	cli="$${RELATE_CLI:-relate}"; \
	$(PY) -m ubograph.cli build-store snapshots/demo "$$work/relate-demo.rl"; \
	RELATE_TELEMETRY=off "$$cli" push --to "$(AURA_ENV)" --database "$$work/relate-demo.rl" $(if $(filter 1,$(PUSH)),,--dry-run) --json

demo:
	$(UBO) stats --store $(DEMO_STORE) && $(UBO) replay runs/demo/*.json --store $(DEMO_STORE)

eval:
	$(UBO) eval --store $(DEMO_STORE) --arms graph,onehop,cypher --n 60 --max-usd 10

# stub, not built: `ubograph mcp` raises NotImplementedError
mcp:
	$(UBO) mcp --store $(DEMO_STORE)

web-test:
	PATH=$$HOME/.local/node/bin:$$PATH npm --prefix web run typecheck
	PATH=$$HOME/.local/node/bin:$$PATH npm --prefix web test
	PATH=$$HOME/.local/node/bin:$$PATH npm --prefix web run test:node
	$(MAKE) deploy-check

# The deploy tool (WRANGLER-PIN-2, docs/DEPLOY-WORKER.md section 2): wrangler lives in tools/deploy/ with its own lockfile, never in web/.
# Its tests, its licence check (the web rule plus exactly 16 named dev-only exceptions; anything new fails) and the assertion that nothing
# from it is in the built site (web/dist-site, web/dist-public: those that exist). The build targets below re-run the assertion on the
# folder they just built, with --require. Last lines: deploy-licences: PASS|FAIL and deploy-dist: PASS|FAIL.
deploy-check:
	PATH=$$HOME/.local/node/bin:$$PATH node --test tools/deploy/check-licences.test.mjs tools/deploy/check-dist.test.mjs
	PATH=$$HOME/.local/node/bin:$$PATH node tools/deploy/check-licences.mjs
	PATH=$$HOME/.local/node/bin:$$PATH node tools/deploy/check-dist.mjs

web-build:
	PATH=$$HOME/.local/node/bin:$$PATH npm --prefix web run build:site
	PATH=$$HOME/.local/node/bin:$$PATH npm --prefix web run build:local
	PATH=$$HOME/.local/node/bin:$$PATH npm --prefix web run check:wording -- --dist dist-site --dist dist-local
	PATH=$$HOME/.local/node/bin:$$PATH node tools/deploy/check-dist.mjs --require web/dist-site

# The deployable site (STEP4-BRAND, D-59): web/dist-public with the three official brand files, then the bundle gate (brand half included) on it, then the
# wording gate (WOA-WORDING review SHOULD-1, pinned in web/src/pages/explore/wordingWiring.test.ts).
# vite build --mode public refuses a build that is not a production build (NODE_ENV from the shell or a web/.env* file; S5-GATE-FIX).
# Deploy that folder only, and only after this target passed. The site with the AI door is built by web-hosted below instead.
web-public:
	PATH=$$HOME/.local/node/bin:$$PATH npm --prefix web run build:public
	PATH=$$HOME/.local/node/bin:$$PATH npm --prefix web run check:wording -- --dist dist-public
	PATH=$$HOME/.local/node/bin:$$PATH node tools/deploy/check-dist.mjs --require web/dist-public

# The Cloudflare Pages site (PAGES-1095): web/dist-pages, built with --mode pages, which has no key slot (no paste field, no Add button, no byok
# chunk). The bundle gate runs in its --pages mode. Deploying it is the owner's step, never this target's.
web-pages:
	PATH=$$HOME/.local/node/bin:$$PATH npm --prefix web run build:pages
	PATH=$$HOME/.local/node/bin:$$PATH npm --prefix web run check:wording -- --dist dist-pages

# The site with the AI door (STEP3 S5-GATE, docs/DEPLOY-WORKER.md section 3): the public build with the door Worker's URL set, into
# web/dist-public, then the bundle gate in its hosted mode (--hosted) on it, then the wording gate on it (the agent notices live only in
# this build; WOA-WORDING review SHOULD-1). `make web-hosted URL=<the door Worker's https URL>`.
# NODE_ENV is taken out of the build's environment; vite build itself refuses VITE_AGENT_PAGE_TOOLS (shell or web/.env*) and a
# NODE_ENV=development line in a web/.env* file (S5-GATE-FIX). Last line: deploy-dist: PASS (0), from the site-output check.
# Deploy that folder only, and only after this target passed. Never deploys or publishes anything itself.
web-hosted:
	@case "$(URL)" in https://?*) ;; *) echo "usage: make web-hosted URL=<the door Worker's https URL>"; exit 2;; esac
	PATH=$$HOME/.local/node/bin:$$PATH VITE_AGENT_URL="$(URL)" env -u NODE_ENV npm --prefix web run build:hosted
	PATH=$$HOME/.local/node/bin:$$PATH npm --prefix web run check:wording -- --dist dist-public
	PATH=$$HOME/.local/node/bin:$$PATH node tools/deploy/check-dist.mjs --require web/dist-public

# Recorded Relate runs and the per-dataset analytics files for the Insights, Company and Built on Relate pages (PAGES P1).
# `make web-analytics DS=demo` (or DS=uk) writes web/public/data/$(DS)/{insights,facts,runs}.json and the test-only digests file.
web-analytics:
	$(UBO) web-analytics snapshots/$(DS) web/public/data/$(DS) --digests contracts/golden/analytics/$(DS).json

# The tab pack for Relate in your tab (S2 W1): verify-public first, then web/public/data/$(DS)/{tab-store.json,store-<hash>.jsonl.gz}.
tab-store:
	PATH=$$HOME/.local/node/bin:$$PATH node web/scripts/build-tab-store.mjs --dataset $(DS)

# The second invented world (OWNER-966-DATA, src/ubograph/fixtures/world2.py): a richer file of about 1.4 times the demo, for "Upload your .rl file".
# `make second-demo` builds samples/second-demo.rl from a fixed seed (same seed, same data; the snapshot goes through a temporary folder). The demo is not touched.
# The .rl is not byte-reproducible (same data, new bytes each build), so rebuild it only when world2.py changes; every build is a new 12 MB blob in git.
second-demo:
	mkdir -p $(dir $(SECOND_DEMO))
	PYTHONPATH=src $(PY) -m ubograph.fixtures.world2 --rl $(SECOND_DEMO)

# OWNER-998 (owner yes #998): both sample worlds are cut subsets of their generators (src/ubograph/fixtures/subset.py): the demo about 800 nodes,
# the second sample at most 1,000, so Explore draws every node live (LIVE_MAX 1,200). `make subsets` rebuilds everything that derives from the
# demo cut, in order: snapshot, Relate file, graph.json + meta.json with the fresh precomputed layout (D-14: build-data.mjs, forceatlas2, 400
# iterations), the analytics files and their digests, the tab pack, the download zip, the recorded insights run; then the second sample file.
# The old tab pack and download zip are removed first (their file names carry a hash). Run `make verify` after it.
subsets:
	PYTHONPATH=src $(PY) -m ubograph.fixtures.world snapshots/demo
	PYTHONPATH=src $(PY) -m ubograph.cli build-store snapshots/demo $(DEMO_STORE) --overwrite
	rm -f web/public/data/demo/store-*.jsonl.gz web/public/data/demo/download/*.zip
	PATH=$$HOME/.local/node/bin:$$PATH node web/scripts/build-data.mjs
	$(MAKE) web-analytics DS=demo
	$(MAKE) tab-store DS=demo
	$(MAKE) download
	$(MAKE) insights-record
	$(MAKE) second-demo

# Bring your own data, route 1 (17c): `make pack DB=his.rl` reads a Relate .rl with the Relate CLI (read-only), checks its schema in plain words,
# and writes one pack file (store-<hash>.jsonl.gz) to PACK_DIR (default data/packs) for the "Upload your .rl file" button on Explore.
PACK_DIR ?= data/packs
pack:
	@test -n "$(DB)" || { echo "usage: make pack DB=<file.rl>  (optional: PACK_DIR=<folder>, default data/packs)"; exit 2; }
	@PATH=$$HOME/.local/node/bin:$$PATH node web/scripts/make-pack.mjs --database "$(DB)" --out "$(PACK_DIR)"

# The fresh-clone check (STEP2): a fresh `git archive HEAD` copy, the README's fresh-clone setup run exactly, with no key in the environment, then
# every page and every demo question in headless Chromium. Offline (npm ci uses the local cache). Last line: fresh-clone-check: PASS|FAIL ...
fresh-clone-check:
	PATH=$$HOME/.local/node/bin:$$PATH node web/e2e/fresh-clone-check.mjs $(if $(FRESH_CLONE_CHECK_COPY),--copy "$(FRESH_CLONE_CHECK_COPY)")

# Release parity: exhaustive demo equality on the tab and native Relate engines, with an empty page-only list.
parity-gate:
	PATH=$$HOME/.local/node/bin:$$PATH node web/e2e/parity-gate.mjs
	@set -eu; \
	cli=$$(command -v "$${RELATE_CLI:-relate}") && test -x "$$cli" && test -f "$$cli" || { echo "parity-gate: executable Relate CLI required ($${RELATE_CLI:-relate})" >&2; exit 1; }; \
	case "$$cli" in /*) ;; *) cli="$$PWD/$$cli";; esac; \
	cd web && PATH=$$HOME/.local/node/bin:$$PATH RELATE_CLI="$$cli" VEIL_FULL_EQ=1 VEIL_PARITY_GATE=1 npm test -- src/relate/*.equality.test.ts src/graph/relatePlan.equality.test.ts

# Insights v2 (reports/INSIGHTS-V2-BUILD-DESIGN-1126.md sec 2.3, 3): `insights-record` rewrites web/public/data/demo/insights-run.json, the recorded run of every parameter-free
# Insights text, which the page shows only as the labelled fallback when Relate cannot start and the loaded store is the shipped demo. It runs the texts through the Relate CLI on
# the shipped .rl (read-only) and records the Relate version and the .rl sha256. Run it again after a text, the .rl or the Relate version changes.
# `insights-check` is the judge command: the Relate CLI, the tab store and the recorded file must hold the same rows. Last line: insights-check: PASS, or
# insights-check: FAIL, N mismatches (non-zero exit).
insights-record:
	PATH=$$HOME/.local/node/bin:$$PATH node web/scripts/record-insights.mjs

insights-check:
	PATH=$$HOME/.local/node/bin:$$PATH node web/e2e/insights-check.mjs

lock-gate: verify parity-gate
	VEIL_FRESH_CLONE_ENGINE=tab $(MAKE) fresh-clone-check
	VEIL_FRESH_CLONE_ENGINE=page $(MAKE) fresh-clone-check

# The public repo (STEP4-BRAND fix2, D-28, changed by D-59 and its follow-up): the public tree holds exactly five files of web/brand-neo4j/ (the
# Relate lockup and two poses of Archie, unmodified, with the Apache-2.0 text and NOTICE.md beside them); SOURCES.json and the Neo4j logo stay in this private
# repo. `make public-tree OUT=<new folder outside the repo>` copies `git archive HEAD` there, strips those two files, then runs the publish gate on it.
# `make publish-check DIR=<folder>` runs the gate alone. Last line: publish-check: PASS|FAIL (n). Never publishes or pushes anything.
public-tree:
	@test -n "$(OUT)" || { echo "usage: make public-tree OUT=<new or empty folder outside the repo>"; exit 2; }
	PATH=$$HOME/.local/node/bin:$$PATH node web/scripts/publish-check.mjs --build "$(OUT)"

publish-check:
	@test -n "$(DIR)" || { echo "usage: make publish-check DIR=<public tree>"; exit 2; }
	PATH=$$HOME/.local/node/bin:$$PATH node web/scripts/publish-check.mjs "$(DIR)"

# The local AI door (STEP3 S3, design sec 3 and sec 7): web/worker/dev.ts on 127.0.0.1:8787 over the real door Worker handler, with the
# in-memory ledger. The key comes from the caller's environment only (ANTHROPIC_API_KEY=... make ai-dev); without one, health says
# no_key. Unless the caller set them, this opens the local door from today until 7 days from today, both days included (UTC), and
# draws a fresh SIG_KEY and IP_SALT for the run. It runs with Vite's module runner (web/worker/run.mjs): vitest 5 ships no vite-node.
# Ctrl-C stops it once its turns settle.
# Then, in another shell: node web/worker/run.mjs web/worker/ask.ts http://127.0.0.1:8787 <graph.json> <questions.txt> <out.jsonl>
ai-dev:
	@export PATH=$$HOME/.local/node/bin:$$PATH; \
	export LIVE=$${LIVE:-on} LIVE_FROM=$${LIVE_FROM:-$$(date -u +%F)} LIVE_UNTIL=$${LIVE_UNTIL:-$$(date -u -d '+7 days' +%F)}; \
	export SIG_KEY=$${SIG_KEY:-$$(od -An -tx1 -N32 /dev/urandom | tr -d ' \n')}; \
	export IP_SALT=$${IP_SALT:-$$(od -An -tx1 -N32 /dev/urandom | tr -d ' \n')}; \
	exec node web/worker/run.mjs web/worker/dev.ts

# The step 3 suite on the mock (STEP3 S3): the local door, the mock Anthropic and ask.ts, in-process and over 127.0.0.1 only.
# No key (ANTHROPIC_API_KEY is taken out of its environment) and no network.
ai-mock:
	PATH=$$HOME/.local/node/bin:$$PATH env -u ANTHROPIC_API_KEY npm --prefix web test -- worker/e2e.test.ts worker/ask.test.ts worker/dev.test.ts worker/mock-anthropic.test.ts worker/turnClient.test.ts

.PHONY: download
download:
	$(PY) -m ubograph.download
