// The fresh-clone check (`make fresh-clone-check`): checks that the site runs from a fresh copy with no AI key, Without AI.
//   node web/e2e/fresh-clone-check.mjs                 copy = `git archive HEAD` into a new run folder (named by commit and UTC time)
//   node web/e2e/fresh-clone-check.mjs --copy <dir>    use a copy that already exists (also FRESH_CLONE_CHECK_COPY=<dir> make fresh-clone-check)
// Env (all optional): FRESH_CLONE_CHECK_DIR  where run folders go (default <tmpdir>/relate-fresh-clone-check; a run folder is never reused). On a PASS the
//   gate removes its own copy's web/node_modules (about 114 MB) and keeps only the newest 3 run folders it named (runName); on a FAIL or a
//   stop it removes nothing, so the evidence stays. Each run folder keeps gate.log (this output) and steps.log (the README commands).
//   VEIL_CHROMIUM  the browser (default ~/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome)   NPM_CACHE  default ~/.npm
// Steps: 1 copy. 2 a clean environment built from nothing: no .env.example name, an empty HOME and data dir, npm offline on the local cache.
// 3 the README's fresh-clone setup block, line by line, in order (the serve line on a free port). 4 headless Chromium over every route the
// router knows and every hash link the pages carry, then every recorded example (With AI, no key) and the Landing hint, which opens Trace on its report.
// 5 pass only with zero console errors, page errors, failed requests and outside requests (WebSockets included), and an answer to every
// question (OWNER-963: Trace's question form is gone, so no Without AI question is walked; the report is checked on every example subject).
// No answer it reads may say "controls each link", or "controls" next to a 25 to 50 percent band (AI-T2c, fresh-clone-check-lib controlClaim),
// or "controlled by" / "ultimately controls" in an answer that calls the owner connected (AI-T2d). No chat answer may say no one controls a
// company its question names when that company has a majority link in (AI-T2h, fresh-clone-check-lib falseNoControl). A chat answer may say
// "controlled by" or "controls" for the engine's controller of a company its question names, in a sentence that names that company; any
// other named controller and any "majority control" fail (AI-T2i, controlClaim with the engine's control). AI-T2j: the model's own words
// (fresh-clone-check-lib ANSWER_PROSE) are judged with the engine's control, fail closed (exact names, denials, ties, the ultimate controller of the
// same chain, "It" only in a one-company answer); the drawn cards and tables around them keep the strict check. No prose fails.
// Bounds: a README command 10 min, the server 20 s to answer, a page 30 s to load, the whole gate 30 min. SIGINT, SIGTERM and SIGHUP
// stop the server, any running command and the browser, then exit 128 + the signal. A README block that is not the pinned list stops
// the gate before any line runs. Errors later than about 1.5 s after a page loads (settle) are not watched.
// Prints one line per failure; the last line is `fresh-clone-check: PASS <n> pages <m> questions` or `fresh-clone-check: FAIL <k>`. Exit 0 only on PASS.
import { checkReport, checkWorldDownload } from './report-path.mjs';
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  GATE_TIMEOUT_MS, RESERVED_PORTS, STEP_TIMEOUT_MS, STOP_SIGNALS, USER_TURN, USER_TURN_LABELS, cdTarget,
  cleanEnv, envExampleNames, hashFor, isOutside, isServeStep, oneLine, ownCheckout, parseFreshCloneSteps, prunable, routeOf,
  CHAT_TURN_OR_NOTICE, controlChainsOf, controlClaim, controlledCompanies, engineMode, hintMiss, hintQuestion, readChatAnswer, routesFromSource, runName, runsToPrune, sameQuestion, serveOnPort, signalExitCode, stepsDrift, summary, visitKey,
} from './fresh-clone-check-lib.mjs';
import { pageOnlyPaths } from './parity-gate.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const TREE = resolve(here, '..', '..');
const UA = 'Mozilla/5.0';
const VIEWPORT = { width: 1440, height: 900 };
const MAX_PAGES = 40;
// R2 W5b: which Without AI engine this run checks (VEIL_FRESH_CLONE_ENGINE, default tab). page: this gate's own browser has no Worker, so Relate
// cannot start in the tab and the page answers (the real `unsupported` fallback). Read before anything runs, so a typo stops the gate at once.
const ENGINE = engineMode(process.env);
const failures = [];
let gateLog = null; // <run>/gate.log once the run folder exists: every line this gate prints
const out = (l) => { console.log(l); if (gateLog) appendFileSync(gateLog, `${l}\n`); };
const fail = (s) => { failures.push(oneLine(s)); out(`  fail: ${oneLine(s)}`); };
const say = (s) => out(`fresh-clone-check: ${s}`);

