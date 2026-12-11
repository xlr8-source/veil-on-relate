// Owner ruling RV43: a range bar reads the right way. Solid purple runs from 0 to the band's lower bound (what is certain), the rest of the
// band (lower to upper bound) is a lighter tint of the same purple, and the rest of the track is empty. One shared component, so the home
// card, Explore, Insights and the dossier all change together.
import { h } from 'preact';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { WEB } from '../testing/contracts';
import { RangeBar } from './card';
import { FakeElement, installDom, mount } from './testdom';

let undo: (() => void) | null = null;
beforeEach(() => { undo = installDom(); });
afterEach(() => { undo?.(); undo = null; });

const parts = async (lo: number, hi: number, scale?: number) => {
  const root = await mount(h(RangeBar, { lo, hi, ...(scale ? { scale } : {}) }));
  const bar = root.byClass('gu-range')[0]!;
  const kids = bar.childNodes.filter((c): c is FakeElement => c instanceof FakeElement);
  const num = (el: FakeElement | undefined, k: string): number | null => (el ? parseFloat(el.style[k] ?? '0') : null);
  const solid = bar.byClass('gu-range-solid')[0];
  const band = bar.byClass('gu-range-fill')[0];
  return { bar, order: kids.map((k) => k.getAttribute('class')), solid: num(solid, 'width'), bandLeft: num(band, 'left'), bandWidth: num(band, 'width') };
};

describe('RV43: one test per kind of band', () => {
  it('a lower bound only ("75 percent or more"): solid from 0 to 75, the lighter band from 75 to 100', async () => {
    const p = await parts(7500, 10000);
    expect(p.order).toEqual(['gu-range-solid', 'gu-range-fill']);
    expect(p.solid).toBeCloseTo(75, 5);
    expect(p.bandLeft).toBeCloseTo(75, 5);
    expect(p.bandWidth).toBeCloseTo(25, 5);
    expect(p.bar.getAttribute('aria-hidden')).toBe('true');
  });
  it('a closed range ("more than 25 up to 50"): solid from 0 to 25, the lighter band from 25 to 50, the rest of the track empty', async () => {
    const p = await parts(2500, 5000);
    expect(p.solid).toBeCloseTo(25, 5);
    expect(p.bandLeft).toBeCloseTo(25, 5);
    expect(p.bandWidth).toBeCloseTo(25, 5);
    expect(p.solid! + p.bandWidth!).toBeLessThan(100);
  });
  it('an exact figure (both bounds equal): solid from 0 to the figure and no lighter band at all', async () => {
    const p = await parts(5000, 5000);
    expect(p.order).toEqual(['gu-range-solid']);
    expect(p.solid).toBeCloseTo(50, 5);
  });
  it('a band that starts at 0 (a count, or "up to 25"): no solid part, the band alone from 0', async () => {
    const p = await parts(0, 12, 48);
    expect(p.order).toEqual(['gu-range-fill']);
    expect(p.bandLeft).toBe(0);
    expect(p.bandWidth).toBeCloseTo(25, 5);
  });
  it('figures outside the scale are held inside the track', async () => {
    const p = await parts(9000, 12000);
    expect(p.solid).toBeCloseTo(90, 5);
    expect(p.bandLeft! + p.bandWidth!).toBeCloseTo(100, 5);
  });
});

