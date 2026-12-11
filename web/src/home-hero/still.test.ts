// The still: the same picture as one small SVG per box, for the first paint, forced colours and the page's hero=off seam.
import { describe, expect, it } from 'vitest';
import { FakeElement, installDom } from '../genui/testdom';
import { createTags } from './dom';
import { buildGraph } from './graph';
import { stillBackground, stillChain } from './still';
import { OWNER_TAG } from './strings';

const wide = buildGraph('wide');
const tall = buildGraph('tall');
const count = (s: string, re: RegExp) => (s.match(re) ?? []).length;

describe('the still background', () => {
  const svg = stillBackground(wide);
  it('is one svg for the whole network, in a handful of paths rather than a thousand elements', () => {
    expect(svg.startsWith('<svg')).toBe(true);
    expect(count(svg, /<(path|line|circle)\b/g)).toBeLessThan(8);
    expect(svg).toContain('viewBox="0 0 1366 620"');
    expect(svg).toContain('preserveAspectRatio="xMidYMid slice"');
  });
  it('holds every node but the owner and every edge but the chain edges', () => {
    const d = [...svg.matchAll(/ d="([^"]*)"/g)].map((m) => m[1]!).join(' ');
    expect(count(d, /a[\d.]+ [\d.]+ 0 1 0/g)).toBe((wide.n - 1) * 2);
    expect(count(d, /L/g)).toBe(wide.edges.length - 4);
  });
  it('is the same string every time and says nothing to a screen reader', () => {
    expect(stillBackground(buildGraph('wide'))).toBe(svg);
    expect(svg).toContain('aria-hidden="true"');
    expect(svg).not.toContain('<text');
  });
  it('the phone box is its own svg', () => {
    const t = stillBackground(tall);
    expect(t).toContain('viewBox="0 0 360 450"');
    expect(t).toContain('hh-svg-tall');
  });
});

describe('the still chain', () => {
  const svg = stillChain(wide);
  it('draws four edges, four rings, the capsule with its padlock, and the four tags and the owner tag as text (HERO-CHAIN c1)', () => {
    expect(count(svg, /class="hh-s-chain-edge/g)).toBe(4);
    expect(count(svg, /class="hh-s-ring/g)).toBe(4);
    expect(svg).toContain('hh-s-capsule');
    for (const t of ['Company A Ltd', 'the company', 'Holding B Ltd', 'owns Company A', 'Holding C Ltd', 'owns Holding B', 'Holding D Ltd', 'owns Holding C', 'Person A']) expect(svg).toContain(t);
    expect(count(svg, /class="hh-s-tag"/g)).toBe(4);
    expect(svg).not.toContain('name withheld'); // RV42: the tag reads "Person A" alone
  });
  it('shades the first edge from the lilac to the purple', () => {
    expect(svg).toContain('linearGradient');
    expect(svg).toMatch(/hh-s-chain-edge hh-s-first[^>]*stroke="url\(#/);
  });
  it('is the same picture as the live engine: each edge is one straight line between the chain nodes where the graph puts them, and the capsule sits on the owner (HERO-RIGID)', () => {
    for (const g of [wide, tall]) {
      const out = stillChain(g);
      const lines = [...out.matchAll(/<line class="hh-s-chain-edge[^"]*" x1="([\d.]+)" y1="([\d.]+)" x2="([\d.]+)" y2="([\d.]+)"/g)].map((m) => m.slice(1, 5).map(Number));
      expect(lines.length).toBe(4);
      lines.forEach(([x1, y1, x2, y2], k) => {
        expect(x1).toBeCloseTo(g.x[g.chain[k]!]!, 0);
        expect(y1).toBeCloseTo(g.y[g.chain[k]!]!, 0);
        expect(x2).toBeCloseTo(g.x[g.chain[k + 1]!]!, 0);
        expect(y2).toBeCloseTo(g.y[g.chain[k + 1]!]!, 0);
      });
      // rigid links: no curve and no path for a link, and no halo or glow round a ring (HERO-THREAD's thread and halos are gone)
      expect(out).not.toMatch(/<path class="hh-s-chain-edge/);
      expect(out).not.toMatch(/hh-s-halo|radialGradient/);
      const cap = /<rect class="hh-s-capsule" x="([\d.]+)" y="([\d.]+)"/.exec(out)!;
      expect(Number(cap[1]) + 24).toBeCloseTo(g.x[g.chain[4]!]!, 0);
      expect(Number(cap[2]) + 7).toBeCloseTo(g.y[g.chain[4]!]!, 0);
    }
  });
  it('draws no hint: the hint belongs to the live picture', () => {
    expect(svg).not.toContain('Drag a node');
  });
});

describe('the live owner tag reads the same as the still (RV42)', () => {
  for (const variant of ['wide', 'tall'] as const) {
    it(`${variant}: the tag made by createTags reads "Person A" alone, with no "name withheld"`, () => {
      const undo = installDom();
      try {
        const host = new FakeElement('div', null);
        const tags = createTags(host as unknown as HTMLElement, variant);
        const owner = tags.els.find((e) => e.className.split(/\s+/).includes('hh-owner'))!;
        const html = (owner as unknown as { innerHTML: string }).innerHTML;
        expect(html).not.toContain('name withheld');
        expect(/^<span>([\s\S]*?)<\/span>/.exec(html)![1]!.replace(/<[^>]+>/g, '')).toBe(OWNER_TAG);
      } finally {
        undo();
      }
    });
  }
});
