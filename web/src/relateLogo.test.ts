// RV-R1 (owner REVIEW 1, RV4 / RV7 / RV12 / ALL, F4): One Relate logo file, reused wherever it is shown. It is the official lockup file from the relatedb.ai
// header, kept byte for byte, drawn as an image (never inline, never code-drawn), in both themes. These tests fail on any second Relate glyph or path in web/src, in the rendered pages, and (brandSwitch.test.ts) in the build.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { h } from 'preact';
import { renderToString, renderToStringAsync } from 'preact-render-to-string';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NO_FOLDER, needs } from './testing/brandPresence';
import { REPO, WEB } from './testing/contracts';

const FOLDER = join(WEB, 'brand-neo4j');
const LIGHT = 'relate-lockup-light.svg';
const SHA = '7b8704fdb33790c6f0230186e14a77c8504832df4da5aac8b68e94550684074c';
const BYTES = 12102;
const read = (p: string) => readFileSync(p, 'utf-8');
const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');

function* walk(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* walk(p);
    else yield p;
  }
}
const sources = [...walk(join(WEB, 'src'))].filter((f) => /\.(ts|tsx|css|html|svg)$/.test(f) && !/\.test\./.test(f));

describe('the one official Relate logo file', () => {
  it('the light file is the relatedb.ai header lockup byte for byte (sha256 and size); it is the saved original when that sits beside the tree', (ctx) => {
    needs(ctx, NO_FOLDER);
    const buf = readFileSync(join(FOLDER, LIGHT));
    expect(sha(buf)).toBe(SHA);
    expect(buf.length).toBe(BYTES);
    const saved = join(REPO, '.factory', 'relate-lockup-from-relatedb-ai.svg');
    if (existsSync(saved)) expect(readFileSync(saved).equals(buf)).toBe(true);
  });

  it('does not ship a locally recoloured lockup', (ctx) => {
    needs(ctx, NO_FOLDER);
    expect(existsSync(join(FOLDER, 'relate-lockup-dark.svg'))).toBe(false);
  });

  it('the folder holds the official lockup, the notices and the two Archie poses, and no logomark', (ctx) => {
    needs(ctx, NO_FOLDER);
    expect(readdirSync(FOLDER).sort()).toEqual(['LICENSE-relate-web-Apache-2.0.txt', 'NOTICE.md', 'SOURCES.json', 'archie-mascot.png', 'archie-relate-laptop.webp', LIGHT]);
  });

  it('SOURCES.json records the official logo with its source, checksum and size', (ctx) => {
    needs(ctx, NO_FOLDER);
    const rec = JSON.parse(read(join(FOLDER, 'SOURCES.json'))) as { files: Record<string, string | number>[] };
    const l = rec.files.find((f) => f.file === LIGHT)!;
    expect(l.url).toBe('https://relatedb.ai/');
    expect(l.sha256).toBe(SHA);
    expect(l.bytes).toBe(BYTES);
    expect(rec.files.some((f) => /logomark/.test(String(f.file)))).toBe(false);
  });

  it('the NOTICE and the root LICENSE exception name the official lockup', (ctx) => {
    needs(ctx, NO_FOLDER);
    const n = read(join(FOLDER, 'NOTICE.md')).replace(/\s+/g, ' ');
    expect(n).toContain(LIGHT);
    expect(n).not.toMatch(/logomark/i);
    expect(read(join(REPO, 'LICENSE'))).not.toMatch(/logomark/i);
  });

  it('the notice names the footer and the three Home slots', (ctx) => {
    needs(ctx, NO_FOLDER);
    const n = read(join(FOLDER, 'NOTICE.md')).replace(/\s+/g, ' ');
    expect(n).not.toMatch(/header credit/i);
    expect(n).toContain('drawn in the footer of every page and on the Landing in the strip under the hero, step 3 of the ownership example and the credits tile');
    expect(n).not.toMatch(/in words, with no image|credit Relate in words|Cypher card/);
    expect(n).not.toMatch(/[\u2013\u2014]/);
  });
});

