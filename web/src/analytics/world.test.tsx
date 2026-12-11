import { h } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ContractError } from '../contracts/common';
import { DataError, makeFiles } from '../data/files';
import { FakeElement, installDom, mount, tick } from '../genui/testdom';
import * as logic from '../graph/logic';
import { FACTS, GRAPH, RUNS } from './testing/testWorld';
import type { Facts, Runs } from './types';

const mocks = vi.hoisted(() => ({ graph: vi.fn(), facts: vi.fn(), runs: vi.fn() }));
vi.mock('../data/files', async (orig) => ({ ...(await orig<typeof import('../data/files')>()), loadGraph: mocks.graph, loadFacts: mocks.facts, loadRuns: mocks.runs }));
vi.mock('../graph/logic', async (orig) => {
  const m = await orig<typeof import('../graph/logic')>();
  return { ...m, indexGraph: vi.fn(m.indexGraph) };
});

const { companyIdOf, isNotInBuild, loadWorld, makeWorld, measurePage, useWorld, forgetWorlds } = await import('./world');
const indexGraph = vi.mocked(logic.indexGraph);

beforeEach(() => {
  forgetWorlds();
  indexGraph.mockClear();
  mocks.graph.mockReset().mockResolvedValue(GRAPH);
  mocks.facts.mockReset().mockResolvedValue(FACTS);
  mocks.runs.mockReset().mockResolvedValue(RUNS);
});

describe('companyIdOf', () => {
  it('2 to 10 letters and digits, any case, becomes c: and the upper-case number', () => {
    expect(companyIdOf('zz100001')).toBe('c:ZZ100001');
    expect(companyIdOf('SC123456')).toBe('c:SC123456');
    expect(companyIdOf('AB')).toBe('c:AB');
    expect(companyIdOf('A1234567890'.slice(0, 10))).toBe('c:A123456789');
  });
  it('anything else is null: too short, too long, a space, a prefix, a symbol, an id with a colon, empty', () => {
    for (const bad of ['', 'A', 'A12345678901', 'ZZ 1', 'c:ZZ1', 'ZZ-1', 'ZZ1/', ' ZZ100001', 'ZZ1\n', 'Ééé']) expect(companyIdOf(bad), JSON.stringify(bad)).toBeNull();
  });
});

describe('loadWorld', () => {
  it('holds the graph, the facts and the runs, with the graph indexed', async () => {
    const w = await loadWorld('demo');
    expect(w.graph).toBe(GRAPH);
    expect(w.facts).toBe(FACTS);
    expect(w.runs).toBe(RUNS);
    expect(w.dataset).toEqual(FACTS.dataset);
    expect(w.index.nodes.size).toBe(GRAPH.nodes.length);
  });
  it('is memoised: one load and one indexGraph for a dataset, however many times it is asked', async () => {
    const [a, b] = await Promise.all([loadWorld('demo'), loadWorld('demo')]);
    const c = await loadWorld('demo');
    expect(a).toBe(b);
    expect(a).toBe(c);
    expect(indexGraph).toHaveBeenCalledTimes(1);
    expect(mocks.graph).toHaveBeenCalledTimes(1);
  });
  it('a missing runs file is a world with runs null (every run then reads not built)', async () => {
    mocks.runs.mockRejectedValue(new DataError('load_failed', 'runs.json is not in this build.'));
    expect((await loadWorld('demo')).runs).toBeNull();
  });
  it('S4: a runs file that is in the build but did not load is an error, never "not built"', async () => {
    mocks.runs.mockRejectedValue(new DataError('load_failed', 'demo/runs.json did not load: Failed to fetch'));
    await expect(loadWorld('demo')).rejects.toMatchObject({ code: 'load_failed' });
    forgetWorlds();
    mocks.runs.mockResolvedValue(RUNS); // and Retry then loads it
    expect((await loadWorld('demo')).runs).toBe(RUNS);
  });
  it('S4: the two failures of data/files.ts are told apart by the real loader, so a changed message turns this red', async () => {
    const meta = { '../../public/data/demo/meta.json': async () => ({}) };
    const absent = makeFiles({ meta, graph: {}, insights: {}, facts: {}, runs: {} });
    const missing = await absent.loadRuns('demo').catch((e: unknown) => e);
    expect(isNotInBuild(missing)).toBe(true);
    const broken = makeFiles({ meta, graph: {}, insights: {}, facts: {}, runs: { '../../public/data/demo/runs.json': () => Promise.reject(new Error('Failed to fetch')) } });
    const failed = await broken.loadRuns('demo').catch((e: unknown) => e);
    expect(failed).toMatchObject({ code: 'load_failed' });
    expect(isNotInBuild(failed)).toBe(false);
    expect(isNotInBuild(new Error('runs.json is not in this build.'))).toBe(false);
    expect(isNotInBuild(new DataError('no_dataset', 'No other dataset is in this build.'))).toBe(false);
  });
  it('a runs file from another snapshot is refused, not shown', async () => {
    mocks.runs.mockResolvedValue({ ...RUNS, dataset: { ...RUNS.dataset, manifest_sha256: 'f'.repeat(64) } });
    await expect(loadWorld('demo')).rejects.toBeInstanceOf(ContractError);
  });
  it('facts for another dataset than the one asked are refused', async () => {
    mocks.facts.mockResolvedValue({ ...FACTS, dataset: { ...FACTS.dataset, id: 'other' as never } });
    await expect(loadWorld('demo')).rejects.toBeInstanceOf(ContractError);
  });
  it('a failed load is forgotten so a retry loads again, and the error keeps its code', async () => {
    mocks.graph.mockRejectedValueOnce(new DataError('no_dataset', 'x'));
    await expect(loadWorld('demo')).rejects.toMatchObject({ code: 'no_dataset' });
    const w = await loadWorld('demo');
    expect(w.graph).toBe(GRAPH);
    expect(mocks.graph).toHaveBeenCalledTimes(2);
  });
});

