// dev.ts, the local door (STEP3 S3, design sec 3 dev.ts, sec 7): a node http adapter over the real door handler, bound to 127.0.0.1,
// env from process.env only (known Worker names; ALLOWED_ORIGINS never), the in-memory ledger, CORS for localhost pages only, a turn kept
// alive after its client goes away (as ctx.waitUntil keeps it on Cloudflare, S2b), the mock reached only through an injected fetch made
// in dev.ts, and logs of route, status and code only. Then the socket smoke (dev.ts, the mock server and ask.ts over 127.0.0.1) and the
// commands step 3 runs, as child processes. No key and no network: every socket is on 127.0.0.1, and the door here has no key or a mock.
import { spawn, type ChildProcess } from 'node:child_process';
import { request } from 'node:http';
import { fileURLToPath } from 'node:url';
import { readFileSync, readdirSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sha256Hex } from '../src/agent/canonical';
import { FIXTURE } from '../src/agent/testkit';
import { main as ask, type Line } from './ask';
import { DEV_HOST, DEV_PORT, devEnv, main as devMain, mockRoute, startDev } from './dev';
import { canaryHits, netGuard, scratch } from './e2ekit';
import { MOCK_ANSWER, message, startMock } from './mock-anthropic';
import { memLedger } from './src/ledger';
import { ANTHROPIC_URL } from './src/upstream';
import { MAX_BODY_BYTES } from './src/validate';
import { CANARY_KEY, CANARY_SALT, CANARY_SIG, question, turnReq } from './src/testkit';

const guard = { off: [] as string[], restore: () => undefined as void };
const tmp = scratch();
const GRAPH = tmp.file('graph.json', JSON.stringify(FIXTURE));
beforeAll(() => { Object.assign(guard, netGuard()); });
afterAll(() => { guard.restore(); tmp.remove(); expect(guard.off).toEqual([]); });

const PER_TURN = 405;                                                // MOCK_USAGE at the allowance prices
const today = () => new Date().toISOString().slice(0, 10);
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
/** A process env as the step 3 runner gives it, with the canaries for secrets. `key` false: no ANTHROPIC_API_KEY at all. */
const penv = (key: boolean, extra: Record<string, string> = {}): Record<string, string> => ({
  LIVE: 'on', LIVE_FROM: today(), LIVE_UNTIL: inDays(1), SIG_KEY: CANARY_SIG, IP_SALT: CANARY_SALT, ...(key ? { ANTHROPIC_API_KEY: CANARY_KEY } : {}), ...extra,
});
/** A mock 200 answer body (MOCK_USAGE: PER_TURN micro-USD). */
const answerBody = (): string => (message([{ type: 'text', text: MOCK_ANSWER }], 'end_turn') as { text: string }).text;
const holds = (l: ReturnType<typeof memLedger>) => Object.keys(l.kv.dump()).filter((k) => k.startsWith('t:'));
const json = async (r: Response) => (await r.json()) as Record<string, unknown>;
const postTurn = async (url: string, headers: Record<string, string> = {}) =>
  fetch(`${url}/v1/agent/turn`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(await turnReq([question()])) });

describe('devEnv: the env comes from process.env only, the known Worker names', () => {
  it('takes the Worker names it knows, drops every other name, and never ALLOWED_ORIGINS (CORS stays on localhost pages)', () => {
    const e = devEnv({ ...penv(true), ALLOWED_ORIGINS: 'https://evil.example', DAILY_BUDGET_MICRO: '5', UPSTREAM_TIMEOUT_MS: '200', TURNSTILE_SECRET: 't', HOME: '/home/fixture', PATH: '/bin', OTHER: 'x' });
    expect(Object.keys(e).sort()).toEqual(['ANTHROPIC_API_KEY', 'DAILY_BUDGET_MICRO', 'IP_SALT', 'LIVE', 'LIVE_FROM', 'LIVE_UNTIL', 'SIG_KEY', 'TURNSTILE_SECRET', 'UPSTREAM_TIMEOUT_MS']);
    expect(devEnv({})).toEqual({});
  });
});

