// OWNER-1029 U2-FIX F1-F3 (U2-RESULTS sec 4): the page's own default view of a result is what most answers show, because the model's prose is
// never drawn once a tool ran. contracts/agent/views.json decides which columns of a result that view prints. owners_of, outside_uk and
// insight_flags each hid the column that holds the answer (the chain, the register's test, the country, the flag names). These tests run the
// real tools on the demo graph and read the text of the first ranked row of the view the page draws.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { GraphData } from '../backend/types';
import { REPO } from '../core/relate/nodeEngine.testutil';
import { parseRecord } from '../insights/run';
import type { RelateEngine } from '../relate/engine';
import { createPageEngine } from '../relate/pageEngine';
import { defaultView } from './defaultView';
import { toRows } from './rows';
import { runTool } from './tools';
import type { BoundBlock } from './viewParts';

const demo = join(REPO, 'web/public/data/demo');
const graph = JSON.parse(readFileSync(join(demo, 'graph.json'), 'utf8')) as GraphData;
const record = parseRecord(JSON.parse(readFileSync(join(demo, 'insights-run.json'), 'utf8')))!;

/** The text of row `i` of the first ranked block of the default view of one tool call. */
async function rowText(engine: RelateEngine, tool: string, args: Record<string, unknown>, i = 0): Promise<{ lead: string; name: string; text: string; blocks: BoundBlock[] }> {
  const run = await runTool(engine, tool, args as never);
  const view = defaultView([toRows(run, 'r1')])!;
  // owners_of with a chain of two links or more opens with the control chain; the ranked list of owners is the first ranked block
  const block = view.blocks.find((b) => b.k === 'ranked');
  if (block?.k !== 'ranked') throw new Error(`the view of ${tool} has no ranked list: ${view.blocks.map((b) => b.k).join(', ')}`);
  return { lead: view.lead, name: block.rows[i]!.name, text: block.rows[i]!.text, blocks: view.blocks };
}

describe('F1 owners_of: the default view prints the chain, the register test and the stake', () => {
  it('Heath Property Ltd (a 7-link chain): the row names every company of the path in order, the test and the stake', async () => {
    const r = await rowText(createPageEngine(graph), 'owners_of', { id: 'c:ZZ031175', max_depth: 8 });
    expect(r.name).toBe('Edith F.');
    expect(r.text).toContain('Edith F. → Clover Mill Ventures Ltd → Larch Foods Plc → Pine Travel Ltd → Osprey Energy Plc → Quarry Estates Ltd → Rowan Marsh Energy Plc → Heath Property Ltd');
    expect(r.text).toContain('connected: a link in the chain is under half');
    expect(r.text).toContain('Each link: more than 25 percent');
    expect(r.text).toContain('between 0 and 1 percent');
    expect(r.text).toContain('Layers 7');
  });

  it('Ostrevan Logistics Ltd: an entity owner shows its three-link path and the register line for a non-person', async () => {
    const r = await rowText(createPageEngine(graph), 'owners_of', { id: 'c:ZZ035002', max_depth: 8 });
    expect(r.text).toContain('Velnor Trust Company Ltd → Ostrevan Participations S.a r.l. → Ostrevan Holdings Ltd → Ostrevan Logistics Ltd');
    expect(r.text).toContain('not a person, so the test does not apply');
  });
});

describe('F2 outside_uk: the default view prints the country', () => {
  it('Pine Health Ltd: Halloran Capital Limited is shown with Cayman Islands', async () => {
    const r = await rowText(createPageEngine(graph), 'outside_uk', { id: 'c:ZZ030633' });
    expect(r.name).toBe('Halloran Capital Limited');
    expect(r.text).toContain('Cayman Islands');
    expect(r.text).toContain('Layers 3');
  });
});

describe('F3 insight_flags: the default view prints the flag names', () => {
  /** An engine that answers the Insights reads from the recorded run, as insightFlags.test.ts does. */
  function engineWithReads(): RelateEngine {
    return {
      ...createPageEngine(graph), ranBy: 'relate_tab',
      async query(ref, params) {
        if (ref.source !== 'helper') return null;
        const recorded = record.queries[ref.id as keyof typeof record.queries];
        const rows = recorded?.rows ?? graph.edges.filter((e) => {
          if (ref.id === 'nbr_typed_out') return e.src === 'e:W0500';
          if (ref.id === 'nbr_typed_in') return e.dst === 'e:W0500';
          throw new Error('unexpected query');
        }).map((e) => ({ r: e.id, t: e.type, a: 'e:W0500', b: e.src === 'e:W0500' ? e.dst : e.src }));
        return { rows, columns: [], truncated: false, ms: 1, wall_ms: 1, where: 'tab', relate: '1.0.1', dataset: 'demo', mode: 'ro_cached', text: '', params };
      },
    };
  }

  it('the top company directly linked to Harlow shows its flag names beside the count', async () => {
    const r = await rowText(engineWithReads(), 'insight_flags', { id: 'e:W0500' });
    expect(r.name).toBe('Anchor Ltd');
    expect(r.text).toContain('Ownership loop · Nominee or busy officer');
    expect(r.text).toContain('Flags 2');
  });
});