describe('RV43: the two parts in the style sheet', () => {
  const css = readFileSync(join(WEB, 'src/genui/genui.css'), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '');
  const tokens = readFileSync(join(WEB, 'src/theme/tokens.css'), 'utf-8');
  const rule = (sel: string): string => new RegExp(`(?:^|\\})\\s*${sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*\\{([^}]*)\\}`).exec(css)![1]!;
  const share = Number(/\.gu-range-fill\s*\{[^}]*background:\s*color-mix\(in srgb, var\(--chain\) (\d+)%, var\(--p3\)\)/.exec(css)![1]) / 100;
  const hex = (c: string): number[] => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const lum = (rgb: number[]): number => { const [r, g, b] = rgb.map((v) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!; };
  const ratio = (a: number[], b: number[]): number => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi! + 0.05) / (lo! + 0.05); };
  const all = (name: string): string[] => [...tokens.matchAll(new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`, 'g'))].map((m) => m[1]!);

  it('the solid part is the chain purple; the band is a lighter tint of the same purple over the track colour', () => {
    expect(rule('.gu-range-solid')).toMatch(/background:\s*var\(--chain\)/);
    expect(share).toBeGreaterThan(0.25);
    expect(share).toBeLessThan(0.6);
  });
  it('contrast, light, dark and high contrast: the solid part stands 3 to 1 or more off the track, and the band is clearly between the two', () => {
    const [p3L, p3D] = all('p3').map(hex);
    const strong = all('live-strong').map(hex); // light, dark, then the high-contrast light and dark values
    const cases: [string, number[], number[]][] = [['light', strong[0]!, p3L!], ['dark', strong[1]!, p3D!], ['light, high contrast', strong[2]!, p3L!], ['dark, high contrast', strong[3]!, p3D!]];
    for (const [name, chain, track] of cases) {
      const band = chain.map((c, i) => c * share + track[i]! * (1 - share));
      expect(ratio(chain, track), `${name}: solid on track`).toBeGreaterThanOrEqual(3);
      expect(ratio(band, track), `${name}: band on track`).toBeGreaterThanOrEqual(1.5);
      expect(ratio(chain, band), `${name}: solid beside band`).toBeGreaterThanOrEqual(1.8);
    }
  });
  it('the system preference gives the band an edge in the solid colour', () => {
    expect(css).toMatch(/@media \(prefers-contrast: more\)\s*\{\s*\.gu-range-fill\s*\{[^}]*box-shadow:\s*inset 0 0 0 1px var\(--chain\)/);
  });
  it('forced colours still show the solid part (Highlight), and the band as an outlined box', () => {
    const forced = css.slice(css.indexOf('@media (forced-colors: active)'));
    expect(forced).toMatch(/\.gu-range-solid,[^{]*\{[^}]*background:\s*Highlight/);
    expect(forced).toMatch(/\.gu-range-fill\s*\{[^}]*outline:\s*1px solid Highlight/);
  });
  it('a count bar keeps its plain node colour (it has no uncertain part)', () => {
    expect(rule('.gu-range-count .gu-range-fill')).toMatch(/background:\s*var\(--node\)/);
  });
});

// SHOULD-3 of the RV39 review: the contrast switch and the system preference must give the same result. A small cascade over genui.css
// (specificity, then source order) for the band's box-shadow, in a count bar and in a range bar, with the switch on or the preference set.
describe('RV43: a count bar keeps its plain node colour under the contrast switch as under the system preference', () => {
  interface El { classes: string[]; root?: boolean; attrs?: Record<string, string> }
  interface Decl { at: string | null; sel: string; value: string; order: number }
  const css = readFileSync(join(WEB, 'src/genui/genui.css'), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '');
  const decls: Decl[] = [];
  const walk = (body: string, at: string | null): void => {
    let i = 0;
    while (i < body.length) {
      const open = body.indexOf('{', i);
      if (open < 0) break;
      let depth = 1;
      let j = open + 1;
      while (j < body.length && depth > 0) { if (body[j] === '{') depth++; else if (body[j] === '}') depth--; j++; }
      const head = body.slice(i, open).trim().replace(/\s+/g, ' ');
      const inner = body.slice(open + 1, j - 1);
      if (head.startsWith('@media')) walk(inner, head);
      else if (!head.startsWith('@')) {
        const v = /(?:^|;)\s*box-shadow:\s*([^;]+)/.exec(inner)?.[1]?.trim();
        if (v) for (const sel of head.split(',')) decls.push({ at, sel: sel.trim(), value: v, order: decls.length });
      }
      i = j;
    }
  };
  walk(css, null);
  // one compound: :root, classes and [attr="value"]; anything else (a pseudo, a tag) is left out so it never matches here
  const fits = (compound: string, el: El): boolean => {
    let rest = compound;
    if (rest.startsWith(':root')) { if (!el.root) return false; rest = rest.slice(5); }
    for (const m of rest.matchAll(/\[([\w-]+)="([^"]*)"\]/g)) if (el.attrs?.[m[1]!] !== m[2]) return false;
    rest = rest.replace(/\[[^\]]*\]/g, '');
    const cls = [...rest.matchAll(/\.([\w-]+)/g)].map((m) => m[1]!);
    return rest.replace(/\.[\w-]+/g, '') === '' && cls.every((c) => el.classes.includes(c));
  };
  // descendant combinators only: the subject must be the element, each compound before it some ancestor, in order
  const match = (sel: string, path: El[]): boolean => {
    if (/[>+~]/.test(sel)) return false;
    const parts = sel.split(/\s+/);
    if (!fits(parts[parts.length - 1]!, path[path.length - 1]!)) return false;
    let k = path.length - 2;
    for (let p = parts.length - 2; p >= 0; p--) {
      while (k >= 0 && !fits(parts[p]!, path[k]!)) k--;
      if (k < 0) return false;
      k--;
    }
    return true;
  };
  const spec = (sel: string): number => {
    const ids = (sel.match(/#[\w-]+/g) ?? []).length;
    const cls = (sel.match(/\.[\w-]+|\[[^\]]*\]|:(?!:)[\w-]+/g) ?? []).length;
    return ids * 10000 + cls * 100;
  };
  const edge = (count: boolean, moreContrast: boolean): string => {
    const path: El[] = [
      { classes: [], root: true },
      { classes: ['gu-range', 'gu-range-bar', count ? 'gu-range-count' : 'gu-range-share'] },
      { classes: ['gu-range-fill'] },
    ];
    const live = (at: string | null): boolean => at === null || (moreContrast && at === '@media (prefers-contrast: more)');
    const won = decls.filter((d) => live(d.at) && match(d.sel, path)).sort((a, b) => spec(a.sel) - spec(b.sel) || a.order - b.order).pop();
    return won?.value ?? 'none';
  };

  it('a range band gets the purple edge with more contrast', () => {
    expect(edge(false, false)).toBe('none');
    expect(edge(false, true)).toBe('inset 0 0 0 1px var(--chain)');
  });
  it('a count bar keeps its normal edge treatment with more contrast', () => {
    expect(edge(true, true)).toBe('none');
    expect(edge(true, false)).toBe('none');
  });
});
