// Test helpers for the door Worker (imported by *.test.ts only): canary secrets, a fake clock, a scripted upstream fetch, requests
// and a turn chain. No network: every upstream call goes to the scripted fake, which records it.
import { ARM, TURN_FORMAT, hashes, type ContentBlock, type Message, type TurnRequest } from '../../src/agent/contract';
import type { DurableObjectNamespace, DurableObjectStorage, ExecutionContext } from './cf';
import type { Env } from './config';
import { handle, type DoorDeps } from './index';
import { memLedger, type LedgerPort } from './ledger';

/** Canary secrets: a leak test looks for these exact values. Never a real key shape. */
export const CANARY_KEY = 'canary-door-key-5e8b1f3a9c7d2460';
export const CANARY_SIG = '7c3e9a1f5b2d8064c1e7a39f5d2b8460e1c7a35f9b2d4086c3e5a7f1b9d20468';
export const CANARY_SALT = '2d9f4b6a8c1e3570f2d4b6a8c9e1f3507d2b4f6a8c0e1d3b5f7a9c2e4d6b8f01';
export const CANARIES = [CANARY_KEY, CANARY_SIG, CANARY_SALT];

export const ORIGIN = 'https://veil.example';
export const IP = '203.0.113.7';
/** Noon UTC on 25 Nov 2026: inside the test window, 43,200 s before UTC midnight. */
export const NOW = Date.UTC(2026, 10, 25, 12, 0, 0);
export const DAY = 86_400_000;
export const URL_TURN = 'https://door.test/v1/agent/turn';
export const URL_HEALTH = 'https://door.test/v1/health';

export function env(over: Partial<Record<keyof Env, unknown>> = {}): Env {
  return {
    ANTHROPIC_API_KEY: CANARY_KEY, SIG_KEY: CANARY_SIG, IP_SALT: CANARY_SALT, ALLOWED_ORIGINS: ORIGIN,
    TURNSTILE_SECRET: 'fixture-verifier-binding', LIVE: 'on', LIVE_FROM: '2026-11-20', LIVE_UNTIL: '2026-12-10', ...over,
  } as Env;
}

// ---- the fake upstream (Anthropic Messages API) ------------------------------------------------------------------------------
export interface UpCall { url: string; headers: Record<string, string>; body: Record<string, unknown> }
export type UpStep =
  | { status: number; body?: unknown; text?: string; headers?: Record<string, string> }
  | 'network' | 'hang';

export const USAGE = { input_tokens: 1000, output_tokens: 50, cache_creation_input_tokens: 2000, cache_read_input_tokens: 3000 };
/** USAGE priced at the allowance prices: (1000*100000 + 2000*125000 + 3000*10000 + 50*500000) / 1e6. */
export const USAGE_MICRO = 405;

/** An Anthropic message body. */
export function msg(content: unknown[], stop_reason = 'end_turn', usage: unknown = USAGE): Record<string, unknown> {
  return { id: 'msg_01', type: 'message', role: 'assistant', model: 'claude-haiku-5-5', content, stop_reason, stop_sequence: null, usage };
}
export const answer = (text = 'Hollow Oak Group Ltd owns it.'): UpStep => ({ status: 200, body: msg([{ type: 'text', text }]) });
export const toolUse = (id = 'toolu_01', name = 'owners_of', input: unknown = { id: 'c:ZZ000501' }): UpStep =>
  ({ status: 200, body: msg([{ type: 'text', text: 'Looking.' }, { type: 'tool_use', id, name, input }], 'tool_use') });

