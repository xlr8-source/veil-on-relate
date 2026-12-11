// The binder (AI-BRAIN-DESIGN sec 2.3): a parsed view spec in, a bound view out, or the reason it is refused. The model cannot type a figure or a name:
//  - every ref must resolve, in range, to a cell of the right type for its block;
//  - model-written text has no digit, number word, percent, plumbing word or relationship word, no markup, and every capitalised name in it is a
//    house word or one the visitor typed; names and numbers reach the screen only through slots, filled from the rows (names from the PAGE graph);
//  - a cut list is told by the page ("Showing the top N of M"), never by the model;
//  - F9 (OWNER-1029, U2 group G3): a slot must also MEAN what the sentence says, not only exist. A card that fails is refused, so the page's own default
//    view shows instead. A card that names anyone names the company the question asks about (typed as asked, or by the slot rN.profile.name); a filed
//    fact never stands where a name goes; a total that adds up several kinds of link, or counts the rows of the facts table, is no count; a figure from a labelled row
//    sits next to its label; "most" or "top" is never the second row; and the figures of two named things come in the order their names do.
import { PRODUCT_NAME } from '../contracts/product';
import type { Block, Sentence, ViewSpec } from '../genui/spec';
import { barsOf } from './bars';
import { compareOf, factsOf } from './cardBlocks';
import uiText from '../../../contracts/ui_text.json';
import { defaultView, questionResult, savedBlocks, withoutControllers } from './defaultView';
import { START_WORDS } from './judge.mjs';
import { nameWords as norm } from './question';
import type { NodeCell, Rows, RowCell } from './rows';
import { cellText, cutNote, fmtInt, footerOf, groupRows, isNode, litOf, rankedRows, tableCell, type BoundBlock, type BoundView, type NameOf } from './viewParts';

export { barsMatch } from './bars';
export interface BindContext { question: string; name: (id: string) => string | null }
export type Bound = { ok: true; view: BoundView } | { ok: false; reason: string };

const HOUSE = new Set(['UK', 'Relate', PRODUCT_NAME]);
const NUMBER_WORDS = /\b(zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion|dozen|half|once|twice)\b/i;
const PLUMBING = /\b(tools?|rows?|output|json|result set|returned)\b/i;
const RELATIONSHIP = /\b(knows?|friends?|associates?|acquaint\w*)\b|relationship with|close to/i;
const HOLE = /\{(\d)\}/g;

class Refused extends Error {}
const refuse = (why: string): never => { throw new Refused(why); };

/** Why model-written text is refused, or null. `holes` marks where a slot goes (it holds a digit that is not the model's). */
function textProblem(raw: string, question: string): string | null {
  if (/[<>]/.test(raw)) return 'The text has markup.';
  const text = raw.replace(HOLE, '\u0000');
  if (/\d/.test(text)) return 'The text has a digit. Figures come from a slot.';
  if (NUMBER_WORDS.test(text)) return 'The text has a number word. Figures come from a slot.';
  if (/%|percent|per cent/i.test(text)) return 'The text has a percent. Figures come from a slot.';
  if (PLUMBING.test(text)) return 'The text names the plumbing (tool, rows, output). Say what was found.';
  if (RELATIONSHIP.test(text)) return 'The text says how people know each other. Say only what the links say.';
  const asked = question.toLowerCase();
  const tokens = text.split(/\s+/).filter((t) => t !== '');
  let run: string[] = [];
  let runStart = 0;
  const closeRun = (): string | null => {
    const words = run;
    run = [];
    if (words.length === 0) return null;
    const ok = (ws: string[]) => HOUSE.has(ws.join(' ')) || ws.every((w) => HOUSE.has(w)) || asked.includes(ws.join(' ').toLowerCase());
    const initial = runStart === 0 || /[.!?]$/.test(tokens[runStart - 1]!);
    if (ok(words) || (initial && START_WORDS.has(words[0]!) && ok(words.slice(1)))) return null;
    return `The text names ${words.join(' ')}, which is not in the question. Names come from a slot.`;
  };
  for (const [i, tok] of tokens.entries()) {
    const word = tok.replace(/^[^A-Za-z\u0000]+|[^A-Za-z\u0000]+$/g, '');
    if (/^[A-Z]/.test(word) && word !== 'I') {
      if (run.length === 0) runStart = i;
      run.push(word);
      if (/[.,;:!?]$/.test(tok)) { const p = closeRun(); if (p) return p; }
    } else {
      const p = closeRun();
      if (p) return p;
    }
  }
  return closeRun();
}

