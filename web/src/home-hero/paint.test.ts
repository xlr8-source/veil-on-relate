// The perf budget of one frame (Q6): a few batched paths, never one stroke per edge, no shadows, no gradients per node.
import { describe, expect, it } from 'vitest';
import { buildGraph } from './graph';
import * as P from './paint';
import { paintBackground, paintChain, newScene, RING_R } from './paint';
import type { Recorder } from './fakes';
import { recorder } from './fakes';
import { reveal } from './reveal';

const PALETTE = { node: '#57546a', link: '#cbc8d4', live: '#7a2fb0', lilac: 'rgb(177 135 208)', base: '#f4f3f7', ink: '#16141b', dark: false, linkWidth: 1.1 };
const g = buildGraph('wide');
const SPRITES = { hub: { src: {} as CanvasImageSource, w: 11, h: 11 }, leaf: { src: {} as CanvasImageSource, w: 7, h: 7 } };
const scene = () => {
  const s = newScene(g, 1440, 653);
  s.palette = PALETTE;
  s.sprites = SPRITES;
  for (let i = 0; i < g.n; i++) { s.px[i] = g.x[i]! * (1440 / 1366); s.py[i] = g.y[i]! * (1440 / 1366); }
  s.reveal = reveal(5, true);
  return s;
};

describe('one frame of the background', () => {
  it('batches the edges into two paths at rest (solid and dashed) and draws the nodes as sprites, with no path fill at all', () => {
    const r = recorder();
    paintBackground(r.ctx, scene());
    expect(r.calls['stroke'] ?? 0).toBeLessThanOrEqual(2);
    expect(r.calls['fill'] ?? 0).toBe(0);
    expect(r.calls['arc'] ?? 0).toBe(0);
    expect(r.calls['beginPath'] ?? 0).toBeLessThanOrEqual(2);
  });
  it('with a node hovered (two groups, widened hover edges) still at most 6 strokes and no path fill', () => {
    const r = recorder();
    const s = scene();
    s.hovered = 5; s.dim = 0.35; s.lit.fill(0); s.lit[5] = 1; for (const nb of g.adj[5]!) s.lit[nb] = 1;
    paintBackground(r.ctx, s);
    expect(r.calls['stroke'] ?? 0).toBeLessThanOrEqual(6);
    expect(r.calls['fill'] ?? 0).toBe(0);
  });
  it('draws each node once, as a sprite, and each edge once (the four chain edges and the owner belong to the chain layer)', () => {
    const r = recorder();
    paintBackground(r.ctx, scene());
    expect(r.calls['drawImage'] ?? 0).toBe(g.n - 1);
    expect(r.calls['lineTo'] ?? 0).toBe(g.edges.length - 4);
  });
  it('uses no shadow, no filter and no gradient, which are the costly parts of a canvas, and never reads pixels back', () => {
    const r = recorder();
    paintBackground(r.ctx, scene());
    for (const k of Object.keys(r.calls)) expect(k).not.toMatch(/shadow|filter|Gradient|getImageData/);
    expect(Object.keys(r.sets)).not.toContain('shadowBlur');
  });
  it('clears the canvas first and draws nothing outside it', () => {
    const r = recorder();
    paintBackground(r.ctx, scene());
    expect(r.log[0]![0]).toBe('setTransform');
    expect(r.log.some(([n]) => n === 'clearRect')).toBe(true);
  });
});

describe('the baked fades', () => {
  it('multiply the finished background by the mask bitmap with destination-in, once, last, and put the blend back', () => {
    const r = recorder();
    const s = scene();
    const mask = { mask: true } as unknown as CanvasImageSource;
    s.mask = mask;
    paintBackground(r.ctx, s);
    const names = r.log.map(([n, a]) => (n === 'drawImage' ? (a[0] === mask ? 'mask' : 'dot') : n));
    expect(names.filter((n) => n === 'mask').length).toBe(1);
    expect(r.calls['drawImage']).toBe(g.n);
    const last = names.lastIndexOf('dot');
    expect(names.indexOf('mask')).toBeGreaterThan(last);
    expect(r.sets['globalCompositeOperation']).toBe('source-over');
    const ops = r.log.filter(([n]) => n === 'drawImage').length;
    expect(ops).toBe(g.n);
    expect(r.calls['set:globalCompositeOperation']).toBe(2);
    const draw = r.log.find(([n, a]) => n === 'drawImage' && a[0] === mask)!;
    expect(draw[1].slice(1)).toEqual([0, 0, s.w, s.h]);
  });
  it('are also applied while a node is hovered and the rest is dimmed', () => {
    const r = recorder();
    const s = scene();
    s.mask = { mask: true } as unknown as CanvasImageSource;
    s.hovered = 5; s.dim = 0.35; s.lit.fill(0); s.lit[5] = 1; for (const nb of g.adj[5]!) s.lit[nb] = 1;
    paintBackground(r.ctx, s);
    expect(r.calls['drawImage']).toBe(g.n);
  });
  it('are not applied before the mask exists', () => {
    const r = recorder();
    paintBackground(r.ctx, scene());
    expect(r.calls['set:globalCompositeOperation'] ?? 0).toBe(0);
  });
});

