// OWNER-1041 lane C: the parts of an answer card the page builds from rows: facts (one side, or two to compare), flags and next questions (contracts/card.ts). Every word is
// the page's own (contracts/agent/views.json, contracts/ui_text.json) or a name the page graph gave for a row of THIS question, so there is nothing for a model to get wrong.
// Empty-section rule (design sec 1): each builder returns null unless its own result has something to show; a query that failed or found nothing is left out, never guessed.
import uiText from '../../../contracts/ui_text.json';
import views from '../../../contracts/agent/views.json';
import { FLAG_ORDER, WEAK_FLAGS, type FlagId } from '../insights/flags';
import { CROWD_BUCKET, MIN_CHAIN_DEPTH, MIN_HOLDING_REACH } from '../insights/shape';
import { COMPANY_VIEW_ROWS } from '../relate/wholeGraph';
import type { Rows } from './rows';
import { cutNote, fmtInt, isNode, type BoundBlock, type FactRow, type FlagItem, type NameOf, type RankedRow, type Side } from './viewParts';

type Block<K extends BoundBlock['k']> = Extract<BoundBlock, { k: K }>;
const LINK = (uiText as unknown as { agent: { whole: { link: Record<string, string> } } }).agent.whole.link;
const FLAG_TITLES = uiText.insights.flags as Record<string, string>;
const FLAG_REASONS = uiText.insights.reasons as Record<FlagId, string>;
const FACT_LABELS = views.facts.labels;
const PARTS = views.profile.parts;
const NEXT = views.next;

// ---- facts

/** The filed facts of a company as one side of a facts block: each field that has a value, in the page's own labels. Null when none is filed. */
export function factsOf(r: Rows): Block<'facts'> | null {
  const p = r.profile;
  if (!p) return null;
  const activity = p.activity.length > 0 ? { label: FACT_LABELS.activity, value: p.activity.join(', ') } : { label: FACT_LABELS.sic, value: p.sic.join(', ') };
  const fields: { label: string; value: string | null }[] = [
    { label: FACT_LABELS.status, value: p.status }, { label: FACT_LABELS.incorporated, value: p.incorporated }, { label: FACT_LABELS.accounts, value: p.accounts },
    activity, { label: FACT_LABELS.address_shared, value: p.address_shared },
  ];
  const rows: FactRow[] = fields.flatMap((f) => (f.value ? [{ label: f.label, cells: [f.value] }] : []));
  return rows.length > 0 ? { k: 'facts', sides: [], rows } : null;
}

// ---- counts by link group

/**
 * How many node rows of a company_view or owner_view result sit in one link group. A "None in this data." row is no node. The engine keeps the first 20 rows of a group,
 * so a group with 20 rows in a cut result is "at least" that many, never a number the page cannot stand behind.
 */
export function countOf(r: Rows, link: string): { n: number; atLeast: boolean } {
  const n = r.rows.filter((row) => row.link === link && isNode(row.name)).length;
  return { n, atLeast: r.cut && n >= COMPANY_VIEW_ROWS };
}
/** A count as the page writes it: "3", or "20+" for a group the engine cut. */
export const countText = (c: { n: number; atLeast: boolean }): string => `${fmtInt(c.n)}${c.atLeast ? '+' : ''}`;

// ---- compare

type Measure = { id: string; label: string };
const MEASURES = views.compare as Record<string, Measure[]>;
const OWNER_LINKS: Record<string, string> = { holdings: LINK.held_by!, offices: LINK.has_officer! };

const sideOf = (r: Rows, nameOf: NameOf): Side | null => {
  if (!r.subject) return null;
  const text = nameOf({ id: r.subject, label: '', name: r.subjectName ?? '' });
  return text ? { id: r.subject, text, lit: { nodes: [r.subject], edges: [] } } : null;
};

/** The words of one measure for one side, or null when the side has no value for it (the cell is then empty and the renderer draws an en dash). */
function measureOf(m: Measure, r: Rows, results: Rows[]): string | null {
  if (m.id === 'owners') {
    if (r.tool === 'owners_of') return fmtInt(r.total);
    const owners = results.find((x) => x.tool === 'owners_of' && x.subject === r.subject);
    return owners ? fmtInt(owners.total) : null;
  }
  if (m.id === 'status') return r.profile?.status || null;
  if (m.id === 'incorporated') return r.profile?.incorporated || null;
  const link = Object.hasOwn(PARTS, m.id) ? PARTS[m.id as keyof typeof PARTS].link : OWNER_LINKS[m.id];
  return link ? countText(countOf(r, link)) : null;
}

