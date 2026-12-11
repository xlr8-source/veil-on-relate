// REVIEW-1205-F P3 (owner ruling): the page's lead for a company_view result gave ONE total ("has 2 holders, holdings, sister companies and officers"), which reads as two of each.
// The total adds links of four kinds (wholeGraph.ts companyAnswer: holders + holdings + sisters + officers), so the lead says "links" and that they are counted together.
// Real tool, demo graph.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { GraphData } from '../backend/types';
import { REPO } from '../core/relate/nodeEngine.testutil';
import { createPageEngine } from '../relate/pageEngine';
import { defaultView, leadOf } from './defaultView';
import { toRows } from './rows';
import { runTool } from './tools';

const graph = JSON.parse(readFileSync(join(REPO, 'web', 'public', 'data', 'demo', 'graph.json'), 'utf-8')) as GraphData;
const engine = createPageEngine(graph);
const MIXED = 'c:ZZ030346';   // links of several kinds (a holder, holdings, sister companies), so one number cannot be a count of each

describe('company_view lead: one total over four kinds of link', () => {
  it('says "N links ... counted together" for a company whose kinds have different counts, and never "N holders, holdings ..."', async () => {
    const rows = toRows(await runTool(engine, 'company_view', { id: MIXED }), 'r1');
    expect(rows.total).toBeGreaterThan(1);
    const lead = defaultView([rows])!.lead;
    expect(lead).toBe(`${rows.subjectName} has ${rows.total} links in this data, counting holders, holdings, sister companies and officers together.`);
    expect(lead).not.toMatch(/\d+ holders/);
  });
  it('a single link says one link and names the four kinds as alternatives', async () => {
    const rows = toRows(await runTool(engine, 'company_view', { id: MIXED }), 'r1');
    const one = { ...rows, rows: rows.rows.slice(0, 1), total: 1 };
    expect(leadOf(one, [])).toBe(`${rows.subjectName} has one link in this data: a holder, holding, sister company or officer.`);
  });
});
