// WRANGLER-PIN-2: the wrangler version the deploy checklist uses is pinned in tools/deploy/package.json and its own lockfile (not in web/,
// so the web licence rule is untouched), the checklist runs wrangler only from that install (no bare npx, no placeholder), and
// `wrangler deploy --dry-run` bundles the door Worker with no network, no login and no account. The dry run only compiles: nothing is
// uploaded and no secret is read. tools/deploy/check-licences.test.mjs and check-dist.test.mjs cover its licence check and the site output.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { REPO, WEB } from '../testing/contracts';

const DEPLOY = join(REPO, 'tools', 'deploy');

const read = (p: string) => readFileSync(p, 'utf-8');
type Lock = { packages: Record<string, { version?: string; resolved?: string }> };
const pkg = JSON.parse(read(join(DEPLOY, 'package.json'))) as { dependencies?: Record<string, string>; devDependencies: Record<string, string> };
const lock = JSON.parse(read(join(DEPLOY, 'package-lock.json'))) as Lock;
const webPkg = JSON.parse(read(join(WEB, 'package.json'))) as { dependencies: Record<string, string>; devDependencies: Record<string, string> };
const webLock = JSON.parse(read(join(WEB, 'package-lock.json'))) as Lock;
// The one way the checklist runs wrangler: from web/worker/, the pinned install in tools/deploy, and --no so npm never fetches another one.
const CMD = 'npm exec --no --prefix ../../tools/deploy -- wrangler';
const VERSION = pkg.devDependencies['wrangler'] ?? '';
const doc = read(join(REPO, 'docs', 'DEPLOY-WORKER.md'));
const section = (n: number) => new RegExp(`^## ${n}\\. [^\\n]*\\n([\\s\\S]*?)(?=^## ${n + 1}\\. |(?![\\s\\S]))`, 'm').exec(doc)?.[1] ?? '';
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** The code in a markdown page: every line of a fenced block, and every inline `span` of the other lines (backticks pair up per line). */
function codeTexts(md: string): string[] {
  const out: string[] = [];
  let fenced = false;
  for (const line of md.split('\n')) {
    if (/^\s*```/.test(line)) fenced = !fenced;
    else if (fenced) out.push(line);
    else out.push(...line.split('`').filter((_, i) => i % 2 === 1));
  }
  return out;
}

const dirs: string[] = [];
afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});

describe('WRANGLER-PIN: wrangler is pinned exactly, in tools/deploy, in its own lockfile, from the npm registry', () => {
  it('tools/deploy/package.json pins wrangler to one exact version and has no other dependency', () => {
    expect(VERSION).toMatch(/^\d+\.\d+\.\d+$/);
    expect(Object.keys(pkg.devDependencies)).toEqual(['wrangler']);
    expect(pkg.dependencies ?? {}).toEqual({});
  });

  it('web/ does not hold wrangler: not in package.json, not in its lockfile', () => {
    expect({ ...webPkg.dependencies, ...webPkg.devDependencies }).not.toHaveProperty('wrangler');
    expect(Object.keys(webLock.packages).filter((k) => /wrangler|workerd|miniflare|@img\/sharp/.test(k))).toEqual([]);
  });

  it('the tools/deploy lockfile holds that version, resolved from registry.npmjs.org, with an integrity hash', () => {
    const entry = lock.packages['node_modules/wrangler'];
    expect(entry?.version).toBe(VERSION);
    expect(entry?.resolved).toBe(`https://registry.npmjs.org/wrangler/-/wrangler-${VERSION}.tgz`);
    expect(entry).toHaveProperty('integrity');
  });

  it('every resolved URL in the tools/deploy lockfile is on the npm registry', () => {
    const hosts = new Set(Object.values(lock.packages).filter((p) => p.resolved).map((p) => new URL(p.resolved!).host));
    expect([...hosts]).toEqual(['registry.npmjs.org']);
  });
});

