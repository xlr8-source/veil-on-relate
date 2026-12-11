// HERO-LOCKUP phase 2 (direction A, F4): the VEIL logo alone on ONE line above all hero text. CREDIT-ONCE (owner #667): the hairline and the text credit
// beside it are gone (the footer is the one credit), so the row is the VEIL logo, in both builds, at the size it had with the credit beside it (so the headline keeps its y).
// Never stacked, never wrapped (owner). The sizes and the one-line rule at 320, 360, 390, 1024 and 1440 px are measured in a real
// browser in heroLockup.browser.test.ts; this file pins the markup and the stylesheet.
import { h } from 'preact';
import { renderToString } from 'preact-render-to-string';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PRODUCT_NAME } from '../../contracts/product';
import { WEB } from '../../testing/contracts';
import { HeroLockup, LOCKUP } from './HeroLockup';

const html = renderToString(h(HeroLockup, {}));
const imgs = (s: string) => s.match(/<img[^>]*>/g) ?? [];
const text = (s: string) => s.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();

describe('the lockup size (Orbit: VEIL stays 56 px tall on desktop)', () => {
  it('VEIL 56 is the desktop height', () => {
    expect(LOCKUP.veil).toBe(56);
  });
});

describe('the VEIL logo alone, no credit, no Relate logo (#667)', () => {
  it('one row: the two VEIL images (one shown per theme) and nothing after them', () => {
    expect(html).toMatch(/class="landing-lockup"[^>]*data-hero-lockup/);
    const row = html.indexOf('landing-lockup-row');
    const veil = html.indexOf('landing-lockup-veil');
    expect(row).toBeGreaterThan(0);
    expect(row).toBeLessThan(veil);
    expect(html.match(/<span/g)).toBeNull();
  });
  it('the VEIL images are the header files, alt the product name (VEIL), at the intrinsic 56 px height and their own ratio', () => {
    const veil = imgs(html).filter((i) => i.includes('landing-lockup-veil'));
    expect(veil.length).toBe(2);
    expect(veil[0]).toMatch(/brand\/lockup-light\.svg/);
    expect(veil[1]).toMatch(/brand\/lockup-dark\.svg/);
    for (const i of veil) { expect(i).toContain(`alt="${PRODUCT_NAME}"`); expect(i).toMatch(/height="56"/); expect(i).toMatch(/width="198"/); }
  });
  it('the lockup says nothing in words: no "powered by", no credit text, no hairline (the footer is the one credit)', () => {
    expect(text(html)).toBe('');
    expect(html).not.toMatch(/powered by|Relate by Neo4j|landing-lockup-credit|landing-lockup-rule|data-hero-credit/);
  });
  it('no Relate image, no brand file name, no screen-reader double; nothing drawn: no svg, no path, no link, no tab stop', () => {
    expect(imgs(html).length).toBe(2);
    expect(html).not.toMatch(/data-relate-logo|relate-lockup|brand-neo4j|landing-lockup-sr|data-brand/);
    expect(html).not.toMatch(/<svg|<path|<a |tabindex|<button/);
  });
});

