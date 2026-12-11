// The credits wall (owner H5, H6) against the truth: every tier-2 tool is really in the build (web/package.json or pyproject.toml), npm
// licences match THIRD-PARTY.md, the groups match stack.ts scopes, and every logo drawn is an official file kept byte for byte with its
// source, fetch time, sha256 and terms in logos/SOURCES.json. A tool with no file is shown by name only (never a redrawn logo).
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { NO_LOGO, needs } from '../../testing/brandPresence';
import { REPO, WEB, readJson } from '../../testing/contracts';
import { WALL } from './logos';
import { STACK } from './stack';

const DIR = join(WEB, 'src/pages/landing/logos');
const pkg = readJson(join(WEB, 'package.json')) as { dependencies: Record<string, string>; devDependencies: Record<string, string> };
const pyproject = readFileSync(join(REPO, 'pyproject.toml'), 'utf-8');
const md = readFileSync(join(WEB, 'THIRD-PARTY.md'), 'utf-8');
const rows = new Map([...md.matchAll(/^\| (\S+) \| (\S+) \| ([^|]+?) \|$/gm)].map((m) => [m[1]!, m[3]!]));
const sources = JSON.parse(readFileSync(join(DIR, 'SOURCES.json'), 'utf-8')) as { files: { file: string; url: string; fetched_utc: string; sha256: string; bytes: number; terms: string }[] };