describe('startDev: the adapter over the real handler', () => {
  it('binds 127.0.0.1 only (port 8787 by default, 0 for a free one in tests)', async () => {
    expect([DEV_HOST, DEV_PORT]).toEqual(['127.0.0.1', 8787]);
    const door = await startDev({ env: devEnv(penv(false)), port: 0, log: () => undefined });
    try {
      expect(door.url).toBe(`http://127.0.0.1:${door.port}`);
      expect(door.port).toBeGreaterThan(0);
    } finally {
      await door.close();
    }
  });

  it('with no key in the env, health says no_key with key "own", and a turn is 503 no_key with the upstream never called', async () => {
    let calls = 0;
    const logs: string[] = [];
    const door = await startDev({ env: devEnv(penv(false)), port: 0, fetch: (async () => { calls += 1; throw new Error('unexpected'); }) as typeof fetch, log: (l) => logs.push(l) });
    try {
      expect(await json(await fetch(`${door.url}/v1/health`))).toMatchObject({ ok: false, code: 'no_key', key: 'own' });
      const t = await postTurn(door.url);
      expect([t.status, ((await json(t)).error as { code: string }).code]).toEqual([503, 'no_key']);
      expect(calls).toBe(0);
      expect(logs).toEqual(['door health 200 no_key', 'door turn 503 no_key']);
    } finally {
      await door.close();
    }
  });

  it('CORS for localhost pages only: ALLOWED_ORIGINS in the env changes nothing; a localhost page gets its origin back, another origin none, and its turn is 403 bad_origin', async () => {
    const door = await startDev({ env: devEnv(penv(false, { ALLOWED_ORIGINS: 'https://evil.example' })), port: 0, log: () => undefined });
    try {
      const at = (origin: string) => fetch(`${door.url}/v1/health`, { headers: { origin } });
      for (const origin of ['http://localhost:5173', 'http://127.0.0.1:4173']) expect((await at(origin)).headers.get('access-control-allow-origin')).toBe(origin);
      expect((await at('https://evil.example')).headers.get('access-control-allow-origin')).toBeNull();
      const pre = await fetch(`${door.url}/v1/agent/turn`, { method: 'OPTIONS', headers: { origin: 'http://localhost:5173', 'access-control-request-method': 'POST' } });
      expect([pre.status, pre.headers.get('access-control-allow-origin')]).toEqual([204, 'http://localhost:5173']);
      const evil = await postTurn(door.url, { origin: 'https://evil.example' });
      expect([evil.status, ((await json(evil)).error as { code: string }).code, evil.headers.get('access-control-allow-origin')]).toEqual([403, 'bad_origin', null]);
    } finally {
      await door.close();
    }
  });

  it('the visitor is the socket address, as Cloudflare\'s edge sets it: a cf-connecting-ip the client sends is replaced', async () => {
    const ledger = memLedger();
    const door = await startDev({ env: devEnv(penv(true)), port: 0, fetch: (async () => new Response(answerBody(), { status: 200 })) as typeof fetch, ledger, log: () => undefined });
    try {
      expect((await postTurn(door.url, { 'cf-connecting-ip': '198.51.100.9' })).status).toBe(200);
      const day = today();
      const visitors = Object.entries(ledger.kv.dump()).filter(([k]) => k.startsWith('v:'));
      expect(visitors).toEqual([[`v:${await sha256Hex([CANARY_SALT, day, '127.0.0.1'].join('|'))}`, 1]]);
    } finally {
      await door.close();
    }
  });

  it('a body over 64 KB reaches the handler long enough to be refused: 413 too_large, with a declared length and without one (chunked)', async () => {
    const logs: string[] = [];
    const door = await startDev({ env: devEnv(penv(true)), port: 0, fetch: (async () => { throw new Error('unexpected'); }) as typeof fetch, log: (l) => logs.push(l) });
    try {
      const big = new TextEncoder().encode(`{"x":"${'y'.repeat(MAX_BODY_BYTES)}"}`);
      const declared = await fetch(`${door.url}/v1/agent/turn`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: big });
      const chunked = await fetch(`${door.url}/v1/agent/turn`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, duplex: 'half',
        body: new ReadableStream({ start(c) { c.enqueue(big.subarray(0, 40_000)); c.enqueue(big.subarray(40_000)); c.close(); } }),
      } as RequestInit);
      for (const r of [declared, chunked]) expect([r.status, ((await json(r)).error as { code: string }).code]).toEqual([413, 'too_large']);
      expect(logs).toEqual(['door turn 413 too_large', 'door turn 413 too_large']);
    } finally {
      await door.close();
    }
  });

  it('a client that goes away mid-turn: the turn still settles (charged, its hold gone, its line logged after the settle), and close() waits for it', async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    let started!: () => void;
    const reached = new Promise<void>((r) => { started = r; });
    const upstream = (async () => { started(); await gate; return new Response(answerBody(), { status: 200 }); }) as typeof fetch;
    const ledger = memLedger();
    const logs: string[] = [];
    const door = await startDev({ env: devEnv(penv(true)), port: 0, fetch: upstream, ledger, log: (l) => logs.push(l) });
    let closed = false;
    try {
      const req = request(`${door.url}/v1/agent/turn`, { method: 'POST', headers: { 'content-type': 'application/json' } });
      req.on('error', () => undefined);
      req.end(JSON.stringify(await turnReq([question()])));
      await reached;
      req.destroy();                                                   // the client goes away while the upstream call is out
      await new Promise((r) => setTimeout(r, 50));
      expect([holds(ledger).length, logs]).toEqual([1, []]);           // in flight: its hold is there, nothing logged yet
      const closing = door.close().then(() => { closed = true; });
      await new Promise((r) => setTimeout(r, 100));
      expect(closed).toBe(false);                                      // close() waits for the held turn
      release();
      await closing;
      expect(holds(ledger)).toEqual([]);
      expect(ledger.kv.dump()).toMatchObject({ spent: PER_TURN, reserved: 0 });
      expect(logs).toEqual(['door turn 200 ok']);
    } finally {
      release();
      if (!closed) await door.close();
    }
  });

  it('a client that stays while close() runs mid-turn still gets its whole 200 reply, a large one too: close() holds the reply, not only the turn (S3 review SHOULD-3)', async () => {
    // a reply of some MB does not fit the socket's buffers at once: close() must wait until it is all handed to the socket
    for (const [round, text] of [MOCK_ANSWER, MOCK_ANSWER, MOCK_ANSWER, 'x'.repeat(4_000_000), 'y'.repeat(4_000_000)].entries()) {
      let release!: () => void;
      const gate = new Promise<void>((r) => { release = r; });
      let started!: () => void;
      const reached = new Promise<void>((r) => { started = r; });
      const reply = (message([{ type: 'text', text }], 'end_turn') as { text: string }).text;
      const upstream = (async () => { started(); await gate; return new Response(reply, { status: 200 }); }) as typeof fetch;
      const ledger = memLedger();
      const door = await startDev({ env: devEnv(penv(true)), port: 0, fetch: upstream, ledger, log: () => undefined });
      try {
        const body = JSON.stringify(await turnReq([question()]));
        const got = new Promise<{ status: number; text: string } | string>((resolve) => {
          const req = request(`${door.url}/v1/agent/turn`, { method: 'POST', headers: { 'content-type': 'application/json' } }, (res) => {
            const chunks: Buffer[] = [];
            res.on('data', (c: Buffer) => chunks.push(c));
            res.on('end', () => resolve({ status: res.statusCode ?? 0, text: Buffer.concat(chunks).toString('utf8') }));
            res.on('error', (e: NodeJS.ErrnoException) => resolve(e.code ?? 'error'));
          });
          req.on('error', (e: NodeJS.ErrnoException) => resolve(e.code ?? 'error'));
          req.end(body);
        });
        await reached;
        const closing = door.close();                                  // Ctrl-C on make ai-dev while a question is out
        await new Promise((r) => setTimeout(r, 30));
        release();
        const r = await got;
        await closing;
        expect([round, typeof r === 'string' ? r : r.status]).toEqual([round, 200]);
        const got1 = JSON.parse((r as { text: string }).text) as { content: { type: string; text: string }[]; spent_micro: number };
        expect([round, got1.content.length, got1.content[0]!.text.length, got1.content[0]!.text === text, got1.spent_micro]).toEqual([round, 1, text.length, true, PER_TURN]);
        expect(ledger.kv.dump()).toMatchObject({ spent: PER_TURN, reserved: 0 });
      } finally {
        release();
        await door.close();
      }
    }
  });

  it('logs one line per request (route, status, code) and nothing else of a request: no question, no address, no secret', async () => {
    const logs: string[] = [];
    const door = await startDev({ env: devEnv(penv(false)), port: 0, log: (l) => logs.push(l) });
    try {
      await fetch(`${door.url}/v1/health`, { headers: { origin: 'http://localhost:5173' } });
      await postTurn(door.url, { origin: 'http://localhost:5173' });
      await fetch(`${door.url}/nope`);
      expect(logs).toEqual(['door health 200 no_key', 'door turn 503 no_key', 'door other 404 not_found']);
      expect(logs.join('\n')).not.toMatch(/brindle|127\.0\.0\.1|localhost/i);
    } finally {
      await door.close();
    }
  });
});

