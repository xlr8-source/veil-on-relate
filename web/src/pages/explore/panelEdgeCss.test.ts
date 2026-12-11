// OWNER-1025 (owner #1025): the look of the panel's edge and of the unsaved bar, pinned in their stylesheets (the fake DOM has no layout; e2e/owner-1025.spec.mjs measures the real thing).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { WEB } from '../../testing/contracts';

const read = (rel: string) => readFileSync(join(WEB, 'src', rel), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const edge = read('pages/explore/panelEdge.css');
const bar = read('savecase/unsavedBar.css');

describe('the panel edge', () => {
  it('turns the cursor into col-resize over a thin zone, and the zone cannot scroll or pan the page', () => {
    expect(edge).toMatch(/\.explore-edge\s*\{[^}]*cursor:\s*col-resize/);
    expect(edge).toMatch(/\.explore-edge\s*\{[^}]*touch-action:\s*none/);
    expect(edge).toMatch(/\.explore-edge\s*\{[^}]*width:\s*14px/);
  });

  it('draws a 2 px accent line only on hover, keyboard focus and while dragging; it is invisible otherwise', () => {
    expect(edge).toMatch(/\.explore-edge::after\s*\{[^}]*width:\s*2px[^}]*opacity:\s*0/);
    expect(edge).toMatch(/\.explore-edge:hover::after,\s*\.explore-edge:focus-visible::after,\s*\.explore\[data-resizing\] \.explore-edge::after\s*\{\s*opacity:\s*1;/);
    expect(edge).toMatch(/background:\s*var\(--live-strong\)/);
  });

  it('draws no icon, grip or pill, and its fade is under 220 ms and stops for reduced motion', () => {
    expect(edge).not.toMatch(/content:\s*["'][^"']/);
    expect(edge).toMatch(/transition:\s*opacity var\(--dur-fast\)/);
    expect(edge).toMatch(/prefers-reduced-motion: reduce\)\s*\{\s*\.explore-edge::after\s*\{\s*transition:\s*none/);
  });

  it('exists only above the stacked layout: it positions the panel there and nowhere else, so the phone sheet is untouched', () => {
    expect(edge).toMatch(/@media \(min-width: 901px\)\s*\{\s*\.explore-chat\s*\{\s*position:\s*relative;\s*\}\s*\}/);
  });

  it('keeps the resize cursor and stops text selection on the page while a drag runs', () => {
    expect(edge).toMatch(/\.explore\[data-resizing\]\s*\{[^}]*cursor:\s*col-resize[^}]*user-select:\s*none/);
  });
});

describe('the unsaved bar', () => {
  it('Restore is the one filled button; the others are quiet, and every control is at least 32 px (44 on touch)', () => {
    expect(bar).toMatch(/\.explore-unsaved-btn\[data-primary\]\s*\{[^}]*background:\s*var\(--live-strong\)/);
    expect(bar).toMatch(/\.explore-unsaved-btn\s*\{[^}]*min-height:\s*32px/);
    expect(bar).toMatch(/\(pointer: coarse\)[^{]*\{\s*\.explore-unsaved-btn\s*\{\s*min-height:\s*44px/);
  });
  it('has a visible keyboard focus and no motion for reduced motion', () => {
    expect(bar).toMatch(/\.explore-unsaved-btn:focus-visible\s*\{\s*outline:/);
    expect(bar).toMatch(/prefers-reduced-motion: reduce\)\s*\{\s*\.explore-unsaved-btn\s*\{\s*transition:\s*none/);
  });
});
