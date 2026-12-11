// Figures in the report's words come from one place: the walk depth (MAX_DEPTH) and the data. The constant is mocked to 5 here, so a retyped 8 shows.
import { h } from 'preact';
import { renderToString } from 'preact-render-to-string';
import { describe, expect, it, vi } from 'vitest';
import examples from '../../../../contracts/report_examples.json';
import { indexGraph } from '../../graph/logic';
import { demoGraph } from '../tabEngine.testutil';
import type { RelateEngine } from '../engine';

vi.mock('../walk', async (orig) => ({ ...(await orig<typeof import('../walk')>()), MAX_DEPTH: 5 }));

const { COMPANY } = await import('./sections');
const { Report } = await import('./Report');
const { runReport } = await import('./run');
const { rowText } = await import('./shape');

const index = indexGraph(demoGraph());

describe('typed figures', () => {
  it('the empty path line and the Layers menu follow the walk depth', () => {
    expect(COMPANY.find(spec => spec.id === 'C11')!.empty).toBe('No ownership path within 5 layers.');
    const html = renderToString(h(Report, { index, engine: null, subjectId: examples.company }));
    const menu = html.match(/<select[^>]*>([\s\S]*?)<\/select>/)![1]!;
    expect(menu.match(/<option/g)).toHaveLength(5);
    expect(menu).toContain('value="5"');
    expect(menu).not.toContain('value="6"');
  });

  it('the A4 line names no number: the cap is the generator\'s, not the page\'s', async () => {
    const engine = { query: async () => ({ rows: [], mode: 'ro_built', ms: 1 }) } as unknown as RelateEngine;
    const sections = await runReport(engine, index, { id: examples.agent, kind: 'agent' }, { depth: 5 });
    const a4 = sections.find(section => section.id === 'A4')!;
    const line = String(a4.rows[0]!.answer);
    expect(line).toMatch(/^\D+$/);
    expect(line).toContain('too many companies');
  });

  it('a single layer is not "1 layers"', () => {
    const id = [...index.nodes.values()].find(n => n.label === 'Company')!.id;
    expect(rowText(index, { id, hops: 1 }, 'C8')).toMatch(/ · 1 layer away$/);
    expect(rowText(index, { id, hops: 2 }, 'C8')).toMatch(/ · 2 layers away$/);
  });
});
