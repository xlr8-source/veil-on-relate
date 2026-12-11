// The designed view of a tool result with NO model involved (D-42, the any-company rule): the same blocks for every company, built only from the
// result's rows. The lead is a fixed sentence per tool (contracts/agent/views.json) filled from the rows; the blocks follow the columns:
// a node column and a figure is a ranked list with bars, a node column alone is a list, a chain is the chain card, anything else a small table.
// The page uses this whenever the model gives no `present`, a refused one, or none in time.
import views from '../../../contracts/agent/views.json';
import uiText from '../../../contracts/ui_text.json';
import { controllerBand, nextOf } from './cardBlocks';
import { controlClaim } from './judge.mjs';
import { nameWords } from './question';
import { cutNote, fmtInt, footerOf, isNode, litOf, rankedRows, tableCell, type BoundBlock, type BoundView, type NameOf, type RankedRow } from './viewParts';
import type { Rows } from './rows';

interface Saved { value?: string | null; detail?: string[]; lead: string; lead_one?: string }
const OWNERS = views.views.owners_of;
/** The words that stand before a band when a chain says what every link holds ("Each link: 75 percent or more"); the lead says "each" itself. */
const EACH_LINK = uiText.bands.every_link.replace('{band}', '');
const BENEFICIAL_OWNER: readonly string[] = [uiText.register_test.ubo, uiText.register_test.ubo_demo];
const VIEWS = views.views as Record<string, Saved>;
const FALLBACK = views.fallback as Saved;
const savedOf = (tool: string): Saved => (Object.hasOwn(VIEWS, tool) ? VIEWS[tool]! : FALLBACK);

const pageName: NameOf = (c) => c.name;
const TOP = 10;
const LINK = (uiText as unknown as { agent: { whole: { link: Record<string, string> } } }).agent.whole.link;
const CONTROLLERS = views.owner_controllers;

/**
 * The blocks that show result `r` (the saved view of its tool): a chain, a ranked list or a small table. Empty when there is nothing to show. An owners_of result with a chain
 * (some owner's path has two links or more) is Control chain, the chain card, Owners up the chain, then its ranked list (OWNER-1041 type 02).
 */
export function savedBlocks(r: Rows, nameOf: NameOf = pageName): BoundBlock[] {
  if (r.rows.length === 0) return [];
  if (r.tool === 'owners_of' && r.chain) {
    return [{ k: 'section', title: views.profile.chain }, { k: 'chain', chain: r.chain }, { k: 'section', title: views.profile.owners_of }, ...listBlocks(r, nameOf)];
  }
  if (r.chain && r.columns.every((c) => c.type !== 'int')) return [{ k: 'chain', chain: r.chain }];
  return r.tool === 'owner_view' ? ownerViewBlocks(r, nameOf) : listBlocks(r, nameOf);
}

/** The rows of `r` at these places, with each row's lit kept aligned. */
const rowsAt = (r: Rows, at: number[]): Rows => ({ ...r, rows: at.map((i) => r.rows[i]!), ...(r.lit ? { lit: at.map((i) => r.lit![i] ?? null) } : {}) });
const isController = (row: Rows['rows'][number]): boolean => row.link === LINK.holds_theirs;
/** `r` without its holder rows (the ones the card's own section shows): a group a model-written owner or company block draws never holds them (REVIEW-1087 P2-1). */
export const withoutControllers = (r: Rows): Rows => rowsAt(r, r.rows.flatMap((row, i) => (isController(row) ? [] : [i])));

/**
 * CONTROL-1087: an owner_view result is its list as before, then, when the engine read who holds the companies it lists, the section "Who holds these companies": one row per
 * holder of a company among the first ten listed, saying which company it holds, and the band as filed when Relate gave it (controllerBand). Each row lights the controller, the
 * company and the link. A row that names a node the page graph cannot name is left out, never guessed.
 */