describe('makeWorld', () => {
  it('indexes the graph once and keeps the dataset of the facts', () => {
    const w = makeWorld({ graph: GRAPH, facts: FACTS, runs: null });
    expect(w.runs).toBeNull();
    expect(w.dataset).toBe(FACTS.dataset);
    expect(indexGraph).toHaveBeenCalledTimes(1);
  });
});

describe('measurePage', () => {
  it('times a load with the page clock, labels it, and says the page measured it', async () => {
    const [v, m] = await measurePage('data load', new Promise<number>((r) => setTimeout(() => r(7), 15)));
    expect(v).toBe(7);
    expect(m).toMatchObject({ label: 'data load', unit: 'ms', measured_by: 'page' });
    expect(m.value).toBeGreaterThanOrEqual(10);
    expect(Number.isFinite(m.value)).toBe(true);
    expect(Math.round(m.value * 10) / 10).toBe(m.value);
  });
  it('a failed load stays a failure', async () => {
    await expect(measurePage('x', Promise.reject(new Error('no')))).rejects.toThrow('no');
  });
});

describe('useWorld', () => {
  let undo = () => {};
  afterEach(() => undo());
  const text = (e: FakeElement): string => e.textContent;
  function Probe({ ds, attempt }: { ds: 'demo'; attempt?: number }) {
    const s = useWorld(ds, attempt);
    return h('p', null, s.state === 'ready' ? `ready ${s.world.dataset.id}` : s.state === 'error' ? `error ${s.code}` : 'loading');
  }
  async function settle() { await act(async () => { await tick(10); }); }

  it('loading, then ready', async () => {
    undo = installDom();
    let release: (g: typeof GRAPH) => void = () => {};
    mocks.graph.mockReturnValue(new Promise((r) => { release = r; }));
    const root = await mount(h(Probe as never, { ds: 'demo' } as never));
    expect(text(root)).toBe('loading');
    release(GRAPH);
    await settle();
    expect(text(root)).toBe('ready demo');
  });
  it('maps each failure to a code: no_dataset, load_failed, bad_file', async () => {
    undo = installDom();
    mocks.graph.mockRejectedValue(new DataError('no_dataset', 'x'));
    expect(text(await (async () => { const r = await mount(h(Probe as never, { ds: 'demo' } as never)); await settle(); return r; })())).toBe('error no_dataset');
    forgetWorlds();
    mocks.graph.mockRejectedValue(new DataError('load_failed', 'x'));
    expect(text(await (async () => { const r = await mount(h(Probe as never, { ds: 'demo' } as never)); await settle(); return r; })())).toBe('error load_failed');
    forgetWorlds();
    mocks.graph.mockResolvedValue(GRAPH);
    mocks.facts.mockRejectedValue(new ContractError('facts', 'bad'));
    expect(text(await (async () => { const r = await mount(h(Probe as never, { ds: 'demo' } as never)); await settle(); return r; })())).toBe('error bad_file');
  });
  it('S4: a runs file that did not load shows the load_failed error state, a runs file not in the build shows a ready world', async () => {
    undo = installDom();
    mocks.runs.mockRejectedValue(new DataError('load_failed', 'demo/runs.json did not load: Failed to fetch'));
    expect(text(await (async () => { const r = await mount(h(Probe as never, { ds: 'demo' } as never)); await settle(); return r; })())).toBe('error load_failed');
    forgetWorlds();
    mocks.runs.mockRejectedValue(new DataError('load_failed', 'demo/runs.json is not in this build.'));
    expect(text(await (async () => { const r = await mount(h(Probe as never, { ds: 'demo' } as never)); await settle(); return r; })())).toBe('ready demo');
  });
});
