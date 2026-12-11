// MODE-PANELS (a): each Explore panel says what it is at its top, in one header: a label and one plain line. The words are COMPUTED by one
// pure function of (mode, health.agent, engine.ranBy), never written into a panel. The truth rule decides them (T6, G18, Orbit 19 Nov):
//  - Without AI says "Relate only" only where Relate runs the query (ranBy relate_local / relate_tab); the page door says "Fixed queries"
//    (WOA-WORDING, owner #381: no visible "No AI");
//  - With AI never claims a live AI on a build that only replays (agent replay_only, or not known yet): it says worked examples, written by hand (Orbit FX0 MUST-2);
//  - a live AI (hosted, or a visitor's own key): "Relate runs the queries, right in your browser." (owner #1046, ui_text agent.relate_line; it replaces Orbit R2's
//    "Claude picks the queries. Relate runs them." and names no model). Only the label follows the door: "AI + Relate", or "AI + VEIL" on the page's own tools.
// The hosted rows are pure-function tests only: no hosted backend exists yet.
import { describe, expect, it } from 'vitest';
import type { AgentMode } from '../../backend/types';
import type { RanBy } from '../../relate/engine';
import uiText from '../../../../contracts/ui_text.json';
import type { Door } from '../../backend/types';
import type { TabState } from '../../core/relate';
import { NO_TAB, agentRanBy, modeHead, tabHead, traceRuns, type TabHead } from './modeHead';
import { cypherNoticeFor } from '../../chat/strings';

const AGENTS: Array<AgentMode | null | undefined> = [undefined, null, 'replay_only', 'hosted', 'byok'];
const RANBYS: Array<RanBy | null | undefined> = [undefined, null, 'page', 'relate_local', 'relate_tab'];
const isRelate = (r: RanBy | null | undefined) => r === 'relate_local' || r === 'relate_tab';
const isLive = (a: AgentMode | null | undefined) => a === 'hosted' || a === 'byok';

// WOA-WORDING (owner #381, Orbit; WITHOUT-AI-DESIGN sec 4.1 and rows 20-22, option B): the Without AI head names what runs, not what
// is missing. "No AI." leaves both lines. Row 20's story line waits for WOA-STORY. Orbit (19 Nov, call 2): the head keeps "Fixed
// queries" and the line drops the repeat, so it reads "Worked out on this page."
const FIXED = { label: 'Fixed queries', line: 'Worked out on this page.' };
const RELATE_LOCAL = { label: 'Relate only', line: 'Relate runs the query you pick, on your machine.' };
const RELATE_TAB = { label: 'Relate only', line: 'Relate runs the query you pick, in your browser tab.' };
/** The owner's four phrases (owner #381): no head says any of them, in any case. */
const BANNED = /\b(with\s+ai|without\s+ai|no\s+ai|ai\s+off)\b/i;
// Orbit 19 Nov (FX0f item 2, option B): the band is short, label then line; the empty thread keeps the full welcome sentence
const WORKED = { label: 'Worked examples', line: 'Pick one to see how Ask answers.' };
const LINE = 'Relate runs the queries, right in your browser.';
const AI_RELATE = { label: 'AI + Relate', line: LINE };
const AI_PAGE = { label: 'AI + VEIL', line: LINE };

describe('Without AI: the label is pinned by ranBy, whatever the agent', () => {
  it('the page door (and a door not known yet) says "Fixed queries" and that the page works the answer out', () => {
    for (const agent of AGENTS) {
      for (const ranBy of [undefined, null, 'page'] as const) expect(modeHead('relate', agent, ranBy), `${agent} ${ranBy}`).toEqual(FIXED);
    }
  });
  it('"Relate only" exactly where Relate runs the query: relate_local and relate_tab, each line saying where it runs', () => {
    for (const agent of AGENTS) {
      expect(modeHead('relate', agent, 'relate_local')).toEqual(RELATE_LOCAL);
      expect(modeHead('relate', agent, 'relate_tab')).toEqual(RELATE_TAB);
    }
  });
  // Owner #381 (19 Nov) replaces Orbit's earlier ruling 1 ("every Without AI head says 'No AI' exactly once"): no visible string says
  // With AI, Without AI, no AI or AI off, so no Without AI head says any of them, in the label or in the line.
  it('no Without AI head says With AI, Without AI, no AI or AI off, in the label or in the line', () => {
    for (const agent of AGENTS) {
      for (const ranBy of RANBYS) {
        const h = modeHead('relate', agent, ranBy);
        expect(`${h.label} ${h.line}`, `${agent} ${ranBy}`).not.toMatch(BANNED);
        expect(`${h.label} ${h.line}`, `${agent} ${ranBy}`).not.toMatch(/\bAI\b/);
      }
    }
  });
  it('the page door line is the plain one Orbit ruled; the Relate door lines name where Relate runs', () => {
    expect(modeHead('relate', 'replay_only', 'page').line).toBe('Worked out on this page.');
    expect(modeHead('relate', 'replay_only', 'relate_local').line).toBe('Relate runs the query you pick, on your machine.');
    expect(modeHead('relate', 'replay_only', 'relate_tab').line).toBe('Relate runs the query you pick, in your browser tab.');
  });
});

