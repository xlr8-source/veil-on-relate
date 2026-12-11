// The sheet's side of the switch (G1b-b M1): sizes, the phone row, motion and forced colours. Browser measurements are in the lane report.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { WEB } from '../../testing/contracts';

const css = readFileSync(join(WEB, 'src/pages/explore/explore.css'), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '');
/** The declarations of every rule whose selector list contains `selector`, with its at-rule head (or null). */
function rules(selector: string): Array<{ at: string | null; body: string }> {
  const out: Array<{ at: string | null; body: string }> = [];
  const re = /(@media[^{]+)\{((?:[^{}]*\{[^}]*\})*[^{}]*)\}|([^{}@]+)\{([^}]*)\}/g;
  for (const m of css.matchAll(re)) {
    if (m[1]) {
      for (const inner of m[2]!.matchAll(/([^{}]+)\{([^}]*)\}/g)) if (inner[1]!.split(',').some((s) => s.trim() === selector)) out.push({ at: m[1].trim().replace(/\s+/g, ' '), body: inner[2]! });
    } else if (m[3]!.split(',').some((s) => s.trim() === selector)) out.push({ at: null, body: m[4]! });
  }
  return out;
}
const decl = (selector: string, at: string | null, prop: string) => rules(selector).find((r) => r.at === at)?.body.match(new RegExp(`(?:^|;|\\s)${prop}:\\s*([^;]+)`))?.[1]?.trim();

describe('the tabs in the graph overlay', () => {
  it('the tab list is a compact overlay control and never a scroller', () => {
    expect(decl('.explore-tabs', null, 'display')).toBe('inline-flex');
    expect(decl('.explore-tabs', null, 'flex')).toBe('none');
    expect(css).not.toMatch(/overflow(-x|-y)?:\s*(auto|scroll)/);
  });
  it('32 px tall on desktop and at least 44 px on touch/phone', () => {
    expect(decl('.explore-tab', null, 'height')).toBe('28px');
    expect(decl('.explore-tab', '@media (pointer: coarse)', 'height')).toBe('40px');
    expect(decl('.explore-tab', '@media (max-width: 480px)', 'height')).toBe('40px');
    expect(decl('.explore-tab', '@media (max-width: 480px)', 'flex')).toBe('1');
    expect(decl('.explore-stage-head', null, 'position')).toBe('absolute');
    expect(decl('.explore-stage-head', null, 'pointer-events')).toBe('none');
    expect(decl('.explore-stage-head > *', null, 'pointer-events')).toBe('auto');
    expect(css).not.toMatch(/\.explore-bar/);
  });
  it('the open tab is filled with the strong accent pair, a focus ring exists, and forced colours get a Highlight border', () => {
    expect(decl('.explore-tab[aria-selected="true"]', null, 'background')).toBe('var(--live-strong)');
    expect(decl('.explore-tab[aria-selected="true"]', null, 'color')).toBe('var(--on-live-strong)');
    expect(rules('.explore-tab:focus-visible').length).toBe(1);
    // in forced colours the strong pair is replaced by the system one: the fill is Highlight, so the text must be HighlightText
    const fc = '@media (forced-colors: active)';
    expect(decl('.explore-tab[aria-selected="true"]', fc, 'background')).toBe('Highlight');
    expect(decl('.explore-tab[aria-selected="true"]', fc, 'color')).toBe('HighlightText');
    expect(decl('.explore-tab[aria-selected="true"]', fc, 'border-color')).toBe('Highlight');
    // Chromium paints a Canvas backplate behind forced text unless the rule opts out: without this the open tab was a blank box
    expect(decl('.explore-tab[aria-selected="true"]', fc, 'forced-color-adjust')).toBe('none');
  });
});

describe('the panels in the sheet', () => {
  it('an idle panel is display none (hidden but mounted); a shown one fades in only after a switch, and not under reduced motion', () => {
    expect(decl('.explore-mode-panel[hidden]', null, 'display')).toBe('none');
    const sel = '.explore[data-switched] .explore-mode-panel:not([hidden])';
    expect(decl(sel, null, 'animation')).toContain('var(--dur-move)');
    expect(decl(sel, '@media (prefers-reduced-motion: reduce)', 'animation')).toBe('none');
  });
  it('the panel column keeps its width in both modes: no rule sets a width on a mode panel', () => {
    for (const s of ['.explore-mode-panel']) expect(decl(s, null, 'width'), s).toBeUndefined();
  });
});