/** A fetch that plays the steps in order (the last one repeats) and records every call. Error bodies carry the canary key. */
export function fakeUpstream(steps: UpStep[]): { fetch: typeof fetch; calls: UpCall[] } {
  const calls: UpCall[] = [];
  const f = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const headers: Record<string, string> = {};
    new Headers(init?.headers).forEach((v, k) => { headers[k] = v; });
    calls.push({ url: String(input), headers, body: JSON.parse(String(init?.body)) as Record<string, unknown> });
    const step = steps[Math.min(calls.length - 1, steps.length - 1)];
    if (step === undefined) throw new Error('no upstream step');
    if (step === 'network') throw new Error(`connect ECONNREFUSED x-api-key: ${CANARY_KEY}`);
    if (step === 'hang') {
      return new Promise<Response>((_, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error(`aborted with key ${CANARY_KEY}`)));
      });
    }
    const text = step.text ?? JSON.stringify(step.body ?? {});
    return new Response(text, { status: step.status, headers: { 'content-type': 'application/json', ...(step.headers ?? {}) } });
  };
  return { fetch: f as typeof fetch, calls };
}

/** An upstream error body that echoes the key, as a hostile or careless upstream might. */
export const upErr = (status: number, message: string, headers?: Record<string, string>): UpStep =>
  ({ status, body: { type: 'error', error: { type: 'x', message: `${message} (key ${CANARY_KEY})` } }, ...(headers ? { headers } : {}) });

// ---- deps, requests, chains --------------------------------------------------------------------------------------------------
export interface TestDeps extends DoorDeps { logs: string[]; sleeps: number[]; ledger: LedgerPort }

export function deps(over: Partial<DoorDeps> = {}): TestDeps {
  const logs: string[] = [];
  const sleeps: number[] = [];
  const base: TestDeps = {
    ledger: memLedger(),
    fetch: (async () => { throw new Error('unexpected upstream call'); }) as typeof fetch,
    verifyFetch: async (_url, init) => Response.json({
      success: new URLSearchParams(String(init?.body)).get('response') === 'fixture-verification',
      hostname: new URL(ORIGIN).hostname, action: 'first_question',
    }),
    now: () => NOW,
    sleep: async (ms: number) => { sleeps.push(ms); },
    log: (line: string) => { logs.push(line); },
    logs, sleeps,
  };
  return Object.assign(base, over);
}

export function post(body: unknown, headers: Record<string, string> = { origin: ORIGIN, 'cf-connecting-ip': IP }): Request {
  return new Request(URL_TURN, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });
}
export const get = (url = URL_HEALTH, headers: Record<string, string> = { origin: ORIGIN }): Request => new Request(url, { method: 'GET', headers });

export const question = (text = 'who controls brindle mill foods ltd?'): Message => ({ role: 'user', content: [{ type: 'text', text }] });

/** A turn request with the Worker's own hashes. `extra` adds or replaces top-level keys (hostile clients included). */
export async function turnReq(messages: Message[], sig: string | null = null, spent = 0, extra: Record<string, unknown> = {}): Promise<TurnRequest> {
  const h = await hashes();
  return { format: TURN_FORMAT, arm: ARM, prompt_version: h.prompt_version, tool_schema: h.tool_schema, messages, sig, spent_micro: spent, human: messages.length === 1 ? 'fixture-verification' : null, ...extra } as TurnRequest;
}

export interface Seen { status: number; body: Record<string, unknown>; headers: Record<string, string> }
export async function read(res: Response): Promise<Seen> {
  const headers: Record<string, string> = {};
  res.headers.forEach((v, k) => { headers[k] = v; });
  const text = await res.text();
  return { status: res.status, body: (text === '' ? {} : JSON.parse(text)) as Record<string, unknown>, headers }; // a 204 has no body
}

/** handle() then read(). */
export async function call(req: Request, e: Env, d: DoorDeps): Promise<Seen> {
  return read(await handle(req, e, d));
}

/** The tool_result blocks the tab would send for an assistant turn (one per tool_use, in block order). */
export function results(assistant: ContentBlock[]): Message {
  const uses = assistant.filter((b) => b.type === 'tool_use');
  return { role: 'user', content: uses.map((u) => ({ type: 'tool_result' as const, tool_use_id: u.id, content: `<untrusted_data tool="${u.name}">\n{"ok":true}\n</untrusted_data>` })) };
}