describe('the mock route lives in dev.ts: an injected upstream fetch, never a URL in web/worker/src', () => {
  it('takes only http://127.0.0.1:<port>, and sends only the Anthropic messages URL there', async () => {
    for (const bad of ['http://example.com:80', 'https://127.0.0.1:9', 'http://localhost:9', 'http://127.0.0.1', 'http://127.0.0.1:9/v1']) expect(() => mockRoute(bad)).toThrow();
    const seen: string[] = [];
    const route = mockRoute('http://127.0.0.1:9', (async (input: RequestInfo | URL) => { seen.push(String(input)); return new Response('{}'); }) as typeof fetch);
    await route(ANTHROPIC_URL, { method: 'POST', body: '{}' });
    await expect(route('https://api.anthropic.com/v1/other', { method: 'POST' })).rejects.toThrow();
    await expect(route('https://evil.example/v1/messages', { method: 'POST' })).rejects.toThrow();
    expect(seen).toEqual(['http://127.0.0.1:9/v1/messages']);
  });

  it('web/worker/src keeps one fixed Anthropic URL: no mock in it, no Env name for an upstream address, and callAnthropic posts to the constant', () => {
    const dir = new URL('./src/', import.meta.url);
    const files = readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && f !== 'testkit.ts');
    expect(files).toContain('upstream.ts');
    const text = files.map((f) => readFileSync(new URL(f, dir), 'utf8')).join('\n');
    expect(text).not.toMatch(/mock/i);
    expect(text.match(/https:\/\/api\.anthropic\.com\/v1\/messages/g)).toHaveLength(1);
    const envBlock = /export interface Env \{([\s\S]*?)\n\}/.exec(readFileSync(new URL('config.ts', dir), 'utf8'))![1]!;
    expect(envBlock.match(/[A-Z_]+(?=\?:)/g)).toEqual(['ANTHROPIC_API_KEY', 'SIG_KEY', 'IP_SALT', 'TURNSTILE_SECRET', 'ALLOWED_ORIGINS', 'LIVE', 'LIVE_FROM', 'LIVE_UNTIL', 'DAILY_BUDGET_MICRO', 'UPSTREAM_TIMEOUT_MS', 'BUDGET']);
    expect(readFileSync(new URL('upstream.ts', dir), 'utf8')).toContain('fetchImpl(ANTHROPIC_URL, {');
  });
});

