// The door's settings (design sec 3 config.ts, sec 5, sec 8): allowance.json "chat" plus the Worker env. Bad or missing env = closed,
// never open. The secrets (ANTHROPIC_API_KEY, SIG_KEY, IP_SALT, TURNSTILE_SECRET) are checked here but never copied into the config,
// so no config object can carry one into a response or a log line.
import { ALLOWANCE, hashes } from '../../src/agent/contract';
import type { DurableObjectNamespace } from './cf';
import type { Prices } from './cost';

/** The Worker env: secrets (wrangler secret put), [vars] (wrangler.toml) and the BUDGET binding. Values may be any type: all are checked. */
export interface Env {
  ANTHROPIC_API_KEY?: unknown; SIG_KEY?: unknown; IP_SALT?: unknown; TURNSTILE_SECRET?: unknown;
  ALLOWED_ORIGINS?: unknown; LIVE?: unknown; LIVE_FROM?: unknown; LIVE_UNTIL?: unknown;
  DAILY_BUDGET_MICRO?: unknown; UPSTREAM_TIMEOUT_MS?: unknown;
  BUDGET?: DurableObjectNamespace;
}

export type DoorState = 'open' | 'closed' | 'no_key';

export interface DoorConfig {
  state: DoorState;
  day: string;                    // the UTC day of the clock
  origins: readonly string[];     // exact allowed origins (empty when ALLOWED_ORIGINS is bad)
  dev: boolean;                   // the local door (dev.ts): localhost origins and local tools allowed, key 'own'
  keyKind: 'site' | 'own';
  model: string; maxTokens: number; maxTurns: number; maxMessages: number;
  ceilingMicro: number; perDay: number; budgetMicro: number; prices: Prices; timeoutMs: number;
  promptVersion: string; toolSchema: string;
}

export const UPSTREAM_TIMEOUT_MS = 20_000;
const HEX32 = /^[0-9a-fA-F]{64}$/;
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const PROD_ORIGIN = /^https:\/\/[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*(:\d{1,5})?$/;
const DEV_ORIGIN = /^https?:\/\/[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*(:\d{1,5})?$/;
const LOCAL_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/;
const KEY = /^[\x21-\x7e]+$/;

export const utcDay = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

/** A real calendar date written YYYY-MM-DD, else null. */
function date(x: unknown): string | null {
  if (typeof x !== 'string') return null;
  const m = DATE.exec(x);
  if (!m) return null;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return utcDay(d.getTime()) === x ? x : null;
}

/** A non-negative safe integer from a number or a string of digits; undefined when absent; null when bad. */
function natural(x: unknown): number | null | undefined {
  if (x === undefined) return undefined;
  if (typeof x === 'number') return Number.isSafeInteger(x) && x >= 0 ? x : null;
  if (typeof x === 'string' && /^\d+$/.test(x)) { const n = Number(x); return Number.isSafeInteger(n) ? n : null; }
  return null;
}

function origins(x: unknown, dev: boolean): string[] | null {
  if (x === undefined && dev) return [];
  if (typeof x !== 'string') return null;
  const list = x.split(',').map((s) => s.trim());
  return list.every((o) => (dev ? DEV_ORIGIN : PROD_ORIGIN).test(o)) ? list : null;
}

/** The trimmed key when it is usable, else null. Only upstream.ts reads the value; config only asks whether there is one. */
export function apiKey(env: Env): string | null {
  const k = typeof env.ANTHROPIC_API_KEY === 'string' ? env.ANTHROPIC_API_KEY.trim() : '';
  return KEY.test(k) ? k : null;
}

export async function readConfig(env: Env, nowMs: number, opts: { dev?: boolean } = {}): Promise<DoorConfig> {
  const dev = opts.dev === true;
  const day = utcDay(nowMs);
  const from = date(env.LIVE_FROM);
  const until = date(env.LIVE_UNTIL);
  const allowed = origins(env.ALLOWED_ORIGINS, dev);
  const budget = natural(env.DAILY_BUDGET_MICRO);
  const timeout = natural(env.UPSTREAM_TIMEOUT_MS);
  const open = env.LIVE === 'on' && from !== null && until !== null && from <= day && day <= until
    && typeof env.SIG_KEY === 'string' && HEX32.test(env.SIG_KEY) && typeof env.IP_SALT === 'string' && HEX32.test(env.IP_SALT)
    && allowed !== null && budget !== null && timeout !== null && timeout !== 0;
  const { prompt_version, tool_schema } = await hashes();
  return {
    state: !open ? 'closed' : apiKey(env) === null ? 'no_key' : 'open',
    day, origins: allowed ?? [], dev, keyKind: dev ? 'own' : 'site',
    model: ALLOWANCE.model, maxTokens: ALLOWANCE.max_tokens, maxTurns: ALLOWANCE.max_turns, maxMessages: 2 * ALLOWANCE.max_turns - 1,
    ceilingMicro: ALLOWANCE.question_ceiling_micro, perDay: ALLOWANCE.questions_per_day,
    budgetMicro: Math.min(budget ?? ALLOWANCE.daily_budget_micro, ALLOWANCE.daily_budget_micro),
    prices: { ...ALLOWANCE.price_micro_per_mtok }, timeoutMs: Math.min(timeout ?? UPSTREAM_TIMEOUT_MS, UPSTREAM_TIMEOUT_MS),
    promptVersion: prompt_version, toolSchema: tool_schema,
  };
}

/** CORS: the exact configured origins; in dev also localhost and 127.0.0.1 pages, and local tools that send no Origin. */
export function originAllowed(origin: string | null, cfg: DoorConfig): boolean {
  if (origin === null) return cfg.dev;
  return cfg.origins.includes(origin) || (cfg.dev && LOCAL_ORIGIN.test(origin));
}
