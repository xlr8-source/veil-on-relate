// @vitest-environment node
// OWNER-1068: a live answer carries the paragraph of verified facts (step.summary), composed on the engine the question ran on from the page's fixed reads. Real tab engine on the demo
// store and on an uploaded file (samples/second-demo.rl), a scripted model (no key, no network); every figure beside a direct count from the Relate CLI on the same file.
import { execFileSync } from 'node:child_process';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { hashes } from '../agent/contract';
import { openSecondDemo, SECOND_RL } from '../byod/secondDemo.testutil';
import { readTabProjection } from '../graph/tabData';
import { createPageEngine } from '../relate/pageEngine';
import { createTabEngine } from '../relate/tabEngine';
import { demoGraph, demoMetaSha, realTab } from '../relate/tabEngine.testutil';
import type { RelateEngine } from '../relate/engine';
import { createFixtureBackend } from './fixture';
import { createHostedBackend } from './hosted';
import { fakeDoor, ok, text, use } from './hostedkit';
import type { GraphData } from './types';

vi.setConfig({ testTimeout: 180_000, hookTimeout: 180_000 });

const rl = (db: string, cypher: string): number => Number(JSON.parse(execFileSync(process.env.RELATE_CLI || 'relate', ['query', '--database', db, '--read-only', '--jsonl', cypher], { encoding: 'utf8', env: { ...process.env, RELATE_TELEMETRY: 'off' } }).trim().split('\n')[0]!).n);

beforeAll(async () => { await hashes(); });

function door(engine: RelateEngine, script: Parameters<typeof fakeDoor>[1]) {
  return createHostedBackend(createFixtureBackend(), { client: fakeDoor({ ok: true, key: 'site' }, script), engine: async () => engine, allowPageTools: true, firstProof: async () => 'proof' });
}

describe('a live answer on the demo store', () => {
  let engine: RelateEngine;
  beforeAll(async () => {
    const real = await realTab({ mode: 'ro_cached' });
    engine = createTabEngine(real.rt, demoGraph(), { sha: demoMetaSha(), page: createPageEngine(demoGraph()) });
  });

  it('a company question opens with the paragraph of that company (the profile card it is answered with comes after)', async () => {
    const step = await door(engine, [ok([use('t1', 'company_profile', { id: 'c:ZZ030397' })], 'tool_use', 300, 's1')]).explore({ text: 'Tell me everything about Harrow Wood Labs Ltd' });
    expect(step.summary).toMatch(/^Harrow Wood Labs Ltd is a company, filed as active, incorporated in 1990, in the accommodation and food sector\. It has 1 direct holder, 2 sister companies and 1 officer\. Above it, the chain ends at Nadia Y\., 3 links up/);
    expect(step.view?.blocks.length).toBeGreaterThan(0);
  });

  it('"show me everything": the paragraph is the graph\'s, and the model\'s words, if any, stay in the card after it', async () => {
    const step = await door(engine, [ok([use('t1', 'dataset_stats', {})], 'tool_use', 300, 's1'), ok([text('The graph holds 488 companies.')], 'end_turn', 400, 's2')]).explore({ text: 'show me everything' });
    expect(step.summary).toMatch(/^This data holds 488 companies, 243 people and 69 entities; 491 ownership links and 218 officer links join them\./);
    expect(step.ui.components[0]).toMatchObject({ kind: 'answer', text: 'The graph holds 488 companies.' });
  });

  it('no paragraph where nothing was read about the data (a greeting)', async () => {
    const step = await door(engine, [ok([text('Hello.')], 'end_turn', 100, 's1')]).explore({ text: 'hello' });
    expect(step.summary).toBeUndefined();
  });
});

describe('a live answer on an uploaded file (samples/second-demo.rl)', () => {
  it('opens with the paragraph of the file\'s own data, each count equal to the Relate CLI on that file', async () => {
    const second = await openSecondDemo();
    const st = second.rt.state();
    if (st.s !== 'ready') throw new Error('the runtime is not ready');
    const { nodes, edges } = await readTabProjection(second.rt, st.store);
    const graph: GraphData = { nodes, edges, layout: {} };
    const engine = createTabEngine(second.rt, graph, { sha: second.sha, page: createPageEngine(graph) });
    const step = await door(engine, [ok([use('t1', 'dataset_stats', {})], 'tool_use', 300, 's1'), ok([text('Those are the counts.')], 'end_turn', 400, 's2')]).explore({ text: 'show me everything' });
    const [companies, people, entities] = ['Company', 'Person', 'Entity'].map((l) => rl(SECOND_RL, `MATCH (n:${l}) RETURN count(n) AS n`));
    const control = rl(SECOND_RL, 'MATCH ()-[r:CONTROLS]->() RETURN count(r) AS n'), officers = rl(SECOND_RL, 'MATCH ()-[r:OFFICER_OF]->() RETURN count(r) AS n');
    expect(step.summary).toMatch(new RegExp(`^This data holds ${companies} companies, ${people} people and ${entities} entities; ${control} ownership links and ${officers} officer links join them\\.`));
    expect(step.summary).not.toMatch(/Brindle|Lark Labs|Zorvex/);   // nothing of the demo
  });
});
