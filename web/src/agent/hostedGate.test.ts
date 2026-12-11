// STEP3 S5-GATE: the page tools lock (S4 review SHOULD-1) and the hosted-build gate (S4 review SHOULD-2), on real builds.
//  - vite.config.ts compiles __DEV_SERVER__ from Vite's own command: true only for the dev server, false for every `vite build`.
//  - `vite build` refuses VITE_AGENT_PAGE_TOOLS set to any value, from the shell or a web/.env* file, before it writes anything.
//  - a NODE_ENV=development compile of the tool rule evaluates false, even with the flag forced past the refusal.
//  - S5-GATE-FIX (review S-1): `vite build --mode public` (make web-public, make web-hosted) refuses a build that is not a production
//    build, NODE_ENV from the shell or from a web/.env* file, before it writes anything. A development build in another mode still
//    compiles the tool rule off, and `check-bundle.mjs --hosted` fails it as a development build (DEV:!0, no DEV:!1).
//  - a real production hosted build passes `check-bundle.mjs --hosted`; planted faults in copies of it fail it.
//  - `make web-hosted URL=...` runs that mode and ends with the site-output check, and docs/DEPLOY-WORKER.md section 3 names the
//    target, its last line and what it checks, instead of hand checks (S5 review S-2; review S-2).
import { spawnSync } from 'node:child_process';
import { appendFileSync, cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { build, resolveConfig, type ConfigEnv, type Plugin, type UserConfig } from 'vite';
import { afterEach, describe, expect, it } from 'vitest';
// @ts-expect-error the script is plain .mjs with no declaration file
import { agentPath } from '../../scripts/check-bundle.mjs';
import viteConfig, { makeConfig, PAGE_TOOLS_ENV } from '../../vite.config';
import { REPO, WEB } from '../testing/contracts';

const read = (p: string) => readFileSync(p, 'utf-8');
const VITE_BIN = join(WEB, 'node_modules', 'vite', 'bin', 'vite.js');
const REFUSAL = /VITE_AGENT_PAGE_TOOLS is for the dev server only/;
/** review S-1: the public mode's refusal of a build that is not a production build. */
const DEV_REFUSAL = /is the site you deploy, so it must be a production build: vite build refuses to start with NODE_ENV=/;
/** check-bundle.mjs --hosted on a development build (review S-1): DEV compiled true in a file, and the hosted chunk without DEV:!1. */
const DEV_ON = (file: string) =>
  `${file} holds a development build ("DEV:!0"): a hosted build is a production build only (a development build ships this checkout's absolute source paths)`;
const NOT_PROD = (chunk: string) =>
  `hosted: ${chunk} does not show a production build (DEV:!1 in the tool rule, src/agent/policy.ts), so the gate cannot prove it is not a development build`;
const pluginNames = (c: UserConfig) => ((c.plugins ?? []) as Plugin[]).map((p) => p.name);
const configFor = (command: ConfigEnv['command'], mode: string) =>
  (viteConfig as (env: ConfigEnv) => UserConfig)({ command, mode, isSsrBuild: false, isPreview: false });
/** A clean environment for a child build: the shell's PATH and HOME and nothing else, plus the given settings. */
const childEnv = (more: Record<string, string>) => ({ PATH: process.env['PATH'] ?? '', HOME: process.env['HOME'] ?? '', ...more });
/** `vite build --mode <mode>` (public unless given) through the real CLI and the real config file, as an owner would type it, into outDir. */
const cliBuild = (outDir: string, env: Record<string, string>, mode = 'public') =>
  spawnSync(process.execPath, [VITE_BIN, 'build', '--mode', mode, '--outDir', outDir, '--logLevel', 'error'], { cwd: WEB, env: childEnv(env), encoding: 'utf8' });
/** The bundle gate's command line on one dist, as build:public and build:hosted run it (web/src as the source half). */
const gate = (dist: string, ...more: string[]) =>
  spawnSync(process.execPath, [join(WEB, 'scripts', 'check-bundle.mjs'), '--dist', dist, ...more], { encoding: 'utf8' });

const dirs: string[] = [];
afterEach(() => {
  while (dirs.length) rmSync(dirs.pop()!, { recursive: true, force: true });
});
const temp = (tag: string) => {
  const d = mkdtempSync(join(tmpdir(), `veil-s5gate-${tag}-`));
  dirs.push(d);
  return d;
};

describe('SHOULD-1: page tools belong to the dev server itself, not to NODE_ENV', () => {
  it('__DEV_SERVER__ comes from Vite\'s own command: "true" only for the dev server (serve), "false" for every build', () => {
    for (const mode of ['public', 'site', 'local-app', 'development', 'production', 'test']) {
      expect(configFor('build', mode).define?.['__DEV_SERVER__'], mode).toBe('false');
      expect(configFor('serve', mode).define?.['__DEV_SERVER__'], mode).toBe('true');
    }
    // makeConfig without a command (the tests' own in-process builds) is not the dev server
    expect(makeConfig('public').define?.['__DEV_SERVER__']).toBe('false');
    expect(makeConfig('public', { command: 'build' }).define?.['__DEV_SERVER__']).toBe('false');
    expect(makeConfig('public', { command: 'serve' }).define?.['__DEV_SERVER__']).toBe('true');
  });

  it('the refusal is a plugin of every config, and Vite runs it in builds only (never on the dev server or under vitest)', () => {
    expect(PAGE_TOOLS_ENV).toBe('VITE_AGENT_PAGE_TOOLS');
    for (const mode of ['public', 'site', 'local-app', 'test']) {
      for (const c of [makeConfig(mode), configFor('build', mode), configFor('serve', mode)]) expect(pluginNames(c), mode).toContain('page-tools-dev-only');
    }
    const p = (makeConfig('public').plugins as Plugin[]).find((x) => x.name === 'page-tools-dev-only');
    expect(p?.apply).toBe('build');
  });

  it('vite build refuses VITE_AGENT_PAGE_TOOLS set to any value in the shell (the real CLI), and writes nothing', () => {
    for (const value of ['1', '0', '']) {
      const out = temp('refused');
      const r = cliBuild(out, { VITE_AGENT_URL: 'https://door.example.invalid', [PAGE_TOOLS_ENV]: value });
      expect(r.status, `${JSON.stringify(value)}: ${r.stdout}`).not.toBe(0);
      expect(`${r.stdout}${r.stderr}`, JSON.stringify(value)).toMatch(REFUSAL);
      expect(readdirSync(out), JSON.stringify(value)).toEqual([]);
    }
  }, 120_000);

  it('vite build refuses VITE_AGENT_PAGE_TOOLS from a web/.env file too (the files Vite itself reads for the mode)', async () => {
    for (const [file, line] of [['.env.public', 'VITE_AGENT_PAGE_TOOLS=1'], ['.env', 'VITE_AGENT_PAGE_TOOLS='], ['.env.local', 'VITE_AGENT_PAGE_TOOLS=yes']] as const) {
      const envDir = temp('envdir');
      writeFileSync(join(envDir, file), `${line}\n`);
      const cfg = makeConfig('public', { command: 'build' });
      const err = await build({ ...cfg, configFile: false, logLevel: 'silent', mode: 'public', envDir, build: { ...cfg.build, outDir: temp('out'), write: false } })
        .then(() => null, (e: unknown) => e as Error);
      expect(err, file).not.toBeNull();
      expect(err!.message, file).toMatch(REFUSAL);
    }
  }, 60_000);

  /**
   * One in-process Vite call with NODE_ENV unset, as `make web-hosted` builds (env -u NODE_ENV). vitest itself runs with NODE_ENV=test,
   * and Vite keeps a NODE_ENV it finds set, so a file's NODE_ENV line would never count. Vite writes NODE_ENV and VITE_USER_NODE_ENV (the
   * NODE_ENV line it read from an env file) into process.env, so both are put back after.
   */
  async function withNodeEnvUnset<T>(fn: () => Promise<T>): Promise<T> {
    const saved = { node: process.env['NODE_ENV'], user: process.env['VITE_USER_NODE_ENV'] };
    delete process.env['NODE_ENV'];
    delete process.env['VITE_USER_NODE_ENV'];
    try {
      return await fn();
    } finally {
      for (const [key, value] of [['NODE_ENV', saved.node], ['VITE_USER_NODE_ENV', saved.user]] as const) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  }

  it('vite build --mode public refuses NODE_ENV=development from a web/.env file too (make web-hosted unsets it in the shell only; review S-1)', async () => {
    const inline = (envDir: string) => {
      const cfg = makeConfig('public', { command: 'build' });
      return { ...cfg, configFile: false as const, logLevel: 'silent' as const, mode: 'public', envDir, build: { ...cfg.build, outDir: temp('out'), write: false } };
    };
    const resolved = (envDir: string) => withNodeEnvUnset(() => resolveConfig(inline(envDir), 'build', 'production', 'production'));
    const before = { node: process.env['NODE_ENV'], user: process.env['VITE_USER_NODE_ENV'] };
    // control: NODE_ENV unset and no NODE_ENV line resolve a production build, so the refusals below come from the file's line alone
    const plain = temp('envdir');
    writeFileSync(join(plain, '.env.public'), '# no NODE_ENV line\n');
    expect((await resolved(plain)).isProduction).toBe(true);
    for (const file of ['.env.public', '.env', '.env.public.local']) {
      const envDir = temp('envdir');
      writeFileSync(join(envDir, file), 'NODE_ENV=development\n');
      expect((await resolved(envDir)).isProduction, file).toBe(false);          // precondition: Vite read the line (a development build)
      const err = await withNodeEnvUnset(() => build(inline(envDir)).then(() => null, (e: unknown) => e as Error));
      expect(err, file).not.toBeNull();
      expect(err!.message, file).toMatch(DEV_REFUSAL);
    }
    expect({ node: process.env['NODE_ENV'], user: process.env['VITE_USER_NODE_ENV'] }).toEqual(before); // nothing leaks into the next test
  }, 60_000);

  /**
   * src/agent/policy.ts alone, compiled by `vite build` with this config as an iife, then run in a fresh context. The build's environment
   * has NODE_ENV=development and VITE_AGENT_PAGE_TOOLS=1 (both wrong settings of SHOULD-1), and the refusal plugin is taken out: planted,
   * the flag and the development build got past the build's refusals. Vite reads the flag from the process environment, as it would from
   * an owner's shell.
   */
  async function compilePolicy(define: Record<string, string>): Promise<{ code: string; allow: unknown }> {
    const cfg = makeConfig('public', { command: 'build' });
    const plugins = (cfg.plugins as Plugin[]).filter((p) => p.name !== 'page-tools-dev-only');
    const saved = { node: process.env['NODE_ENV'], flag: process.env[PAGE_TOOLS_ENV] };
    process.env['NODE_ENV'] = 'development';
    process.env[PAGE_TOOLS_ENV] = '1';
    try {
      const out = await build({
        ...cfg, plugins, configFile: false, logLevel: 'silent', mode: 'public', envDir: false,
        define: { ...cfg.define, ...define },
        build: {
          ...cfg.build, outDir: temp('policy'), write: false, minify: 'esbuild', rollupOptions: {},
          lib: { entry: join(WEB, 'src', 'agent', 'policy.ts'), formats: ['iife'], name: 'Policy', fileName: 'policy' },
        },
      });
      const first = (Array.isArray(out) ? out[0] : out) as { output: { code?: string }[] };
      const code = first.output[0]!.code!;
      const ctx: { Policy?: { ALLOW_PAGE_TOOLS?: unknown } } = {};
      runInNewContext(code, ctx);
      return { code, allow: ctx.Policy?.ALLOW_PAGE_TOOLS };
    } finally {
      for (const [key, value] of [['NODE_ENV', saved.node], [PAGE_TOOLS_ENV, saved.flag]] as const) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  }

  it('a NODE_ENV=development compile of the tool rule evaluates false, even with the flag forced in; compiled as the dev server it is true', async () => {
    const off = await compilePolicy({});
    expect(off.code).toMatch(/DEV:!0/);                          // precondition: NODE_ENV=development took, DEV is compiled true
    expect(off.code).toMatch(/VITE_AGENT_PAGE_TOOLS:"1"/);       // precondition: the flag is compiled in (the S4 rule would allow here)
    expect(off.allow).toBe(false);                               // the claim: page tools are off all the same
    expect(off.code).toMatch(/DEV_SERVER:!1/);                   // because a build is never the dev server (the form the gate reads)
    // the harness sees a true when there is one: the same compile with __DEV_SERVER__ as the dev server sets it
    const on = await compilePolicy({ __DEV_SERVER__: 'true' });
    expect(on.code).toMatch(/DEV_SERVER:!0/);
    expect(on.allow).toBe(true);
  }, 60_000);
});

describe('SHOULD-2: the hosted-build gate (check-bundle.mjs --hosted) on a real hosted build', () => {
  it('a production hosted build (the real CLI, NODE_ENV unset as make web-hosted builds it) shows the tool rule off and passes --hosted; planted faults in copies fail it', () => {
    const out = temp('hosted');
    const b = cliBuild(out, { VITE_AGENT_URL: 'https://door.example.invalid' });
    expect(b.status, `${b.stdout}${b.stderr}`).toBe(0);
    const assets = readdirSync(join(out, 'assets'));
    const hosted = assets.filter((n) => /^hosted-[A-Za-z0-9_-]{8}\.js$/.test(n));
    expect(hosted).toHaveLength(1);
    const chunkName = hosted[0]!;
    const chunk = read(join(out, 'assets', chunkName));
    expect(chunk).toContain('DEV_SERVER:!1');                    // the rule as built: off
    expect(chunk).toContain('DEV:!1');                           // in a production build (review S-1: the gate reads it)
    expect(chunk).toContain('VITE_AGENT_PAGE_TOOLS:void 0');     // and no flag
    expect(chunk).toContain('/v1/agent/turn');

    // the gate as make web-hosted runs it passes; the no-env mode fails the same folder on the turn URL in the hosted chunk alone
    const ok = gate(out, '--hosted');
    expect(ok.status, `${ok.stdout}${ok.stderr}`).toBe(0);
    expect(ok.stdout).toMatch(new RegExp(`^check-bundle: hosted build: assets/${chunkName.replace(/[.-]/g, '\\$&')}, tool rule compiled off 1 time$`, 'm'));
    expect(ok.stdout).toMatch(/^check-bundle: brand: \d+ mark files and \d+ signatures, 0 found$/m);
    expect(ok.stdout).toMatch(/^check-bundle: PASS$/m);
    const plain = gate(out);
    expect(plain.status).toBe(1);
    expect(plain.stderr).toBe(`FAIL assets/${chunkName} holds the door turn URL ("/v1/agent/turn"): a build without VITE_AGENT_URL must hold none of the AI path\n`);

    // planted faults, each in its own copy, read by the gate's AI path half (the function the CLI runs)
    const main = assets.find((n) => /^main-[A-Za-z0-9_-]{8}\.js$/.test(n))!;
    expect(main).toBeTruthy();
    const edit = (f: string, from: string, to: string) => writeFileSync(f, read(f).replace(from, to));
    const plants: [string, (d: string) => void, string][] = [
      ['x-api-key in the hosted chunk', (d) => appendFileSync(join(d, 'assets', chunkName), ';const h={"X-Api-Key":k};'),
        `assets/${chunkName} holds the x-api-key header ("x-api-key", in any case): a hosted build never does`],
      ['the turn URL in the main chunk', (d) => appendFileSync(join(d, 'assets', main), ';const t="https://door.example.invalid/v1/agent/turn";'),
        `assets/${main} holds the door turn URL ("/v1/agent/turn"): a hosted build holds it in the hosted chunk only`],
      ['the tool rule compiled on', (d) => edit(join(d, 'assets', chunkName), 'DEV_SERVER:!1', 'DEV_SERVER:!0'),
        `assets/${chunkName} holds the tool rule compiled on ("DEV_SERVER:!0"): the AI could use the page's own query code, and no build may allow that`],
      ['the page tools flag compiled in', (d) => edit(join(d, 'assets', chunkName), 'VITE_AGENT_PAGE_TOOLS:void 0', 'VITE_AGENT_PAGE_TOOLS:"1"'),
        `assets/${chunkName} holds the page tools flag compiled in (VITE_AGENT_PAGE_TOOLS with a value): vite build must never take it`],
      ['a development build (review S-1)', (d) => edit(join(d, 'assets', chunkName), 'DEV:!1', 'DEV:!0'), DEV_ON(`assets/${chunkName}`)],
      ['the rule without DEV (review S-1)', (d) => edit(join(d, 'assets', chunkName), 'DEV:!1,', ''), NOT_PROD(`assets/${chunkName}`)],
      ['no hosted chunk', (d) => rmSync(join(d, 'assets', chunkName)),
        'hosted: no hosted chunk (assets/hosted-<hash>.js), so this build has no door URL; build it with make web-hosted URL=<the door Worker URL>'],
    ];
    for (const [what, put, line] of plants) {
      const d = temp('planted');
      cpSync(out, d, { recursive: true });
      put(d);
      const errors = (agentPath(d, { hosted: true }) as { errors: string[] }).errors;
      expect(errors, what).toContain(line);
    }
    // one planted fault through the CLI: exit 1 and its FAIL line
    const d = temp('planted-cli');
    cpSync(out, d, { recursive: true });
    appendFileSync(join(d, 'assets', main), ';const t="/v1/agent/turn";');
    const no = gate(d, '--hosted');
    expect(no.status).toBe(1);
    expect(no.stderr).toBe(`FAIL assets/${main} holds the door turn URL ("/v1/agent/turn"): a hosted build holds it in the hosted chunk only\n`);
    expect(no.stdout).toMatch(/^check-bundle: FAIL \(1\)$/m);
  }, 240_000);

  it('a NODE_ENV=development build never passes (review S-1): the public mode refuses it before writing anything; the same build in another mode shows the tool rule off and fails --hosted as a development build', () => {
    // the public mode (make web-public, make web-hosted, npm run build:public and build:hosted) refuses a build that is not a production one
    for (const value of ['development', 'test']) {
      const out = temp('dev-refused');
      const r = cliBuild(out, { NODE_ENV: value, VITE_AGENT_URL: 'https://door.example.invalid' });
      expect(r.status, `${value}: ${r.stdout}`).not.toBe(0);
      expect(`${r.stdout}${r.stderr}`, value).toMatch(DEV_REFUSAL);
      expect(readdirSync(out), value).toEqual([]);
    }
    // the same development build where that refusal does not stand (the site mode, which nobody deploys): the gate is the second guard
    const out = temp('dev-hosted');
    const b = cliBuild(out, { NODE_ENV: 'development', VITE_AGENT_URL: 'https://door.example.invalid' }, 'site');
    expect(b.status, `${b.stdout}${b.stderr}`).toBe(0);
    const chunkName = readdirSync(join(out, 'assets')).find((n) => /^hosted-[A-Za-z0-9_-]{8}\.js$/.test(n)) ?? '';
    const chunk = read(join(out, 'assets', chunkName));
    expect(chunk).toMatch(/DEV:!0/);                             // NODE_ENV=development took: the S4 rule read DEV alone and would be on here
    expect(chunk).toContain('DEV_SERVER:!1');                    // SHOULD-1: the rule as built is off all the same (a build is never the dev server)
    expect(chunk).toContain('VITE_AGENT_PAGE_TOOLS:void 0');     // and no flag
    // the gate fails it on exactly the two development build lines: nothing else in the build trips it
    const no = gate(out, '--hosted');
    expect(no.status, no.stdout).toBe(1);
    expect(no.stderr).toBe(`FAIL ${DEV_ON(`assets/${chunkName}`)}\nFAIL ${NOT_PROD(`assets/${chunkName}`)}\n`);
    expect(no.stdout).toMatch(/^check-bundle: FAIL \(2\)$/m);
  }, 240_000);

  it('make web-hosted URL=<https URL> builds the public mode with the door URL and NODE_ENV unset, runs --hosted (npm run build:hosted), and ends with the site-output check', () => {
    const mk = read(join(REPO, 'Makefile'));
    expect(mk).toMatch(/^\.PHONY:.*\sweb-hosted(\s|$)/m);
    const recipe = /^web-hosted:\n((?:\t.*\n)+)/m.exec(mk)?.[1] ?? '';
    expect(recipe).toMatch(/VITE_AGENT_URL="\$\(URL\)"/);
    expect(recipe).toMatch(/env -u NODE_ENV /);
    expect(recipe).toMatch(/npm --prefix web run build:hosted$/m);
    expect(recipe).not.toMatch(/VITE_AGENT_PAGE_TOOLS/);       // never set and never quietly unset: the build refuses it
    // review N-1 (plant M02) and S-2: the last command checks that nothing from tools/deploy is in the folder just built, so its last
    // line (deploy-dist: PASS (0), pinned below) is the target's last line
    const lines = recipe.trimEnd().split('\n');
    // WOA-WORDING review SHOULD-1, on purpose: the wording gate reads dist-public between the build and the site-output check
    // (pages/explore/wordingWiring.test.ts pins that line)
    expect(lines.findIndex((l) => /run build:hosted$/.test(l))).toBe(lines.length - 3);
    expect(lines.at(-2)).toMatch(/ npm --prefix web run check:wording -- --dist dist-public$/);
    expect(lines.at(-1)).toMatch(/^\tPATH=\S+ node tools\/deploy\/check-dist\.mjs --require web\/dist-public$/);
    const pkg = JSON.parse(read(join(WEB, 'package.json'))) as { scripts: Record<string, string> };
    // R1 W3 (RELATE-DESIGN sec 5.3, Orbit Q11): exactly one wasm in the public and the hosted build
    expect(pkg.scripts['build:hosted']).toBe('vite build --mode public && node scripts/check-bundle.mjs --dist dist-public --hosted --require-wasm');
    expect(pkg.scripts['build:public']).toBe('vite build --mode public && node scripts/check-bundle.mjs --dist dist-public --require-wasm');
  });

  it('make web-hosted stops with its usage line, before any build, on a missing or non-https URL', () => {
    for (const url of ['', 'http://door.example.invalid', 'door.example.invalid', 'https://']) {
      const r = spawnSync('make', ['-s', 'web-hosted', `URL=${url}`], { cwd: REPO, encoding: 'utf8' });
      expect(r.status, url).toBe(2);
      expect(`${r.stdout}${r.stderr}`, url).toMatch(/usage: make web-hosted URL=<the door Worker's https URL>/);
    }
  });
});

describe('S5 review S-2: docs/DEPLOY-WORKER.md names the gate, not hand checks', () => {
  const doc = read(join(REPO, 'docs', 'DEPLOY-WORKER.md'));
  const section = (n: number) => new RegExp(`^## ${n}\\. [^\\n]*\\n([\\s\\S]*?)^## ${n + 1}\\. `, 'm').exec(doc)?.[1] ?? '';

  it('section 3 runs make web-hosted and says what its hosted mode checks; nothing in the checklist is held by hand any more', () => {
    const s3 = section(3);
    expect(s3.length).toBeGreaterThan(800);
    for (const s of ['make web-hosted URL=', 'check-bundle.mjs --dist dist-public --hosted', 'check-bundle: PASS', 'deploy-dist: PASS (0)', 'assets/hosted-<hash>.js',
      '/v1/agent/turn', 'api.anthropic.com', 'access-control-allow-methods', 'x-api-key', 'DEV_SERVER:!1', 'DEV:!1', 'DEV:!0', 'VITE_AGENT_PAGE_TOOLS',
      'NODE_ENV=development']) expect(s3, s).toContain(s);
    // The S4 hand checks were grep commands over dist-public (DEV:!0 and DEV:!1 among them). None is left: the gate reads DEV itself now
    // (review S-1), so the page names DEV:!1 as what the gate checks, and no grep command of any kind may come back.
    expect(doc).not.toMatch(/by hand|stopgap|until S5-GATE|\bgrep\b/i);
    expect(doc).not.toMatch(/fails on the hosted build by design/);   // the S5 text: no gate could pass a hosted build then
  });

  it('section 3 names the real last line of make web-hosted, deploy-dist: PASS (0), which the site-output check prints last on a pass (review S-2)', () => {
    const s3 = section(3);
    expect(s3).toMatch(/It must print `check-bundle: PASS`, and its last line must be `deploy-dist: PASS \(0\)`/);
    expect(s3).not.toMatch(/last line must be `check-bundle: PASS`/);
    // the target's last command (pinned in the recipe test above) on a clean folder: exit 0 and that exact last line
    const d = temp('dist');
    writeFileSync(join(d, 'index.html'), '<!doctype html><title>x</title>\n');
    const r = spawnSync(process.execPath, [join(REPO, 'tools', 'deploy', 'check-dist.mjs'), '--require', d], { encoding: 'utf8' });
    expect(r.status, r.stdout).toBe(0);
    expect(r.stdout.trimEnd().split('\n').at(-1)).toBe('deploy-dist: PASS (0)');
  });

  it('section 3 says the public build is a production build only, refused otherwise from the shell or a web/.env file, and the gate fails a development build (review S-1)', () => {
    const s3 = section(3);
    expect(s3).not.toMatch(/so you get a normal production build/);   // the old claim: the target alone gave one, and a web/.env* line beat it
    expect(s3).toMatch(/`vite build --mode public`[^\n]*refuses[^\n]*`NODE_ENV=development`[^\n]*`web\/\.env\*`/);
    expect(/^6\. [^\n]*/m.exec(s3)?.[0]).toMatch(/`DEV:!1`[^\n]*`DEV:!0`[^\n]*development build/);
    expect(s3).toMatch(/^\| Production build only[^\n]*refuses[^\n]*\|[^\n]*refuses[^\n]*DEV:!1/m);
  });

  it('the build settings are refused by the build itself: the doc no longer asks the owner to hold NODE_ENV or the flag by hand', () => {
    expect(doc).toMatch(/`vite build` (?:stops|refuses)[^\n]*VITE_AGENT_PAGE_TOOLS/);
    expect(read(join(REPO, 'docs', 'AI-LOCAL-RUN.md'))).toMatch(/`vite build` refuses to start with it set/);
  });
});
