# Deploying the AI door Worker

This is the owner's checklist for putting the With AI door live. The door is the Cloudflare Worker in `web/worker/`. It holds the Anthropic key, so the page never does.

Nobody else deploys it. The build agents never deploy, never publish and never set a secret.

Today the door is built but not deployed. The public site is built without a door URL, so it shows the worked examples only.

Do the sections in order. Each one needs the one before it, and the door stays closed until section 6.

## 1. Preconditions: do not start until all of these hold

1. The 3b J1 locks are merged, and the J1e red-team on `web/worker/ask.ts` passed.
2. W3 and W5b are merged, with what W5b needs (D1-e and D1-f). This is the owner's ruling R1: Relate in the browser first. Before W5b the page runs its own query code, and the tool rule (`web/src/agent/policy.ts`) never offers the AI over it in any build. So a hosted build before W5b would show the worked examples only.
3. The ULTRA security review of the Worker and the key path is done, and its findings are closed.
4. The hosted-build gate is in (S5-GATE): `make web-hosted` builds the hosted site and runs the bundle gate in its hosted mode (section 3), and `vite build` refuses `VITE_AGENT_PAGE_TOOLS`.
5. Wrangler is pinned: section 2 names one version (4.158.0, in `tools/deploy/`), installed with `npm --prefix tools/deploy ci`, and that version was checked against this Worker with a local dry run (section 2).
6. Every gate passes on the commit you deploy: `make test`, `make web-test`, `make check-secrets` and `make fresh-clone-check`.

If any of these is missing, stop here.

## 2. Cloudflare account and the first deploy (closed)

1. Workers must be on the account.
2. Durable Objects plan check (R7). Check that your Cloudflare plan offers Durable Objects with the SQLite storage backend. The door needs one Durable Object class, `Budget`, bound as `BUDGET`. Migration `v1` creates it as a SQLite class. All three are in `web/worker/wrangler.toml`. If your plan does not offer this, or the deploy refuses the migration, stop. Do not change the class to another storage kind. Without its Budget object the door stays closed.
3. Wrangler is pinned to 4.158.0 (published 2026-11-05, at least two weeks old when it was chosen on 2026-11-19). It lives in `tools/deploy/`, a small package of its own with an exact pin and a lockfile (npm registry only), and not in `web/`: it is a deploy-time tool and never part of the site. `make deploy-check` fails if anything from it ends up in the built site, and if its lockfile gains a package whose licence is not on the list (below). Install it once from the repo root with `npm --prefix tools/deploy ci`. Then run wrangler only as `npm exec --no --prefix ../../tools/deploy -- wrangler <arguments>`, from `web/worker/`, where `wrangler.toml` is. The `--no` makes npm refuse to fetch anything: if the install is missing the command stops, instead of downloading the newest wrangler. Never use a bare `npx wrangler` and never install wrangler globally. A test (`web/src/agent/wranglerPin.test.ts`) fails if this page names another version, or a wrangler command that is not that one. Licence note: wrangler's tree holds 14 `@img/sharp-*` packages under LGPL-3.0-or-later (libvips, used unmodified as a build tool, never shipped), `@speed-highlight/core` (CC0-1.0) and `tslib` (0BSD). They are the 16 named exceptions of `tools/deploy/check-licences.mjs`, and anything else new fails it; the web licence rule is unchanged. What was checked against this Worker: a dry run (`deploy --dry-run`) from `web/worker/` bundles it with no network, no login and no account (about 49 KiB, 14 KiB gzipped; it prints the `BUDGET` Durable Object and `LIVE = "off"` bindings and exits without uploading). To rerun it: `WRANGLER_SEND_METRICS=false npm exec --no --prefix ../../tools/deploy -- wrangler deploy --dry-run`. Set `WRANGLER_SEND_METRICS=false` in your shell for every wrangler command in this page: it turns wrangler's usage telemetry off. Wrangler also asks the npm registry whether a newer version exists. That is only a note in its banner. Do not upgrade on its word: a new version needs a new dry run, and a change to this page.
4. The first deploy, closed. From `web/worker/`, with the committed `wrangler.toml` as it is (`LIVE = "off"`), run `npm exec --no --prefix ../../tools/deploy -- wrangler deploy`. It creates the Worker and prints its URL. Note the URL. Then read health: `curl -s <the Worker URL>/v1/health | jq '.ok, .code'` must print `false` and `"closed"`.

