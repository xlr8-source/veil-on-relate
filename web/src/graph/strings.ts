// The words of the graph chrome: the cards over the graph, the readout of what is shown, the list view's pager. Every string here is held to
// the voice rules by nodeCard.test.tsx (voiceViolations). A person reads as the data has them: first name and initial, nationality,
// residence; a value the data does not hold shows nothing.
import { KIND_LOOK, NODE_KINDS, type NodeKind } from './kinds';
import uiText from '../../../contracts/ui_text.json';
const L = uiText.graph.key;

const fmt = (n: number) => n.toLocaleString('en-GB');

export const G = {
  /** The hover popover: one line, the name and what it is (the head of its kind name, kindName.ts, in lower case). */
  popover: (name: string, kind: string) => `${name}, ${kind.toLowerCase()}`,
  /** The accessible name of a pinned card. */
  cardName: (name: string) => `Details of ${name}`,
  /** The kind on the pinned card and in the legend. */
  kindLabel: { person: KIND_LOOK.person.word, company: KIND_LOOK.company.word, holding: KIND_LOOK.holding.word } as Record<NodeKind, string>,
  /** The accessible name of the legend in the graph controls. */
  legendName: 'What the circles mean',
  numberLabel: 'Company number',
  controllersLabel: 'Controllers in this data',
  close: 'Close',
  key: L.key,
  keyName: L.key_name,
  marksName: L.marks_name,
  answerMark: L.answer_mark,
  pathMark: L.path_mark,
  controlsMark: L.controls,
  officerMark: L.officer,
  /** The text alternative of the canvas. */
  stageSummary: (shown: number, loaded: number, lit: number) => `Ownership graph: ${fmt(shown)} of ${fmt(loaded)} shown, ${lit > 0 ? `${fmt(lit)} highlighted` : 'none highlighted'}`,
  /** The readout beside the size control, once in text and once for the screen reader. */
  /** The pieces of the visible readout (the numbers between them animate). Joined with the numbers they read as `countSentence`. */
  countParts: { of: 'of', shown: 'nodes shown,', links: 'links' },
  countLead: (shown: number, loaded: number) => `${fmt(shown)} of ${fmt(loaded)} nodes shown`,
  countLinks: (links: number) => `${fmt(links)} links`,
  countSentence: (shown: number, loaded: number, links: number) => `${fmt(shown)} of ${fmt(loaded)} nodes shown, ${fmt(links)} links`,
  /** The list view's pager. */
  pagePrev: 'Previous page',
  pageNext: 'Next page',
  /** The accessible name of the list view's pager. */
  pagerName: 'Pages of the list',
  pageOf: (page: number, pages: number) => `Page ${page} of ${pages}`,
  rowsOf: (from: number, to: number, total: number) => `Rows ${from} to ${to} of ${total}`,
  listNoWebgl: 'Your browser has no WebGL 2, so the graph is shown as a list.',
  /** The list holds at most `rows` rows (fallback.ts MAX_ROWS); when a view has more it says so (FX0c). */
  listCap: (rows: number) => `First ${fmt(rows)} rows of this view`,
} as const;

/** Every string a test must hold to the voice rules, with sample arguments. */
export const SAMPLE_STRINGS: string[] = [
  G.popover('Jane D.', 'person'), G.popover('Brindle Mill Foods Ltd', 'company'), G.popover('Acme Holdings SA', 'holding'), G.cardName('Brindle Mill Foods Ltd'),
  ...NODE_KINDS.map((k) => G.kindLabel[k]), G.legendName, G.numberLabel, G.controllersLabel, G.close, G.stageSummary(7, 10, 0), G.stageSummary(7, 10, 3), G.countLead(7, 10), G.countLinks(6),
  G.countSentence(7, 10, 6), G.key, G.keyName, G.marksName, G.answerMark, G.pathMark, G.controlsMark, G.officerMark, G.pagePrev, G.pageNext, G.pagerName, G.pageOf(1, 3), G.rowsOf(1, 6, 14), G.listNoWebgl, G.listCap(500),
];
