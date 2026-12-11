// RV39: the "Your turn" panel carries the hero background nodes across its whole background.
import { h } from 'preact';
import { act } from 'preact/test-utils';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BackendContext, ThemeContext } from '../../app/context';
import { createFixtureBackend } from '../../backend/fixture';
import { FakeElement, installDom, mount, tick } from '../../genui/testdom';
import { DECO_LEVELS, buildDeco } from '../../deco-nodes/deco';
import { DECO_SURFACES } from '../../deco-nodes/surfaces';
import { WEB } from '../../testing/contracts';
import type { LandingProps } from './Landing';

vi.mock('../../home-hero', () => ({ HomeHero: () => h('div', { 'data-hero': 'stub' }) }));
const { Landing } = await import('./Landing');

const g = globalThis as Record<string, unknown>;
const saved = { io: g['IntersectionObserver'] };
let undo: (() => void) | null = null;
beforeEach(() => {
  undo = installDom();
  g['IntersectionObserver'] = class { observe() { /* never on screen */ } disconnect() { /* nothing held */ } };
});
afterEach(() => { undo?.(); undo = null; g['IntersectionObserver'] = saved.io; });

async function open(): Promise<FakeElement> {
  const root = await mount(h(BackendContext.Provider, { value: createFixtureBackend() }, h(ThemeContext.Provider, { value: 'light' }, h(Landing, {} as LandingProps))));
  await act(async () => { await tick(20); });
  await act(async () => { await tick(120); });
  return root;
}
const css = readFileSync(join(WEB, 'src/pages/landing/landing.css'), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '');
const one = (sel: string): string => {
  const m = new RegExp(`(?:^|\\})\\s*${sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`).exec(css);
  if (!m) throw new Error(`no rule ${sel}`);
  return m[1]!;
};
const picture = (el: FakeElement): string => String((el as unknown as { innerHTML?: string }).innerHTML ?? '');

describe('RV39a: the "Your turn" panel carries the hero background nodes across its whole background', () => {
  it('the panel holds two decorative layers, one per layout, the first things in the box, hidden from screen readers', async () => {
    const root = await open();
    const box = root.byClass('landing-pair-in')[0]!;
    const layers = box.byClass('deco-nodes');
    expect(layers.map((l) => l.getAttribute('data-deco'))).toEqual(['pair', 'pair-tall']);
    expect(box.childNodes.slice(0, 2)).toEqual(layers);
    for (const l of layers) {
      expect(l.getAttribute('aria-hidden')).toBe('true');
      expect(picture(l)).toMatch(/^<svg class="dn-svg"/);
    }
  });
  it('only one of the two shows: the row field above 720 px, the column field at 720 px and under', () => {
    expect(css).toMatch(/\.landing-pair-in > \.deco-nodes\[data-deco="pair-tall"\]\s*\{\s*display:\s*none/);
    const phone = /@media \(max-width: 720px\)\s*\{([\s\S]*?)\n\}/.exec(css)![1]!;
    expect(phone).toMatch(/\.landing-pair-in > \.deco-nodes\[data-deco="pair"\]\s*\{\s*display:\s*none/);
    expect(phone).toMatch(/\.landing-pair-in > \.deco-nodes\[data-deco="pair-tall"\]\s*\{\s*display:\s*block/);
  });
  it('RV44: round the words the field fades softly; a few faint nodes stay behind them, and far fewer than beside them', () => {
    const row = buildDeco(DECO_SURFACES.pair);
    const dx = (i: number): number => row.x[i]! - row.w / 2;
    const dy = (i: number): number => row.y[i]! - row.h / 2;
    const ids = Array.from({ length: row.n }, (_, i) => i);
    // the words: 59 px left of the middle to 357 px right of it, 64 px up and down; the same area beside the figures on the left
    const behind = ids.filter((i) => dx(i) > -59 && dx(i) < 357 && Math.abs(dy(i)) < 64);
    const beside = ids.filter((i) => dx(i) > -470 && dx(i) < -54 && Math.abs(dy(i)) < 64);
    expect(behind.length).toBeGreaterThan(0);
    // what the eye gets is strength, not a count: behind the words the field carries under half of what it carries beside them
    const weight = (list: number[]): number => list.reduce((sum, i) => sum + row.alpha[i]!, 0);
    expect(weight(behind)).toBeLessThan(weight(beside) * 0.45);
    for (const i of behind) expect(row.alpha[i]!, `node behind the words at ${dx(i)},${dy(i)}`).toBeLessThanOrEqual(2);
    const tall = buildDeco(DECO_SURFACES['pair-tall']);
    const low = Array.from({ length: tall.n }, (_, i) => i).filter((i) => tall.y[i]! > 150 && tall.y[i]! < 280 && Math.abs(tall.x[i]! - tall.w / 2) < 150);
    for (const i of low) expect(tall.alpha[i]!).toBeLessThanOrEqual(2);
  });
  it('RV44: the fade has no straight edge: along any upright or level line through its rim the strength wanders', () => {
    const { life, w, h } = DECO_SURFACES.pair;
    const spread = (vals: number[]): number => Math.max(...vals) - Math.min(...vals);
    // the old ruled column began 79 px left of the middle: down that line, inside the panel's 173 px, the strength now differs
    const upright = Array.from({ length: 18 }, (_, k) => life((w / 2 - 79) / w, (h / 2 - 80 + k * 9.4) / h));
    expect(spread(upright)).toBeGreaterThan(0.12);
    const level = Array.from({ length: 40 }, (_, k) => life((w / 2 - 300 + k * 18) / w, (h / 2 - 70) / h));
    expect(new Set(level.map((v) => v.toFixed(2))).size).toBeGreaterThan(8);
  });
  it('every node is the faint grey layer: none at the full strength of the hero foreground side, and they differ from one another', () => {
    for (const id of ['pair', 'pair-tall'] as const) {
      const f = buildDeco(DECO_SURFACES[id]);
      expect(Math.max(...f.alpha), id).toBeLessThanOrEqual(Math.round(DECO_LEVELS * 0.65));
      expect(new Set(f.alpha).size, id).toBeGreaterThanOrEqual(3);
    }
  });
  it('the box is its own stacking context and clips, so the layer stays under the words and inside the rounded corners', () => {
    const box = one('.landing-pair-in');
    expect(box).toMatch(/position:\s*relative/);
    expect(box).toMatch(/isolation:\s*isolate/);
    expect(box).toMatch(/overflow:\s*hidden/);
  });
  it('the small violet corner graph and its ping are gone: one graph picture in the panel, the grey one', async () => {
    const root = await open();
    expect(root.byClass('landing-pair-deco').length).toBe(0);
    expect(css).not.toMatch(/landing-pair-deco|landing-pair-ping|landing-ping/);
  });
});

describe('RV42: the hero text zone holds the headline, the sub line and the field, and nothing else', () => {
  it('HERO-LOCKUP: the copy column is the lockup above all the text, then the zone, with the three in order inside it', async () => {
    const root = await open();
    const copy = root.byClass('landing-hero-copy')[0]!;
    const kids = copy.childNodes.filter((c): c is FakeElement => c instanceof FakeElement);
    expect(kids.map((k) => k.getAttribute('class'))).toEqual(['landing-lockup', 'landing-hero-zone']);
    expect(kids[0]!.getAttribute('data-hero-lockup')).toBe('');
    const inside = kids[1]!.childNodes.filter((c): c is FakeElement => c instanceof FakeElement).map((k) => k.getAttribute('class'));
    expect(inside).toEqual(['landing-headline', 'landing-sub', 'landing-data-label', 'landing-ask']);
  });
});
