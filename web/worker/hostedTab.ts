// The browser half of the ai-mock case for the hosted door over the real tab runtime (RELATE-DESIGN sec 4.3 last bullet, B2 FIX-1 SHOULD-1).
// worker/e2e.test.ts calls runHostedTabQuestion: it builds a one-page harness with vite (the page imports the REAL hostedDoor, the fixture
// door for the demo world and the real tab runtime, with the production switches: no page tools), serves it on 127.0.0.1 with the site's
// _headers, and drives it in Chromium against the real local door (dev.ts, over the real handler) and the mock Anthropic, both on 127.0.0.1 only.
// Nothing leaves 127.0.0.1: the browser context aborts and records any other host. Without a Chromium binary the case skips and says why.
//   VEIL_CHROMIUM=<path to a chromium binary>   default: the playwright-core 1.64 download in ~/.cache/ms-playwright (if it is there)
//   VEIL_E2E_PORT=<port>                        the page server's port; default 0 (a free one), as the door and the mock use
import { existsSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from '../e2e/serve.mjs';

const WEB = fileURLToPath(new URL('..', import.meta.url));
const DEMO = join(WEB, 'public', 'data', 'demo');

/** The Chromium binary to use, or null (and the reason it is missing). */
export function chromiumPath(): { path: string | null; why: string } {
  const path = process.env.VEIL_CHROMIUM || join(homedir(), '.cache', 'ms-playwright', 'chromium-1248', 'chrome-linux64', 'chrome');
  return existsSync(path) ? { path, why: '' } : { path: null, why: `no Chromium at ${path}; set VEIL_CHROMIUM` };
}

/** The harness page: the real wiring main.tsx loads (fixture door for the demo world wrapped by hostedDoor), plus two counters. */
async function buildHarness(): Promise<{ dir: string; dist: string }> {
  const { build } = await import('vite');
  const dir = mkdtempSync(join(tmpdir(), 'ai-mock-tab-'));
  const at = (p: string) => JSON.stringify(join(WEB, 'src', p));
  writeFileSync(join(dir, 'index.html'), '<!doctype html><html><head><meta charset="utf-8"><title>ai-mock tab harness</title></head><body><script type="module" src="./h.ts"></script></body></html>');
  writeFileSync(join(dir, 'h.ts'), `import { createFixtureBackend } from ${at('backend/fixture')};
import { hostedDoor } from ${at('backend/hosted')};
import { tabRuntime } from ${at('core/relate')};
const rt = tabRuntime('demo');
const seen = { turns: [] as string[], fixed: 0 };
const realFetch = globalThis.fetch.bind(globalThis);
globalThis.fetch = ((input: any, init?: any) => {
  if (String(input && input.url ? input.url : input).endsWith('/v1/agent/turn')) seen.turns.push(rt.state().s);
  return realFetch(input, init);
}) as typeof fetch;
const fixed = rt.fixed.bind(rt);
(rt as any).fixed = (...a: any[]) => { seen.fixed++; return (fixed as any)(...a); };
const door = new URLSearchParams(location.search).get('door')!;
(globalThis as any).__aimock = { backend: hostedDoor(createFixtureBackend({ dataset: 'demo' }), door), rt, seen };
`);
  await build({
    configFile: false, root: dir, base: './', logLevel: 'error',
    esbuild: { jsx: 'automatic', jsxImportSource: 'preact' }, worker: { format: 'es' },
    define: { __TARGET__: '"site"', __BRAND__: 'false', __DEV_SERVER__: 'false' },
    build: { outDir: join(dir, 'dist'), emptyOutDir: true },
  });
  const dist = join(dir, 'dist');
  mkdirSync(join(dist, 'data', 'demo'), { recursive: true });
  const desc = JSON.parse(readFileSync(join(DEMO, 'tab-store.json'), 'utf8')) as { pack: { path: string } };
  for (const f of ['tab-store.json', desc.pack.path]) copyFileSync(join(DEMO, f), join(dist, 'data', 'demo', f));
  copyFileSync(join(WEB, 'public', '_headers'), join(dist, '_headers'));
  if (readdirSync(join(dist, 'assets')).filter((f) => /^worker-.*\.js$/.test(f)).length !== 1) throw new Error('the harness build has no worker chunk');
  return { dir, dist };
}

export interface HostedTabRun {
  /** What the tab said and the page counted, read in the browser. */
  stateAtAsk: string;
  finalState: string;
  healthAfter: string;
  /** The tab's state at the moment each door turn was sent. */
  turnStates: string[];
  /** How many fixed queries reached the tab's Relate worker. */
  workerQueries: number;
  kinds: string[];
  answer: { text: string; measure_text: string | null };
  /** Every URL the page tried off 127.0.0.1 (must be none) and every page error. */
  foreign: string[];
  pageErrors: string[];
}

/** One question through the real hostedDoor in Chromium: the tab starts (as Explore starts it), the question is asked while it loads. */
export async function runHostedTabQuestion(doorUrl: string, question: string): Promise<HostedTabRun> {
  const exe = chromiumPath().path;
  if (!exe) throw new Error('no Chromium');
  const harness = await buildHarness();
  const port = Number(process.env.VEIL_E2E_PORT || 0);
  const server = await startServer({ dist: harness.dist, port });
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ executablePath: exe, args: ['--no-sandbox'] });
  const foreign: string[] = [];
  const pageErrors: string[] = [];
  try {
    const ctx = await browser.newContext({ userAgent: 'Mozilla/5.0' });
    await ctx.route('**/*', (route) => {
      const u = new URL(route.request().url());
      if (u.hostname === '127.0.0.1') return route.continue();
      foreign.push(u.href);
      return route.abort();
    });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => pageErrors.push(e.message));
    await page.goto(`http://127.0.0.1:${server.port}/?door=${encodeURIComponent(doorUrl)}`, { waitUntil: 'load' });
    await page.waitForFunction(() => (globalThis as unknown as { __aimock?: unknown }).__aimock !== undefined);
    const out = await page.evaluate(async (q) => {
      const g = globalThis as unknown as { __aimock: { backend: any; rt: any; seen: { turns: string[]; fixed: number } } };
      const { backend, rt, seen } = g.__aimock;
      rt.start();   // what Explore does after its first paint: the door never starts the runtime
      if (rt.state().s === 'off') await new Promise<void>((ok) => { const off = rt.subscribe((s: { s: string }) => { if (s.s !== 'off') { off(); ok(); } }); });
      const stateAtAsk: string = rt.state().s;
      const step = await backend.explore({ text: q });
      const health = await backend.health();
      const a = step.ui.components[0];
      return {
        stateAtAsk, finalState: rt.state().s as string, healthAfter: health.agent as string, turnStates: seen.turns, workerQueries: seen.fixed,
        kinds: step.ui.components.map((c: { kind: string }) => c.kind), answer: { kind: a.kind as string, text: a.text as string, measure_text: (a.measure_text ?? null) as string | null },
      };
    }, question);
    return { ...out, kinds: out.kinds, answer: out.answer, foreign, pageErrors };
  } finally {
    await browser.close();
    await server.close();
    rmSync(harness.dir, { recursive: true, force: true });
  }
}