describe('the socket smoke', () => {
  it('dev.ts and the mock server on ephemeral 127.0.0.1 ports: ask.ts exchanges a tool result and declines the page-only reply', async () => {
    const mock = await startMock('tool-then-answer');
    const logs: string[] = [];
    let door: Awaited<ReturnType<typeof startDev>> | null = null;
    try {
      door = await startDev({ env: devEnv(penv(true)), port: 0, mock: mock.url, log: (l) => logs.push(l) });
      const qs = tmp.file('smoke.txt', 'Who controls Brindle Mill Foods Ltd?\n');
      const out = tmp.path('smoke.jsonl');
      const said: string[] = [];
      expect(await ask([door.url, GRAPH, qs, out], { out: (s) => said.push(s), err: (s) => said.push(s) })).toBe(0);
      const text = readFileSync(out, 'utf8');
      expect(text.trimEnd().split('\n').map((l) => JSON.parse(l) as Line)).toEqual([
        { kind: 'question', question: 'Who controls Brindle Mill Foods Ltd?', answer: null, turns: 2, spent_micro: 2 * PER_TURN, unseen_micro: 0, ms: expect.any(Number), code: 'relate_required' },
        { kind: 'done', question: null, answer: null, turns: 0, spent_micro: 2 * PER_TURN, unseen_micro: 0, ms: expect.any(Number), code: 'done' },
      ]);
      expect(mock.calls.map((c) => [c.path, c.key, c.version])).toEqual([['/v1/messages', true, '2023-06-01'], ['/v1/messages', true, '2023-06-01']]);
      expect(mock.calls[1]!.body).toMatchObject({ messages: [
        expect.objectContaining({ role: 'user' }),
        expect.objectContaining({ role: 'assistant' }),
        { role: 'user', content: [expect.objectContaining({ type: 'tool_result', content: expect.stringContaining('<untrusted_data tool="owners_of">') })] },
      ] });
      expect(text).not.toContain(MOCK_ANSWER);
      expect(logs).toEqual(['door health 200 ok', 'door turn 200 ok', 'door turn 200 ok']);
      expect(canaryHits([text, ...said, ...logs, JSON.stringify(mock.calls)].join('\n'))).toEqual([]);
    } finally {
      if (door) await door.close();
      await mock.close();
    }
  });
});

