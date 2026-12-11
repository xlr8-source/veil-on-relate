// OWNER-1039 ADD2 chart (design OWNER-1041 sec 7.5): the page builds the bars of a breakdown result. The model picks the result, how many bars and counts or shares; every word and
// every figure on the chart is a cell of the result's rows or a page word (contracts/agent/views.json `breakdown`). `barsOf` is the binder's `bars` block; `barsMatch` is the
// proof, run after every build and by the tests on the ten chart questions: each drawn bar equals its row, Others equals the sum of the rows it folds, and the bars add up to the rows.
import views from '../../../contracts/agent/views.json';
import type { BarItem } from '../contracts/card';
import type { Lit, Rows } from './rows';
import { fmtInt, type BoundBlock } from './viewParts';

export type BarsBlock = Extract<BoundBlock, { k: 'bars' }>;
const TOP_DEFAULT = 8;
const ORDINAL_MAX = 8;
const LABEL_MAX = 80;
const CONTROL = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\p{Bidi_Control}]/gu;

/** A group name as drawn: control and bidi marks out, 80 code points at most (an uploaded file's names are data, never markup: the view draws a text node). */
const cleanLabel = (s: string): string => [...s.replace(CONTROL, '')].slice(0, LABEL_MAX).join('').trim();
const sum = (ns: readonly number[]): number => ns.reduce((a, b) => a + b, 0);
/** One decimal place; a group that has companies never prints 0.0%, it prints "<0.1%" (REVIEW-1205-F P3-4). */
const share = (n: number, whole: number): string => {
  const one = ((n / whole) * 100).toFixed(1);
  return n > 0 && one === '0.0' ? '<0.1%' : `${one}%`;
};
const figure = (n: number, mode: BarsBlock['mode'], whole: number | null): string => (mode === 'share' && whole !== null ? share(n, whole) : fmtInt(n));
/** The line a screen reader gets for one bar: "United States: 42 companies", and in share mode "Active: 465 companies, 95.3%". */
const readOut = (label: string, n: number, text: string, mode: BarsBlock['mode'], unit: string): string => `${label}: ${fmtInt(n)} ${unit}${mode === 'share' ? `, ${text}` : ''}`;
const fill = (text: string, vars: Record<string, string | number>): string => text.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k]));

/** The groups of a breakdown result as cleaned (label, companies) pairs, or the reason a chart cannot be drawn from them. */
function groupsOf(rows: Rows): { label: string; n: number }[] | string {
  const out: { label: string; n: number }[] = [];
  for (const row of rows.rows) {
    const label = cleanLabel(typeof row.group === 'string' ? row.group : '');
    const n = row.companies;
    if (label === '') return `A group of ${rows.id} has no name.`;
    if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 1) return `A group of ${rows.id} has no whole number of companies.`;
    if (out.some((g) => g.label === label)) return `${rows.id} has two groups with the same name.`;
    out.push({ label, n });
  }
  return out;
}

/** The bars block of a breakdown result, or the reason it is refused (the model reads it and may try once more). */
export function barsOf(rows: Rows, top: number = TOP_DEFAULT, as: BarsBlock['mode'] = 'count'): BarsBlock | string {
  const chart = rows.chart;
  if (!chart) return `A bars block needs a breakdown result; ${rows.id} came from ${rows.tool}.`;
  if (rows.rows.length === 0) return rows.notice || `${rows.id} has no groups, so there is nothing to chart.`;
  if (rows.rows.length === 1) return `${rows.id} has 1 group, so there is nothing to chart. Say it in the lead.`;
  const groups = groupsOf(rows);
  if (typeof groups === 'string') return groups;
  if (as === 'share' && chart.whole === null) return `${rows.id} can count one company in two groups, so its bars are not shares of one whole. Use counts.`;
  if (chart.ordinal && groups.length > ORDINAL_MAX) return `${rows.id} has ${groups.length} groups in an order, which is too many to draw without folding them.`;

  const litOf = (i: number): Lit | null => { const l = rows.lit?.[i]; return l && l.nodes.length > 0 ? { nodes: [...l.nodes], edges: [] } : null; };
  const bar = (i: number): BarItem => {
    const { label, n } = groups[i]!;
    const text = figure(n, as, chart.whole);
    return { label, value: n, text, aria: readOut(label, n, text, as, chart.unit), others: false, lit: litOf(i) };
  };
  // more than top + 1 groups: the first `top`, then one Others bar; never an Others of a single group, and never for an ordered scale
  const fold = !chart.ordinal && groups.length > top + 1;
  const drawn = fold ? top : groups.length;
  const bars = Array.from({ length: drawn }, (_, i) => bar(i));
  if (fold) {
    const rest = groups.slice(drawn);
    const lits = rest.map((_, j) => litOf(drawn + j));
    const value = sum(rest.map((g) => g.n));
    const text = figure(value, as, chart.whole);
    const label = fill(views.breakdown.others, { n: rest.length, groups: chart.groupWord });
    bars.push({
      label, value, text, aria: readOut(label, value, text, as, chart.unit), others: true,
      // Others lights the companies of the groups it folds, once each; with one folded group unable to say which, it lights nothing rather than part of them
      lit: lits.every((l) => l !== null) ? { nodes: [...new Set(lits.flatMap((l) => l!.nodes))], edges: [] } : null,
    });
  }
  const block: BarsBlock = { k: 'bars', title: chart.title, mode: as, bars, scope: rows.scope };
  return barsMatch(block, rows) ? block : `A bar of ${rows.id} does not match its row.`;
}

/** True when every bar equals its Relate row: the drawn bars are the first rows in order (name, figure and text), Others is the last bar and equals the sum of the rows left, and all bars add up to all rows. */
export function barsMatch(block: BarsBlock, rows: Rows): boolean {
  const cells = rows.rows.map((r) => ({ label: cleanLabel(typeof r.group === 'string' ? r.group : ''), n: typeof r.companies === 'number' ? r.companies : NaN }));
  if (cells.some((c) => Number.isNaN(c.n))) return false;
  const whole = rows.chart?.whole ?? null;
  if (block.mode === 'share' && whole === null) return false;
  const drawn = block.bars.filter((b) => !b.others);
  const others = block.bars.filter((b) => b.others);
  if (others.length > 1 || (others.length === 1 && block.bars.at(-1) !== others[0])) return false;
  for (const [i, b] of drawn.entries()) {
    const c = cells[i];
    if (!c || b.label !== c.label || b.value !== c.n || b.text !== figure(c.n, block.mode, whole)) return false;
  }
  const rest = sum(cells.slice(drawn.length).map((c) => c.n));
  if (others.length === 0 ? cells.length !== drawn.length : others[0]!.value !== rest || others[0]!.text !== figure(rest, block.mode, whole)) return false;
  return sum(block.bars.map((b) => b.value)) === sum(cells.map((c) => c.n));
}