describe('the stylesheet: one line, never stacked, never wrapped, and sized by height only', () => {
  const css = readFileSync(join(WEB, 'src/pages/landing/landing.css'), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ sel: m[1]!.trim(), body: m[2]! }));
  const lockRules = rules.filter((r) => /\.landing-lockup/.test(r.sel));
  const one = (sel: string) => rules.find((r) => r.sel === sel)?.body ?? '';
  it('the row is a single flex line: nowrap, centred on one axis, at every width; no rule anywhere makes it a column or lets it wrap', () => {
    expect(one('.landing-lockup-row')).toMatch(/display:\s*flex/);
    expect(one('.landing-lockup-row')).toMatch(/flex-wrap:\s*nowrap/);
    expect(one('.landing-lockup-row')).toMatch(/align-items:\s*center/);
    for (const r of lockRules) {
      expect(r.body, r.sel).not.toMatch(/flex-direction:\s*column|flex-wrap:\s*wrap|display:\s*grid/);
    }
    expect(css).not.toMatch(/data-hero-lockup="stack"/);
  });
  it('no item in the row shrinks or is squeezed, and the sheet keeps no rule for the retired hairline or credit', () => {
    expect(one('.landing-lockup-row > *')).toMatch(/flex:\s*none/);
    expect(css).not.toMatch(/landing-lockup-credit|landing-lockup-rule/);
  });
  it('the row scales to its column (--lk-col, the copy column width from the viewport; no size container, the hero lane contract): VEIL is capped at 56 px and keeps the size it had beside the credit, so the headline keeps its y (--lk-relate is worked out on the block, so the phone margin can use it)', () => {
    expect(one('.landing-lockup')).toMatch(/--lk-col:\s*min\(100vw - 2 \* var\(--space-6\), var\(--landing-col\)\)/);
    expect(css).toMatch(/@media \(max-width: 480px\)\s*\{\s*\.landing-lockup\s*\{\s*--lk-col:\s*calc\(100vw - 2 \* var\(--space-4\)\)/);
    expect(one('.landing-lockup')).toMatch(/--lk-relate:\s*min\(36px, \(var\(--lk-col\)/);
    expect(one('.landing-lockup-row')).toMatch(/--lk-fs:\s*clamp\(12\.5px, var\(--lk-col\) \* 0\.042, var\(--fs-lg\)\)/);
    expect(one('.landing-lockup-row')).toMatch(/--lk-veil:\s*min\(56px,/);
    expect(one('.landing-lockup-row')).not.toMatch(/gap:/);
  });
  it('MUST-2: the row takes the pointer back from the copy column (which takes none, RV42), so no node behind the logos can be hovered or grabbed; only the row, as wide as its logos', () => {
    expect(css).toMatch(/\.landing-hero-copy\s*\{\s*pointer-events:\s*none/);
    expect(one('.landing-lockup-row')).toMatch(/pointer-events:\s*auto/);
    expect(one('.landing-lockup-row')).toMatch(/width:\s*max-content/);
    expect(one('.landing-lockup')).not.toMatch(/pointer-events/);
  });
  it('S1: on a desktop the copy takes the lockup height again at its foot, and that height is the desktop VEIL height (LOCKUP.veil), not a second number', () => {
    expect(css).toMatch(new RegExp(`@media \\(min-width: 901px\\)\\s*\\{\\s*\\.landing-hero-copy\\s*\\{\\s*padding-bottom:\\s*calc\\(var\\(--space-10\\) \\+ ${LOCKUP.veil}px \\+ var\\(--space-10\\)\\)`));
    expect(one('.landing-lockup')).toMatch(/margin-bottom:\s*var\(--space-10\)/);
  });
  it('MUST-1 (Orbit): on a phone 16 px under the row (the house gutter, not 12), growing to 26 px at 700 as it did with the logo row, so the headline keeps its y', () => {
    expect(css).toMatch(/@media \(max-width: 700px\)\s*\{\s*\.landing-lockup\s*\{\s*margin-bottom:\s*max\(var\(--space-4\), var\(--lk-relate\) \* 26 \/ 36\);\s*\}\s*\}/);
  });
  it('the VEIL logo is only sized: height set, width auto, no transform, filter, opacity, shadow or animation; the sheet has no rule for a Relate image or a screen-reader credit (F4)', () => {
    expect(one('.landing-lockup-veil')).toMatch(/height:\s*var\(--lk-veil\)/);
    expect(css).not.toMatch(/landing-lockup-relate|landing-lockup-sr|data-brand/);
    for (const r of lockRules.filter((x) => /landing-lockup-veil/.test(x.sel))) {
      expect(r.body, r.sel).not.toMatch(/animation|transition|transform|filter|opacity|box-shadow|mix-blend|fill|stroke/);
    }
  });
});
