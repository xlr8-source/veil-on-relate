// OWNER-1029 U2-FIX F6 (U2-RESULTS G2b): find_anyone gives the model up to five near names (did_you_mean) when a name matches nothing, but the page's
// own default view dropped them, so a visitor who mistyped a name was told only that nothing matched. The page now adds the names itself, the page
// graph's own spelling, to the empty answer.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { GraphData } from '../backend/types';
import { REPO } from '../core/relate/nodeEngine.testutil';
import { createPageEngine } from '../relate/pageEngine';
import { defaultView } from './defaultView';
import { toRows } from './rows';
import { runTool } from './tools';

const graph = JSON.parse(readFileSync(join(REPO, 'web/public/data/demo/graph.json'), 'utf8')) as GraphData;
const engine = createPageEngine(graph);
const leadOf = async (q: string): Promise<string> => defaultView([toRows(await runTool(engine, 'find_anyone', { q }), 'r1')])!.lead;
const NONE = 'No company, person or entity in this graph has a name that matches.';

describe('F6: the empty answer of a name search offers the near names', () => {
  it('a typo: the page says nothing matched and offers the name the graph holds', async () => {
    expect(await leadOf('Eddy Park Helth Ltd')).toMatch(new RegExp(`^${NONE.replace(/\./g, '\\.')} Did you mean (.* )?Eddy Park Health Ltd.*\\?$`));
  });

  it('a name with nothing near it keeps the plain line', async () => {
    expect(await leadOf('Zzzzqxj Wqvvx')).toBe(NONE);
  });

  it('a name that matches is not given the offer', async () => {
    expect(await leadOf('Eddy Park Health Ltd')).not.toContain('Did you mean');
  });
});
