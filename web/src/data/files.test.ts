import { describe, expect, it } from 'vitest';
import { ContractError } from '../contracts/common';
import { CONTRACTS, readJson } from '../testing/contracts';
import { DataError, availableDatasets, defaultDataset, loadGraph, loadInsights, loadMeta, makeFiles } from './files';

const example = (n: string) => readJson(`${CONTRACTS}/examples/analytics/${n}`);
const at = (ds: string, file: string, value: unknown) => [`../../public/data/${ds}/${file}`, () => Promise.resolve(value)] as const;

function fake(parts: Record<string, (readonly [string, () => Promise<unknown>])[]>, counter = { n: 0 }) {
  const glob = (name: string) => Object.fromEntries((parts[name] ?? []).map(([k, f]) => [k, () => (counter.n++, f())]));
  return makeFiles({ meta: glob('meta'), graph: glob('graph'), insights: glob('insights'), facts: glob('facts'), runs: glob('runs') });
}

describe('the shipped files today', () => {
  it('the only available dataset is the invented demo', () => {
    expect(availableDatasets()).toContain('demo');
    expect(availableDatasets()).toEqual(['demo']);
    expect(defaultDataset()).toBe('demo');
  });
  it('loadMeta and loadGraph read the demo files', async () => {
    const meta = await loadMeta('demo');
    expect(meta.format).toBe('ubograph-web-graph/1');
    const graph = await loadGraph('demo');
    expect(graph.nodes.length).toBe(meta.counts['nodes']);
  });
  it('a dataset the build does not have is a rejection with the code no_dataset', async () => {
    await expect(loadMeta('uk' as never)).rejects.toMatchObject({ code: 'no_dataset' });
  });
});

describe('makeFiles', () => {
  it('lists only known dataset ids that have a meta.json', () => {
    const f = fake({ meta: [at('demo', 'meta.json', {}), at('uk', 'meta.json', {}), at('tiny', 'meta.json', {})] });
    expect(f.availableDatasets()).toEqual(['demo']);
    expect(f.defaultDataset()).toBe('demo');
    expect(fake({ meta: [at('demo', 'meta.json', {})] }).defaultDataset()).toBe('demo');
    expect(fake({}).defaultDataset()).toBe('demo');
  });
  it('fetches each file once per dataset (memoised)', async () => {
    const counter = { n: 0 };
    const f = fake({ meta: [at('demo', 'meta.json', { format: 'ubograph-web-graph/1' })], insights: [at('demo', 'insights.json', example('insights.json'))] }, counter);
    await Promise.all([f.loadMeta('demo'), f.loadMeta('demo'), f.loadInsights('demo'), f.loadInsights('demo')]);
    expect(counter.n).toBe(2);
  });
  it('parses what it loads and throws ContractError on a bad file', async () => {
    const bad = { ...(example('facts.json') as object), extra: 1 };
    const f = fake({ meta: [at('demo', 'meta.json', {})], facts: [at('demo', 'facts.json', bad)], insights: [at('demo', 'insights.json', example('insights.json'))] });
    await expect(f.loadFacts('demo')).rejects.toBeInstanceOf(ContractError);
    expect((await f.loadInsights('demo')).format).toBe('ubograph-insights/1');
  });
  it('a missing dataset is no_dataset, a missing file inside a dataset is load_failed', async () => {
    const f = fake({ meta: [at('demo', 'meta.json', {})] });
    await expect(f.loadInsights('uk' as never)).rejects.toMatchObject({ code: 'no_dataset' });
    await expect(f.loadRuns('demo')).rejects.toMatchObject({ code: 'load_failed' });
  });
  it('a failed load is not remembered, so Retry can work', async () => {
    let fail = true;
    const f = fake({ meta: [at('demo', 'meta.json', {})], runs: [['../../public/data/demo/runs.json', () => (fail ? Promise.reject(new Error('net')) : Promise.resolve(example('runs.json')))]] });
    await expect(f.loadRuns('demo')).rejects.toMatchObject({ code: 'load_failed' });
    fail = false;
    expect((await f.loadRuns('demo')).format).toBe('ubograph-relate-runs/1');
  });
});