/** A slot's cell and where it came from: its result, and its row (counted from 1; null for a total, a count, a filed fact or the subject). */
type Cell = { kind: 'node' | 'int' | 'band' | 'text'; value: RowCell; text: string; ref: string; rid: string; row: number | null };
/** One slot in the written sentence: whether it sits where a name goes, and the words next to it (the label a figure from a labelled row must sit beside). */
interface Placed { cell: Cell; whereName: boolean; near: string[] }
/** A sentence with its slots filled: `text` as drawn, `typed` with each slot replaced by U+0000 (only what the model wrote). */
interface Filled { text: string; typed: string; placed: Placed[] }

function findRows(results: Rows[], id: string): Rows {
  return results.find((r) => r.id === id) ?? refuse(`There is no result ${id} in this question.`);
}

const LINK = (uiText as unknown as { agent: { whole: { link: Record<string, string> } } }).agent.whole.link;
/** The node a result was run about (company_view of X, owners_of X ...) with the page graph's name for it, or null when it was about none. */
function subjectOf(rows: Rows, nameOf: NameOf): { cell: NodeCell; name: string } | null {
  if (!rows.subject) return null;
  const cell: NodeCell = { id: rows.subject, label: '', name: rows.subjectName ?? '' };
  const name = nameOf(cell);
  return name ? { cell, name } : null;
}

/**
 * Why `rN.total` and `rN.count` are no count of the thing a sentence counts, or null. dataset_stats has one row per fact, so its total counts
 * facts. company_view adds holders, holdings, sister companies and officers; owner_view adds holdings and offices (wholeGraph.ts): with more
 * than one kind on screen the figure counts none of them. Other results hold one kind of row. `count` is the rows drawn, and a group with nothing in it
 * is drawn as one row that says "None in this data.": that row is no node, so a count over it says more than there is.
 */
function notACount(rows: Rows, which: 'total' | 'count'): string | null {
  if (rows.tool === 'dataset_stats') return 'counts the rows of the facts table, one per fact, not companies or anything else.';
  if (which === 'count' && rows.columns.some((c) => c.type === 'node') && rows.rows.some((r) => !Object.values(r).some(isNode))) return 'counts the rows that say "None in this data." too, so it says more than there is.';
  const sums = rows.tool === 'owner_view' ? [LINK.held_by, LINK.has_officer] : null;
  const kinds = new Set(rows.rows.flatMap((r) => (Object.values(r).some(isNode) && typeof r.link === 'string' && (!sums || sums.includes(r.link)) ? [r.link] : [])));
  return kinds.size > 1 ? 'adds up several kinds of link (holders, holdings, officers), so it counts none of them.' : null;
}

/** The cell a ref names; an int for r1.total and r1.count. A soft problem goes to `notes`, so one refusal can tell the model all of them. */
function resolve(ref: string, results: Rows[], nameOf: NameOf, notes: string[]): Cell {
  const [rid, a, col] = ref.split('.');
  const rows = findRows(results, rid!);
  const at = { ref, rid: rid!, row: null };
  if (a === 'total' || a === 'count') {
    const why = notACount(rows, a);
    if (why) notes.push(`${ref} ${why}`);
    const n = a === 'total' ? rows.total : rows.rows.length;
    return { kind: 'int', value: n, text: fmtInt(n), ...at };
  }
  if (a === 'profile') {
    // the subject slot: the node this result is about, named by the page graph, so a card can name it without a row of the result
    if (col === 'name') {
      const who = subjectOf(rows, nameOf) ?? refuse(`${rid} is not about one company or person, so ${ref} names nobody.`);
      return { kind: 'node', value: who.cell, text: who.name, ...at };
    }
    const profile = rows.profile;
    if (!profile || !col || !Object.hasOwn(profile, col)) return refuse(`${ref} is not a filed company fact.`);
    const field = profile[col as keyof typeof profile];
    const value = Array.isArray(field) ? field.join(', ') : field;
    if (!value) return refuse(`${ref} is empty.`);
    return { kind: 'text', value, text: value, ...at };
  }
  if (a === undefined || col === undefined) return refuse(`${ref} does not name one cell.`);
  const row = rows.rows[Number(a) - 1] ?? refuse(`${rid} has no row ${a}.`);
  const column = rows.columns.find((c) => c.key === col) ?? refuse(`${rid} has no column ${col}.`);
  const value = row[col];
  if (value === undefined) return refuse(`${ref} is empty.`);
  const text = cellText(value, nameOf);
  if (text === null) return refuse(`${ref} names a node the page graph does not hold.`);
  const kind = column.type === 'node' || column.type === 'int' || column.type === 'band' ? column.type : 'text';
  return { kind, value, text, ref, rid: rid!, row: Number(a) };
}

