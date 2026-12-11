// OWNER-1036 B: the company profile of a broad question ("tell me everything about X"). The model finds the company; the page then runs the existing fixed queries
// for it in the same turn (owners up the chain, its holders, holdings and officers, owners outside the UK, loops, linked companies with Insights flags) and draws ONE
// card with a short section for each that has something to show. Every word is the page's own or a row's: the model writes nothing here, so there is nothing for the
// binder to refuse and no false claim to hold back. A query that cannot run on the loaded data (no Insights reads in a file, say) is left out, never guessed.
import views from '../../../contracts/agent/views.json';
import type { RelateEngine, WholeResult } from '../relate/engine';
import { countOf, countText, factsOf, flagsOf, nextOf } from './cardBlocks';
import { leadOf, listBlocks, savedBlocks } from './defaultView';
import { coreOf, hitsOf } from './find';
import { nameFrom, rowsOf } from './present';
import { broadSubject } from './question';
import type { Rows } from './rows';
import { runTool, type ToolRun } from './tools';
import { fmtInt, footerOf, groupRows, litOf, type BoundBlock, type BoundView, type NameOf } from './viewParts';

const P = views.profile;
/** The fixed queries of the set, in the order the card shows them. Each takes only the company's id; the depth defaults to 8 layers. */
const SET = ['owners_of', 'company_view', 'outside_uk', 'cycles_of', 'insight_flags'] as const;

/**
 * The one company the question's tools were about, or null: the subject of a company tool the model ran, or the one match of a name search. Two companies (the
 * ends of a path too), a person or entity beside the company, a name that matches several or none, a search cut below its matches: null, so the model's own answer stands.
 */
export function companyOf(tools: ToolRun[]): string | null {
  const nodes = new Set<string>();
  for (const t of tools) {
    if (!t.ok || !t.result) continue;
    const a = t.result.args as { id?: unknown; company?: unknown; a?: unknown; b?: unknown };
    // a search that found more than it shows (find_anyone k 1) has not shown which one the visitor meant; a path has two ends
    const hits = t.name === 'find_anyone' ? hitsOf(t.result as WholeResult) : null;
    if (hits && (t.result as WholeResult).total > hits.length) return null;
    for (const v of hits ? hits.map((h) => h.id) : [a.id, a.company, a.a, a.b]) if (typeof v === 'string') nodes.add(v);
  }
  const [only] = nodes;
  return nodes.size === 1 && only!.startsWith('c:') ? only! : null;
}

/**
 * The company a broad question's profile is drawn for, or null: the one company the tools were about (companyOf), and only when the words after the broad phrase name it,
 * as find_anyone reads a name (case, Ltd and Limited forgiven). "Wharf" is not "Amber Wharf" and "the links between A and B" is not A, so the card never answers a
 * question about something other than the company it draws, and the model's own answer stands for those.
 */
export function profileCompany(question: string, tools: ToolRun[], engine: RelateEngine): string | null {
  const subject = broadSubject(question);
  const company = subject === null ? null : companyOf(tools);
  const name = company === null ? null : nameFrom(engine)(company);
  return name !== null && coreOf(name) === coreOf(subject!) ? company : null;
}

/** Run the set for company `id` and add each run to `tools` (a run that fails stays there as a failed run; runTool never throws). */
export async function runProfile(engine: RelateEngine, tools: ToolRun[], id: string): Promise<void> {
  for (const name of SET) tools.push(await runTool(engine, name, { id }));
}

type Focus = 'overview' | 'flags';
const FLAG_SECTION = 'flags';

/**
 * The linked companies that carry a flag, as a result of their own. The read lists the linked companies by their flag count, most first, and may cut the list: the flagged
 * ones are exactly these rows when the read was not cut, or when a row with no flag was shown (every flagged one comes before it). Otherwise more flagged companies may sit
 * beyond the cut, so the result stays `cut` and no figure of it ("of N", the lead's count) is the page's to state. The result's own total counts every linked company, flagged
 * or not, so it is never kept.
 */
function flagged(r: Rows): Rows & { exact: boolean } {
  const keep = r.rows.flatMap((row, i) => (Number(row.flags) > 0 ? [i] : []));
  const exact = !r.cut || keep.length < r.rows.length;
  return { ...r, rows: keep.map((i) => r.rows[i]!), ...(r.lit ? { lit: keep.map((i) => r.lit![i] ?? null) } : {}), total: keep.length, cut: !exact, exact };
}

const lastOf = (results: Rows[], tool: string): Rows | undefined => results.filter((r) => r.tool === tool).at(-1);
const fill = (t: string, slots: Record<string, string>): string => Object.entries(slots).reduce((x, [k, v]) => x.split(`{${k}}`).join(v), t);

