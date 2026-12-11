// OWNER-987 (owner #986/#987): the side panel (Ask and Trace) has ONE default width, about a quarter of the window. It replaced the draggable divider (#586, D-49) and the equal halves the report view
// started at. The grid's second column is --panel-w. Since OWNER-1025 (owner #1025) the reader may drag the panel's edge (PanelEdge.tsx), which writes --panel-w on the page itself; the CSS default stays
// this one, and none of the old divider's rules or the report view's own width come back. The real measured widths are in e2e/owner-987.spec.mjs and e2e/owner-1025.spec.mjs.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { WEB } from '../../testing/contracts';

const exploreDir = join(WEB, 'src/pages/explore');
const css = readFileSync(join(exploreDir, 'explore.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const tsx = readFileSync(join(exploreDir, 'Explore.tsx'), 'utf8');

describe('the Explore panel defaults to one fixed width', () => {
  it('the second column is a quarter of the window, never under 21rem (336 px) and never over 32rem (512 px)', () => {
    expect(css).toMatch(/\.explore\s*\{[^}]*--panel-w:\s*clamp\(21rem,\s*25vw,\s*32rem\)/);
    expect(css).toMatch(/\.explore\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s+var\(--panel-w\)/);
  });

  it('the old divider is still gone: no explore-split rules, no per-page width variable, no report-view width of its own; the new edge has its own file and never sets a width in CSS', () => {
    expect(css).not.toMatch(/explore-split/);
    expect(css).not.toMatch(/data-resizing/);
    expect(css).not.toMatch(/--explore-panel-w/);
    expect(css).not.toMatch(/--panel-(min|max)/);
    expect(css).not.toMatch(/data-report-view[^{]*\{[^}]*(--panel-w|grid-template-columns)/);
    const edge = readFileSync(join(exploreDir, 'panelEdge.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(edge).not.toMatch(/--panel-w|grid-template-columns/);
    expect(edge).toMatch(/cursor:\s*col-resize/);
  });

  it('keeps the stacked layout under 900 px and the phone sheet as they were', () => {
    expect(css).toMatch(/@media \(max-width: 900px\)\s*\{\s*\.explore\s*\{\s*grid-template-columns:\s*minmax\(0, 1fr\);/);
    expect(css).toContain('.explore[data-chat="closed"] { grid-template-columns: minmax(0, 1fr) 0; }');
    expect(css).toMatch(/@media \(max-width: 40rem\)\s*\{\s*\.explore\s*\{\s*display:\s*flex;/);
  });

  it('the page no longer mounts a divider or a width hook, and the divider code is gone', () => {
    expect(/useSplit|SplitHandle|split\.style|split\.resizing/.test(tsx)).toBe(false);
    expect(existsSync(join(exploreDir, 'split'))).toBe(false);
  });
});
