// FX0: Explore on the demo world. The site and the local build wire the fixture door on the 5k demo world (web/public/data/demo), so
// #/explore draws it instead of the 6-company hand fixture. The door is still the fixture door: recorded runs only, Health replay_only,
// so no claim about AI or about Relate running changes. What the hand fixture assumed and the demo world does not hold (the owners
// recording) is pinned here as it is, never faked or re-recorded (.factory/reports/FX0.md). FX0c: the Landing placeholder asks about a
// demo-world company that answers (no AI needed). (OWNER-963: Trace's question form, and the companies it offered per question, are gone.)
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { h } from 'preact';
import { useEffect } from 'preact/hooks';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BackendContext } from '../app/context';
import { FakeElement, graphDouble, installDom } from '../genui/testdom';
import { indexGraph } from '../graph/logic';
import { defaultFocus } from '../graph/sizes';
import { createPageEngine } from '../relate/pageEngine';
import { REPO, WEB, readJson } from '../testing/contracts';
import { createFixtureBackend, demoExamplesFor } from './fixture';
import type { GraphData } from './types';

const DEMO = join(WEB, 'public', 'data', 'demo');
const MANIFEST = join(REPO, 'snapshots', 'demo', 'manifest.json');
const manifest = readJson(MANIFEST) as { counts: { nodes: Record<string, number>; rels: Record<string, number> } };
const manifestSha = createHash('sha256').update(readFileSync(MANIFEST)).digest('hex');
const shipped = readJson(join(DEMO, 'graph.json')) as GraphData;
const tally = (keys: string[]) => keys.reduce<Record<string, number>>((o, k) => ({ ...o, [k]: (o[k] ?? 0) + 1 }), {});

describe('the fixture door on the demo world (what main.tsx wires)', () => {
  const demo = createFixtureBackend({ dataset: 'demo' });

  it('health: still the fixture door with recorded runs only; the store is the demo world, by its fingerprint and its counts', async () => {
    const h = await demo.health();
    expect(h.door).toBe('fixture');
    expect(h.agent).toBe('replay_only');
    expect(h.relate).toBe('1.0.1');
    // one store: the snapshot manifest, the web graph's meta and the tab pack's descriptor all name it
    expect(h.store.sha).toBe(manifestSha);
    expect((readJson(join(DEMO, 'meta.json')) as { snapshot: { manifest_sha256: string } }).snapshot.manifest_sha256).toBe(manifestSha);
    expect((readJson(join(DEMO, 'tab-store.json')) as { manifest_sha256: string }).manifest_sha256).toBe(manifestSha);
    expect(h.store.counts).toEqual({ ...manifest.counts.nodes, ...manifest.counts.rels });
  });

  it('graph: the shipped demo graph (490 companies, 800 nodes), and it holds exactly the counts Health gives for what it draws', async () => {
    const [g, h] = await Promise.all([demo.graph(), demo.health()]);
    expect(g).toEqual(shipped);
    const labels = tally(g.nodes.map((n) => n.label));
    const types = tally(g.edges.map((e) => e.type));
    expect(labels['Company']).toBe(488);  // OWNER-998B: the 800-node cut (was 490)
    expect(g.nodes.length).toBe(800);
    for (const k of ['Company', 'Entity', 'Person']) expect(labels[k], k).toBe(h.store.counts[k]);
    for (const k of ['CONTROLS', 'OFFICER_OF']) expect(types[k], k).toBe(h.store.counts[k]);
  });

  it('every answer is a fresh copy: a caller that edits the graph or the health does not change the next one', async () => {
    const g = await demo.graph();
    g.nodes.length = 0;
    (await demo.health()).store.counts['Company'] = 0;
    expect((await demo.graph()).nodes.length).toBe(800);
    expect((await demo.health()).store.counts['Company']).toBe(488);  // OWNER-998B: the 800-node cut (was 490)
  });

  it('the default door is unchanged: no option is the 6-company hand fixture the unit tests are written on', async () => {
    const b = createFixtureBackend();
    expect((await b.health()).store.counts['Company']).toBe(6);
    expect((await b.graph()).nodes.filter((n) => n.label === 'Company')).toHaveLength(6);
  });

  it('the demo ownership recording uses the demo database and all of its graph references resolve', async () => {
    const ids = new Set([...shipped.nodes, ...shipped.edges].map((row) => row.id));
    const index = demoExamplesFor(await demo.health())!;
    expect(index.items.map((item) => item.id)).toEqual(['demo-owners-1', 'fixture-refused-1']);
    for (const item of index.items) {
      const run = await demo.replay(item.id);
      if (item.id === 'demo-owners-1') {
        expect(run.replay.store).toEqual({ snapshot_name: 'demo', manifest_sha256: (await demo.health()).store.sha });
        expect(run.ui.sync.highlight.nodes.length).toBeGreaterThan(1);
        expect(run.ui.sync.highlight.edges.length).toBeGreaterThan(0);
      }
      const refs = [
        ...run.ui.components.flatMap((c) => [...c.refs.nodes, ...c.refs.edges]),
        ...run.ui.sync.highlight.nodes, ...run.ui.sync.highlight.edges, ...(run.ui.sync.focus ? [run.ui.sync.focus] : []),
      ];
      expect(refs.filter((r) => !ids.has(r)), item.id).toEqual([]);
    }
    const names = new Set(shipped.nodes.map((n) => n.text));
    for (const name of ['Brindle Mill Foods Ltd', 'Hollow Oak Group Ltd', 'Tamarisk Holdings Limited']) expect(names.has(name), name).toBe(false);
  });

  it('the Landing placeholder asks about a demo-world company that answers Without AI: the company Explore opens on, and no recorded question', async () => {
    const { P } = await import('../pages/shared/strings');
    const m = /^Try: Who controls (.+)\?$/.exec(P.landing.askPlaceholderDemo);
    expect(m, P.landing.askPlaceholderDemo).not.toBeNull();
    const named = shipped.nodes.filter((n) => n.label === 'Company' && n.text === m![1]);
    expect(named).toHaveLength(1);
    const r = await createPageEngine(shipped).run('owners', { company: named[0]!.id, n: 8 });
    expect(r.ui.components[0]!.kind).toBe('table');
    // one story: the hint names the company Explore's first view centres (graph/sizes.ts defaultFocus, Orbit FX0 rule 1)
    expect(defaultFocus(indexGraph(shipped), shipped)).toBe(named[0]!.id);
    // typed into the Landing box it is no recorded question: the With AI chat on this build gives the "not one of the recorded runs"
    // notice (chat/examples.test.tsx); the fresh-clone check's Landing check types the first recorded question, which still plays
    const norm = (q: string) => q.trim().toLowerCase().replace(/\s+/g, ' ');
    const questions = (await demo.replays()).items.map((i) => norm(i.question));
    expect(questions).not.toContain(norm(P.landing.askPlaceholderDemo.slice('Try: '.length)));
  });
});

