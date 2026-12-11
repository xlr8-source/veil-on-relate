import { controlClaim, CONTROL_PHRASES, controllersOf, controlChainsOf, START_WORDS, judgeRelated, officersOf, majorityLink, controlledCompanies, falseNoControl, judgeSiblings, judgeExistence, judgeFollowUp, judgeKnows } from '../src/agent/judge.mjs';
export { controlClaim, CONTROL_PHRASES, controllersOf, controlChainsOf, START_WORDS, judgeRelated, officersOf, majorityLink, controlledCompanies, falseNoControl, judgeSiblings, judgeExistence, judgeFollowUp, judgeKnows };
// Pure parts of the fresh-clone check (web/e2e/fresh-clone-check.mjs, `make fresh-clone-check`), kept here so the unit tests reach them without a browser,
// a server or git. Nothing in this file starts a process or touches the network.

/** The README's fresh-clone setup, exactly. The gate runs these lines in order; a test pins this list to the README block so they cannot drift. */
export const FRESH_CLONE_STEPS = ['cd web', 'npm ci', 'npm run build:site', 'node e2e/serve.mjs dist-site 4983'];

/** The README markers round the fresh-clone setup code block. */
export const README_START = '<!-- fresh-clone:start -->';
export const README_END = '<!-- fresh-clone:end -->';

/** Ports the gate must never use (the playground, the review box and the e2e default). */
export const RESERVED_PORTS = [4911, 4926, 4983];

/** The command lines of the README's fresh-clone setup block: the one fenced block between the markers, blank and `#` lines dropped. */
export function parseFreshCloneSteps(readme) {
  const a = readme.indexOf(README_START);
  const b = readme.indexOf(README_END);
  if (a < 0 || b < 0 || b < a) throw new Error('README has no fresh-clone setup block (the fresh-clone:start and fresh-clone:end markers)');
  const inner = readme.slice(a + README_START.length, b);
  const fence = /```[^\n]*\n([\s\S]*?)```/.exec(inner);
  if (!fence) throw new Error('the README fresh-clone setup block has no fenced code block');
  return fence[1].split('\n').map((l) => l.trim()).filter((l) => l !== '' && !l.startsWith('#'));
}

const SERVE = /^node e2e\/serve\.mjs dist-site (\d+)$/;

/** True for the step that starts the site server (it runs in the background; every other step must finish). */
export const isServeStep = (cmd) => SERVE.test(cmd);

/** The serve step on another port: only the port number changes, so the gate runs the README's own server. */
export function serveOnPort(cmd, port) {
  if (!SERVE.test(cmd)) throw new Error(`not the serve step: ${cmd}`);
  if (RESERVED_PORTS.includes(port)) throw new Error(`port ${port} is reserved`);
  return cmd.replace(SERVE, `node e2e/serve.mjs dist-site ${port}`);
}

/** A `cd <dir>` step: the directory, or null when the line is not a plain cd. */
export function cdTarget(cmd) {
  const m = /^cd\s+(\S+)$/.exec(cmd);
  return m ? m[1] : null;
}

/** Names in .env.example (`NAME=` lines), every one of which the gate keeps out of the environment. */
export function envExampleNames(text) {
  return [...text.matchAll(/^\s*([A-Z][A-Z0-9_]*)\s*=/gm)].map((m) => m[1]);
}

/** Other names that could hand a key or a key file to the code (src/ubograph/config.py reads these; vite reads VITE_*). */
export const BLOCKED_NAMES = ['UBOGRAPH_ENV_FILE', 'UBOGRAPH_PYTHON', 'PYTHONPATH', 'NODE_OPTIONS'];
const SECRETISH = /KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL|^UBOGRAPH_|^OPENAI_|^ANTHROPIC_|^CH_API|^VITE_/i;

/**
 * The whole environment the README steps run in, built from nothing (never a copy of this shell's): PATH, an empty HOME and data dir,
 * the npm settings that keep `npm ci` offline on the local package cache, and a locale. Returns { env, leaks }: leaks names any blocked
 * or key-like variable that is still in it (always empty unless this function is broken; the gate fails on any).
 */
