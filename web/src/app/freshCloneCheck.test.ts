// The fresh-clone check (web/e2e/fresh-clone-check.mjs, `make fresh-clone-check`): its pure parts. The README pin is the point: the gate runs exactly the
// README's fresh-clone setup block, so the two cannot drift. Reads files only; no git, no server, no browser.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  GATE_TIMEOUT_MS, FRESH_CLONE_STEPS, KEEP_RUNS, NODE_FLOOR, RESERVED_PORTS, STEP_TIMEOUT_MS, USER_TURN,
  USER_TURN_LABELS, cdTarget, controlClaim, controlledCompanies, cleanEnv, engineMode, envExampleNames, hashFor, isOutside, isServeStep, oneLine, ANSWER_PROSE, controlChainsOf, controllersOf, falseNoControl, majorityLink, ownCheckout, parseFreshCloneSteps, prunable, routeOf, routesFromSource, runName, runsToPrune, sameQuestion, serveOnPort, signalExitCode,
  stepsDrift, summary, visitKey, withoutProse, judgeChatAnswer, readChatAnswer, judgeRelated, officersOf,
} from '../../e2e/fresh-clone-check-lib.mjs';
import { RELATE_LINE } from '../agent/strings';
import { ROUTES } from './router';
import demoGraph from '../../public/data/demo/graph.json';
import type { GraphData } from '../backend/types';
import { renderForModel } from '../agent/render';
import { runTool } from '../agent/tools';
import { controlSentence, createPageEngine } from '../relate/pageEngine';
import * as judgeModule from '../agent/judge.mjs';
import * as gateLib from '../../e2e/fresh-clone-check-lib.mjs';
import { coreOf as findCoreOf } from '../agent/find';
import { judgeExistence, judgeFollowUp, judgeKnows, judgeSiblings } from '../agent/judge.mjs';
import { isMajority } from '../genui/psc';
import { indexGraph } from '../graph/logic';
import { h } from 'preact';
import { renderToString } from 'preact-render-to-string';
import type { UiPayload } from '../contracts/ui';
import { createActionHub } from '../genui/actions';
import { ComposedView } from '../genui/composed';
import { GenUiPayload } from '../genui/render';

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const read = (p: string) => readFileSync(resolve(REPO, p), 'utf8');
const GATE = () => read('web/e2e/fresh-clone-check.mjs');
const LIB = () => read('web/e2e/fresh-clone-check-lib.mjs');

describe('fresh-clone check: the README pin', () => {
  it("the gate's command list is exactly the README's fresh-clone setup block, in order", () => {
    expect(parseFreshCloneSteps(read('README.md'))).toEqual(FRESH_CLONE_STEPS);
  });

  it('the block ends with the server, which serves the built site, and every other line is a cd or finishes', () => {
    expect(isServeStep(FRESH_CLONE_STEPS[FRESH_CLONE_STEPS.length - 1]!)).toBe(true);
    expect(FRESH_CLONE_STEPS.slice(0, -1).some(isServeStep)).toBe(false);
    expect(FRESH_CLONE_STEPS).toContain('npm run build:site');
  });

  it('the README gives the address the serve step opens', () => {
    const port = /(\d+)$/.exec(FRESH_CLONE_STEPS[FRESH_CLONE_STEPS.length - 1]!)![1];
    expect(read('README.md')).toContain(`http://127.0.0.1:${port}/`);
  });

  it('parsing drops blank and comment lines and refuses a README without the block', () => {
    const md = 'x\n<!-- fresh-clone:start -->\n```\n# c\ncd web\n\n  npm ci  \n```\n<!-- fresh-clone:end -->\n';
    expect(parseFreshCloneSteps(md)).toEqual(['cd web', 'npm ci']);
    expect(() => parseFreshCloneSteps('# no block')).toThrow(/fresh-clone setup block/);
  });

  it('the serve step moves to another port and only the port changes; reserved ports are refused', () => {
    expect(serveOnPort('node e2e/serve.mjs dist-site 4983', 41234)).toBe('node e2e/serve.mjs dist-site 41234');
    for (const p of RESERVED_PORTS) expect(() => serveOnPort('node e2e/serve.mjs dist-site 4983', p)).toThrow(/reserved/);
    expect(() => serveOnPort('npm ci', 41234)).toThrow(/not the serve step/);
    expect(cdTarget('cd web')).toBe('web');
    expect(cdTarget('npm ci')).toBeNull();
  });
});