// ---- Explore on the demo world: the page draws what the door gives (the graph and the chat are doubles)
const seen = vi.hoisted(() => ({ graph: null as GraphData | null }));
vi.mock('../graph/GraphPanel', () => ({
  GraphPanel: (p: { data: GraphData | null; onView?: (v: unknown) => void }) => {
    seen.graph = p.data;
    useEffect(() => { p.onView?.(graphDouble()); }, []);
    return h('div', { 'data-testid': 'graph-panel' });
  },
}));
vi.mock('../chat', async (orig) => ({ ...(await orig<typeof import('../chat')>()), ChatPanel: () => h('div', { 'data-chat': 'panel' }) }));

describe('#/explore on the demo world', () => {
  let undo: (() => void) | null = null;
  let root: FakeElement | null = null;
  beforeEach(() => { vi.useFakeTimers(); undo = installDom(); seen.graph = null; });
  afterEach(async () => {
    if (root) await act(async () => { (await import('preact')).render(null, root as unknown as Element); });
    root = null;
    vi.useRealTimers();
    undo?.();
  });

  it('draws the 800-node demo graph and says its 490 companies and 491 control links in the facts box (not over the graph)', async () => {
    const backend = createFixtureBackend({ dataset: 'demo' });
    await backend.graph(); // the dataset file loads once; after it every answer is a copy, with no timer in the way
    const { Explore } = await import('../pages/explore/Explore');
    const { render } = await import('preact');
    root = new FakeElement('div', null);
    await act(async () => {
      render(h(BackendContext.Provider, { value: backend }, h(Explore, { speech: null })), root as unknown as Element);
      await vi.advanceTimersByTimeAsync(5);
    });
    await act(async () => { await vi.advanceTimersByTimeAsync(5); }); // the graph and Health land one tick after the first paint
    expect(seen.graph?.nodes.length).toBe(800);
    expect(root.byAttr('data-explore', 'store')).toHaveLength(0);   // OWNER-963: no store line over the graph any more
    expect([root.byAttr('data-facts', 'companies')[0]!.text, root.byAttr('data-facts', 'links')[0]!.text]).toEqual(['488', '491']);  // OWNER-998B: the 800-node cut (was 490 companies, 491 links)
  });
});
