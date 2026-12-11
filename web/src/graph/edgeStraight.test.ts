// Single links stay straight. Sigma fans links sharing an endpoint pair onto their own paths.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSigmaRenderer } from './sigmaRenderer';
import { FALLBACK_THEME } from './theme';
import { FakeSigma } from './testing/fakeSigma';
import { installRig, makeEl, pair, type Rig } from './testing/rig';
import type { Renderer } from './types';

vi.mock('sigma', async () => ({ default: (await import('./testing/fakeSigma')).FakeSigma }));
vi.mock('sigma/rendering', async () => {
  const base = (await import('./testing/fakeSigma')).fakeRendering();
  return { ...base, extremityArrow: (o: unknown) => ({ arrow: o }) };
});
vi.mock('./theme', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./theme')>();
  return { ...actual, readDocumentTheme: () => actual.FALLBACK_THEME, readDocumentMotion: () => actual.FALLBACK_MOTION };
});

let rig: Rig;
let r: Renderer | null = null;
beforeEach(() => { rig = installRig(); });
afterEach(() => { r?.destroy(); r = null; rig.restore(); vi.restoreAllMocks(); });

const open = (): FakeSigma => {
  r = createSigmaRenderer(makeEl() as unknown as HTMLElement, { reducedMotion: false });
  return rig.sigma();
};

describe('edge paths', () => {
  it('separate path programs handle single links and reciprocal or parallel links', () => {
    const s = open();
    const edges = (s.options['styles'] as { edges: Record<string, unknown> }).edges;
    expect(edges['path']).toBe('straight');
    expect(edges['parallelPath']).toBe('curved');
    expect(edges['parallelSpread']).toBeGreaterThan(0);
    const paths = (s.options['primitives'] as { edges: { paths: { line?: boolean; curved?: boolean }[] } }).edges.paths;
    expect(paths).toEqual([{ line: true }, { curved: true }]);
  });

  it('a graph edge has no per-edge opacity or curvature attributes', () => {
    open();
    const { nodes, edges } = pair();
    void r!.show({ nodes, edges, layout: {}, degrees: new Map(), layoutScale: 1, step: 'focus', focus: null, animate: true });
    rig.pump(2000, () => rig.frames.length === 0);
    const g = (r as unknown as { graph: { getEdgeAttributes(id: string): Record<string, unknown> } }).graph;
    const keys = Object.keys(g.getEdgeAttributes('r:1')).sort();
    expect(keys.filter((k) => /curv|bend|arc|path/i.test(k))).toEqual([]);
    expect(keys).not.toContain('opacity');
  });

  it('resting links are readable and arrowheads stay proportionate', () => {
    const s = open();
    const ext = (s.options['primitives'] as { edges: { extremities: { arrow: { lengthRatio: number; widthRatio: number } }[] } }).edges.extremities[0]!.arrow;
    expect(FALLBACK_THEME.linkWidth).toBeGreaterThanOrEqual(1.75);
    expect(ext.lengthRatio * FALLBACK_THEME.linkWidth).toBeLessThanOrEqual(8); // px long
    expect(ext.widthRatio * FALLBACK_THEME.linkWidth).toBeLessThanOrEqual(6); // px wide
  });

  it('controls are solid and officer links dashed, with the same styles named in the key', async () => {
    const s = open();
    const primitives = (s.options['primitives'] as { edges: { layers: unknown[] } }).edges;
    expect(primitives.layers).toEqual([{ plain: true }, { dashed: true }]);
    const { chip, edge } = await import('./testing/builders');
    const nodes = [chip('c:A'), chip('p:X')];
    const edges = [edge('r:1', 'p:X', 'c:A'), edge('o:1', 'p:X', 'c:A')];
    void r!.show({ nodes, edges, layout: {}, degrees: new Map(), layoutScale: 1, step: 'focus', focus: null, animate: true });
    rig.pump(2000, () => rig.frames.length === 0);
    const g = (r as unknown as { graph: { getEdgeAttributes(id: string): Record<string, unknown> } }).graph;
    expect(g.getEdgeAttributes('r:1')).toMatchObject({ solidColor: FALLBACK_THEME.link, dashColor: 'rgba(0,0,0,0)' });
    expect(g.getEdgeAttributes('o:1')).toMatchObject({ solidColor: 'rgba(0,0,0,0)', dashColor: FALLBACK_THEME.link });
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const key = readFileSync(join(__dirname, 'graph.css'), 'utf-8');
    expect(key).toMatch(/\.gc-key-swatch\s*\{[^}]*background:\s*var\(--link\)/);
    expect(key).toMatch(/\.gc-key-officer\s*\{[^}]*dashed/);
  });

});