/**
 * Two results of the same tool as the two sides of one facts block: the names as column heads and one row per measure of that tool. A row is drawn only when at least one side
 * has a value (a count of 0 beside a count of 3 is a value; 0 beside 0 is not); an owners-up-the-chain row only when owners_of ran for both. Null when no row is left.
 * The binder has checked that the two results are about two different, nameable subjects of the same tool.
 */
export function compareOf(a: Rows, b: Rows, results: Rows[], nameOf: NameOf): Block<'facts'> | null {
  const sides = [sideOf(a, nameOf), sideOf(b, nameOf)];
  if (!sides[0] || !sides[1]) return null;
  const rows: FactRow[] = [];
  for (const m of MEASURES[a.tool] ?? []) {
    const cells = [measureOf(m, a, results), measureOf(m, b, results)];
    if (m.id === 'owners' && cells.some((c) => c === null)) continue;
    const real = cells.filter((c): c is string => c !== null && c !== '' && c !== '0');
    if (real.length > 0) rows.push({ label: m.label, cells: cells.map((c) => c ?? '') });
  }
  return rows.length > 0 ? { k: 'facts', sides: sides as Side[], rows } : null;
}

// ---- controllers

const BAND = uiText.bands as Record<string, string>;
const SHARE_OR_VOTE = /^(shares|votes)_(.+)$/;
/**
 * The filed bands of one control link in the page's words, or null when they name no band the page has words for. The range is the page's own wording (contracts/ui_text.json bands);
 * a link filed with shares and votes in the same range says the range alone, a link filed with shares alone says "of shares" and one filed with votes alone says "of votes" (the Loops
 * card's wording, "more than 25 up to 50 percent of votes"), never as a stake. A right filed with it follows after "; " (right to appoint directors, significant influence).
 */
export function controllerBand(bands: readonly string[]): string | null {
  const ranges = (kind: string): string[] => [...new Set(bands.flatMap((b) => {
    const m = SHARE_OR_VOTE.exec(b);
    return m && m[1] === kind && Object.hasOwn(BAND, m[2]!) ? [BAND[m[2]!]!] : [];
  }))];
  const [shares, votes] = [ranges('shares'), ranges('votes')];
  const main = shares.length > 0 && votes.length > 0
    ? (shares.join(' and ') === votes.join(' and ') ? [shares.join(' and ')] : [`${shares.join(' and ')} of shares`, `${votes.join(' and ')} of votes`])
    : shares.length > 0 ? [`${shares.join(' and ')} of shares`] : votes.length > 0 ? [`${votes.join(' and ')} of votes`] : [];
  const rights = (['appoints_directors', 'significant_influence', 'other'] as const).flatMap((b) => (bands.includes(b) ? [BAND[b]!] : []));
  const words = [...main, ...rights];
  return words.length > 0 ? words.join('; ') : null;
}

// ---- flags

const FLAG_OF_LABEL = new Map<string, FlagId>(FLAG_ORDER.map((f) => [FLAG_TITLES[f]!, f]));
/** The flag a finding's label (the text insight_flags joins with " · ") stands for, or null when it is none of the nine. */
export const flagOfLabel = (label: string): FlagId | null => FLAG_OF_LABEL.get(label) ?? null;

const SLOTS: Partial<Record<FlagId, Record<string, string>>> = {
  chain: { min: String(MIN_CHAIN_DEPTH) }, holding: { min: String(MIN_HOLDING_REACH) }, address: { bucket: CROWD_BUCKET },
};
/** The reason a flag is on, in Insights' own words with the numbers of Insights' own rules. */
const reasonOf = (flag: FlagId): string => Object.entries(SLOTS[flag] ?? {}).reduce((t, [k, v]) => t.replaceAll(`{${k}}`, v), FLAG_REASONS[flag]);
const MAX_FLAG_ROWS = 5;
const OWN_TEXT = 'This company';

/**
 * The Insights flags of the companies directly linked to the subject, one group per flag in Insights' order, each with up to 5 companies and the link that ties them to the
 * subject. `own` (the subject's own flags, when a read gives them) puts the subject first in its groups. Null when no company carries a flag. A cut result (`r.cut`) is said
 * to hold no "of N": more flagged companies may sit beyond the rows read, so a count made from them is not the page's to state.
 */