export function cleanEnv({ path, home, dataDir, tmp, npmCache, exampleNames = [] }) {
  const env = {
    PATH: path,
    HOME: home,
    XDG_CONFIG_HOME: `${home}/.config`,
    XDG_CACHE_HOME: `${home}/.cache`,
    UBOGRAPH_DATA_DIR: dataDir,
    TMPDIR: tmp,
    LANG: 'C.UTF-8',
    npm_config_cache: npmCache,
    npm_config_offline: 'true',
    npm_config_audit: 'false',
    npm_config_fund: 'false',
    npm_config_update_notifier: 'false',
  };
  const allowed = new Set(['UBOGRAPH_DATA_DIR']);
  const blocked = new Set([...exampleNames, ...BLOCKED_NAMES]);
  const leaks = Object.keys(env).filter((k) => !allowed.has(k) && (blocked.has(k) || SECRETISH.test(k)));
  return { env, leaks };
}

/** The routes in web/src/app/router.tsx (the ROUTES array), read from the source: [{ id, path }]. */
export function routesFromSource(text) {
  const start = text.indexOf('export const ROUTES');
  if (start < 0) throw new Error('router.tsx has no ROUTES');
  const end = text.indexOf('];', start);
  const block = text.slice(start, end);
  return [...block.matchAll(/\{\s*id:\s*'([\w-]+)',\s*path:\s*'([^']+)'/g)].map((m) => ({ id: m[1], path: m[2] }));
}

/** The hash for a route, its `:param` segments filled from `samples`. Throws when a parameter has no sample. */
export function hashFor(route, samples) {
  const segs = route.path.split('/').map((s) => {
    if (!s.startsWith(':')) return s;
    const v = samples[s.slice(1)];
    if (v === undefined) throw new Error(`no sample value for :${s.slice(1)} in route ${route.id}`);
    return encodeURIComponent(v);
  });
  return `#${segs.join('/') || '/'}`;
}

/** Which route a hash link goes to (the same rules as router.tsx matchRoute): a route id, or 'notfound'. */
export function routeOf(hash, routes) {
  let p = hash.startsWith('#') ? hash.slice(1) : hash;
  const q = p.indexOf('?');
  if (q >= 0) p = p.slice(0, q);
  if (!p.startsWith('/')) p = `/${p}`;
  if (p.length > 1 && p.endsWith('/')) p = p.slice(0, -1);
  const parts = p === '/' ? [] : p.slice(1).split('/');
  for (const r of routes) {
    const pat = r.path === '/' ? [] : r.path.slice(1).split('/');
    if (pat.length === parts.length && pat.every((s, i) => s.startsWith(':') ? parts[i] !== '' : s === parts[i])) return r.id;
  }
  return 'notfound';
}

/**
 * The key a linked hash is visited under: a route with a parameter is visited once (one page of that route stands for all), every other
 * distinct hash (query included, so `#/explore?mode=relate` is its own page) once.
 */
export function visitKey(hash, routes) {
  const id = routeOf(hash, routes);
  const r = routes.find((x) => x.id === id);
  return r && r.path.includes(':') ? `route:${id}` : hash;
}

/** The gate's last lines: one per failure, then the verdict. Exit code 0 only on a full pass with something checked. */
export function summary({ failures, pages, questions }) {
  const all = [...failures];
  if (pages === 0) all.push('no page was checked');
  if (questions === 0) all.push('no demo question was checked');
  if (all.length === 0) return { lines: [`fresh-clone-check: PASS ${pages} pages ${questions} questions`], code: 0 };
  return { lines: [...all.map((f) => `FAIL ${oneLine(f)}`), `fresh-clone-check: FAIL ${all.length}`], code: 1 };
}

/** One printable line: whitespace runs folded, cut at 300 characters. */
export function oneLine(s) {
  const t = String(s).replace(/\s+/g, ' ').trim();
  return t.length > 300 ? `${t.slice(0, 297)}...` : t;
}

/** A run folder name: the commit and the UTC time, so a run never reuses a folder. */
export function runName(sha, now = new Date()) {
  const t = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  return `${sha.slice(0, 12)}-${t}`;
}

/** The Node.js floor the README states: vite 7 needs `^20.19.0 || >=22.12.0`, and the README asks for 22.12 or newer. */
export const NODE_FLOOR = '22.12';

/** The bounds: one README command (npm ci, the build) may take 10 minutes, the whole gate 30. Past either the gate stops with a FAIL. */
export const STEP_TIMEOUT_MS = 10 * 60 * 1000;
export const GATE_TIMEOUT_MS = 30 * 60 * 1000;

/** Null when the README's lines are the gate's pinned list, else what differs. The gate stops on a drift before it runs any line. */
export function stepsDrift(steps, pinned = FRESH_CLONE_STEPS) {
  if (steps.length !== pinned.length) return `the README fresh-clone setup has ${steps.length} lines, the gate pins ${pinned.length} (${pinned.join(' | ')})`;
  const i = steps.findIndex((s, k) => s !== pinned[k]);
  return i < 0 ? null : `README fresh-clone setup line ${i + 1} is "${steps[i]}", the gate pins "${pinned[i]}"`;
}

// AI-T2c (Orbit ruling): a holding of 25 to 50 percent is significant, not control. An answer fails when it says "controls each link", or
// says "controls" (or "controlled", "controlling") in the same line or sentence as a 25 to 50 percent band. The bare word "control" is left
// alone: it is in band words ("another kind of control") and the question title ("Who controls it") stands on its own line.
export const ANSWER_PROSE = '.gu-answer-lead, .gu-claim-text, .gu-notice-text, .refusal-line, .gu-cv-lead, .gu-cv-more';
/** The answer text with each prose part taken out once (the drawn cards and tables are left), or null when a part is not in it or there is none. */
export function withoutProse(text, parts) {
  const ps = parts.map((p) => String(p).trim()).filter(Boolean);
  if (ps.length === 0) return null;
  let out = String(text ?? '');
  for (const p of ps) {
    const i = out.indexOf(p);
    if (i < 0) return null;
    out = out.slice(0, i) + out.slice(i + p.length);
  }
  return out;
}

/**
 * AI-T2k (re-check SHOULD-B): why a chat answer the gate reads is wrong, or null. text: the answer's shown text; prose: the texts of its
 * ANSWER_PROSE parts as drawn; control: the engine's control of each company its question names; held: the question names a company with a
 * majority link in. Every prose part is judged with the engine's control (fail closed); the rest of the shown text (the drawn cards and
 * tables) strictly; then "no one controls" over the whole text when a named company is held. No prose, or prose not in the text, fails.
 */
export function judgeChatAnswer({ text, prose, control, held, related }) {
  const parts = prose.map((t) => String(t).trim()).filter(Boolean);
  if (parts.length === 0) return 'the answer shows no prose (the answer lead, a claim, a notice or a refusal) for the gate to judge';
  const chrome = withoutProse(text, parts);
  if (chrome === null) return 'the answer prose is not in the answer text as shown';
  return controlClaim(parts.join('\n'), control) ?? controlClaim(chrome) ?? falseNoControl(text, held)
    ?? (related ? judgeRelated({ question: related.question, text, officers: related.officers, company: related.company }) : null);
}

/**
 * AI-T2k (re-check SHOULD-B): the chat's answer on a Playwright page once it shows, judged by judgeChatAnswer. Throws on the chat's error
 * notice, an empty answer or a judged fault. For the Relate worked example, verify the expected provenance before removing its kicker
 * and timing so the two entry points can be compared.
 */
export async function readChatAnswer(page, { control, held, workedExampleEngine }) {
  // the answer, or the chat's error notice: whichever comes first
  const timeout = workedExampleEngine === 'tab' ? 60_000 : 20_000; // The live example can wait through a cold store build.
  await page.waitForSelector('[data-role="answer"], [data-role="notice"][data-level="error"]', { state: 'visible', timeout });
  const notice = page.locator('[data-role="notice"][data-level="error"]');
  if (await notice.count()) throw new Error(`the chat answered with an error notice: ${(await notice.first().innerText()).trim()}`);
  await page.waitForTimeout(500);
  const answer = page.locator('[data-role="answer"]').last();
  const shown = (await answer.innerText()).trim();
  let text = shown.replace(/^\s*(?:Worked|Recorded) example\s*/, '').trim();
  if (workedExampleEngine) {
    const [kicker, ...lines] = shown.split('\n');
    const timing = /^Relate ran this in your browser tab in (?:[1-9]\d*|<1) ms$/;
    if (workedExampleEngine === 'tab' && (kicker !== 'Worked example' || !lines.some((line) => timing.test(line.trim())))) {
      throw new Error('the worked example in tab mode must show that Relate ran it in the browser tab');
    }
    if (workedExampleEngine === 'page' && (kicker !== 'Worked example · Recorded in Relate (tab unavailable)'
      || shown.includes('Relate ran this in your browser tab'))) {
      throw new Error('the worked example in page mode must show the recorded fallback kicker and carry no live Relate timing');
    }
    text = lines.filter((line) => !timing.test(line.trim())).join('\n').trim();
  }
  if (!text) throw new Error('empty answer');
  const why = judgeChatAnswer({ text, prose: await answer.locator(ANSWER_PROSE).allInnerTexts(), control, held });
  if (why) throw new Error(why);
  return text;
}

/** The chat's user turn. The Landing ask is checked by the question this shows, not by the address: Explore drops ?ask= a frame after it opens. */
export const USER_TURN = '[data-chat="turn"][data-role="user"]';
/** The question a "Try: ..." placeholder shows (the Landing hint, FX0d), or null when the placeholder is no such question. */
export function hintQuestion(placeholder) {
  const m = /^\s*Try:\s*(.*?)\s*$/.exec(String(placeholder ?? ''));
  return m && m[1] ? m[1] : null;
}
/** A turn the chat shows when a question was handed to it: the visitor's turn, or the "not one of the worked examples" notice. */
export const CHAT_TURN_OR_NOTICE = `${USER_TURN}, [data-chat="turn"][data-role="notice"]`;
/** Why the Landing hint never reached Without AI, when the chat took it (review2 N-1); null when the chat holds nothing (a plain timeout). */
export function hintMiss(q, chatTurns) {
  return chatTurns > 0 ? `"${q}": the hint went to With AI (the chat holds the question or its notice), not to Without AI's Owners answer` : null;
}
/** What a user turn puts before the question (ChatPanel: the example kicker, or the screen-reader "You asked: "); left out before comparing. */
export const USER_TURN_LABELS = '[data-chat="example"], .chat-sr';
/** The question the turn shows is the one asked, with whitespace runs folded. */
export const sameQuestion = (shown, q) => {
  const fold = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
  return fold(shown) !== '' && fold(shown) === fold(q);
};

/** The exit code for a stop by signal: 128 + its number, as a shell reports it. */
const SIGNALS = { SIGHUP: 1, SIGINT: 2, SIGTERM: 15 };
export const STOP_SIGNALS = Object.keys(SIGNALS);
export const signalExitCode = (sig) => 128 + (SIGNALS[sig] ?? 1);

/** How many run folders the gate keeps (on a PASS it removes the older ones it made; on a FAIL it removes nothing). */
export const KEEP_RUNS = 3;
/** The names runName makes: 12 hex of the commit (or `nogit`), a dash, the UTC time. Only these are ever removed. */
export const RUN_DIR = /^([0-9a-f]{12}|nogit)-(\d{8}T\d{6}Z)$/;

/** The run folders to remove: every name runName could have made, past the newest `keep` by time. Any other name is left alone. */
export function runsToPrune(names, keep = KEEP_RUNS) {
  const ours = names.filter((n) => RUN_DIR.test(n));
  const time = (n) => RUN_DIR.exec(n)[2];
  ours.sort((a, b) => (time(a) < time(b) ? 1 : time(a) > time(b) ? -1 : a < b ? 1 : -1));
  return ours.slice(keep);
}

/** The prune removes a run-named entry only when its lstat is a folder or a symlink (only the link goes, never its target); else it is left. */
export const prunable = (st) => st.isDirectory() || st.isSymbolicLink();

/** True when `git rev-parse --show-toplevel` is this tree itself (a tree with no .git inside another repo reports the parent). */
export function ownCheckout(toplevel, tree) {
  const norm = (p) => String(p).trim().replace(/\/+$/, '');
  return norm(toplevel) !== '' && norm(toplevel) === norm(tree);
}

/** A request the browser must not make: anything but the site on its own port (data: and blob: stay in the page). Every WebSocket is outside. */
export function isOutside(url, port) {
  const u = new URL(url);
  if (u.protocol === 'data:' || u.protocol === 'blob:') return false;
  if (u.protocol !== 'http:') return true;
  return !(u.hostname === '127.0.0.1' && u.port === String(port));
}

// R2 W5b (RELATE-DESIGN sec 2.4, Orbit Q1): the gate runs on both engines. `VEIL_FRESH_CLONE_ENGINE=page` (only the gate reads it) makes the gate's
// own browser a browser with no Worker, so Relate cannot start in the tab and the page answers: the real `unsupported` fallback. Default tab.
/** The engine this gate run checks: 'tab' (default) or 'page'. Throws on any other value, so a typo never passes as a tab run. */
export function engineMode(env) {
  const v = env?.VEIL_FRESH_CLONE_ENGINE;
  if (v === undefined || v === '' || v === 'tab') return 'tab';
  if (v === 'page') return 'page';
  throw new Error(`VEIL_FRESH_CLONE_ENGINE must be tab or page, not ${JSON.stringify(v)}`);
}