// ---- what the gate started, so a stop of any kind stops it too ----
const live = new Set(); // child processes, each the leader of its own process group (spawned detached)
const killGroup = (child, sig) => {
  if (child.exitCode !== null || child.signalCode !== null) return;
  try { process.kill(-child.pid, sig); } catch { try { child.kill(sig); } catch { /* gone */ } }
};
// 'exit' runs on every way out (finish, an uncaught error, a signal below); Playwright's own exit hook kills the browser it launched
process.on('exit', () => { for (const c of live) killGroup(c, 'SIGKILL'); });
for (const sig of STOP_SIGNALS) {
  process.on(sig, () => {
    out(`fresh-clone-check: FAIL stopped by ${sig}`);
    for (const c of live) killGroup(c, 'SIGTERM');
    process.exit(signalExitCode(sig));
  });
}

let run = null; // the run folder
let ownCopy = false; // true when the copy is this run's own `git archive` (only then is its node_modules removed)

/** On a PASS: drop this run's copy/web/node_modules and every run folder the gate named past the newest KEEP_RUNS. Never on a FAIL. */
function tidy() {
  if (!run) return;
  const removed = [];
  if (ownCopy) {
    const nm = join(run, 'copy', 'web', 'node_modules');
    if (existsSync(nm)) { rmSync(nm, { recursive: true, force: true }); removed.push('copy/web/node_modules'); }
  }
  for (const name of runsToPrune(readdirSync(base))) {
    const dir = join(base, name);
    if (dirname(dir) !== base || dir === run || !prunable(lstatSync(dir))) continue;
    rmSync(dir, { recursive: true, force: true });
    removed.push(name);
  }
  if (removed.length) say(`tidied ${removed.length}: ${removed.join(', ')}`);
}

function finish(pages, questions) {
  const { lines, code } = summary({ failures, pages, questions });
  if (code === 0) {
    try { tidy(); } catch (e) { say(`tidy: ${oneLine(e.message)} (the run still passed)`); }
  }
  for (const l of lines) out(l);
  process.exit(code);
}

// the whole gate is bounded too: past GATE_TIMEOUT_MS it stops with a FAIL (the exit hook stops the server, any command and the browser)
setTimeout(() => { fail(`gate: the run passed ${GATE_TIMEOUT_MS / 60000} minutes`); finish(0, 0); }, GATE_TIMEOUT_MS).unref();

function argCopy() {
  const i = process.argv.indexOf('--copy');
  const copy = i >= 0 ? process.argv[i + 1] : process.env.FRESH_CLONE_CHECK_COPY;
  if (i >= 0 && !copy) throw new Error('--copy requires a directory');
  return copy ? resolve(copy) : null;
}

function freePort() {
  return new Promise((ok, no) => {
    const s = createServer();
    s.once('error', no);
    s.listen(0, '127.0.0.1', () => {
      const p = s.address().port;
      s.close(() => (RESERVED_PORTS.includes(p) ? freePort().then(ok, no) : ok(p)));
    });
  });
}