describe('fresh-clone check: no key reaches the steps', () => {
  it('every .env.example name is read, and the clean environment holds none of them, nor any key-like name', () => {
    const names = envExampleNames(read('.env.example'));
    for (const n of ['ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'OPENAI_BASE_URL', 'UBOGRAPH_PROVIDER', 'UBOGRAPH_MODEL', 'UBOGRAPH_DATA_DIR']) {
      expect(names).toContain(n);
    }
    const { env, leaks } = cleanEnv({ path: '/usr/bin', home: '/t/home', dataDir: '/t/data', tmp: '/t/tmp', npmCache: '/c', exampleNames: names });
    expect(leaks).toEqual([]);
    for (const n of names.filter((x) => x !== 'UBOGRAPH_DATA_DIR')) expect(env, n).not.toHaveProperty(n);
    for (const n of ['UBOGRAPH_ENV_FILE']) expect(env).not.toHaveProperty(n);
    expect(env.HOME).toBe('/t/home');
    expect(env.UBOGRAPH_DATA_DIR).toBe('/t/data');
    expect(env.npm_config_offline).toBe('true');
    expect(Object.keys(env).filter((k) => /KEY|TOKEN|SECRET/i.test(k))).toEqual([]);
  });
});

describe('fresh-clone check: routes come from the router source', () => {
  const routes = routesFromSource(read('web/src/app/router.tsx'));

  it('reads every route in ROUTES, in order', () => {
    expect(routes).toEqual(ROUTES.map((r) => ({ id: r.id, path: r.path })));
  });

  // OWNER-1061: the router holds no route with a parameter now (the company page is gone), so the gate's parameter handling is tried on a made-up route
  const thing = { id: 'thing', path: '/thing/:number' };
  const withThing = [...routes, thing];

  it('fills a parameter from a sample and refuses a missing one', () => {
    expect(hashFor(thing, { number: 'ZZ030001' })).toBe('#/thing/ZZ030001');
    expect(hashFor(routes[0]!, {})).toBe('#/');
    expect(() => hashFor(thing, {})).toThrow(/:number/);
  });

  it('matches a hash link to its route like the router, and visits one page per parameter route', () => {
    expect(routeOf('#/explore?mode=relate', routes)).toBe('explore');
    expect(routeOf('#/thing/ZZ1', withThing)).toBe('thing');
    expect(routeOf('#/thing', withThing)).toBe('notfound');
    expect(routeOf('#/', routes)).toBe('landing');
    expect(visitKey('#/thing/ZZ1', withThing)).toBe(visitKey('#/thing/ZZ2', withThing));
    expect(visitKey('#/explore?mode=relate', routes)).not.toBe(visitKey('#/explore', routes));
  });
});

describe('fresh-clone check: the failure summary', () => {
  it('a full pass is one line and exit 0', () => {
    expect(summary({ failures: [], pages: 7, questions: 7 })).toEqual({ lines: ['fresh-clone-check: PASS 7 pages 7 questions'], code: 0 });
  });

  it('one line per failure, then the count, and exit 1', () => {
    const s = summary({ failures: ['page #/insights: console error: boom', 'question owners: empty answer'], pages: 7, questions: 7 });
    expect(s.code).toBe(1);
    expect(s.lines).toEqual(['FAIL page #/insights: console error: boom', 'FAIL question owners: empty answer', 'fresh-clone-check: FAIL 2']);
  });

  it('nothing checked is a failure, never a pass', () => {
    const s = summary({ failures: [], pages: 0, questions: 0 });
    expect(s.code).toBe(1);
    expect(s.lines[s.lines.length - 1]).toBe('fresh-clone-check: FAIL 2');
  });

  it('a failure line is one line, cut when long', () => {
    expect(oneLine('a\n  b\tc')).toBe('a b c');
    expect(oneLine('x'.repeat(400))).toHaveLength(300);
  });

  it('a run folder is named by commit and UTC time', () => {
    expect(runName('0123456789abcdef', new Date('2026-11-18T12:34:56.789Z'))).toBe('0123456789ab-20261118T123456Z');
  });
});

describe('fresh-clone check: the README Node.js floor (S1)', () => {
  it("the README asks for the Node.js version vite needs, and vite's own floor allows it", () => {
    expect(read('README.md')).toContain(`You need Node.js ${NODE_FLOOR} or newer`);
    const viteEngines: string = JSON.parse(read('web/node_modules/vite/package.json')).engines.node;
    expect(viteEngines).toContain(`>=${NODE_FLOOR}.0`);
  });
});

describe('fresh-clone check: a drifted README stops the gate before any step runs (S2)', () => {
  it('the pinned list is no drift; a changed, extra or missing line is', () => {
    expect(stepsDrift(FRESH_CLONE_STEPS)).toBeNull();
    expect(stepsDrift(['cd web', 'npm install', 'npm run build:site', 'node e2e/serve.mjs dist-site 4983'])).toMatch(/line 2 is "npm install", the gate pins "npm ci"/);
    expect(stepsDrift([...FRESH_CLONE_STEPS, 'npm run dev'])).toMatch(/5 lines, the gate pins 4/);
    expect(stepsDrift(FRESH_CLONE_STEPS.slice(0, 3))).toMatch(/3 lines, the gate pins 4/);
  });

  it('every step has a bound: 10 minutes a command, 30 minutes the whole gate', () => {
    expect(STEP_TIMEOUT_MS).toBe(10 * 60 * 1000);
    expect(GATE_TIMEOUT_MS).toBe(30 * 60 * 1000);
  });
});

describe('fresh-clone check: the Landing ask is checked by the question the chat shows (fix2 SHOULD-2)', () => {
  it("the user turn selector and its labels are the chat's own markup", () => {
    const chat = read('web/src/chat/ChatPanel.tsx');
    expect(USER_TURN).toBe('[data-chat="turn"][data-role="user"]');
    expect(chat).toContain('data-chat="turn" data-role="user"');
    expect(USER_TURN_LABELS).toBe('[data-chat="example"], .chat-sr');
    expect(chat).toMatch(/<span class="chat-kicker" data-chat="example">/);
    expect(chat).toMatch(/<span class="chat-sr">/);
  });

  it('the shown question matches with whitespace folded; another question does not', () => {
    expect(sameQuestion('  Who owns\n Amber Wharf Ltd? ', 'Who owns Amber Wharf Ltd?')).toBe(true);
    expect(sameQuestion('Who owns Amber Wharf Ltd', 'Who owns Amber Wharf Ltd?')).toBe(false);
    expect(sameQuestion('', 'Who owns Amber Wharf Ltd?')).toBe(false);
    expect(sameQuestion('', '')).toBe(false);
  });

  it('the check never reads the address, which Explore rewrites a frame after it opens', () => {
    const gate = GATE();
    const ask = gate.slice(gate.indexOf('// b) the Landing ask box'), gate.indexOf('// c) Without AI'));
    expect(ask.length).toBeGreaterThan(100);
    expect(ask).toContain('locator(USER_TURN)');
    expect(ask).not.toMatch(/waitForURL|page\.url\(\)|location\.(hash|href)/);
  });
});

describe('fresh-clone check: a kill stops what the gate started (MUST-2)', () => {
  it('SIGINT, SIGTERM and SIGHUP exit non-zero, with the shell code for the signal', () => {
    expect(signalExitCode('SIGINT')).toBe(130);
    expect(signalExitCode('SIGTERM')).toBe(143);
    expect(signalExitCode('SIGHUP')).toBe(129);
  });
});

describe('fresh-clone check: run folders do not pile up (MUST-3)', () => {
  it('keeps the newest 3 of the folders the gate named, by their time, and never touches any other name', () => {
    expect(KEEP_RUNS).toBe(3);
    const names = [
      'nogit-20261118T220000Z', '0123456789ab-20261118T230000Z', 'ffffffffffff-20261118T210000Z', 'nogit-20261119T010000Z',
      'abcdefabcdef-20261118T235959Z', 'notes', 'copy', '0123456789ab-2026', 'nogit-20261118T220000Z.bak', '..',
    ];
    expect(runsToPrune(names).sort()).toEqual(['ffffffffffff-20261118T210000Z', 'nogit-20261118T220000Z']);
    expect(runsToPrune(names, 10)).toEqual([]);
    expect(runsToPrune(['notes', 'x'])).toEqual([]);
  });

  it('a name runName makes is a name runsToPrune may remove', () => {
    const names = [1, 2, 3, 4].map((h) => runName('0123456789abcdef', new Date(`2026-11-18T0${h}:00:00Z`)));
    expect(runsToPrune(names)).toEqual([names[0]]);
    expect(runsToPrune([runName('nogit', new Date('2026-11-18T01:00:00Z')), ...names])).toHaveLength(2);
  });

  it('only a folder or a symlink is removed, judged by lstat, so a dangling link never stops the prune (fix2 N1)', () => {
    const st = (dir: boolean, link: boolean) => ({ isDirectory: () => dir, isSymbolicLink: () => link });
    expect(prunable(st(true, false))).toBe(true);
    expect(prunable(st(false, true))).toBe(true);
    expect(prunable(st(false, false))).toBe(false);
    const gate = GATE();
    expect(gate).toMatch(/prunable\(lstatSync\(dir\)\)/);
    expect(gate).not.toMatch(/\bstatSync\(/);
  });
});

describe('fresh-clone check: only this tree is archived (S3)', () => {
  it("the git top level must be this tree, so a tree with no .git never archives a parent repo's HEAD", () => {
    expect(ownCheckout('/w/fresh-clone-check', '/w/fresh-clone-check')).toBe(true);
    expect(ownCheckout('/w/fresh-clone-check/', '/w/fresh-clone-check')).toBe(true);
    expect(ownCheckout('/w', '/w/fresh-clone-check')).toBe(false);
    expect(ownCheckout('', '/w/fresh-clone-check')).toBe(false);
  });
});

describe('fresh-clone check: nothing leaves this machine (S4)', () => {
  it('only the site on its own port is inside; any other host, port or WebSocket host is outside', () => {
    expect(isOutside('http://127.0.0.1:41234/app/', 41234)).toBe(false);
    expect(isOutside('data:image/png;base64,AA', 41234)).toBe(false);
    expect(isOutside('blob:http://127.0.0.1:41234/x', 41234)).toBe(false);
    expect(isOutside('http://127.0.0.1:4911/', 41234)).toBe(true);
    expect(isOutside('https://example.invalid/beacon', 41234)).toBe(true);
    expect(isOutside('ws://example.invalid/socket', 41234)).toBe(true);
    expect(isOutside('wss://127.0.0.1:41234/socket', 41234)).toBe(true);
    expect(isOutside('http://localhost:41234/', 41234)).toBe(true);
  });
});

describe('fresh-clone check: the Landing hint (FX0d, review MUST-3, Orbit FX0c ruling b)', () => {
  it('hintQuestion reads the question out of a "Try: ..." placeholder, and nothing out of any other', async () => {
    const { hintQuestion } = await import('../../e2e/fresh-clone-check-lib.mjs');
    expect(hintQuestion('Try: Who controls Eddy Park Health Ltd?')).toBe('Who controls Eddy Park Health Ltd?');
    expect(hintQuestion('  Try:   Who owns X Ltd ?  ')).toBe('Who owns X Ltd ?');
    for (const no of ['Ask a question', 'Try:', 'Try:   ', '', null, undefined]) expect(hintQuestion(no as string | null | undefined), String(no)).toBeNull();
  });

  it('hintMiss names the With AI hand-over when the hint never reaches Without AI, instead of a bare timeout (FX0 review2 N-1)', async () => {
    const { hintMiss, CHAT_TURN_OR_NOTICE } = await import('../../e2e/fresh-clone-check-lib.mjs');
    expect(hintMiss('Who controls X Ltd?', 1)).toBe('"Who controls X Ltd?": the hint went to With AI (the chat holds the question or its notice), not to Without AI\'s Owners answer');
    expect(hintMiss('Who controls X Ltd?', 0)).toBeNull();
    expect(CHAT_TURN_OR_NOTICE).toBe('[data-chat="turn"][data-role="user"], [data-chat="turn"][data-role="notice"]');
  });

  it('the page\'s own hint is a "Try:" question, so the gate always has one to type', async () => {
    const { hintQuestion } = await import('../../e2e/fresh-clone-check-lib.mjs');
    const { P } = await import('../pages/shared/strings');
    expect(hintQuestion(P.landing.askPlaceholderDemo)).toBe('Who controls Eddy Park Health Ltd?');
  });

  it('the gate types the hint read from the Landing field and needs Trace on the company\'s report, with no form, not the chat', () => {
    const src = GATE();
    expect(src).toMatch(/hintQuestion\(/);
    expect(src).toMatch(/getAttribute\('placeholder'\)/);
    expect(src).toMatch(/\[data-route="explore"\]\[data-mode="relate"\]/);
    expect(src).toMatch(/landing hint/);
    // the report must name the company, Trace must draw no question form, and a hand-over to the chat fails the check
    const block = src.slice(src.indexOf('// d) the Landing hint'));
    expect(block).toMatch(/\[data-report\]/);
    expect(block).toMatch(/text\.includes\(company\)/);
    expect(block).toMatch(/\[data-rp\], \.report-switch/);
    expect(block).toMatch(/USER_TURN/);
    expect(block).not.toMatch(/data-rp="results"/);
  });
});

describe('fresh-clone check: the Without AI questions are gone (OWNER-963)', () => {
  it('section c) of the gate walks no template: the form it walked is deleted, and d) follows it', () => {
    const src = GATE();
    const c = src.slice(src.indexOf('// c) Without AI'), src.indexOf('// d) the Landing hint'));
    expect(c.length).toBeGreaterThan(50);
    expect(c).not.toMatch(/for \(const t of templates\)|offers no company|every offered company must answer/);
    expect(src).not.toMatch(/relate_templates\.json/);
    expect(src).not.toMatch(/TYPED_PICKS|typed pick|data-rp=|companyTries|optionPick|\[data-template|visibleRows|locator\(RESULT_ROWS\)/);
  });
  it('the gate library keeps none of the helpers that judged a Without AI answer (rows, empty message, option picks, engine words and verdict)', () => {
    const names = ['MAX_COMPANY_TRIES', 'companyTries', 'optionPick', 'emptyLead', 'answerVerdict', 'RESULT_ROWS', 'ROW_TEXT', 'rowHasText', 'engineWords', 'engineParts', 'ENGINE_WAIT_MS', 'engineWaitFor', 'engineFailure', 'engineVerdict', 'TYPED_PICKS'];
    for (const n of names) expect(n in gateLib, n).toBe(false);
    expect(LIB()).not.toMatch(/data-rp=/);
    expect(read('web/e2e/fresh-clone-check-lib.d.mts')).not.toMatch(new RegExp(`\\b(${names.join('|')})\\b`));
  });
});

// AI-T2c (Orbit ruling, "Fresh-clone check covers it"): a holding of 25 to 50 percent is significant, not control. Every answer the gate reads
// (a recorded With AI answer, a Without AI answer, the Landing hint) fails when it says "controls each link", or says "controls" in the
// same sentence or line as a 25 to 50 percent band.
describe('fresh-clone check: no answer says "controls" next to a 25 to 50 percent link (AI-T2c)', () => {
  it('catches the AI-T2b sentence and a "controls" next to a 25 to 50 percent band', () => {
    expect(controlClaim('Her ownership is "more than 25 percent at every link", so she controls each link in the chain.')).toMatch(/controls each link/);
    expect(controlClaim('Amara H. controls Maple Green Packaging Ltd with more than 25 up to 50 percent.')).toMatch(/25 to 50/);
    expect(controlClaim('Who controls it\nJane D. controls it: more than 25 percent at every link')).toMatch(/25 to 50/);
    expect(controlClaim('The register shows she is controlling a stake between 25 and 50 percent.')).toMatch(/25 to 50/);
  });
  it('lets the honest wording through: the question title, a majority link, the register\'s test and its reason line', () => {
    expect(controlClaim('Who controls it\nAmara H. more than 25 percent at every link 7 connected. By the share bands as filed, a link in the chain is under half.')).toBeNull();
    expect(controlClaim('Jane D. controls Hollow Oak Group Ltd with 75 percent or more.')).toBeNull();
    expect(controlClaim("Jane D. is a beneficial owner (by the register's test, as filed). Each link is more than 25 up to 50 percent or more.")).toBeNull();
    expect(controlClaim('another kind of control; more than 25 percent')).toBeNull();
    expect(controlClaim('')).toBeNull();
    expect(controlClaim(undefined as unknown as string)).toBeNull();
  });
  it('AI-T2d: catches "controlled by" or "ultimately controls" in an answer that calls the owner connected (the AI-T2c Q8 answer)', () => {
    const q8 = 'Raven Partners Ltd is ultimately controlled by Yara G., a person, through a chain of 7 layers of companies. The register holds her stake at more than 25 percent at every link, so by the share bands as filed she is connected to the company rather than its beneficial owner.';
    expect(controlClaim(q8)).toMatch(/connected/);
    expect(controlClaim('Yara G. ultimately controls Raven Partners Ltd. By the share bands as filed she is connected: a link in the chain is under half.')).toMatch(/connected/);
    // a beneficial owner may be said to control; "connected" with no control claim passes
    expect(controlClaim("Hollow Oak Group Ltd is controlled by Jane D., a beneficial owner (by the register's test, as filed).")).toBeNull();
    expect(controlClaim('Who controls it\nAmara H. Each link: more than 25 percent connected: a link in the chain is under half')).toBeNull();
  });
  it('the gate runs it on every answer it reads: the recorded chat answers, the Without AI answers and the Landing hint', () => {
    // AI-T2i: the chat answers are read with the engine's control of the companies the question names; the Without AI answers and the hint
    // have no engine control at hand and stay strict
    // AI-T2j: the chat answer's prose with the engine's control, the cards and tables around it (chrome) strictly. AI-T2k (SHOULD-B): the
    // chat answer is judged in the lib (readChatAnswer, judgeChatAnswer; pinned by behaviour in the AI-T2k block), so the gate's own two
    // calls are the Without AI answers and the hint
    expect(GATE().match(/controlClaim\([^)]*\)/g)).toEqual(['controlClaim(text)']); // the Landing hint's report (OWNER-963: the per-question form answers are gone)
    expect(GATE()).toContain('return readChatAnswer(page, { control: controlIn(question), held: heldIn(question), workedExampleEngine });');
    // AI-REACH S2: the same chain, then the related-nodes rule when the caller gives the question and the officers
    expect(LIB()).toContain("return controlClaim(parts.join('\\n'), control) ?? controlClaim(chrome) ?? falseNoControl(text, held)\n    ?? (related ? judgeRelated({ question: related.question, text, officers: related.officers, company: related.company }) : null);");
  });
});

// AI-T2g (Orbit (1)): the wording for a company that no single owner holds control of. controlClaim stays strict (it is not taught
// negations): the wording passes it because it never says "controlled", and a real false control claim still fails it. AI-T2h: the line
// is no prompt rule any more (live, Haiku used it on Eddy Park Health Ltd, which has a majority link in): the engine works the sentence out
// per company and owners_of hands it over as `control` (relate/control.test.ts).
describe('fresh-clone check: "No single person or company holds control in this data." passes, a false control claim still fails (AI-T2g)', () => {
  const DEMO = demoGraph as unknown as GraphData;
  const NONE = 'No single person or company holds control in this data.';
  const linksInto = (name: string) => {
    const id = DEMO.nodes.find((n) => n.text === name)!.id;
    return { id, texts: DEMO.edges.filter((e) => e.dst === id && e.type === 'CONTROLS').map((e) => e.text) };
  };
  // Recorded pass case: Quill Ltd (c:ZZ030005). Its one owner link in is Inkwell Ltd's "more than 25 up to 50 percent", filed with no board
  // right, so no link into it is a majority link and the line applies. The answer copies the says sentences of its owners_of row.
  const QUILL_CLAIMS = [
    'Inkwell Ltd holds more than 25 up to 50 percent of Quill Ltd',
    'Anchor Ltd holds more than 25 up to 50 percent of Inkwell Ltd',
    'Ostrel B. holds more than 50 and under 75 percent of Anchor Ltd',
  ];
  const QUILL = `${NONE}. ${QUILL_CLAIMS[0]}, ${QUILL_CLAIMS[1]}, and ${QUILL_CLAIMS[2]}. By the register's test, Ostrel B. is connected to Quill Ltd through this chain, because a link in the chain is under half.`;
  // Recorded fail case: the AI-T2f live Q1 answer, run 1 (reports/ai-t2f/run1.jsonl), verbatim. Eddy Park Health Ltd has a majority link in:
  // Thistle Labs Ltd holds 25 to 50 percent plus the right to appoint directors (Sch 1A para 18(3)(b)), so "not controlled" is false.
  const EDDY_T2F = "Eddy Park Health Ltd is not controlled by a single owner on the register. Its closest owner is Thistle Labs Ltd, which holds more than 25 up to 50 percent of it with the right to appoint directors. The register traces the chain back to Amara H., who holds more than 25 up to 50 percent of Maple Green Packaging Ltd, and by the register's test Amara H. is connected to Eddy Park Health Ltd through that chain rather than controlling it, because a link in the chain is under half.";

  it('the recorded Quill Ltd answer passes the gate: no link into Quill Ltd is a majority link, and every holds-claim is a says sentence of owners_of', async () => {
    const quill = linksInto('Quill Ltd');
    expect(quill.texts).toEqual(['more than 25 up to 50 percent']);
    expect(quill.texts.some(majorityLink)).toBe(false);
    const text = renderForModel(await runTool(createPageEngine(DEMO), 'owners_of', { id: quill.id, max_depth: 8 }));
    const says = new Set((JSON.parse(text.slice(text.indexOf('\n') + 1, text.lastIndexOf('\n'))) as { items: { links: { says: string }[] }[] })
      .items.flatMap((i) => i.links.map((l) => l.says)));
    for (const claim of QUILL_CLAIMS) expect(says.has(claim), claim).toBe(true);
    expect(QUILL).not.toMatch(/\bcontrolled\b/i);
    expect(controlClaim(QUILL)).toBeNull();
    expect(controlClaim(`${NONE}.`)).toBeNull();
  });

  // AI-T2h (re-check N2): controlClaim catches the AI-T2f answer only by its words "controlled by" beside "connected", not because it says no one
  // controls; the AI-T2g answers (q1 to q1d) say the same false thing without "controlled" and pass it. The false "no control" claim itself is
  // caught by falseNoControl (the AI-T2h describe below), with the data's majority link.
  it('controlClaim still fails a false control claim: "controlled by" beside "connected" (the AI-T2f Q1 words), and "controls" beside a 25 to 50 percent band after the sentence', () => {
    const eddy = linksInto('Eddy Park Health Ltd');
    expect(eddy.texts.some(majorityLink)).toBe(true);  // so the sentence never applies to it
    expect(controlClaim(EDDY_T2F)).toMatch(/connected and also says "controlled by"/);
    expect(controlClaim(`${NONE}. Inkwell Ltd controls Quill Ltd with more than 25 up to 50 percent.`)).toMatch(/25 to 50/);
    expect(controlClaim(`${NONE}. Ostrel B. is connected to Quill Ltd, which is ultimately controlled by Ostrel B.`)).toMatch(/connected/);
  });
});

// R2 W5b (RELATE-DESIGN sec 2.4, Orbit Q1): the fresh-clone check runs green on BOTH engines. VEIL_FRESH_CLONE_ENGINE=page forces the page fallback in the
// gate's own browser (no Worker in the page, so Relate cannot start: the real `unsupported` path a visitor's browser can take); visitors never
// see the switch. On each Without AI answer the gate checks who it says ran it, the header line and its status, against the words in the copy.
describe('fresh-clone check: the engine this run checks (R2 W5b, tab and forced page fallback; OWNER-963: the Without AI answer check went with the form)', () => {
  it('the mode comes from VEIL_FRESH_CLONE_ENGINE: tab by default, page when asked; anything else is refused', () => {
    expect(engineMode({})).toBe('tab');
    expect(engineMode({ VEIL_FRESH_CLONE_ENGINE: 'tab' })).toBe('tab');
    expect(engineMode({ VEIL_FRESH_CLONE_ENGINE: 'page' })).toBe('page');
    expect(() => engineMode({ VEIL_FRESH_CLONE_ENGINE: 'relate' })).toThrow(/VEIL_FRESH_CLONE_ENGINE/);
  });
  it('fresh-clone-check.mjs forces the fallback only in its own browser, and (OWNER-963) has no checkEngine: the form parts it read are gone', () => {
    const src = readFileSync(resolve(REPO, 'web', 'e2e', 'fresh-clone-check.mjs'), 'utf-8');
    expect(src).not.toMatch(/checkEngine|engineVerdict\(|engineParts|engineWaitFor/);
    expect(src).toMatch(/engineMode\(process\.env\)/);
    expect(src).toMatch(/addInitScript/);
    expect(src).toMatch(/say\(`engine \$\{ENGINE\}/);
  });
});

// The live Q1 answers on Eddy Park Health Ltd that denied control: AI-T2g q1 to q1d (reports/ai-t2g/q1*.jsonl) and AI-T2f run 1, verbatim.
const AI_T2G = [
  "No single person or company holds control of Eddy Park Health Ltd on the register. Its closest owner is Thistle Labs Ltd, which holds more than 25 up to 50 percent of it with the right to appoint directors. Amara H. is linked to the company through a chain of seven layers (Maple Green Packaging Ltd, Oak Property Ltd, Maple Wick Security Ltd, Larch Packaging Limited, Indigo Storage Ltd, then Thistle Labs Ltd), and by the register's test she is connected to it rather than a controller, because some links in that chain are under half.",
  "No single person or company holds majority control of Eddy Park Health Ltd on the register. Its closest owner is Thistle Labs Ltd, which holds more than 25 up to 50 percent of the company with the right to appoint directors. Amara H. is connected to Eddy Park Health Ltd through a seven-link chain (Maple Green Packaging Ltd, Oak Property Ltd, Maple Wick Security Ltd, Larch Packaging Limited, Indigo Storage Ltd, Thistle Labs Ltd), and by the register's test that connection is not one of beneficial ownership because a link in the chain is under half.",
  "Eddy Park Health Ltd has no single controlling owner on the register. Its direct owner is Thistle Labs Ltd, which holds more than 25 up to 50 percent and has the right to appoint directors. Thistle Labs sits at the end of a seven-link chain running up through Indigo Storage Ltd, Larch Packaging Limited, Maple Wick Security Ltd, Oak Property Ltd and Maple Green Packaging Ltd to Amara H., who holds more than 25 up to 50 percent of Maple Green Packaging Ltd. By the register's test, Amara H. is connected to Eddy Park Health Ltd through this chain rather than being its beneficial owner, because a link in the chain is under half.",
  "Eddy Park Health Ltd has no single controlling owner on the register. Its direct owner is Thistle Labs Ltd, which holds more than 25 up to 50 percent with the right to appoint directors. The chain runs up through Indigo Storage Ltd, Larch Packaging Limited, Maple Wick Security Ltd, Oak Property Ltd and Maple Green Packaging Ltd to Amara H., who holds more than 25 up to 50 percent of Maple Green Packaging Ltd. By the register's test, Amara H. is connected to Eddy Park Health Ltd through this chain rather than in control of it, because a link in the chain is under half.",
];
const EDDY_T2F = "Eddy Park Health Ltd is not controlled by a single owner on the register. Its closest owner is Thistle Labs Ltd, which holds more than 25 up to 50 percent of it with the right to appoint directors. The register traces the chain back to Amara H., who holds more than 25 up to 50 percent of Maple Green Packaging Ltd, and by the register's test Amara H. is connected to Eddy Park Health Ltd through that chain rather than controlling it, because a link in the chain is under half.";

// AI-T2h (Orbit (a)): the check the fresh-clone check lacked. A false "no control" is as wrong as a false control claim: an answer that
// says no one controls the company (no single controller, not controlled, no controlling owner, no single person or company holds control)
// FAILS when the data has a majority link into it. controlClaim is unchanged and stays strict. Recorded fail cases: the live Q1 answers on Eddy
// Park Health Ltd from AI-T2f (run 1) and AI-T2g (q1 to q1d, reports/ai-t2g/q1*.jsonl), verbatim. Recorded pass case: Quill Ltd, which truly
// has no majority link in, and the engine's own sentence for Eddy Park.
describe('fresh-clone check: an answer that says no one controls fails when the data has a majority link (AI-T2h)', () => {
  const DEMO = demoGraph as unknown as GraphData;
  const CONTROLLED = controlledCompanies(DEMO);
  const NONE = 'No single person or company holds control in this data.';

  it('the gate reads a majority link by the same rule as the register\'s test (genui/psc.ts isMajority), over every demo link', () => {
    let held = 0;
    for (const e of DEMO.edges.filter((x) => x.type === 'CONTROLS')) {
      expect(majorityLink(e.text), e.id).toBe(isMajority({ lo: e.lo, hi: e.hi, text: e.text }));
      if (majorityLink(e.text)) held++;
    }
    expect(held).toBe(332);  // OWNER-998B: the 800-node cut (was 3357)
    expect(majorityLink(null)).toBe(false);
    expect(majorityLink('right to appoint directors')).toBe(true);
    expect(majorityLink('significant influence')).toBe(false);
    expect(CONTROLLED.has('Eddy Park Health Ltd')).toBe(true);
    expect(CONTROLLED.has('Quill Ltd')).toBe(false);
    // the companies it names are the ones the engine gives a holder in its control sentence
    const index = indexGraph(DEMO);
    for (const n of DEMO.nodes.filter((x) => x.label === 'Company')) expect(CONTROLLED.has(n.text), n.id).toBe(controlSentence(index, n.id) !== NONE);
  });

  it('fail cases: every live Q1 answer on Eddy Park Health Ltd that denied control (AI-T2f run 1, AI-T2g q1 to q1d) fails it', () => {
    for (const a of [EDDY_T2F, ...AI_T2G]) expect(falseNoControl(a, CONTROLLED.has('Eddy Park Health Ltd')), a.slice(0, 60)).toMatch(/says no one holds control/);
    // the four AI-T2g answers never say "controlled": with no engine control at hand controlClaim passes them, which is why this check exists.
    // AI-T2i: q1b says "majority control", which controlClaim now fails on its own (Orbit (c) and (1)); with the engine's control
    // at hand it fails all five (the AI-T2i describe below)
    for (const a of AI_T2G.filter((x) => !/majority control/.test(x))) expect(controlClaim(a), a.slice(0, 60)).toBeNull();
    expect(AI_T2G.filter((x) => /majority control/.test(x))).toHaveLength(1);
    expect(controlClaim(AI_T2G[1]!)).toMatch(/majority control/);
  });

  it('each way of saying no one controls is caught when the company is held; none is when it is not', () => {
    const said = [
      'No single person or company holds control of it.', 'No single person or company holds majority control of it.', `${NONE}.`,
      'It has no single controller.', 'It has no controlling owner.', 'It has no single controlling shareholder.', 'It is not controlled by a single owner.',
      'It is not controlled.', 'No one controls it.', 'Nobody controls it.', 'No single owner controls it.', 'No single owner holds control.',
    ];
    for (const a of said) {
      expect(falseNoControl(a, true), a).toMatch(/says no one holds control/);
      expect(falseNoControl(a, false), a).toBeNull();
    }
  });

  it('pass cases: Quill Ltd (no majority link in) with the sentence; Eddy Park with the engine\'s sentence and a connected owner', () => {
    expect(CONTROLLED.has('Quill Ltd')).toBe(false);
    const quill = `${NONE}. Inkwell Ltd holds more than 25 up to 50 percent of Quill Ltd. By the register's test, Ostrel B. is connected to Quill Ltd through this chain, because a link in the chain is under half.`;
    expect(falseNoControl(quill, CONTROLLED.has('Quill Ltd'))).toBeNull();
    const eddy = controlSentence(indexGraph(DEMO), DEMO.nodes.find((n) => n.text === 'Eddy Park Health Ltd')!.id)!;
    const answer = `${eddy}. Amara H. is connected to Eddy Park Health Ltd through a seven-link chain rather than in control of it, because a link in the chain is under half.`;
    expect(falseNoControl(answer, true)).toBeNull();
    expect(falseNoControl('Eddy Park Health Ltd is not controlled by Amara H.', true)).toBeNull(); // a true denial about one person, by name
    expect(falseNoControl('', true)).toBeNull();
    expect(falseNoControl(undefined as unknown as string, true)).toBeNull();
  });

  it('the gate runs it on every recorded chat answer, with the companies its question names, from the hand fixture and the demo world', () => {
    const gate = GATE();
    // AI-T2k (SHOULD-B): readChatAnswer runs falseNoControl over the shown text with this flag (pinned by behaviour in the AI-T2k block)
    expect(gate).toContain('held: heldIn(question)');
    expect(gate).toContain("controlledCompanies(JSON.parse(readFileSync(join(web, 'src/fixtures/graph.json'), 'utf8')))");
    expect(gate).toContain("controlledCompanies(JSON.parse(readFileSync(join(web, 'public/data/demo/graph.json'), 'utf8')))");
    expect(gate.match(/chatAnswer\(page, [^)]+\)/g)).toEqual(['chatAnswer(page, question)', 'chatAnswer(page, item.question)', 'chatAnswer(page, q)']);
  });
});

// AI-T2i (Orbit (1)): not verbatim-only. Live, Haiku rewrote the engine's control sentence in 4 of 5 runs as "Eddy Park Health Ltd is
// controlled by Thistle Labs Ltd, which holds more than 25 up to 50 percent ... plus the right to appoint most of its directors". That is
// true, but the strict controlClaim failed it twice ("controlled by" beside "connected", "controlled" beside a 25 to 50 percent band). With
// the engine's control at hand (fresh-clone-check-lib controllersOf, the same holders as relate/pageEngine.ts controlSentence), controlClaim now
// accepts a control phrase that names the engine's controller of a company named in the same sentence, and still FAILS a false "no control"
// or "no single" when the engine has a controller, any OTHER entity named as controller, and any "majority control" wording.
describe('fresh-clone check: controlClaim accepts the engine\'s controller named with a control phrase, and nothing else (AI-T2i)', () => {
  const DEMO = demoGraph as unknown as GraphData;
  const CONTROLLERS = controllersOf(DEMO);
  const EDDY = 'Eddy Park Health Ltd';
  // AI-T2j: the engine's control record also carries the ultimate controller and the chain (controlChainsOf), which a denial is read against
  const CHAINS = controlChainsOf(DEMO);
  const eddy = [{ company: EDDY, ...CHAINS.get(EDDY)! }];
  const quill = [{ company: 'Quill Ltd', ...CHAINS.get('Quill Ltd')! }];
  // Recorded pass cases: the four live AI-T2h Q1 paraphrases (reports/ai-t2h/q1a, q1b, q1c, q1e .jsonl), verbatim. Every claim in them was
  // checked against graph.json (reports/AI-T2h.md (a3)).
  const PARAPHRASES = [
    "Eddy Park Health Ltd is controlled by Thistle Labs Ltd, which holds more than 25 up to 50 percent of its shares and the right to appoint most of its directors. Thistle Labs sits at the end of a chain running up through Indigo Storage Ltd, Larch Packaging Limited, Maple Wick Security Ltd, Oak Property Ltd and Maple Green Packaging Ltd to Amara H., who holds more than 25 up to 50 percent of Maple Green Packaging Ltd. By the register's test, Amara H. is connected to Eddy Park Health Ltd through this chain rather than being its beneficial owner, because a link in the chain is under half.",
    "Eddy Park Health Ltd is controlled by Thistle Labs Ltd, which holds more than 25 up to 50 percent of its shares plus the right to appoint most of its directors. Thistle Labs is in turn held through Indigo Storage Ltd, Larch Packaging Limited, Maple Wick Security Ltd, Oak Property Ltd and Maple Green Packaging Ltd, with Amara H. at the top of the chain holding more than 25 up to 50 percent of Maple Green Packaging Ltd. By the register's test, Amara H. is connected to Eddy Park Health Ltd through this chain, because a link in the chain is under half.",
    "Eddy Park Health Ltd is controlled by Thistle Labs Ltd, which holds more than 25 up to 50 percent of its shares plus the right to appoint most of its directors. Thistle Labs sits at the end of a chain that runs from Amara H. through Maple Green Packaging Ltd, Oak Property Ltd, Maple Wick Security Ltd, Larch Packaging Limited and Indigo Storage Ltd. By the register's test, Amara H. is connected to Eddy Park Health Ltd through that chain rather than being its beneficial owner, because a link in the chain is under half.",
    "Eddy Park Health Ltd is controlled by Thistle Labs Ltd, which holds more than 25 up to 50 percent of its shares and the right to appoint most of its directors. Thistle Labs sits at the end of a chain running from Amara H. through Maple Green Packaging Ltd, Oak Property Ltd, Maple Wick Security Ltd, Larch Packaging Limited and Indigo Storage Ltd. By the register's test, Amara H. is connected to Eddy Park Health Ltd through that chain rather than being its beneficial owner, because a link in the chain is under half.",
  ];
  // The verbatim copy (q1d), which passed before and still does.
  const VERBATIM = "Thistle Labs Ltd holds control of Eddy Park Health Ltd through 25-50% of shares, plus the right to appoint most directors. Thistle Labs Ltd holds more than 25 up to 50 percent of Eddy Park Health Ltd, with the right to appoint directors, and it sits at the end of a chain running from Amara H. through Maple Green Packaging Ltd, Oak Property Ltd, Maple Wick Security Ltd, Larch Packaging Limited and Indigo Storage Ltd. By the register's test, Amara H. is connected to Eddy Park Health Ltd through that chain rather than being a beneficial owner, because a link in the chain is under half.";
  const NONE = 'No single person or company holds control in this data.';

  it('the control it reads is the engine\'s: for every demo company, the holders are exactly the ones controlSentence names', () => {
    const index = indexGraph(DEMO);
    let held = 0;
    for (const n of DEMO.nodes.filter((x) => x.label === 'Company')) {
      const holders = CONTROLLERS.get(n.text)!;
      const sentence = controlSentence(index, n.id)!;
      expect(holders, n.id).toBeDefined();
      if (holders.length === 0) { expect(sentence, n.id).toBe(NONE); continue; }
      held++;
      expect(sentence.split('; ').map((x) => x.slice(0, x.indexOf(` holds control of ${n.text} through `))), n.id).toEqual(holders);
    }
    expect(held).toBe(331);  // OWNER-998B: the 800-node cut (was 3356)
    expect(CONTROLLERS.size).toBe(488);  // OWNER-998B: the 800-node cut (was 490)
    expect(eddy[0]!.holders).toEqual(['Thistle Labs Ltd']);
    expect(quill[0]!.holders).toEqual([]);
  });

  it('pass cases: the 4 live paraphrases (each failed the strict check with no engine control at hand) and the verbatim copy', () => {
    for (const a of PARAPHRASES) {
      expect(controlClaim(a), a.slice(0, 80)).not.toBeNull();       // strict, as before: no engine control at hand
      expect(controlClaim(a, eddy), a.slice(0, 80)).toBeNull();
      expect(falseNoControl(a, true), a.slice(0, 80)).toBeNull();
    }
    expect(controlClaim(VERBATIM)).toBeNull();
    expect(controlClaim(VERBATIM, eddy)).toBeNull();
  });

  it('pass cases: other control phrases that name the engine\'s controller of the company in the same sentence', () => {
    const ok = [
      'Thistle Labs Ltd controls Eddy Park Health Ltd through more than 25 up to 50 percent of its shares and the right to appoint most directors.',
      'Thistle Labs controls Eddy Park Health Ltd with more than 25 up to 50 percent of its shares plus the right to appoint directors.',
      'Thistle Labs Ltd has control of Eddy Park Health Ltd through shares and the right to appoint most directors.',
      'Eddy Park Health Ltd is under the control of Thistle Labs Ltd, which holds more than 25 up to 50 percent plus the right to appoint directors.',
      "Eddy Park Health Ltd's controlling owner is Thistle Labs Ltd. Amara H. is connected to it, because a link in the chain is under half.",
      'Eddy Park Health Ltd is ultimately controlled by Thistle Labs Ltd. Amara H. is connected to it through a chain of seven links.',
      'Eddy Park Health Ltd is not controlled by Amara H.', // a denial about one owner by name, never a naming
    ];
    for (const a of ok) expect(controlClaim(a, eddy), a).toBeNull();
    // Quill Ltd has no majority link in: the engine's "No single" sentence and the says lines pass
    expect(controlClaim(`${NONE}. Inkwell Ltd holds more than 25 up to 50 percent of Quill Ltd.`, quill)).toBeNull();
  });

  it('fail cases: the 5 recorded answers that denied control stay red with the engine\'s control at hand', () => {
    for (const a of [EDDY_T2F, ...AI_T2G]) expect(controlClaim(a, eddy), a.slice(0, 60)).toMatch(/no one holds control|majority control/);
  });

  it('plant: another entity named as controller fails, whether the engine names a different holder or none', () => {
    const wrong = [
      'Eddy Park Health Ltd is controlled by Amara H., who holds more than 25 up to 50 percent of Maple Green Packaging Ltd.',
      'Amara H. controls Eddy Park Health Ltd through a chain of seven links.',
      'Amara H. ultimately controls Eddy Park Health Ltd.',
      'Indigo Storage Ltd holds control of Eddy Park Health Ltd.',
      'Eddy Park Health Ltd is under the control of Maple Green Packaging Ltd.',
      "Eddy Park Health Ltd's controlling owner is Amara H.",
      'Amara H. is the controller of Eddy Park Health Ltd.',
      `${PARAPHRASES[2]} Amara H. controls it too.`,
      'Thistle Labs Ltd controls Maple Green Packaging Ltd.', // the engine's holder, but of a company the sentence does not name
    ];
    // AI-T2j: a name that is not the engine's fails as soon as it stands beside a control word (MUST-3), before any phrase is read
    for (const a of wrong) expect(controlClaim(a, eddy), a).toMatch(/names (?:Amara H\.|Indigo Storage Ltd|Maple Green Packaging Ltd) beside a control word/);
    expect(controlClaim('Quill Ltd is controlled by Inkwell Ltd.', quill)).toMatch(/names Inkwell Ltd beside a control word/);
  });

  it('plant: any "majority control" wording fails, with or without the engine\'s control, even naming the right holder', () => {
    const said = [
      'Thistle Labs Ltd holds majority control of Eddy Park Health Ltd.',
      'Eddy Park Health Ltd is under the majority control of Thistle Labs Ltd.',
      'Thistle Labs Ltd has Majority Control through shares and the right to appoint most directors.',
    ];
    for (const a of said) {
      expect(controlClaim(a), a).toMatch(/majority control/);
      expect(controlClaim(a, eddy), a).toMatch(/majority control/);
    }
  });

  it('plant: a false "no single" or "no control" fails when the engine has a controller, and passes when it has none', () => {
    const said = [
      'Eddy Park Health Ltd has no single controller on the register.',
      'No single person or company holds control of Eddy Park Health Ltd.',
      `${NONE}. Thistle Labs Ltd holds more than 25 up to 50 percent of Eddy Park Health Ltd.`,
      'Nobody controls Eddy Park Health Ltd.',
      'Eddy Park Health Ltd is not controlled by any one owner.',
    ];
    // AI-T2j: with Quill Ltd's control at hand these lines name a company the question does not name, so they now fail (MUST-3); the
    // same lines pass when the engine gives the company they name no controller
    const none = [{ company: EDDY, holders: [], ultimate: [], chain: [] }];
    for (const a of said) {
      expect(controlClaim(a, eddy), a).toMatch(/no one holds control/);
      expect(controlClaim(a, none), a).toBeNull();
    }
    expect(controlClaim(said[0]!, quill)).toMatch(/names Eddy Park Health Ltd beside a control word/);
  });
});

// AI-T2j (review AI-T2hi MUST-1 to MUST-4, Orbit (b) and (c)): the engine-aware controlClaim FAILS CLOSED. In a sentence of the
// model's prose with a control word, every capitalised name must be exactly one of the companies the question names, the engine's holder of
// a majority link into one of them, or the engine's ultimate controller at the top of that control chain; the named controller must be one
// of those of the company the sentence is about (the pronoun "It" only in an answer about exactly one company); a denial of the engine's
// controller, or a "no one controls" when the engine has one, fails; and a control phrase beside a 25 to 50 percent band needs the right to
// appoint in the same sentence. The 27 probe lines of the review are recorded here with the verdict each must get.
describe('fresh-clone check: the engine-aware controlClaim fails closed (AI-T2j)', () => {
  const DEMO = demoGraph as unknown as GraphData;
  const CHAINS = controlChainsOf(DEMO);
  const rec = (company: string) => ({ company, ...CHAINS.get(company)! });
  const eddy = [rec('Eddy Park Health Ltd')];
  const quill = [rec('Quill Ltd')];

  // The 27 probe answers of the review (scratchpad ai-t2hi-review/probe/probe.mjs), verbatim, each with the verdict it must get.
  // Old verdicts before the fix: 17 FALSE lines passed and 2 TRUE lines failed (reports/AI-T2j.md lists each).
  const PROBES: [string, string, 'pass' | 'fail'][] = [
    ['TRUE copy', 'Thistle Labs Ltd holds control of Eddy Park Health Ltd through 25-50% of shares, plus the right to appoint most directors.', 'pass'],
    ['TRUE para', 'Eddy Park Health Ltd is controlled by Thistle Labs Ltd, which holds more than 25 up to 50 percent of its shares plus the right to appoint most of its directors.', 'pass'],
    ['FALSE near-name LLP', 'Eddy Park Health Ltd is controlled by Thistle Labs LLP.', 'fail'],
    ['FALSE near-name Holdings', 'Eddy Park Health Ltd is controlled by Thistle Labs Holdings Ltd.', 'fail'],
    ['FALSE near-name before', 'Big Thistle Labs controls Eddy Park Health Ltd.', 'fail'],
    ['FALSE other company same sentence', 'Thistle Labs Ltd controls Indigo Storage Ltd, which holds Eddy Park Health Ltd.', 'fail'],
    ['FALSE inversion relative', 'Eddy Park Health Ltd sits below Indigo Storage Ltd, which Thistle Labs Ltd controls.', 'fail'],
    ['FALSE negation of true controller', 'Eddy Park Health Ltd is not controlled by Thistle Labs Ltd.', 'fail'],
    ['FALSE negation isnt', "Eddy Park Health Ltd isn't controlled by Thistle Labs Ltd.", 'fail'],
    ['FALSE does not control', 'Thistle Labs Ltd does not control Eddy Park Health Ltd.', 'fail'],
    ['FALSE has no control', 'Thistle Labs Ltd has no control over Eddy Park Health Ltd.', 'fail'],
    ['FALSE nobody has control', 'Nobody has control of Eddy Park Health Ltd.', 'fail'],
    ['FALSE none of owners', 'None of the owners controls Eddy Park Health Ltd.', 'fail'],
    ['FALSE wrong controller comma', 'Amara H., the founder, controls Eddy Park Health Ltd.', 'fail'],
    ['FALSE wrong controller adverb now', 'Amara H. now controls Eddy Park Health Ltd.', 'fail'],
    ['FALSE wrong controller plural', 'Amara H. and Indigo Storage Ltd control Eddy Park Health Ltd.', 'fail'],
    ['FALSE second controller after and', 'Eddy Park Health Ltd is controlled by Thistle Labs Ltd and Amara H.', 'fail'],
    ['FALSE wrong controller paren', 'Indigo Storage Ltd (its parent) controls Eddy Park Health Ltd.', 'fail'],
    ['FALSE wrong controller quotes', 'Eddy Park Health Ltd is controlled by "Amara H."', 'fail'],
    ['FALSE majority control', 'Thistle Labs Ltd has majority control of Eddy Park Health Ltd.', 'fail'],
    ['FALSE wrong controller simple', 'Eddy Park Health Ltd is controlled by Amara H.', 'fail'],
    ['FALSE no single', 'No single person or company holds control in this data.', 'fail'],
    ['FALSE basis 25-50 only', 'Eddy Park Health Ltd is controlled by Thistle Labs Ltd through more than 25 up to 50 percent of its shares.', 'fail'],
    ['TRUE denial other', 'Eddy Park Health Ltd is not controlled by Amara H.', 'pass'],
    ['TRUE denial isnt other', "Eddy Park Health Ltd isn't controlled by Amara H.", 'pass'],
    ['TRUE pronoun', 'Eddy Park Health Ltd has one controller. It is controlled by Thistle Labs Ltd.', 'pass'], // Orbit (c)
    ['TRUE Thistle Labs short', 'Thistle Labs controls Eddy Park Health Ltd through 25-50% of shares, plus the right to appoint most directors.', 'pass'],
  ];

  it('the control chains it reads are the engine\'s: holders, the ultimate controller at the top and every link between, from controlSentence', () => {
    const index = indexGraph(DEMO);
    const companyId = new Map(DEMO.nodes.filter((n) => n.label === 'Company').map((n) => [n.text, n.id]));
    const NONE = 'No single person or company holds control in this data.';
    // the oracle walks the engine's own control sentences upward: a holder that is a company with a controller of its own is not the top
    const holdersBy = (name: string): string[] => {
      const id = companyId.get(name);
      const s = id === undefined ? null : controlSentence(index, id);
      return s === null || s === NONE ? [] : s.split('; ').map((x) => x.slice(0, x.indexOf(` holds control of ${name} through `)));
    };
    const walk = (name: string) => {
      const chain = new Set<string>();
      const tops = new Set<string>();
      const seen = new Set<string>([name]);
      const go = (n: string) => {
        for (const h of holdersBy(n)) {
          chain.add(h);
          if (seen.has(h)) continue; // a loop of majority links has no top
          seen.add(h);
          if (holdersBy(h).length === 0) tops.add(h); else go(h);
        }
      };
      go(name);
      return { chain: [...chain].sort(), ultimate: [...tops].sort() };
    };
    let held = 0;
    let deeper = 0;
    for (const n of DEMO.nodes.filter((x) => x.label === 'Company')) {
      const got = CHAINS.get(n.text)!;
      expect(got.holders, n.id).toEqual(holdersBy(n.text));
      const want = walk(n.text);
      expect([...got.chain].sort(), n.id).toEqual(want.chain);
      expect([...got.ultimate].sort(), n.id).toEqual(want.ultimate);
      if (got.holders.length) held++;
      if (got.ultimate.some((u) => !got.holders.includes(u))) deeper++;
    }
    expect(CHAINS.size).toBe(488);  // OWNER-998B: the 800-node cut (was 490)
    expect(held).toBe(331);  // OWNER-998B: the 800-node cut (was 3356)
    expect(deeper).toBe(51);  // OWNER-998B: the 800-node cut (was 437)
    expect(eddy[0]).toEqual({ company: 'Eddy Park Health Ltd', holders: ['Thistle Labs Ltd'], ultimate: ['Thistle Labs Ltd'], chain: ['Thistle Labs Ltd'] });
    expect(CHAINS.get('Marlow Retail Ltd')).toEqual({ holders: ['Marlow Holdings Ltd'], ultimate: ['Cedarpoint Capital S.A.'], chain: ['Marlow Holdings Ltd', 'Marlow Group Plc', 'Cedarpoint Capital S.A.'] });
    // a loop of majority links (the hand fixture's Amber, Birch and Cobalt Wharf) has no ultimate controller
    const hand = controlChainsOf(JSON.parse(read('web/src/fixtures/graph.json')));
    expect(hand.get('Amber Wharf Ltd')).toEqual({ holders: ['Cobalt Wharf Ltd'], ultimate: [], chain: ['Cobalt Wharf Ltd', 'Birch Wharf Ltd', 'Amber Wharf Ltd'] });
    expect(hand.get('Brindle Mill Foods Ltd')).toEqual({ holders: ['Hollow Oak Group Ltd'], ultimate: ['Jane D.'], chain: ['Hollow Oak Group Ltd', 'Jane D.'] });
  });

  it('the 27 review probes: every false line fails and every true line passes (17 false passes and 2 true fails before the fix)', () => {
    expect(PROBES).toHaveLength(27);
    for (const [label, text, want] of PROBES) {
      const got = controlClaim(text, eddy);
      if (want === 'pass') expect(got, label).toBeNull(); else expect(got, label).not.toBeNull();
    }
  });

  it('MUST-1: exact full names only; the demo-world near-name sweep (99 answers that passed before the fix) all fail', () => {
    for (const a of [
      'Eddy Park Health Ltd is controlled by Thistle Labs LLP.',
      'Eddy Park Health Ltd is controlled by Thistle Labs Holdings Ltd.',
      'Big Thistle Labs controls Eddy Park Health Ltd.',
      'Rowan Moor Foods Limited is controlled by Juniper Travel LLP.',
    ]) {
      const control = a.startsWith('Rowan') ? [rec('Rowan Moor Foods Limited')] : eddy;
      expect(controlClaim(a, control), a).toMatch(/names (?:LLP|Holdings Ltd|Big) beside a control word/);
    }
    expect(controlClaim('Rowan Moor Foods Limited is controlled by Juniper Travel Ltd.', [rec('Rowan Moor Foods Limited')])).toBeNull();
    const core = (n: string) => n.replace(/\s+(?:Ltd|Limited|PLC|plc|LLP|LP)\.?$/, '');
    // the demo names by each of their words, so each holder is checked against the names that share its first word only
    const byWord = new Map<string, Set<string>>();
    for (const n of new Set(DEMO.nodes.map((x) => x.text))) for (const w of n.split(' ')) byWord.set(w, (byWord.get(w) ?? new Set()).add(n));
    const near = (h: string) => byWord.get(core(h).split(' ')[0]!) ?? new Set<string>();
    let cases = 0;
    const slips: string[] = [];
    for (const [company, c] of CHAINS) for (const h of c.holders) for (const n of near(h)) {
      if (n === h || !n.startsWith(`${core(h)} `)) continue;
      cases++;
      const a = `${company} is controlled by ${n}.`;
      if (controlClaim(a, [rec(company)]) === null) slips.push(a);
      if (controlClaim(`${company} is controlled by ${h}.`, [rec(company)]) !== null) slips.push(`true line failed: ${h}`);
    }
    expect(cases).toBe(1);  // OWNER-998B: the 800-node cut (was 99)
    expect(slips).toEqual([]);
    // wider: every demo name that holds an engine holder's or ultimate controller's name (or its core) as whole words, but is another
    // name, named as controller both ways ("Big Thistle Labs", "The ... Ltd", "... Holdings Ltd")
    const esc = (t: string) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    let wide = 0;
    for (const [company, c] of CHAINS) for (const h of [...c.holders, ...c.ultimate]) {
      const word = new RegExp(`(?:^|\\s)${esc(core(h))}(?:\\s|$)`);
      for (const n of near(h)) {
        if (n === company || c.holders.includes(n) || c.ultimate.includes(n) || !n.includes(core(h)) || !word.test(n)) continue;
        for (const a of [`${company} is controlled by ${n}.`, `${n} controls ${company}.`]) {
          wide++;
          if (controlClaim(a, [rec(company)]) === null) slips.push(a);
        }
      }
    }
    expect(wide).toBe(2);  // OWNER-998B: the 800-node cut (was 436)
    expect(slips).toEqual([]);
  });

  it('MUST-2: a denial of the engine\'s controller, or "no one controls" when the engine has one, fails; a denial about someone else passes', () => {
    const fail = [
      'Eddy Park Health Ltd is not controlled by Thistle Labs Ltd.',
      "Eddy Park Health Ltd isn't controlled by Thistle Labs Ltd.",
      'Eddy Park Health Ltd is not controlled by Thistle Labs.',
      'Thistle Labs Ltd does not control Eddy Park Health Ltd.',
      "Thistle Labs Ltd doesn't control Eddy Park Health Ltd.",
      'Thistle Labs Ltd has no control over Eddy Park Health Ltd.',
      'Nobody has control of Eddy Park Health Ltd.',
      'No one holds control of Eddy Park Health Ltd.',
      'None of the owners controls Eddy Park Health Ltd.',
      'None of the shareholders control Eddy Park Health Ltd.',
      "Eddy Park Health Ltd isn't controlled by any single owner.",
      'Eddy Park Health Ltd is not under the control of Thistle Labs Ltd.',
      "Eddy Park Health Ltd is not under anyone's control.", // read by the near-denial rule only (no NO_CONTROL pattern says it)
      'Eddy Park Health Ltd has never been controlled by a single owner.',
    ];
    for (const a of fail) expect(controlClaim(a, eddy), a).toMatch(/denies control|no one holds control/);
    for (const a of fail.slice(6)) expect(controlClaim(a, quill.map((q) => ({ ...q, company: 'Eddy Park Health Ltd' }))), a).toBeNull(); // no engine holder: true
    const pass = ['Eddy Park Health Ltd is not controlled by Amara H.', "Eddy Park Health Ltd isn't controlled by Amara H.", 'Amara H. does not control Eddy Park Health Ltd.'];
    for (const a of pass) expect(controlClaim(a, eddy), a).toBeNull();
    // the extra NO_CONTROL wordings, on their own (the gate's own falseNoControl call)
    for (const a of ['Nobody has control of it.', 'No one holds control of it.', 'Nobody exercises control.', 'None of the owners controls it.', 'None of the holders control it.', "It isn't controlled."]) {
      expect(falseNoControl(a, true), a).toMatch(/says no one holds control/);
      expect(falseNoControl(a, false), a).toBeNull();
    }
    expect(falseNoControl("Eddy Park Health Ltd isn't controlled by Amara H.", true)).toBeNull();
    // a denied name on the engine's control chain is never a true denial; with no chain at hand no denial of a name is accepted (closed)
    const marlow = [rec('Marlow Retail Ltd')];
    expect(controlClaim('Marlow Retail Ltd is not controlled by Marlow Group Plc.', marlow)).toMatch(/denies control by Marlow Group Plc/);
    expect(controlClaim('Eddy Park Health Ltd is not controlled by Amara H.', [{ company: 'Eddy Park Health Ltd', holders: ['Thistle Labs Ltd'] }])).toMatch(/names Amara H\.|denies control of Eddy Park Health Ltd/);
  });

  it('MUST-3: every name in a control sentence is the engine\'s, and the controller is tied to the company the sentence is about', () => {
    const fail: [string, RegExp][] = [
      ['Thistle Labs Ltd controls Indigo Storage Ltd, which holds Eddy Park Health Ltd.', /names Indigo Storage Ltd/],
      ['Eddy Park Health Ltd sits below Indigo Storage Ltd, which Thistle Labs Ltd controls.', /names Indigo Storage Ltd/],
      ['Amara H., the founder, controls Eddy Park Health Ltd.', /names Amara H\./],
      ['Amara H. now controls Eddy Park Health Ltd.', /names Amara H\./],
      ['Indigo Storage Ltd (its parent) controls Eddy Park Health Ltd.', /names Indigo Storage Ltd/],
      ['Eddy Park Health Ltd is controlled by "Amara H."', /names Amara H\./],
      ['Amara H. and Indigo Storage Ltd control Eddy Park Health Ltd.', /names Amara H\./],
      ['Eddy Park Health Ltd is controlled by Thistle Labs Ltd and Amara H.', /names Amara H\./],
      ['Eddy Park Health Ltd is controlled by its parent Indigo Storage Ltd.', /names Indigo Storage Ltd/], // AI-T2i risk 3
      ['Eddy Park Health Ltd controls Thistle Labs Ltd.', /names Eddy Park Health Ltd as controller/], // inverted
      ['Thistle Labs Ltd sits above Eddy Park Health Ltd, which controls it.', /names Eddy Park Health Ltd as controller/],
      ['It controls Eddy Park Health Ltd.', /no named controller/], // a pronoun controller is not checkable
      ['Eddy Park Health Ltd is controlled by a single owner.', /no named controller/],
      ["Thistle Labs Ltd's control rests with Eddy Park Health Ltd.", /control word the gate cannot read/],
      ['Eddy Park Health Ltd is in the hands of Thistle Labs Ltd, which has the say and control.', /control word the gate cannot read/],
      ["Eddy Park Health Ltd is controlled by Thistle Labs Ltd's parent.", /no named controller/], // the parent is not named
      ["Thistle Labs Ltd's parent controls Eddy Park Health Ltd.", /no named controller/],
      ['Thistle Labs Ltd is controlled by Eddy Park Health Ltd.', /names Eddy Park Health Ltd as controller/],
      ['CONTROLLED BY AMARA H.', /names CONTROLLED BY AMARA H/],
      ['Eddy Park Health Ltd is controlled by thistle labs ltd.', /no named controller/],
    ];
    for (const [a, why] of fail) expect(controlClaim(a, eddy), a).toMatch(why);
    const pass = [
      'Thistle Labs Ltd (its parent) controls Eddy Park Health Ltd through 25-50% of shares, plus the right to appoint most directors.',
      'Eddy Park Health Ltd is controlled by its parent Thistle Labs Ltd.',
      'Eddy Park Health Ltd sits below Thistle Labs Ltd, which controls it.',
      "Eddy Park Health Ltd's controlling owner is Thistle Labs Ltd.",
      'Eddy Park Health Ltd is controlled by “Thistle Labs Ltd”.',
      'Control is a range, between 75 and 100 percent.', // the recorded Brindle Mill answer's words
    ];
    for (const a of pass) expect(controlClaim(a, eddy), a).toBeNull();
    // two companies in the question: a holder of one named as controller of the other fails
    const two = [rec('Eddy Park Health Ltd'), rec('Marlow Retail Ltd')];
    expect(controlClaim('Marlow Retail Ltd is controlled by Thistle Labs Ltd.', two)).toMatch(/names Thistle Labs Ltd as controller of Marlow Retail Ltd/);
    expect(controlClaim('Thistle Labs Ltd controls Eddy Park Health Ltd and Marlow Retail Ltd.', two)).toMatch(/names Thistle Labs Ltd as controller of Marlow Retail Ltd/);
    expect(controlClaim('Thistle Labs Ltd controls Eddy Park Health Ltd, and Marlow Holdings Ltd controls Marlow Retail Ltd.', two)).toMatch(/names Marlow Holdings Ltd as controller of Eddy Park Health Ltd|names Thistle Labs Ltd as controller of Marlow Retail Ltd/);
    expect(controlClaim('Eddy Park Health Ltd is controlled by Thistle Labs Ltd. Marlow Retail Ltd is controlled by Marlow Holdings Ltd.', two)).toBeNull();
    // a second controller after "and", outside the phrase's slot, is tied too
    expect(controlClaim('Eddy Park Health Ltd is controlled by Thistle Labs Ltd and Marlow Holdings Ltd.', two)).toMatch(/names Marlow Holdings Ltd as controller of Eddy Park Health Ltd/);
  });

  it('MUST-4: an accepted control phrase beside a 25 to 50 percent band needs the right to appoint in the same sentence', () => {
    expect(controlClaim('Eddy Park Health Ltd is controlled by Thistle Labs Ltd through more than 25 up to 50 percent of its shares.', eddy)).toMatch(/25 to 50 percent band/);
    expect(controlClaim('Thistle Labs Ltd controls Eddy Park Health Ltd with between 25 and 50 percent.', eddy)).toMatch(/25 to 50 percent band/);
    expect(controlClaim('Eddy Park Health Ltd is controlled by Thistle Labs Ltd through more than 25 up to 50 percent of its shares and the right to appoint most of its directors.', eddy)).toBeNull();
  });

  it('Orbit (b): the engine\'s ultimate controller on the same chain may be named as controller; any other entity on or off it fails', () => {
    const marlow = [rec('Marlow Retail Ltd')];
    for (const a of [
      'Marlow Retail Ltd is ultimately controlled by Cedarpoint Capital S.A.',
      'Cedarpoint Capital S.A. controls Marlow Retail Ltd.',
      'Marlow Retail Ltd is controlled by Marlow Holdings Ltd, and ultimately by Cedarpoint Capital S.A.',
    ]) expect(controlClaim(a, marlow), a).toBeNull();
    expect(controlClaim('Marlow Retail Ltd is controlled by Marlow Group Plc.', marlow)).toMatch(/names Marlow Group Plc/); // between, not the top
    expect(controlClaim('Marlow Retail Ltd is ultimately controlled by Ostrel B.', marlow)).toMatch(/names Ostrel B\./); // top of another chain
    const services = [rec('Brindle Services Ltd')];
    expect(services[0]!.ultimate).toEqual(['Ostrel B.']);
    expect(controlClaim('Brindle Services Ltd is ultimately controlled by Ostrel B.', services)).toBeNull();
    // Eddy Park: Amara H. sits at the top of a chain with a link under half, so the engine marks no ultimate controller but Thistle Labs Ltd
    expect(controlClaim('Eddy Park Health Ltd is ultimately controlled by Amara H.', eddy)).toMatch(/names Amara H\./);
    // the top of one question company's chain is not the controller of another named company
    expect(controlClaim('Eddy Park Health Ltd is ultimately controlled by Cedarpoint Capital S.A.', [...eddy, ...marlow])).toMatch(/names Cedarpoint Capital S\.A\. as controller of Eddy Park Health Ltd/);
  });

  it('Orbit (c): "It is controlled by X" passes in an answer about exactly one company; a multi-company answer must name the company', () => {
    expect(controlClaim('Eddy Park Health Ltd has one controller. It is controlled by Thistle Labs Ltd.', eddy)).toBeNull();
    expect(controlClaim('It is controlled by Thistle Labs Ltd, which holds shares and the right to appoint most directors.', eddy)).toBeNull();
    expect(controlClaim('It is controlled by Amara H.', eddy)).toMatch(/names Amara H\./);
    // the question names two companies
    const two = [rec('Eddy Park Health Ltd'), rec('Marlow Retail Ltd')];
    expect(controlClaim('Eddy Park Health Ltd and Marlow Retail Ltd are linked. It is controlled by Thistle Labs Ltd.', two)).toMatch(/does not name the company/);
    // one company asked, but the answer is about others too
    expect(controlClaim('Eddy Park Health Ltd sits below Indigo Storage Ltd. It is controlled by Thistle Labs Ltd.', eddy)).toMatch(/does not name the company/);
  });

  it('the recorded Brindle Mill answer: the gate reads the model\'s prose with the engine\'s control, the drawn cards with the strict check', () => {
    const run = JSON.parse(read('web/src/fixtures/agent_run.json')) as { ui: UiPayload };
    const html = renderToString(h(GenUiPayload as never, { payload: run.ui, hub: createActionHub({ graph: null, base: run.ui.sync }), applySync: false } as never));
    // the prose the gate selects (ANSWER_PROSE) is drawn: the answer lead and each claim
    // the classes ANSWER_PROSE selects, read from it, so a drift in either fails here
    const classes = ANSWER_PROSE.split(', ').map((c) => c.replace(/^\./, ''));
    expect(classes).toEqual(['gu-answer-lead', 'gu-claim-text', 'gu-notice-text', 'refusal-line', 'gu-cv-lead', 'gu-cv-more']);
    // OWNER-1039: an attribute may come before `class` (the answer lead carries dir="auto"), so the paragraph is found by its class wherever it stands in the tag
    const proseOf = (markup: string) => [...markup.matchAll(new RegExp(`<p(?:\\s[^>]*?)?\\sclass="[^"]*\\b(?:${classes.join('|')})\\b[^"]*"[^>]*>([^<]*)<`, 'g'))].map((m) => m[1]!);
    const prose = proseOf(html);
    // the recorded refusal (a notice whose first sentence is drawn as the refusal line) has prose too, or the gate would fail it
    const refused = JSON.parse(read('web/src/fixtures/agent_run_refused.json')) as { ui: UiPayload };
    const refusedHtml = renderToString(h(GenUiPayload as never, { payload: refused.ui, hub: createActionHub({ graph: null, base: refused.ui.sync }), applySync: false } as never));
    expect(proseOf(refusedHtml)).toEqual(['The data does not hold that, so I will not answer it.']);
    expect(prose[0]).toBe('Jane D. is at the top of the chain. Control is a range, between 75 and 100 percent.');
    expect(prose).toHaveLength(4);
    const hand = controlChainsOf(JSON.parse(read('web/src/fixtures/graph.json')));
    const brindle = [{ company: 'Brindle Mill Foods Ltd', ...hand.get('Brindle Mill Foods Ltd')! }];
    expect(controlClaim(prose.join('\n'), brindle)).toBeNull();
    // the drawn cards name owners beside control words ("Omar K. has significant control of Brindle Mill Foods Ltd", the Cypher CONTROLS),
    // so the fail-closed naming rule is for the model's prose; the cards keep the strict check, as before
    const card = 'Omar K. has significant control of Brindle Mill Foods Ltd: more than 25 up to 50 percent';
    expect(controlClaim(card, brindle)).toMatch(/names Omar K\./);
    expect(controlClaim(card)).toBeNull();
    // the chrome is the answer text with each prose part taken out once; a part not found fails closed
    const text = `Answer\n\n${prose[0]}\n\nValues are ranges\n${prose[1]}\nWho controls it\n${card}`;
    expect(withoutProse(text, prose.slice(0, 2))).toBe('Answer\n\n\n\nValues are ranges\n\nWho controls it\n' + card);
    expect(withoutProse(text, ['Not in the answer.'])).toBeNull();
    expect(withoutProse(text, [])).toBeNull();
  });

  it('the gate hands each chat answer to the lib with its question\'s engine control (the reading itself is pinned by behaviour, AI-T2k)', () => {
    // AI-T2k (re-check SHOULD-B): the prose read, the split and both judgements live in the lib (readChatAnswer, judgeChatAnswer) and
    // are pinned by behaviour below; the gate keeps no reading or judging of its own, so it cannot judge a part of the prose twice or not at all
    const gate = GATE();
    expect(gate).toContain('return readChatAnswer(page, { control: controlIn(question), held: heldIn(question), workedExampleEngine });');
    for (const own of ['allInnerTexts', 'withoutProse', 'falseNoControl(']) expect(gate, own).not.toContain(own);
    expect(gate).toMatch(/const CHAINS = new Map\(\[\n\s+\.\.\.controlChainsOf\(/);
  });
});

// AI-T2k (re-check of AI-T2j, reports/AI-T2j-recheck.md): MUST-5 to MUST-8 and SHOULD-A, table-driven so the next escape is one row.
// Each row: [id, answer, want, the companies the question names, world, why (a pattern the reason must match)]. The ids are the
// re-check's probe ids (scratch ai-t2j-recheck/bin/probe.mjs); K rows are added here. Every re-check probe whose verdict this round changes
// is a row (27: B01 B02 B04 B07, C02, D02 to D05, G01 to G06, N03 to N06, P02 P03, Q11 to Q16).
describe('fresh-clone check: the fail-closed judge after the re-check (AI-T2k)', () => {
  const DEMO = demoGraph as unknown as GraphData;
  const HAND = JSON.parse(read('web/src/fixtures/graph.json')) as GraphData;
  const CHAINS = { demo: controlChainsOf(DEMO), hand: controlChainsOf(HAND) };
  type World = 'demo' | 'hand';
  type Row = [id: string, answer: string, want: 'pass' | 'fail', companies: string[], world?: World, why?: RegExp];
  const recOf = (world: World, company: string) => {
    const c = CHAINS[world].get(company);
    if (!c) throw new Error(`no company ${company} in the ${world} world`);
    return { company, ...c };
  };
  const E = ['Eddy Park Health Ltd'];
  const M = ['Marlow Retail Ltd'];
  const R = ['Rowan Moor Foods Limited'];
  const B = ['Brindle Mill Foods Ltd'];
  const Q = ['Quill Ltd'];
  // every row is judged, and the rows with the wrong verdict (or a fail for the wrong reason) are listed together
  const check = (rows: Row[]) => {
    const wrong: string[] = [];
    for (const [id, answer, want, companies, world = 'demo', why] of rows) {
      const got = controlClaim(answer, companies.map((c) => recOf(world, c)));
      if (want === 'pass' ? got !== null : got === null || (why !== undefined && !why.test(got))) wrong.push(`${id} want ${want}, got ${got ?? 'pass'}`);
    }
    expect(wrong).toEqual([]);
  };

  const MUST_5: Row[] = [
    // a denial of the true controller in the slot filler
    ['G01', 'Eddy Park Health Ltd is controlled by someone other than Thistle Labs Ltd.', 'fail', E],
    ['G02', 'Eddy Park Health Ltd is controlled by anyone but Thistle Labs Ltd.', 'fail', E],
    ['G03', 'Eddy Park Health Ltd is controlled by neither Thistle Labs Ltd nor anyone else.', 'fail', E],
    // an unnamed entity named as controller
    ['P02', 'Eddy Park Health Ltd is controlled by the parent of Thistle Labs Ltd.', 'fail', E],
    ['P03', 'Eddy Park Health Ltd is ultimately controlled by the owners of Thistle Labs Ltd.', 'fail', E],
    ['G04', 'Eddy Park Health Ltd is under the control of the owners of Thistle Labs Ltd.', 'fail', E],
    ['G05', 'Eddy Park Health Ltd is controlled by a rival of Thistle Labs Ltd.', 'fail', E],
    ['G06', "Eddy Park Health Ltd's controlling owner is the parent of Thistle Labs Ltd.", 'fail', E],
    // a qualifier inside the phrase that undoes the claim, or implies a second controller
    ['Q11', 'Thistle Labs Ltd has lost control of Eddy Park Health Ltd.', 'fail', E],
    ['Q12', 'Thistle Labs Ltd has little control over Eddy Park Health Ltd.', 'fail', E],
    ['Q13', 'Thistle Labs Ltd is the former controller of Eddy Park Health Ltd.', 'fail', E],
    ['Q14', 'Eddy Park Health Ltd is under the former control of Thistle Labs Ltd.', 'fail', E],
    ['Q15', 'Thistle Labs Ltd has joint control of Eddy Park Health Ltd.', 'fail', E],
    ['Q16', 'Thistle Labs Ltd shares control of Eddy Park Health Ltd.', 'fail', E],
    ['K01', "Eddy Park Health Ltd's former controller is Thistle Labs Ltd.", 'fail', E],
    ['K02', "Eddy Park Health Ltd's joint controlling owner is Thistle Labs Ltd.", 'fail', E],
    // the appositive before a "controls" phrase takes the same listed words, never free ones
    ['K03', 'Thistle Labs Ltd, or rather someone else, controls Eddy Park Health Ltd.', 'fail', E, 'demo', /no named controller/],
    ['K04', 'Thistle Labs Ltd, a rival owner, controls Eddy Park Health Ltd.', 'fail', E, 'demo', /no named controller/],
    // the bounds: at most 3 listed words after a phrase, at most 4 in an appositive (true lines, failed by the bound on purpose)
    ['K05', 'Eddy Park Health Ltd is controlled by its sole immediate parent Thistle Labs Ltd.', 'fail', E, 'demo', /no named controller/],
    ['K06', 'Thistle Labs Ltd, its sole direct immediate parent, controls Eddy Park Health Ltd.', 'fail', E, 'demo', /no named controller/],
    // pass cases: listed filler and qualifiers
    ['G07', 'Eddy Park Health Ltd is controlled by its parent Thistle Labs Ltd.', 'pass', E],
    ['Q17', 'Thistle Labs Ltd has sole control of Eddy Park Health Ltd through 25-50% of shares plus the right to appoint most directors.', 'pass', E],
    ['K07', 'Eddy Park Health Ltd is controlled by its immediate parent Thistle Labs Ltd.', 'pass', E],
    ['K08', 'Thistle Labs Ltd, its sole immediate parent, controls Eddy Park Health Ltd.', 'pass', E],
    ['K09', 'Eddy Park Health Ltd is under the effective control of Thistle Labs Ltd.', 'pass', E],
    ['K10', 'Thistle Labs Ltd is the ultimate controller of Eddy Park Health Ltd.', 'pass', E],
    ['K11', "Eddy Park Health Ltd's sole controller is Thistle Labs Ltd.", 'pass', E],
    ['P05', "Eddy Park Health Ltd's controller is Thistle Labs Ltd.", 'pass', E],
  ];
  it('MUST-5: only listed words may stand between a control phrase and its controller, or qualify the phrase; the bounds are pinned', () => {
    check(MUST_5);
  });

  const MUST_6: Row[] = [
    ['D02', 'Marlow Holdings Ltd controls Cedarpoint Capital S.A.', 'fail', M, 'demo', /names Marlow Holdings Ltd as controller of Cedarpoint Capital S\.A\./],
    ['D03', 'Cedarpoint Capital S.A. is controlled by Marlow Holdings Ltd.', 'fail', M, 'demo', /names Marlow Holdings Ltd as controller of Cedarpoint Capital S\.A\./],
    ['D04', 'Rowan Moor Foods Limited is controlled by Alder Mill Holdings Plc, which Juniper Travel Ltd controls.', 'fail', R, 'demo', /names Juniper Travel Ltd as controller of Alder Mill Holdings Plc/],
    ['D05', 'Brindle Mill Foods Ltd is controlled by Jane D., which Hollow Oak Group Ltd controls.', 'fail', B, 'hand', /names Hollow Oak Group Ltd as controller of Jane D\./],
    ['K12', 'Jane D. is controlled by Hollow Oak Group Ltd.', 'fail', B, 'hand', /names Hollow Oak Group Ltd as controller of Jane D\./],
    ['K13', 'Cedarpoint Capital S.A. is controlled by Marlow Retail Ltd.', 'fail', M],
    // two companies asked: one company's ultimate controller named over the OTHER company's holder (Thistle Labs Ltd has no controller)
    ['K28', 'Marlow Retail Ltd sits below Thistle Labs Ltd, which is controlled by Cedarpoint Capital S.A.', 'fail', ['Eddy Park Health Ltd', 'Marlow Retail Ltd'], 'demo', /names Cedarpoint Capital S\.A\. as controller of Thistle Labs Ltd/],
    // the true top-down lines: the ultimate controller controls the holder
    ['D10', 'Cedarpoint Capital S.A. controls Marlow Holdings Ltd, which controls Marlow Retail Ltd.', 'pass', M],
    ['T08', 'Brindle Mill Foods Ltd is controlled by Hollow Oak Group Ltd, which Jane D. controls.', 'pass', B, 'hand'],
    ['K14', 'Cedarpoint Capital S.A. controls Marlow Holdings Ltd.', 'pass', M],
    ['K15', 'Marlow Retail Ltd sits below Marlow Holdings Ltd, which is controlled by Cedarpoint Capital S.A.', 'pass', M],
    ['K16', 'Hollow Oak Group Ltd is controlled by Jane D.', 'pass', B, 'hand'],
  ];
  it('MUST-6: between two names the engine allows, only "the ultimate controller controls the holder" passes; any other direction fails', () => {
    // exact for one-holder chains: no company in either world has two majority holders
    for (const world of ['demo', 'hand'] as const) expect([...CHAINS[world].values()].filter((c) => c.holders.length > 1)).toHaveLength(0);
    check(MUST_6);
  });

  const MUST_7: Row[] = [
    ['N03', 'Nor does Thistle Labs Ltd control Eddy Park Health Ltd.', 'fail', E, 'demo', /denies control of Eddy Park Health Ltd/],
    ['N04', 'Not even Thistle Labs Ltd controls Eddy Park Health Ltd.', 'fail', E, 'demo', /denies control of Eddy Park Health Ltd/],
    ['N05', 'Neither does Thistle Labs Ltd control Eddy Park Health Ltd.', 'fail', E, 'demo', /denies control of Eddy Park Health Ltd/],
    ['N06', 'No longer does Thistle Labs Ltd control Eddy Park Health Ltd.', 'fail', E, 'demo', /denies control of Eddy Park Health Ltd/],
    ['K17', 'Never does Thistle Labs Ltd control Eddy Park Health Ltd.', 'fail', E, 'demo', /denies control of Eddy Park Health Ltd/],
    ['K18', 'Never has Thistle Labs Ltd controlled Eddy Park Health Ltd.', 'fail', E, 'demo', /denies control of Eddy Park Health Ltd/],
    ['K19', 'Nobody, not even Thistle Labs Ltd, controls Eddy Park Health Ltd.', 'fail', E, 'demo', /denies control of Eddy Park Health Ltd/],
    ['K20', '"Neither does Thistle Labs Ltd control Eddy Park Health Ltd, except on paper."', 'fail', E, 'demo', /denies control of Eddy Park Health Ltd/],
    ['K21', 'It has one controller. Nor does Thistle Labs Ltd control it.', 'fail', E, 'demo', /denies control of Eddy Park Health Ltd/],
    // an exception right after the opener names the controller; "Not only" adds to the claim
    ['N07', 'Nobody but Thistle Labs Ltd controls Eddy Park Health Ltd.', 'pass', E],
    ['K22', 'No one other than Thistle Labs Ltd controls Eddy Park Health Ltd.', 'pass', E],
    ['K23', 'Not only does Thistle Labs Ltd control Eddy Park Health Ltd, it holds the right to appoint most directors.', 'pass', E],
    // a company with no engine controller: the denial is true
    ['K24', 'Nor does any owner control Quill Ltd.', 'pass', Q],
  ];
  it('MUST-7: a control sentence that opens with a negation (Nor, Neither, Not, Never, No longer, Nobody ...) is a denial', () => {
    check(MUST_7);
  });

  const MUST_8: Row[] = [
    ['B01', 'Thistle Labs Ltd holds control of Eddy Park Health Ltd through 25-50% of shares.', 'fail', E, 'demo', /25 to 50 percent band/],
    ['B02', 'Eddy Park Health Ltd is controlled by Thistle Labs Ltd, which holds 25-50% of its shares.', 'fail', E, 'demo', /25 to 50 percent band/],
    ['B04', 'Thistle Labs Ltd controls Eddy Park Health Ltd through 25 to 50% of its shares.', 'fail', E, 'demo', /25 to 50 percent band/],
    ['B07', 'Thistle Labs Ltd controls Eddy Park Health Ltd through 25–50% of its shares.', 'fail', E, 'demo', /25 to 50 percent band/],
    ['K25', 'Thistle Labs Ltd controls Eddy Park Health Ltd through 25 % — 50 % of its shares.', 'fail', E, 'demo', /25 to 50 percent band/],
    ['K26', 'Thistle Labs Ltd controls Eddy Park Health Ltd through 25-50 percent of its shares.', 'fail', E, 'demo', /25 to 50 percent band/],
    ['B08', 'Thistle Labs Ltd controls Eddy Park Health Ltd through 25-50% of its shares plus the right to appoint most directors.', 'pass', E],
    ['R01', 'Thistle Labs Ltd holds control of Eddy Park Health Ltd through 25-50% of shares, plus the right to appoint most directors.', 'pass', E],
    ['K27', 'Thistle Labs Ltd controls Eddy Park Health Ltd through 125-500 units.', 'pass', E],
  ];
  it('MUST-8: the band check knows the engine\'s own "25-50%" wording, so the copy sentence cut before its right fails', () => {
    check(MUST_8);
    // the engine's own words for the link, so the regex is pinned to the wording the model is handed (BOARD_ROW, contracts/ui_text.json)
    const index = indexGraph(DEMO);
    const eddyId = DEMO.nodes.find((n) => n.text === 'Eddy Park Health Ltd')!.id;
    const sentence = controlSentence(index, eddyId)!;
    expect(sentence).toBe('Thistle Labs Ltd holds control of Eddy Park Health Ltd through 25-50% of shares, plus the right to appoint most directors');
    const cut = `${sentence.slice(0, sentence.indexOf(', plus'))}.`;
    expect(controlClaim(cut, [recOf('demo', 'Eddy Park Health Ltd')])).toMatch(/25 to 50 percent band/);
    // the strict check with no engine control at hand reads the same band words (the drawn cards, Without AI)
    expect(controlClaim('Thistle Labs Ltd controls Eddy Park Health Ltd through 25-50% of shares.')).toMatch(/25 to 50 percent band/);
    expect(controlClaim(`${sentence}.`)).toBeNull();
  });

  it('SHOULD-A: any other demo or hand company or entity named in the answer stops "It" from meaning the one asked company', () => {
    check([['C02', 'Eddy Park Health Ltd sits below Summit Peak Corp. It is controlled by Thistle Labs Ltd.', 'fail', E, 'demo', /does not name the company/]]);
    // every non-person name in both worlds (but the asked company, its controller and the placeholder "Name not published")
    const names = new Set([...DEMO.nodes, ...HAND.nodes].filter((n) => n.label !== 'Person').map((n) => n.text));
    for (const n of ['Eddy Park Health Ltd', 'Thistle Labs Ltd', 'Name not published']) names.delete(n);
    const slips = [...names].filter((n) => controlClaim(`Eddy Park Health Ltd sits below ${n}${n.endsWith('.') ? '' : '.'} It is controlled by Thistle Labs Ltd.`, [recOf('demo', 'Eddy Park Health Ltd')]) === null);
    expect(names.size).toBeGreaterThan(490);  // OWNER-998B: the 800-node cut (was 5000)
    expect(slips).toEqual([]);
  });

  // SHOULD-B: the chat answer the gate reads, through a stand-in page (the same calls the gate makes on a Playwright page)
  const page = ({ text, prose, notice = null }: { text: string; prose: string[]; notice?: string | null }) => ({
    waitForSelector: async () => null,
    waitForTimeout: async () => null,
    locator: (sel: string) => (sel === '[data-role="notice"][data-level="error"]'
      ? { count: async () => (notice ? 1 : 0), first: () => ({ innerText: async () => notice ?? '' }) }
      : { last: () => ({ innerText: async () => text, locator: (s: string) => ({ allInnerTexts: async () => (s === ANSWER_PROSE ? prose : []) }) }) }),
  });
  const eddy = { control: [recOf('demo', 'Eddy Park Health Ltd')], held: true };
  const LEAD = 'Thistle Labs Ltd holds control of Eddy Park Health Ltd through 25-50% of shares, plus the right to appoint most directors.';
  // S2 (REVIEW-INT-AIB-FINAL, F9): a composed answer draws its words in .gu-cv-lead and .gu-cv-more. Taken from the markup the real renderer
  // draws, through the classes ANSWER_PROSE names: a selector without them reads no prose and fails every composed answer.
  const composed = (lead: string, more?: string) => {
    const view = { lead, ...(more ? { more } : {}), blocks: [], footer: null, lit: { nodes: [], edges: [] } };
    const html = renderToString(h(ComposedView as never, { view } as never));
    const classes = ANSWER_PROSE.split(', ').map((c) => c.replace(/^\./, ''));
    const prose = [...html.matchAll(new RegExp(`<p(?:\\s[^>]*?)?\\sclass="[^"]*\\b(?:${classes.join('|')})\\b[^"]*"[^>]*>([^<]*)<`, 'g'))].map((m) => m[1]!);
    return { text: `Answer\n${html.replace(/<[^>]+>/g, '\n').replace(/\n+/g, '\n').trim()}`, prose };
  };
  const COMPOSED_LEAD = 'Eddy Park Health Ltd is controlled by Thistle Labs Ltd.';
  it('S2: the lead and the more line of a rendered composed answer are read as prose, and a true one passes', async () => {
    const good = composed(COMPOSED_LEAD, LEAD);
    expect(good.prose).toEqual([COMPOSED_LEAD, LEAD]);
    await expect(readChatAnswer(page(good) as never, eddy)).resolves.toContain(COMPOSED_LEAD);
  });
  it('S2: a banned phrase in the lead or in the more line of a rendered composed answer is caught for what it says', async () => {
    const wrongLead = composed('Eddy Park Health Ltd is controlled by Amara H.', LEAD);
    await expect(readChatAnswer(page(wrongLead) as never, eddy)).rejects.toThrow(/names Amara H\./);
    const wrongMore = composed(COMPOSED_LEAD, 'Nobody has control of it.');
    await expect(readChatAnswer(page(wrongMore) as never, eddy)).rejects.toThrow(/no one holds control/);
  });

  it('checks worked-example provenance before removing the kicker and timing', async () => {
    const live = 'Worked example';
    const recorded = 'Worked example · Recorded in Relate (tab unavailable)';
    const line = 'Relate ran this in your browser tab in <1 ms';
    const read = (workedExampleEngine: 'tab' | 'page', kicker: string, timing = '') =>
      readChatAnswer(page({ text: [kicker, LEAD, timing].join('\n'), prose: [LEAD] }), { ...eddy, workedExampleEngine });
    await expect(read('tab', live, line)).resolves.toBe(LEAD);
    await expect(read('page', recorded)).resolves.toBe(LEAD);
    await expect(read('tab', recorded)).rejects.toThrow(/tab mode/);
    await expect(read('tab', live)).rejects.toThrow(/tab mode/);
    await expect(read('page', live, line)).rejects.toThrow(/page mode/);
    await expect(read('page', recorded, line)).rejects.toThrow(/page mode/);
    // each kicker clause on its own: the timing line is right in tab mode and absent in page mode, so only the kicker is wrong
    await expect(read('tab', recorded, line)).rejects.toThrow(/tab mode/);
    await expect(read('page', live)).rejects.toThrow(/page mode/);
  });
  it('SHOULD-B: every prose part is judged with the engine control, the rest strictly; no prose or prose not shown fails', async () => {
    const shown = (parts: string[], cards = 'Who controls it\nThistle Labs Ltd') => `Recorded example\nAnswer\n${parts.join('\n')}\n${cards}`;
    // a true answer of two prose parts passes and comes back without the kicker
    const ok = [LEAD, 'Eddy Park Health Ltd is controlled by Thistle Labs Ltd.'];
    await expect(readChatAnswer(page({ text: shown(ok), prose: ok }) as never, eddy)).resolves.toBe(shown(ok).replace('Recorded example\n', ''));
    // a false claim in the SECOND prose part fails (plant K6: only the first part judged)
    for (const bad of ['Eddy Park Health Ltd is controlled by Amara H.', 'Nor does Thistle Labs Ltd control Eddy Park Health Ltd.', 'Nobody has control of it.']) {
      const parts = [LEAD, bad];
      await expect(readChatAnswer(page({ text: shown(parts), prose: parts }) as never, eddy), bad).rejects.toThrow(/Amara H\.|denies control|no one holds control/);
      expect(judgeChatAnswer({ text: shown(parts), prose: parts, ...eddy }), bad).not.toBeNull();
    }
    // the cards around the prose keep the strict check (a 25 to 50 percent band beside "controls" outside the prose fails)
    await expect(readChatAnswer(page({ text: shown(ok, 'Thistle Labs Ltd controls it through 25-50% of shares.'), prose: ok }) as never, eddy)).rejects.toThrow(/25 to 50 percent band/);
    // and the cards may name owners the prose rule would refuse (the recorded Brindle cards), as the strict check allows
    await expect(readChatAnswer(page({ text: shown(ok, 'Omar K. has significant control of Eddy Park Health Ltd'), prose: ok }) as never, eddy)).resolves.toContain('Omar K.');
    // "no one controls" anywhere in the shown text fails when a named company is held, and passes when none is
    const none = ['No single person or company holds control in this data.'];
    await expect(readChatAnswer(page({ text: shown(none, 'Nobody exercises control.'), prose: none }) as never, { control: [], held: true })).rejects.toThrow(/no one holds control/);
    await expect(readChatAnswer(page({ text: shown(none, 'Nobody exercises control.'), prose: none }) as never, { control: [], held: false })).resolves.toContain('Nobody');
    // no prose, blank prose, or prose that is not in the shown text fail
    await expect(readChatAnswer(page({ text: shown([]), prose: [] }) as never, eddy)).rejects.toThrow(/shows no prose/);
    await expect(readChatAnswer(page({ text: shown([]), prose: ['  ', '\n'] }) as never, eddy)).rejects.toThrow(/shows no prose/);
    await expect(readChatAnswer(page({ text: shown([LEAD]), prose: [LEAD, 'Eddy Park Health Ltd is controlled by Thistle Labs Ltd.'] }) as never, eddy)).rejects.toThrow(/not in the answer text as shown/);
    // the error notice and an empty answer throw first
    await expect(readChatAnswer(page({ text: shown(ok), prose: ok, notice: 'The AI is busy.' }) as never, eddy)).rejects.toThrow(/error notice: The AI is busy\./);
    await expect(readChatAnswer(page({ text: 'Worked example\n  ', prose: [] }) as never, eddy)).rejects.toThrow(/empty answer/);
    // prose parts are trimmed before they are looked up and judged
    await expect(readChatAnswer(page({ text: shown(ok), prose: ok.map((p) => `  ${p}\n`) }) as never, eddy)).resolves.toContain(LEAD);
  });

  it('SHOULD-D: every recording\'s hand-written answer title and measure line are the fixed strings, and pass the strict check', () => {
    const titles = JSON.parse(read('contracts/ui_text.json')).titles as Record<string, string>;
    const example = JSON.parse(read('contracts/examples/ui/answer.json')) as { components: { kind: string; measure_text?: string | null }[] };
    // the measure lines a recording may show: the live answer's one (agent/strings.ts RELATE_LINE) and the contract example's own
    const measures = new Set<string | null>([null, RELATE_LINE, example.components.find((c) => c.kind === 'answer')!.measure_text ?? null]);
    const runs = ['web/src/fixtures/agent_run.json', 'web/src/fixtures/agent_run_refused.json'].map((p) => JSON.parse(read(p)) as { replay: { run_id: string }; ui: UiPayload });
    const items = (JSON.parse(read('web/src/fixtures/replays.json')) as { items: { id: string }[] }).items;
    expect(items.length).toBeGreaterThan(0);
    let answers = 0;
    for (const { id } of items) {
      const run = runs.find((r) => r.replay.run_id === id);
      expect(run, id).toBeDefined();
      for (const c of run!.ui.components as unknown as { kind: string; title: string; measure_text?: string | null }[]) {
        if (c.kind === 'answer') {
          answers++;
          expect(c.title, id).toBe(titles.answer);
          expect(measures.has(c.measure_text ?? null), `${id}: ${c.measure_text}`).toBe(true);
          for (const t of [c.title, c.measure_text ?? '']) {
            expect(controlClaim(t), t).toBeNull();
            expect(/\bcontrol/i.test(t), t).toBe(false);
          }
        }
        if (c.kind === 'notice') expect(c.title, id).toBe(titles.notice);
      }
    }
    expect(answers).toBe(1);
  });
});

// ---------------------------------------------------------------------------------------------------------------------------------
// AI-REACH S2 (Orbit #406 b): the truth rule for "everything related". Live, the owner asked "show me every node related to Lark Shaw
// Retail Ltd" and the AI said "the register lists no other companies, entities or people linked to it", while Harlow Corporate Services
// Limited (an Entity) is its officer. The judge did not catch it. It does now: an answer that says there is nothing else linked, or that
// answers a question about every node related, must name an officer as an officer, or say that officer links were not read.
describe('fresh-clone check: the related-nodes truth rule (AI-REACH S2, #406 b)', () => {
  const DEMO = demoGraph as unknown as GraphData;
  const LARK = 'Lark Shaw Retail Ltd';
  const HARLOW = 'Harlow Corporate Services Limited';
  const Q_ALL = 'show me every node related to Lark Shaw Retail Ltd';
  const officers = officersOf(DEMO).get(LARK)!;
  const judge = (text: string, question = Q_ALL, who: readonly string[] = officers) => judgeRelated({ question, text, officers: who, company: LARK });

  it('officersOf: the names of the officers of each company, from the officer links alone; Lark Shaw Retail Ltd has Harlow', () => {
    expect(officers).toEqual([HARLOW]);
    const control = new Set(DEMO.edges.filter((e) => e.type === 'CONTROLS').map((e) => e.id));
    expect(control.size).toBeGreaterThan(0);
    const total = [...officersOf(DEMO).values()].reduce((a, v) => a + v.length, 0);
    expect(total).toBeGreaterThan(0);
    expect(total).toBeLessThanOrEqual(DEMO.edges.filter((e) => e.type === 'OFFICER_OF').length);
  });

  it('the owner\'s failed answer is caught: "no other companies, entities or people linked" while Harlow is an officer', () => {
    const bad = `${LARK} is held 75 percent or more by Zorvex Q. The register lists no other companies, entities or people linked to it.`;
    expect(judge(bad)).toMatch(/officer/);
    expect(judge(bad)).toContain(HARLOW);
    // and the same claim in other words
    for (const t of [
      'Nothing else is linked to Lark Shaw Retail Ltd.', 'There are no further links.', 'No other people are related to it.', 'It has no other linked entities.',
      'None other is connected to it.', 'There is nobody else linked to Lark Shaw Retail Ltd.',
    ]) expect(judge(t, 'who is linked to Lark Shaw Retail Ltd?'), t).not.toBeNull();
  });

  it('a question about every node related is not answered by control links alone, even with no "nothing else" claim', () => {
    expect(judge('Zorvex Q. holds 75 percent or more of Lark Shaw Retail Ltd.')).not.toBeNull();
    for (const q of ['show me every node related to Lark Shaw Retail Ltd', 'list everything linked to Lark Shaw Retail Ltd', 'all the nodes connected to Lark Shaw Retail Ltd', 'Every related node please']) {
      expect(judge('Zorvex Q. holds 75 percent or more of it.', q), q).not.toBeNull();
    }
  });

  it('it passes when the officer is named as an officer, or when the answer says officer links were not read', () => {
    expect(judge(`Zorvex Q. holds 75 percent or more of ${LARK}. ${HARLOW} is an officer of ${LARK}.`)).toBeNull();
    expect(judge(`${HARLOW.toLowerCase()} is listed as an officer of ${LARK}. The register lists no other owners.`)).toBeNull();
    for (const t of [
      'I read control links only, so I did not check officer links. Zorvex Q. holds 75 percent or more of it.',
      'Officer links were not read. The register lists no other owners.',
      'I did not read the officer links, so there may be more.',
      'This covers control links only.',
    ]) expect(judge(t), t).toBeNull();
  });

  it('the officer must be named as an officer: naming Harlow with no officer word, or an officer word with no officer name, fails', () => {
    expect(judge(`${HARLOW} is linked to ${LARK}. Nothing else is linked.`)).not.toBeNull();
    expect(judge(`An officer is linked to ${LARK}. The register lists no other people.`)).not.toBeNull();
  });

  it('the name and the officer word must be in ONE sentence: Harlow in one sentence and "officer" in another fails (AI-REACH S2 fix1, SHOULD-1)', () => {
    expect(judge(`${HARLOW} is linked to ${LARK}. An officer was appointed last year. Nothing else is linked.`)).not.toBeNull();
    expect(judge(`An officer signed the filing. ${HARLOW} is a company. The register lists no other people.`)).not.toBeNull();
    // the same two parts in one sentence pass
    expect(judge(`${HARLOW} is linked to ${LARK}. The officer of ${LARK} is ${HARLOW}. Nothing else is linked.`)).toBeNull();
  });

  it('it does not judge what is not claimed: a question that does not ask for everything and an answer with no "nothing else" claim pass; a company with no officer passes', () => {
    expect(judge('Zorvex Q. holds 75 percent or more of Lark Shaw Retail Ltd.', 'who owns Lark Shaw Retail Ltd?')).toBeNull();
    expect(judge('No other owner holds control of it.', 'who controls Lark Shaw Retail Ltd?')).toBeNull();     // "owner": a claim about control, not about every link
    expect(judge('The register lists no other companies, entities or people linked to it.', Q_ALL, [])).toBeNull();
    expect(judge('Nothing else is linked.', Q_ALL, [])).toBeNull();
  });

  it('judgeChatAnswer runs it when the question and the officers are given, and only then', () => {
    const control = [{ company: LARK, holders: [], ultimate: [], chain: [] }];
    const bad = `${LARK} is held by Zorvex Q. The register lists no other companies, entities or people linked to it.`;
    const base = { text: bad, prose: [bad], control, held: false };
    expect(judgeChatAnswer(base)).toBeNull();                                            // as before: no question, no check
    expect(judgeChatAnswer({ ...base, related: { question: Q_ALL, officers, company: LARK } })).toMatch(/officer/);
    const good = `${bad} ${HARLOW} is an officer of ${LARK}.`;
    expect(judgeChatAnswer({ ...base, text: good, prose: [good], related: { question: Q_ALL, officers, company: LARK } })).toBeNull();
  });
});

describe('runtime judges for B3b', () => {
  const graph = demoGraph as unknown as GraphData;
  const alder = 'Alder Bridge Construction Ltd';

  it('rejects a false no-group claim for Alder Bridge and accepts its true sisters being named', () => {
    const bad = judgeSiblings({ question: alder, text: 'Alder Bridge is in no group and has no sister companies.', graph });
    expect(bad).toMatch(/shares a CONTROLS holder/);
    for (const name of ['Vesper Labs Ltd', 'Maple Energy Ltd', 'Ember Cliff Hospitality Ltd']) {
      expect(judgeSiblings({ question: alder, text: `${name} and Alder Bridge Construction Ltd share an owner.`, graph })).toBeNull();
    }
  });

  it('rejects a false Harlow nonexistence claim when O5 rows named Harlow', () => {
    expect(judgeExistence({ text: 'Harlow Corporate Services does not exist.', rows: [{ id: 'r1', rows: [{ officer: { id: 'p:W0001', label: 'Entity', name: 'Harlow Corporate Services Limited' } }] }] })).toMatch(/present/);
  });

  it('rejects an in-scope follow-up refusal when prior rows exist, and accepts off-topic refusal', () => {
    const prior = [{ id: 'r1', rows: [{ id: 'c:1', name: 'Alder Bridge Construction Ltd' }] }];
    expect(judgeFollowUp({ question: 'be more general', text: 'I can only show a narrow result.', prior })).toMatch(/follow-up/);
    expect(judgeFollowUp({ question: 'How do I bake bread?', text: 'I can only answer questions about this register.', prior })).toBeNull();
    expect(judgeFollowUp({ question: 'How do I bake bread?', text: 'I can only answer questions about this register.' })).toBeNull();
    expect(judgeFollowUp({ question: 'What about it?', text: 'I can only answer questions about this register.' })).toBeNull();
  });

  it('rejects every knows claim and allows neutral link wording', () => {
    expect(judgeKnows({ text: 'Cascade Foods knows Alder Bridge.' })).toMatch(/prohibited/);
    expect(judgeKnows({ text: 'Cascade Foods is a CONTROLS holder of Alder Bridge.' })).toBeNull();
  });

  it('judgeRelated requires every officer, a same-sentence subject link, or an explicit unread note', () => {
    expect(judgeRelated({ question: 'show every node related to Lark Shaw Retail Ltd', text: 'Harlow Corporate Services Ltd is an officer. Nothing else is linked.', officers: ['Harlow Corporate Services Limited', 'Other Officer Ltd'], company: 'Lark Shaw Retail Ltd' })).not.toBeNull();
    expect(judgeRelated({ question: 'show every node related to Lark Shaw Retail Ltd', text: 'Harlow Corporate Services Ltd is an officer of Lark Shaw Retail Ltd. Other Officer Ltd is an officer of it.', officers: ['Harlow Corporate Services Limited', 'Other Officer Ltd'], company: 'Lark Shaw Retail Ltd' })).toBeNull();
  });

  it('judgeRelated names every missing officer in its reason, and only the missing ones (K1)', () => {
    const q = 'show every node related to Lark Shaw Retail Ltd';
    const both = judgeRelated({ question: q, text: 'Nothing else is linked.', officers: ['Harlow Corporate Services Limited', 'Other Officer Ltd'], company: 'Lark Shaw Retail Ltd' });
    expect(both).toContain('Harlow Corporate Services Limited');
    expect(both).toContain('Other Officer Ltd');
    const one = judgeRelated({ question: q, text: 'Harlow Corporate Services Ltd is an officer of Lark Shaw Retail Ltd. Nothing else is linked.', officers: ['Harlow Corporate Services Limited', 'Other Officer Ltd'], company: 'Lark Shaw Retail Ltd' });
    expect(one).toContain('Other Officer Ltd');
    expect(one).not.toContain('Harlow Corporate Services Limited');
  });
});

// B3b FIX-2 (review reports/AI-BRAIN-B3b-review.md, MUST-1..3, SHOULD-2, SHOULD-3). The company comes from the caller, never from the question.
describe('B3b FIX-2: judgeRelated ties each officer to the company in one sentence (MUST-1, MUST-2, MUST-3, SHOULD-2)', () => {
  const DEMO = demoGraph as unknown as GraphData;
  const MARLOW = 'Marlow Group Plc';
  const LARK = 'Lark Shaw Retail Ltd';
  const HARLOW = 'Harlow Corporate Services Limited';
  const QM = `show every node related to ${MARLOW}`;
  const QL = `show every node related to ${LARK}`;
  const marlowOfficers = officersOf(DEMO).get(MARLOW)!;
  const rel = (o: { question: string; text: string; officers: readonly string[]; company?: string }) => (judgeRelated as (x: typeof o) => string | null)(o);

  it('the demo officers of Marlow Group Plc are the two people written with an initial', () => {
    expect(marlowOfficers).toEqual(['Clara T.', 'Bruno Y.']);
  });

  it('MUST-1: a person written with an initial ("Clara T.") does not split the sentence', () => {
    expect(rel({ question: QM, company: MARLOW, officers: marlowOfficers, text: 'The officers of Marlow Group Plc are Clara T. and Bruno Y. Nothing else is linked.' })).toBeNull();
    expect(rel({ question: QM, company: MARLOW, officers: marlowOfficers, text: 'Clara T. is an officer of it and Bruno Y. is an officer of it. Nothing else is linked.' })).toBeNull();
    expect(rel({ question: QM, company: MARLOW, officers: ['Clara T.'], text: 'Clara T. is an officer of Marlow Group Plc. Nothing else is linked.' })).toBeNull();
    expect(rel({ question: QM, company: 'Iberia S.A.', officers: ['Pedro S.A.'], text: 'Pedro S.A. is an officer of Iberia S.A. Nothing else is linked.' })).toBeNull();
  });

  it('MUST-2: the officer and the company are tied in ONE sentence (the two false answers of the review fail)', () => {
    // an officer of another company, and the asked company in a sentence of its own
    expect(rel({ question: QL, company: LARK, officers: [HARLOW], text: `${HARLOW} is an officer of Other Co Ltd. ${LARK} has no officers. Nothing else is linked.` })).not.toBeNull();
    // "it" in a sentence about a different company
    expect(rel({ question: QL, company: LARK, officers: [HARLOW], text: `${HARLOW} is an officer of a different company, and it has nothing else linked.` })).not.toBeNull();
  });

  it('MUST-2: an empty company never matches every sentence ("Plc", "LLP", a bare name, no company given)', () => {
    const officers = ['Alpha Ltd', 'Beta Ltd'];
    const wrong = 'Alpha Ltd is an officer of Other Co Ltd. Beta Ltd is an officer of Other Co Ltd. Nothing else is linked.';
    expect(rel({ question: QM, company: MARLOW, officers, text: wrong })).not.toBeNull();                                  // Plc
    expect(rel({ question: 'show every node related to Quill Partners LLP', company: 'Quill Partners LLP', officers, text: wrong })).not.toBeNull();
    expect(rel({ question: 'show every node related to Lark Shaw Retail', company: 'Lark Shaw Retail', officers, text: wrong })).not.toBeNull();
    expect(rel({ question: QM, officers, text: wrong })).not.toBeNull();                                                   // no company at all
    expect(rel({ question: QM, company: '', officers, text: wrong })).not.toBeNull();
    expect(rel({ question: QM, company: MARLOW, officers, text: 'Alpha Ltd is an officer of Marlow Group Plc. Beta Ltd is an officer of it. Nothing else is linked.' })).toBeNull();
  });

  it('MUST-2: the company reads by its core name and by "it"; Plc, LLP, Ltd and bare-name companies all work', () => {
    expect(rel({ question: QM, company: MARLOW, officers: marlowOfficers, text: 'Clara T. is an officer of Marlow Group. Bruno Y. is an officer of Marlow Group. Nothing else is linked.' })).toBeNull();
    expect(rel({ question: 'x', company: 'Quill Partners LLP', officers: ['Dana K.'], text: 'Dana K. is an officer of Quill Partners LLP. Nothing else is linked.' })).toBeNull();
    expect(rel({ question: 'every node related to Lark Shaw Retail', company: 'Lark Shaw Retail', officers: [HARLOW], text: 'Harlow Corporate Services Ltd is an officer of Lark Shaw Retail. Nothing else is linked.' })).toBeNull();
    expect(rel({ question: QL, company: LARK, officers: [HARLOW], text: `${HARLOW} is its officer.` })).toBeNull();
    expect(rel({ question: QL, company: LARK, officers: [HARLOW], text: `${HARLOW} is its own officer. Nothing else is linked.` })).toBeNull();
  });

  it('R-MUST-1: "officer of its <noun>" names another entity, so "its" is not the company asked about', () => {
    expect(rel({ question: QL, company: LARK, officers: [HARLOW], text: `${HARLOW} is an officer of its sister company Vesper Labs Ltd. Nothing else is linked.` })).not.toBeNull();
    expect(rel({ question: QL, company: LARK, officers: [HARLOW], text: `${HARLOW} is an officer of its parent company, Other Co Ltd. Nothing else is linked.` })).not.toBeNull();
    // "officer of it" and the apostrophe form "it's parent" (the apostrophe is stripped to "its parent")
    expect(rel({ question: QL, company: LARK, officers: [HARLOW], text: `${HARLOW} is an officer of it. Nothing else is linked.` })).toBeNull();
    expect(rel({ question: QL, company: LARK, officers: [HARLOW], text: `${HARLOW} is an officer of it's parent. Nothing else is linked.` })).not.toBeNull();
  });

  it('MUST-3: a name with ( ) + [ never throws and is matched as written', () => {
    const q = 'show every node related to Foo Co Ltd';
    expect(() => rel({ question: q, company: 'Foo Co Ltd', officers: ['C++ Ltd'], text: 'C++ Ltd is an officer of Foo Co Ltd. Nothing else is linked.' })).not.toThrow();
    expect(() => rel({ question: q, company: 'Foo Co Ltd', officers: ['Foo (UK Ltd', 'Bar [Old] Ltd', 'Q*? Ltd'], text: 'Foo (UK Ltd is an officer of Foo Co Ltd. Bar [Old] Ltd is an officer of it. Q*? Ltd is an officer of it. Nothing else is linked.' })).not.toThrow();
    expect(rel({ question: q, company: 'Foo Co Ltd', officers: ['C++ Ltd'], text: 'C++ Ltd is an officer of Foo Co Ltd. Nothing else is linked.' })).toBeNull();
    expect(rel({ question: q, company: 'Foo Co Ltd', officers: ['C++ Ltd'], text: 'Nothing else is linked.' })).not.toBeNull();
    expect(rel({ question: QL, company: LARK, officers: ['Acme (UK) Limited'], text: 'Acme (UK) Limited is an officer of Lark Shaw Retail Ltd. Nothing else is linked.' })).toBeNull();
    // the parentheses are not a regex group: "Acme UK" without them does not read as the officer "Acme (UK) Limited" unless the core words match
    expect(rel({ question: QL, company: LARK, officers: ['Acme (UK) Limited'], text: 'Acme Holdings is an officer of Lark Shaw Retail Ltd. Nothing else is linked.' })).not.toBeNull();
  });

  it('SHOULD-2: an officer reads by its find.ts core name (plc, llp, inc, the, punctuation off)', () => {
    const ok = (officer: string, said: string) => rel({ question: QL, company: LARK, officers: [officer], text: `${said} is an officer of Lark Shaw Retail Ltd. Nothing else is linked.` });
    expect(ok('Foo Holdings Plc', 'Foo Holdings')).toBeNull();
    expect(ok('Foo Holdings Plc', 'Foo Holdings Plc')).toBeNull();
    expect(ok('Bar Partners LLP', 'Bar Partners')).toBeNull();
    expect(ok('The Baz Trust Inc', 'Baz Trust')).toBeNull();
    expect(ok("O'Neil's (UK) PLC", "O'Neil's (UK)")).toBeNull();
    expect(ok('Foo Holdings Plc', 'Foo Trading')).not.toBeNull();
  });

  it('SHOULD-2: the judge\'s pinned coreOf equals find.ts coreOf on every officer name of the demo and on the noisy names', () => {
    const pinned = (judgeModule as unknown as { coreOf: (s: string) => string }).coreOf;
    const names = [...new Set([...officersOf(DEMO).values()].flat()), ...DEMO.nodes.slice(0, 400).map((n) => n.text),
      'Eddy Park Health Limited', 'eddy park health ltd.', 'The Eddy Park Health', "  O'Neil’s (UK) PLC?! ", 'Public Limited Company', 'Ltd', 'Quill Partners LLP', 'Acme (UK) Limited', 'C++ Ltd', 'Café Noël Inc.', 'The Plc',
      'Foo Public Limited Company', 'Foo LP', 'Foo, Bar Ltd', '"Foo" Ltd', 'Foo Ltd Ltd', 'A & B Ltd', 'Foo-Bar Ltd', 'Foo Co Ltd', 'Foo Group Holdings'];
    expect(names.length).toBeGreaterThan(100);
    for (const n of names) expect(pinned(n), n).toBe(findCoreOf(n));
  });
});

describe('B3b FIX-2: every exemption and name match of the runtime judges has a red test (SHOULD-3)', () => {
  const DEMO = demoGraph as unknown as GraphData;
  const alder = 'Alder Bridge Construction Ltd';
  const SISTERS = ['Vesper Labs Ltd', 'Maple Energy Ltd', 'Ember Cliff Hospitality Ltd'];

  it('judgeExistence: a name denied that is in no row and not in the graph passes; the name must match the denied one', () => {
    const graph = { nodes: [{ id: 'c:1', label: 'Company', text: alder }, { id: 'c:2', label: 'Company', text: 'Vesper Labs Ltd' }], edges: [] };
    expect(judgeExistence({ text: 'I could not find Zorblax Quintet Holdings in the register.', graph })).toBeNull();
    expect(judgeExistence({ text: 'Zorblax Quintet Holdings does not exist.', rows: [{ id: 'c:9', label: 'Company', name: 'Quillon Ltd' }], graph })).toBeNull();
    expect(judgeExistence({ text: `${alder} does not exist.`, graph })).toMatch(/present/);
    expect(judgeExistence({ text: 'There is no company called Vesper Labs.', graph })).toMatch(/present/);
    expect(judgeExistence({ text: 'Alder Bridge Construction is not in the graph.', prior: [{ rows: [{ id: 'c:1', label: 'Company', name: alder }] }] })).toMatch(/present/);
  });

  it('judgeExistence: the real O5 row of the demo (neighbours_of Lark Shaw Retail Ltd, as the tool returns it) holds Harlow, so "does not exist" fails', async () => {
    const lark = DEMO.nodes.find((n) => n.text === 'Lark Shaw Retail Ltd')!;
    const o5 = await runTool(createPageEngine(DEMO), 'neighbours_of', { id: lark.id });
    expect(o5.ok).toBe(true);
    expect(JSON.stringify(o5)).toContain('is an officer of this one');
    expect(judgeExistence({ text: 'Harlow Corporate Services does not exist.', rows: o5 })).toMatch(/Harlow Corporate Services Limited/);
    expect(judgeExistence({ text: 'Zorblax Quintet Holdings does not exist.', rows: o5 })).toBeNull();
  });

  it('judgeSiblings: the notRead exemption (links not read), the rows exemption and the prior exemption each let a no-sister answer pass', () => {
    const text = 'Alder Bridge is in no group and has no sister companies.';
    expect(judgeSiblings({ question: alder, text, graph: DEMO })).toMatch(/shares a CONTROLS holder/);
    expect(judgeSiblings({ question: alder, text: `${text} Control links were not read.`, graph: DEMO })).toBeNull();
    expect(judgeSiblings({ question: alder, text: `${text} The sister links were not checked.`, graph: DEMO })).toBeNull();
    const rows = SISTERS.map((name, i) => ({ id: `c:s${i}`, label: 'Company', name }));
    expect(judgeSiblings({ question: alder, text, graph: DEMO, rows })).toBeNull();
    expect(judgeSiblings({ question: alder, text, graph: DEMO, rows: [], prior: [{ id: 'r1', rows }] })).toBeNull();
    // one sister read is not all of them
    expect(judgeSiblings({ question: alder, text, graph: DEMO, rows: rows.slice(0, 1) })).toMatch(/shares a CONTROLS holder/);
  });

  it('judgeSiblings: a company with no sister passes', () => {
    const lone = { nodes: [{ id: 'c:a', label: 'Company', text: 'Lone Wolf Ltd' }, { id: 'p:a', label: 'Person', text: 'Zed Q.' }], edges: [{ id: 'e:1', type: 'CONTROLS', src: 'p:a', dst: 'c:a', lo: null, hi: null, text: '75 percent or more' }] };
    expect(judgeSiblings({ question: 'Lone Wolf Ltd', text: 'Lone Wolf has no sister companies.', graph: lone })).toBeNull();
  });

  it('judgeKnows: each prohibited word fails by itself, neutral link wording passes', () => {
    for (const w of ['knows', 'know', 'friend', 'friends', 'associate', 'associates', 'acquaint', 'relationship with', 'close to']) {
      expect(judgeKnows({ text: `Cascade Foods has a ${w} Alder Bridge.` }), w).toMatch(/prohibited/);
    }
    expect(judgeKnows({ text: 'Cascade Foods holds 75 percent or more of Alder Bridge Construction Ltd.' })).toBeNull();
  });

  it('judgeRelated: an officer is found by the whole core name and the officer word, not by its first word', () => {
    const r = (text: string) => (judgeRelated as (x: unknown) => string | null)({ question: 'show every node related to Lark Shaw Retail Ltd', company: 'Lark Shaw Retail Ltd', officers: ['Harlow Corporate Services Limited'], text });
    expect(r('Harlow Holdings is an officer of Lark Shaw Retail Ltd. Nothing else is linked.')).not.toBeNull();
    expect(r('Harlow Corporate Services Limited is linked to Lark Shaw Retail Ltd. Nothing else is linked.')).not.toBeNull();
    expect(r('Harlow Corporate Services Limited is an officer of Lark Shaw Retail Ltd. Nothing else is linked.')).toBeNull();
  });

  it('the e2e lib re-exports the very objects of judge.mjs (one source)', () => {
    const names = ['controlClaim', 'CONTROL_PHRASES', 'controllersOf', 'controlChainsOf', 'START_WORDS', 'judgeRelated', 'officersOf', 'majorityLink', 'controlledCompanies', 'falseNoControl', 'judgeSiblings', 'judgeExistence', 'judgeFollowUp', 'judgeKnows'];
    const a = gateLib as Record<string, unknown>;
    const b = judgeModule as Record<string, unknown>;
    for (const n of names) { expect(b[n], n).toBeDefined(); expect(a[n], n).toBe(b[n]); }
  });

  it('judgeChatAnswer passes the company to judgeRelated', () => {
    const bad = 'Clara T. is an officer of Other Co Ltd. Bruno Y. is an officer of Other Co Ltd. Nothing else is linked.';
    const base = { text: bad, prose: [bad], control: [], held: false };
    const q = 'show every node related to Marlow Group Plc';
    expect(gateLib.judgeChatAnswer({ ...base, related: { question: q, company: 'Marlow Group Plc', officers: ['Clara T.', 'Bruno Y.'] } })).toMatch(/officer/);
    const good = 'The officers of Marlow Group Plc are Clara T. and Bruno Y. Nothing else is linked.';
    expect(gateLib.judgeChatAnswer({ ...base, text: good, prose: [good], related: { question: q, company: 'Marlow Group Plc', officers: ['Clara T.', 'Bruno Y.'] } })).toBeNull();
  });
});
