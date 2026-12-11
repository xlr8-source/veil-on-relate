// Owner ruling A item 3 (ask #369): a small legend (Person / Company / Holding) in the graph controls, matching how the graph draws each kind.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { renderToString } from 'preact-render-to-string';
import { describe, expect, it } from 'vitest';
import { GraphControls } from './GraphControls';
import { KIND_LOOK, NODE_KINDS } from './kinds';
import { G } from './strings';
import { RING_MODE } from './visuals';
import type { GraphCounts, GraphView } from './types';

const view = { setSize() {}, zoomBy() {}, fit() {}, mode: 'webgl' } as unknown as GraphView;
const counts: GraphCounts = { loaded: { nodes: 9600, edges: 5980 }, shown: { nodes: 1000, edges: 975 }, step: '1k' };
const html = renderToString(<GraphControls view={view} counts={counts} reduced />);
const legend = /<ul class="gc-legend"[^>]*>([\s\S]*?)<\/ul>/.exec(html);
const items = [...(legend?.[1] ?? '').matchAll(/<li class="gc-legend-item" data-kind="(\w+)"[^>]*style="--gc-kind: ?var\((--[\w-]+)\);?"[^>]*>([\s\S]*?)<\/li>/g)];
const css = readFileSync(join(__dirname, 'legend.css'), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '');

/** Every non-test .tsx under src, as a path relative to src. */
const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? sources(join(dir, e.name)) : e.name.endsWith('.tsx') && !e.name.endsWith('.test.tsx') ? [join(dir, e.name)] : []));

describe('the legend in the graph controls', () => {
  it('the kind marks are drawn in one place: only graph/KindGlyph.tsx names the gc-glyph disc, ring or dot (no local copy in the legend, a card or a page)', () => {
    const src = join(__dirname, '..');
    const files = sources(src);
    expect(files.length).toBeGreaterThan(20); // the scan sees the tree, so an empty result is not a pass
    const named = files.filter((f) => /gc-glyph-(disc|ring|dot)/.test(readFileSync(f, 'utf-8'))).map((f) => relative(src, f).split('\\').join('/'));
    expect(named).toEqual(['graph/KindGlyph.tsx']);
  });

  it('sits inside the graph controls, as a named list of the three kinds in the legend order: Person, Company, Holding', () => {
    expect(legend, 'a legend list').not.toBeNull();
    const controls = /<div class="graph-controls"[\s\S]*<\/div>$/.exec(html)?.[0] ?? '';
    expect(controls).toContain('<ul class="gc-legend"');
    expect(legend![0]).toContain(`aria-label="${G.legendName}"`);
    expect(items.map((m) => m[1])).toEqual([...NODE_KINDS]);
    expect(items.map((m) => m[3]!.replace(/<svg[\s\S]*?<\/svg>/, '').replace(/<[^>]+>/g, '').trim())).toEqual(NODE_KINDS.map((k) => KIND_LOOK[k].word));
  });

  it('each glyph takes the colour token the graph draws that kind in, and the shape the node program draws (solid, ring, ring with a dot)', () => {
    for (const m of items) {
      const kind = m[1] as (typeof NODE_KINDS)[number];
      expect(m[2], kind).toBe(KIND_LOOK[kind].token);
      const svg = /<svg[^>]*aria-hidden="true"[^>]*>([\s\S]*?)<\/svg>/.exec(m[3]!)?.[1] ?? '';
      const circles = [...svg.matchAll(/<circle[^>]*class="([\w-]+)"/g)].map((c) => c[1]);
      // RING_MODE: 0 a solid disc, 1 a ring with an empty centre, 2 a ring with a centre dot
      const want = RING_MODE[kind] === 0 ? ['gc-glyph-disc'] : RING_MODE[kind] === 1 ? ['gc-glyph-ring'] : ['gc-glyph-ring', 'gc-glyph-dot'];
      expect(circles, kind).toEqual(want);
    }
  });

  it('legend.css draws the disc and the dot in the kind colour and the ring as a stroke of it round the stage colour, from tokens only', () => {
    const rule = (sel: string) => (new RegExp(`${sel.replace(/[.]/g, '\\.')}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? '').replace(/\s+/g, ' ');
    expect(rule('.gc-glyph-disc')).toContain('fill: var(--gc-kind);');
    expect(rule('.gc-glyph-dot')).toContain('fill: var(--gc-kind);');
    expect(rule('.gc-glyph-ring')).toContain('stroke: var(--gc-kind);');
    expect(rule('.gc-glyph-ring')).toContain('fill: var(--well);');
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(css).not.toMatch(/cubic-bezier|rgba?\(/);
  });

  it('on a desktop it fits the 44 px the controls stand in (the band under them is 44 px), at the end of the row; on a phone it is a row above the size bar', () => {
    const desk = css.slice(0, css.indexOf('@media (max-width: 40rem)'));
    const box = (/\.gc-legend\s*\{([^}]*)\}/.exec(desk)?.[1] ?? '').replace(/\s+/g, ' ');
    expect(box).toContain('order: 1;');
    expect(box).toMatch(/max-height: 44px;/);
    const phone = /@media \(max-width: 40rem\)\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? '';
    expect(phone).toMatch(/\.gc-legend\s*\{[^}]*order: 0;[^}]*flex-direction: row;/);
    // in the markup it comes before the size control, so in the phone's column (the controls dissolve into the panel) it sits above the bar
    expect(html.indexOf('<ul class="gc-legend"')).toBeLessThan(html.indexOf('class="gc-size"'));
  });
});
