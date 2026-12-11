// The hosted door pins the engine for each question. It reads door health once, follows the Explore-owned tab runtime without starting it,
// and never sends a turn until allowAgent accepts the pinned engine. Hard failures return the page to worked examples and notify subscribers.
import { agentStep } from '../agent/answer';
import { createTurnClient, type DoorClient, type DoorReading, type HealthCode } from '../agent/client';
import type { AgentErrorCode } from '../agent/contract';
import { noticeStep } from '../agent/notice';
import { runQuestion } from '../agent/loop';
import { createSession } from '../agent/session';
import { summaryOf, summarySubjects } from '../agent/summary';
import { ALLOW_PAGE_TOOLS, allowAgent } from '../agent/policy';
import { RELATE_TAB_WIRED, type TabRuntime, type TabState } from '../core/relate';
import { autoStartsHere, tabRuntime } from '../core/relate';
import { engineFor, type RelateEngine } from '../relate/engine';
import { TAB_SETTLE_MS, starting, waitForTab } from '../relate/tabWait';
import type { AgentMode, Backend, ExploreStep, Health } from './types';
import { SUMMARY_DEADLINE_MS, withDeadline } from './deadline';

import { firstQuestionProof } from './turnstile';

export interface HostedOptions {
  firstProof?: () => Promise<string | null>;
  client: DoorClient;
  /** Build the engine over the supplied tab for this check or question; null selects the page engine. */
  engine: (tab?: TabRuntime | null) => Promise<RelateEngine | null>;
  /** Explore owns startup. The hosted door observes this runtime but never starts it. */
  tab?: () => TabRuntime | null;
  /** Whether Explore is allowed to auto-start Relate in this browser. */
  autoStartAllowed?: boolean | (() => boolean);
  /** Whether the agent may use the page's own tools: the dev server with the flag only. */
  allowPageTools: boolean;
}

const DOWN: Record<HealthCode, AgentErrorCode> = {
  closed: 'closed', no_key: 'no_key', key_bad: 'upstream_auth', budget_exhausted: 'budget_exhausted', door_locked: 'closed',
  stale_client: 'stale_client', bad_response: 'bad_response', unreachable: 'unreachable',
};
export const COOLDOWN_FALLBACK_S = 60;
export const COOLDOWN_MAX_S = 120;
export { TAB_SETTLE_MS };

/**
 * OWNER-1065 A: the most one question may take from the page's side, whatever it waits on (the tab, the engine, the first-question proof, any turn). A turn has its own 30 s bound (client.ts);
 * nothing bounded the sum, so a question that waited on something with no end showed three grey lines for good. When this runs out the visitor reads the soft "took too long" line
 * (upstream_timeout, the AI stays) and the question's turns are told to stop. A normal question takes 6 to 20 seconds (four turns of 1 to 2.5 s, and the tab when it is still loading).
 */
export const QUESTION_DEADLINE_MS = 60_000;
/**
 * OWNER-1068: the paragraph of verified facts that opens the answer, from the page's fixed reads on the engine that ran the question (agent/summary.ts). It is composed after the question has
 * answered, outside the question's deadline, so a finished answer is never lost to it. It can hold the answer back for at most SUMMARY_DEADLINE_MS (5 s, deadline.ts): where the question ran on
 * the tab and the tab is not ready any more (a restart) the paragraph is left out rather than waited for, and whatever goes wrong while it is planned or read leaves it out too.
 */
async function summaryFor(engine: RelateEngine, tab: TabRuntime | null, tools: Parameters<typeof summarySubjects>[0]): Promise<string | null> {
  try {
    const subjects = summarySubjects(tools);
    if (subjects === null || (engine.ranBy === 'relate_tab' && tab !== null && tab.state().s !== 'ready')) return null;
    return await withDeadline(summaryOf(engine, subjects), SUMMARY_DEADLINE_MS, null);
  } catch { return null; }
}
/** The paragraph still to compose for an answered step: `explore` composes it once the question's deadline is behind it. */
const paragraphOf = new WeakMap<ExploreStep, () => Promise<string | null>>();
export const cooldownOf = (retryAfter: number | undefined): number => Math.min(COOLDOWN_MAX_S, Math.max(1, retryAfter ?? COOLDOWN_FALLBACK_S));

