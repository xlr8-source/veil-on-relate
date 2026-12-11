// Owner rulings RV27 to RV30 (owner review 3): the header. RV27 sticky and solid, RV28 icon switches, RV29 no demo chip or phone band (the
// footer line keeps the disclosure), RV30 the GitHub mark from one REPO_URL. The style rules are read from the sheets; the markup from the
// server render, which is the first paint. The browser measurements (first ink under the nav, the sticky bar while scrolled) are in the lane
// report and its stills.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { renderToStringAsync } from 'preact-render-to-string';
import { describe, expect, it } from 'vitest';
import { createFixtureBackend } from '../backend/fixture';
import { PUBLIC_REPO, REPO_URL, repoOf } from '../pages/shared/config';
import { P } from '../pages/shared/strings';
import { textOf } from '../pages/testkit';
import { REPO, WEB } from '../testing/contracts';
import { App } from './shell';

interface Rule { at: string | null; selector: string; decls: Map<string, string> }
const raw = (f: string) => readFileSync(join(WEB, f), 'utf-8');
const read = (f: string) => raw(f).replace(/\/\*[\s\S]*?\*\//g, '');
function rulesOf(source: string): Rule[] {
  const out: Rule[] = [];
  const walk = (body: string, at: string | null) => {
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
      else {
        const decls = new Map<string, string>();
        for (const d of inner.split(';')) { const k = d.indexOf(':'); if (k > 0) decls.set(d.slice(0, k).trim(), d.slice(k + 1).trim()); }
        out.push({ at, selector: head, decls });
      }
      i = j;
    }
  };
  walk(source, null);
  return out;
}
const find = (f: string, selector: string, at: string | null = null) => rulesOf(read(f)).find((r) => r.selector === selector && r.at === at)?.decls;
const HEADER = 'src/theme/header.css';
const SHELL = 'src/app/shell.css';

const PATHS = ['/', '/explore', '/insights', '/how-it-works', '/about', '/nope'];
const RENDERED = new Map(await Promise.all(PATHS.map(async (p) => [p, await renderToStringAsync(<App backend={createFixtureBackend()} path={p} />)] as const)));
const headerOf = (p: string) => /<header[\s\S]*?<\/header>/.exec(RENDERED.get(p)!)?.[0] ?? '';
const tagOf = (html: string, attr: string) => new RegExp(`<(button|a)[^>]*${attr}[^>]*>[\\s\\S]*?</\\1>`).exec(html)?.[0] ?? '';

