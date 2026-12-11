// Where a question handed over from the Landing (#/explore?ask=...) opens (FX0d, Orbit FX0c ruling (b)). The rule, in order:
//   1. a door with a live AI: With AI (the AI answers it);
//   2. one of the recorded runs (the chat's own match: case and runs of spaces do not count): With AI, which plays the recording;
//   3. "Who controls <company>?" or "Who owns <company>?" about one company the page holds, by its name (case, accents, runs of spaces and
//      a final "?" do not count): Trace, the ownership report on that company (OWNER-963: Trace has no question form to fill any more);
//   4. anything else: With AI, as before (the chat shows the question and says it is not one of the recorded runs).
// Only a company question (3) can open Trace, so any other question is routed at once, with no fact at all: the chat gets it on the
// first render, as before. A company question waits for what it needs: the door's Health, the recorded questions, then the graph.
// The Landing hint (a demo company, pages/shared/strings.ts askPlaceholderDemo) follows the same order and opens that company's Trace report
// when rule 3 applies. Pure, but for the hook at the end, which gathers the facts the rule needs.
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { demoExamplesFor } from '../../backend/fixture';
import type { Backend, GraphData, Health } from '../../backend/types';
import type { SearchHit } from '../../relate/engine';
import { aiLive, type ExploreMode } from './modes';

export type AskRoute = { mode: 'ai' } | { mode: 'relate'; company: SearchHit };

export interface RouteFacts {
  /** A live AI sits behind the chat (modes.ts aiLive on the door's Health), or null while Health is not known. */
  live: boolean | null;
  /** The recorded questions (backend.replays), or null while they are not known. */
  recorded: readonly string[] | null;
  /** The page's graph, or null while it loads. */
  data: Pick<GraphData, 'nodes'> | null;
  /** True once the graph failed to load (FX0-T3 review MUST-1): the graph is then known not to come, and the question opens With AI. */
  graphFailed?: boolean;
}

/** The chat's match for a recorded question (ChatPanel norm): case and runs of spaces do not count. */
const norm = (s: string): string => s.trim().toLowerCase().replace(/\s+/g, ' ');
/** A company name as the company search folds it (relate/search.ts): case, accents and runs of spaces do not count. */
const fold = (s: string): string => s.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();

const OWNERS = /^who\s+(?:controls|owns)\s+(.+?)[\s?]*$/i;

/** The company named by "Who controls <company>?" or "Who owns <company>?", as typed; null for any other question. */
export function ownersCompanyName(question: string): string | null {
  const name = OWNERS.exec(question.trim())?.[1]?.trim();
  return name && /[^\s?]/.test(name) ? name : null;
}

/** The mode the page shows before the facts are in (its first paint): a company question shows Trace, any other With AI. */
export function firstMode(question: string): ExploreMode {
  return ownersCompanyName(question) === null ? 'ai' : 'relate';
}

/** Where the question opens, or null while a fact the rule needs is not known yet. */
export function routeAsk(question: string, f: RouteFacts): AskRoute | null {
  const name = ownersCompanyName(question);
  if (name === null) return { mode: 'ai' }; // 4 (and 1, 2): only a company question can open Trace
  if (f.live === null) return null;
  if (f.live) return { mode: 'ai' };
  if (f.recorded === null) return null;
  if (f.recorded.some((q) => norm(q) === norm(question))) return { mode: 'ai' };
  if (f.data === null) return f.graphFailed ? { mode: 'ai' } : null; // 4: with no graph the page cannot answer it, so it does not wait for good
  const want = fold(name);
  const hits = f.data.nodes.filter((n) => n.label === 'Company' && fold(n.text) === want);
  if (hits.length !== 1) return { mode: 'ai' }; // no such company, or a name two companies share: the page does not guess
  const n = hits[0]!;
  return { mode: 'relate', company: { id: n.id, label: 'Company', text: n.text, sub: n.sub } };
}

/** True when the question is not routed yet only because the graph is not in: Health and the recorded questions are known, and they do not route it. */
export function waitsForGraph(question: string, f: RouteFacts): boolean {
  return f.live !== null && f.recorded !== null && f.data === null && routeAsk(question, f) === null;
}

/**
 * The route of the question handed over, once the facts are in; null before (and always null with no question). It is decided once and then
 * kept, so a later render never routes it again. The door's Health and the recorded questions are asked for in a layout effect: on the
 * fixture door both come back before the first paint, so a recorded question never shows Without AI first. A failed call counts as "no
 * live AI" and "no recorded question", the page's safe default. The page asks for the graph itself and passes `graphFailed` when that
 * load failed: the question then opens With AI, so the routing state always ends (FX0-T3 review MUST-1).
 */
export function useAskRoute(
  question: string | undefined, backend: Backend, data: Pick<GraphData, 'nodes'> | null, graphFailed = false,
): { route: AskRoute | null; waitsForGraph: boolean } {
  const [health, setHealth] = useState<Health | null | undefined>(undefined);
  const [fixtureQuestions, setRecorded] = useState<readonly string[] | null>(null);
  const live = health === undefined ? null : aiLive(health);
  const recorded = demoExamplesFor(health)?.items.map((i) => i.question) ?? fixtureQuestions;
  useLayoutEffect(() => {
    if (!question?.trim() || ownersCompanyName(question) === null) return; // routed already, no fact needed
    let on = true;
    backend.health().then((h) => { if (on) setHealth(h); }, () => { if (on) setHealth(null); });
    backend.replays().then(
      (r) => { if (on) setRecorded(Array.isArray(r?.items) ? r.items.map((i) => i.question) : []); },
      () => { if (on) setRecorded([]); },
    );
    return () => { on = false; };
  }, []);
  const kept = useRef<AskRoute | null>(null);
  if (kept.current === null && question?.trim()) kept.current = routeAsk(question, { live, recorded, data, graphFailed });
  // FX0-T3 item 3: the page asks for the graph before its first paint only when the route waits for it (Explore.tsx)
  return { route: kept.current, waitsForGraph: kept.current === null && !!question?.trim() && waitsForGraph(question, { live, recorded, data, graphFailed }) };
}
