// The public face of the tab runtime (S2-W0 stub, bodies by R1 W3). RELATE_TAB_WIRED is true since R2 W5b, with its proofs below; LIVE_OK stays empty,
// useLiveRun stays the identity. index.ts has its own door scan (carry from the S2-W0 re-check): it opens no door at all, and of the page-side runtime
// files only client.ts may build the one Worker and fetch the one descriptor, and only runtime.ts may hold the one lazy import (of the client).
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { RelateRun } from '../../analytics/types';
import { BANNED, DOORS } from './doors.testutil';
import type { TabRuntime, TabState } from './runner';
import * as fixed from './fixed';
import * as hooks from './hooks';
import * as runtime from './runtime';
import {
  LIVE_OK, RELATE_TAB_WIRED, autoStartsHere, fixedText, shouldAutoStart, tabRuntime, useLiveRun, useRelateAutoStart, useRelateRunner, useRelateTab,
} from './index';

const HERE = dirname(fileURLToPath(import.meta.url));
/** Source without comments (line comments that start a line or follow a space, and block comments), so a door named in prose is not a door. */
const code = (f: string): string => readFileSync(join(HERE, f), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');
const count = (src: string, re: RegExp): number => [...src.matchAll(new RegExp(re.source, 'g'))].length;

describe('the index', () => {
  const run: RelateRun = { state: 'recorded' } as unknown as RelateRun;
  it('RELATE_TAB_WIRED is true (R2 W5b flipped it, with the proofs in "the flip" below); LIVE_OK stays empty until W5a', () => {
    expect(RELATE_TAB_WIRED).toBe(true);
    expect(LIVE_OK.size).toBe(0);
  });
  it('useLiveRun returns the very same run', () => {
    expect(useLiveRun(run, 'demo')).toBe(run);
  });
  it('the W3 names are the built bodies, and getting a runtime starts nothing', () => {
    expect(fixedText).toBe(fixed.fixedText);
    expect(shouldAutoStart).toBe(runtime.shouldAutoStart);
    expect(useRelateTab).toBe(hooks.useRelateTab);
    expect(useRelateRunner).toBe(hooks.useRelateRunner);
    expect(useRelateAutoStart).toBe(hooks.useRelateAutoStart);
    const rt = tabRuntime('demo');
    expect(tabRuntime('demo')).toBe(rt);
    expect(tabRuntime('demo')).toBe(rt);
    expect(rt.dataset).toBe('demo');
    expect(rt.state()).toEqual({ s: 'off' });
    expect(rt.runner()).toBeNull();
    expect(shouldAutoStart('explore', { saveData: false, deviceMemory: null })).toBe(true);
    expect(shouldAutoStart('landing', { saveData: false, deviceMemory: null })).toBe(true); // R1 S6: Home, once its example is in view
    expect(shouldAutoStart('off', { saveData: false, deviceMemory: null })).toBe(false);
  });
});

describe('door scan of the page-side runtime files', () => {
  const PAGE_SIDE = ['index.ts', 'runtime.ts', 'fixed.ts', 'hooks.ts', 'client.ts'];
  it('index.ts opens no door at all: no wasm, no worker, no network, no storage, no dynamic import', () => {
    expect(code('index.ts')).not.toMatch(BANNED);
  });
  it('fixed.ts and hooks.ts open no door either', () => {
    for (const f of ['fixed.ts', 'hooks.ts']) expect(code(f), f).not.toMatch(BANNED);
  });
  it('exactly one Worker (in client.ts, the module form on worker.ts), one descriptor fetch (client.ts) and one lazy import (runtime.ts, of the client)', () => {
    const all = Object.fromEntries(PAGE_SIDE.map((f) => [f, code(f)]));
    const allowed: Record<string, Record<string, number>> = { 'client.ts': { 'new Worker': 1, '\\bfetch\\s*\\(': 1 }, 'runtime.ts': { '\\bimport\\s*\\(': 1 } };
    for (const f of PAGE_SIDE) {
      for (const d of DOORS) {
        const n = count(all[f]!, d.re);
        expect(n, `${f}: ${d.name}`).toBe(allowed[f]?.[d.name] ?? 0);
      }
    }
    expect(all['client.ts']).toContain("new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })");
    expect(all['runtime.ts']).toContain("import('./client')");
  });
  it('the static graph: only client.ts imports the parsers or the client; runtime.ts takes the client by type only', () => {
    const specs = (src: string) => [...src.matchAll(/^import\s+(type\s+)?[^'"]*?from\s+'([^']+)'/gm)].map((m) => ({ type: !!m[1], spec: m[2]! }));
    for (const f of ['index.ts', 'runtime.ts', 'fixed.ts', 'hooks.ts']) {
      for (const s of specs(code(f))) {
        expect(['./client', './worker', './loader', './cache'].includes(s.spec) && !s.type, `${f} imports ${s.spec}`).toBe(false);
        if (s.spec === './protocol') expect(s.type, `${f} imports the protocol parsers`).toBe(true);
      }
    }
  });
});

// R2 W5b: the proofs that go with RELATE_TAB_WIRED = true (RELATE-DESIGN sec 2.2): the site build carries the worker and exactly one wasm (the
// three site builds refuse to build without it), Explore is the page that starts it, the tab store is the snapshot the page draws (dataset and
// sha), and engineFor hands the Without AI questions to Relate in the tab exactly when it is ready on that snapshot.
describe('the flip', () => {
  const WEB = join(HERE, '..', '..', '..');
  const json = (...p: string[]) => JSON.parse(readFileSync(join(WEB, ...p), 'utf-8')) as Record<string, any>;
  it('every site build requires exactly one wasm in its output (check-bundle --require-wasm): a build without Relate in it cannot ship', () => {
    const scripts = json('package.json').scripts as Record<string, string>;
    for (const k of ['build:site', 'build:public', 'build:hosted']) expect(scripts[k], k).toMatch(/check-bundle\.mjs .*--require-wasm/);
  });
  it('the worker is built from client.ts (one module Worker on worker.ts) and Explore starts the runtime through the one auto-start hook', () => {
    expect(code('client.ts')).toContain("new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })");
    const explore = readFileSync(join(WEB, 'src', 'pages', 'explore', 'Explore.tsx'), 'utf-8');
    expect(explore.match(/useRelateAutoStart\(/g)).toHaveLength(1);
    expect(explore).not.toMatch(/\.start\(\)/); // no second start: the hook is the one place Explore starts Relate
  });
  it('the tab store is the page\'s snapshot: tab-store.json names dataset demo and the manifest sha of meta.json and of the demo Health', () => {
    const tab = json('public', 'data', 'demo', 'tab-store.json');
    const meta = json('public', 'data', 'demo', 'meta.json');
    const health = json('src', 'fixtures', 'health_demo.json');
    expect(tab.dataset).toBe('demo');
    expect(tab.manifest_sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(tab.manifest_sha256).toBe(meta.snapshot.manifest_sha256);
    expect(tab.manifest_sha256).toBe(health.store.sha);
  });
  it('static copy keyed off the flag (Orbit Q10): Built on Relate no longer says no Relate engine runs in your tab; it says where Relate runs now', () => {
    const tabCard = json('..', 'contracts', 'ui_text.json').analytics.relate.where.tab; // Built on Relate, "What runs where"
    expect(RELATE_TAB_WIRED).toBe(true);
    expect(tabCard.body).not.toMatch(/No Relate engine runs in your tab|not.*in your tab yet/i);
    expect(tabCard.body).toContain('On Explore, Relate runs the fixed questions in your tab once it has started.');
  });
  // WOA-WORDING reconcile (R2 recheck carry item, N-b): the two ways to explore are named Trace and Ask (owner #381; check-wording bans the old
  // names), and the card keeps the tab card's condition, "once it has started"
  it('the "later" card says only what is true at merge (Orbit): Trace\'s answers on Explore run on Relate in your tab once it has started; the graph and Ask not yet', () => {
    const later = json('..', 'contracts', 'ui_text.json').analytics.relate.where.later; // Built on Relate, "What runs where"
    const all = `${later.kicker} ${later.title} ${later.body}`;
    expect(all).not.toMatch(/Relate in your tab, or on your machine|When it ships|\bLive\b/);
    expect(all).not.toMatch(/\b(with|without)\s+AI\b/i);
    expect(later.body).toBe("On Explore, Trace's answers already run on Relate in your tab once it has started. The graph and Ask's answers do not run on it there yet.");
  });
  it('engineFor with the flag as shipped: the tab engine exactly when the runtime is ready on that snapshot, else the page', async () => {
    const { engineFor } = await import('../../relate/engine');
    const health = json('src', 'fixtures', 'health_demo.json') as import('../../backend/types').Health;
    const data = { nodes: [], edges: [], layout: {} };
    const tab = json('public', 'data', 'demo', 'tab-store.json');
    const rt = (st: TabState) => ({ dataset: 'demo', state: () => st, subscribe: () => () => {} }) as unknown as TabRuntime;
    const ready = (sha: string) => rt({ s: 'ready', store: { dataset: 'demo', mode: 'ro_cached', key: null, relate: '1.0.1', counts: tab.counts, manifest_sha256: sha }, ms: { wasm: 0, fetch: 0, build: 0, open: 0, total: 0 } });
    expect(engineFor(health, {} as never, data, undefined, ready(tab.manifest_sha256))!.ranBy).toBe('relate_tab');
    expect(engineFor(health, {} as never, data, undefined, ready('0'.repeat(64)))!.ranBy).toBe('page');
    expect(engineFor(health, {} as never, data, undefined, rt({ s: 'failed', code: 'unsupported' }))!.ranBy).toBe('page');
    expect(engineFor(health, {} as never, data)!.ranBy).toBe('page');
  });
});

describe('autoStartsHere: the header may say "starting" only where the auto-start will start Relate', () => {
  const env = { saveData: false, deviceMemory: null };
  const browser = { Worker: function Worker() {}, WebAssembly: {} };
  it('Explore in a browser with a module Worker and WebAssembly, no Save-Data, enough memory: yes', () => {
    expect(autoStartsHere('explore', env, browser)).toBe(true);
    expect(autoStartsHere('explore', { saveData: false, deviceMemory: 8 }, browser)).toBe(true);
    expect(autoStartsHere('landing', env, browser)).toBe(true); // R1 S6: Home, once its example is in view
  });
  it('no: another route (the local app passes "local"), Save-Data, under 4 GB, no Worker, no WebAssembly', () => {
    expect(autoStartsHere('local', env, browser)).toBe(false);
    expect(autoStartsHere('off', env, browser)).toBe(false); // Home before its example is in view (R1 S6)
    expect(autoStartsHere('explore', { saveData: true, deviceMemory: null }, browser)).toBe(false);
    expect(autoStartsHere('explore', { saveData: false, deviceMemory: 2 }, browser)).toBe(false);
    expect(autoStartsHere('explore', env, { WebAssembly: {} })).toBe(false);
    expect(autoStartsHere('explore', env, { Worker: browser.Worker })).toBe(false);
  });
  it('in this test process (node: no Worker global) the default answer is no, so the unit suites never show the starting row by accident', () => {
    expect(autoStartsHere('explore')).toBe(typeof (globalThis as { Worker?: unknown }).Worker === 'function');
  });
});