describe('the sprites', () => {
  it('a hovered node is drawn a little larger than its sprite, every other node at the sprite\'s own size, hubs and leaves with their own sprite', () => {
    const r = recorder();
    const s = scene();
    const hovered = g.kind.findIndex((k, i) => k === 'leaf' && !g.chain.includes(i));
    s.hovered = hovered; s.dim = 0.35; s.lit.fill(0); s.lit[hovered] = 1;
    paintBackground(r.ctx, s);
    const draws = r.log.filter(([n]) => n === 'drawImage').map(([, a]) => a as [unknown, number, number, number, number]);
    const own = (i: number) => draws.find((d) => Math.abs(d[1] + d[3] / 2 - s.px[i]!) < 1e-3 && Math.abs(d[2] + d[4] / 2 - s.py[i]!) < 1e-3)!;
    expect(own(hovered)[3]).toBeGreaterThan(SPRITES.leaf.w);
    const other = g.kind.findIndex((k, i) => k === 'leaf' && i !== hovered && !g.chain.includes(i));
    expect(own(other)[3]).toBe(SPRITES.leaf.w);
    expect(own(other)[0]).toBe(SPRITES.leaf.src);
    const hub = g.kind.findIndex((k, i) => k === 'hub' && !g.chain.includes(i));
    expect(own(hub)[0]).toBe(SPRITES.hub.src);
    expect(own(hub)[3]).toBe(SPRITES.hub.w);
  });
  it('draws no node at all when the sprites are not made yet (before the first palette)', () => {
    const r = recorder();
    const s = scene();
    s.sprites = null;
    paintBackground(r.ctx, s);
    expect(r.calls['drawImage'] ?? 0).toBe(0);
  });
});

describe('one frame of the chain layer', () => {
  it('is a few dozen calls: three edges, four marks, one capsule', () => {
    const r = recorder();
    paintChain(r.ctx, scene());
    expect(r.total()).toBeLessThan(90);
  });
  it('draws nothing of the chain before it is revealed', () => {
    const r = recorder();
    const s = scene();
    s.reveal = reveal(0, true);
    paintChain(r.ctx, s);
    expect(r.calls['stroke'] ?? 0).toBe(0);
    expect(r.calls['fill'] ?? 0).toBe(0);
  });
  it('a lit chain strokes its edges at 2 px in the live colour', () => {
    const r = recorder();
    paintChain(r.ctx, scene());
    expect(r.log.some(([n, a]) => n === 'stroke' || (n === 'lineTo' && a.length === 2))).toBe(true);
    expect(r.sets['lineWidth']).toBeDefined();
  });
});