describe('With AI: never a live claim on a build that only replays', () => {
  it('replay_only (every build today) and an agent not known yet: it says worked examples and invites the visitor to see how Ask answers, on every door', () => {
    for (const agent of [undefined, null, 'replay_only'] as const) {
      for (const ranBy of RANBYS) expect(modeHead('ai', agent, ranBy), `${agent} ${ranBy}`).toEqual(WORKED);
    }
  });
  it('a live AI with Relate behind it (hosted or byok on relate_local / relate_tab): owner #1046, word for word', () => {
    for (const agent of ['hosted', 'byok'] as const) {
      expect(modeHead('ai', agent, 'relate_tab')).toEqual(AI_RELATE);
      expect(modeHead('ai', agent, 'relate_local')).toEqual(AI_RELATE);
    }
  });
  it('a live AI on the page tools: the same approved line under the page label (a truth risk the OWNER-1039 report names), and no product code is credited', () => {
    for (const agent of ['hosted', 'byok'] as const) {
      for (const ranBy of [undefined, null, 'page'] as const) expect(modeHead('ai', agent, ranBy)).toEqual(AI_PAGE);
    }
  });
  it('a build that only replays never says the AI recorded or ran anything: both example files are hand-written (Orbit FX0 MUST-2)', () => {
    for (const agent of [undefined, null, 'replay_only'] as const) {
      for (const ranBy of RANBYS) {
        const h = modeHead('ai', agent, ranBy);
        expect(`${h.label} ${h.line}`, `${agent} ${ranBy}`).not.toMatch(/recorded|runs? of the AI|AI runs?|played back/i);
        expect(h, `${agent} ${ranBy}`).toEqual(WORKED);
      }
    }
  });
  it('the With AI words never say "No AI" (owner RV31: that read as broken on the With AI tab), nor any of the four phrases (owner #381)', () => {
    for (const agent of AGENTS) for (const ranBy of RANBYS) expect(JSON.stringify(modeHead('ai', agent, ranBy))).not.toMatch(/No AI/);
    for (const agent of AGENTS) for (const ranBy of RANBYS) expect(JSON.stringify(modeHead('ai', agent, ranBy))).not.toMatch(BANNED);
  });
});