/**
 * The profile card of the company the set ran for, or null when neither the owner chain nor the company view read anything. The parts follow views.json `profile.order[focus]`:
 * overview is the tiles, the filed facts, the chain, the owners and each link group, outside owners, loops, flags and next questions; flags puts the flags first and drops the
 * tiles, the facts and the holder groups. Every part is drawn only when its own result has something to show.
 */
export function profileView(tools: ToolRun[], engine: RelateEngine, focus: Focus = 'overview'): BoundView | null {
  const results = rowsOf(tools);
  const nameOf: NameOf = (c) => nameFrom(engine)(c.id) ?? c.name;
  const [owners, company, outside, loops, flags] = [lastOf(results, 'owners_of'), lastOf(results, 'company_view'), lastOf(results, 'outside_uk'), lastOf(results, 'cycles_of'), lastOf(results, 'insight_flags')];
  const main = [owners, company].find((r) => r && r.rows.length > 0) ?? owners ?? company;
  if (!main) return null;
  const section = (title: string, blocks: BoundBlock[]): BoundBlock[] => (blocks.length > 0 ? [{ k: 'section', title }, ...blocks] : []);
  const titles = Object.fromEntries(Object.values(P.parts).map((x) => [x.link, x.title]));
  const groups = (company && groupRows(company, 'link', 'name', nameOf, titles)) || [];
  const group = (part: keyof typeof P.parts): BoundBlock[] => {
    const rows = groups.find((g) => g.title === P.parts[part].title)?.rows ?? [];
    return section(P.parts[part].title, rows.length > 0 ? [{ k: 'ranked', rows, note: null }] : []);
  };
  const counts: Record<string, string | null> = {
    owners: owners && owners.rows.length > 0 ? fmtInt(owners.total) : null,
    ...Object.fromEntries((Object.keys(P.parts) as (keyof typeof P.parts)[]).map((part) => [part, company ? countText(countOf(company, P.parts[part].link)) : null])),
  };
  const tiles = P.stats.items.flatMap((t): BoundBlock[] => (counts[t.part] && counts[t.part] !== '0' ? [{ k: 'stat', text: counts[t.part]!, label: t.label, scope: P.stats.scope }] : []));
  const facts = company ? factsOf(company) : null;
  const flagged_ = flags ? flagged(flags) : null;
  const flagBlock = flagged_ ? flagsOf(flagged_, null) : null;
  const next = nextOf(focus === 'flags' ? 'flags' : 'overview', results, '');
  const part: Record<string, () => BoundBlock[]> = {
    tiles: () => tiles,
    facts: () => (facts ? [facts] : []),
    chain: () => (owners?.chain ? section(P.chain, [{ k: 'chain', chain: owners.chain }]) : []),
    owners: () => section(P.owners_of, owners ? listBlocks(owners, nameOf) : []),
    holders: () => group('holders'), holdings: () => group('holdings'), officers: () => group('officers'), sisters: () => group('sisters'),
    outside: () => section(P.outside_uk, outside ? savedBlocks(outside, nameOf) : []),
    loops: () => section(P.cycles_of, loops ? savedBlocks(loops, nameOf) : []),
    [FLAG_SECTION]: () => section(P.insight_flags, flagBlock ? [flagBlock] : []),
    next: () => (next ? [next] : []),
  };
  const blocks = P.order[focus].flatMap((name) => part[name]?.() ?? []);
  const control = tools.filter((t) => t.name === 'owners_of' && t.control !== undefined).at(-1)?.control;
  // a check that came back empty is said in the engine's own words, since no section draws "nothing"
  const none = [outside, loops].flatMap((r) => (r && r.rows.length === 0 && r.notice ? [r.notice] : []));
  // the engine's control sentence has no full stop of its own
  const more = [control, ...none].filter((t): t is string => !!t).map((t) => (/[.!?]$/.test(t) ? t : `${t}.`)).join(' ');
  // the flags card's lead counts the linked companies that carry a flag, only when the read gives the count whole; otherwise (no Insights reads, or a cut list) the overview lead stands
  const subject = main.subjectName ?? 'this company';
  const n = flagged_?.exact ? flagged_.rows.length : null;
  const lead = focus === 'flags' && n !== null ? fill(n === 0 ? P.flags_lead.none : n === 1 ? P.flags_lead.one : P.flags_lead.many, { total: fmtInt(n), subject }) : leadOf(main, []);
  return { lead, ...(more ? { more } : {}), blocks, footer: footerOf(results), lit: litOf(blocks, main.subject ? [main.subject] : []) };
}
