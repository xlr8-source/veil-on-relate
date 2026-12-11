// The pages' own CSS reads the theme tokens only: no raw colour, no raw time, every var() names a token that exists, motion moves only
// opacity and transform, and every button-like rule has its hover, press and focus states.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { WEB } from '../testing/contracts';

const FILES = ['src/pages/shared/page.css', 'src/pages/landing/landing.css', 'src/pages/explore/explore.css', 'src/pages/about/about.css', 'src/pages/how/how.css', 'src/pages/how/terminal.css', 'src/app/shell.css'];
const read = (f: string) => readFileSync(join(WEB, f), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '');
const theme = ['tokens.css', 'typography.css', 'motion.css'].map((f) => readFileSync(join(WEB, 'src/theme', f), 'utf-8')).join('\n');
const defined = new Set([...theme.matchAll(/(--[a-z0-9-]+)\s*:/g)].map((m) => m[1]!));

describe.each(FILES)('%s', (file) => {
  const css = read(file);
  it('writes no raw colour and no raw duration', () => {
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(css).not.toMatch(/\brgba?\(/);
    expect(css).not.toMatch(/\b\d+(\.\d+)?m?s\b(?![^{]*\{)/); // a time outside a selector line
    for (const m of css.matchAll(/(transition|animation)[^;{]*;/g)) expect(m[0], m[0]).not.toMatch(/\b\d+(\.\d+)?m?s\b/);
  });
  it('uses only tokens that the theme defines (or its own local ones)', () => {
    const own = new Set([...css.matchAll(/(--[a-z0-9-]+)\s*:/g)].map((m) => m[1]!));
    for (const m of css.matchAll(/var\((--[a-z0-9-]+)/g)) expect(defined.has(m[1]!) || own.has(m[1]!), m[1]).toBe(true);
  });
  it('transitions move only opacity and transform', () => {
    for (const m of css.matchAll(/transition:\s*([^;]+);/g)) {
      if (m[1]!.trim() === 'none') continue;
      for (const part of m[1]!.split(',')) expect(part.trim().split(/\s+/)[0], part).toMatch(/^(opacity|transform)$/);
    }
  });
});

describe('the controls have their states', () => {
  const all = FILES.map(read).join('\n');
  for (const cls of ['.shell-switch', '.explore-toggle', '.page-link', '.term-copy', '.how-hop', '.about-file']) {
    it(`${cls}: hover, press, focus ring`, () => {
      expect(all).toContain(`${cls}:hover`);
      expect(all).toContain(`${cls}:active`);
      expect(all).toContain(`${cls}:focus-visible`);
    });
  }
  it('the controls that can be disabled have a disabled look', () => {
    expect(all).toContain('.shell-switch:disabled');
    expect(all).toContain('.explore-toggle:disabled');
  });
});

describe('layout rulings (R5, review item 9)', () => {
  const block = (css: string, sel: string): string => {
    const m = css.match(new RegExp(`(?:^|\\})\\s*${sel.replace(/[.[\]]/g, '\\$&')}\\s*\\{([^}]*)\\}`, 'm'));
    expect(m, sel).not.toBeNull();
    return m![1]!;
  };

  it('the footer sits on the same 72rem column as the page sections: the footer box is that column and the lines add no centring of their own', () => {
    const shell = read('src/app/shell.css');
    const page = read('src/pages/shared/page.css');
    expect(block(page, '.page-section')).toMatch(/max-width:\s*72rem/);
    const footer = block(shell, '.brand-footer');
    expect(footer).toMatch(/max-width:\s*72rem/);
    expect(footer).toMatch(/margin-inline:\s*auto/);
    expect(block(page, '.page-footer')).not.toMatch(/max-width|margin:\s*0 auto/);
  });

  it('the "Try asking" chips wrap onto more lines instead of running off the narrow chat column', () => {
    const chat = read('src/chat/chat.css');
    const chips = block(chat, '.chat-chips');
    expect(chips).toMatch(/flex-wrap:\s*wrap/);
    expect(chips).not.toMatch(/overflow-x:\s*auto/);
    // G1b v2 (C2): every chip grows, so each wrapped row runs the full panel width (no half-filled row)
    expect(block(chat, '.chat-chip')).toMatch(/flex:\s*1 1 auto/);
  });

  it('the header bar may grow when its tools wrap (481 to 900 px): height auto with a minimum, at a specificity that beats header.css', () => {
    const shell = read('src/app/shell.css');
    const media = shell.slice(shell.indexOf('@media (max-width: 900px)'));
    expect(media).toMatch(/header\.brand-bar\s*\{[^}]*height:\s*auto/);
    expect(media).toMatch(/header\.brand-bar\s*\{[^}]*min-height:\s*56px/);
  });

  it('the info pages never scroll sideways on a phone: no fixed width wider than the screen, long code wraps, grids fall to one column', () => {
    for (const f of ['src/pages/about/about.css', 'src/pages/how/how.css', 'src/pages/how/terminal.css']) {
      const css = read(f);
      // a width or min-width in px is a small mark (under 200 px); anything wider is fluid
      for (const m of css.matchAll(/(?:^|[;{\s])(?:min-)?width:\s*(\d+)px/g)) expect(Number(m[1]), `${f}: ${m[0]}`).toBeLessThan(200);
      expect(css, f).not.toMatch(/overflow-x:\s*(auto|scroll)/);
      // every grid track can shrink: a bare 1fr track (minimum auto) lets one long word widen the page
      for (const m of css.matchAll(/grid-template-columns:\s*([^;]+);/g)) expect(m[1]!.replace(/minmax\(0,\s*[\d.]+fr\)/g, ''), `${f}: ${m[0]}`).not.toMatch(/\dfr\b/);
    }
    expect(read('src/pages/about/about.css')).toMatch(/\.info-page code\s*\{[^}]*overflow-wrap:\s*anywhere/);
  });

  it('the info pages keep a 44 px target for every link and button on a touch screen', () => {
    const touch = (f: string) => { const css = read(f); const at = css.indexOf('@media (pointer: coarse)'); expect(at, f).toBeGreaterThan(-1); return css.slice(at); };
    expect(touch('src/pages/how/how.css')).toMatch(/\.how-hop\s*\{[^}]*min-height:\s*44px/);
    expect(touch('src/pages/about/about.css')).toMatch(/\.about-file\s*\{[^}]*min-height:\s*44px/);
    expect(touch('src/pages/about/about.css')).toMatch(/\.info-page \.page-link\s*\{[^}]*min-height:\s*44px/);
  });

  it('no !important in the pages\' own CSS', () => {
    for (const f of FILES) expect(read(f), f).not.toContain('!important');
  });
});
