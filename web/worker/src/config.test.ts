// The door's config (design sec 3 config.ts, sec 5, sec 8): allowance.json "chat" plus env. Bad or missing env = closed, never open.
import { describe, expect, it } from 'vitest';
import { ALLOWANCE, hashes } from '../../src/agent/contract';
import { originAllowed, readConfig, utcDay } from './config';
import { NOW, ORIGIN, env } from './testkit';

const at = (iso: string) => Date.parse(iso);
const state = async (over: Parameters<typeof env>[0], now = NOW, dev = false) => (await readConfig(env(over), now, { dev })).state;

describe('readConfig: open only when every setting is right', () => {
  it('is open with the full env inside the window, and takes its numbers from allowance.json', async () => {
    const c = await readConfig(env(), NOW, { dev: false });
    const h = await hashes();
    expect(c).toMatchObject({
      state: 'open', day: '2026-11-25', origins: [ORIGIN], dev: false, keyKind: 'site',
      model: 'claude-haiku-5-5', maxTokens: 768, maxTurns: 6, maxMessages: 11, ceilingMicro: 10_000, perDay: 50,
      budgetMicro: 1_000_000, timeoutMs: 20_000, promptVersion: h.prompt_version, toolSchema: h.tool_schema,
    });
    expect(c.prices).toEqual(ALLOWANCE.price_micro_per_mtok);
    expect(JSON.stringify(c)).not.toMatch(/canary|7c3e9a1f|2d9f4b6a/); // the config object holds no secret
  });

  it('LIVE must be exactly "on"', async () => {
    for (const live of [undefined, '', 'off', 'ON', 'on ', ' on', 'true', true, 1]) expect(await state({ LIVE: live })).toBe('closed');
  });

  it('the window LIVE_FROM..LIVE_UNTIL is inclusive UTC dates; outside it, or missing or malformed, is closed', async () => {
    expect(await state({}, at('2026-11-19T23:59:59Z'))).toBe('closed');
    expect(await state({}, at('2026-11-20T00:00:00Z'))).toBe('open');
    expect(await state({}, at('2026-12-10T23:59:59Z'))).toBe('open');
    expect(await state({}, at('2026-12-11T00:00:00Z'))).toBe('closed');
    for (const bad of [undefined, '', '2026-11-31', '2026-13-01', '20261120', '2026-11-20T00:00:00Z', ' 2026-11-20', 20261120]) {
      expect(await state({ LIVE_FROM: bad })).toBe('closed');
      expect(await state({ LIVE_UNTIL: bad })).toBe('closed');
    }
    expect(await state({ LIVE_FROM: '2026-12-11', LIVE_UNTIL: '2026-11-20' })).toBe('closed');
  });

  it('SIG_KEY and IP_SALT must be 32 bytes of hex, or the door is closed', async () => {
    for (const bad of [undefined, '', 'abc', 'g'.repeat(64), 'a'.repeat(63), 'a'.repeat(65), 123]) {
      expect(await state({ SIG_KEY: bad })).toBe('closed');
      expect(await state({ IP_SALT: bad })).toBe('closed');
    }
    expect(await state({ SIG_KEY: 'A'.repeat(64) })).toBe('open');
  });

  it('ALLOWED_ORIGINS: exact https origins in production; missing, http, a path or a blank entry is closed', async () => {
    for (const bad of [undefined, '', 'http://veil.example', 'https://veil.example/', 'https://veil.example/app', 'veil.example',
      `${ORIGIN},`, `${ORIGIN},,https://b.example`, 'https://*.example', 'http://localhost:5173', 7]) {
      expect(await state({ ALLOWED_ORIGINS: bad })).toBe('closed');
    }
    const c = await readConfig(env({ ALLOWED_ORIGINS: ` ${ORIGIN} , https://b.example:8443 ` }), NOW, { dev: false });
    expect(c.state).toBe('open');
    expect(c.origins).toEqual([ORIGIN, 'https://b.example:8443']);
  });

  it('DAILY_BUDGET_MICRO may only lower the allowance; a bad value is closed', async () => {
    expect((await readConfig(env({ DAILY_BUDGET_MICRO: '250000' }), NOW)).budgetMicro).toBe(250_000);
    expect((await readConfig(env({ DAILY_BUDGET_MICRO: 250000 }), NOW)).budgetMicro).toBe(250_000);
    expect((await readConfig(env({ DAILY_BUDGET_MICRO: '0' }), NOW)).budgetMicro).toBe(0);
    expect((await readConfig(env({ DAILY_BUDGET_MICRO: '9000000' }), NOW)).budgetMicro).toBe(ALLOWANCE.daily_budget_micro);
    for (const bad of ['', 'abc', '-1', '1.5', '1e6', ' 5', -1, 1.5]) expect(await state({ DAILY_BUDGET_MICRO: bad })).toBe('closed');
  });

  it('UPSTREAM_TIMEOUT_MS (tests) defaults to 20 s and may only lower it; a bad value is closed', async () => {
    expect((await readConfig(env({ UPSTREAM_TIMEOUT_MS: '200' }), NOW)).timeoutMs).toBe(200);
    expect((await readConfig(env({ UPSTREAM_TIMEOUT_MS: '60000' }), NOW)).timeoutMs).toBe(20_000);
    for (const bad of ['', '0', '-5', 'x', '1.5']) expect(await state({ UPSTREAM_TIMEOUT_MS: bad })).toBe('closed');
  });

  it('no key = no_key (a blank key too); closed wins over no_key; surrounding spaces around a key are dropped', async () => {
    for (const none of [undefined, '', '   ', '\n']) expect(await state({ ANTHROPIC_API_KEY: none })).toBe('no_key');
    expect(await state({ ANTHROPIC_API_KEY: 'two words' })).toBe('no_key');
    expect(await state({ ANTHROPIC_API_KEY: undefined, LIVE: 'off' })).toBe('closed');
    expect(await state({ ANTHROPIC_API_KEY: '  some-key-value\n' })).toBe('open');
  });

  it('the day is the UTC date of the clock', () => {
    expect(utcDay(at('2026-11-19T23:59:59Z'))).toBe('2026-11-19');
    expect(utcDay(at('2026-11-20T00:00:00Z'))).toBe('2026-11-20');
  });
});