/** The (up to four) words after a hole in the model's text, or before it when it ends the clause: the label a figure sits beside. */
function wordsNear(t: string, from: number, to: number): string[] {
  const words = (x: string) => x.toLowerCase().match(/[\p{L}\p{M}]+/gu) ?? [];
  const after = words(t.slice(to).split(/[.,;:!?{]/)[0]!).slice(0, 4);
  return after.length > 0 ? after : words(t.slice(0, from).split(/[.,;:!?}]/).at(-1)!).slice(-4);
}

/** A sentence with its slots filled; refused when the text, holes or slots do not match. */
function fill(s: Sentence, question: string, results: Rows[], nameOf: NameOf, nodes: Set<string>, notes: string[]): Filled {
  const p = textProblem(s.t, question);
  if (p) refuse(p);
  if (/[{}]/.test(s.t.replace(HOLE, ''))) refuse('The text has a stray brace.');
  const used = new Set<number>();
  for (const m of s.t.matchAll(HOLE)) {
    const i = Number(m[1]);
    if (i >= s.s.length) refuse(`The text has a hole {${i}} with no slot.`);
    used.add(i);
  }
  for (let i = 0; i < s.s.length; i++) if (!used.has(i)) refuse(`Slot ${i} is not used in the text.`);
  const cells = s.s.map((ref) => resolve(ref, results, nameOf, notes));
  for (const { value } of cells) if (isNode(value)) nodes.add(value.id);
  let text = '', typed = '', last = 0;
  const placed: Placed[] = [];
  for (const m of s.t.matchAll(HOLE)) {
    const cell = cells[Number(m[1])]!;
    const before = s.t.slice(last, m.index);
    text += before + cell.text;
    typed += before + '\u0000';
    placed.push({ cell, whereName: /(^|[.!?]\s+|\b(for|about)\s+)$/i.test(s.t.slice(0, m.index)), near: wordsNear(s.t, m.index, m.index + m[0].length) });
    last = m.index + m[0].length;
  }
  const f: Filled = { text: text + s.t.slice(last), typed: typed + s.t.slice(last), placed };
  checkSentence(f, results, nameOf, notes);
  return f;
}

const SUPERLATIVE = /\b(most|top|highest|largest|biggest|greatest|leading|longest|shortest)\b/i;
/** Two words are alike when they share a stem: "companies" and "company", "link" and "links". */
const alike = (a: string, b: string): boolean => {
  let n = 0;
  while (n < a.length && n < b.length && a[n] === b[n]) n++;
  return n >= 4 && n >= Math.min(a.length, b.length) - 1;
};
/** The other words for what a facts-table label names, as the visitor may write them (English synonyms, French); the table's own labels are English. */
const SAME: Record<string, string[]> = {
  companies: ['firms', 'businesses', 'sociétés', 'entreprises'],
  people: ['persons', 'individuals', 'personnes'],
  entities: ['entités'],
};
const headWords = (label: string): string[] => (label.replace(/\(.*?\)/g, ' ').toLowerCase().match(/[\p{L}\p{M}]{4,}/gu) ?? []).flatMap((w) => [w, ...(SAME[w] ?? [])]);

