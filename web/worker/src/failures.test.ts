// Design sec 4 through the door: every upstream status mapped, the latches seen by health, what each failure charges, the ledger failing
// closed, and the canary: no response, header or log line ever holds the key (nor SIG_KEY, nor IP_SALT). No network, no spend.
import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { ALLOWANCE } from '../../src/agent/contract';
import { worstCaseMicro } from './cost';
import { handle } from './index';
import { memLedger, type LedgerPort } from './ledger';
import {
  CANARIES, CANARY_KEY, DAY, IP, NOW, ORIGIN, URL_TURN, USAGE_MICRO, answer, call, deps, env, fakeUpstream, get, post, question, read, seenText,
  toolUse, turnReq, upErr, type Seen, type TestDeps, type UpStep,
} from './testkit';

const CREDIT = 'Your credit balance is too low to access the Anthropic API. Please go to Plans & Billing to upgrade or purchase credits.';
const P = ALLOWANCE.price_micro_per_mtok;
const spentOf = (d: TestDeps) => ((d.ledger as ReturnType<typeof memLedger>).kv.dump().spent as number | undefined) ?? 0;
const code = (s: Seen) => (s.body.error as { code: string } | undefined)?.code;

/** Design sec 4 rows that reach Anthropic: steps, then the door's status, code, retry_after, upstream calls and how the turn is charged. */
const ROWS: { name: string; steps: UpStep[]; status: number; code: string; retry?: number; calls: number; charge: 'usage' | 'worst' | 'none'; over?: Parameters<typeof env>[0] }[] = [
  { name: 'bad key 401', steps: [upErr(401, 'invalid x-api-key')], status: 502, code: 'upstream_auth', calls: 1, charge: 'none' },
  { name: 'bad key 403', steps: [upErr(403, 'forbidden')], status: 502, code: 'upstream_auth', calls: 1, charge: 'none' },
  { name: '429', steps: [upErr(429, 'rate limited', { 'retry-after': '7' })], status: 429, code: 'rate_limited', retry: 7, calls: 1, charge: 'none' },
  { name: 'credit 400', steps: [upErr(400, CREDIT)], status: 503, code: 'budget_exhausted', calls: 1, charge: 'none' },
  { name: '402', steps: [upErr(402, 'payment required')], status: 503, code: 'budget_exhausted', calls: 1, charge: 'none' },
  { name: '400 other', steps: [upErr(400, 'messages.0: bad')], status: 502, code: 'upstream_error', calls: 1, charge: 'none' },
  { name: '529 twice', steps: [upErr(529, 'overloaded'), upErr(529, 'overloaded')], status: 502, code: 'upstream_error', calls: 2, charge: 'none' },
  { name: '500 then 503', steps: [upErr(500, 'x'), upErr(503, 'x')], status: 502, code: 'upstream_error', calls: 2, charge: 'none' },
  { name: 'network (S2b N8: never sent again, may have been billed)', steps: ['network', 'network'], status: 502, code: 'upstream_error', calls: 1, charge: 'worst' },
  { name: 'hang', steps: ['hang'], status: 504, code: 'upstream_timeout', calls: 1, charge: 'worst', over: { UPSTREAM_TIMEOUT_MS: '60' } },
  { name: 'garbage JSON', steps: [{ status: 200, text: '{"content": [' }], status: 502, code: 'upstream_error', calls: 1, charge: 'worst' },
  { name: 'unknown tool', steps: [toolUse('toolu_1', 'unlisted_fixture', {})], status: 422, code: 'unknown_tool', calls: 1, charge: 'usage' },
];

describe('design sec 4: each upstream failure, through the door', () => {
  for (const row of ROWS) {
    it(`${row.name}: ${row.status} ${row.code}${row.retry ? ` retry_after ${row.retry}` : ''}, ${row.calls} call(s), charged ${row.charge}`, async () => {
      const up = fakeUpstream(row.steps);
      const d = deps({ fetch: up.fetch });
      const s = await call(post(await turnReq([question()])), env(row.over), d);
      expect([s.status, code(s), s.body.retry_after]).toEqual([row.status, row.code, row.retry]);
      expect(s.headers['access-control-allow-origin']).toBe(ORIGIN);
      expect(Object.keys(s.body).sort()).toEqual(row.retry ? ['error', 'retry_after'] : ['error']);
      expect(up.calls).toHaveLength(row.calls);
      const bytes = new TextEncoder().encode(JSON.stringify(up.calls[0]!.body)).length;
      const want = row.charge === 'usage' ? USAGE_MICRO : row.charge === 'worst' ? worstCaseMicro(bytes, ALLOWANCE.max_tokens, P) : 0;
      expect(spentOf(d)).toBe(want);
      expect(d.sleeps).toEqual(row.calls === 2 ? [800] : []);
    });
  }

  it('a 529 then a good answer is a 200 (the one retry)', async () => {
    const up = fakeUpstream([upErr(529, 'overloaded'), answer()]);
    expect((await call(post(await turnReq([question()])), env(), deps({ fetch: up.fetch }))).status).toBe(200);
    expect(up.calls).toHaveLength(2);
  });
});