interface Reading { base: Health; door: DoorReading }
const autoStart = (o: HostedOptions): boolean => typeof o.autoStartAllowed === 'function' ? o.autoStartAllowed() : o.autoStartAllowed === true;

export function createHostedBackend(base: Backend, opts: HostedOptions): Backend {
  let pageEngineP: Promise<RelateEngine | null> | null = null;
  let session = createSession(); // the last answered question, for the recall_previous tool
  const getEngine = (tab: TabRuntime | null, fresh = false): Promise<RelateEngine | null> => {
    if (tab || fresh) return opts.engine(tab);
    return (pageEngineP ??= opts.engine(null).catch((err: unknown) => { pageEngineP = null; throw err; }));
  };
  const door = async (): Promise<DoorReading> => {
    try { return await opts.client.health(); }
    catch { return { ok: false, code: 'unreachable' }; }
  };
  let read: Promise<Reading> | null = null;
  const reading = (): Promise<Reading> => (read ??= Promise.all([base.health(), door()]).then(([b, d]) => ({ base: b, door: d })).catch((err: unknown) => { read = null; throw err; }));

  let dropped: AgentErrorCode | null = null;
  const subs = new Set<(h: Health) => void>();
  let watched: TabRuntime | null = null;
  let unwatch: (() => void) | null = null;
  const healthOf = (r: Reading, agent: AgentMode): Health => ({ ...structuredClone(r.base), agent: dropped !== null ? 'replay_only' : agent });
  const notify = (h: Health): void => {
    for (const fn of [...subs]) { try { fn(h); } catch { /* a subscriber error stays local */ } }
  };
  const attachTab = (tab: TabRuntime | null): void => {
    if (tab === watched) return;
    unwatch?.();
    watched = tab;
    unwatch = tab?.subscribe(() => {
      void reading().then((r) => computeHealth(r)).then(notify).catch(() => undefined);
    }) ?? null;
  };
  const computeHealth = async (r: Reading): Promise<Health> => {
    if (dropped !== null) return healthOf(r, 'replay_only');
    if (!r.door.ok) return healthOf(r, 'replay_only');
    const tab = opts.tab?.() ?? null;
    attachTab(tab);
    if (tab) {
      const state = tab.state();
      if (state.s === 'failed') return healthOf(r, 'replay_only');
      if (starting(state)) return healthOf(r, autoStart(opts) ? (r.door.key === 'own' ? 'byok' : 'hosted') : 'replay_only');
      if (state.s !== 'ready') return healthOf(r, 'replay_only');
      const sameSnapshot = state.store.manifest_sha256 === r.base.store.sha && state.store.dataset === tab.dataset;
      return healthOf(r, RELATE_TAB_WIRED && sameSnapshot && allowAgent({ ranBy: 'relate_tab' }, opts.allowPageTools) ? (r.door.key === 'own' ? 'byok' : 'hosted') : 'replay_only');
    }
    try {
      const e = await getEngine(null);
      return healthOf(r, e && allowAgent(e, opts.allowPageTools) ? (r.door.key === 'own' ? 'byok' : 'hosted') : 'replay_only');
    } catch { return healthOf(r, 'replay_only'); }
  };
  const drop = (code: AgentErrorCode, r: Reading): void => {
    dropped = code;
    notify(healthOf(r, 'replay_only'));
  };

  /** The work of one question (the bounded wrapper is `explore` below). `signal` ends the loop's turns when the question's deadline runs out. */
  const answerQuestion = async (input: Parameters<Backend['explore']>[0], signal: AbortSignal): Promise<ExploreStep> => {
    const conversation = session;
    try {
      if (input.command) return noticeStep(input.command.op === 'cypher' ? 'cypher' : 'command');
      const r = await reading();
      if (dropped !== null) return noticeStep(dropped);
      if (!r.door.ok) return noticeStep(DOWN[r.door.code] ?? 'unreachable');
      const tab = opts.tab?.() ?? null;
      attachTab(tab);
      let pinned: RelateEngine | null = null;
      if (tab) {
        let state = tab.state();
        if (state.s === 'failed') { drop('relate_down', r); return noticeStep('relate_down'); }
        // An off runtime is only awaited when Explore's auto-start path is allowed; an in-progress manual start is also observed.
        const waits = state.s !== 'ready' && (state.s !== 'off' || autoStart(opts));
        if (waits) state = (await waitForTab(tab)) ?? tab.state();
        if (state.s === 'failed') { drop('relate_down', r); return noticeStep('relate_down'); }
        if (state.s === 'ready') pinned = await getEngine(tab, true);
        else {
          // B2 FIX-1 SHOULD-2: the wait ran out while health still says hosted. Where the page may not answer (a production build), say Relate is
          // still loading (soft: the visitor asks again); never the "switched off" line, which is not true here.
          const page = await getEngine(null);
          if (waits && !(page && allowAgent(page, opts.allowPageTools))) return noticeStep('tab_not_ready');
          pinned = page;
        }
      } else {
        pinned = await getEngine(null);
      }
      if (!pinned || !allowAgent(pinned, opts.allowPageTools)) return noticeStep('closed');
      const firstProof = r.door.key === 'site' ? opts.firstProof ?? (() => firstQuestionProof(import.meta.env.VITE_TURNSTILE_SITE_KEY)) : undefined;
      const out = await runQuestion(input.text ?? '', { engine: pinned, client: opts.client, session: conversation, firstProof, signal });
      if (out.kind === 'answered') {
        const step = agentStep(out, pinned);
        paragraphOf.set(step, () => summaryFor(pinned, tab, out.tools));
        return step;
      }
      if (out.hard && !signal.aborted) drop(out.code, r);   // a failure that comes in after the deadline was already answered with "took too long"
      return out.code === 'rate_limited' ? noticeStep(out.code, cooldownOf(out.retryAfter)) : noticeStep(out.code);
    } catch { return noticeStep('upstream_error'); }
  };

  return {
    async health() { return computeHealth(await reading()); },
    graph: () => base.graph(),
    tool: (name, args) => base.tool(name, args),
    ask: (question) => base.ask(question),
    replays: () => base.replays(),
    replay: (id) => base.replay(id),
    tryAsking: () => base.tryAsking(),
    subscribe(fn) { subs.add(fn); return () => { subs.delete(fn); }; },
    resetChat() {
      const previous = session.previous();
      const fresh = createSession();
      session = fresh;
      return () => {
        if (session === fresh && previous) fresh.remember(previous.question, previous.results);
      };
    },
    async explore(input) {
      // OWNER-1065 A: one deadline for the whole question. When it runs out the question's turns are told to stop (the signal) and the visitor reads the soft "took too long" line;
      // whatever the question was still waiting on (it may not end even when told to) is let go, and what it finds later changes nothing (no drop of the AI, no answer).
      const stop = new AbortController();
      const step = await withDeadline(answerQuestion(input, stop.signal), QUESTION_DEADLINE_MS, noticeStep('upstream_timeout'), () => stop.abort());
      const summary = await paragraphOf.get(step)?.();   // its own cap, after the question's deadline: a finished answer is never lost to it
      return summary ? { ...step, summary } : step;
    },
  };
}

export function hostedDoor(base: Backend, url: string): Backend {
  return createHostedBackend(base, {
    client: createTurnClient(url),
    engine: async (tab = null) => engineFor(await base.health(), base, await base.graph(), undefined, tab),
    tab: () => tabRuntime('demo'),
    autoStartAllowed: () => autoStartsHere('explore'),
    allowPageTools: ALLOW_PAGE_TOOLS,
  });
}