Run every wrangler command below from `web/worker/`, where `wrangler.toml` is, with `WRANGLER_SEND_METRICS=false` set. The Worker is named `ubograph-door`.

## 3. Build the hosted site and pass its gate

You run this now, once the first deploy has printed the Worker URL. The door is still closed, and the gate needs no network.

From the repo root, with the repo's Node on your PATH (the Makefile uses `$HOME/.local/node/bin`):

```
make web-hosted URL=<the Worker URL>
```

The Makefile does not set the Turnstile site key. Vite reads `VITE_TURNSTILE_SITE_KEY` from the shell, so put it in front of the command (`VITE_TURNSTILE_SITE_KEY=<site key> make web-hosted URL=<the Worker URL>`) once the widget exists (section 4, step 4). A build without it ships a page that cannot send a site-funded first question: the page gets no proof and shows the verification notice. Using your own key is not affected.

It builds the site with the door URL set into `web/dist-public`. The brand switch is on in this build too (`--mode public`), so it carries the Relate logo and Archie and the five brand files. Then it runs the bundle gate in its hosted mode on that folder: `node scripts/check-bundle.mjs --dist dist-public --hosted`, from `web/`. Last, it checks that nothing from `tools/deploy` ended up in that folder. It must print `check-bundle: PASS`, and its last line must be `deploy-dist: PASS (0)` (make exits 0). Any `FAIL` line means stop: do not publish, and do not open the door.

Do not run `make web-public` or `npm run build:public` after it. They build the site without a door URL into the same folder. If you do, run `make web-hosted` again.

### What the build refuses

- `vite build` stops at once if `VITE_AGENT_PAGE_TOOLS` is set to any value, in your shell or in a `web/.env*` file. That setting is for the local dev server only (docs/AI-LOCAL-RUN.md). Unset it, then run the target again.
- `NODE_ENV` no longer decides the tool rule. Every `vite build` compiles it off, a `NODE_ENV=development` build included: the rule is on only on the Vite dev server.
- `vite build --mode public` refuses to start unless it is a production build, so `NODE_ENV=development` stops it, whether it comes from your shell or from a `web/.env*` file (Vite reads it there too). This holds for `make web-hosted` and `make web-public` alike. A development build would ship the absolute source paths of your checkout. `make web-hosted` takes `NODE_ENV` out of your shell, but not out of a `web/.env*` file: remove the line there, then run the target again.

### What the hosted gate checks

It fails unless all of these hold on `web/dist-public`:

1. The door turn URL (`/v1/agent/turn`) is in the hosted chunk, `assets/hosted-<hash>.js`, and in no other file. A build with no hosted chunk fails too: it has no door URL.
2. No file holds the Anthropic API host (`api.anthropic.com`), in any case.
3. No file holds door Worker code. The gate looks for the value of `access-control-allow-methods` in `web/worker/src/index.ts`.
4. No file holds `x-api-key`, in any case.
5. The brand half of the bundle gate runs and finds nothing.
6. The tool rule shows compiled off in the hosted chunk (`DEV_SERVER:!1`) and on nowhere, and no file holds `VITE_AGENT_PAGE_TOOLS` compiled in with a value. The same rule shows a production build in the hosted chunk (`DEV:!1`), and no file holds `DEV:!0`, the mark of a development build. If the gate cannot find the rule, or `DEV:!1` in it, it fails.

It also runs every other check of the bundle gate: the Landing and app loading rules, the wasm and file sizes, and the source scan.

### Which check runs on which build