describe('the credits wall', () => {
  it('every tool is really in the build: an npm dependency, or Python and a Python requirement (Preact, not React)', () => {
    for (const w of WALL) {
      const inNpm = w.pkg in pkg.dependencies || w.pkg in pkg.devDependencies;
      const inPy = w.pkg === 'python' ? /requires-python/.test(pyproject) : new RegExp(`"${w.pkg}==`).test(pyproject);
      expect(inNpm || inPy, w.pkg).toBe(true);
    }
    expect(WALL.some((w) => /react/i.test(w.name) && w.pkg !== 'preact')).toBe(false);
  });

  it('npm licences match THIRD-PARTY.md; the page group is exactly the stack.ts page scope, minus relate-wasm (credited above the wall, RV14)', () => {
    for (const w of WALL) if (w.licence) expect(rows.get(w.pkg), w.pkg).toBe(w.licence);
    // R1 W3: relate-wasm is page code now (the tab runtime starts it), so it is in the page scope; it has no tile (RV14), Relate is the big logo above.
    expect(STACK.find((s) => s.name === '@relate/relate-wasm')?.scope).toBe('page');
    // force-graph ships in the page too but has no tile: its credit is web/THIRD-PARTY.md (ORBIT RULING 28 Nov item 2, creditOnce.test.tsx)
    expect(WALL.filter((w) => w.group === 'page').map((w) => w.pkg).sort()).toEqual(STACK.filter((s) => s.scope === 'page' && s.name !== '@relate/relate-wasm' && s.tile !== false).map((s) => s.name).sort());
  });

  it('RV14: the wall has two groups (page 4, tools 5) and no Relate tile: Relate and Neo4j are credited above with the big logos', () => {
    expect(WALL.map((w) => w.group).filter((g, i, a) => a.indexOf(g) === i)).toEqual(['page', 'tools']);
    expect(WALL.filter((w) => w.group === 'page').length).toBe(4);
    expect(WALL.filter((w) => w.group === 'tools').length).toBe(5);
    expect(WALL.some((w) => w.pkg === '@relate/relate-wasm' || /relate/i.test(w.name))).toBe(false);
    expect(WALL.every((w) => !('relate' in w))).toBe(true);
  });

  it('every logo file is recorded in SOURCES.json with URL, time, sha256, size and terms, and its bytes match', (ctx) => {
    needs(ctx, NO_LOGO);
    const files = readdirSync(DIR).filter((f) => !/\.(json|md)$/.test(f)).sort();
    expect(files).toEqual(sources.files.map((f) => f.file).sort());
    for (const f of sources.files) {
      const buf = readFileSync(join(DIR, f.file));
      expect(createHash('sha256').update(buf).digest('hex'), f.file).toBe(f.sha256);
      expect(buf.length, f.file).toBe(f.bytes);
      expect(f.url, f.file).toMatch(/^https:\/\//);
      expect(f.fetched_utc, f.file).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/);
      expect(f.terms.length, f.file).toBeGreaterThan(40);
    }
    for (const w of WALL) if (w.logo) expect(sources.files.map((f) => f.file), w.name).toContain(w.logo.file);
  });

  it('the logo files sit outside the brand switch folder and carry their own notice', () => {
    const notice = readFileSync(join(DIR, 'NOTICE.md'), 'utf-8');
    expect(notice).toMatch(/not covered by this repository's licence/);
    expect(notice).toMatch(/Python Software Foundation/);
  });
});

describe('the licence exception covers the folder', () => {
  it('the root LICENSE lists this folder once as not covered, and names every logo in it', () => {
    const lic = readFileSync(join(REPO, 'LICENSE'), 'utf-8');
    const lines = lic.split('\n').filter((l) => l.includes('web/src/pages/landing/logos/'));
    expect(lines.length).toBe(1);
    expect(lines[0]).toMatch(/not covered by this licence/i);
    expect(lines[0]).toContain('(Python, TypeScript, Preact, sigma.js, D3, Vite, Vitest and pytest; the Neo4j logo is in the private working repo only, not in the public repo)');
    expect(lic).toContain('MIT License');
  });

  it('the NOTICE says the tool logos are kept unchanged and not covered, and the Relate lockup now lives in web/brand-neo4j/', () => {
    const n = readFileSync(join(DIR, 'NOTICE.md'), 'utf-8').replace(/\s+/g, ' ');
    expect(n).toMatch(/not covered by this repository's licence/);
    expect(n).toMatch(/No logo here suggests that its owner endorses VEIL/);
    expect(n).toContain('web/brand-neo4j/');
    expect(n).not.toContain('relate-by-neo4j-lockup');
    for (const f of ['vite-logo.svg', 'vitest-logo.svg', 'd3-logo.svg', 'pytest-logo.svg', 'preact-logo.svg', 'sigma-logo.svg']) expect(n, f).toContain(f);
  });
});

const NEO4J = { file: 'neo4j-logo.svg', sha256: '47ef2925035bfc097a4f429830a0a8836591d9afcc7f1095457386dd28184885', bytes: 2474, url: 'https://dist.neo4j.com/wp-content/uploads/20230926084108/Logo_FullColor_RGB_TransBG.svg' };

describe('the Neo4j logo (owner order: the logo from neo4j.com, unmodified)', () => {
  const buf = () => readFileSync(join(DIR, NEO4J.file));
  it('is the file neo4j.com serves for its header, byte for byte: sha256 and size equal the recorded original, in the folder and in SOURCES.json', (ctx) => {
    needs(ctx, NO_LOGO);
    expect(createHash('sha256').update(buf()).digest('hex')).toBe(NEO4J.sha256);
    expect(buf().length).toBe(NEO4J.bytes);
    const rec = sources.files.find((f) => f.file === NEO4J.file)!;
    expect(rec.url).toBe(NEO4J.url);
    expect(rec.sha256).toBe(NEO4J.sha256);
    expect(rec.bytes).toBe(NEO4J.bytes);
    expect(rec.fetched_utc).toMatch(/^2026-11-15T\d\d:\d\d:\d\dZ$/);
    expect(rec.terms).toMatch(/Neo4j Trademark Policy/);
  });

  it('is the full-colour file as served: two brand colours (#231F20, #014063), not recoloured, not turned into currentColor', (ctx) => {
    needs(ctx, NO_LOGO);
    const t = buf().toString('utf-8');
    expect(t).toMatch(/^<\?xml/);
    expect(t).toContain('.st0{fill:#231F20;}');
    expect(t).toContain('.st1{fill:#014063;}');
    expect(t).not.toMatch(/currentColor/);
    expect(t).not.toMatch(/<image|<script|<filter/);
  });

  it('the NOTICE names it, with the terms, and says no endorsement', () => {
    const n = readFileSync(join(DIR, 'NOTICE.md'), 'utf-8').replace(/\s+/g, ' ');
    expect(n).toContain(NEO4J.file);
    expect(n).toContain('dist.neo4j.com');
    expect(n).toMatch(/Neo4j Trademark Policy/);
    expect(n).toMatch(/No logo here suggests that its owner endorses VEIL/);
  });

  it('SOURCES.json no longer lists the Neo4j logo as left out', () => {
    const all = JSON.parse(readFileSync(join(DIR, 'SOURCES.json'), 'utf-8')) as { left_out: { name: string }[] };
    expect(all.left_out.map((l) => l.name)).not.toContain('Neo4j');
    expect(readFileSync(join(DIR, 'SOURCES.json'), 'utf-8')).not.toMatch(/BLOCKED-F6/);
  });
});

describe('THIRD-PARTY.md lists every logo the Landing shows', () => {
  it('has an entry for the Relate by Neo4j lockup files, the Neo4j logo, and every tool logo, each with source, terms and path', () => {
    const t = md.replace(/\s+/g, ' ');
    for (const f of ['relate-lockup-light.svg', 'neo4j-logo.svg', 'python-logo-only.svg', 'ts-logo-128.svg', ...STACK_FILES]) expect(t, f).toContain(f);
    for (const u of ['https://vite.dev/logo.svg', 'https://vitest.dev/logo.svg', 'https://d3js.org/logo.svg', 'pytest-dev/pytest', 'preactjs/preact', 'jacomyal/sigma.js']) expect(t, u).toContain(u);
    expect(t).toContain('web/src/pages/landing/logos/');
    expect(t).toContain('https://relatedb.ai/');
    expect(t).toContain('dist.neo4j.com');
    expect(t).toMatch(/Neo4j Trademark Policy/);
    expect(t).toMatch(/PSF Trademark Usage Policy/);
    expect(t).toMatch(/typescriptlang\.org\/branding/);
  });
});

describe('RV-R4 fix1 F5: THIRD-PARTY.md does not say the stack wall shows the Relate lockup (RV14 took the Relate tile out)', () => {
  it('no sentence of it says relate-wasm shows the Relate lockup', () => {
    expect(md.replace(/\s+/g, ' ')).not.toMatch(/relate-wasm shows the Relate lockup/);
  });
});

const STACK_FILES = ['vite-logo.svg', 'vitest-logo.svg', 'd3-logo.svg', 'pytest-logo.svg', 'preact-logo.svg', 'sigma-logo.svg'];

describe('RV9: every stack item has its official logo, or a recorded clean wordmark', () => {
  const rec = JSON.parse(readFileSync(join(DIR, 'SOURCES.json'), 'utf-8')) as {
    files: { file: string; name: string; url: string; licence?: string; sha256: string }[];
    wordmarks: { pkg: string; status: string; why: string }[];
  };

  it('every WALL item is a logo file of this folder or a wordmark SOURCES.json records with its reason', () => {
    for (const w of WALL) {
      const wordmark = rec.wordmarks.find((m) => m.pkg === w.pkg);
      const kinds = [w.logo ? 1 : 0, w.wordmark ? 1 : 0];
      expect(kinds.reduce((a, b) => a + b, 0), `${w.name}: exactly one of logo, wordmark`).toBe(1);
      if (w.wordmark) {
        expect(wordmark, `${w.name} wordmark is recorded`).toBeDefined();
        expect(wordmark!.why.length, w.name).toBeGreaterThan(80);
      }
    }
    // the ones the owner named, plus the rest of stack.ts, all have a real file
    for (const n of ['Vitest', 'pytest', 'Preact', 'sigma.js', 'd3-force', 'Vite', 'TypeScript', 'Python']) expect(WALL.find((w) => w.name === n)?.logo, n).not.toBeNull();
  });

  it('every file is an official one with its source URL, a licence line, a sha256 that matches the bytes, and a trusted host', () => {
    for (const f of STACK_FILES) {
      const r = rec.files.find((x) => x.file === f)!;
      expect(r, f).toBeDefined();
      expect(r.url, f).toMatch(/^https:\/\/(vite\.dev|vitest\.dev|d3js\.org|raw\.githubusercontent\.com\/(pytest-dev|preactjs|jacomyal)\/)/);
      expect(r.licence, f).toMatch(/MIT|ISC/);
      expect(createHash('sha256').update(readFileSync(join(DIR, f))).digest('hex'), f).toBe(r.sha256);
    }
    for (const r of rec.files) expect(r.licence, r.file).toBeTruthy();
  });

  it('files are plain images: no script, no event handler, no embedded raster, no external reference', () => {
    for (const f of STACK_FILES) {
      const t = readFileSync(join(DIR, f), 'utf-8');
      expect(t, f).not.toMatch(/<script|\son[a-z]+=|<image|<foreignObject|href="https?:/i);
    }
  });

  it('the wordmark (graphology) is one consistent style: a class with the display face, no drawn path, and the SOURCES entry says so', () => {
    const w = WALL.filter((x) => x.wordmark);
    expect(w.map((x) => x.pkg)).toEqual(['graphology']);
    const css = readFileSync(join(WEB, 'src/pages/landing/landing.css'), 'utf-8');
    const rule = /\.landing-tile-wordmark\s*\{([^}]*)\}/.exec(css);
    expect(rule, 'wordmark rule').not.toBeNull();
    expect(rule![1]).toMatch(/font-family:\s*var\(--font-display\)/);
    expect(rec.wordmarks.find((m) => m.pkg === 'graphology')!.why).toMatch(/wordmark/i);
    // RV14: the relate-wasm row is dropped with its tile; the only wordmark SOURCES.json records is graphology
    expect(rec.wordmarks.map((m) => m.pkg)).toEqual(['graphology']);
  });

  it('logos sit in a fixed row of the tile (same height, every tile), so the names line up across the wall', () => {
    const css = readFileSync(join(WEB, 'src/pages/landing/landing.css'), 'utf-8');
    expect(/\.landing-tile\s*\{[^}]*flex-direction:\s*column/.test(css)).toBe(true);
    expect(/\.landing-tile-logo\s*\{[^}]*height:\s*32px[^}]*width:\s*auto/.test(css)).toBe(true);
    expect(/\.landing-tile-art\s*\{[^}]*height:\s*32px/.test(css)).toBe(true);
  });
});
