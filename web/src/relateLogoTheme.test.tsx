// HOME-FIX-3 (owner #710): the official Relate lockup (fill="currentColor") is drawn in the theme's text colour at every spot, in light AND dark.
// An <img> cannot inherit currentColor (it stays black), and HOME-FIX put the image on a white plate. Now the SAME unmodified file is a CSS mask over a
// box whose background is currentColor: no plate, no recolour of the file, no inline copy of its path data (relateLogo.test.ts and brandSwitch.test.ts keep that pinned).
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { h } from 'preact';
import { renderToString, renderToStringAsync } from 'preact-render-to-string';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LOGO_RATIO } from './brandAssets';
import { NO_FOLDER, needs } from './testing/brandPresence';
import { WEB } from './testing/contracts';

const FILE = join(WEB, 'brand-neo4j', 'relate-lockup-light.svg');
const read = (p: string) => readFileSync(p, 'utf-8');
const strip = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, '');
const css = (rel: string) => strip(read(join(WEB, 'src', rel)));
const HEADER = css('theme/header.css');
const LANDING = css('pages/landing/landing.css');
const TOKENS = read(join(WEB, 'src', 'theme', 'tokens.css'));

function* walk(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* walk(p);
    else yield p;
  }
}
const allCss = [...walk(join(WEB, 'src'))].filter((f) => f.endsWith('.css'));