| Check | Build without a door URL (`make web-public`) | Hosted build (`make web-hosted URL=...`) |
|---|---|---|
| Brand half (no brand file, mark or persona) | yes | yes |
| Landing and app loading rules, wasm and file sizes, source scan | yes | yes |
| Anthropic API host banned | yes | yes, in any case |
| Door Worker marker banned | yes | yes |
| Door turn URL | banned in every file | in the hosted chunk only |
| `x-api-key` banned | not checked; this build holds no AI code at all | yes, in any case |
| Tool rule compiled off | does not apply; there is no hosted chunk | yes |
| Production build only | `vite build` refuses a development build | `vite build` refuses a development build, and the gate needs `DEV:!1` and fails `DEV:!0` |
| `VITE_AGENT_PAGE_TOOLS` | `vite build` refuses it | `vite build` refuses it, and the gate fails it compiled in |
| Gate command, from `web/` | `node scripts/check-bundle.mjs --dist dist-public` | `node scripts/check-bundle.mjs --dist dist-public --hosted` |

## 4. Secrets

Secrets never go in `wrangler.toml` or any file in the repo. Set each one from `web/worker/`. The first deploy (section 2) has made the Worker, so wrangler sets them on it.

Each command below pipes the value straight into wrangler, so the value never shows on your screen or in your scrollback. Checked on wrangler 4.158.0: `secret put` takes the value from standard input whenever standard input is not a terminal (it reads all of it and trims trailing whitespace, so a trailing newline is harmless). It asks for your Cloudflare login first, before it reads the value, so it only works once you are signed in to the account you deploy to. That sign-in is your own step and is not part of this page's checks.

1. `ANTHROPIC_API_KEY`: the separate, spend-limited key of the site workspace. Never your own key. Keep it in a file outside the repo, readable only by you (chmod 600). Then: `npm exec --no --prefix ../../tools/deploy -- wrangler secret put ANTHROPIC_API_KEY < <your key file>`. The door trims a trailing newline.
2. `SIG_KEY`: 32 random bytes as 64 hex characters: `od -An -tx1 -N32 /dev/urandom | tr -d ' \n' | npm exec --no --prefix ../../tools/deploy -- wrangler secret put SIG_KEY` (the Makefile's `ai-dev` target draws its bytes the same way).
3. `IP_SALT`: the same line with `IP_SALT` at the end. It draws new bytes, so it never equals `SIG_KEY`.
4. `TURNSTILE_SECRET` is the Worker-only secret for a managed Turnstile widget restricted to the hosted page hostname. Build the hosted page with the matching public site key in the shell: `VITE_TURNSTILE_SITE_KEY=<site key> make web-hosted URL=<the Worker URL>` (section 3). Each new site-funded question requires a fresh token. The Worker verifies the page hostname and the `first_question` action before reserving quota. A verification failure leaves the question available to retry. The loopback door and offline demo need neither setting.

If `SIG_KEY` or `IP_SALT` is missing or not 64 hex characters, the door stays closed. Without a usable key, health says `no_key`.

## 5. Settings in `[vars]`

Set these in `[vars]` of `web/worker/wrangler.toml` in your deploy checkout. Do not commit `LIVE = "on"`: the committed file ships closed, and a test pins it to `LIVE = "off"`.

| Name | Value |
|---|---|
| `LIVE` | `"on"` to open. Anything else is closed. |
| `LIVE_FROM` | first day open, UTC, written `YYYY-MM-DD` |
| `LIVE_UNTIL` | last day open, UTC, written `YYYY-MM-DD`. Both days count. |
| `ALLOWED_ORIGINS` | the site's exact https origin, for example `"https://<your-site-host>"`. Lower case, no path, no trailing slash. Several origins are comma separated. |
| `DAILY_BUDGET_MICRO` | optional. Micro-USD per UTC day, a whole number. It can only lower the allowance's 1,000,000 (1 USD). Leave it out to keep 1 USD. |
| `UPSTREAM_TIMEOUT_MS` | optional. It can only lower the 20,000 ms limit. Leave it out. |

Every `npm exec --no --prefix ../../tools/deploy -- wrangler deploy` replaces all the Worker's vars with the ones in your `wrangler.toml`: wrangler's own help for `--keep-vars` says that without it "Wrangler will delete all vars before setting those found in the Wrangler configuration" and that if you set variables in the dashboard you probably want that flag. So keep every setting in your deploy checkout's `[vars]` (section 6 and section 8 do), and do not rely on dashboard-only vars. If you ever use `--keep-vars`, a var that you removed from the file stays on the Worker until you remove it in the dashboard. Secrets are never deleted by a deploy (also from wrangler's help), so a deploy keeps the three secrets of section 4.

