// OWNER-1068 (owner #1068): the paragraph that opens every Ask answer, before its cards. It says what the question is about in 2 to 4 sentences, from the page's own FIXED read-only reads:
// for a company its filed facts, its neighbours by relation (holders, holdings, sister companies, officers), the owner at the top of its chain with the chain depth and the control band,
// and its Insights flags; for a person or an entity what it holds and serves; for the whole graph (no subject) the counts by type, the top hubs, the loops and the countries.
// Every figure is a row of a read the page already trusts (company_view, owners_of, owner_view, the whole-graph reads, readQueue). No free Cypher runs and no text of the visitor's goes into a
// read. A field a read does not give is left out, never guessed, so it works with no AI key and on any file. The wording lives in contracts/agent/views.json (summary).
import views from '../../../contracts/agent/views.json';
import uiText from '../../../contracts/ui_text.json';
import type { NodeChip } from '../contracts/ui';
import { readQueue } from '../insights/queue';
import type { RelateEngine, WholeResult } from '../relate/engine';
import { RESULT_TEXT, fill } from '../relate/templates';
import { entityCountry } from '../relate/walk';
import { countOf } from './cardBlocks';
import { hitsOf } from './find';
import { toRows, type Rows } from './rows';
import { runTool, type ToolRun } from './tools';
import { fmtInt, isNode } from './viewParts';

const S = views.summary;
const PARTS = views.profile.parts;
const WHOLE = (uiText as unknown as { agent: { whole: { link: Record<string, string>; fact: Record<string, string> } } }).agent.whole;
const EACH_LINK = uiText.bands.every_link.replace('{band}', '');
/** The most rows owner_view gives for one group (its largest k): a group that reaches it may hold more. */
const OWNER_VIEW_ROWS = 50;
/** A paragraph is about one subject, or two (a path, a comparison); more than two nodes have no one subject. */
const MAX_SUBJECTS = 2;
/** The tools that read the whole graph, not one node: an answer made only of these is about the graph. */
const WHOLE_TOOLS: ReadonlySet<string> = new Set(['dataset_stats', 'top_owners', 'top_officers', 'loops_anywhere', 'held_outside_uk', 'suggest_companies', 'breakdown', 'insight_flags', 'read_cypher']);

/**
 * What a question was about, from the tools that read for it: the ids of the one or two nodes they were asked about; none (`[]`) when it read only the whole graph, which is the paragraph of the
 * graph; null when nothing was read about the data (no tool, a failed one, a name search that shows several or none), so no paragraph is made.
 */
export function summarySubjects(tools: readonly ToolRun[]): string[] | null {
  const read = tools.filter((t) => t.ok && t.result);
  const ids = new Set<string>();
  for (const t of read) {
    const a = t.result!.args as { id?: unknown; company?: unknown; a?: unknown; b?: unknown };
    const hits = t.name === 'find_anyone' ? hitsOf(t.result as WholeResult) : null;
    if (hits && (t.result as WholeResult).total > hits.length) continue;   // a search cut below its matches has not shown which one was meant
    for (const v of hits ? hits.map((h) => h.id) : [a.id, a.company, a.a, a.b]) if (typeof v === 'string') ids.add(v);
  }
  if (ids.size > 0) return ids.size <= MAX_SUBJECTS ? [...ids] : null;
  return read.length > 0 && read.every((t) => WHOLE_TOOLS.has(t.name)) ? [] : null;
}

type Count = { n: number; atLeast: boolean };
type Forms = readonly string[];
/** A count in its singular or plural words; a count that may be cut reads "20 or more". */
function countText(c: Count, forms: Forms): string {
  const n = c.atLeast ? fill(S.at_least, { n: fmtInt(c.n) }) : fmtInt(c.n);
  return fill(forms[c.n === 1 && !c.atLeast ? 0 : 1]!, { n });
}
const listOf = (xs: readonly string[]): string => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);
const lowerFirst = (t: string): string => t.charAt(0).toLowerCase() + t.slice(1);

/** One fixed read, as a typed table; null when it did not run or found it unreadable. */
async function read(engine: RelateEngine, tool: string, args: Record<string, unknown>): Promise<Rows | null> {
  const run = await runTool(engine, tool, args);
  return run.ok && run.result ? toRows(run, 's') : null;
}