describe('originAllowed: CORS, localhost only in dev', () => {
  it('production: only the exact configured origins; no Origin header is refused', async () => {
    const c = await readConfig(env(), NOW, { dev: false });
    expect(originAllowed(ORIGIN, c)).toBe(true);
    for (const o of [null, 'null', 'http://veil.example', 'https://veil.example.evil.test', 'https://evil.test', 'https://veil.example:8443',
      'HTTPS://VEIL.EXAMPLE', 'http://localhost:5173', 'http://127.0.0.1:4950']) expect(originAllowed(o, c)).toBe(false);
  });

  it('dev (the local door): localhost and 127.0.0.1 on any port, local tools with no Origin, plus any configured origin', async () => {
    const c = await readConfig(env({ ALLOWED_ORIGINS: undefined }), NOW, { dev: true });
    expect(c.state).toBe('open');
    expect(c.keyKind).toBe('own');
    for (const o of [null, 'http://localhost', 'http://localhost:5173', 'http://127.0.0.1:4950']) expect(originAllowed(o, c)).toBe(true);
    for (const o of ['https://evil.test', 'http://localhost.evil.test', 'http://127.0.0.1.evil.test:80', 'http://10.0.0.2:5173']) {
      expect(originAllowed(o, c)).toBe(false);
    }
    const both = await readConfig(env(), NOW, { dev: true });
    expect(originAllowed(ORIGIN, both)).toBe(true);
  });
});