describe('the truth table as a whole (every mode, agent and door)', () => {
  const all = (['ai', 'relate'] as const).flatMap((mode) => AGENTS.flatMap((agent) => RANBYS.map((ranBy) => ({ mode, agent, ranBy, head: modeHead(mode, agent, ranBy) }))));
  it('covers 50 cases, each with a short label and one line', () => {
    expect(all.length).toBe(50);
    for (const c of all) {
      expect(c.head.label.length, c.head.label).toBeGreaterThan(2);
      expect(c.head.label.length, c.head.label).toBeLessThanOrEqual(18);
      expect(c.head.line.length, c.head.line).toBeGreaterThan(20);
      expect(c.head.line).toMatch(/\.$/);
    }
  });
  it('Relate is said to run something only by Without AI where ranBy is relate_*, or by a live agent (owner #1046: its line is the approved one on every door)', () => {
    for (const c of all) {
      const says = /\bRelate\b/.test(`${c.head.label} ${c.head.line}`);
      expect(says, JSON.stringify(c)).toBe((c.mode === 'relate' && isRelate(c.ranBy)) || (c.mode === 'ai' && isLive(c.agent)));
    }
  });
  it('no head names Claude or a model (owner #1046), and no head claims a live pick ("picks", "live")', () => {
    for (const c of all) {
      const text = `${c.head.label} ${c.head.line}`;
      expect(text, JSON.stringify(c)).not.toMatch(/\bClaude\b|claude-|\bpicks\b|\blive\b/i);
    }
  });
  // Orbit (19 Nov, call 2): the line under a label never says the label again (it read "Fixed queries" over "Fixed queries, ...").
  it('no line repeats its own label, in any case', () => {
    for (const c of all) expect(c.head.line.toLowerCase(), JSON.stringify(c)).not.toContain(c.head.label.toLowerCase());
  });
  it('plain words: no em or en dash, no "random", no word of checking or approving next to a brand (MA1)', () => {
    for (const c of all) {
      const text = `${c.head.label} ${c.head.line}`;
      expect(text).not.toMatch(/[–—]|random/i);
      expect(text).not.toMatch(/supervis|check|verif|approv|validat|review|guarantee|vouch|endors|oversee/i);
    }
  });
  it('pure: the same inputs give equal words every time, and a caller cannot change the next answer', () => {
    const a = modeHead('relate', 'hosted', 'relate_tab');
    (a as { label: string }).label = 'changed';
    expect(modeHead('relate', 'hosted', 'relate_tab')).toEqual(RELATE_TAB);
    for (const c of all) expect(modeHead(c.mode, c.agent, c.ranBy)).toEqual(c.head);
  });
});