export function flagsOf(r: Rows, own: readonly FlagId[] | null): Block<'flags'> | null {
  const byFlag = new Map<FlagId, RankedRow[]>();
  for (const [i, row] of r.rows.entries()) {
    const who = row.name;
    if (!isNode(who) || typeof row.findings !== 'string') continue;
    const lit = r.lit?.[i] ?? null;
    for (const label of row.findings.split(' · ')) {
      const flag = flagOfLabel(label);
      if (flag === null) continue;
      byFlag.set(flag, [...(byFlag.get(flag) ?? []), { id: who.id, name: who.name, kind: who.label, text: typeof row.link === 'string' ? row.link : '', ...(lit ? { lit } : {}) }]);
    }
  }
  const items: FlagItem[] = [];
  for (const flag of FLAG_ORDER) {
    const linked = byFlag.get(flag) ?? [];
    const self: RankedRow[] = own?.includes(flag) && r.subject ? [{ id: r.subject, name: r.subjectName ?? '', kind: 'Company', text: OWN_TEXT }] : [];
    const all = [...self, ...linked];
    if (all.length === 0) continue;
    items.push({ flag, title: FLAG_TITLES[flag]!, reason: reasonOf(flag), weak: WEAK_FLAGS.has(flag), rows: all.slice(0, MAX_FLAG_ROWS), note: r.cut ? null : cutNote(Math.min(all.length, MAX_FLAG_ROWS), all.length) });
  }
  return items.length > 0 ? { k: 'flags', items } : null;
}

// ---- next

export type NextKind = 'overview' | 'flags' | 'typo';
const MAX_NEXT = 3;
const MAX_QUESTION = 80;
/** A question the page may offer: 1 to 80 code points, no control, format or line-separator character (a name from an uploaded file is untrusted). */
export const askable = (q: string): boolean => q.trim() !== '' && [...q].length <= MAX_QUESTION && !/[\p{Cc}\p{Cf}\u2028\u2029]/u.test(q);
const fill = (template: string, slots: Record<string, string>): string => Object.entries(slots).reduce((t, [k, v]) => t.split(`{${k}}`).join(v), template);
const lastOf = (results: Rows[], tool: string): Rows | undefined => results.filter((r) => r.tool === tool).at(-1);

/** One next-questions block from page templates, or null when no question is left. */
export function nextBlock(title: string, items: string[]): Block<'next'> | null {
  const ok = [...new Set(items.filter(askable))].slice(0, MAX_NEXT);
  return ok.length > 0 ? { k: 'next', title, items: ok } : null;
}

function overviewItems(results: Rows[]): string[] {
  const owners = lastOf(results, 'owners_of'), company = lastOf(results, 'company_view'), loops = lastOf(results, 'cycles_of');
  const subject = [owners, company, loops].find((r) => r?.subjectName)?.subjectName;
  const first = owners?.rows[0]?.who;
  const items: string[] = [];
  if (isNode(first) && (first.label === 'Person' || first.label === 'Entity')) items.push(fill(NEXT.owner_holds, { name: first.name }));
  if (subject && company && countOf(company, PARTS.sisters.link).n > 0) items.push(fill(NEXT.sisters, { subject }));
  if (subject && loops && loops.rows.length > 0) items.push(fill(NEXT.loops, { subject }));
  return items;
}

/**
 * Questions the page offers under a card, filled from this question's rows only. overview: what the first owner holds, who shares a holder, the loops. flags: "tell me everything"
 * and the first two of those. typo: the visitor's question with the typed name swapped for each name the page graph suggested (or "tell me everything about" it when the typed
 * name is not in the question). A click asks the question as if typed, so it meets the same prompt and binder.
 */
export function nextOf(kind: NextKind, results: Rows[], question: string): Block<'next'> | null {
  if (kind === 'typo') {
    const miss = results.filter((r) => r.tool === 'find_anyone' && r.rows.length === 0 && r.suggest?.length).at(-1);
    if (!miss) return null;
    const typed = miss.query ?? '';
    const at = typed === '' ? -1 : question.toLowerCase().indexOf(typed.toLowerCase());
    const items = (miss.suggest ?? []).map((name) => (at < 0 ? fill(NEXT.overview, { name }) : question.slice(0, at) + name + question.slice(at + typed.length)));
    return nextBlock(NEXT.typo, items);
  }
  const items = overviewItems(results);
  const subject = [lastOf(results, 'owners_of'), lastOf(results, 'company_view')].find((r) => r?.subjectName)?.subjectName;
  return nextBlock(NEXT.title, kind === 'flags' && subject ? [fill(NEXT.overview, { name: subject }), ...items.slice(0, 2)] : items);
}