describe('latches', () => {
  it('a bad key latches key_bad: health says so, the next turn is 502 upstream_auth with no call; a new key is tried again', async () => {
    const up = fakeUpstream([upErr(401, 'invalid x-api-key'), answer()]);
    const d = deps({ fetch: up.fetch });
    await call(post(await turnReq([question()])), env(), d);
    expect((await call(get(), env(), d)).body).toMatchObject({ ok: false, code: 'key_bad' });
    const s = await call(post(await turnReq([question()])), env(), d);
    expect([s.status, code(s)]).toEqual([502, 'upstream_auth']);
    expect(up.calls).toHaveLength(1);
    const fixed = env({ ANTHROPIC_API_KEY: 'another-door-key-value' });
    expect((await call(get(), fixed, d)).body).toMatchObject({ ok: true, code: null });
    expect((await call(post(await turnReq([question()])), fixed, d)).status).toBe(200);
  });

  it('the credit 400 latches for the UTC day: health budget_exhausted, no call; the next day one more try', async () => {
    const up = fakeUpstream([upErr(400, CREDIT), answer()]);
    let now = NOW;
    const d = deps({ fetch: up.fetch, now: () => now });
    await call(post(await turnReq([question()])), env(), d);
    expect((await call(get(), env(), d)).body).toMatchObject({ ok: false, code: 'budget_exhausted', budget: 'exhausted' });
    expect(code(await call(post(await turnReq([question()])), env(), d))).toBe('budget_exhausted');
    expect(up.calls).toHaveLength(1);
    now = NOW + DAY;
    expect((await call(post(await turnReq([question()])), env(), d)).status).toBe(200);
  });

  it('a 429 latches nothing: the next turn calls again', async () => {
    const up = fakeUpstream([upErr(429, 'slow', { 'retry-after': '7' }), answer()]);
    const d = deps({ fetch: up.fetch });
    await call(post(await turnReq([question()])), env(), d);
    expect((await call(post(await turnReq([question()])), env(), d)).status).toBe(200);
  });
});

describe('the ledger fails closed', () => {
  const broken = (fail: keyof LedgerPort): LedgerPort => {
    const l = memLedger();
    return { begin: (op) => (fail === 'begin' ? Promise.reject(new Error(CANARY_KEY)) : l.begin(op)), spend: (op) => (fail === 'spend' ? Promise.reject(new Error('x')) : l.spend(op)),
      state: (op) => l.state(op), latch: (op) => l.latch(op) };
  };

  it('unreachable before the call: 503 door_error and Anthropic is never called', async () => {
    const up = fakeUpstream([answer()]);
    const s = await call(post(await turnReq([question()])), env(), deps({ fetch: up.fetch, ledger: broken('begin') }));
    expect([s.status, code(s)]).toEqual([503, 'door_error']);
    expect(up.calls).toHaveLength(0);
  });

  it('unreachable when recording the spend: 503 door_error, nothing unrecorded is handed out', async () => {
    const s = await call(post(await turnReq([question()])), env(), deps({ fetch: fakeUpstream([answer()]).fetch, ledger: broken('spend') }));
    expect([s.status, code(s)]).toEqual([503, 'door_error']);
  });
});