// R2 W5b (RELATE-DESIGN sec 2.3, Orbit Q2 and Q3): the truth switch. The Without AI header follows the tab runtime: while Relate starts it
// already says the Relate words, with a status line that says "starting" (never "live"); ready: the Relate words, no status; failed, no
// auto-start, a Run that waited 10 s, or a store that is not the page's: the page words, with the error line (when there is one) and "Until
// Relate is running in this tab, this page answers with its own code." The With AI header never follows the tab (R4 moves the agent's tools).
describe('the tab runtime rows (tabHead, and modeHead with it)', () => {
  const TR = uiText.tab_runtime;
  const PAGE_ANSWERS = 'Until Relate is running in this tab, this page answers with its own code.';
  const STARTING = 'Relate is starting in this tab.';
  const ok = { wired: true, door: 'fixture' as Door, pending: false, allowed: true, waited: false, sameStore: true };
  const LOADING: TabState = { s: 'loading', phase: 'nodes', done: 2, total: 9 };
  const READY: TabState = { s: 'ready', store: {} as never, ms: { wasm: 0, fetch: 0, build: 0, open: 0, total: 0 } };
  const STATES: TabState[] = [{ s: 'off' }, LOADING, { s: 'restarting', reason: 'timeout' }, READY, { s: 'failed', code: 'fetch_failed' }, { s: 'failed', code: 'unsupported' }];

  it('the words are the contract\'s: "starting" is one new line in tab_runtime; the page answers line is the existing one', () => {
    expect(TR.starting).toBe(STARTING);
    expect(TR.page_answers).toBe(PAGE_ANSWERS);
  });
  it('not wired, the local door, or a door not known yet: no tab row at all (the header is the ranBy row)', () => {
    for (const st of STATES) {
      expect(tabHead({ ...ok, wired: false, state: st })).toEqual(NO_TAB);
      expect(tabHead({ ...ok, door: 'local', state: st })).toEqual(NO_TAB);
      expect(tabHead({ ...ok, door: null, state: st })).toEqual(NO_TAB);
      expect(tabHead({ ...ok, door: undefined, state: st })).toEqual(NO_TAB);
    }
  });
  it('Health not answered yet (pending) counts as the page\'s door, so the header does not change when Health arrives; a failed Health (settled, no door) gives no row', () => {
    for (const st of STATES.filter((x) => x.s !== 'ready')) expect(tabHead({ ...ok, door: undefined, pending: true, state: st })).toEqual(tabHead({ ...ok, state: st }));
    // ready before Health answered: the store cannot be checked against the page's snapshot yet, so it is still starting (no claim, no flip)
    expect(tabHead({ ...ok, door: undefined, pending: true, state: READY, sameStore: false })).toEqual({ kind: 'starting', status: STARTING });
    expect(tabHead({ ...ok, door: null, pending: false, state: { s: 'off' } })).toEqual(NO_TAB);
    expect(tabHead({ ...ok, door: 'local', pending: true, state: { s: 'off' } })).toEqual(NO_TAB);
  });
  it('starting: off before the auto-start, loading (with the phase), restarting (with its reason); each status says "starting"', () => {
    expect(tabHead({ ...ok, state: { s: 'off' } })).toEqual({ kind: 'starting', status: STARTING });
    expect(tabHead({ ...ok, state: LOADING })).toEqual({ kind: 'starting', status: `${STARTING} ${TR.phase.nodes}` });
    expect(tabHead({ ...ok, state: { s: 'restarting', reason: 'trap' } })).toEqual({ kind: 'starting', status: TR.restarting.trap });
    for (const door of ['fixture', 'site'] as const) expect(tabHead({ ...ok, door, state: LOADING }).kind).toBe('starting');
  });
  it('ready on the page\'s own store: ready, no status', () => {
    expect(tabHead({ ...ok, state: READY })).toEqual({ kind: 'ready' });
  });
  it('the failure rows: failed (its error line, then the page answers line); a store not the page\'s, no auto-start, a Run that waited: the page answers line', () => {
    expect(tabHead({ ...ok, state: { s: 'failed', code: 'fetch_failed' } })).toEqual({ kind: 'failed', status: `${TR.error.fetch_failed} ${PAGE_ANSWERS}` });
    expect(tabHead({ ...ok, state: READY, sameStore: false })).toEqual({ kind: 'failed', status: PAGE_ANSWERS });
    for (const st of [{ s: 'off' }, LOADING] as TabState[]) {
      expect(tabHead({ ...ok, allowed: false, state: st })).toEqual({ kind: 'failed', status: PAGE_ANSWERS });
      expect(tabHead({ ...ok, waited: true, state: st })).toEqual({ kind: 'failed', status: PAGE_ANSWERS });
    }
    expect(tabHead({ ...ok, waited: true, state: READY }), 'once the page took over, a late ready does not flip the header back').toEqual({ kind: 'failed', status: PAGE_ANSWERS });
  });
  it('modeHead Without AI: starting and ready say the Relate words (no flash at ready); failed says the page words; the status rides along', () => {
    const starting = tabHead({ ...ok, state: LOADING });
    for (const ranBy of RANBYS) {
      expect(modeHead('relate', 'replay_only', ranBy, starting)).toEqual({ ...RELATE_TAB, status: starting.kind === 'starting' ? starting.status : '' });
      expect(modeHead('relate', 'replay_only', ranBy, { kind: 'ready' })).toEqual(RELATE_TAB);
      expect(modeHead('relate', 'replay_only', ranBy, { kind: 'failed', status: PAGE_ANSWERS })).toEqual({ ...FIXED, status: PAGE_ANSWERS });
      expect(modeHead('relate', 'replay_only', ranBy, NO_TAB)).toEqual(modeHead('relate', 'replay_only', ranBy));
    }
  });
  it('the starting and ready rows give the same label and line: the header never changes after first paint in the common path', () => {
    const a = modeHead('relate', 'replay_only', 'page', tabHead({ ...ok, state: { s: 'off' } }));
    const b = modeHead('relate', 'replay_only', 'relate_tab', tabHead({ ...ok, state: READY }));
    expect([a.label, a.line]).toEqual([b.label, b.line]);
  });
  it('With AI never follows the tab rows: the same words as with no tab row, for every agent and door', () => {
    const rows: TabHead[] = [NO_TAB, { kind: 'ready' }, tabHead({ ...ok, state: LOADING }), { kind: 'failed', status: PAGE_ANSWERS }];
    for (const agent of AGENTS) for (const ranBy of RANBYS) for (const t of rows) expect(modeHead('ai', agent, ranBy, t)).toEqual(modeHead('ai', agent, ranBy));
  });
  it('agentRanBy: until R4 the agent\'s tools run on hosted.ts\'s own engine (the page), so the tab never names Relate in the With AI header', () => {
    expect(agentRanBy('relate_tab')).toBe('page');
    for (const r of [undefined, null, 'page', 'relate_local'] as const) expect(agentRanBy(r)).toBe(r);
    expect(modeHead('ai', 'hosted', agentRanBy('relate_tab'))).toEqual(AI_PAGE);
  });
  it('Q3: no tab row ever says "live", and only the starting rows say "starting"', () => {
    const cases = STATES.flatMap((state) => [true, false].flatMap((allowed) => [true, false].flatMap((waited) => [true, false].map((sameStore) => tabHead({ ...ok, state, allowed, waited, sameStore })))));
    for (const t of cases) {
      const h = modeHead('relate', 'hosted', 'relate_tab', t);
      const text = `${h.label} ${h.line} ${'status' in h ? h.status : ''}`;
      expect(text, JSON.stringify(t)).not.toMatch(/\blive\b/i);
      expect(/\bstarting\b|Restarting/.test(text), JSON.stringify(t)).toBe(t.kind === 'starting');
    }
  });
});

