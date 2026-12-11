// The load sequence (HERO-FINAL, owner ruling 19 Nov): ONE light. It starts at Company A, at the bottom, and travels up the chain link
// by link to Person A, lighting each node as it reaches it. Nothing starts from Person A and nothing runs down the chain. Then the hint.
import { describe, expect, it } from 'vitest';
import * as R from './reveal';
import { HINT_AT, LIGHT_FROM, LINK_EVERY, reveal } from './reveal';

/** The first moment (to 5 ms) at which a part of the chain is above zero. */
const firstLit = (pick: (r: ReturnType<typeof reveal>) => number): number => {
  for (let t = 0; t < 5; t += 0.005) if (pick(reveal(t, true)) > 0) return t;
  return Infinity;
};

describe('the chain reveal: one light, from Company A at the bottom up to Person A', () => {
  it('starts at Company A alone: at the first moment only Company A lights, and Person A is dark', () => {
    const r = reveal(0.05, true);
    expect(r.node[0]).toBeGreaterThan(0);
    expect([r.node[1], r.node[2], r.node[3], r.node[4]]).toEqual([0, 0, 0, 0]);
    expect(r.edge).toEqual([0, 0, 0, 0]);
  });
  it('lights the parts strictly in order, bottom up: Company A, its link, Holding B, the next link, ... Person A last of all', () => {
    const order = [
      firstLit((r) => r.node[0]), firstLit((r) => r.edge[0]), firstLit((r) => r.node[1]), firstLit((r) => r.edge[1]), firstLit((r) => r.node[2]),
      firstLit((r) => r.edge[2]), firstLit((r) => r.node[3]), firstLit((r) => r.edge[3]), firstLit((r) => r.node[4]),
    ];
    // a link starts as the light leaves its lower node (the light does not stop), and a node lights only after the link into it has started
    for (let i = 1; i < order.length; i++) {
      if (i % 2 === 1) expect(order[i]!, `link ${(i - 1) / 2} after node ${(i - 1) / 2}`).toBeGreaterThanOrEqual(order[i - 1]!);
      else expect(order[i]!, `node ${i / 2} after link ${i / 2 - 1}`).toBeGreaterThan(order[i - 1]!);
    }
    for (let k = 1; k < 5; k++) expect(order[2 * k]!, `node ${k}`).toBeGreaterThan(order[2 * k - 2]!);
    expect(order.at(-1)).toBeLessThan(2.5);
  });
  it('is one light: at every moment at most one link is part drawn, every link below it is full and every link above it is dark', () => {
    for (let t = 0; t < 3; t += 0.01) {
      const r = reveal(t, true);
      const partial = r.edge.map((v, k) => (v > 0 && v < 1 ? k : -1)).filter((k) => k >= 0);
      expect(partial.length, `t ${t.toFixed(2)}`).toBeLessThanOrEqual(1);
      for (let k = 1; k < 4; k++) if (r.edge[k]! > 0) expect(r.edge[k - 1], `t ${t.toFixed(2)} link ${k}`).toBe(1);
    }
  });
  it('a node lights only once the light has reached it: node k waits for link k - 1 to be drawn in full', () => {
    for (let t = 0; t < 3; t += 0.01) {
      const r = reveal(t, true);
      for (let k = 1; k < 5; k++) if (r.node[k]! > 0) expect(r.edge[k - 1], `t ${t.toFixed(2)} node ${k}`).toBe(1);
    }
  });
  it('nothing starts from Person A: Person A and its link stay dark until every link below them is lit', () => {
    for (let t = 0; t < 3; t += 0.01) {
      const r = reveal(t, true);
      if (r.node[4] > 0 || r.edge[3] > 0) expect([r.edge[0], r.edge[1], r.edge[2]], `t ${t.toFixed(2)}`).toEqual([1, 1, 1]);
    }
    expect(firstLit((r) => r.node[4])).toBeGreaterThan(firstLit((r) => r.node[3]));
  });
  it('the light takes one link every LINK_EVERY seconds from LIGHT_FROM, so it reaches Person A about 1.8 s in', () => {
    expect(LINK_EVERY).toBe(0.4);
    expect(LIGHT_FROM).toBe(0.2);
    for (let k = 0; k < 4; k++) {
      expect(reveal(LIGHT_FROM + k * LINK_EVERY + 0.001, true).edge[k]).toBeGreaterThan(0);
      expect(reveal(LIGHT_FROM + k * LINK_EVERY - 0.001, true).edge[k]).toBe(0);
    }
  });
  it('there is no meeting point and no second light: the module exports no MEET and no FROM_TOP', () => {
    expect('MEET' in R).toBe(false);
    expect('FROM_TOP' in R).toBe(false);
  });
  it('is fully lit about 2.1 s in, and the hint comes only after Person A is lit', () => {
    expect(reveal(2.15, true).node).toEqual([1, 1, 1, 1, 1]);
    expect(reveal(2.15, true).edge).toEqual([1, 1, 1, 1]);
    expect(HINT_AT).toBeGreaterThanOrEqual(LIGHT_FROM + 4 * LINK_EVERY);
    expect(reveal(HINT_AT - 0.01, true).hint).toBe(0);
    expect(reveal(HINT_AT + 1, true).hint).toBe(1);
  });
  it('every value rises with time and stays between 0 and 1', () => {
    let last = reveal(0, true);
    for (let t = 0; t < 3; t += 0.02) {
      const r = reveal(t, true);
      for (const v of [...r.node, ...r.edge, r.hint]) { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); }
      r.node.forEach((v, i) => expect(v).toBeGreaterThanOrEqual(last.node[i]! - 1e-9));
      r.edge.forEach((v, i) => expect(v).toBeGreaterThanOrEqual(last.edge[i]! - 1e-9));
      last = r;
    }
  });
  it('with motion reduced there is no reveal: the whole chain is lit at once, and no hint', () => {
    const r = reveal(0, false);
    expect(r.node).toEqual([1, 1, 1, 1, 1]);
    expect(r.edge).toEqual([1, 1, 1, 1]);
    expect(r.hint).toBe(0);
    expect(reveal(10, false).hint).toBe(0);
  });
});