describe('the canary: no response, header, log line or console call holds a secret', () => {
  it('across every path (answers, every failure row, health in every state, CORS refusals, ledger failure) the key, SIG_KEY and IP_SALT never show', async () => {
    const seen: Seen[] = [];
    const logs: string[] = [];
    // SHOULD-1: every console call made meanwhile is seen as well (a planted console.error(String(e)) would show the key).
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m).mockImplementation((...args: unknown[]) => {
      logs.push(`console.${m} ${args.map((a) => (a instanceof Error ? `${a.message} ${a.stack ?? ''}` : String(a))).join(' ')}`);
    }));
    const run = async (steps: UpStep[], over: Parameters<typeof env>[0] = {}, req?: Request, extra: Partial<TestDeps> = {}) => {
      const d = deps({ fetch: fakeUpstream(steps).fetch, ...extra });
      seen.push(await call(req ?? post(await turnReq([question()])), env(over), d));
      seen.push(await call(get(), env(over), d));
      logs.push(...d.logs);
      return d;
    };
    await run([answer()]);
    await run([toolUse()]);
    for (const row of ROWS) await run(row.steps, row.over);
    await run([answer()], { LIVE: 'off' });
    await run([answer()], { ANTHROPIC_API_KEY: '' });
    await run([answer()], { SIG_KEY: 'bad' });
    await run([answer()], {}, post(await turnReq([question()]), { origin: 'https://evil.test' }));
    await run([answer()], {}, post('{"x":'));
    await run([answer()], {}, new Request(URL_TURN, { method: 'OPTIONS', headers: { origin: ORIGIN } }));
    await run([answer()], {}, undefined, { ledger: { begin: () => Promise.reject(new Error(`ledger ${CANARY_KEY}`)), spend: () => Promise.reject(new Error('x')), state: () => Promise.reject(new Error(`state ${CANARY_KEY}`)), latch: () => Promise.reject(new Error('x')) } });
    // An exception thrown deep inside (a fetch that throws synchronously with the key in its message) still gives a clean door_error or upstream_error.
    await run([answer()], {}, undefined, { fetch: (() => { throw new Error(`sync ${CANARY_KEY}`); }) as typeof fetch });
    await run([answer()], { DAILY_BUDGET_MICRO: '0' });
    await run(['network', 'network']);                                        // the upstream error carries the key in its message
    await run([answer()], {}, undefined, { log: undefined });                // the default log sink: console.log
    spies.forEach((sp) => sp.mockRestore());

    expect(logs.filter((l) => l.startsWith('console.log door '))).toHaveLength(2);   // the spies did see the console
    expect(seen.length).toBeGreaterThan(40);
    const all = seenText(seen, logs);
    for (const secret of CANARIES) {
      expect(all.includes(secret)).toBe(false);
      expect(all.includes(secret.slice(0, 12))).toBe(false);
      expect(all.includes(secret.slice(-12))).toBe(false);
    }
    expect(all).not.toMatch(/canary/i);
  });

  it('positive control: the key goes to Anthropic in the x-api-key header and nowhere else', async () => {
    const up = fakeUpstream([answer()]);
    await call(post(await turnReq([question()])), env(), deps({ fetch: up.fetch }));
    expect(up.calls[0]!.headers['x-api-key']).toBe(CANARY_KEY);
    expect(JSON.stringify(up.calls[0]!.body)).not.toContain(CANARY_KEY);
    expect(JSON.stringify(up.calls[0]!.body)).not.toContain(IP);
  });

  it('logging: one line per request, the route, the status and the code only; no IP, no question, no content', async () => {
    const d = deps({ fetch: fakeUpstream([toolUse(), upErr(401, 'bad')]).fetch });
    await call(post(await turnReq([question('who controls zebra quill holdings?')])), env(), d);
    await call(post(await turnReq([question('who controls zebra quill holdings?')])), env(), d);
    await call(get(), env(), d);
    await call(new Request('https://door.test/nope', { headers: { origin: ORIGIN } }), env(), d);
    await read(await handle(post(await turnReq([question()]), { origin: 'https://evil.test' }), env(), d));
    expect(d.logs).toEqual(['door turn 200 ok', 'door turn 502 upstream_auth', 'door health 200 key_bad', 'door other 404 not_found', 'door turn 403 bad_origin']);
    expect(d.logs.join('\n')).not.toMatch(/zebra|203\.0\.113|owners_of|Looking/);
  });
});

describe('console: the log sink is the only console call in the door', () => {
  it('no Worker source file but index.ts calls console, and index.ts only in its log sink', () => {
    const dir = new URL('.', import.meta.url);
    const files = readdirSync(dir, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts') && f !== 'testkit.ts');
    expect(files).toContain('index.ts');
    const hits = files.flatMap((f) => readFileSync(new URL(f, dir), 'utf8').split('\n').flatMap((line, i) => (/\bconsole\s*[.[]/.test(line) ? [`${f}:${i + 1}: ${line.trim()}`] : [])));
    expect(hits).toEqual([expect.stringMatching(/^index\.ts:\d+: const log = deps\.log \?\? \(\(line: string\) => console\.log\(line\)\);$/)]);
  });
});