// WOA-WORDING reconcile (Orbit, 20 Nov; R2 recheck SHOULD-A): every runtime claim follows R2's truth switch. No head or notice claims
// Relate before the switch says so, and once Relate is ready in the tab the claims that Relate runs the query become true and are said.
//  - traceRuns: Relate runs Trace's fixed queries now (the tab row ready, or the local door's Relate). Only then does the Ask tab's typed-Cypher
//    notice say "Trace shows the Cypher it runs"; otherwise it says the always-true "the fixed Cypher query for each question".
describe('WOA-WORDING reconcile: no head or notice claims Relate before R2\'s switch says so', () => {
  const ok = { wired: true, door: 'fixture' as Door, pending: false, allowed: true, waited: false, sameStore: true };
  const READY: TabState = { s: 'ready', store: {} as never, ms: { wasm: 0, fetch: 0, build: 0, open: 0, total: 0 } };
  const STATES: TabState[] = [{ s: 'off' }, { s: 'loading', phase: 'nodes', done: 2, total: 9 }, { s: 'restarting', reason: 'timeout' }, READY, { s: 'failed', code: 'fetch_failed' }];
  const rows: TabHead[] = [NO_TAB, ...STATES.flatMap((state) => [true, false].flatMap((allowed) => [true, false].flatMap((waited) => [true, false].flatMap((pending) => [true, false].map((sameStore) => tabHead({ ...ok, state, allowed, waited, sameStore, pending, door: pending ? undefined : 'fixture' }))))))];
  const RUNS = 'Ask takes plain questions, not typed Cypher. Trace shows the Cypher it runs.';
  const FIXED_NOTICE = 'Ask takes plain questions, not typed Cypher. Trace shows the fixed Cypher query for each question.';

  it('the notice words: "the Cypher it runs" only when Relate runs Trace\'s queries; never "every step"', () => {
    expect(cypherNoticeFor(true)).toBe(RUNS);
    expect(cypherNoticeFor(false)).toBe(FIXED_NOTICE);
    for (const b of [true, false]) expect(cypherNoticeFor(b)).not.toMatch(/\bevery\s+step\b/i);
  });
  it('traceRuns is true exactly on the ready row, or with no tab row on the local door\'s Relate', () => {
    for (const t of rows) for (const r of RANBYS) {
      expect(traceRuns(t, r), `${JSON.stringify(t)} ${r}`).toBe(t.kind === 'ready' || (t.kind === 'none' && r === 'relate_local'));
    }
  });
  it('OWNER-963: noEngineRanBy is gone with Trace\'s question form (its Run button was the only reader)', async () => {
    expect(Object.keys(await import('./modeHead'))).not.toContain('noEngineRanBy');
  });
  it('the sweep: a head names Relate, and a notice says Relate runs the query, only where the switch says so', () => {
    for (const t of rows) for (const r of RANBYS) {
      const h = modeHead('relate', 'replay_only', r, t);
      const relateHead = t.kind === 'starting' || t.kind === 'ready' || (t.kind === 'none' && isRelate(r));
      expect(/Relate/.test(`${h.label} ${h.line}`), `${JSON.stringify(t)} ${r}`).toBe(relateHead);
      if (traceRuns(t, r)) expect(relateHead).toBe(true); // the notice never runs ahead of the head
      expect(cypherNoticeFor(traceRuns(t, r)) === RUNS).toBe(t.kind === 'ready' || (t.kind === 'none' && r === 'relate_local'));
    }
  });
});
