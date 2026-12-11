// The RELATE CUES block of tokens.css (G1b landing, H3): one appended block, both themes declare the same names, every text pair passes
// 4.5 to 1 (WCAG 1.4.3), the decorative pulse and line pass 3 to 1 where they carry meaning (1.4.11), and forced colours map them all to
// system colours. Nothing above the block was edited (the existing lines stay as they were).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { WEB } from '../testing/contracts';

const raw = readFileSync(join(WEB, 'src/theme/tokens.css'), 'utf-8');
const at = raw.indexOf('RELATE CUES');
const strip = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const block = strip(raw.slice(raw.indexOf('*/', at) + 2));
const before = strip(raw.slice(0, at));

function rule(css: string, head: RegExp): Map<string, string> {
  const m = css.match(head);
  if (!m) throw new Error(`no rule ${head}`);
  const open = css.indexOf('{', m.index!);
  const close = css.indexOf('}', open);
  const out = new Map<string, string>();
  for (const part of css.slice(open + 1, close).split(';')) {
    const k = part.indexOf(':');
    if (k > 0) out.set(part.slice(0, k).trim(), part.slice(k + 1).trim());
  }
  return out;
}
const LIGHT = rule(block, /:root,\s*\[data-theme="light"\]\s*\{/);
const DARK = rule(block, /\n\[data-theme="dark"\]\s*\{/);
const FORCED = rule(block.slice(block.indexOf('@media (forced-colors: active)')), /\[data-theme="dark"\]\s*\{/);
// The VEIL surfaces the cues sit on, read from the theme's own first blocks.
const BASE_LIGHT = rule(before, /:root,\s*\[data-theme="light"\]\s*\{/);
const BASE_DARK = rule(before, /\n\[data-theme="dark"\]\s*\{/);

function lum(hex: string): number {
  const h = hex.replace('#', '');
  const c = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
}
export function ratio(a: string, b: string): number {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
}

const THEMES = [['light', LIGHT, BASE_LIGHT], ['dark', DARK, BASE_DARK]] as const;
/** Text that sits on a surface: [text token, surface token]. Surfaces without the prefix are VEIL's own. */
const TEXT_PAIRS: [string, string][] = [
  ['--relate-ink', '--p1'], ['--relate-ink', '--p2'], ['--relate-ink', '--ground'], ['--relate-ink', '--relate-soft'],
  ['--relate-term-ink', '--relate-term'], ['--relate-term-dim', '--relate-term'], ['--relate-term-kw', '--relate-term'],
  ['--relate-term-param', '--relate-term'], ['--relate-term-str', '--relate-term'],
  ['--relate-term-ink', '--relate-term-bar'], ['--relate-term-dim', '--relate-term-bar'],
];
/** Non-text marks that carry meaning (the pulse ring around the Relate stage): 3 to 1 on the panels. */
const MARK_PAIRS: [string, string][] = [['--relate-pulse', '--p1'], ['--relate-pulse', '--p2']];

describe('RELATE CUES tokens', () => {
  it('is one appended block: every --relate-* name is declared after the marker and nowhere before it', () => {
    expect(at).toBeGreaterThan(0);
    expect(before).not.toMatch(/--relate-/);
    expect(LIGHT.size).toBeGreaterThan(8);
  });

  it('both themes declare the same names, every name is --relate-*, every value a plain hex colour', () => {
    expect([...LIGHT.keys()].sort()).toEqual([...DARK.keys()].sort());
    for (const [, m] of THEMES) for (const [k, v] of m) {
      expect(k).toMatch(/^--relate-[a-z-]+$/);
      expect(v, k).toMatch(/^#[0-9a-f]{6}$/);
    }
  });

  for (const [name, cues, base] of THEMES) {
    const value = (k: string) => (cues.get(k) ?? base.get(k))!;
    it(`${name}: every text pair passes 4.5 to 1`, () => {
      for (const [fg, bg] of TEXT_PAIRS) expect(ratio(value(fg), value(bg)), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
    });
    it(`${name}: the pulse ring passes 3 to 1 on the panels`, () => {
      for (const [fg, bg] of MARK_PAIRS) expect(ratio(value(fg), value(bg)), `${fg} on ${bg}`).toBeGreaterThanOrEqual(3);
    });
  }

  it('forced colours map every cue to a system colour', () => {
    expect([...FORCED.keys()].sort()).toEqual([...LIGHT.keys()].sort());
    for (const v of FORCED.values()) expect(v).toMatch(/^(CanvasText|Canvas)$/);
  });

  it('the contrast helper: black on white is 21', () => {
    expect(Math.round(ratio('#000000', '#ffffff'))).toBe(21);
  });
});