function ownerViewBlocks(r: Rows, nameOf: NameOf): BoundBlock[] {
  const at = (want: boolean) => r.rows.flatMap((row, i) => (isController(row) === want ? [i] : []));
  const [others, theirs] = [at(false), at(true)];
  const list = listBlocks(rowsAt(r, others), nameOf);
  if (theirs.length === 0) return list;
  const shown = new Set(others.slice(0, TOP).flatMap((i) => {
    const row = r.rows[i]!;
    return (row.link === LINK.held_by || row.link === LINK.has_officer) && isNode(row.name) ? [row.name.id] : [];
  }));
  const rows = theirs.flatMap((i): RankedRow[] => {
    const row = r.rows[i]!, who = row.name, company = row.company;
    if (!isNode(who) || !isNode(company) || !shown.has(company.id)) return [];
    const [name, held] = [nameOf(who), nameOf(company)];
    if (name === null || held === null) return [];
    const lit = r.lit?.[i] ?? null;
    const edge = lit?.edges[0];
    const band = edge === undefined || !r.bands ? null : controllerBand(r.bands[edge] ?? []);
    return [{ id: who.id, name, kind: who.label, text: [CONTROLLERS.holds.replace('{company}', held), ...(band ? [band] : [])].join(' · '), ...(lit ? { lit } : {}) }];
  });
  return rows.length > 0 ? [...list, { k: 'section', title: CONTROLLERS.title }, { k: 'ranked', rows, note: null }] : list;
}

/** The rows of result `r` as a ranked list (a node column) or a small table, whatever chain it carries. Empty when there is nothing to show. */
export function listBlocks(r: Rows, nameOf: NameOf = pageName): BoundBlock[] {
  if (r.rows.length === 0) return [];
  const name = r.columns.find((c) => c.type === 'node');
  if (name && r.rows.every((row) => isNode(row[name.key]))) {
    const saved = savedOf(r.tool);
    const value = saved.value === undefined ? (saved.detail ? null : r.columns.find((c) => c.type === 'int')?.key ?? null) : saved.value;
    const ranked = rankedRows(r, name.key, value, TOP, nameOf, saved.detail);
    if (ranked) return [{ k: 'ranked', rows: ranked, note: cutNote(ranked.length, r.total) }];
  }
  const cols = r.columns.slice(0, 4);
  const shown = r.rows.slice(0, TOP);
  const rows = shown.map((row, i) => ({
    cells: cols.map((c) => tableCell(row[c.key], nameOf) ?? ''),
    lit: r.lit?.[i],
  }));
  return [{ k: 'table', cols: cols.map((c) => c.label ?? c.key), rows, note: cutNote(shown.length, r.total) }];
}

/**
 * OWNER-1065 D: the lead of an owners_of result with ONE owner names the owner and the chain, from that row: who, the companies its path runs through, the links and what every link
 * holds. "Controls" is said only where the register's test (the row's own `test`) calls the owner a beneficial owner AND the page's own judge lets the sentence stand (a holding of 25 to 50 percent
 * is significant, not control: AI-T2c, AI-T2i; REVIEW-1205-G P1-1) AND the band is not significant influence alone (REVIEW-1205-G2 F1); any other owner, a company, a connected person,
 * a holder of 25 to 50 percent or of significant influence, "traces to" it.
 * Null (the old line stands) for several owners or a row that has no owner, path, link count or band.
 */