describe('the commands step 3 runs (node worker/run.mjs, child processes)', () => {
  const WEB = fileURLToPath(new URL('..', import.meta.url));
  /** A child running one worker entry through run.mjs, with exactly this env (nothing inherited) and its output kept. */
  function child(args: string[], env: Record<string, string>): { p: ChildProcess; out: string[]; err: string[]; done: Promise<number | null> } {
    const p = spawn(process.execPath, ['worker/run.mjs', ...args], { cwd: WEB, env: { PATH: process.env.PATH ?? '', ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
    const out: string[] = [];
    const err: string[] = [];
    p.stdout!.on('data', (b: Buffer) => out.push(b.toString('utf8')));
    p.stderr!.on('data', (b: Buffer) => err.push(b.toString('utf8')));
    const done = new Promise<number | null>((resolve) => p.on('exit', (code) => resolve(code)));
    return { p, out, err, done };
  }
  const within = <T>(p: Promise<T>, ms: number, what: string) =>
    Promise.race([p, new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`${what} took over ${ms} ms`)), ms))]);

  it('dev.ts reads process.env (no key: health no_key; ALLOWED_ORIGINS ignored), ask.ts writes the no_key line and exits 1, SIGTERM stops the door; no output holds a secret', async () => {
    const dev = child(['worker/dev.ts', '--port', '0'], penv(false, { ALLOWED_ORIGINS: 'https://evil.example' }));
    try {
      const url = await within(new Promise<string>((resolve) => {
        const look = () => { const m = /dev door on (http:\/\/127\.0\.0\.1:\d+)/.exec(dev.out.join('')); if (m) resolve(m[1]!); };
        dev.p.stdout!.on('data', look);
        look();
      }), 20_000, 'the dev door start');
      expect(await json(await fetch(`${url}/v1/health`))).toMatchObject({ ok: false, code: 'no_key', key: 'own' });
      expect((await fetch(`${url}/v1/health`, { headers: { origin: 'https://evil.example' } })).headers.get('access-control-allow-origin')).toBeNull();
      const qs = tmp.file('cli.txt', 'Who owns Quill Ltd?\n');
      const out = tmp.path('cli.jsonl');
      const run = child(['worker/ask.ts', url, GRAPH, qs, out], {});
      expect(await within(run.done, 20_000, 'ask.ts')).toBe(1);
      expect(JSON.parse(readFileSync(out, 'utf8'))).toMatchObject({ kind: 'health', code: 'no_key', turns: 0 });
      dev.p.kill('SIGTERM');
      expect(await within(dev.done, 20_000, 'the dev door stop')).toBe(0);
      const said = [...dev.out, ...dev.err, ...run.out, ...run.err].join('');
      expect(dev.err.join('')).toBe('');
      expect(dev.out.join('').trimEnd().split('\n').slice(1)).toEqual(['door health 200 no_key', 'door health 200 no_key', 'door health 200 no_key', 'door health 200 no_key']);
      expect(canaryHits(said)).toEqual([]);
    } finally {
      if (dev.p.exitCode === null && dev.p.signalCode === null) dev.p.kill('SIGKILL');
    }
  }, 60_000);

  it('main of dev.ts refuses an unknown argument with usage on stderr and exit 2, without listening', async () => {
    expect(await devMain(['--host', '0.0.0.0'])).toBe(2);
  });
});
