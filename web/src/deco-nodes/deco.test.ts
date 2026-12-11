// The decorative field (RV39, RV40): the hero's faint background nodes and links on other surfaces. One engine, one seed per surface.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { contrast, DARK, LIGHT, parseHex } from '../graph/testing/contrast';
import { DASH, HUB_R, LEAF_FAR, LEAF_NEAR, LEAF_R } from '../home-hero/look';
import { readPalette } from '../home-hero/palette';
import { DECO_LEVELS, buildDeco, decoSvg } from './deco';
import { DECO_SURFACES } from './surfaces';

const HERE = dirname(fileURLToPath(import.meta.url));
const css = readFileSync(join(HERE, 'deco-nodes.css'), 'utf-8');
const src = (f: string) => readFileSync(join(HERE, f), 'utf-8');

describe('one field per seed', () => {
  it('the same seed draws the same field every time', () => {
    const a = decoSvg(buildDeco({ seed: 11, w: 600, h: 300 }));
    expect(decoSvg(buildDeco({ seed: 11, w: 600, h: 300 }))).toBe(a);
  });
  it('another seed draws another layout: other positions, not the first one moved', () => {
    const a = buildDeco({ seed: 11, w: 600, h: 300 });
    const b = buildDeco({ seed: 12, w: 600, h: 300 });
    expect(decoSvg(a)).not.toBe(decoSvg(b));
    const key = (f: typeof a) => new Set(Array.from(f.x, (x, i) => `${Math.round(x)},${Math.round(f.y[i]!)}`));
    const ka = key(a);
    const shared = [...key(b)].filter((k) => ka.has(k)).length;
    expect(shared).toBeLessThan(a.n * 0.05);
  });
  it('every surface has its own seed, so no two surfaces show the same picture', () => {
    const specs = Object.values(DECO_SURFACES);
    expect(specs.length).toBeGreaterThanOrEqual(4); // OWNER-963: the Trace form's bottom field (relate-bottom) is gone with the form
    expect(new Set(specs.map((s) => s.seed)).size).toBe(specs.length);
    const pics = specs.map((s) => decoSvg(buildDeco(s)));
    expect(new Set(pics).size).toBe(pics.length);
  });
});

