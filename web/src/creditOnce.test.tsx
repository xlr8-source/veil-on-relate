// CREDIT-ONCE (owner #667, 27 Nov): the footer credit is the Relate logo ALONE, the link to relatedb.ai. No visible "powered by" words on any
// page, no second credit beside it: the hero lockup, the Cypher card badge and the footer's words are gone; the credits tile on the Landing keeps
// its content. "powered by Relate" survives only as accessible names (the home link, the page title), which these tests do not count as visible.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { renderToStringAsync } from 'preact-render-to-string';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WEB } from './testing/contracts';
import { textOf } from './pages/testkit';

const PATHS = ['/', '/?hero=off', '/explore', '/insights', '/relate', '/nope'];
const read = (p: string) => readFileSync(p, 'utf-8');
const footerOf = (html: string) => /<footer[\s\S]*?<\/footer>/.exec(html)?.[0] ?? '';
const logos = (html: string) => html.match(/<span[^>]*data-relate-logo[^>]*>/g) ?? [];
function* walk(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* walk(p);
    else yield p;
  }
}

async function render(path: string): Promise<string> {
  const { App } = await import('./app/shell');
  const { createFixtureBackend } = await import('./backend/fixture');
  return renderToStringAsync(<App backend={createFixtureBackend()} path={path} />);
}

describe('credit once: the footer is the Relate logo alone', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('no page shows the words "powered by" (the accessible names are attributes, not text)', async () => {
    for (const p of PATHS) {
      const html = await render(p);
      expect(textOf(html), p).not.toMatch(/powered by/i);
      // no visible words either way round: the credit text itself is not drawn next to the logo
      expect(textOf(footerOf(html)), p).not.toMatch(/Relate by Neo4j/);
    }
  });

  it('the footer of every page: one link to relatedb.ai whose only content is the Relate logo, named "Relate by Neo4j"', async () => {
    const { CREDIT_TEXT, CREDIT_URL } = await import('./brand');
    expect(CREDIT_TEXT).toBe('Relate by Neo4j');
    for (const p of PATHS) {
      const footer = footerOf(await render(p));
      const link = /<a[^>]*class="credit"[^>]*>[\s\S]*?<\/a>/.exec(footer)?.[0] ?? '';
      expect(link, p).toContain(`href="${CREDIT_URL}"`);
      expect(link, p).toContain('rel="noopener noreferrer"');
      expect(link.replace(/<img[^>]*>/g, '').replace(/<[^>]*>/g, '').trim(), `${p}: the link holds no words`).toBe('');
      const imgs = logos(link);
      expect(imgs.length, p).toBe(1);
      expect(imgs[0], p).toContain(`aria-label="${CREDIT_TEXT}"`);
      expect(imgs[0], p).toMatch(/relate-lockup-light\.svg/);
      expect(logos(footer).length, `${p}: one logo in the whole footer`).toBe(1);
      expect(footer.match(/relatedb\.ai/g)?.length, `${p}: one credit link`).toBe(1);
    }
  });

  it('the footer order: the source line, "About the data" and the download, the logo at the end of that row, the trademark line last', async () => {
    const footer = footerOf(await render('/explore'));
    const at = (s: string) => footer.indexOf(s);
    const marks = [at('data-footer="data-label"'), at('data-footer-link="about"'), at('href="/data/demo/relate-demo.rl"'), at('class="credit"'), at('class="credit-trademark"')];
    expect(marks.every((m) => m > 0), marks.join(',')).toBe(true);
    expect([...marks].sort((a, b) => a - b)).toEqual(marks);
    expect(textOf(footer).endsWith('Not endorsed by Neo4j.')).toBe(true);
  });

  it('switch off: no brand file, so the credit link is its name in plain words (no "powered by"), the trademark line is gone', async () => {
    vi.stubGlobal('__BRAND__', false);
    vi.resetModules();
    for (const p of PATHS) {
      const html = await render(p);
      const footer = footerOf(html);
      expect(logos(html).length, p).toBe(0);
      expect(footer, p).not.toMatch(/<img/);
      expect(textOf(footer), p).toMatch(/Relate by Neo4j/);
      expect(textOf(html), p).not.toMatch(/powered by/i);
    }
  });

  it('the Cypher card and the hero lockup carry no credit of their own (the footer is the credit)', async () => {
    const html = await render('/');
    expect(html).not.toMatch(/data-hero-credit|landing-lockup-credit|landing-lockup-rule|data-relate-badge|brand-credit/);
    const explore = await render('/explore');
    expect(explore).not.toMatch(/data-relate-badge|brand-credit/);
  });

  it('no stylesheet or component keeps the retired credit pieces', () => {
    for (const f of walk(join(WEB, 'src'))) {
      if (/\.test\.[tj]sx?$/.test(f) || !/\.(tsx?|css)$/.test(f)) continue;
      const src = read(f).replace(/\/\*[\s\S]*?\*\//g, '');
      expect(src, relative(WEB, f)).not.toMatch(/brand-credit|PoweredBy|data-relate-badge|landing-lockup-credit|landing-lockup-rule|data-hero-credit/);
    }
  });

  it('the credit link keeps a 44 px tap target on a phone', () => {
    const css = read(join(WEB, 'src', 'theme', 'header.css')).replace(/\/\*[\s\S]*?\*\//g, '');
    expect(css).toMatch(/@media \(max-width: 480px\)[\s\S]*\.credit\s*\{\s*min-height:\s*44px/);
  });
});

// ORBIT RULING 28 Nov item 2 (same spirit as D-62 point 4: no repeated powered-by marks): the force-graph library (MIT) is credited in
// web/THIRD-PARTY.md, the licence record, and on no page: no wordmark tile on the Landing's stack wall, no name in any page's text or markup.
// The Built on Relate page the ruling allows it on is gone (How it works and About replaced it), so the record is the one credit.
describe('force-graph is credited once, in the licence record, never on a page', () => {
  afterEach(() => { vi.resetModules(); });

  it('no page names it, in its text or its markup (the Landing wall included)', async () => {
    for (const p of [...PATHS, '/how-it-works', '/about']) expect(await render(p), p).not.toMatch(/force-?graph/i);
  });

  it('web/THIRD-PARTY.md keeps its MIT credit', () => {
    expect(read(join(WEB, 'THIRD-PARTY.md'))).toMatch(/^\| force-graph \| [^|]+ \| MIT \|$/m);
  });
});