function ownerLead(r: Rows): string | null {
  const row = r.rows.length === 1 && r.total === 1 ? r.rows[0] : undefined;
  const who = row?.who, path = row?.path, stake = row?.stake, links = row?.layers;
  if (!row || !isNode(who) || typeof path !== 'string' || typeof stake !== 'string' || typeof links !== 'number' || links < 1) return null;
  const names = path.split(' → ');
  if (names.length !== links + 1) return null;
  const through = names.slice(1, -1);
  const band = stake.startsWith(EACH_LINK) ? stake.slice(EACH_LINK.length) : stake;
  // significant influence alone is never control (psc.ts isMajority), though the register's test counts it for a direct holder (REVIEW-1205-G2 F1)
  const beneficial = typeof row.test === 'string' && BENEFICIAL_OWNER.includes(row.test) && !band.includes(uiText.bands.significant_influence);
  const list = through.length < 2 ? through.join('') : `${through.slice(0, -1).join(', ')} and ${through.at(-1)}`;
  const say = (verb: string, owner = who.name, subject = r.subjectName ?? 'this company', named = list): string =>
    (through.length === 0 ? OWNERS.lead_direct : OWNERS.lead_chain)
      .replace('{owner}', owner).replace('{verb}', verb).replace('{subject}', subject).replace('{through}', named).replace('{links}', fmtInt(links)).replace('{band}', band);
  // the judge reads the verb and the band with neutral names: a name with a full stop ("Acme Inc.") would end its sentence early and hide the claim (REVIEW-1205-G2 F2)
  const stands = beneficial && controlClaim(say(OWNERS.verb_controls, 'Owner', 'Company', 'Other')) === null;
  return say(stands ? OWNERS.verb_controls : OWNERS.verb_traces);
}

/** The fixed lead sentence of a result, filled from its rows (the page's own words, not the model's). */
export function leadOf(r: Rows, blocks: BoundBlock[]): string {
  if (r.rows.length === 0) {
    const said = r.notice && r.notice !== '' ? r.notice : views.empty;
    const near = r.suggest?.length ? `${r.suggest.length > 1 ? `${r.suggest.slice(0, -1).join(', ')} or ` : ''}${r.suggest.at(-1)}` : '';
    return near ? `${said} ${views.near.replace('{names}', near)}` : said;
  }
  const owner = r.tool === 'owners_of' ? ownerLead(r) : null;
  if (owner !== null) return owner;
  const saved = savedOf(r.tool);
  const first = blocks[0]?.k === 'ranked' ? blocks[0].rows[0] : undefined;
  const steps = r.chain ? Math.max(1, r.chain.hops.length - 1) : r.total;
  const count = r.tool === 'path_between' ? steps : r.total;
  const text = count === 1 && saved.lead_one ? saved.lead_one : saved.lead;
  return text
    .replace('{total}', fmtInt(r.total)).replace('{steps}', fmtInt(steps)).replace('{subject}', r.subjectName ?? 'this company')
    .replace('{first}', first?.name ?? '').replace('{value}', first?.value === undefined ? '' : fmtInt(first.value));
}

/** The most useful result of a question: the last one that has rows, a name search only when nothing else has; failing that, the last one. */
function pick(results: Rows[]): Rows | null {
  const withRows = results.filter((r) => r.rows.length > 0);
  const real = withRows.filter((r) => r.tool !== 'find_anyone');
  return (real.length > 0 ? real : withRows).at(-1) ?? results.at(-1) ?? null;
}

/** Results about a single node whose full name occurs in the question. */
export function questionResult(results: Rows[], question: string): Rows | null {
  const asked = nameWords(question);
  const matches = results.filter((r) => {
    if (!r.subject || !r.subjectName) return false;
    const name = nameWords(r.subjectName);
    return name.trim() !== '' && asked.includes(name);
  });
  return new Set(matches.map((r) => r.subject)).size === 1 ? pick(matches) : null;
}

/**
 * The designed view of a question's results; null when no result was read at all. Never blank: an empty result says so in the engine's words. With the visitor's `question`,
 * a name search that found nothing but has near names also offers the question with each of them swapped in (type 10), one click to ask it.
 */
export function defaultView(results: Rows[], nameOf: NameOf = pageName, question?: string): BoundView | null {
  const r = pick(results);
  if (!r) return null;
  const typo = question !== undefined && r.tool === 'find_anyone' && r.rows.length === 0 ? nextOf('typo', [r], question) : null;
  const blocks = [...savedBlocks(r, nameOf), ...(typo ? [typo] : [])];
  const lead = leadOf(r, blocks);
  return { lead, blocks, footer: footerOf([r]), lit: litOf(blocks) };
}