// ---- 1. the copy and the run folder ----
mkdirSync(resolve(process.env.FRESH_CLONE_CHECK_DIR || join(tmpdir(), 'relate-fresh-clone-check')), { recursive: true });
const base = realpathSync(resolve(process.env.FRESH_CLONE_CHECK_DIR || join(tmpdir(), 'relate-fresh-clone-check')));
let copy = argCopy();
let sha = 'nogit';
if (!copy) {
  // the tree must be its own checkout: a tree with no .git inside another repo would archive the parent repo's HEAD (the wrong code)
  const top = spawnSync('git', ['-C', TREE, 'rev-parse', '--show-toplevel'], { encoding: 'utf8' });
  if (top.status !== 0) { fail('copy: this tree is not a git checkout; pass --copy <dir>'); finish(0, 0); }
  if (!ownCheckout(top.stdout, realpathSync(TREE))) {
    fail(`copy: this tree has no .git of its own (pass --copy <dir>); git's top level is ${top.stdout.trim()}, so git archive would test another tree`);
    finish(0, 0);
  }
  const r = spawnSync('git', ['-C', TREE, 'rev-parse', 'HEAD'], { encoding: 'utf8' });
  if (r.status !== 0) { fail('copy: this tree is not a git checkout; pass --copy <dir>'); finish(0, 0); }
  sha = r.stdout.trim();
}
// no `recursive`: an existing folder throws, so a run never reuses one; a run that starts in the same second as the last waits for the next
for (let i = 0; ; i += 1) {
  run = join(base, runName(sha));
  try { mkdirSync(run); break; } catch (e) {
    if (e.code !== 'EEXIST' || i >= 2) throw e;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1100);
  }
}
gateLog = join(run, 'gate.log');
const log = join(run, 'steps.log');
if (!copy) {
  copy = join(run, 'copy');
  mkdirSync(copy);
  ownCopy = true;
  const a = spawnSync('bash', ['-c', 'set -o pipefail; git -C "$1" archive --format=tar HEAD | tar -x -C "$2"', 'archive', TREE, copy], { encoding: 'utf8' });
  if (a.status !== 0) { fail(`copy: git archive failed: ${a.stderr}`); finish(0, 0); }
}
say(`commit ${sha}, run folder ${run}, copy ${copy}`);
if (!existsSync(join(copy, 'README.md'))) { fail(`copy: no README.md in ${copy}`); finish(0, 0); }
const hasPageOnlyPaths = pageOnlyPaths(copy).length > 0;

// ---- 2. the environment: built from nothing, no key anywhere ----
const home = join(run, 'home');
const dataDir = join(run, 'data');
const tmp = join(run, 'tmp');
for (const d of [home, dataDir, tmp]) mkdirSync(d);
const exampleNames = existsSync(join(copy, '.env.example')) ? envExampleNames(readFileSync(join(copy, '.env.example'), 'utf8')) : [];
if (exampleNames.length === 0) fail('env: .env.example is missing or names nothing, so the key names cannot be checked');
const nodeBin = dirname(process.execPath);
const { env, leaks } = cleanEnv({
  path: [nodeBin, '/usr/local/bin', '/usr/bin', '/bin'].join(':'), home, dataDir, tmp,
  npmCache: process.env.NPM_CACHE || join(homedir(), '.npm'), exampleNames,
});
for (const k of leaks) fail(`env: ${k} would reach the README steps`);
// a key file or .env inside the copy would be read by config.py (repo .env) or by vite (web/.env*); a fresh archive has none
for (const f of ['.env', 'web/.env', 'web/.env.local', 'web/.env.site', 'web/.env.production']) if (existsSync(join(copy, f))) fail(`env: the copy holds ${f}`);
say(`environment: ${Object.keys(env).length} variables, HOME and UBOGRAPH_DATA_DIR empty folders, ${exampleNames.length} .env.example names kept out`);

// ---- 3. the README's fresh-clone setup, exactly ----
let steps;
try {
  steps = parseFreshCloneSteps(readFileSync(join(copy, 'README.md'), 'utf8'));
} catch (e) {
  fail(`readme: ${e.message}`);
  finish(0, 0);
}
// a drifted block stops here, before any line runs: the gate never runs a line it has not pinned (a stray `npm run dev` would never end)
const drift = stepsDrift(steps);
if (drift) { fail(`readme: ${drift}; nothing was run`); finish(0, 0); }
const port = await freePort();
const BASE = `http://127.0.0.1:${port}`;
let cwd = copy;
let server = null;
const stopServer = () => { if (server) killGroup(server, 'SIGTERM'); };