describe('it is the hero look, by the hero numbers', () => {
  const f = buildDeco({ seed: 3, w: 900, h: 400 });
  it('holds hubs and leaves at the hero radii, and nothing else', () => {
    expect(f.n).toBeGreaterThan(40);
    for (const r of f.r) expect(r === HUB_R || r === LEAF_R).toBe(true);
  });
  it('a leaf sits at the hero distance from its hub', () => {
    for (const e of f.edges) {
      if (f.r[e.a] !== HUB_R || f.r[e.b] !== LEAF_R) continue;
      const d = Math.hypot(f.x[e.a]! - f.x[e.b]!, f.y[e.a]! - f.y[e.b]!);
      expect(d).toBeGreaterThanOrEqual(LEAF_NEAR - 0.01);
      expect(d).toBeLessThanOrEqual(LEAF_FAR + 0.01);
    }
  });
  it('a few edges are dashed with the hero dash; most are solid', () => {
    const big = buildDeco({ seed: 5, w: 1400, h: 700 });
    const dashed = big.edges.filter((e) => e.dashed).length;
    expect(dashed).toBeGreaterThan(0);
    expect(dashed).toBeLessThan(big.edges.length * 0.2);
    expect(decoSvg(big)).toContain(`stroke-dasharray="${DASH.join(' ')}"`);
  });
  it('the SVG carries no colour, no text and no motion: colours come from the tokens in the style sheet', () => {
    const s = decoSvg(f);
    expect(s).not.toMatch(/#[0-9a-f]{3,6}\b|rgb\(|fill=|stroke=/i);
    expect(s).not.toMatch(/<text|<animate|<set\b|<script|style=/);
    expect(s).toMatch(/^<svg [^>]*aria-hidden="true"[^>]*focusable="false"/);
    expect(s).toContain(`width="900" height="400"`);
  });
});

describe('strength: where the surface wants life, and how much each node differs', () => {
  it('with no life map and no variation every node and edge is at full strength (the hero)', () => {
    const f = buildDeco({ seed: 3, w: 600, h: 300 });
    for (const a of f.alpha) expect(a).toBe(DECO_LEVELS);
    for (const e of f.edges) expect(e.alpha).toBe(DECO_LEVELS);
  });
  it('a life map keeps nodes out of where it is zero and weakens them where it is low', () => {
    const life = (_fx: number, fy: number): number => (fy < 0.25 ? 1 : fy > 0.75 ? 0.5 : 0);
    const f = buildDeco({ seed: 3, w: 600, h: 800, life });
    expect(f.n).toBeGreaterThan(20);
    for (let i = 0; i < f.n; i++) {
      const fy = f.y[i]! / 800;
      expect(fy < 0.25 || fy > 0.75, `node at ${fy}`).toBe(true);
      if (fy > 0.75) expect(f.alpha[i]!).toBeLessThanOrEqual(DECO_LEVELS / 2);
    }
    // an edge is never stronger than the place of its weaker end gives (no variation here, so that is the node's own strength)
    for (const e of f.edges) expect(e.alpha).toBeLessThanOrEqual(Math.min(f.alpha[e.a]!, f.alpha[e.b]!));
  });
  it('variation gives nodes and edges different strengths, and does not move anything', () => {
    const flat = buildDeco({ seed: 9, w: 700, h: 400 });
    const varied = buildDeco({ seed: 9, w: 700, h: 400, vary: 0.7 });
    expect(Array.from(varied.x)).toEqual(Array.from(flat.x));
    expect(Array.from(varied.y)).toEqual(Array.from(flat.y));
    expect(new Set(varied.alpha).size).toBeGreaterThanOrEqual(3);
    expect(new Set(varied.edges.map((e) => e.alpha)).size).toBeGreaterThanOrEqual(3);
    expect(decoSvg(varied).match(/<g opacity=/g)!.length).toBeGreaterThanOrEqual(3);
  });
});

describe('it is decoration and it is still', () => {
  it('the layer takes no pointer, cannot be selected and clips what runs over its box', () => {
    const root = /\.deco-nodes\s*\{([^}]*)\}/.exec(css)![1]!;
    expect(root).toMatch(/pointer-events:\s*none/);
    expect(root).toMatch(/position:\s*absolute/);
    expect(root).toMatch(/overflow:\s*hidden/);
  });
  it('the layer lies behind the text of the parent (z-index -1 in the parent\'s own stacking context), never over it', () => {
    const root = /\.deco-nodes\s*\{([^}]*)\}/.exec(css)![1]!;
    expect(root).toMatch(/z-index:\s*-1\b/);
  });
  it('nothing in it moves: no animation, no transition, no keyframes, so reduced motion has nothing to stop', () => {
    expect(css).not.toMatch(/animation|transition|@keyframes/);
    for (const f of ['deco.ts', 'DecoNodes.tsx']) expect(src(f)).not.toMatch(/requestAnimationFrame|setInterval|setTimeout|useEffect|ResizeObserver/);
  });
  it('every surface uses the hero decoration tokens, on any page (HOME-DECO-FAINT: no Explore-only look)', () => {
    expect(css).toMatch(/\.dn-edge\s*\{[^}]*stroke:\s*var\(--deco-link\)[^}]*stroke-width:\s*var\(--deco-link-width\)/);
    expect(css).toMatch(/\.dn-node\s*\{[^}]*fill:\s*var\(--node\)/);
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b|rgb\(|hsl\(/i);
  });
  it('on a tinted surface the link is the node token at the share the hero link has over the page, light and dark; the default match holds in both themes', () => {
    const tokens = readFileSync(join(HERE, '../theme/tokens.css'), 'utf-8');
    const hex = (c: string): number[] => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
    const all = (name: string): string[] => [...tokens.matchAll(new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`, 'g'))].map((m) => m[1]!);
    const [nodeL, nodeD] = all('node');
    const [groundL, groundD] = all('ground');
    const [linkL, linkD] = all('deco-link');
    const plain = Number(/\.deco-nodes\[data-ground="tint"\] \.dn-edge \{ stroke: color-mix\(in srgb, var\(--node\) (\d+)%, transparent\)/.exec(css)![1]) / 100;
    const off = (node: string, ground: string, link: string, k: number): number => Math.max(...hex(node).map((n, i) => Math.abs(n * k + hex(ground)[i]! * (1 - k) - hex(link)[i]!)));
    // within 12 of 255 per channel of the hero's own link colour over the page ground
    expect(off(nodeL!, groundL!, linkL!, plain)).toBeLessThan(12);
    expect(off(nodeD!, groundD!, linkD!, plain)).toBeLessThan(12);
    expect(css).not.toMatch(/data-contrast|prefers-contrast/);
  });
  it.each([['light', LIGHT()], ['dark', DARK()]] as const)('%s keeps decorative links below the graph link floor', (theme, tokens) => {
    const { link, linkWidth } = readPalette((name) => tokens[name] ?? '', theme === 'dark');
    const ground = parseHex(tokens['--ground']!);
    expect(contrast(parseHex(link), ground)).toBeLessThan(3);
    expect(contrast(parseHex(tokens['--link']!), ground)).toBeGreaterThanOrEqual(3);
    expect(linkWidth).toBe(1.1);
    expect(linkWidth).toBeLessThan(parseFloat(tokens['--link-width']!));
    const still = src('../home-hero/home-hero.css');
    expect(still).toMatch(/\.hh-s-edge\s*\{[^}]*stroke:\s*var\(--deco-link\)[^}]*stroke-width:\s*var\(--deco-link-width\)/);
  });
  it('forced colours drop the decoration, so system colours never sit behind words', () => {
    expect(css).toMatch(/@media \(forced-colors: active\)\s*\{\s*\.deco-nodes\s*\{[^}]*display:\s*none/);
  });
  it('the numbers come from the hero look file; the engine files of the hero are not pulled in', () => {
    for (const f of ['deco.ts', 'DecoNodes.tsx', 'surfaces.ts']) {
      const specs = [...src(f).matchAll(/from\s*['"]([^'"]+)['"]/g)].map((m) => m[1]!);
      for (const s of specs) if (s.includes('home-hero')) expect(s, f).toMatch(/home-hero\/(look|rng)$/);
    }
  });
});