A bad value in any of these, or a missing `LIVE`, `LIVE_FROM`, `LIVE_UNTIL` or `ALLOWED_ORIGINS`, keeps the door closed. It never opens by mistake.

The limits that are not settings live in `contracts/allowance.json`: model `claude-haiku-5-5`, 512 output tokens, 6 turns a question, 50 questions per visitor per UTC day, at most 10,000 micro-USD per question.

## 6. Open the door and check

1. With the `[vars]` of section 5 set (`LIVE = "on"`), run `npm exec --no --prefix ../../tools/deploy -- wrangler deploy` again from `web/worker/`. The Worker URL stays the same, so the site you built in section 3 still points at it.
2. Read health: `curl -s <the Worker URL>/v1/health | jq`. It must say `"ok": true`, `"model": "claude-haiku-5-5"`, `"key": "site"`, and `"questions_per_day": 50` under `limits`.
3. Check that the door runs this build's prompt and tools, at no cost. From the repo root, on the commit you built the site from in section 3, with a questions file of one line:

   ```
   node web/worker/run.mjs web/worker/ask.ts <the Worker URL> web/public/data/demo/graph.json <questions.txt> <out.jsonl> --max-micro 0
   ```

   It reads health and compares the hashes, then stops before the first question, so it sends no turn. Exit 3 with "stopped before question 1" means the hashes match. Exit 1 with "health stale_client" means they do not: do not publish, and stop the door (section 8) before you fix anything. The out file must not exist yet.
4. Publish `web/dist-public`, the folder that `make web-hosted` built and passed in section 3, and only that folder.
5. On the published site, ask one question With AI. Type a question about a company in the demo world, for example "Who controls Eddy Park Health Ltd?". The suggestion chips are not answerable live yet.
6. Check the judging window. Health does not show it. Check `LIVE_FROM` and `LIVE_UNTIL` in the `[vars]` you deployed (the last deploy sets them, see section 5). Then read health once more: it must still say `"ok": true`.

The page reads health once per page load. If the door is not ok, the page shows the worked examples by itself.

## 7. Money

1. In the Anthropic Console, the site workspace keeps its spend limit set the whole time the door is live. The door's own daily budget is a second guard, not the only one.
2. The credit latch. If Anthropic says the workspace is out of credit, the door marks that UTC day as out of credit. It then says `budget_exhausted` until midnight UTC, even after you top up. That is by design. No setting clears it early, so plan a top-up before the day runs out, not after.
3. If Anthropic refuses the key, the door stops using that key for 15 minutes. A new key is tried at once.

## 8. How to stop at once

Ways 1 and 2 close the door for every new health read and every new turn. The door reads its settings on each request.

1. Set `LIVE = "off"` in `[vars]` and run `npm exec --no --prefix ../../tools/deploy -- wrangler deploy` again.
2. Or delete the `ANTHROPIC_API_KEY` secret, in the Cloudflare dashboard or with `npm exec --no --prefix ../../tools/deploy -- wrangler secret delete ANTHROPIC_API_KEY`, from `web/worker/`. Run it from a terminal. Wrangler asks "Are you sure you want to permanently delete the secret ...?" and answers yes by itself when it is not run in a terminal or when `CI` is set. Health then says `no_key`.
3. Or, from anywhere, revoke the key in the Anthropic Console. This stops all spend at once. Health still says ok until the next question is refused; after that it says `key_bad` for 15 minutes at a time. Use 1 or 2 to take the AI off the page.

After 1 or 2, the site falls back to the worked examples by itself. A page already open gets a plain "switched off" line on its next question.
