// The drag tests drive force-graph through forceGraphLayout.testutil.ts. This file holds that helper to the library itself: it reads the
// installed force-graph source and fails when an engine default or a drag step the helper copies is not there any more.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { libraryEngine } from './forceGraphEngine';
import { LIBRARY, libraryLayout, type LayoutNode } from './forceGraphLayout.testutil';

const require = createRequire(import.meta.url);
const pkgDir = require.resolve('force-graph').replace(/dist[\\/]force-graph\.mjs$/, '');
const src = readFileSync(`${pkgDir}dist/force-graph.mjs`, 'utf-8');
const flat = src.replace(/\s+/g, ' ');

describe('force-graph as the drag tests drive it', () => {
  it('is the version the helper was written against', () => {
    expect(JSON.parse(readFileSync(`${pkgDir}package.json`, 'utf-8')).version).toBe('1.52.1');
  });
  it('builds its engine from a link, a charge and a centre force, with the decays the helper uses', () => {
    expect(flat).toContain("forceSimulation().force('link', forceLink()).force('charge', forceManyBody()).force('center', forceCenter())");
    expect(flat).toMatch(new RegExp(`d3AlphaDecay: \\{ default: ${LIBRARY.alphaDecay},`));
    expect(flat).toMatch(new RegExp(`d3VelocityDecay: \\{ default: ${LIBRARY.velocityDecay},`));
  });
  it('drags by pinning the node to the pointer at alpha target 0.3 and lets go by unpinning it at alpha target 0', () => {
    expect(flat).toContain('obj.fx = obj.x; obj.fy = obj.y;');
    expect(flat).toContain("['x', 'y'].forEach(c => obj[`f${c}`] = obj[c] = initPos[c] + (dragPos[c] - initPos[c]) / k);");
    expect(flat).toContain(`state.forceGraph.d3AlphaTarget(${LIBRARY.dragAlphaTarget})`);
    expect(flat).toContain('obj.fx = undefined;');
    expect(flat).toContain('state.forceGraph.d3AlphaTarget(0)');
  });
  it('ticks its engine once per drawn frame', () => {
    expect(flat).toContain('state.forceLayout.tick(); // Tick it');
  });
});

describe('Explore\'s engine (forceGraphEngine.ts, on d3-force) is force-graph\'s in two dimensions', () => {
  it('moves a graph exactly as force-graph\'s own engine (d3-force-3d): a settle from alpha 1, a drag of a hub, and the glide after release', () => {
    // a small world: a hub with 12 leaves, a chain off it, and a loose pair, at seeded places
    const ids = Array.from({ length: 20 }, (_, i) => `n${i}`);
    const links = [...ids.slice(1, 13).map((id) => ({ source: 'n0', target: id })), { source: 'n12', target: 'n13' }, { source: 'n13', target: 'n14' },
      { source: 'n14', target: 'n15' }, { source: 'n16', target: 'n17' }];
    const place = (i: number): LayoutNode => ({ id: ids[i]!, x: Math.cos(i * 2.4) * (20 + 9 * i), y: Math.sin(i * 2.4) * (20 + 9 * i) });
    const settings = (f: (name: string) => object | undefined) => {
      (f('link') as { distance(d: number): void }).distance(90);
      (f('charge') as { distanceMax(d: number): void }).distanceMax(180);
    };
    // force-graph's own engine, driven as force-graph does
    const theirs = ids.map((_, i) => place(i));
    const L = libraryLayout(theirs, links.map((l) => ({ ...l })), settings, false);
    // ours, built and driven the same way
    const ours = ids.map((_, i) => place(i));
    const sim = libraryEngine<LayoutNode & { index?: number }>();
    settings((name) => sim.force(name));
    sim.nodes(ours);
    (sim.force('link') as unknown as { id(f: (n: LayoutNode) => string | number): { links(l: unknown[]): void } }).id((n) => n.id).links(links.map((l) => ({ ...l })));
    sim.alpha(1);
    const step = (k: number, each: () => void = () => undefined) => { for (let i = 0; i < k; i++) { each(); L.frame(); sim.tick(); } };
    const gap = () => Math.max(...ours.map((n, i) => Math.hypot(n.x - theirs[i]!.x, n.y - theirs[i]!.y)));
    step(120);
    expect(gap()).toBeLessThan(1e-6);
    const [a, b] = [theirs[0]!, ours[0]!];
    const x0 = a.x;
    let t = 0;
    step(60, () => {
      t = Math.min(t + 1, 30);
      L.dragTo(a, x0 + (200 * t) / 30, a.y);
      b.fx = b.x = x0 + (200 * t) / 30; b.fy = b.y = a.y; sim.alphaTarget(LIBRARY.dragAlphaTarget);
    });
    expect(gap()).toBeLessThan(1e-6);
    L.release(a);
    b.fx = undefined; b.fy = undefined; sim.alphaTarget(0);
    step(300);
    expect(gap()).toBeLessThan(1e-6);
    expect(Math.hypot(ours[1]!.x - place(1).x, ours[1]!.y - place(1).y)).toBeGreaterThan(10); // and it did move
  });
});

