// analytics.css (PAGES-P2u): tokens only, no violet, AA pairs in both themes, the dossier rail by CSS, the Cypher never scrolls inside its box.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { WEB } from '../../../testing/contracts';

const strip = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const css = strip(readFileSync(join(WEB, 'src/pages/shared/analytics/analytics.css'), 'utf-8'));
const tokens = strip(readFileSync(join(WEB, 'src/theme/tokens.css'), 'utf-8'));
const theme = ['tokens.css', 'typography.css', 'motion.css'].map((f) => readFileSync(join(WEB, 'src/theme', f), 'utf-8')).join('\n');
const defined = new Set([...theme.matchAll(/(--[a-z0-9-]+)\s*:/g)].map((m) => m[1]!));

describe('analytics.css reads the theme only', () => {
  it('no raw colour, no raw duration, every var() is a theme token or its own', () => {
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(css).not.toMatch(/\brgba?\(/);
    for (const m of css.matchAll(/(transition|animation)[^;{]*;/g)) expect(m[0], m[0]).not.toMatch(/\b\d+(\.\d+)?m?s\b/);
    const own = new Set([...css.matchAll(/(--[a-z0-9-]+)\s*:/g)].map((m) => m[1]!));
    for (const m of css.matchAll(/var\((--[a-z0-9-]+)/g)) expect(defined.has(m[1]!) || own.has(m[1]!), m[1]).toBe(true);
  });
  it('transitions move only opacity and transform', () => {
    for (const m of css.matchAll(/transition:\s*([^;]+);/g)) for (const p of m[1]!.split(',')) expect(p.trim().split(/\s+/)[0], p).toMatch(/^(opacity|transform)$/);
  });
  it('no violet: the live, chain and glow tokens mean selection and chain only (Q12)', () => {
    expect(css).not.toMatch(/var\(--(live|chain|glow|p3|aura)[a-z-]*\)/);
  });
  it('the copy button has hover, press, focus ring and disabled looks', () => {
    for (const s of [':hover', ':active', ':focus-visible', ':disabled']) expect(css).toContain(`.ror-copy${s}`);
  });
});

describe('the Cypher is never hidden or scrolled (Q1)', () => {
  const rule = (sel: string) => css.match(new RegExp(`${sel.replace(/\./g, '\\.')}\\s*\\{([^}]*)\\}`))?.[1] ?? '';
  it('the code wraps, grows, and has no inner scroll or height cap', () => {
    const code = rule('.ror-code');
    expect(code).toContain('white-space: pre-wrap');
    expect(code).toMatch(/overflow-wrap:\s*anywhere/);
    expect(css).not.toMatch(/max-height/);
    expect(css).not.toMatch(/overflow(-x|-y)?:\s*(auto|scroll)/);
    expect(css).not.toMatch(/line-clamp|text-overflow:\s*ellipsis|display:\s*none/);
  });
});

describe('the dossier layout is CSS', () => {
  it('from 1280 px: data left, rail right, tops aligned, one rail width for every block; below that it stacks', () => {
    expect(css).toMatch(/--ab-rail:\s*[^;]+;/);
    const wide = css.match(/@media \(min-width:\s*1280px\)\s*\{([\s\S]*?\n\})/);
    expect(wide).not.toBeNull();
    expect(wide![1]).toMatch(/grid-template-columns:\s*minmax\(0,\s*1fr\)\s*var\(--ab-rail\)/);
    expect(css).toMatch(/\.ab-grid\s*\{[^}]*align-items:\s*start/);
    expect(css).toMatch(/\.ab-grid\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s*;/);
    expect((css.match(/--ab-rail\s*:/g) ?? []).length).toBe(1);
  });
  it('the footnote sits in the data column, compact: facts side by side when the column is wide, no height cap', () => {
    expect(css).toMatch(/\.ab-how\s*\{[^}]*border-top:/);
    expect(css).toMatch(/\.ab-how-list\s*\{[^}]*display:\s*grid[^}]*repeat\(auto-fit,\s*minmax\(/);
  });
  it('a block marked below puts the rail in a full-width row from 1280 px, the terminal beside the summary; stacking under 1280 is unchanged', () => {
    const wide = css.match(/@media \(min-width:\s*1280px\)\s*\{([\s\S]*?\n\})/)![1]!;
    expect(wide).toMatch(/\.ab-block\[data-fit="below"\]\s+\.ab-grid\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s*;/);
    expect(wide).toMatch(/\.ab-block\[data-fit="below"\]\s+\.ror:not\(\[data-state="not_built"\]\)\s*\{[^}]*grid-template-columns:/);
    expect(wide).toMatch(/\.ror-term\s*\{[^}]*grid-column:\s*2/);
    expect(css.replace(wide, '')).not.toMatch(/data-fit="below"/);
  });
  it('phone: the element buttons are 44 by 44', () => {
    const phone = css.match(/@media \(max-width:\s*\d+px\)\s*\{([\s\S]*?\n\})/);
    expect(phone).not.toBeNull();
    expect(phone![1]).toMatch(/\.ror-copy[^}]*width:\s*44px/);
    expect(phone![1]).toMatch(/\.ror-copy[^}]*height:\s*44px/);
  });
});

// ---- contrast of every text pair the element sets, both themes (WCAG 1.4.3, 4.5 to 1; 1.4.11, 3 to 1 for the dashed edge)
function values(block: string): Map<string, string> {
  const m = new Map<string, string>();
  for (const x of block.matchAll(/(--[a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{6})\b/g)) m.set(x[1]!, x[2]!);
  return m;
}
const lightBase = values(tokens.slice(tokens.indexOf('[data-theme="light"]'), tokens.indexOf('[data-theme="dark"]')));
const darkBase = values(tokens.slice(tokens.indexOf('[data-theme="dark"]'), tokens.indexOf('@media (forced-colors')));
const raw = readFileSync(join(WEB, 'src/theme/tokens.css'), 'utf-8');
const cues = strip(raw.slice(raw.indexOf('*/', raw.indexOf('RELATE CUES')) + 2));
const lightCue = values(cues.slice(cues.indexOf(':root'), cues.indexOf('\n[data-theme="dark"]')));
const darkCue = values(cues.slice(cues.indexOf('\n[data-theme="dark"]'), cues.indexOf('@media (forced-colors')));
const lum = (hex: string) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
};
const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x! + 0.05) / (y! + 0.05); };