/** What a figure or a fact may not be, taken one sentence at a time (G3: Q253, Q110, Q16, Q159, Q168, Q220 of the U2 run). */
function checkSentence(f: Filled, results: Rows[], nameOf: NameOf, notes: string[]): void {
  // a filed fact (a profile fact such as status or a date, or a path) is never a name: a name opens a sentence and follows "for" and "about".
  // Another text cell is a name when the query gave one (read_cypher's `name` column), so only the filed ones are held to this.
  for (const { cell, whereName } of f.placed) {
    if (whereName && cell.kind === 'text' && (cell.row === null || cell.ref.endsWith('.path'))) notes.push(`${cell.ref} is a filed fact, not a name, but the text puts it where a name goes. Name the subject as typed in the question, or use ${cell.rid}.profile.name.`);
  }
  // "the most", "the top" is the first row of a ranked list, unless the rows tie
  const word = SUPERLATIVE.exec(f.typed)?.[1];
  for (const { cell } of word ? f.placed : []) {
    // a list that starts at its first row ("the top holders are {0}, {1} and {2}") is read from the top: only a sentence that skips row 1 puts a later row first
    if (cell.row === null || cell.row < 2 || f.placed.find((p) => p.cell.rid === cell.rid && p.cell.row !== null)?.cell.row === 1) continue;
    const rows = findRows(results, cell.rid);
    const [first, here] = [rows.rows[0], rows.rows[cell.row - 1]];
    if (first && here && rows.columns.some((c) => c.type === 'int' && first[c.key] !== here[c.key])) {
      notes.push(`The text says "${word}" but ${cell.ref} is row ${cell.row}, not the first row of ${cell.rid}.`);
      break;
    }
  }
  // a figure from a labelled row of the facts table sits beside the words that name that row, and no other row fits them better
  for (const { cell, near } of f.placed) {
    const rows = cell.row === null ? null : findRows(results, cell.rid);
    if (!rows || rows.tool !== 'dataset_stats' || cell.kind !== 'int') continue;
    const score = (r: Record<string, RowCell>) => headWords(String(r.fact ?? '')).filter((h) => near.some((w) => alike(h, w))).length;
    const mine = score(rows.rows[cell.row! - 1]!);
    if (mine === 0 || mine < Math.max(...rows.rows.map(score))) notes.push(`${cell.ref} is the facts table's row "${String(rows.rows[cell.row! - 1]!.fact)}", but the words next to the figure do not name it.`);
  }
  // figures of two named things come in the order the names are written (the figure of the name written first comes first)
  const parties: { id: string; at: number }[] = [];
  const hay = norm(f.text);
  for (const { cell } of f.placed) {
    if (cell.kind === 'node') continue;
    const rows = findRows(results, cell.rid);
    const row = cell.row === null ? undefined : rows.rows[cell.row - 1];
    for (const c of [row && Object.values(row).find(isNode), subjectOf(rows, nameOf)?.cell]) {
      const name = c ? nameOf(c) : null;
      const at = name ? hay.indexOf(norm(name)) : -1;
      if (!c || at < 0) continue;
      if (!parties.some((x) => x.id === c.id)) parties.push({ id: c.id, at });
      break;
    }
  }
  if (parties.some((x, i) => i > 0 && x.at < parties[i - 1]!.at)) notes.push('The figures come in a different order than the names they belong to. Put each figure beside its own name.');
}

/** Whether the model's own words name someone: a capitalised name it typed (the binder let it, because the visitor typed it first). */
const typesName = (typed: string): boolean => typed.split(/\s+/).some((tok, i, all) => {
  const w = tok.replace(/^[^A-Za-z]+|[^A-Za-z]+$/g, '');
  return /^[A-Z]/.test(w) && w !== 'I' && !HOUSE.has(w) && !((i === 0 || /[.!?]$/.test(all[i - 1]!)) && START_WORDS.has(w));
});

/**
 * A card that names anyone names what the question asks about: each result a slot reads that was run on a node the visitor typed has that node named
 * (typed as asked, or by a slot). A lead that names nobody ("The filed status is active ...", over a profile card) says nothing about whose, and is left to its blocks.
 */
function checkNames(fs: Filled[], results: Rows[], nameOf: NameOf, question: string, notes: string[]): void {
  if (!fs.some((f) => typesName(f.typed) || f.placed.some(({ cell }) => cell.kind === 'node'))) return;
  const asked = norm(question);
  const typed = norm(fs.map((f) => f.typed.replaceAll('\u0000', ' ')).join(' . '));
  const named = new Set(fs.flatMap((f) => f.placed.flatMap(({ cell }) => (isNode(cell.value) ? [cell.value.id] : []))));
  const seen = new Set<string>();
  for (const { cell } of fs.flatMap((f) => f.placed)) {
    const who = subjectOf(findRows(results, cell.rid), nameOf);
    if (!who || seen.has(who.cell.id)) continue;
    seen.add(who.cell.id);
    if (asked.includes(norm(who.name)) && !named.has(who.cell.id) && !typed.includes(norm(who.name))) {
      notes.push(`The card never names ${who.name}, which the question asks about. Write ${who.name} as typed in the question, or use the slot ${cell.rid}.profile.name.`);
    }
  }
}

