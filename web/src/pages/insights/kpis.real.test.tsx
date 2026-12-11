// The Phoenix headline cell against the shipped record (BS1). The headline counts the mixed groups, the base line is the share of companies inside them, and
// the detail line must say both in words that agree: the companies sit in the mixed groups, not in every group.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderToString } from 'preact-render-to-string';
import { expect, it } from 'vitest';
import { WEB } from '../../testing/contracts';
import { buildModel } from '../../insights/model';
import { parseRecord } from '../../insights/run';
import { Kpis } from './Kpis';

const rec = parseRecord(JSON.parse(readFileSync(join(WEB, 'public', 'data', 'demo', 'insights-run.json'), 'utf8')))!;
const rows = Object.fromEntries(Object.entries(rec.queries).map(([id, q]) => [id, q.rows]));

it('the Phoenix cell on the shipped data: 7 mixed groups of 37, holding 35 companies, and the line says so', () => {
  // what the figures count, from the raw rows: a group is the companies joined by control links; a mixed one holds an active company and a dissolved or liquidated one
  const raw = rows.insight_groups as { id: string; peers: string[]; status: string }[];
  const first = new Map(raw.map(({ id }) => [id, id]));   // a plain flood of the links, kept apart from the page's own code
  const top = (id: string): string => { let at = id; while (first.get(at) !== at) at = first.get(at)!; return at; };
  for (const { id, peers } of raw) for (const peer of peers) first.set(top(peer), top(id));
  const groups = new Map<string, string[]>();
  for (const r of raw) groups.set(top(r.id), [...(groups.get(top(r.id)) ?? []), r.status]);
  const mixed = [...groups.values()].filter((s) => s.includes('active') && (s.includes('dissolved') || s.includes('liquidation')));
  expect([groups.size, mixed.length, mixed.flat().length]).toEqual([37, 7, 35]);  // OWNER-998B: the 800-node cut (was 293, 45, 210)

  const html = renderToString(<Kpis model={buildModel(rows)} reads={{}} />);
  const cell = /data-kpi="phoenix">(.*?)<\/div><\/div>$/s.exec(html)![1]!.replace(/<[^>]+>/g, '|');
  expect(cell).toContain('|7|');
  expect(cell).toContain('|35 companies, in 7 of 37 groups|');
  expect(cell).not.toContain('35 companies in 37 groups');
});
