// S3-brand, D-59: the one switch for the Relate logo and Archie, the two files behind it, their notices, and the two states built.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, copyFileSync, cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join, relative } from 'node:path';
import { h } from 'preact';
import { renderToString } from 'preact-render-to-string';
import { build, type Plugin, type UserConfig } from 'vite';
import { afterEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error the script is plain .mjs with no declaration file
import { BRAND_PRESENCE, PUBLIC_TREE_NOTE, presenceProblems, readPresence } from '../scripts/brand-presence.mjs';
import { makeConfig } from '../vite.config';
import { NO_FOLDER, NO_MARKS, needs } from './testing/brandPresence';
import { REPO, WEB } from './testing/contracts';

const FOLDER = join(WEB, 'brand-neo4j');
const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');
const read = (p: string) => readFileSync(p, 'utf-8');
/** The text without this checkout's own path: a dev build and a static render print file paths, and a checkout folder may be named after a word the "off" tests look for (brand-archie). */
const bare = (s: string) => s.split(REPO).join('<repo>');

/** The recorded originals: fetched 15 Nov 2026 (UTC) from the official Relate site and the official relatedb/relate-web repo; the default Archie pose on 27 Nov 2026. */
const ORIGINALS: Record<string, { sha256: string; bytes: number }> = {
  'archie-relate-laptop.webp': { sha256: '09cd8fe786c918e20f4aab10f53442f1d1c0bbc74bdc6b0d4f29f5e73362f8a4', bytes: 48032 },
  'archie-mascot.png': { sha256: '573e3b47d31946b36580c65ee2ca4a86c181a821d45b04a9cd335752524f0db3', bytes: 22825 },
  'relate-lockup-light.svg': { sha256: '7b8704fdb33790c6f0230186e14a77c8504832df4da5aac8b68e94550684074c', bytes: 12102 },
  'LICENSE-relate-web-Apache-2.0.txt': { sha256: 'ac87d12e27d69f09130a7b4178e48e995ab131e4b476aa188e58ffac7ed7fab3', bytes: 11348 },
};

function* walk(dir: string, descend: (path: string) => boolean = () => true): Generator<string> {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) {
      if (descend(p)) yield* walk(p, descend);
    } else yield p;
  }
}

const pluginNames = (c: UserConfig) => ((c.plugins ?? []) as Plugin[]).map((p) => p.name);
/** The README's brand section: from its heading to the next heading. */
const brandSection = (readme: string) => {
  const at = readme.indexOf('## Builds and the brand assets');
  const next = readme.indexOf('\n## ', at + 1);
  return readme.slice(at, next < 0 ? undefined : next);
};
/** The five files of web/brand-neo4j/ that ship in every build (D-59): the three official files (the lockup and two Archie poses), and the Apache-2.0 text and the notice beside them. SOURCES.json stays out. */
const SHIPPED = ['LICENSE-relate-web-Apache-2.0.txt', 'NOTICE.md', 'archie-mascot.png', 'archie-relate-laptop.webp', 'relate-lockup-light.svg'];