describe('no second Relate glyph in the sources', () => {
  // read only when the folder is here (the public tree has none: the two tests that use it skip there, fix3)
  const paths = NO_FOLDER ? [] : [...read(join(FOLDER, LIGHT)).matchAll(/\sd="([^"]{60,})"/g)].map((m) => m[1]!.slice(0, 48));

  it('the lockup has path data to guard (the test is not vacuous)', (ctx) => {
    needs(ctx, NO_FOLDER);
    expect(paths.length).toBeGreaterThanOrEqual(5);
  });

  it('no source file (ts, tsx, css, html, svg in web/src) holds any path of the lockup, or the retired pixel logomark path', (ctx) => {
    needs(ctx, NO_FOLDER);
    for (const f of sources) {
      const t = read(f);
      for (const p of paths) expect(t, `${relative(WEB, f)} has a lockup path`).not.toContain(p);
      expect(t, relative(WEB, f)).not.toContain('M3 0h6v1h-6zM2 1h8v1h-8z');
    }
  });

  it('no source file names a logomark, builds the lockup inline (viewBox 0 1.1 258.53), or imports the lockup as raw text', () => {
    for (const f of sources) {
      const t = read(f);
      expect(t, relative(WEB, f)).not.toMatch(/logomark|lockup-mark|RELATE_LOCKUP|relate-by-neo4j-lockup/i);
      expect(t, relative(WEB, f)).not.toMatch(/viewBox=["'`]0 1\.1 258/);
    }
  });

  it('only brandAssets.ts, brand.ts and the logo component name the lockup files', () => {
    const users = sources.filter((f) => /relate-lockup-(light|dark)/.test(read(f))).map((f) => relative(join(WEB, 'src'), f)).sort();
    expect(users).toEqual(['brandAssets.ts']);
  });
});

describe('every Relate logo the pages draw is that file, as a currentColor mask (owner #710)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });
  const render = async (path: string) => {
    const { App } = await import('./app/shell');
    const { createFixtureBackend } = await import('./backend/fixture');
    return path === '/' ? renderToStringAsync(h(App, { backend: createFixtureBackend(), path })) : Promise.resolve(renderToString(h(App, { backend: createFixtureBackend(), path })));
  };
  // by the file name only: the checkout path may itself hold the word "relate" or "archie"
  // the lockup is a span whose --relate-src names the file; an <img> of it would stay black in dark mode, so none may exist
  const relateImgs = (html: string) => (html.match(/<span[^>]*--relate-src:[^>]*>/g) ?? []).filter((i) => /url\([^)]*\/[^)/]*relate[^)/]*\)/i.test(i));

  // The static render shows the example's loading state. The ready diagram is tested below.
  const logos = (html: string) => html.match(/<span[^>]*data-relate-logo[^>]*>/g) ?? [];
  const archies = (html: string) => (html.match(/<img[^>]*archie-(relate-laptop\.webp|mascot\.png)[^>]*>/g) ?? []).length;
  // path, lockup images, Archie stills (the Landing's pair figure and the chat panel on Explore keep him). Every page carries the footer logo (one); the Landing adds the strip under the hero and its credits tile (three).
  const PAGE_LOGOS: [string, number, number][] = [['/', 3, 1], ['/explore', 1, 1], ['/insights', 1, 0], ['/relate', 1, 0], ['/nope', 1, 0]];

  it.each(PAGE_LOGOS)('%s: exactly %i Relate logo(s) on the static render (the footer credit on every page, plus the credits tile on the Landing) and %i Archie still(s)', async (path, n, archie) => {
    const html = await render(path);
    expect(archies(html), 'Archie stills').toBe(archie);
    const imgs = logos(html);
    expect(imgs.length, imgs.join(' | ')).toBe(n);
    expect(relateImgs(html).length, 'every Relate image carries data-relate-logo').toBe(n);
    for (const i of imgs) expect(i, i).toMatch(/relate-lockup-light\.svg/);
    const header = /<header[\s\S]*?<\/header>/.exec(html)?.[0] ?? '';
    expect(logos(header).length, 'the header holds no Relate logo').toBe(0);
    expect(header, 'the header holds no credit piece').not.toContain('brand-credit');
    expect(header.replace(/<[^>]*>/g, ' '), 'the header says no "powered by" in words').not.toMatch(/powered by/i);
    expect(logos(/<footer[\s\S]*?<\/footer>/.exec(html)?.[0] ?? '').length, 'the footer holds the one credit logo').toBe(1);
    if (path === '/') {
      const tile = /data-credit="relate"[\s\S]*?data-credit="neo4j"/.exec(html)?.[0] ?? '';
      expect(logos(tile).length, 'the credits tile').toBe(1);
      expect(html).toContain('data-lockup="relate"');
    }
    expect(html, 'no Cypher badge any more').not.toContain('data-relate-badge');
    // never an inline drawing of it
    expect(html).not.toMatch(/lockup-mark|landing-t1-lockup"[^>]*>\s*<svg|<svg[^>]*viewBox="0 1\.1 /);
    expect(html).not.toContain('M441.531 280.458');
    expect(html).not.toMatch(/logomark/i);
  });

  it('the Cypher card holds no Relate logo and no badge (#667: the footer is the one credit)', async () => {
    const { parseUiPayload } = await import('./contracts/ui');
    const { exampleFiles } = await import('./testing/contracts');
    const { GenUiPayload } = await import('./genui/render');
    const { createActionHub } = await import('./genui/actions');
    const payload = parseUiPayload(exampleFiles('ui').find((f) => f.name === 'cypher_block.json')!.data);
    const card = renderToString(h(GenUiPayload, { payload, hub: createActionHub({ graph: null, base: payload.sync }), applySync: false }));
    expect(logos(card).length).toBe(0);
    expect(card).not.toMatch(/data-relate-badge|brand-credit|powered by/);
  });

  it('the lockup has four call sites, including the ready ownership diagram', () => {
    const SRC = join(WEB, 'src');
    const users = sources
      .map((f) => ({ f: relative(SRC, f), n: (read(f).match(/<RelateLogo\b/g) ?? []).length }))
      .filter((u) => u.n > 0 && u.f !== 'RelateLogo.tsx')
      .map((u) => `${u.f}:${u.n}`)
      .sort();
    expect(users).toEqual(['app/shell.tsx:1', 'pages/landing/Diagram.tsx:1', 'pages/landing/Landing.tsx:2']);
  });

  it('the diagram stage uses the same official Relate file as the footer', async () => {
    const { Diagram, diagramData } = await import('./pages/landing/Diagram');
    const { createFixtureBackend } = await import('./backend/fixture');
    const { createActionHub, EMPTY_SYNC } = await import('./genui');
    const b = createFixtureBackend();
    const data = diagramData(await b.replay('fixture-owners-1'))!;
    const html = renderToString(h(Diagram, { data, real: false, health: null, hub: createActionHub({ graph: null, base: EMPTY_SYNC }) }));
    const at = html.indexOf('data-art="relate"');
    const stage = html.slice(html.indexOf('>', at) + 1, html.indexOf('</li>', at));
    expect(logos(stage)).toHaveLength(1);
    expect(logos(stage)[0]).toMatch(/relate-lockup-light\.svg/);
    expect(logos(stage)[0]).toContain('aria-label="Relate by Neo4j"');
    expect(stage).not.toMatch(/<svg|<path/);
  });

  it('Explore (the graph page): the footer credit at the bottom is the logo alone, one image, no words, no inline svg (#667)', async () => {
    const html = await render('/explore');
    const footer = /<footer[\s\S]*?<\/footer>/.exec(html)?.[0] ?? '';
    expect(footer).not.toMatch(/powered by/i);
    expect(footer).not.toMatch(/<svg/);
    expect(logos(footer).length).toBe(1);
    expect(footer.match(/<img/g)?.length ?? 0).toBe(0);
  });

  it('switch off: no Relate image anywhere, the slots stay empty', async () => {
    vi.stubGlobal('__BRAND__', false);
    vi.resetModules();
    const html = await render('/');
    expect(relateImgs(html).length).toBe(0);
    expect(html).not.toMatch(/relate-lockup/);
  });
});
