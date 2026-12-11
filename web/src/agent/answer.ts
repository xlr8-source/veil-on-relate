// What the chat draws for a live question (STEP3 S4, design STEP3-BUILD sec 1 step 6, sec 3 answer.ts, sec 4, sec 6).
// agentStep: one answer card (the model's text, the measure line by who ran the queries, no claims: the evidence checker comes later), then
// the cards Without AI draws for each tool result (the engine's own parts, so the two modes never draw an answer differently), then one
// Cypher block that merges their queries. envelopes [] so the chat shows no "Relate took N ms" line: page tools are not Relate runs, and
// each query says it ran once (count 1, none_reason null), as pageEngine.ts does. The notice card (noticeStep) is in notice.ts.
import type { ExploreStep } from '../backend/types';
import { parseUiPayload, type Answer, type Component, type CypherBlock, type CypherQuery } from '../contracts/ui';
import type { RanBy, RelateResult } from '../relate/engine';
import { defaultView } from './defaultView';
import type { Outcome } from './loop';
import { TITLES, viewState } from './notice';
import { rowsOf } from './present';
import { HELD_BACK, RELATE_LINE } from './strings';

/** The ui contract holds at most 8 parts: the answer card, at most this many result cards, and the Cypher block. */
export const MAX_RESULT_CARDS = 6;

const unique = <T>(xs: T[]): T[] => [...new Set(xs)];

/** A result's identity: its template and its arguments. The same call made twice is one card. */
const callKey = (r: RelateResult): string => `${r.template}|${JSON.stringify(Object.keys(r.args).sort().map((k) => [k, r.args[k]]))}`;

/** The queries of these blocks as one block: each query once (count 1, chosen by the agent), the shaping lines and copy texts in run order. */
function mergeCypher(key: string, blocks: CypherBlock[]): CypherBlock | null {
  if (blocks.length === 0) return null;
  const seen = new Set<string>();
  const queries: CypherQuery[] = [];
  for (const b of blocks) {
    for (const q of b.queries) {
      const k = `${q.name}|${q.text}|${JSON.stringify(q.params)}`;
      if (seen.has(k)) continue;
      seen.add(k);
      queries.push({ ...q, origin: 'agent', count: 1 });
    }
  }
  return {
    kind: 'cypher_block', key, title: blocks[0]!.title, refs: { nodes: [], edges: [] }, truncated: blocks.some((b) => b.truncated), queries,
    shaping: unique(blocks.flatMap((b) => b.shaping)), copy_text: unique(blocks.map((b) => b.copy_text).filter((t) => t !== '')).join('\n\n'), none_reason: null,
  };
}

/** The answer step of a question the loop answered, drawn from what its tools returned on `engine`. Throws only on a broken payload. */
export function agentStep(outcome: Extract<Outcome, { kind: 'answered' }>, engine: { ranBy: RanBy }): ExploreStep {
  const seen = new Set<string>();
  const cards: Component[] = [];
  const used: RelateResult[] = [];
  for (const r of outcome.results) {
    const k = callKey(r);
    if (seen.has(k)) continue;
    seen.add(k);
    if (cards.length >= MAX_RESULT_CARDS) break;
    cards.push(...r.ui.components.filter((c) => c.kind !== 'cypher_block').slice(0, MAX_RESULT_CARDS - cards.length));
    used.push(r);
  }
  const drawn = outcome.view ?? defaultView(rowsOf(outcome.tools));
  const nodes = unique([...used.flatMap((r) => r.ui.sync.highlight.nodes), ...(drawn?.lit.nodes ?? [])]);
  const edges = unique([...used.flatMap((r) => r.ui.sync.highlight.edges), ...(drawn?.lit.edges ?? [])]);
  const focus = used[0]?.ui.sync.focus ?? null;
  // Relate is named only when it ran everything the model used (AI-REACH S1 review CARRY-1): a whole-graph result is Relate's only when the tab
  // engine ran it (AI-BRAIN B1, ranBy relate_tab); the page walkers' results, a refusal and the local door's whole results say 'page', and one
  // such result among the answer's results draws no line (owner #1046: the page's own words about who ran it are gone, so the page run says nothing).
  const isRelate = (by: string) => by === 'relate_local' || by === 'relate_tab';
  // B2 FIX-1 M1: and only when something ran. A text-only answer, or one whose every call failed, has no result, so no query ran for it and no line is drawn.
  const ran = outcome.results.length > 0;
  const relate = ran && isRelate(engine.ranBy) && outcome.results.every((r) => isRelate(r.ranBy));
  const answer: Answer = {
    kind: 'answer', key: 'c0', title: TITLES.answer, refs: { nodes, edges }, truncated: false, text: outcome.text,
    measure_text: relate ? RELATE_LINE : null, claims: [],
  };
  const keyed = cards.map((c, i) => ({ ...c, key: `c${i + 1}` }) as Component);
  const cypher = mergeCypher(`c${keyed.length + 1}`, used.flatMap((r) => r.ui.components.filter((c): c is CypherBlock => c.kind === 'cypher_block')));
  const ui = parseUiPayload({
    format: 'ubograph-ui/1', source: { kind: 'answer', tools: unique(outcome.tools.filter((t) => t.ok).map((t) => t.name)), digests: [] }, caption: null,
    components: [answer, ...keyed, ...(cypher ? [cypher] : [])], sync: { highlight: { nodes, edges }, glow: [], focus }, mascot: null,
  });
  // B7 part 2 (design sec 2.5): a judged answer is the page's own view plus one quiet line that says the model's summary was held back
  const view = drawn && outcome.held ? { ...drawn, more: HELD_BACK } : drawn;
  return { envelopes: [], state: viewState(nodes, edges, focus), ui, source: 'agent', ...(view ? { view } : {}), ...(outcome.examples ? { examples: outcome.examples } : {}) };
}