describe('fix3: the private SOURCES.json, the Neo4j logo reference and the skips', () => {
  it('GUARD: the private repo keeps SOURCES.json of the brand folder and the Neo4j logo reference: a skip can never hide a deleted file; the public tree, a clone of it too, may lack both', () => {
    expect(presenceProblems(BRAND_PRESENCE)).toEqual([]);
  });

  it('the guard: ONE of the two gone fails, by name, with or without git; both gone fail where git tracks them (the private repo) and pass where it does not (the public tree, a clone of it too); the skip reasons say what is missing', () => {
    const all = { folder: true, logo: true, tracked: true };
    expect(presenceProblems(all)).toEqual([]);
    for (const tracked of [true, false]) {
      expect(presenceProblems({ folder: false, logo: true, tracked })).toEqual([expect.stringMatching(/^web\/brand-neo4j\/SOURCES\.json is missing, but the private repo must keep both/)]);
      expect(presenceProblems({ folder: true, logo: false, tracked })).toEqual([expect.stringMatching(/^web\/src\/pages\/landing\/logos\/neo4j-logo\.svg is missing, but the private repo must keep both/)]);
    }
    expect(presenceProblems({ folder: false, logo: false, tracked: true })).toHaveLength(2);
    expect(presenceProblems({ folder: false, logo: false, tracked: false })).toEqual([]);
    expect(PUBLIC_TREE_NOTE).toMatch(/not in this tree/);
  });

  it('BRAND_PRESENCE reads this tree: SOURCES.json of the brand folder (the public tree strips it, and keeps NOTICE.md), the Neo4j logo reference and whether git tracks them', () => {
    expect(BRAND_PRESENCE.folder).toBe(existsSync(join(FOLDER, 'SOURCES.json')));
    expect(BRAND_PRESENCE.logo).toBe(existsSync(join(WEB, 'src', 'pages', 'landing', 'logos', 'neo4j-logo.svg')));
    expect(readPresence()).toEqual(BRAND_PRESENCE);
    expect(typeof BRAND_PRESENCE.tracked).toBe('boolean');
  });

  it('item 2: a build where a brand file is missing stops with a plain message, not a raw file error', async () => {
    const missing = join(mkdtempSync(join(tmpdir(), 'veil-nobrand-')), 'brand-neo4j');
    const outDir = mkdtempSync(join(tmpdir(), 'veil-nobrand-out-'));
    try {
      const cfg = makeConfig('site', { brandDir: missing });
      const run = build({ ...cfg, configFile: false, logLevel: 'silent', build: { ...cfg.build, outDir, emptyOutDir: true, write: false } });
      const err = await run.then(() => null, (e: unknown) => e as Error);
      expect(err, 'the build must fail').not.toBeNull();
      expect(err!.message).toMatch(/brand files are missing/);
      expect(err!.message).toMatch(/relate-lockup-light\.svg/);
      expect(err!.message).not.toMatch(/ENOENT|scandir|no such file/);
    } finally {
      rmSync(join(missing, '..'), { recursive: true, force: true });
      rmSync(outDir, { recursive: true, force: true });
    }
  });

  it('D-59 follow-up: a brand folder that lacks the Apache-2.0 text or the notice stops the build with a plain message that names the file (a build never ships the Relate files without them)', async () => {
    for (const lacking of ['LICENSE-relate-web-Apache-2.0.txt', 'NOTICE.md']) {
      const dir = mkdtempSync(join(tmpdir(), 'veil-nonotice-'));
      const outDir = mkdtempSync(join(tmpdir(), 'veil-nonotice-out-'));
      try {
        for (const n of SHIPPED) if (n !== lacking) copyFileSync(join(FOLDER, n), join(dir, n));
        const cfg = makeConfig('site', { brandDir: dir });
        const err = await build({ ...cfg, configFile: false, logLevel: 'silent', build: { ...cfg.build, outDir, emptyOutDir: true, write: false } }).then(() => null, (e: unknown) => e as Error);
        expect(err, `${lacking}: the build must fail`).not.toBeNull();
        expect(err!.message).toMatch(/brand files are missing/);
        expect(err!.message).toContain(lacking);
        expect(err!.message).not.toMatch(/ENOENT|scandir|no such file/);
      } finally {
        rmSync(dir, { recursive: true, force: true });
        rmSync(outDir, { recursive: true, force: true });
      }
    }
  });

  it('item 2: the brand files plugin runs in a build only, so the dev server and vitest never read the folder', () => {
    const p = (makeConfig('site').plugins as Plugin[]).find((x) => x.name === 'brand-neo4j-files');
    expect(p?.apply).toBe('build');
  });

  it('F6: vite.config names no brand file of its own: the plugin ships the bundle gate\'s list (DIST_BRAND_NAMES of scripts/check-bundle.mjs), so there is one list', () => {
    const cfg = read(join(WEB, 'vite.config.ts'));
    expect(cfg).toMatch(/import \{ DIST_BRAND_NAMES \} from '\.\/scripts\/check-bundle\.mjs'/);
    expect(cfg).not.toMatch(/Apache-2\.0\.txt|NOTICE\.md'|\.webp'|\.svg'/);
  });
});

describe('the switch', () => {
  it('D-59: is one constant, ON: every mode, the public one included, ships the brand files; only an explicit brand: false (the tests) builds the off state', async () => {
    const { BRAND_ASSETS } = await import('./brandSwitch');
    expect(BRAND_ASSETS).toBe(true);
    for (const mode of ['site', 'local-app', 'development', 'production', 'public', 'test']) {
      expect(makeConfig(mode).define?.['__BRAND__'], mode).toBe('true');
      expect(pluginNames(makeConfig(mode)), mode).toContain('brand-neo4j-files');
    }
    expect(makeConfig('public', { brand: true }).define?.['__BRAND__']).toBe('true');
    for (const mode of ['site', 'local-app', 'public']) {
      expect(makeConfig(mode, { brand: false }).define?.['__BRAND__'], mode).toBe('false');
      expect(pluginNames(makeConfig(mode, { brand: false })), mode).not.toContain('brand-neo4j-files');
    }
    // no environment variable turns it off: the one switch is brandSwitch.ts
    vi.stubEnv('VEIL_BRAND', 'off');
    try {
      expect(makeConfig('site').define?.['__BRAND__']).toBe('true');
      expect(makeConfig('public').define?.['__BRAND__']).toBe('true');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('D-59: the public mode is the site target with the brand on, written to dist-public, and ships exactly the five brand-folder files', () => {
    const c = makeConfig('public');
    expect(c.define?.['__BRAND__']).toBe('true');
    expect(c.define?.['__TARGET__']).toBe('"site"');
    expect(c.build?.outDir).toBe('dist-public');
    expect(pluginNames(c)).toContain('brand-neo4j-files');
  });

  it('STEP4-BRAND: the Quick start build (build:site) is the public build: the same config but the folder, and no code reads the mode name', () => {
    const norm = (c: UserConfig) => ({ ...c, plugins: pluginNames(c), build: { ...c.build, outDir: '-' } });
    expect(norm(makeConfig('public'))).toEqual(norm(makeConfig('site')));
    // the mode name ("public" or "site") reaches the bundle only through import.meta.env.MODE, and no source file reads it
    const readsMode = [...walk(join(WEB, 'src'))].filter((f) => /\.(ts|tsx)$/.test(f) && !/\.test\./.test(f))
      .filter((f) => /import\.meta\.env\.MODE|import\.meta\.env\s*\[/.test(read(f))).map((f) => relative(WEB, f));
    expect(readsMode).toEqual([]);
  });

  it('the test runner is on like every build (the OFF state is stubbed below, built, and gated)', async () => {
    expect(makeConfig('test').define?.['__BRAND__']).toBe('true');
    const { BRAND_ON } = await import('./brand');
    expect(BRAND_ON).toBe(true);
  });

  it('D-59: one output folder per mode (dist-site, dist-local, dist-public), with no -brand folder, and every dist folder stays out of git', () => {
    expect(makeConfig('site').build?.outDir).toBe('dist-site');
    expect(makeConfig('local-app').build?.outDir).toBe('dist-local');
    expect(makeConfig('development').build?.outDir).toBe('dist-site');
    expect(makeConfig('public').build?.outDir).toBe('dist-public');
    expect(makeConfig('site', { brand: false }).build?.outDir).toBe('dist-site');
    expect(read(join(REPO, '.gitignore'))).toMatch(/^\/web\/dist\*\/$/m);
  });

  it('the switch file has one header that says what the switch does now, and no source names the retired VEIL_BRAND switch', () => {
    const head = read(join(WEB, 'src', 'brandSwitch.ts')).split('\nexport const')[0]!;
    expect(head).toMatch(/Relate logo/);
    expect(head).toMatch(/Archie/);
    expect(head).toMatch(/Neo4j logo/);
    expect(head).toMatch(/if Neo4j says no/i);
    expect(head).not.toMatch(/VEIL_BRAND|off by default|always off/);
    const excluded = /node_modules|\/dist[^/]*\/|\.test\./;
    const hits = [...walk(WEB, (dir) => !excluded.test(`${dir}/`))]
      .filter((f) => /\.(ts|tsx|mjs)$/.test(f) && !excluded.test(f) && /VEIL_BRAND/.test(read(f)))
      .map((f) => relative(WEB, f));
    expect(hits).toEqual([]);
  });

  it('is the only place the flag is written: no other source file assigns it', () => {
    const hits = [...walk(join(WEB, 'src'))].filter((f) => /\.(ts|tsx)$/.test(f) && !/\.test\./.test(f))
      .filter((f) => /BRAND_ASSETS\s*=|BRAND_ASSETS:\s*boolean\s*=/.test(read(f))).map((f) => relative(WEB, f));
    expect(hits).toEqual(['src/brandSwitch.ts']);
  });
});

describe('the brand folder and its notices', () => {
  it('holds the official files byte for byte as recorded, and nothing else but the notices', (ctx) => {
    needs(ctx, NO_FOLDER);
    for (const [name, o] of Object.entries(ORIGINALS)) {
      const buf = readFileSync(join(FOLDER, name));
      expect(buf.length, name).toBe(o.bytes);
      expect(sha(buf), name).toBe(o.sha256);
    }
    expect(readdirSync(FOLDER).sort()).toEqual(['LICENSE-relate-web-Apache-2.0.txt', 'NOTICE.md', 'SOURCES.json', 'archie-mascot.png', 'archie-relate-laptop.webp', 'relate-lockup-light.svg']);
  });

  it('SOURCES.json records URL, fetch date, sha256 and size per file, and matches the files', (ctx) => {
    needs(ctx, NO_FOLDER);
    const rec = JSON.parse(read(join(FOLDER, 'SOURCES.json'))) as { files: { file: string; url: string; fetched_utc: string; sha256: string; bytes: number }[] };
    expect(rec.files.map((f) => f.file).sort()).toEqual(Object.keys(ORIGINALS).sort());
    for (const f of rec.files) {
      expect(f.url, f.file).toMatch(/^https:\/\/(relatedb\.ai|raw\.githubusercontent\.com\/relatedb\/)/);
      expect(f.fetched_utc, f.file).toMatch(/^2026-11-(15|27)T\d\d:\d\d:\d\dZ$/);
      expect(f.sha256, f.file).toBe(ORIGINALS[f.file]!.sha256);
      expect(f.bytes, f.file).toBe(ORIGINALS[f.file]!.bytes);
    }
  });

  it('the NOTICE carries the trademark sentence, the licence exclusion and Neo4j standard notice', (ctx) => {
    needs(ctx, NO_FOLDER);
    const n = read(join(FOLDER, 'NOTICE.md'));
    expect(n).toContain('Relate, Neo4j and Archie are trademarks or works of Neo4j, Inc., used to credit the project\'s foundation; not covered by this repository\'s licence');
    expect(n).toContain('Neo4j is a trademark or registered trademark of Neo4j, Inc. or its subsidiaries in the United States and/or other countries.');
    expect(n).toContain('https://legal.neo4j.com');
    expect(n).toMatch(/not endorsed/i);
  });

  it('B1: the NOTICE does not claim "only to credit" for every file: the Relate logo credits and identifies, Archie is the chat avatar', (ctx) => {
    needs(ctx, NO_FOLDER);
    const n = read(join(FOLDER, 'NOTICE.md')).replace(/\s+/g, ' ');
    expect(n).toContain('The Relate logo is used only to credit and identify the product this project runs on');
    expect(n).toContain('Archie, unmodified, is shown as the chat avatar');
    expect(n).toContain('not endorsed by Neo4j');
    expect(n).not.toMatch(/They are used here only/);
    // the word "only" is never tied to Archie
    for (const sentence of n.split(/(?<=\.)\s/)) if (/Archie/.test(sentence) && /credit and identify/.test(sentence)) expect(sentence, sentence).not.toMatch(/\bonly\b/);
  });

  it('S1: SOURCES.json records that relate-web has no NOTICE file at its root, with the check time', (ctx) => {
    needs(ctx, NO_FOLDER);
    const rec = JSON.parse(read(join(FOLDER, 'SOURCES.json'))) as { notice_file?: string };
    expect(rec.notice_file).toMatch(/^none at repo root, checked .* 15 Nov 2026$/);
  });

  it('the root LICENSE has one exception line that points at the folder, and the MIT text is intact', () => {
    const lic = read(join(REPO, 'LICENSE'));
    expect(lic).toContain('MIT License');
    const lines = lic.split('\n').filter((l) => l.includes('web/brand-neo4j/'));
    expect(lines.length).toBe(1);
    expect(lines[0]).toMatch(/not covered by this licence/i);
  });

  it('D-59 follow-up and F2: the exception line is true today: the lockup and Archie are trademarks or works of Neo4j, Inc., used unmodified with the hackathon organiser\'s permission; beside them are the relate-web Apache-2.0 text (no trademark right) and this project\'s NOTICE.md', () => {
    const line = read(join(REPO, 'LICENSE')).split('\n').filter((l) => l.includes('web/brand-neo4j/'))[0]!;
    // the stale claim is gone: the folder is in the public repo now, so it no longer says it stays private
    expect(line).not.toMatch(/private working repo|not in the public repo|stays in the private/i);
    for (const part of ['trademarks or works of Neo4j, Inc.', 'used unmodified', 'with the hackathon organiser\'s permission', 'the Apache-2.0 text of github.com/relatedb/relate-web', 'a copyright licence only, no trademark right', 'this project\'s NOTICE.md about them']) expect(line, part).toContain(part);
    expect(line).toMatch(/Relate by Neo4j lockup and Archie, in two poses,/);
    // the review's three loose words are gone: the company name, not "Neo4j's marks"; our own notice, not "their notice"; the file's name, not "the repository they come from"
    expect(line).not.toMatch(/Neo4j's marks|their notice|the repository they come from/);
    // plain English, no em dash or en dash (COMMON 6)
    expect(line).not.toMatch(/[\u2013\u2014]/);
    // line 25 (the landing logos) is a different exception and is not part of this change: it keeps its own words
    expect(read(join(REPO, 'LICENSE')).split('\n').filter((l) => l.includes('web/src/pages/landing/logos/')).length).toBe(1);
    // every fact in the line is a fact of the folder's own notice
    const notice = read(join(FOLDER, 'NOTICE.md')).replace(/\s+/g, ' ');
    expect(notice).toMatch(/trademarks or works of Neo4j, Inc\./);
    expect(notice).toMatch(/unchanged/);
    expect(existsSync(join(FOLDER, 'LICENSE-relate-web-Apache-2.0.txt'))).toBe(true);
  });

  it('the docs say the Relate logo, Archie and (owner #995) the Neo4j logo ship in every build, and name the gates', (ctx) => {
    needs(ctx, NO_FOLDER);
    const flat = (p: string) => read(p).replace(/\s+/g, ' ');
    const third = flat(join(WEB, 'THIRD-PARTY.md'));
    const notice = flat(join(FOLDER, 'NOTICE.md'));
    for (const [name, t] of [['THIRD-PARTY.md', third], ['NOTICE.md', notice]] as const) {
      expect(t, name).toMatch(/every build/i);
      expect(t, name).not.toMatch(/brand off by default|VEIL_BRAND|always brand off|private reference only/i);
      for (const s of ['relate-lockup-light.svg', 'archie-relate-laptop.webp', 'archie-mascot.png', 'make web-public', 'scripts/check-bundle.mjs']) expect(t, `${name}: ${s}`).toContain(s);
      expect(t, name).toMatch(/standalone Neo4j logo[^.]*ships in every build/i);
    }
    const voice = read(join(REPO, 'docs', 'VOICE.md')).split('\n');
    expect(voice.filter((l) => /^- Archie\b/.test(l))).toEqual(['- Archie is the chat face beside the V (the official image, unmodified, in every build).']);
    expect(voice.filter((l) => /^- The V\b/.test(l))).toEqual(['- The V is the live half of the chat pair.']);
  });

  it('D-59 follow-up: the docs say the Apache-2.0 text and the notice ship in every build beside the two files, and that SOURCES.json does not', (ctx) => {
    needs(ctx, NO_FOLDER);
    const flat = (p: string) => read(p).replace(/\s+/g, ' ');
    const notice = flat(join(FOLDER, 'NOTICE.md'));
    const third = flat(join(WEB, 'THIRD-PARTY.md'));
    const readme = brandSection(read(join(REPO, 'README.md'))).replace(/\s+/g, ' ');
    for (const [name, t] of [['NOTICE.md', notice], ['THIRD-PARTY.md', third], ['README.md', readme]] as const) {
      expect(t, name).toContain('LICENSE-relate-web-Apache-2.0.txt');
      expect(t, name).not.toMatch(/never go into a build|stay in the repository and never|exactly the two files/i);
    }
    expect(notice).toMatch(/Only the first five files ship/);
    expect(notice).toMatch(/SOURCES\.json[^.]*(stays|stay) in the repository/);
    expect(readme).toMatch(/NOTICE\.md/);
    expect(read(join(REPO, 'docs', 'PRE-SUBMIT.md'))).not.toMatch(/the gate allows exactly those two files/);
  });

  it('D-59: the root LICENSE and the notices keep the exception: the files are not covered by the MIT licence, and nothing says Neo4j backs the project', (ctx) => {
    needs(ctx, NO_FOLDER);
    const flat = (p: string) => read(p).replace(/\s+/g, ' ');
    const lic = read(join(REPO, 'LICENSE')).split('\n');
    expect(lic.filter((l) => l.includes('web/brand-neo4j/'))[0]).toMatch(/not covered by this licence/);
    expect(lic.filter((l) => l.includes('web/src/pages/landing/logos/'))[0]).toMatch(/not covered by this licence/);
    for (const t of [flat(join(FOLDER, 'NOTICE.md')), flat(join(WEB, 'THIRD-PARTY.md'))]) expect(t).toMatch(/not endorsed by Neo4j/i);
    expect(flat(join(FOLDER, 'NOTICE.md'))).toMatch(/make public-tree/);
  });

  it('THIRD-PARTY.md names the folder, the official sources and the switch', () => {
    const t = read(join(WEB, 'THIRD-PARTY.md'));
    expect(t).toContain('web/brand-neo4j/');
    expect(t).toContain('relatedb/relate-web');
    expect(t).toContain('brandSwitch.ts');
  });
});

describe('the switch off and on, in the code', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it('on: the chat persona is Archie, one static image, with plain-English alt text; the V stays in the registry', async () => {
    const { chatPersona, PERSONAS } = await import('./mascot/registry');
    const p = chatPersona();
    expect(p.id).toBe('archie');
    expect(p.kind).toBe('static');
    if (p.kind === 'static') {
      expect(p.src).toMatch(/brand-neo4j\/archie-mascot\.png$/);
      expect(p.alt).toMatch(/^Archie, the Relate mascot/);
      expect(p.alt).not.toMatch(/[<>"]/);
    }
    expect(Object.keys(PERSONAS).sort()).toEqual(['archie', 'v']);
  });

  it('off: the chat persona is the V rig, no Archie entry, no mark, the credit is text only', async () => {
    vi.stubGlobal('__BRAND__', false);
    vi.resetModules();
    const { chatPersona, PERSONAS } = await import('./mascot/registry');
    const p = chatPersona();
    expect(p.id).toBe('v');
    expect(p.kind).toBe('rig');
    expect(Object.keys(PERSONAS)).toEqual(['v']);
    const brand = await import('./brand');
    expect(brand.PARTNER_MARK).toBeNull();
    const { App } = await import('./app/shell');
    const { createFixtureBackend } = await import('./backend/fixture');
    const html = renderToString(h(App, { backend: createFixtureBackend(), path: '/explore' }));
    const footer = /<footer[\s\S]*?<\/footer>/.exec(html)?.[0] ?? '';
    expect(footer).not.toMatch(/data-slot="partner-mark"|<img/);
    expect(bare(html)).not.toMatch(/brand-neo4j|archie/i);
    expect(html).not.toMatch(/trademarks of Neo4j|Not endorsed by Neo4j/);
    // no logo with the switch off: the credit is its name in plain words, the link to relatedb.ai
    expect(footer).toContain(`>${brand.CREDIT_TEXT}</a>`);
    expect(footer).not.toMatch(/powered by/i);
  }, 20_000);

  it('on: the footer credit is the Relate logo alone (#667: one image, named for the link, no words), with the trademark line under it; the header carries no Relate lockup (D-62)', async () => {
    const brand = await import('./brand');
    expect(brand.PARTNER_MARK).not.toBeNull();
    const { App } = await import('./app/shell');
    const { createFixtureBackend } = await import('./backend/fixture');
    const html = renderToString(h(App, { backend: createFixtureBackend(), path: '/explore' }));
    const footer = /<footer[\s\S]*?<\/footer>/.exec(html)?.[0] ?? '';
    expect(footer).not.toMatch(/data-slot="partner-mark"/);
    // owner #710: the logo is a currentColor mask box (RelateLogo.tsx), named by aria-label, never an <img> (an <img> cannot take the text colour)
    expect(footer.match(/data-relate-logo/g)?.length).toBe(1);
    expect(footer).not.toMatch(/<img/);
    expect(footer).toContain(`aria-label="${brand.CREDIT_TEXT}"`);
    expect(footer).not.toMatch(/powered by/i);
    // S2: the trademark line is the last thing in the footer, with the switch on
    expect(footer).toContain('Relate and Neo4j are trademarks of Neo4j, Inc. Not endorsed by Neo4j.');
    // D-62: the header carries no Relate file at all
    const header = /<header[\s\S]*?<\/header>/.exec(html)?.[0] ?? '';
    expect(header).not.toMatch(/relate-lockup/);
  }, 20_000);
});

describe('the Landing, switch off and on (G1b landing: H3 stage, H6 wall, MA2 pair)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });
  const landing = async () => {
    const { renderToStringAsync } = await import('preact-render-to-string');
    const { App } = await import('./app/shell');
    const { createFixtureBackend } = await import('./backend/fixture');
    const html = await renderToStringAsync(h(App, { backend: createFixtureBackend(), path: '/' }));
    return /<main[^>]*data-route="landing"[\s\S]*<\/main>/.exec(html)?.[0] ?? '';
  };

  it('on: the V and Archie side by side before "Talk to VEIL"; the official lockup on the wall and the kicker; Archie a still image', async () => {
    const main = await landing();
    const pair = main.slice(main.indexOf('data-section="pair"'), main.indexOf('data-control="talk"'));
    expect(pair).toContain('data-pair="pair"');
    expect(pair).toContain('data-persona="v"');
    expect(pair).toMatch(/<img[^>]*archie-relate-laptop\.webp/);
    expect(pair).not.toMatch(/data-persona="archie"/); // Archie is not driven by the mascot machine on the Landing
    expect(main.indexOf('data-section="pair"')).toBeLessThan(main.indexOf('data-control="talk"'));
    const credits = main.slice(main.indexOf('data-section="credits"'));
    // top tier of the wall: the official "Relate by Neo4j" lockup as an image (same file in both themes), never inline
    expect(credits).toMatch(/data-credit="relate"[\s\S]*?data-slot="partner-mark"[^>]*><span[^>]*data-lockup="relate"[^>]*><span[^>]*relate-lockup-light\.svg[^>]*data-relate-logo/);
    expect(credits).not.toContain('M441.531 280.458');
    expect(main).toContain('Built on Relate for the Relate by Neo4j Hackathon');
    // every Relate image on the page is a lockup file, sized by height with the file's own ratio (258.53 by 33.2), so nothing is stretched
    const imgs = [...main.matchAll(/<span[^>]*--relate-src:url\((?:&quot;|\")[^)]*\/relate-lockup-[a-z]+\.svg(?:&quot;|\")\)[^>]*>/g)].map((m) => m[0]);
    expect(imgs.length).toBe(2); // the strip under the hero (HOME-FIX) and the credits tile (F4: the hero lockup, the kicker, the diagram stage and the footer say it in words; the header holds none; relateLogo.test pins the per-page counts)
    for (const m of imgs) {
      const w = Number(/--relate-w:(\d+)px/.exec(m)![1]);
      const hh = Number(/--relate-h:(\d+)px/.exec(m)![1]);
      expect(Math.abs(w / hh - 258.53 / 33.2), m).toBeLessThan(0.05);
    }
  });

  it('off: no brand file, no Archie, no trademark line on the Landing; the V sits alone and the slots leave no gap', async () => {
    vi.stubGlobal('__BRAND__', false);
    vi.resetModules();
    const main = await landing();
    expect(bare(main)).not.toMatch(/brand-neo4j|archie|logomark/i);
    expect(main).not.toMatch(/trademarks of Neo4j|Not endorsed by Neo4j/);
    expect(main).toContain('data-pair="solo"');
    expect(main).toContain('data-persona="v"');
    expect(main).toMatch(/data-slot="partner-mark"[^>]*><\/span>/);
    // switch off: the lockup is names only (no image of it, no lockup class, no path data of the file)
    expect(main).not.toMatch(/lockup-mark|data-lockup|relate-lockup|<svg[^>]*viewBox="0 1\.1 /);
    expect(main).not.toContain('M441.531 280.458');
    // and the Neo4j logo: no image, no plate, no data URI; the Neo4j tile shows its name
    expect(main).not.toMatch(/data-logo="neo4j"|landing-t1-plate|landing-t1-backing|data:image\/svg/);
    expect(main).toMatch(/data-credit="neo4j"[\s\S]*?Neo4j<\/a>/);
    // the credit words stay: the product is still built on Relate
    expect(main).toContain('Built on Relate for the Relate by Neo4j Hackathon');
    expect(main).toContain('Relate by Neo4j');
  });
});

describe('both builds, both switch states', () => {
  const dirs: string[] = [];
  afterEach(() => {
    while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
  });

  /** A real vite build into a temp folder, plus one extra entry that touches the persona registry (nothing in the shell does yet). */
  async function built(mode: 'site' | 'local-app', brand: boolean): Promise<string> {
    const outDir = mkdtempSync(join(tmpdir(), `veil-brand-${mode}-${brand ? 'on' : 'off'}-`));
    dirs.push(outDir);
    const cfg = makeConfig(mode, { brand });
    const input = { ...(cfg.build?.rollupOptions?.input as Record<string, string>), probe: join(WEB, 'src', 'testing', 'personaProbe.ts') };
    await build({
      ...cfg,
      configFile: false,
      logLevel: 'silent',
      build: { ...cfg.build, outDir, emptyOutDir: true, rollupOptions: { input } },
    });
    return outDir;
  }

  // the lockup (inline svg) and its file name and path data too: with the switch off it is names only
  const FORBIDDEN = [/archie/i, /brand-neo4j/, /logomark/i, /\.webp/i, /trademarks of Neo4j/, /Not endorsed by Neo4j/, /lockup-mark/, /relate-lockup/, /relate-by-neo4j-lockup/, /M441\.531 280\.458/, /neo4j-logo/, /Logo_FullColor/, /M137\.8,61\.9/];

  for (const mode of ['site', 'local-app'] as const) {
    it(`${mode}, switch off: no brand file, no asset URL, no Archie string anywhere in the output`, async () => {
      const out = await built(mode, false);
      expect(existsSync(join(out, 'brand-neo4j'))).toBe(false);
      const files = [...walk(out)];
      expect(files.length).toBeGreaterThan(3);
      for (const f of files) {
        const rel = relative(out, f);
        expect(rel, rel).not.toMatch(/brand-neo4j|archie|logomark|\.webp$/i);
        const text = bare(readFileSync(f).toString('latin1'));
        for (const re of FORBIDDEN) expect(text, `${rel} ${re}`).not.toMatch(re);
        for (const name of Object.keys(ORIGINALS)) expect(text, `${rel} ${name}`).not.toContain(name);
      }
      // what stays: the VEIL lockups and the plain text credit
      expect(files.some((f) => /lockup-light/.test(f))).toBe(true);
    }, 120_000);

    it(`${mode}, switch on: exactly five files are in the output (the three official files, the Apache-2.0 text and the notice), byte-identical to the recorded originals and to web/brand-neo4j/, and the code points at the three`, async (ctx) => {
      needs(ctx, NO_MARKS);
      const out = await built(mode, true);
      expect(readdirSync(join(out, 'brand-neo4j')).sort()).toEqual(SHIPPED);
      for (const name of SHIPPED) {
        const buf = readFileSync(join(out, 'brand-neo4j', name));
        expect(buf.equals(readFileSync(join(FOLDER, name))), `${name} is the file of web/brand-neo4j/`).toBe(true);
        if (ORIGINALS[name]) {
          expect(sha(buf), name).toBe(ORIGINALS[name]!.sha256);
          expect(buf.length, name).toBe(ORIGINALS[name]!.bytes);
        }
      }
      const js = [...walk(out)].filter((f) => f.endsWith('.js')).map((f) => read(f)).join('\n');
      expect(js).toContain('archie-relate-laptop.webp');
      expect(js).toContain('archie-mascot.png');
      expect(js).toContain('relate-lockup-light.svg');
      // RV-R1 (ALL): the lockup is a file, never code. Its path data is in the official file in brand-neo4j/ and nowhere else in the output,
      // and no retired pixel logomark is anywhere.
      const lockupPath = 'M441.531 280.458';
      for (const f of walk(out)) {
        const rel = relative(out, f);
        const text = readFileSync(f).toString('latin1');
        if (rel === 'brand-neo4j/relate-lockup-light.svg') expect(text, rel).toContain(lockupPath);
        else expect(text, `${rel} must not draw the Relate logo itself`).not.toContain(lockupPath);
        expect(text, rel).not.toMatch(/logomark|M3 0h6v1h-6zM2 1h8v1h-8z/);
        expect(rel, rel).not.toMatch(/logomark/);
      }
      // owner #995: the standalone Neo4j logo ships once, unmodified, as assets/neo4j-logo-<hash>.svg and a chunk names it; nothing else holds its path data or its file name
      const logos = [...walk(out)].filter((f) => /neo4j-logo/.test(relative(out, f)));
      expect(logos.map((f) => relative(out, f)), 'the one Neo4j logo file').toEqual([expect.stringMatching(/^assets\/neo4j-logo-[A-Za-z0-9_-]{8}\.svg$/)]);
      expect(readFileSync(logos[0]!).equals(readFileSync(join(WEB, 'src', 'pages', 'landing', 'logos', 'neo4j-logo.svg')))).toBe(true);
      expect(js).toContain(basename(logos[0]!));
      expect(js).not.toContain('M137.8,61.9c-35.3,0');
      // (the official lockup file itself holds a group named neo4j-logo: it is the Relate by Neo4j lockup, byte for byte, and is the one file skipped)
      for (const f of walk(out)) if (relative(out, f) !== 'brand-neo4j/relate-lockup-light.svg') expect(readFileSync(f).toString('latin1'), relative(out, f)).not.toMatch(/Logo_FullColor|neo4j-logo(?!-[A-Za-z0-9_-]{8}\.svg)/);
      expect(js).toContain('Relate and Neo4j are trademarks of Neo4j, Inc. Not endorsed by Neo4j.');
      // the file the shipped URL resolves to: chunks sit in assets/, the folder sits beside it
      expect(js).toMatch(/\.\.\/brand-neo4j\//);
      // D-59: the bundle gate passes a switch-on build
      const r = gate(out);
      expect(r.stderr, r.stdout).not.toMatch(/^FAIL brand:/m);
      expect(r.stdout).toMatch(/^check-bundle: brand: 7 mark files and 3 signatures, 0 found$/m);
    }, 120_000);
  }
});

/** Change one byte of a file in place (the planted "one byte differs"). */
function flipByte(file: string) {
  const b = readFileSync(file);
  const at = Math.floor(b.length / 2);
  b[at] = b[at]! ^ 1;
  writeFileSync(file, b);
}

/** The bundle gate's command line on one dist (web/src as the source half), as `npm run build:public` runs it, less the gzip and brotli totals: they only print sizes (brotli q11 over the wasm was ~50 s of each build test) and no check reads them. */
function gate(dist: string) {
  return spawnSync(process.execPath, [join(WEB, 'scripts', 'check-bundle.mjs'), '--dist', dist, '--no-compression'], { encoding: 'utf8' });
}

describe('the public build and its gate (STEP4-BRAND)', () => {
  const dirs: string[] = [];
  afterEach(() => {
    while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
  });
  const temp = (tag: string) => {
    const d = mkdtempSync(join(tmpdir(), `veil-public-${tag}-`));
    dirs.push(d);
    return d;
  };

  it('npm run build:public builds the public mode and then runs the gate on dist-public; no package script mentions a brand switch', () => {
    const pkg = JSON.parse(read(join(WEB, 'package.json'))) as { scripts: Record<string, string> };
    // R1 W3 (RELATE-DESIGN sec 5.3, Orbit Q11): the three site builds now need exactly one wasm (--require-wasm)
    expect(pkg.scripts['build:public']).toBe('vite build --mode public && node scripts/check-bundle.mjs --dist dist-public --require-wasm');
    expect(pkg.scripts['build:site']).toBe('vite build --mode site && node scripts/check-bundle.mjs --dist dist-site --require-wasm');
    expect(pkg.scripts['build:local']).toBe('vite build --mode local-app');
    expect(pkg.scripts['check:bundle']).toBe('node scripts/check-bundle.mjs');
    for (const [k, v] of Object.entries(pkg.scripts)) expect(v, k).not.toMatch(/VEIL_BRAND/);
  });

  it('make web-public runs it; the README build section and docs/PRE-SUBMIT.md name it as the one command for the deployable site', () => {
    const mk = read(join(REPO, 'Makefile'));
    expect(mk).toMatch(/^web-public:\n\tPATH=\$\$HOME\/\.local\/node\/bin:\$\$PATH npm --prefix web run build:public$/m);
    expect(mk).toMatch(/^\.PHONY:.*\sweb-public(\s|$)/m);
    const readme = read(join(REPO, 'README.md'));
    const section = brandSection(readme);
    expect(section.length).toBeGreaterThan(200);
    for (const s of ['make web-public', 'npm run build:public', 'web/dist-public', 'relate-lockup-light.svg', 'archie-relate-laptop.webp', 'archie-mascot.png']) expect(section, s).toContain(s);
    expect(section).not.toMatch(/VEIL_BRAND|dist-site-brand|always off/);
    const pre = read(join(REPO, 'docs', 'PRE-SUBMIT.md'));
    expect(pre).toMatch(/^- \[ \] .*`make web-public`.*`web\/dist-public`/m);
  });

  it('D-59: the README brand section says the two files ship, the Neo4j logo does not, and how the public tree is built; the Makefile and PRE-SUBMIT name the commands', () => {
    const readme = read(join(REPO, 'README.md'));
    expect(readme).not.toMatch(/private:brand-section|Brand marks are not included/);
    const sec = brandSection(readme).replace(/\s+/g, ' ');
    expect(sec).toMatch(/Neo4j logo/);
    for (const s of ['make public-tree OUT=', 'make publish-check DIR=', 'Not endorsed by Neo4j']) expect(sec, s).toContain(s);
    const mk = read(join(REPO, 'Makefile'));
    expect(mk).toMatch(/^\.PHONY:.*\spublic-tree\spublish-check(\s|$)/m);
    expect(mk).toMatch(/^public-tree:\n(\t.*\n)*\t.*node web\/scripts\/publish-check\.mjs --build "\$\(OUT\)"$/m);
    expect(mk).toMatch(/^publish-check:\n(\t.*\n)*\t.*node web\/scripts\/publish-check\.mjs "\$\(DIR\)"$/m);
    const pre = read(join(REPO, 'docs', 'PRE-SUBMIT.md'));
    expect(pre).toMatch(/^- \[ \] .*`make public-tree OUT=[^`]+`.*publish-check: PASS/m);
    expect(pre).not.toMatch(/not in the public repo|VEIL_BRAND/);
  });

  it('D-59: a real public build ships exactly the five brand-folder files and passes the gate; planted missing or changed Apache text or notice, a third file and the Neo4j logo fail it', async (ctx) => {
    needs(ctx, NO_MARKS);
    const out = temp('dist');
    const cfg = makeConfig('public');
    await build({ ...cfg, configFile: false, logLevel: 'silent', build: { ...cfg.build, outDir: out, emptyOutDir: true } });
    expect(existsSync(join(out, 'index.html'))).toBe(true);
    expect(readdirSync(join(out, 'brand-neo4j')).sort()).toEqual(SHIPPED);
    const ok = gate(out);
    expect(ok.status, ok.stderr).toBe(0);
    expect(ok.stdout).toMatch(/^check-bundle: brand: 7 mark files and 3 signatures, 0 found$/m);
    expect(ok.stdout).toMatch(/^check-bundle: PASS$/m);

    // planted red: a copy of the same dist with one forbidden thing forced in
    const main = readdirSync(join(out, 'assets')).find((n) => /^main-[A-Za-z0-9_-]{8}\.js$/.test(n))!;
    expect(main).toBeTruthy();
    const neo = read(join(WEB, 'src', 'pages', 'landing', 'logos', 'neo4j-logo.svg'));
    const plants: [string, (d: string) => void, RegExp][] = [
      ['a third file in the brand folder (SOURCES.json stays out)', (d) => copyFileSync(join(FOLDER, 'SOURCES.json'), join(d, 'brand-neo4j', 'SOURCES.json')),
        /^FAIL brand: brand-neo4j\/SOURCES\.json is a file from web\/brand-neo4j\/ that is not one of the files allowed there/m],
      ['a standalone neo4j-logo.svg in the brand folder', (d) => writeFileSync(join(d, 'brand-neo4j', 'neo4j-logo.svg'), neo),
        /^FAIL brand: brand-neo4j\/neo4j-logo\.svg is a file from web\/brand-neo4j\/ that is not one of the files allowed there/m],
      ['the Apache-2.0 text deleted', (d) => rmSync(join(d, 'brand-neo4j', 'LICENSE-relate-web-Apache-2.0.txt')),
        /^FAIL brand: brand-neo4j\/LICENSE-relate-web-Apache-2\.0\.txt is missing: /m],
      ['NOTICE.md deleted', (d) => rmSync(join(d, 'brand-neo4j', 'NOTICE.md')),
        /^FAIL brand: brand-neo4j\/NOTICE\.md is missing: /m],
      ['one byte of the Apache-2.0 text changed', (d) => flipByte(join(d, 'brand-neo4j', 'LICENSE-relate-web-Apache-2.0.txt')),
        /^FAIL brand: brand-neo4j\/LICENSE-relate-web-Apache-2\.0\.txt is a file from web\/brand-neo4j\/ that is not one of the files allowed there/m],
      ['one byte of NOTICE.md changed', (d) => flipByte(join(d, 'brand-neo4j', 'NOTICE.md')),
        /^FAIL brand: brand-neo4j\/NOTICE\.md is a file from web\/brand-neo4j\/ that is not one of the files allowed there/m],
      ['the standalone Neo4j logo as a file', (d) => writeFileSync(join(d, 'assets', 'neo4j-ZZZZZZZZ.svg'), neo),
        /^FAIL brand: assets\/neo4j-ZZZZZZZZ\.svg has the bytes of web\/src\/pages\/landing\/logos\/neo4j-logo\.svg$/m],
      ['the standalone Neo4j logo as a data URI in the entry chunk', (d) => appendFileSync(join(d, 'assets', main), `;const n="data:image/svg+xml;charset=utf-8,${encodeURIComponent(neo)}";`),
        new RegExp(`^FAIL brand: assets/${main.replace('.', '\\.')} holds the path data of web/src/pages/landing/logos/neo4j-logo\\.svg$`, 'm')],
      ['the Relate logo under another name, as public/ would copy it', (d) => copyFileSync(join(FOLDER, 'relate-lockup-light.svg'), join(d, 'relate.svg')),
        /^FAIL brand: relate\.svg has the bytes of web\/brand-neo4j\/relate-lockup-light\.svg$/m],
    ];
    for (const [what, put, line] of plants) {
      const d = temp('planted');
      cpSync(out, d, { recursive: true });
      put(d);
      const r = gate(d);
      expect(r.status, `${what}: ${r.stdout}`).toBe(1);
      expect(r.stderr, what).toMatch(line);
      expect(r.stdout, what).toMatch(/^check-bundle: FAIL \(\d+\)$/m);
    }
  }, 180_000);
});

describe('the Relate logo size and the chat persona entry point', () => {
  it('RV-R1: the lockup is sized by height only, with the file ratio 258.53 by 33.2 (20 px high is 156 wide) in the constants; no logomark rule anywhere', async () => {
    const { LOGO_RATIO } = await import('./brandAssets');
    expect(LOGO_RATIO).toBeCloseTo(258.53 / 33.2, 5);
    const { logoSize } = await import('./brand');
    expect(logoSize(20)).toEqual({ width: 156, height: 20 });
    const css = read(join(WEB, 'src', 'theme', 'header.css')).replace(/\/\*[\s\S]*?\*\//g, '');
    expect(css).not.toMatch(/\.credit-mark/);
  });

  it('#667: the footer credit is the lockup alone at 16 px (125 wide, its own ratio); the phone keeps the same size (the logo is the whole credit, so it stays readable)', async () => {
    const { logoSize, RELATE_LOGO_HEIGHT } = await import('./brand');
    expect(RELATE_LOGO_HEIGHT.footer).toBe(16);
    expect(logoSize(RELATE_LOGO_HEIGHT.footer)).toEqual({ width: 125, height: 16 });
    const css = read(join(WEB, 'src', 'theme', 'header.css')).replace(/\/\*[\s\S]*?\*\//g, '');
    expect(css, 'the size comes from --relate-h only: no second height rule for the footer logo').not.toMatch(/\.credit-img/);
    const rule = /\.relate-logo\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(rule).toMatch(/height:\s*var\(--relate-h\)/);
    expect(rule).toMatch(/width:\s*var\(--relate-w\)/); // the mask box takes its width from --relate-w (RelateLogo.tsx), not from an image
    // nothing but size: no filter, shadow, opacity, transform or animation on the logo
    expect(rule).not.toMatch(/filter|shadow|opacity|transform|animation|transition/);
  });

  it('N4: only the registry and the Mascot component import getPersona; any other source file that uses Mascot goes through chatPersona or landingPersona, or names the V itself (V_PERSONA: the Trace header, PAGES-VISIBLE-1128)', () => {
    const src = [...walk(join(WEB, 'src'))].filter((f) => /\.(ts|tsx)$/.test(f) && !/\.test\./.test(f)).map((f) => relative(join(WEB, 'src'), f));
    const importers = src.filter((f) => /\bgetPersona\b/.test(read(join(WEB, 'src', f))));
    // registry.ts defines it; Mascot.tsx is the component that resolves its `persona` prop through it (a bare call gives the V).
    expect(importers.sort()).toEqual(['mascot/Mascot.tsx', 'mascot/registry.ts']);
    const users = src.filter((f) => !f.startsWith('mascot/') && /\bMascot\b/.test(read(join(WEB, 'src', f))) && f !== 'brandAssets.ts');
    for (const f of users) expect(read(join(WEB, 'src', f)), f).toMatch(/\b(chatPersona|landingPersona|V_PERSONA)\b/);
  });
});