describe('WRANGLER-PIN: docs/DEPLOY-WORKER.md names the pinned version', () => {
  it('precondition 5 and section 2 say the version and the folder, and nothing says it is still unpinned', () => {
    expect(section(2)).toContain(VERSION);
    expect(section(2)).toContain('tools/deploy');
    expect(/^5\. Wrangler is pinned[^\n]*/m.exec(doc)?.[0]).toContain(VERSION);
    expect(doc).not.toMatch(/<pinned version>|not pinned yet|This is not done yet|could not run wrangler|pins no wrangler/i);
  });

  it('every wrangler command in the checklist is the tools/deploy install run with --no, and there are some', () => {
    // Review S-4 (plant C02): any code span or code-block line that runs wrangler (the word, then an argument) runs it as CMD, for every
    // subcommand and every time it names wrangler, and every `-- wrangler` in the page, in code or not, is the end of CMD.
    const runs = codeTexts(doc).flatMap((c) => [...c.matchAll(/\bwrangler\s+\S/gi)].map((m) => ({ c, before: c.slice(0, m.index! + 'wrangler'.length) })));
    expect(runs.length).toBeGreaterThanOrEqual(6);
    for (const { c, before } of runs) expect(before, c).toMatch(new RegExp(`${esc(CMD)}$`));
    for (const m of doc.matchAll(/--\s+wrangler\b/g)) expect(doc.slice(0, m.index! + m[0].length), m[0]).toMatch(new RegExp(`${esc(CMD)}$`));
    // The only npx wrangler left is the one that forbids it, and no version-less or other-version wrangler is named.
    expect([...doc.matchAll(/npx wrangler\S*/g)].map((m) => m[0])).toEqual(['npx wrangler`']);
    expect(doc).not.toMatch(/wrangler@\d/);
    expect(doc).toContain('npm --prefix tools/deploy ci');
  });

  it('the checklist names no other version (review S-4, plant C01): every x.y.z in it is the pin, and so is any number written after "wrangler"', () => {
    const xyz = [...doc.matchAll(/\b\d+\.\d+\.\d+\b/g)].map((m) => m[0]);
    expect(xyz.length).toBeGreaterThanOrEqual(3);
    expect([...new Set(xyz)]).toEqual([VERSION]);
    for (const m of doc.matchAll(/\bwrangler\s+v?(\d+(?:\.\d+)*)/gi)) expect(m[1], m[0]).toBe(VERSION);
  });

  it('the checklist notes the LGPL build-tool use, and the deploy checks', () => {
    expect(section(2)).toMatch(/LGPL-3\.0-or-later[^\n]*unmodified as a build tool/);
    expect(section(2)).toContain('tools/deploy/check-licences.mjs');
    expect(section(2)).toContain('make deploy-check');
  });

  it('every wrangler command in the checklist runs with telemetry off, and the checklist says so', () => {
    expect(doc).toContain('WRANGLER_SEND_METRICS=false');
  });

  it('section 8 names the exact secret delete command from wrangler help, and section 5 or 6 names --keep-vars for dashboard vars', () => {
    expect(section(8)).toContain(`${CMD} secret delete ANTHROPIC_API_KEY`);
    expect(`${section(5)}${section(6)}`).toContain('--keep-vars');
  });
});

describe('WRANGLER-PIN-2: make web-test runs the deploy checks (review N-1, plant M01)', () => {
  // This file runs under `npm --prefix web test`, so it still runs if web-test stops calling deploy-check (the tools/deploy tests would not).
  it('make web-test runs make deploy-check, which runs the tools/deploy tests, its licence check and the site-output check', () => {
    const mk = read(join(REPO, 'Makefile'));
    const recipe = (name: string) => new RegExp(`^${name}:\\n((?:\\t.*\\n)+)`, 'm').exec(mk)?.[1] ?? '';
    expect(mk).toMatch(/^\.PHONY:.*\sdeploy-check(\s|$)/m);
    expect(recipe('web-test')).toMatch(/^\t\$\(MAKE\) deploy-check$/m);
    const dc = recipe('deploy-check').trimEnd().split('\n');
    expect(dc).toHaveLength(3);
    expect(dc[0]).toMatch(/ node --test tools\/deploy\/check-licences\.test\.mjs tools\/deploy\/check-dist\.test\.mjs$/);
    expect(dc[1]).toMatch(/ node tools\/deploy\/check-licences\.mjs$/);
    expect(dc[2]).toMatch(/ node tools\/deploy\/check-dist\.mjs$/);
  });
});

// The dry run needs the install (`npm --prefix tools/deploy ci`); on a checkout without it this one test is skipped and says why.
const installed = existsSync(join(DEPLOY, 'node_modules', '.bin', 'wrangler'));
describe('WRANGLER-PIN: the pinned wrangler bundles the door Worker offline (dry run only)', () => {
  it.skipIf(!installed)('the checklist\'s own command, wrangler deploy --dry-run, exits 0, uploads nothing and writes one small bundle', () => {
    const home = mkdtempSync(join(tmpdir(), 'veil-wrangler-'));
    dirs.push(home);
    const out = join(home, 'out');
    // A clean environment: no token, no account, no metrics, no banner (the banner is what checks the registry for a newer version).
    const env = { PATH: process.env['PATH'] ?? '', HOME: home, XDG_CONFIG_HOME: join(home, 'cfg'), WRANGLER_SEND_METRICS: 'false', WRANGLER_HIDE_BANNER: 'true', npm_config_offline: 'true' };
    const args = CMD.split(' ').slice(1);
    const r = spawnSync('npm', [...args, 'deploy', '--dry-run', '--outdir', out], { cwd: join(WEB, 'worker'), env, encoding: 'utf8', timeout: 120_000 });
    const text = `${r.stdout}${r.stderr}`;
    expect(r.status, text).toBe(0);
    expect(text).toContain('--dry-run: exiting now.');
    expect(text).toMatch(/env\.BUDGET \(Budget\)\s+Durable Object/);
    expect(text).toContain('env.LIVE ("off")');
    expect(text).not.toMatch(/CLOUDFLARE_API_TOKEN|Success|Uploaded|Deployed/);
    const js = join(out, 'index.js');
    expect(existsSync(js)).toBe(true);
    expect(statSync(js).size).toBeLessThan(100_000);
    const code = read(js);
    // The shared agent contract and the allowance JSON were bundled in (their source files are named in comments), not left as imports.
    expect(code).not.toMatch(/^\s*import\b[^\n]*["']\.{1,2}\//m);
    expect(code).toMatch(/src\/agent\/contract\.ts/);
    expect(code).toMatch(/contracts\/allowance\.json/);
    expect(code).toContain('api.anthropic.com');
  }, 150_000);
});