/**
 * A filed fact of a company (rN.profile.incorporated) is a fact of the node the result is about. Beside another node of the same result's rows a sentence reads
 * as that node's fact (G3 Q10, once a follow-up question no longer types the company's name), so the card is refused unless that node is the subject itself.
 */
function checkFacts(fs: Filled[], results: Rows[], nameOf: NameOf, notes: string[]): void {
  for (const { placed } of fs) {
    for (const { cell } of placed) {
      const fact = placed.find((p) => p.cell.rid === cell.rid && /^r\d+\.profile\.(?!name$)/.test(p.cell.ref))?.cell;
      if (!fact || cell.kind !== 'node' || cell.row === null || !isNode(cell.value)) continue;
      if (cell.value.id === subjectOf(findRows(results, cell.rid), nameOf)?.cell.id) continue;
      notes.push(`${cell.ref} is another node of ${cell.rid} than its subject, but ${fact.ref} is a fact of the subject, so the text joins them. Name the subject with ${cell.rid}.profile.name, and give ${cell.ref} in a sentence of its own.`);
      return;
    }
  }
}

function label(text: string, question: string): string {
  const p = textProblem(text, question);
  if (p) refuse(p);
  if (/[{}]/.test(text)) refuse('The label has a brace.');
  return text;
}

function column(rows: Rows, key: string, types: readonly string[], what: string) {
  const c = rows.columns.find((x) => x.key === key) ?? refuse(`${rows.id} has no column ${key}.`);
  if (!types.includes(c.type)) refuse(`${rows.id}.${key} is ${c.type}, not ${what}.`);
  return c;
}

/** The tools whose results two sides can be drawn from (views.json `compare`). */
const COMPARABLE = ['company_view', 'owner_view', 'owners_of'];

/** The results a spec block reads. */
const refsOf = (b: Block): string[] => ('r' in b ? [b.r] : 'a' in b ? [b.a, b.b] : [b.v.split('.')[0]!]);

function bindBlock(b: Block, results: Rows[], question: string, nameOf: NameOf, notes: string[]): BoundBlock[] {
  switch (b.k) {
    case 'heading': {
      const c = resolve(b.v, results, nameOf, notes);
      if (c.kind !== 'node' || !isNode(c.value)) return refuse('A heading must point at a node cell.');
      return [{ k: 'heading', id: c.value.id, text: c.text }];
    }
    case 'stat': {
      const c = resolve(b.v, results, nameOf, notes);
      if (c.kind !== 'int') return refuse('A stat must point at a whole number.');
      return [{ k: 'stat', text: c.text, label: label(b.label, question), scope: findRows(results, b.v.split('.')[0]!).scope }];
    }
    case 'ranked': {
      const rows = findRows(results, b.r);
      column(rows, b.name, ['node'], 'a node column');
      column(rows, b.value, ['int'], 'a number column');
      const top = b.top ?? 10;
      const ranked = rankedRows(rows, b.name, b.value, top, nameOf, []) ?? refuse('A ranked row names a node the page graph does not hold.');
      return [{ k: 'ranked', rows: ranked, note: cutNote(ranked.length, rows.total) }];
    }
    case 'table': {
      const rows = findRows(results, b.r);
      const cols = b.cols.map((k) => column(rows, k, ['node', 'int', 'band', 'text'], 'a column'));
      const shown = rows.rows.slice(0, b.top ?? 10);
      const body = shown.map((row, i) => ({
        cells: cols.map((c) => tableCell(row[c.key], nameOf) ?? refuse('A table cell names a node the page graph does not hold.')),
        lit: rows.lit?.[i],
      }));
      return [{ k: 'table', cols: cols.map((c) => c.label ?? c.key), rows: body, note: cutNote(shown.length, rows.total) }];
    }
    case 'chain': {
      const rows = findRows(results, b.r);
      // an owner list with no path of two links has no chain to draw: the block drops itself, and the ranked list stands (design sec 2.4)
      if (!rows.chain && rows.tool === 'owners_of') return [];
      return [{ k: 'chain', chain: rows.chain ?? refuse(`${rows.id} is not a chain.`) }];
    }
    case 'facts': {
      const rows = findRows(results, b.r);
      if (!rows.profile) return refuse(`${rows.id} has no filed facts.`);
      // no field filed at all: nothing to draw, and no refusal
      const facts = factsOf(rows);
      return facts ? [facts] : [];
    }
    case 'compare': {
      if (b.a === b.b) return refuse('a and b must be two different results.');
      const [a, c] = [findRows(results, b.a), findRows(results, b.b)];
      if (a.tool !== c.tool) return refuse(`${a.id} came from ${a.tool} and ${c.id} from ${c.tool}. A compare needs the same tool for both.`);
      if (!COMPARABLE.includes(a.tool)) return refuse(`A compare needs results of company_view, owner_view or owners_of; ${a.id} came from ${a.tool}.`);
      for (const r of [a, c]) if (!subjectOf(r, nameOf)) refuse(`${r.id} is not about one company or person the page graph names.`);
      if (a.subject === c.subject) return refuse('a and b are about the same company.');
      const both = compareOf(a, c, results, nameOf);
      return both ? [both] : [];
    }
    case 'bars': {
      // a chart (OWNER-1039 ADD2 chart): the page builds every bar from the breakdown rows, and every bar equals its row (bars.ts)
      const bars = barsOf(findRows(results, b.r), b.top, b.as);
      return typeof bars === 'string' ? refuse(bars) : [bars];
    }
    case 'owner': case 'company': {
      // the holders of the companies an owner_view lists have their own section on the saved card (defaultView.ts), so they are no group here
      const rows = withoutControllers(findRows(results, b.r));
      // the rows are grouped by a text column named `group`; owner_view and company_view (B1) say how each node stands to the one asked about in `link`
      const group = column(rows, rows.columns.some((c) => c.key === 'group') ? 'group' : 'link', ['text'], 'a group column');
      const name = rows.columns.find((c) => c.type === 'node') ?? refuse(`${rows.id} has no node column.`);
      const groups = groupRows(rows, group.key, name.key, nameOf) ?? refuse('A row names a node the page graph does not hold.');
      return [{ k: 'groups', title: b.k === 'owner' ? 'Owner' : 'Company', groups }];
    }
  }
}

