import uiText from '../../../contracts/ui_text.json';
import type { Table, TableRow } from '../contracts/ui';
import { FLAG_ORDER } from '../insights/flags';
import { readQueue } from '../insights/queue';
import { compare } from '../insights/shape';
import type { RelateEngine, TemplateArgs, WholeResult } from '../relate/engine';
import { noticePayload, uiPayload } from '../relate/pageEngine';

const TOOL = 'insight_flags';
const SCOPE = 'Directly linked companies, ranked by their Insights flag count. Ties are ordered by company ID.';
const directions = ['nbr_typed_in', 'nbr_typed_out'] as const;
type Link = { id: string; label: string };

const FILE_SCOPE = 'Companies in the whole file that carry each Insights finding. One company can carry several, so the rows add up to more than the total, which is the number of companies with at least one.';

/** OWNER-1039: the whole file's Insights figures, from the same shared source and the same ranking: one row per finding, the number of companies that carry it. */
async function fileFigures(query: NonNullable<RelateEngine['query']>, base: { template: string; args: TemplateArgs }, unavailable: () => WholeResult): Promise<WholeResult> {
  const read = await readQueue(query);
  if (!read) return unavailable();
  const sync = { highlight: { nodes: [], edges: [] }, focus: null, glow: [] };
  const rows: TableRow[] = FLAG_ORDER.map((flag, i) => ({ key: `f${i}`, node: null, cells: { finding: uiText.insights.flags[flag], companies: read.queue.byFlag[flag] }, on_click: null, on_hover: null }));
  const table: Table = {
    kind: 'table', key: 'c0', title: 'Insights findings across the file', variant: 'ranked', refs: { nodes: [], edges: [] }, truncated: false,
    columns: [{ key: 'finding', label: 'Finding', type: 'text', sortable: false }, { key: 'companies', label: 'Companies', type: 'int', sortable: false }],
    rows, sort: { key: 'companies', order: 'desc' }, total: rows.length,
  };
  return { ...base, ranBy: 'relate_tab', ms: read.ms, total: read.queue.total, scope: FILE_SCOPE, ui: uiPayload(TOOL, FILE_SCOPE, [table], sync) };
}

export async function insightFlags(engine: RelateEngine, id: string | null, k: number): Promise<WholeResult> {
  const base = { template: TOOL, args: (id === null ? { k } : { id, k }) as TemplateArgs };
  const unavailable = (): WholeResult => ({
    ...base, ranBy: 'page', ms: null, total: 0, scope: '',
    ui: noticePayload(TOOL, 'refused', 'flags_unavailable', 'Insights flags are unavailable because the read-only ranking inputs could not be read in full.'),
  });
  const query = engine.query?.bind(engine);
  if (!query || engine.ranBy !== 'relate_tab') return unavailable();
  if (id === null) return fileFigures(query, base, unavailable);
  const subject: string = id;

  const links = new Map<string, Map<string, Link>>();
  let ms = 0;
  for (const direction of directions) {
    const result = await query({ source: 'helper', id: direction }, { ids: [subject] }).catch(() => null);
    if (!result || result.truncated) return unavailable();
    ms += result.ms;
    for (const { a, b, r, t } of result.rows) {
      if (a !== subject || typeof b !== 'string' || typeof r !== 'string') return unavailable();
      if (!b.startsWith('c:') || b === subject || (t !== 'OFFICER_OF' && t !== 'CONTROLS')) continue;
      const inbound = direction === 'nbr_typed_in';
      const label = t === 'OFFICER_OF'
        ? (inbound ? 'Officer of the subject' : 'Subject is an officer of this company')
        : (inbound ? 'Control link to the subject' : 'Control link from the subject');
      const company = links.get(b) ?? new Map<string, Link>();
      company.set(r, { id: r, label });
      links.set(b, company);
    }
  }

  const read = await readQueue(query);
  if (!read) return unavailable();
  ms += read.ms;
  const { queue } = read;

  const flagsByCompany = new Map(queue.rows.map((row) => [row.id, row.flags]));
  const companies = [...links.keys()].map((company) => ({ company, flags: flagsByCompany.get(company) ?? [] }));
  companies.sort((a, b) => b.flags.length - a.flags.length || compare(a.company, b.company));
  const shown = companies.slice(0, k);
  const chips = new Map(engine.chips?.(shown.map(({ company }) => company), []).nodes.map((node) => [node.id, node]));
  const rows: TableRow[] = shown.map(({ company, flags }, i) => {
    const direct = [...links.get(company)!.values()];
    const name = chips.get(company) ?? { id: company, label: 'Company', text: company, sub: null, badge: null };
    return {
      key: `f${i}`, node: company,
      cells: { name, flags: flags.length, findings: flags.map((flag) => uiText.insights.flags[flag]).join(' · '), link: [...new Set(direct.map((edge) => edge.label))].join(' · ') },
      on_click: { do: 'zoom', node: company },
      on_hover: { do: 'highlight', nodes: [subject, company], edges: direct.map((edge) => edge.id).sort(compare) },
    };
  });
  const sync = { highlight: { nodes: [], edges: [] }, focus: null, glow: [] };
  if (rows.length === 0) {
    return {
      ...base, ranBy: 'relate_tab', ms, total: 0, scope: SCOPE,
      ui: noticePayload(TOOL, 'info', 'no_rows', 'No companies are directly linked to this node.'),
    };
  }
  const table: Table = {
    kind: 'table', key: 'c0', title: 'Insights flags', variant: 'ranked',
    refs: { nodes: [subject, ...shown.map(({ company }) => company)], edges: shown.flatMap(({ company }) => [...links.get(company)!.keys()]) },
    truncated: companies.length > rows.length,
    columns: [
      { key: 'name', label: 'Company', type: 'node', sortable: false },
      { key: 'flags', label: 'Flags', type: 'int', sortable: false },
      { key: 'findings', label: 'Insights flags', type: 'text', sortable: false },
      { key: 'link', label: 'Direct link', type: 'text', sortable: false },
    ],
    rows, sort: { key: 'flags', order: 'desc' }, total: companies.length,
  };
  return { ...base, ranBy: 'relate_tab', ms, total: companies.length, scope: SCOPE, ui: uiPayload(TOOL, SCOPE, [table], sync) };
}
