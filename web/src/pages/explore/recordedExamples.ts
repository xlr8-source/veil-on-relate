// Recorded worked examples in Ask. A showcase lead is what the page showed when the question, as displayed here, was asked of the AI through the local door (the AI ran the tools; a chain line is the page's own sentence),
// and the page's cards use rows returned by read-only Cypher on the demo database.
// The chart recordings keep the lead and chart the page drew in their original run.
// `node scripts/check-recorded.mjs` runs every query again on the store and compares. Nothing runs when one is played: the card is built from the record,
// so it never shows a run time, and it says in its own line that it is recorded. The answer turn carries the label (chat/strings.ts recordedKicker).
// The mechanism is the live examples' (liveExamples.ts): Explore's runExample hook answers them. They are a list of their own in the chat, not chips (the foot band cannot grow).
import type { ReplayIndexItem } from '../../backend/types';
import type { JsonObject } from '../../contracts/common';
import type { BoundView } from '../../contracts/card';
import type { Answer, CypherBlock, UiPayload } from '../../contracts/ui';
import recorded from '../../fixtures/demo-recorded.json';
import { uiPayload } from '../../relate/pageEngine';
import { RESULT_TEXT } from '../../relate/templates';

/** A load-bearing piece of a recorded line and where its store value is: a cell of a recorded row, or a row count (`rows`). */
export interface RecordedFact { shown: string; query: number; row?: number; column?: string; value?: string | number | boolean; rows?: number }
export interface RecordedQuery { name: string; cypher: string; params: JsonObject; rows: JsonObject[] }
export interface RecordedAnswer {
  id: string; question: string; type: string; language: 'en'; answer: string;
  /** The node the question is about (the graph centres on it), or null for a whole-graph or a two-company question. */
  subject: string | null;
  /** The node ids the answer lights on the graph. */
  lit: string[];
  /** The question id and the door turn that supplied the lead. */
  turn: { id: string; n: number };
  /** Date for an answer recorded separately from the original chart run. */
  recorded_on?: string;
  /** Whether the replay shows the card drawn from the AI's own view spec. */
  accepted_card: boolean;
  /** Whether the replay pairs a recorded lead with a curated card using verified rows. */
  curated_card?: true;
  /** Provenance for a non-curated card drawn by the page. */
  card_note?: string;
  /** The lead, card blocks and graph references stored for playback. */
  view: BoundView;
  /** OWNER-1068: the paragraph of verified facts that opens the answer. Composed by the page (agent/summary.ts) on the demo store when the example was recorded, and held here because a recorded answer asks no store, so it plays on any door; recordedExamples.test.ts composes it again on the real store and compares. */
  summary: string;
  queries: RecordedQuery[];
  facts: RecordedFact[];
}

export const RECORDED_ANSWERS = recorded.items as unknown as readonly RecordedAnswer[];
const byId = (id: string) => RECORDED_ANSWERS.find((e) => e.id === id);
export const isRecordedExample = (item: ReplayIndexItem): boolean => byId(item.id) !== undefined;

/** The paragraph that opens a recorded example's answer (OWNER-1068); null for an example that is not recorded. */
export const recordedSummary = (item: ReplayIndexItem): string | null => byId(item.id)?.summary ?? null;

/** The Ask list in fixture order. Brindle and the other worked examples appear as chips. */
export const RECORDED_INDEX: readonly ReplayIndexItem[] = RECORDED_ANSWERS.map(({ id, question }) => ({ id, question, recorded: true as const }));

const copyText = (q: { name: string; cypher: string; params: unknown }) => `// ${q.name}\n// params: ${JSON.stringify(q.params)}\n${q.cypher}`;

/** The card the visitor sees: the recorded view as the page drew it, but with no footer (it says Relate runs the queries in this tab, and nothing ran) and no next-question chips (they ask the AI, and no key is on). */
export function recordedView(item: ReplayIndexItem): BoundView {
  const e = byId(item.id);
  if (!e) throw new Error(`no recorded example ${item.id}`);
  return { ...e.view, blocks: e.view.blocks.filter((b) => b.k !== 'next'), footer: null };
}

/** The tail of the card line for a card the AI did not draw. */
export const PAGE_OWN_TAIL = " The AI ran the queries; the card and its sentence are the page's own.";

/** The payload of one recorded example: the recorded line as the answer, and the Cypher block (the queries and the rows' count). The card itself is `recordedView`. */
export function recordedPayload(item: ReplayIndexItem): UiPayload {
  const e = byId(item.id);
  if (!e) throw new Error(`no recorded example ${item.id}`);
  const refs = { nodes: e.lit, edges: e.view.lit.edges };
  const answer: Answer = { kind: 'answer', key: 'c0', title: 'Answer', refs, truncated: false, text: e.answer, measure_text: null, claims: [] };
  const n = e.queries.reduce((k, q) => k + q.rows.length, 0);
  const date = e.recorded_on ?? recorded.recorded.date;
  const rows = `${n} ${n === 1 ? 'row' : 'rows'}`;
  const version = recorded.store.relate;
  const provenance = e.curated_card
    ? `Lead recorded on ${date} in an AI-assisted run. This card uses ${rows} verified with Relate ${version}.`
    : `Recorded on ${date} from the AI on the demo data with Relate ${version}: ${rows}.${e.accepted_card ? '' : (e.card_note ? ` ${e.card_note}` : PAGE_OWN_TAIL)}`;
  const block: CypherBlock = {
    kind: 'cypher_block', key: 'c1', title: RESULT_TEXT.cypherTitle, refs: { nodes: [], edges: [] }, truncated: false,
    queries: e.queries.map((q) => ({ name: q.name, text: q.cypher, params: q.params, params_cut: [], origin: 'typed' as const, count: 1 })),
    shaping: [provenance],
    copy_text: e.queries.map(copyText).join('\n\n'), none_reason: null,
  };
  return uiPayload('recorded_answer', null, [answer, block], { highlight: refs, glow: [], focus: e.subject });
}

/** Explore's hook for a recorded example: the card, with no run time (nothing ran in this tab). It needs no door, no store and no Relate. */
export async function runRecordedExample(item: ReplayIndexItem): Promise<{ ui: UiPayload; view: BoundView; relate: null }> {
  return { ui: recordedPayload(item), view: recordedView(item), relate: null };
}