/** The first owner of the chain above a company as the paragraph says it: who, how far up, and the band every link holds when the page said so. */
function ownerSentence(r: Rows): string | null {
  const row = r.rows[0];
  const who = row?.who, stake = row?.stake, links = row?.layers;
  if (!row || !isNode(who) || typeof stake !== 'string' || typeof links !== 'number' || links < 1) return null;
  const every = stake.startsWith(EACH_LINK);
  const band = every ? stake.slice(EACH_LINK.length) : stake;
  const reach = links === 1 ? fill(S.reach_one, { band }) : every ? fill(S.reach_many, { links: fmtInt(links), band }) : fill(S.reach_plain, { links: fmtInt(links) });
  return r.total > 1 ? fill(S.top_many, { n: fmtInt(r.total), owner: who.name, reach }) : fill(S.top_one, { owner: who.name, reach });
}

/** The company's own Insights flags, from the one ranking the page already reads (insights/queue.ts); null where the engine cannot read it in full. */
async function flagsSentence(engine: RelateEngine, id: string): Promise<string | null> {
  const query = engine.query?.bind(engine);
  const ranked = query ? await readQueue(query) : null;
  if (!ranked) return null;
  const n = ranked.queue.rows.find((r) => r.id === id)?.flags.length ?? 0;
  return n === 0 ? S.flags.none : n === 1 ? S.flags.one : fill(S.flags.many, { n: fmtInt(n) });
}

async function companySentences(engine: RelateEngine, chip: NodeChip, alone: boolean): Promise<string[]> {
  const name = chip.text;
  const view = await read(engine, 'company_view', { id: chip.id });
  const p = view?.profile;
  const year = p?.incorporated && /^\d{4}/.test(p.incorporated) ? p.incorporated.slice(0, 4) : null;
  const sectors = p ? p.activity.map(lowerFirst) : [];
  const out = [`${fill(S.company.is, { name })}${p?.status ? fill(S.company.status, { status: p.status }) : ''}${year ? fill(S.company.incorporated, { year }) : ''}${sectors.length > 0 ? fill(sectors.length === 1 ? S.company.sector : S.company.sectors, { sector: sectors.join('; ') }) : ''}.`];
  if (view) {
    const parts = (['holders', 'holdings', 'sisters', 'officers'] as const).flatMap((k) => { const c = countOf(view, PARTS[k].link); return c.n > 0 ? [countText(c, S.company_links[k])] : []; });
    const who = alone ? S.company_links.it : name;   // two subjects keep their names, so a sentence is never about the wrong one
    out.push(parts.length > 0 ? fill(S.company_links.has, { name: who, list: listOf(parts) }) : fill(S.company_links.none, { name: who }));
  }
  if (alone) {
    const owners = await read(engine, 'owners_of', { id: chip.id, max_depth: 8 });
    const top = owners ? ownerSentence(owners) : null;
    if (top) out.push(top);
    const flags = await flagsSentence(engine, chip.id);
    if (flags) out.push(flags);
  }
  return out;
}

/** The holdings, offices and holders counted from owner_view's rows, which hold at most 50 of each group; its `total` (holdings plus offices) is whole, so a capped group is still told exactly when the other is not capped. */
function holderCounts(r: Rows): { holds: Count; offices: Count; holders: Count } {
  const rows = (link: string) => r.rows.filter((row) => row.link === link && isNode(row.name)).length;
  const [a, b, c] = [rows(WHOLE.link.held_by!), rows(WHOLE.link.has_officer!), rows(WHOLE.link.holds!)];
  const capA = a >= OWNER_VIEW_ROWS, capB = b >= OWNER_VIEW_ROWS;
  const exact = (n: number): Count => ({ n, atLeast: false });
  const [holds, offices] = capA && capB ? [{ n: a, atLeast: true }, { n: b, atLeast: true }] : capA ? [exact(r.total - b), exact(b)] : capB ? [exact(a), exact(r.total - a)] : [exact(a), exact(b)];
  return { holds, offices, holders: { n: c, atLeast: c >= OWNER_VIEW_ROWS } };
}