describe('RV27: the header stays at the top while the page scrolls, on every page and on the phone', () => {
  const bar = find(HEADER, '.brand-bar');
  it('is sticky at the top (in the flow, so nothing jumps when it sticks), with no phone or width rule that turns it off', () => {
    expect(bar?.get('position')).toBe('sticky');
    expect(bar?.get('top')).toBe('0');
    for (const f of [HEADER, SHELL]) {
      for (const r of rulesOf(read(f))) {
        if (r.selector !== '.brand-bar' && r.selector !== 'header.brand-bar') continue;
        const pos = r.decls.get('position');
        if (pos !== undefined) expect(pos, `${f} ${r.at ?? ''} ${r.selector}`).toBe('sticky');
      }
    }
  });
  it('is solid: the panel token as its background (opaque in light and dark), no see-through effect, and a hairline under it', () => {
    expect(bar?.get('background')).toBe('var(--p1)');
    expect(bar?.get('backdrop-filter')).toBeUndefined();
    expect(bar?.get('opacity')).toBeUndefined();
    expect(bar?.get('border-bottom')).toBe('1px solid var(--hair)');
    const tokens = read('src/theme/tokens.css');
    const p1 = [...tokens.matchAll(/--p1:\s*([^;]+);/g)].map((m) => m[1]!.trim());
    expect(p1.length).toBeGreaterThan(0);
    for (const v of p1) expect(v).toMatch(/^#[0-9a-f]{6}$/i);
  });
  it('sits above the graph canvases and the hero, below the phone sheet and its scrim', () => {
    const z = Number(bar?.get('z-index'));
    expect(Number.isInteger(z)).toBe(true);
    const zs = (f: string) => [...read(f).matchAll(/z-index:\s*(-?\d+)/g)].map((m) => Number(m[1]));
    const under = ['src/graph/graph.css', 'src/home-hero/home-hero.css', 'src/pages/landing/landing.css', 'src/pages/landing/diagram.css', 'src/chat/chat.css', 'src/genui/genui.css', 'src/pages/explore/explore.css'];
    for (const f of under) for (const v of zs(f)) expect(z, f).toBeGreaterThan(v);
    for (const v of zs('src/pages/explore/sheet/sheet.css').filter((v) => v > 10)) expect(z).toBeLessThan(v);
  });
  it('no scroll box sits between the header and the page, so sticky can work (the shell and body make none)', () => {
    for (const sel of ['.shell', 'body', 'html']) {
      for (const r of rulesOf(read(SHELL)).filter((r) => r.selector === sel)) expect(r.decls.get('overflow') ?? r.decls.get('overflow-y'), sel).toBeUndefined();
    }
  });
  it('anchors, focus moves and hash routes keep clear of it: the page scroll padding is at least the bar, on wide and phone widths', () => {
    const root = find(HEADER, 'html');
    expect(root?.get('scroll-padding-top')).toBe('var(--header-room)');
    const room = find(HEADER, ':root')?.get('--header-room') ?? '';
    expect(Number(/^(\d+)px$/.exec(room)?.[1])).toBeGreaterThanOrEqual(56);
  });
});

describe('RV28: the theme switch is an icon button', () => {
  const header = headerOf('/explore');
  it('the theme switch is a real icon button with an accessible name, tooltip and pressed state', () => {
    const name = P.switches.theme;
    const btn = tagOf(header, 'data-control="theme"');
    expect(btn.startsWith('<button')).toBe(true);
    expect(btn).toContain('type="button"');
    expect(btn).toContain(`aria-label="${name}"`);
    expect(btn).toContain(`title="${name}"`);
    expect(btn).toMatch(/aria-pressed="false"/);
    expect(textOf(btn).trim()).toBe('');
    const svg = /<svg[^>]*>/.exec(btn)?.[0] ?? '';
    expect(svg).toContain('aria-hidden="true"');
    expect(svg).toContain('focusable="false"');
  });
  it('light theme uses a moon icon and the header leaves contrast to the OS', () => {
    expect(header).not.toContain('data-control="contrast"');
    expect(header).not.toContain('data-icon="contrast"');
    expect(tagOf(header, 'data-control="theme"')).toContain('data-icon="moon"');
  });
  it('a 44 px square hit area on every width, a visible focus ring, and a pressed look that is more than the icon', () => {
    const s = find(SHELL, '.shell-switch');
    expect(s?.get('width')).toBe('44px');
    expect(s?.get('height')).toBe('44px');
    expect(s?.get('padding')).toBe('0');
    expect(find(SHELL, '.shell-switch:focus-visible')?.get('outline')).toBe('var(--focus-width) solid var(--focus)');
    expect(find(SHELL, '.shell-switch[aria-pressed="true"]::before')?.get('opacity')).toBe('1');
    for (const r of rulesOf(read(SHELL)).filter((r) => r.selector.includes('shell-switch'))) {
      for (const k of ['width', 'height', 'min-height', 'min-width']) {
        const v = r.decls.get(k);
        if (v && /px$/.test(v)) expect(Number.parseFloat(v), `${r.at ?? ''} ${r.selector} ${k}`).toBeGreaterThanOrEqual(44);
      }
    }
  });
  it('forced colours: the pressed switch is drawn in the system highlight colours, the icon follows the text colour', () => {
    const fc = find(SHELL, '.shell-switch[aria-pressed="true"]', '@media (forced-colors: active)');
    expect(fc?.get('background')).toBe('Highlight');
    expect(fc?.get('color')).toBe('HighlightText');
    expect(fc?.get('forced-color-adjust')).toBe('none');
    // the wash layer would paint over the Highlight background (forced-color-adjust is inherited, so it keeps the light panel colour) and hide
    // the HighlightText icon: it is dropped in forced colours (seen in the first forced-colours still)
    expect(find(SHELL, '.shell-switch::before', '@media (forced-colors: active)')?.get('content')).toBe('none');
    expect(read('src/app/shell.tsx')).not.toMatch(/(fill|stroke)="#/);
  });
  it('the old dot and the printed words are gone from the sheet', () => {
    expect(read(SHELL)).not.toMatch(/shell-switch-dot|shell-switch-label/);
  });
});

describe('RV29: no demo chip in the header and no phone band; the footer line and the in-page notices stay', () => {
  for (const p of PATHS) {
    it(`${p}: the header has no demo label; the footer still says the data is fictional`, () => {
      const html = RENDERED.get(p)!;
      expect(html).not.toContain('data-demo-label');
      expect(textOf(headerOf(p)).toLowerCase()).not.toContain('fictional');
      const footer = /<footer[\s\S]*?<\/footer>/.exec(html)?.[0] ?? '';
      expect(textOf(footer)).toContain(P.data_label.short);
    });
  }
  it('the phone band and the chip have no style rule left', () => {
    expect(read(HEADER)).not.toContain('demo-label');
    expect(read('src/pages/shared/page.css')).not.toContain('demo-label');
  });
  it('the in-page notice of the Landing stays (the hero names the fictional demo world)', () => {
    const main = RENDERED.get('/')!.replace(/<header[\s\S]*?<\/header>/, '').replace(/<footer[\s\S]*?<\/footer>/, '');
    expect(textOf(main).toLowerCase()).toContain('fictional');
  });
});

describe('RV30: the GitHub mark on the right of the header, from one REPO_URL', () => {
  it('REPO_URL is one constant in the one config file: the public Relate repository, with no TODO left', () => {
    expect(REPO_URL).toBe('https://github.com/xlr8-source/veil-on-relate');
    expect(raw('src/pages/shared/config.ts')).not.toMatch(/TODO/);
  });
  it('no other source file spells a GitHub address: every link reads REPO_URL', () => {
    // A file walk, not git grep: the release gate runs this suite in a git archive copy with no .git. Binary files (a NUL byte) are skipped.
    const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.name === 'node_modules' ? [] : e.isDirectory() ? files(join(dir, e.name)) : e.isFile() ? [join(dir, e.name)] : []);
    const hits = files(join(WEB, 'src')).filter((f) => {
      const buf = readFileSync(f);
      return !buf.includes(0) && /github\.com\/xlr8/.test(buf.toString('utf-8'));
    }).map((f) => relative(REPO, f).split(sep).join('/')).sort();
    expect(hits.filter((f) => !/\.test\.tsx?$/.test(f))).toEqual(['web/src/pages/shared/config.ts']);
  });
  for (const p of PATHS) {
    it(`${p}: a monochrome GitHub mark link, last in the header tools, named "GitHub repository", opening in a new tab`, () => {
      const header = headerOf(p);
      const a = tagOf(header, 'data-link="github"');
      expect(a.startsWith('<a')).toBe(true);
      expect(a).toContain(`href="${REPO_URL}"`);
      expect(a).toContain('aria-label="GitHub repository"');
      expect(a).toContain('title="GitHub repository"');
      expect(a).toContain('target="_blank"');
      expect(/rel="([^"]*)"/.exec(a)?.[1]?.split(' ')).toContain('noopener');
      expect(textOf(a).trim()).toBe('');
      expect(a).toMatch(/<svg[^>]*viewBox="0 0 16 16"/);
      expect(a).toMatch(/<path[^>]*fill="currentColor"/);
      expect(header.indexOf('data-link="github"')).toBeGreaterThan(header.indexOf('data-control="theme"'));
    });
  }
  it('the same 44 px box and 20 px icon as the switches, with hover, press and a focus ring', () => {
    const g = find(SHELL, '.shell-gh');
    expect(g?.get('width')).toBe('44px');
    expect(g?.get('height')).toBe('44px');
    expect(find(SHELL, '.shell-gh:focus-visible')?.get('outline')).toBe('var(--focus-width) solid var(--focus)');
    expect(find(SHELL, '.shell-gh:hover')).toBeDefined();
    const header = headerOf('/');
    const icons = [...header.matchAll(/<svg[^>]*class="shell-icon"[^>]*>/g)].map((m) => m[0]);
    expect(icons.map((icon) => /data-icon="([^"]+)"/.exec(icon)?.[1])).toEqual(['moon', 'github']);
    for (const s of icons) { expect(s).toContain('width="20"'); expect(s).toContain('height="20"'); }
  });
  it('the report link, the clone point and the repo credit need a repository: hidden for the bare account, drawn now REPO_URL is the repository', () => {
    expect(repoOf('https://github.com/xlr8-source')).toBeNull();
    expect(repoOf('https://github.com/o/r')).toBe('https://github.com/o/r');
    expect(repoOf('https://github.com/o/r/')).toBe('https://github.com/o/r/');
    expect(PUBLIC_REPO).toBe(REPO_URL);
    expect(RENDERED.get('/')!).toContain('data-link="repo"');
    for (const p of PATHS) expect(RENDERED.get(p)!).toContain('data-footer="corrections"');
  });
  it('the pre-submit checklist has the line, and THIRD-PARTY.md names the mark, its source and its brand terms', () => {
    expect(readFileSync(join(REPO, 'docs', 'PRE-SUBMIT.md'), 'utf-8')).toContain('set REPO_URL to the public Relate repo');
    const tp = raw('THIRD-PARTY.md');
    expect(tp).toMatch(/GitHub mark[^\n]*\n?[^\n]*octicons/i);
    expect(tp).toMatch(/github\.com\/logos/);
  });
});