/** Bind a parsed spec to this question's results. Never throws: a refusal is `{ ok: false, reason }`, and the reason is what the model may read. */
export function bindView(spec: ViewSpec, results: Rows[], ctx: BindContext): Bound {
  // the page graph's name for the id; a node the page cannot name keeps the name toRows took from the same graph's chip, never a model string
  const nameOf: NameOf = (c) => ctx.name(c.id) ?? c.name;
  try {
    if (!spec.lead) {
      const saved = findRows(results, spec.saved);
      const primary = questionResult(results, ctx.question);
      if (saved.subject !== primary?.subject) return refuse('Choose a saved result about the subject named in the question.');
      const view = defaultView([saved], nameOf);
      if (view) return { ok: true, view };
      return refuse('The saved result has no view.');
    }
    const nodes = new Set<string>();
    const notes: string[] = [];
    const filled = [fill(spec.lead, ctx.question, results, nameOf, nodes, notes), ...(spec.more ? [fill(spec.more, ctx.question, results, nameOf, nodes, notes)] : [])];
    const lead = filled[0]!.text;
    const more = filled[1]?.text;
    let blocks: BoundBlock[] = (spec.blocks ?? []).flatMap((b) => bindBlock(b, results, ctx.question, nameOf, notes));
    checkNames(filled, results, nameOf, ctx.question, notes);
    checkFacts(filled, results, nameOf, notes);
    if (notes.length > 0) refuse([...new Set(notes)].slice(0, 3).join(' '));
    if (spec.saved && blocks.length === 0) blocks = savedBlocks(findRows(results, spec.saved), nameOf);
    const g = spec.graph;
    if (g?.r) resolveResultOf(g.r, results);
    const used = (spec.blocks ?? []).flatMap(refsOf);
    const shown = results.filter((r) => used.includes(r.id) || r.id === spec.saved);
    return { ok: true, view: { lead, ...(more ? { more } : {}), blocks, footer: footerOf(shown.length > 0 ? shown : results), ...(g ? { graph: g } : {}), lit: litOf(blocks, nodes) } };
  } catch (e) {
    if (e instanceof Refused) return { ok: false, reason: e.message };
    throw e;
  }
}

const resolveResultOf = (ref: string, results: Rows[]): Rows => findRows(results, ref.split('.')[0]!);
