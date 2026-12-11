// What a turn costs, in micro-USD (design sec 3 cost.ts, sec 5). Integers only: token counts and prices (micro-USD per million tokens,
// allowance.json) multiply exactly in BigInt, and the total is rounded up once, so no fraction of a micro-USD is ever free.
import type { Usage } from '../../src/agent/contract';

export interface Prices { in: number; cache_write: number; cache_read: number; out: number }

const MTOK = 1_000_000n;

function int(x: unknown, what: string): bigint {
  if (typeof x !== 'number' || !Number.isSafeInteger(x) || x < 0) throw new RangeError(`${what} must be a non-negative safe integer`);
  return BigInt(x);
}

const ceilDiv = (n: bigint): number => Number((n + MTOK - 1n) / MTOK);

/** ceil((in*p.in + cache_write*p.cache_write + cache_read*p.cache_read + out*p.out) / 1e6). Throws RangeError on any non-integer. */
export function costMicro(usage: Usage, prices: Prices): number {
  const n = int(usage.input_tokens, 'input_tokens') * int(prices.in, 'price in')
    + int(usage.cache_write_tokens, 'cache_write_tokens') * int(prices.cache_write, 'price cache_write')
    + int(usage.cache_read_tokens, 'cache_read_tokens') * int(prices.cache_read, 'price cache_read')
    + int(usage.output_tokens, 'output_tokens') * int(prices.out, 'price out');
  return ceilDiv(n);
}

/**
 * The charge for a turn Anthropic may have billed but whose usage the door cannot read (a timeout, an unreadable 200): every byte sent
 * counted as an uncached input token (no tokenizer gives more tokens than bytes) plus max_tokens of output. An upper bound, on purpose.
 */
export function worstCaseMicro(upstreamBytes: number, maxTokens: number, prices: Prices): number {
  return ceilDiv(int(upstreamBytes, 'upstreamBytes') * int(prices.in, 'price in') + int(maxTokens, 'maxTokens') * int(prices.out, 'price out'));
}
