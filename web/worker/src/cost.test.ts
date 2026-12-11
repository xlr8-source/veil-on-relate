// costMicro: integers only, rounded up, priced from allowance.json (design sec 3 cost.ts, sec 5).
import { describe, expect, it } from 'vitest';
import { ALLOWANCE } from '../../src/agent/contract';
import { costMicro, worstCaseMicro } from './cost';

const P = ALLOWANCE.price_micro_per_mtok;
const u = (input_tokens: number, output_tokens: number, cache_write_tokens = 0, cache_read_tokens = 0) =>
  ({ input_tokens, output_tokens, cache_write_tokens, cache_read_tokens });

describe('costMicro', () => {
  it('prices each token kind at its own rate and sums in micro-USD', () => {
    expect(costMicro(u(1000, 50, 2000, 3000), P)).toBe(405);
    expect(costMicro(u(1_000_000, 0), P)).toBe(P.in);
    expect(costMicro(u(0, 1_000_000), P)).toBe(P.out);
    expect(costMicro(u(0, 0, 1_000_000), P)).toBe(P.cache_write);
    expect(costMicro(u(0, 0, 0, 1_000_000), P)).toBe(P.cache_read);
    expect(costMicro(u(0, 0), P)).toBe(0);
  });

  it('rounds the total up, once, so a fraction of a micro-USD is never free', () => {
    expect(costMicro(u(1, 0), P)).toBe(1);               // 0.1 micro -> 1
    expect(costMicro(u(1001, 50, 2000, 3000), P)).toBe(406); // 405.1 -> 406
    expect(costMicro(u(10, 0), P)).toBe(1);              // exactly 1.0 stays 1
    expect(costMicro(u(11, 0), P)).toBe(2);
  });

  it('is exact on large counts (no float drift) and always an integer', () => {
    const big = u(9_000_000, 9_000_000, 9_000_000, 9_000_000);
    expect(costMicro(big, P)).toBe(9 * (P.in + P.out + P.cache_write + P.cache_read));
    expect(Number.isSafeInteger(costMicro(u(123457, 987, 4321, 77), P))).toBe(true);
  });

  it('refuses a count that is not a non-negative safe integer', () => {
    for (const bad of [-1, 1.5, Number.NaN, Infinity, 2 ** 53]) {
      expect(() => costMicro(u(bad, 0), P)).toThrow(RangeError);
      expect(() => costMicro(u(0, bad), P)).toThrow(RangeError);
    }
    expect(() => costMicro({ ...u(1, 1), cache_read_tokens: '3' } as never, P)).toThrow(RangeError);
  });

  it('refuses a price that is not an integer', () => {
    expect(() => costMicro(u(1, 1), { ...P, out: 0.5 })).toThrow(RangeError);
  });
});

describe('worstCaseMicro (a turn whose usage cannot be read)', () => {
  it('charges every byte sent as an input token and max_tokens of output, rounded up', () => {
    expect(worstCaseMicro(10_000, 512, P)).toBe(Math.ceil((10_000 * P.in + 512 * P.out) / 1e6));
    expect(worstCaseMicro(1, 0, P)).toBe(1);
    expect(worstCaseMicro(70_000, 512, P)).toBeGreaterThan(costMicro(u(17_500, 512), P)); // above any honest 4-bytes-a-token count
  });
});