describe('contrast, light and dark', () => {
  // [text, surface] pairs exactly as analytics.css sets them.
  const TEXT: [string, string][] = [
    ['--relate-ink', '--relate-soft'], ['--text', '--relate-soft'], ['--muted', '--relate-soft'],   // recorded and live panel
    ['--p1', '--relate-ink'],                                                                      // the filled Live chip
    ['--muted', '--p2'], ['--text', '--p2'],                                                       // not run and not built panel, chip
    ['--muted', '--p1'], ['--text', '--p1'],                                                       // the block card
  ];
  const NONTEXT: [string, string][] = [['--edge', '--p2'], ['--edge', '--p1']];
  for (const [name, base, cue] of [['light', lightBase, lightCue], ['dark', darkBase, darkCue]] as const) {
    const get = (k: string) => cue.get(k) ?? base.get(k)!;
    it(`${name}: every text pair is at least 4.5 to 1`, () => {
      for (const [t, s] of TEXT) expect(ratio(get(t), get(s)), `${t} on ${s}`).toBeGreaterThanOrEqual(4.5);
    });
    it(`${name}: the dashed not-built edge is at least 3 to 1`, () => {
      for (const [t, s] of NONTEXT) expect(ratio(get(t), get(s)), `${t} on ${s}`).toBeGreaterThanOrEqual(3);
    });
  }
  it('the css only pairs what this test measures', () => {
    const used = new Set([...css.matchAll(/(?:^|[;{\s])(?:color|background):\s*var\((--[a-z-]+)\)/g)].map((m) => m[1]!));
    const known = new Set([...TEXT.flat(), ...NONTEXT.flat(), '--relate-term', '--relate-term-bar', '--relate-term-ink', '--relate-term-dim', '--relate-term-kw', '--relate-term-param', '--relate-term-str', '--relate-line', '--hair', '--relate-pulse']);
    for (const k of used) expect(known.has(k), k).toBe(true);
  });
});