async function holderSentences(engine: RelateEngine, chip: NodeChip): Promise<string[]> {
  const name = chip.text;
  const country = chip.label === 'Entity' ? entityCountry(chip) : null;
  const out = [`${chip.label === 'Entity' ? fill(S.entity.is, { name }) + (country ? fill(S.entity.country, { country }) : '') : fill(S.person.is, { name })}.`];
  const view = await read(engine, 'owner_view', { id: chip.id, k: OWNER_VIEW_ROWS });
  if (!view) return out;
  const { holds, offices, holders } = holderCounts(view);
  const L = S.node_links;
  const parts = ([[holds, L.holds], [offices, L.offices], [holders, L.holders]] as [Count, Forms][]).flatMap(([c, forms]) => (c.n > 0 ? [countText(c, forms)] : []));
  out.push(parts.length > 0 ? fill(L.has, { name, list: listOf(parts) }) : fill(L.none, { name }));
  // the holdings are listed by stake, largest first (wholeGraph.ts byStake), so the first is the largest
  const first = view.rows.find((row) => row.link === WHOLE.link.held_by && isNode(row.name));
  if (first && isNode(first.name) && typeof first.share === 'string' && first.share !== '' && first.share !== RESULT_TEXT.noShare) out.push(fill(S.largest, { company: first.name.name, band: first.share }));
  return out;
}

async function nodeSentences(engine: RelateEngine, id: string, alone: boolean): Promise<string[]> {
  const chip = engine.chips?.([id], []).nodes[0];
  if (!chip) return [];
  if (chip.label === 'Company') return companySentences(engine, chip, alone);
  return chip.label === 'Person' || chip.label === 'Entity' ? holderSentences(engine, chip) : [];
}

type FactKey = 'companies' | 'people' | 'entities' | 'control_links' | 'officer_links' | 'countries';
const factOf = (stats: Rows | null, key: FactKey): number | null => {
  const label = WHOLE.fact[key]!.split(' (')[0]!;   // the countries' label carries the number of spellings: only its first words are fixed
  const row = stats?.rows.find((r) => typeof r.fact === 'string' && (r.fact === label || r.fact.startsWith(`${label} (`)));
  return typeof row?.value === 'number' ? row.value : null;
};
/** The first row of a ranked whole-graph read: the node and its figure. */
const topOf = (r: Rows | null): { name: string; n: number } | null => {
  const row = r?.rows[0], who = row?.name;
  const n = row ? Object.values(row).find((v): v is number => typeof v === 'number') : undefined;
  return isNode(who) && n !== undefined ? { name: who.name, n } : null;
};

async function wholeSentences(engine: RelateEngine): Promise<string[]> {
  const W = S.whole;
  const stats = await read(engine, 'dataset_stats', {});
  const [companies, people, entities, control, officers, countries] = (['companies', 'people', 'entities', 'control_links', 'officer_links', 'countries'] as const).map((k) => factOf(stats, k));
  const out: string[] = [];
  if ([companies, people, entities, control, officers].every((v) => v !== null)) {
    out.push(fill(W.nodes, { companies: fmtInt(companies!), people: fmtInt(people!), entities: fmtInt(entities!), control: fmtInt(control!), officers: fmtInt(officers!) }));
  }
  const holder = topOf(await read(engine, 'top_owners', { k: 1 })), busy = topOf(await read(engine, 'top_officers', { k: 1 }));
  const hubs = [holder ? fill(W.hub_holder, { holder: holder.name, held: fmtInt(holder.n) }) : null, busy ? fill(W.hub_officer, { officer: busy.name, served: fmtInt(busy.n) }) : null].filter((t) => t !== null);
  if (hubs.length > 0) out.push(`${hubs.join('; ')}.`);
  const loops = await read(engine, 'loops_anywhere', { n: 1 }), outside = await read(engine, 'held_outside_uk', { n: 1 });
  const said = [loops ? countText({ n: loops.total, atLeast: false }, W.loops) : null, outside ? countText({ n: outside.total, atLeast: false }, W.outside) : null].filter((t) => t !== null);
  if (said.length > 0) out.push(said.length === 2 ? fill(W.loops_outside, { loops: said[0]!, outside: said[1]! }) : `${said[0]}.`);
  if (typeof countries === 'number') out.push(countText({ n: countries, atLeast: false }, W.countries));
  return out;
}

/**
 * The paragraph for `subjects` (what summarySubjects found), composed on `engine`; the whole graph's when there are none. One or two nodes: each is told in turn (a lone subject also gets its chain and
 * flags). Null when nothing could be read, or an id is no node of the engine's graph. Never throws: a read that fails leaves its sentence out.
 */
export async function summaryOf(engine: RelateEngine, subjects: readonly string[]): Promise<string | null> {
  try {
    const sentences: string[] = [];
    if (subjects.length === 0) sentences.push(...await wholeSentences(engine));
    else for (const id of subjects.slice(0, MAX_SUBJECTS)) sentences.push(...await nodeSentences(engine, id, subjects.length === 1));
    return sentences.length > 0 ? sentences.join(' ') : null;
  } catch {
    return null;
  }
}
