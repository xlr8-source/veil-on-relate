// OWNER-1065 D (owner #1066): the lead of a "who is behind it" answer names the owner and the chain. It read "One owner traces to Harrow Wood Labs Ltd.", which says nothing the card
// below does not. The page's own sentence (contracts/agent/views.json owners_of) is filled from the result's row: the owner, the companies the chain runs through, the number of
// links and what every link holds. It says "controls" only where the register's test calls the owner a beneficial owner; any other owner "traces to" the company. Real tools, demo graph.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import views from '../../../contracts/agent/views.json';
import uiText from '../../../contracts/ui_text.json';
import type { GraphData } from '../backend/types';
import { REPO } from '../core/relate/nodeEngine.testutil';
import { createPageEngine } from '../relate/pageEngine';
import { defaultView, leadOf } from './defaultView';
import { controlClaim } from './judge.mjs';
import { toRows, type NodeCell, type Rows } from './rows';
import { runTool } from './tools';

const graph = JSON.parse(readFileSync(join(REPO, 'web', 'public', 'data', 'demo', 'graph.json'), 'utf-8')) as GraphData;
const engine = createPageEngine(graph);
const ownersOfId = async (id: string): Promise<Rows> => toRows(await runTool(engine, 'owners_of', { id, max_depth: 8 }), 'r1');
const owners = (company: string): Promise<Rows> => ownersOfId(graph.nodes.find((n) => n.text === company)!.id);

describe('the lead of a chain answer on the demo graph', () => {
  it('Harrow Wood Labs Ltd: Nadia Y., through Heath Engineering Ltd and Lark Labs Ltd, 3 links, each 75 percent or more', async () => {
    const r = await owners('Harrow Wood Labs Ltd');
    const lead = defaultView([r])!.lead;
    expect(lead).toBe('Nadia Y. controls Harrow Wood Labs Ltd through Heath Engineering Ltd and Lark Labs Ltd: 3 links, each 75 percent or more.');
    for (const name of ['Nadia Y.', 'Heath Engineering Ltd', 'Lark Labs Ltd']) expect(lead).toContain(name);
    expect(lead).not.toMatch(/Westmere/);   // the corporate secretary of a sister company and of 40 others is not on the control chain
    expect(leadOf(r, [])).toBe(lead);
  });

  it('a chain of two links names its one company: Ugo A. through Sorrel Group Ltd, each more than 50 percent', async () => {
    expect(defaultView([await owners('Yew Storage Ltd')])!.lead).toBe('Ugo A. controls Yew Storage Ltd through Sorrel Group Ltd: 2 links, each more than 50 percent.');
  });

  it('an owner the register\'s test does not call a beneficial owner "traces to" the company, never "controls" it (Samir T., one link under half)', async () => {
    const lead = defaultView([await owners('Fern Bridge Construction Ltd')])!.lead;
    expect(lead).toBe('Samir T. traces to Fern Bridge Construction Ltd through Copper Stone Fitness Ltd: 2 links, each more than 25 percent.');
    expect(lead).not.toMatch(/controls/);
  });

  it('an owner that is not a person is not tested, so it traces to the company too (Halloran Capital Limited)', async () => {
    const lead = defaultView([await owners('Ember Print Ltd')])!.lead;
    expect(lead).toBe('Halloran Capital Limited traces to Ember Print Ltd through Yarrow Shaw Print Ltd: 2 links, each more than 25 percent.');
  });

  it('one link: the owner and its band, "directly" (Ostrel B. holds Brindle Group Plc)', async () => {
    expect(defaultView([await owners('Brindle Group Plc')])!.lead).toBe('Ostrel B. controls Brindle Group Plc directly, with 75 percent or more.');
  });

  it('several owners keep the count line', async () => {
    const two = await owners('Brindle Property Ltd');
    expect(two.total).toBe(2);
    expect(leadOf(two, [])).toBe('2 owners trace to Brindle Property Ltd.');
  });

  it('a row the sentence cannot be filled from (no path, or a path of one name) keeps the old line', async () => {
    const r = await owners('Harrow Wood Labs Ltd');
    const bare: Rows = { ...r, rows: [{ ...r.rows[0]!, path: 'Nadia Y.' }] };
    expect(leadOf(bare, [])).toBe('One owner traces to Harrow Wood Labs Ltd.');
    const noPath: Rows = { ...r, rows: [{ who: r.rows[0]!.who! }] };
    expect(leadOf(noPath, [])).toBe('One owner traces to Harrow Wood Labs Ltd.');
  });

  it('the names the chain runs through read as a list: one, two ("A and B"), three or more ("A, B and C")', async () => {
    const r = await owners('Harrow Wood Labs Ltd');
    const lead = (path: string): string => leadOf({ ...r, rows: [{ ...r.rows[0]!, path, layers: path.split(' → ').length - 1 }] }, []);
    expect(lead('Nadia Y. → Heath Engineering Ltd → Harrow Wood Labs Ltd')).toContain('through Heath Engineering Ltd:');
    expect(lead('Nadia Y. → A Ltd → B Ltd → Harrow Wood Labs Ltd')).toContain('through A Ltd and B Ltd:');
    expect(lead('Nadia Y. → A Ltd → B Ltd → C Ltd → Harrow Wood Labs Ltd')).toContain('through A Ltd, B Ltd and C Ltd:');
  });
});

