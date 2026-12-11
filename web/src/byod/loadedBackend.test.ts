// @vitest-environment node
// The backend a page reads while a file is open (17c): the file's store line and graph, the same door, and only the recorded demo examples in the chat.
import { describe, expect, it } from 'vitest';
import type { Backend, Health } from '../backend/types';
import { demoExamplesFor } from '../backend/fixture';
import healthDemo from '../fixtures/health_demo.json';
import { sameStore } from '../relate/engine';
import { fakeRuntime, tiny, withName, gz, fileOf, world } from './byod.testutil';
import { byodState, loadedBackend, openFile, resetByod } from './loaded';

const demoHealth: Health = { door: 'site', store: { sha: 'f'.repeat(64), counts: { Company: 3800 } }, agent: 'hosted', relate: '1.0.1' };
const base = (): Backend => ({
  health: async () => demoHealth, graph: async () => { throw new Error('the demo graph is not read'); },
  replays: async () => ({ items: ['recorded'] }) as never, subscribe: (fn: (h: Health) => void) => { fn(demoHealth); return () => undefined; },
} as unknown as Backend);

/** A projection with one node and the extra field a projection may carry. */
const oneNode = async () => ({ nodes: [{ id: 'c:1' }], edges: [], reads: [{ name: 'graph_nodes' }] }) as never;

async function loaded() {
  resetByod();
  const w = world();
  w.deps.project = oneNode;
  await openFile(fileOf(gz(withName('visitor'))), w.deps);
  return byodState().loaded!;
}