/** One README command in its own process group, bounded by STEP_TIMEOUT_MS: { code, signal, timedOut }. */
function runStep(step) {
  appendFileSync(log, `\n$ ${step}\n`);
  return new Promise((ok) => {
    const child = spawn('bash', ['-c', step], { cwd, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    live.add(child);
    let timedOut = false;
    const timer = setTimeout(() => { timedOut = true; killGroup(child, 'SIGKILL'); }, STEP_TIMEOUT_MS);
    child.stdout.on('data', (b) => appendFileSync(log, b));
    child.stderr.on('data', (b) => appendFileSync(log, b));
    child.on('error', (e) => appendFileSync(log, `spawn error: ${e.message}\n`));
    child.on('close', (code, signal) => { clearTimeout(timer); live.delete(child); ok({ code, signal, timedOut }); });
  });
}

for (const step of steps) {
  const to = cdTarget(step);
  if (to !== null) {
    cwd = resolve(cwd, to);
    if (!existsSync(cwd)) { fail(`step "${step}": no folder ${cwd}`); finish(0, 0); }
    say(`step "${step}"`);
    continue;
  }
  if (isServeStep(step)) {
    const cmd = serveOnPort(step, port);
    say(`step "${step}" (run as "${cmd}", in the background)`);
    const [bin, ...args] = cmd.split(/\s+/);
    server = spawn(bin, args, { cwd, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    live.add(server);
    server.stdout.on('data', (b) => appendFileSync(log, b));
    server.stderr.on('data', (b) => appendFileSync(log, b));
    continue;
  }
  const t0 = Date.now();
  const r = await runStep(step);
  say(`step "${step}" exit ${r.code ?? r.signal} in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  if (r.timedOut) { fail(`step "${step}": still running after ${STEP_TIMEOUT_MS / 60000} minutes, stopped (log ${log})`); finish(0, 0); }
  if (r.code !== 0) { fail(`step "${step}": exit ${r.code ?? r.signal} (log ${log})`); finish(0, 0); }
}
if (!server) { fail('readme: the fresh-clone setup never starts the server'); finish(0, 0); }

async function waitForServer() {
  const until = Date.now() + 20000;
  while (Date.now() < until) {
    if (server.exitCode !== null) return false;
    try {
      const r = await fetch(`${BASE}/`, { headers: { 'user-agent': UA, connection: 'close' } });
      if (r.ok) return true;
    } catch { /* not up yet */ }
    await new Promise((ok) => setTimeout(ok, 200));
  }
  return false;
}
if (!(await waitForServer())) { fail(`serve: the site did not answer on ${BASE}/ (log ${log})`); finish(0, 0); }
say(`site up on ${BASE}/ (server pid ${server.pid})`);

// ---- 4. the browser ----
const web = join(copy, 'web');
const chromiumPath = process.env.VEIL_CHROMIUM || join(homedir(), '.cache/ms-playwright/chromium-1248/chrome-linux64/chrome');
if (!existsSync(chromiumPath)) { fail(`browser: no Chromium at ${chromiumPath} (set VEIL_CHROMIUM)`); finish(0, 0); }
const { chromium } = await import(pathToFileURL(join(web, 'node_modules', 'playwright-core', 'index.mjs')).href);
// the same clean environment, with the system temp folder: Chromium's socket path must stay short (a long TMPDIR aborts it)
let browser;
try {
  browser = await chromium.launch({ executablePath: chromiumPath, args: ['--no-sandbox', '--disable-gpu'], env: { ...env, TMPDIR: tmpdir() } });
} catch (e) {
  fail(`browser: Chromium did not start: ${e.message.split('\n')[0]}`);
  finish(0, 0);
}
const ctx = await browser.newContext({ userAgent: UA, viewport: VIEWPORT });
say(`engine ${ENGINE}${ENGINE === 'page' ? ' (forced page fallback: no Worker in this browser, so Relate cannot start in the tab)' : ' (Relate in the tab)'}`);
if (ENGINE === 'page') await ctx.addInitScript(() => { Object.defineProperty(window, 'Worker', { value: undefined, configurable: true, writable: true }); });
// nothing leaves this machine: a request to any other host is stopped and is a failure
let current = 'setup';
await ctx.route('**/*', (route) => {
  const url = route.request().url();
  if (!isOutside(url, port)) return route.continue();
  const u = new URL(url);
  fail(`${current}: outside request ${u.origin}${u.pathname}`);
  return route.abort();
});
// ctx.route does not see WebSockets: every one is stopped here (never connected to a server) and is a failure (the site opens none)
await ctx.routeWebSocket(/.*/, (ws) => {
  const u = new URL(ws.url());
  fail(`${current}: outside request (WebSocket) ${u.origin}${u.pathname}`);
  ws.close({ code: 1008, reason: 'fresh-clone check: no WebSocket' });
});

/** Open one address in its own tab, watch it for errors while `work` runs, then close it. */
async function inPage(label, url, work) {
  current = label;
  const page = await ctx.newPage();
  let watching = true;
  page.on('console', (m) => { if (watching && m.type() === 'error') fail(`${label}: console error: ${m.text()}`); });
  page.on('pageerror', (e) => { if (watching) fail(`${label}: page error: ${e.message}`); });
  page.on('requestfailed', (r) => { if (watching) fail(`${label}: failed request ${r.url().replace(BASE, '')}: ${r.failure()?.errorText ?? ''}`); });
  page.on('response', (r) => { if (watching && r.status() >= 400) fail(`${label}: HTTP ${r.status()} for ${r.url().replace(BASE, '')}`); });
  try {
    await page.goto(url, { waitUntil: 'load', timeout: 30000 });
    return await work(page);
  } catch (e) {
    fail(`${label}: ${e.message.split('\n')[0]}`);
    return null;
  } finally {
    await page.waitForTimeout(300);
    watching = false;
    await page.close();
  }
}

const settle = async (page) => {
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(1500); // late errors (an idle callback, a lazy chunk) show up inside this window
};

// the routes the router knows, and the sample a parameter route needs (the first company in the committed demo graph)
const routes = routesFromSource(readFileSync(join(web, 'src/app/router.tsx'), 'utf8'));
const graph = JSON.parse(readFileSync(join(web, 'public/data/demo/graph.json'), 'utf8'));
const firstCompany = graph.nodes.find((n) => n.label === 'Company');
const samples = { number: firstCompany?.sub ?? '' };
const queue = [];
const seen = new Set();
const enqueue = (hash, why) => {
  const key = visitKey(hash, routes);
  if (seen.has(key)) return;
  seen.add(key);
  queue.push({ hash, why });
};
for (const r of routes) {
  try { enqueue(hashFor(r, samples), 'router'); } catch (e) { fail(`route ${r.id}: ${e.message}`); }
}
enqueue('#/explore?mode=relate', 'Without AI mode (modes.ts modeHref)');
enqueue('#/no-such-page', 'the not found route');

let pages = 0;
// the app entry (app/index.html): it opens on Explore
const appOk = await inPage('page app/index.html', `${BASE}/app/`, async (page) => {
  await page.waitForSelector('.shell[data-page="explore"]', { timeout: 20000 });
  await settle(page);
  return true;
});
if (appOk) pages += 1;
while (queue.length) {
  if (pages >= MAX_PAGES) { fail(`pages: more than ${MAX_PAGES} distinct pages linked; raise MAX_PAGES on purpose`); break; }
  const { hash, why } = queue.shift();
  const id = routeOf(hash, routes);
  const links = await inPage(`page ${hash}`, `${BASE}/${hash}`, async (page) => {
    await page.waitForSelector(`.shell[data-page="${id}"]`, { timeout: 20000 });
    await settle(page);
    const text = (await page.locator('#root').innerText()).trim();
    if (text.length < 20) throw new Error('the page rendered almost nothing');
    if (hasPageOnlyPaths && /\bRelate runs every query\b/i.test(text.replace(/\s+/g, ' '))) {
      throw new Error('the page claims Relate runs every query while the release has page-only paths');
    }
    return page.$$eval('a[href^="#/"]', (as) => as.map((a) => a.getAttribute('href')));
  });
  if (links === null) continue;
  pages += 1;
  say(`page ${hash} ok (${why})`);
  for (const h of links) enqueue(h, `linked from ${hash}`);
}

// Keep one read-only tab session for the five reports and an old company address (the company page is gone, owner #1061: it opens Trace on that company).
const reportExamples = JSON.parse(readFileSync(join(copy, 'contracts/report_examples.json'), 'utf8'));
const subjectUrl = (id) => `${BASE}/#/explore?mode=relate&subject=${id}`;
const companyId = reportExamples.company;
await inPage('fictional ownership reports', subjectUrl(companyId), async (page) => {
  for (const [kind, id] of Object.entries(reportExamples)) {
    if (id !== companyId) await page.goto(subjectUrl(id), { waitUntil: 'load' });
    await checkReport(page, { id, kind, live: ENGINE === 'tab' });
    pages += 1;
    say(`ownership report ${kind} ok`);
  }
  await page.goto(`${BASE}/#/company/${companyId.slice(2)}`, { waitUntil: 'load' });
  await checkReport(page, { id: companyId, kind: 'company', live: ENGINE === 'tab' });
  await page.waitForFunction((id) => location.hash === `#/explore?mode=relate&subject=${encodeURIComponent(id)}`, companyId, { timeout: 20000 }); // the old address is replaced by the Trace address
  const meta = JSON.parse(readFileSync(join(web, 'public/data/demo/meta.json'), 'utf8'));
  await checkWorldDownload(page, meta.download);
  pages += 1;
  say('old company address and download ok');
});

// ---- 5. the demo questions ----
let questions = 0;
// AI-T2h: the companies with a majority link in, in the two worlds the chat answers from (the hand fixture's recorded runs, the demo world)
const CONTROLLED = new Set([
  ...controlledCompanies(JSON.parse(readFileSync(join(web, 'src/fixtures/graph.json'), 'utf8'))),
  ...controlledCompanies(JSON.parse(readFileSync(join(web, 'public/data/demo/graph.json'), 'utf8'))),
]);
/** True when the question names a company that has a majority link into it. */
const heldIn = (question) => [...CONTROLLED].some((name) => String(question).includes(name));
// AI-T2i (Orbit (1)), AI-T2j (Orbit (b)): the engine's control of each company in the two worlds: the holders
// relate/pageEngine.ts controlSentence names, the ultimate controller at the top of that chain of majority links, and every name on it
const CHAINS = new Map([
  ...controlChainsOf(JSON.parse(readFileSync(join(web, 'src/fixtures/graph.json'), 'utf8'))),
  ...controlChainsOf(JSON.parse(readFileSync(join(web, 'public/data/demo/graph.json'), 'utf8'))),
]);
/** The engine's control of each company the question names, [{ company, holders, ultimate, chain }], for controlClaim (a name inside a longer one named is not). */
function controlIn(question) {
  const named = [...CHAINS].filter(([name]) => String(question).includes(name));
  return named.filter(([a]) => !named.some(([b]) => b !== a && b.includes(a))).map(([company, c]) => ({ company, ...c }));
}
/**
 * The chat's answer to a question once it shows: the error notice throws, an empty answer throws, else the answer text. AI-T2j: the model's
 * own words are judged with the engine's control (fail closed), the drawn cards and tables strictly (AI-T2c), and "no one controls" fails
 * for a held company (AI-T2h). AI-T2k (re-check SHOULD-B): all of it is fresh-clone-check-lib readChatAnswer, so the unit tests pin it by behaviour.
 */
async function chatAnswer(page, question) {
  const workedExampleEngine = question === workedExample?.question ? ENGINE : undefined;
  return readChatAnswer(page, { control: controlIn(question), held: heldIn(question), workedExampleEngine });
}
// a) With AI, no key: every demo example is a chip and must return a non-empty answer.
const replays = JSON.parse(readFileSync(join(web, 'src/fixtures/demo-replays.json'), 'utf8')).items ?? [];
if (replays.length === 0) fail('questions: the recorded examples file lists none');
const workedExample = replays.find((item) => item.id === 'demo-owners-1');
if (!workedExample) fail('questions: the Relate worked example is missing');
const recorded = new Map(); // question -> the answer its chip played
for (const item of replays) {
  const label = `recorded "${item.question}"`;
  const got = await inPage(label, `${BASE}/#/explore`, async (page) => {
    const chip = page.locator(`[data-chat="chip"][title="${item.question.replace(/"/g, '\\"')}"]`);
    await chip.waitFor({ state: 'visible', timeout: 20000 });
    await chip.click();
    return chatAnswer(page, item.question);
  });
  if (got) { questions += 1; recorded.set(item.question, got); say(`${label} ok: ${oneLine(got).slice(0, 80)}`); }
}
// b) the Landing ask box, one way to start a question: a recorded question typed there shows in the chat as the question and plays the same answer
if (workedExample) {
  const q = workedExample.question;
  const label = `landing ask "${q}"`;
  const got = await inPage(label, `${BASE}/#/`, async (page) => {
    const field = page.locator('[data-ask="field"] input');
    await field.waitFor({ state: 'visible', timeout: 20000 });
    await field.fill(q);
    await field.press('Enter');
    // the chat's user turn shows the question asked (not the address: Explore.tsx drops ?ask= a frame after it opens)
    const turn = page.locator(USER_TURN).first();
    await turn.waitFor({ state: 'visible', timeout: 20000 });
    const asked = await turn.evaluate((el, labels) => {
      const c = el.cloneNode(true);
      for (const l of c.querySelectorAll(labels)) l.remove();
      return c.textContent ?? '';
    }, USER_TURN_LABELS);
    if (!sameQuestion(asked, q)) throw new Error(`the chat shows the question "${oneLine(asked)}", not the one typed`);
    const text = await chatAnswer(page, q);
    const want = recorded.get(q);
    if (want !== undefined && oneLine(text) !== oneLine(want)) throw new Error(`the answer differs from the same worked example: ${oneLine(text).slice(0, 80)}`);
    return text;
  });
  if (got) { questions += 1; say(`${label} ok: ${oneLine(got).slice(0, 80)}`); }
}
// c) Without AI: gone (OWNER-963, owner #963). Trace's question form is deleted, so there are no per-template questions to walk. Trace is the ownership
// report, and a) above opens it on every example subject and checks it (checkReport). What a question handed from the Landing opens is checked in d).

// d) the Landing hint (FX0d, Orbit FX0c ruling b): the question the ask field itself shows ("Try: ..."), typed as it reads, opens Trace on the ownership
// report of the company it names, with no question form and nothing handed to the chat; a hand-over to the chat (the old dead end: the not-in-set notice) fails it
const hint = await inPage('landing hint', `${BASE}/#/`, async (page) => {
  const field = page.locator('[data-ask="field"] input');
  await field.waitFor({ state: 'visible', timeout: 20000 });
  const shown = (await field.getAttribute('placeholder')) ?? '';
  const q = hintQuestion(shown);
  if (!q) throw new Error(`the ask field shows no "Try:" question: "${shown}"`);
  await field.fill(q);
  await field.press('Enter');
  try {
    await page.waitForSelector('[data-route="explore"][data-mode="relate"]', { timeout: 20000 });
    await page.waitForSelector('[data-report]:not([data-subject=""])', { timeout: 20000 });
  } catch (e) {
    throw new Error(hintMiss(q, await page.locator(CHAT_TURN_OR_NOTICE).count()) ?? String(e?.message ?? e));
  }
  await page.waitForTimeout(500);
  const company = /^who\s+(?:controls|owns)\s+(.+?)[\s?]*$/i.exec(q)?.[1] ?? '';
  const text = (await page.locator('[data-report]').first().innerText()).trim();
  if (!company || !text.includes(company)) throw new Error(`"${q}": the report does not name ${company || 'a company'}`);
  if (await page.locator('[data-rp], .report-switch').count()) throw new Error(`"${q}": Trace still draws a question form`);
  const claim = controlClaim(text); // AI-T2c: never "controls" for a 25 to 50 percent link
  if (claim) throw new Error(`"${q}": ${claim}`);
  if (await page.locator(USER_TURN).count()) throw new Error(`"${q}" was handed to the chat as well`);
  return `${q} report on ${company}`;
});
if (hint) { questions += 1; say(`landing hint ok: ${oneLine(hint).slice(0, 80)}`); }

await browser.close();
stopServer();
say(`checked ${pages} pages, ${questions} questions (${replays.length} recorded, ${replays.length ? 1 : 0} landing ask, 1 landing hint); log ${log}`);
finish(pages, questions);