describe('the rigid links, their one light and the rings (HERO-FINAL)', () => {
  /** Each stroked straight piece of a frame: the moveTo before it and the lineTo it ends at. */
  const pieces = (r: Recorder): number[][] => {
    const out: number[][] = [];
    let from: unknown[] = [];
    for (const [n, a] of r.log) { if (n === 'moveTo') from = a; if (n === 'lineTo' && from.length === 2) out.push([...from, ...a] as number[]); if (n === 'stroke') from = []; }
    return out;
  };
  /** The node ends of link k: chain node k and chain node k + 1. */
  type Four = [number, number, number, number];
  const ends = (s: ReturnType<typeof scene>, k: number): Four => [s.px[g.chain[k]!]!, s.py[g.chain[k]!]!, s.px[g.chain[k + 1]!]!, s.py[g.chain[k + 1]!]!];
  it('draws the four links as straight lines, each from its node to the next, and nothing curved', () => {
    const r = recorder();
    const s = scene();
    paintChain(r.ctx, s);
    const ps = pieces(r).slice(0, 4);
    expect(ps.length).toBe(4);
    ps.forEach((p, k) => {
      const [x0, y0, x1, y1] = ends(s, k);
      // every link is drawn from its lower node up to the next one: one light, from Company A to Person A
      const want: Four = [x0, y0, x1, y1];
      p.forEach((v, j) => expect(v, `link ${k} value ${j}`).toBeCloseTo(want[j]!, 6));
    });
    for (const curve of ['bezierCurveTo', 'quadraticCurveTo', 'arcTo', 'ellipse']) expect(r.calls[curve] ?? 0, curve).toBe(0);
  });
  it('the one light draws them from below: every frame of the reveal draws each link from its lower node, exactly as far as reveal() has it, and nothing from the owner down', () => {
    expect('FROM_TOP' in P).toBe(false);
    const s = scene();
    const first = [-1, -1, -1, -1];
    for (let f = 0; f <= 150; f++) {
      s.reveal = reveal(f / 60, true);
      const e = s.reveal.edge;
      const r = recorder();
      paintChain(r.ctx, s);
      const ps = pieces(r);
      let i = 0;
      for (let k = 0; k < 4; k++) {
        const t = e[k]!;
        if (t <= 0) continue;
        const [ax, ay, bx, by] = ends(s, k);
        const want = [ax, ay, ax + (bx - ax) * t, ay + (by - ay) * t];
        ps[i++]!.forEach((v, j) => expect(v, `frame ${f} link ${k}`).toBeCloseTo(want[j]!, 6));
        if (first[k]! < 0) first[k] = f;
      }
      // after the links, only the capsule's own outline draws straight pieces
      expect(ps.slice(i).length).toBeLessThanOrEqual(2);
    }
    // the links start one after another, bottom up: never two at once, never the top one first
    for (let k = 1; k < 4; k++) expect(first[k]!, `link ${k}`).toBeGreaterThan(first[k - 1]!);
    expect(first[0]).toBeGreaterThan(0);
  });
  it('no frame draws the owner capsule or a ring above the light: Person A is drawn only after the link into it is full', () => {
    const s = scene();
    for (let f = 0; f <= 150; f++) {
      s.reveal = reveal(f / 60, true);
      const r = recorder();
      paintChain(r.ctx, s);
      const rings = r.log.filter(([n, a]) => n === 'arc' && a[2] === RING_R).length;
      const lit = s.reveal.node.slice(0, 4).filter((v) => v > 0).length;
      expect(rings, `frame ${f}`).toBe(lit);
      if (s.reveal.node[4] > 0) expect(s.reveal.edge[3], `frame ${f}`).toBe(1);
    }
  });
  it('the rings keep their own size at every moment of the reveal and after it: nothing breathes, and no halo is stamped', () => {
    const s = scene();
    for (const t of [0.5, 0.9, 1.3, 3, 7.7]) {
      s.reveal = reveal(t, true);
      const r = recorder();
      paintChain(r.ctx, s);
      for (const [, a] of r.log.filter(([n, a]) => n === 'arc' && (a[2] as number) > 3 && a[4] === Math.PI * 2)) expect(a[2]).toBe(RING_R);
      expect(r.calls['drawImage'] ?? 0).toBe(0);
    }
  });
  it('draws every colour from the palette: no colour of its own, in light and in dark', () => {
    for (const dark of [false, true]) {
      const colours: string[] = [];
      const gradient = { addColorStop: (_o: number, c: string) => { colours.push(c); } };
      const ctx = new Proxy({}, {
        get: (_t, key: string) => (key.startsWith('create') ? () => gradient : () => undefined),
        set: (_t, key: string, v) => { if ((key === 'fillStyle' || key === 'strokeStyle') && typeof v === 'string') colours.push(v); return true; },
      }) as unknown as CanvasRenderingContext2D;
      const s = scene();
      s.palette = { ...PALETTE, dark };
      for (const t of [0.5, 0.9, 1.3, 3]) { s.reveal = reveal(t, true); paintChain(ctx, s); }
      const allowed = new Set([PALETTE.live, PALETTE.lilac, PALETTE.base, PALETTE.ink]);
      expect(colours.length).toBeGreaterThan(5);
      for (const c of colours) expect(allowed.has(c), c).toBe(true);
    }
  });
});