describe('loadedBackend', () => {
  it('health: the file store (sha and counts), the same door, and no live AI', async () => {
    const l = await loaded();
    const h = await loadedBackend(base(), l).health();
    expect(h.door).toBe('site');
    expect(h.agent).toBe('replay_only');
    expect(h.store.sha).toBe(l.descriptor.pack.raw_sha256);   // the page identity is the sha of the file bytes
    expect(h.store.counts).toMatchObject({ Company: tiny.counts.nodes.Company, Entity: tiny.counts.nodes.Entity, Person: tiny.counts.nodes.Person, CONTROLS: tiny.counts.rels.CONTROLS });
    expect(h.store.counts.Company).not.toBe(3800);
  });
  it('health counts are the counts of the OPENED store, not the descriptor (a .rl descriptor holds zeros)', async () => {
    resetByod();
    const w = world();
    w.counts = { nodes: { Company: 34, Entity: 5, Person: 6 }, rels: { CONTROLS: 30, MAYBE_SAME: 0, OFFICER_OF: 11 } };
    await openFile(fileOf(gz(withName('visitor'))), w.deps);
    const h = await loadedBackend(base(), byodState().loaded!).health();
    expect(h.store.counts).toMatchObject({ Company: 34, Entity: 5, Person: 6, CONTROLS: 30, OFFICER_OF: 11 });
  });
  it('page identity (R3-FIX-1203): a file whose Meta line claims the demo manifest sha is not the demo: Health names the file bytes, so the recorded demo examples are not attached', async () => {
    resetByod();
    const w = world();
    const claimed = withName('visitor').replace(tiny.manifestSha256, healthDemo.store.sha);
    expect(claimed).toContain(healthDemo.store.sha);
    await openFile(fileOf(gz(claimed)), w.deps);
    const h = await loadedBackend(base(), byodState().loaded!).health();
    expect(h.store.sha).not.toBe(healthDemo.store.sha);
    expect(h.store.sha).toBe(byodState().loaded!.descriptor.pack.raw_sha256);
    expect(demoExamplesFor(h)).toBeUndefined();
  });
  it('the runtime store is the same store as Health names, so Without AI runs on it', async () => {
    const l = await loaded();
    const h = await loadedBackend(base(), l).health();
    const s = l.runtime.state();
    expect(s.s).toBe('ready');
    if (s.s === 'ready') expect(sameStore(h, s.store, 'demo')).toBe(true);
  });
  it('graph: read from the file runtime, with no layout (the renderer places the nodes itself); the demo graph is never read', async () => {
    const l = await loaded();
    const g = await loadedBackend(base(), l).graph();
    expect(g).toEqual({ nodes: [{ id: 'c:1' }], edges: [], layout: {} });
  });
  it('graph: it is the graph read when the file was opened (the open is refused if that read fails), so the runtime is not asked again', async () => {
    resetByod();
    const w = world();
    w.deps.project = async () => { w.projected++; return oneNode(); };
    await openFile(fileOf(gz(withName('visitor'))), w.deps);
    expect(w.projected).toBe(1);
    const g = await loadedBackend(base(), byodState().loaded!).graph();
    expect(g).toEqual({ nodes: [{ id: 'c:1' }], edges: [], layout: {} });   // `reads` of the projection never reaches the page
    expect(w.projected).toBe(1);   // the runtime is not asked a second time
  });
  it('graph (R3-FIX2-1203, Codex P1-1): the published graph is given even while the file runtime is restarting, so a restart between publication and the page read cannot leave the previous graph under the file name', async () => {
    const l = await loaded();
    const restarting = { ...l, runtime: fakeRuntime('hang', [], 'x') };   // not ready: a worker that crashed or timed out and is respawning (off here, loading there: neither is ready)
    expect(restarting.runtime.state().s).not.toBe('ready');
    expect(await loadedBackend(base(), restarting).graph()).toEqual({ nodes: [{ id: 'c:1' }], edges: [], layout: {} });
  });
  it('everything else is the base door, and a pushed Health is the file one too', async () => {
    const l = await loaded();
    const b = loadedBackend(base(), l);
    expect(await b.replays()).toEqual({ items: ['recorded'] });
    const seen: Health[] = [];
    b.subscribe!((h) => seen.push(h));
    expect(seen[0]).toMatchObject({ agent: 'replay_only', store: { sha: l.descriptor.pack.raw_sha256 } });
  });

  // OWNER-1039: Ask runs live on the file (no safety reason for the recorded-examples freeze was found: git blame says 17c's freeze scope). A door that takes the visitor's own key has a door over the file.
  describe('a door that takes the visitor\'s own key (over)', () => {
    const withOver = (agent: Health['agent']): Backend & { overCalls: unknown[] } => {
      const calls: unknown[] = [];
      const b = base();
      return Object.assign(Object.create(b), {
        overCalls: calls,
        over(file: { store: Health['store']; graph: unknown }) {
          calls.push(file);
          return Object.assign(Object.create(b), { health: async () => ({ ...demoHealth, agent, store: file.store }), graph: async () => file.graph, keys: 'the-keys' });
        },
      });
    };
    it('the file is served by that door over the file\'s store line and graph: its Health says the live mode, not the replay one', async () => {
      const l = await loaded();
      const door = withOver('byok');
      const b = loadedBackend(door, l);
      expect(door.overCalls).toHaveLength(1);
      expect(door.overCalls[0]).toMatchObject({ store: { sha: l.descriptor.manifest_sha256 }, graph: l.graph });
      const h = await b.health();
      expect(h.agent).toBe('byok');
      expect(h.store.sha).toBe(l.descriptor.manifest_sha256);
      expect(h.store.counts.Company).toBe(tiny.counts.nodes.Company);
      expect((b as { keys?: unknown }).keys).toBe('the-keys');   // the key card is the same one
    });
    it('without the key the same door says replay_only, and the examples are not the demo\'s', async () => {
      const l = await loaded();
      const b = loadedBackend(withOver('replay_only'), l);
      expect((await b.health()).agent).toBe('replay_only');
      expect(demoExamplesFor(await b.health())).toBeUndefined();
    });
    it('the chips name no demo company: they are questions that fit any file', async () => {
      const l = await loaded();
      const t = await loadedBackend(withOver('byok'), l).tryAsking();
      expect(t.items.length).toBeGreaterThanOrEqual(3);
      for (const i of t.items) { expect(i.text, i.id).not.toMatch(/Brindle|Lark|Pine Health|Hollow Oak/); expect(i.show_chip).toBe(true); expect(i.route).toBe('agent'); }
    });
    it('a door that does not take the key (the hosted door) keeps the file on the recorded examples', async () => {
      const l = await loaded();
      expect((await loadedBackend(base(), l).health()).agent).toBe('replay_only');
    });
  });
});

