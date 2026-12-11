import { writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import type { PackLine } from '../core/relate/protocol';
import { realTab } from '../relate/tabEngine.testutil';
import { buildModel } from './model';
import { RECORD_IDS, runQuery, tabRead } from './run';
import type { InsightRows } from './shape';
import { oracle, readDemoPack } from './testing/oracle';

it('keeps one phoenix group across more than eight company links', () => {
  const ids = Array.from({ length: 11 }, (_, i) => `c:S${String(i).padStart(2, '0')}`);
  const companies: PackLine[] = ids.map((id, i) => ['Company', {
    id, status: i === ids.length - 1 ? 'liquidation' : 'active',
  }]);
  const links: PackLine[] = ids.slice(1).map((id, i) => ['CONTROLS', { src: ids[i]!, dst: id }]);
  const model = oracle([...companies, ...links]);
  expect(model.kpis.phoenix).toMatchObject({ value: 1, detail: { groups: 1, companies: ids.length } });
  expect(model.queue?.rows.map(({ id }) => id)).toEqual(ids);
});

it('every Insights fact from the real tab equals the independent demo pack calculation', async () => {
  const { rt } = await realTab({ mode: 'ro_built' });
  const read = tabRead(rt);
  const rows: InsightRows = {};
  for (const id of RECORD_IDS) {
    const result = await runQuery(id, read);
    expect(result.error, id).toBeNull();
    expect(result.data, id).not.toBeNull();
    rows[id] = result.data!;
  }
  const model = buildModel(rows);
  const pack = readDemoPack();
  const expected = oracle(pack);
  for (const id of Object.keys(expected) as (keyof typeof expected)[]) {
    expect(model[id], id).toEqual(expected[id]);
  }
  // OWNER-963 (owner #963): "Which companies first?" lists ALL the companies of the store, flagged or not: the list is as long as the store's company count, each company once
  const stored = pack.filter(([kind]) => kind === 'Company').length;
  expect(stored).toBeGreaterThan(430);  // OWNER-998B: the 800-node cut (was 5000)
  expect(model.base?.companies).toBe(stored);
  expect(model.queue!.all).toHaveLength(stored);
  expect(new Set(model.queue!.all.map(({ id }) => id)).size).toBe(stored);
  expect(model.queue!.all.slice(0, model.queue!.total)).toEqual(model.queue!.rows);
  expect(model.queue!.all.slice(model.queue!.total).every(({ flags }) => flags.length === 0)).toBe(true);
  if (process.env.INSIGHTS_ORACLE_OUT) {
    const values = Object.fromEntries(Object.entries(expected.kpis).map(([key, kpi]) => [key, kpi.value]));
    writeFileSync(process.env.INSIGHTS_ORACLE_OUT, JSON.stringify({ base: expected.base, kpis: values, chain: expected.tiles.chains!.value, holding: expected.tiles.holdings!.value,
      groups: expected.kpis.phoenix!.detail, map: expected.map!.totals }));
  }
}, 120_000);