/** Everything a client or an operator could see: status, headers, body and log lines, as one text for leak checks. */
export const seenText = (s: Seen[], logs: string[]): string => JSON.stringify({ s, logs });

// ---- the Budget Durable Object without Cloudflare ------------------------------------------------------------------------------
/**
 * A Durable Object storage in memory. Like the real one (its KV API, on both storage backends), a put takes at most 128 pairs and a
 * delete at most 128 keys; a call over the limit throws and writes nothing (S2c, S2b review MUST-1). get takes one key here, as the
 * door only ever asks for one (cf.d.ts), so the same limit on a many-key get never comes up. puts and deletes record each call's size.
 */
export function fakeStorage(): DurableObjectStorage & { map: Map<string, unknown>; puts: number[]; deletes: number[] } {
  const map = new Map<string, unknown>();
  const puts: number[] = [];
  const deletes: number[] = [];
  return {
    map, puts, deletes,
    async get(key: string) { return map.get(key); },
    async put(entries: Record<string, unknown>) {
      const pairs = Object.entries(entries);
      if (pairs.length > 128) throw new Error(`put of ${pairs.length} pairs: more than 128 in one put`);
      puts.push(pairs.length);
      for (const [k, v] of pairs) map.set(k, v);
    },
    async delete(keys: string[]) {
      if (keys.length > 128) throw new Error('more than 128 keys in one delete');
      deletes.push(keys.length);
      let n = 0;
      for (const k of keys) if (map.delete(k)) n++;
      return n;
    },
    async list(opts: { prefix: string }) { return new Map([...map].filter(([k]) => k.startsWith(opts.prefix))); },
  } as unknown as DurableObjectStorage & { map: Map<string, unknown>; puts: number[]; deletes: number[] };
}

/** A BUDGET namespace whose every stub is `obj` (anything with the Durable Object fetch); records the names asked for. */
export function fakeNamespace(obj: { fetch(req: Request): Promise<Response> }): DurableObjectNamespace & { names: string[] } {
  const names: string[] = [];
  return {
    names,
    idFromName(name: string) { names.push(name); return { name } as never; },
    get() { return { fetch: (input: RequestInfo | URL, init?: RequestInit) => obj.fetch(new Request(input, init)) } as never; },
  } as unknown as DurableObjectNamespace & { names: string[] };
}

// ---- one Worker invocation as Cloudflare runs it (S2b) -----------------------------------------------------------------------
/**
 * One invocation of the Worker entry under Cloudflare's rule (Workers docs, limits, duration): once the client disconnects, the
 * runtime cancels the invocation's outstanding work unless ctx.waitUntil holds it (for up to 30 s more). Emulated at the BUDGET
 * binding: after disconnect(), while nothing is held, a call to the Budget object never arrives, so a settle is lost as it would be
 * on Cloudflare. `held` are the promises given to ctx.waitUntil; settled() waits for them.
 */
export function cfInvocation(base: Env): { env: Env; ctx: ExecutionContext; held: Promise<unknown>[]; disconnect(): void; settled(): Promise<unknown> } {
  let connected = true;
  const held: Promise<unknown>[] = [];
  const ns = base.BUDGET;
  if (!ns) throw new Error('cfInvocation needs a BUDGET binding');
  const BUDGET = {
    idFromName: (name: string) => ns.idFromName(name),
    get: (id: Parameters<DurableObjectNamespace['get']>[0]) => {
      const stub = ns.get(id);
      return { fetch: (input: RequestInfo | URL, init?: RequestInit) => (connected || held.length > 0 ? stub.fetch(input, init) : new Promise<Response>(() => {})) };
    },
  } as DurableObjectNamespace;
  return {
    env: { ...base, BUDGET },
    ctx: { waitUntil: (p: Promise<unknown>) => { held.push(p); } },
    held,
    disconnect: () => { connected = false; },
    settled: () => Promise.all(held),
  };
}
