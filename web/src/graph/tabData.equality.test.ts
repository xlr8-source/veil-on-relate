// R1 S1 (R1-DESIGN sec 3, sec 7 "equality, not trust"): Explore's first picture is a snapshot exported from relate-demo.rl; once Relate is
// ready in the tab, its read of the same store must give the very same nodes and links, Person subtitles included, so the page can say the
// picture matches. Real relate-wasm engine in node, real tab runtime (fixed-text wall), demo pack.
import { beforeAll, describe, expect, it } from 'vitest';
import type { GraphData } from '../backend/types';
import { HELPER_TEXTS } from '../core/relate/exec';
import { demoGraph, realTab } from '../relate/tabEngine.testutil';
import { readTabProjection, sameGraph, type TabProjection } from './tabData';

describe('the tab projection equals the snapshot graph (real engine, demo pack)', () => {
  let snap: GraphData;
  let got: TabProjection;
  beforeAll(async () => {
    snap = demoGraph();
    const real = await realTab();
    const st = real.rt.state();
    if (st.s !== 'ready') throw new Error('not ready');
    got = await readTabProjection(real.rt, st.store);
  }, 60_000);

  const byId = <T extends { id: string }>(xs: T[]) => [...xs].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  it('nodes: id, label, text and sub, Person subtitles included', () => {
    const pick = (n: GraphData['nodes'][number]) => ({ id: n.id, label: n.label, text: n.text, sub: n.sub });
    expect(got.nodes).toHaveLength(snap.nodes.length);
    expect(byId(got.nodes).map(pick)).toEqual(byId(snap.nodes).map(pick));
    expect(snap.nodes.some((n) => n.label === 'Person' && typeof n.sub === 'string' && n.sub.includes('lives in'))).toBe(true);
  });
  it('links: every field of graph.json', () => {
    expect(byId(got.edges)).toEqual(byId(snap.edges));
  });
  it('sameGraph holds, so the snapshot object stays on screen', () => {
    expect(sameGraph(snap, got)).toBe(true);
  });
  it('reads name both queries with their text, engine ms and row count', () => {
    expect(got.reads.map((r) => r.name)).toEqual(['graph_nodes', 'graph_links']);
    expect(got.reads.map((r) => r.text)).toEqual([HELPER_TEXTS.graph_nodes, HELPER_TEXTS.graph_links]);
    expect(got.reads.map((r) => r.rows)).toEqual([snap.nodes.length, snap.edges.length]);
    for (const r of got.reads) expect(Number.isFinite(r.ms) && r.ms >= 0).toBe(true);
  });
});