// The voice rules (sentences of at most 20 words, no banned words) are checked by tests/test_voice.py over these same sentences; here the page's fill keeps them whole.
describe('the owners_of sentences', () => {
  it('has the chain and direct sentences, each way, and each leaves no placeholder unfilled', async () => {
    for (const k of ['lead', 'lead_one', 'lead_chain', 'lead_direct', 'verb_controls', 'verb_traces']) expect(Object.keys(views.views.owners_of), k).toContain(k);
    for (const company of ['Harrow Wood Labs Ltd', 'Yew Storage Ltd', 'Fern Bridge Construction Ltd', 'Ember Print Ltd', 'Brindle Group Plc', 'Brindle Property Ltd']) {
      expect(leadOf(await owners(company), []), company).not.toMatch(/[{}]/);
    }
  });
});

// REVIEW-1205-G P1-1 (Orbit 6 Dec): a holding of 25 to 50 percent is significant, not control (AI-T2c, AI-T2i). The page's own sentence may say "controls" only where the page's own judge
// (controlClaim, judge.mjs) lets it stand; a direct holder in "more than 25 up to 50 percent" is a beneficial owner by the register's test and was still said to "control" the company.
describe('"controls" is said only where the page\'s own judge allows it', () => {
  it('Bruno O. at Jasper Roasting Ltd holds 25 to 50 percent: "traces to", with the register\'s band words', async () => {
    expect(defaultView([await owners('Jasper Roasting Ltd')])!.lead).toBe('Bruno O. traces to Jasper Roasting Ltd directly, with more than 25 up to 50 percent.');
  });

  it('a chain whose every link is "more than 25 percent" is not control either (Ostrel B. at Halden Land Ltd)', async () => {
    expect(defaultView([await owners('Halden Land Ltd')])!.lead).toBe('Ostrel B. traces to Halden Land Ltd through Halden Partners Holdings Ltd: 2 links, each more than 25 percent.');
  });

  it('the engine\'s "25-50% of shares, plus the right to appoint most directors" row is not said as control by this sentence (Farid B. at Alderbrook Holding Ltd)', async () => {
    expect(defaultView([await owners('Alderbrook Holding Ltd')])!.lead).toBe('Farid B. traces to Alderbrook Holding Ltd directly, with 25-50% of shares, plus the right to appoint most directors.');
  });

  it('every company with one owner row: its lead passes the judge, and "controls" still stands for the majority bands', async () => {
    const said: string[] = [], flagged: string[] = [];
    for (const node of graph.nodes) {
      const r = await ownersOfId(node.id).catch(() => null);
      if (!r || r.rows.length !== 1 || r.total !== 1) continue;
      const lead = defaultView([r])!.lead;
      said.push(lead);
      if (controlClaim(lead) !== null) flagged.push(lead);
    }
    expect(said.length).toBe(477);
    expect(flagged).toEqual([]);
    expect(said.filter((l) => / controls /.test(l)).length).toBeGreaterThan(100);
  });
});

// REVIEW-1205-G2 F1: a lead says "controls" only where the engine's own control sentence (engine.control, pageEngine.ts controlSentence) agrees. Significant influence alone is never control
// (psc.ts isMajority), yet the register's test counts it for a direct holder, so 20 demo leads said "X controls Y directly, with significant influence" beside "No single person or company holds control".
describe('"controls" agrees with the page\'s own control rule (REVIEW-1205-G2 F1)', () => {
  it('a direct holder with significant influence only "traces to" the company (Dmitri L. at Oakford Packaging Limited)', async () => {
    expect(defaultView([await owners('Oakford Packaging Limited')])!.lead).toBe('Dmitri L. traces to Oakford Packaging Limited directly, with significant influence.');
  });

  it('every single-owner company: a "controls" lead agrees with engine.control(id): a direct one names the owner, a chain is never the "No single person" sentence', async () => {
    const none = uiText.control.none;
    const disagree: string[] = [];
    let controls = 0;
    for (const node of graph.nodes) {
      const r = await ownersOfId(node.id).catch(() => null);
      if (!r || r.rows.length !== 1 || r.total !== 1) continue;
      const lead = defaultView([r])!.lead;
      if (!/ controls /.test(lead)) continue;
      controls += 1;
      const said = await engine.control!(node.id);
      const who = (r.rows[0]!.who as { name: string }).name;
      const direct = /directly, with/.test(lead);
      if (said === null || said === none || (direct && !said.includes(who))) disagree.push(`${lead} | ${said}`);
    }
    expect(disagree).toEqual([]);
    expect(controls).toBe(206);
  });
});

// REVIEW-1205-G2 F2: the judge reads the sentence's verb and band with neutral names, so a name that holds a full stop ("Acme Inc.") cannot split the sentence and hide the claim.
describe('a company name with a full stop cannot hide a claim from the judge (REVIEW-1205-G2 F2)', () => {
  it('"Bruno O. ... Acme Inc." with 25 to 50 percent "traces to", as it does without the full stop', async () => {
    const r = await owners('Jasper Roasting Ltd');
    expect(leadOf({ ...r, subjectName: 'Acme Inc.' }, [])).toBe('Bruno O. traces to Acme Inc. directly, with more than 25 up to 50 percent.');
  });

  it('a chain through "Inc." names: the names the chain runs through keep their full stops, and the verb still reads "traces to" (Each link: more than 25 percent)', async () => {
    const r = await owners('Harrow Wood Labs Ltd');
    const chain: Rows = {
      ...r,
      subjectName: 'Acme Inc.',
      rows: [{ ...r.rows[0]!, who: { ...(r.rows[0]!.who as NodeCell), name: 'Bruno O.' }, path: 'Bruno O. → Mid Inc. Ltd. → Mid Two Inc. → Acme Inc.', layers: 3, stake: 'Each link: more than 25 percent' }],
    };
    expect(leadOf(chain, [])).toBe('Bruno O. traces to Acme Inc. through Mid Inc. Ltd. and Mid Two Inc.: 3 links, each more than 25 percent.');
  });
});