/** The declarations of the one rule whose selector list contains `sel` exactly (outside any @media). */
function rule(src: string, sel: string): string {
  const flat = src.replace(/@media[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '');
  for (const m of flat.matchAll(/([^{}]+)\{([^{}]*)\}/g)) if (m[1]!.split(',').map((s) => s.trim()).includes(sel)) return m[2]!;
  return '';
}
const lum = (hex: string) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};
/** A token's value inside the first block whose selector matches `block`. */
const token = (block: RegExp, name: string) => {
  const at = TOKENS.search(block);
  expect(at, String(block)).toBeGreaterThan(-1);
  return new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`).exec(TOKENS.slice(at))![1]!;
};

describe('the file is the official one, unchanged', () => {
  it('its sha256 is the one SOURCES.json records (the bytes were not touched to make it themeable)', (ctx) => {
    needs(ctx, NO_FOLDER);
    const rec = JSON.parse(read(join(WEB, 'brand-neo4j', 'SOURCES.json'))) as { files: { file: string; sha256: string; bytes: number }[] };
    const l = rec.files.find((f) => f.file === 'relate-lockup-light.svg')!;
    const buf = readFileSync(FILE);
    expect(createHash('sha256').update(buf).digest('hex')).toBe(l.sha256);
    expect(buf.length).toBe(l.bytes);
    expect(read(FILE)).toContain('currentColor');
    expect(read(FILE)).not.toMatch(/fill="#(?!none)/i);
  });
});

describe('the CSS: a currentColor mask of the unmodified file, no plate', () => {
  const base = rule(HEADER, '.relate-logo');
  it('the one base rule paints a currentColor background through a mask of the file, scaled by the file ratio', () => {
    expect(base).not.toBe('');
    expect(base).toMatch(/background-color:\s*currentColor/);
    expect(base).toMatch(/mask-image:\s*var\(--relate-src\)/);
    expect(base).toMatch(/-webkit-mask-image:\s*var\(--relate-src\)/);
    expect(base).toMatch(/mask-size:\s*contain/);
    expect(base).toMatch(/mask-repeat:\s*no-repeat/);
    expect(base).toMatch(/aspect-ratio:\s*258\.53 \/ 33\.2/);
    const vb = /viewBox="[\d.]+ [\d.]+ ([\d.]+) ([\d.]+)"/.exec(read(FILE))!;
    expect(Number(vb[1]) / Number(vb[2]), 'LOGO_RATIO is the ratio of the file\'s own viewBox').toBeCloseTo(LOGO_RATIO, 10);
    expect(base).not.toMatch(/filter|opacity|box-shadow/);
  });

  it('the logo colour is the theme text colour (a token, so it follows data-theme), not a literal', () => {
    expect(base).toMatch(/(^|[\s;])color:\s*var\(--text\)/);
    expect(base).not.toMatch(/#[0-9a-f]{3,6}\b|white|rgb/i);
  });

  it('forced colours keep the mask painted (the background would be overridden to Canvas and the logo would vanish)', () => {
    expect(base).toMatch(/forced-color-adjust:\s*none/);
  });

  it('no stylesheet puts a plate behind the logo: no white or opaque background on [data-relate-logo] or any lockup class', () => {
    for (const f of allCss) {
      const t = strip(read(f));
      for (const m of t.matchAll(/([^{}]*(?:relate-logo|credit-img|landing-strip-logo|landing-strip-lockup|landing-t1-logo|landing-t1-lockup|relate-plate)[^{}]*)\{([^{}]*)\}/g)) {
        const body = m[2]!;
        const where = `${relative(WEB, f)}: ${m[1]!.trim()}`;
        if (m[1]!.trim() === '.relate-logo') continue; // the bare rule is held by the test below: one rule, in header.css, currentColor only
        expect(body, where).not.toMatch(/background(-color)?:/);
        expect(body, where).not.toMatch(/\bfilter:|invert\(/);
      }
      expect(t, relative(WEB, f)).not.toMatch(/\[data-theme="dark"\]\s*\[data-relate-logo\]/);
      expect(t, relative(WEB, f)).not.toMatch(/relate-plate|logo-plate|landing-t1-plate/);
    }
  });

  it('the bare .relate-logo rule is ONE rule, in header.css, and its only background is currentColor (a later white one anywhere would fail here)', () => {
    const bare: { where: string; body: string }[] = [];
    for (const f of allCss) {
      for (const m of strip(read(f)).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        if (m[1]!.split(',').some((s) => s.trim() === '.relate-logo')) bare.push({ where: relative(WEB, f), body: m[2]! });
      }
    }
    expect(bare.map((b) => b.where), 'exactly one bare .relate-logo rule across all stylesheets').toEqual([join('src', 'theme', 'header.css')]);
    const backgrounds = [...bare[0]!.body.matchAll(/background[\w-]*:\s*([^;]+)/g)].map((m) => m[0].replace(/\s+/g, ' ').trim());
    expect(backgrounds).toEqual(['background-color: currentColor']);
    expect(bare[0]!.body).not.toMatch(/\bfilter:|invert\(/);
  });

  it('dark theme: the text token is a light colour on the dark panel, so the logo reads (>= 4.5:1); light theme: dark text on the light panel', () => {
    const lightText = token(/\[data-theme="light"\]\s*\{/, 'text');
    const lightPanel = token(/\[data-theme="light"\]\s*\{/, 'p1');
    const darkBlock = /\[data-theme="dark"\]\s*\{/;
    const darkText = token(darkBlock, 'text');
    const darkPanel = token(darkBlock, 'p1');
    expect(lum(darkText), 'dark text is light').toBeGreaterThan(0.6);
    expect(lum(lightText), 'light text is dark').toBeLessThan(0.1);
    expect(contrast(darkText, darkPanel)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(lightText, lightPanel)).toBeGreaterThanOrEqual(4.5);
  });
});

describe('the markup at every lockup spot', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });
  const render = async (path: string) => {
    const { App } = await import('./app/shell');
    const { createFixtureBackend } = await import('./backend/fixture');
    return path === '/' ? renderToStringAsync(h(App, { backend: createFixtureBackend(), path })) : renderToString(h(App, { backend: createFixtureBackend(), path }));
  };
  const logos = (html: string) => html.match(/<[a-z]+[^>]*data-relate-logo[^>]*>/g) ?? [];

  it.each([['/', 3], ['/explore', 1], ['/insights', 1]] as [string, number][])('%s: %i lockup box(es), each a mask of the file in the text colour, none an <img>, none on a plate', async (path, n) => {
    const html = await render(path);
    const found = logos(html);
    expect(found.length, found.join(' | ')).toBe(n);
    for (const el of found) {
      expect(el, el).toMatch(/^<span\b/);
      expect(el, el).toMatch(/--relate-src:\s*url\((?:&quot;|\")[^)]*brand-neo4j\/relate-lockup-light\.svg(?:&quot;|\")\)/);
      expect(el, el).toMatch(/--relate-w:\s*\d+px/);
      expect(el, el).toMatch(/--relate-h:\s*\d+px/);
      expect(el, el).not.toMatch(/plate|white|#fff|background|filter/i);
    }
    expect(html, 'the file is never an <img> any more (an img cannot inherit currentColor)').not.toMatch(/<img[^>]*relate-lockup/);
    expect(html).not.toMatch(/landing-t1-plate|relate-plate|logo-plate/);
    expect(html).not.toContain('M441.531 280.458');
  });

  it('the footer credit keeps its name for assistive tech ("Relate by Neo4j"); the strip is decorative', async () => {
    const html = await render('/');
    const footer = /<footer[\s\S]*?<\/footer>/.exec(html)?.[0] ?? '';
    const [mark] = logos(footer);
    expect(mark).toMatch(/role="img"/);
    expect(mark).toMatch(/aria-label="Relate by Neo4j"/);
    const strip = /data-section="relate-strip"[\s\S]*?<\/div>/.exec(html)?.[0] ?? '';
    expect(logos(strip)[0]).toMatch(/aria-hidden="true"/);
    expect(logos(strip)[0]).not.toMatch(/role="img"/);
  });

  it('switch off: no lockup box anywhere', async () => {
    vi.stubGlobal('__BRAND__', false);
    vi.resetModules();
    const html = await render('/');
    expect(logos(html).length).toBe(0);
    expect(html).not.toMatch(/relate-lockup|--relate-src/);
  });
});

// HOME-FIX-3 round 2: the credits-card logo was 0 x 0. The mask box has no intrinsic size (an <img> had one), so `width: 100%; height: auto` inside a card slot that
// is itself as wide as its content (a column flex item, align-items: flex-start) resolved to 0 wide and 0 high. jsdom cannot lay anything out, so this holds the
// CAUSE in the stylesheets; the real bounding box is held in e2e/landing-no-wasm.spec.mjs (Chromium, light and dark, 1440 and 390).
describe('the credits-card logo has a size of its own (it is never sized by its parent)', () => {
  const sized = [...LANDING.matchAll(/([^{}]*\.landing-t1-(?:lockup|logo|mark)[^{}]*)\{([^{}]*)\}/g)].map((m) => ({ sel: m[1]!.trim(), body: m[2]! }));
  it('there are rules for the slot, so the check below is not vacuous', () => {
    expect(sized.map((r) => r.sel).filter((s) => /landing-t1-(lockup|mark)\b/.test(s)).length).toBeGreaterThan(1);
  });
  it('no rule on the lockup, the logo or the slot gives it a percentage width, a min() of one, or height: auto (all resolve to 0 against a content-sized slot)', () => {
    for (const r of sized) {
      expect(r.body, r.sel).not.toMatch(/(?<![-\w])width:\s*(?:[\d.]+%|min\([^;]*%)/);
      expect(r.body, r.sel).not.toMatch(/(?<![-\w])height:\s*auto/);
    }
  });
  it('the box takes explicit width and height from the base rule (--relate-w by --relate-h)', () => {
    const base = rule(HEADER, '.relate-logo');
    expect(base).toMatch(/(?<![-\w])width:\s*var\(--relate-w\)/);
    expect(base).toMatch(/(?<![-\w])height:\s*var\(--relate-h\)/);
  });
  it('on a narrow card the logo may shrink (max-width: 100% on the lockup and the logo) and the slot is not a zero-width flex item', () => {
    expect(rule(LANDING, '.landing-t1-lockup')).toMatch(/max-width:\s*100%/);
    expect(rule(LANDING, '.landing-t1-lockup .landing-t1-logo')).toMatch(/max-width:\s*100%/);
    const mark = rule(LANDING, '.landing-t1-mark');
    expect(mark).not.toMatch(/(?<![-\w])width:\s*0|flex:\s*0 0 0|flex-basis:\s*0/);
  });
});
