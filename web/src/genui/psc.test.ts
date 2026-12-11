import { describe, expect, it } from 'vitest';
import type { ChainCard } from '../contracts/ui';
import { chainTest, meetsPsc, ownerLabel, registerTest } from './psc';
import uiText from '../../../contracts/ui_text.json';

const band = (lo: number | null, hi: number | null, text: string | null = null) => ({ lo, hi, text });
const card = (over: Partial<ChainCard> & { topLabel?: 'Person' | 'Entity' | 'Company' }): ChainCard => ({
  kind: 'chain_card', key: 'c0', title: 'Who controls it', refs: { nodes: [], edges: [] }, truncated: false,
  variant: 'owners', reason: null, layers: 1,
  hops: [
    { node: { id: 'p:P1', label: over.topLabel ?? 'Person', text: 'Jane D.', sub: null, badge: null }, edge: { id: 'r:1', type: 'CONTROLS', src: 'p:P1', dst: 'c:A', lo: 5001, hi: 7499, text: 'more than 50 and under 75 percent' } },
    { node: { id: 'c:A', label: 'Company', text: 'A Ltd', sub: null, badge: 'You asked' }, edge: null },
  ],
  effective: { lo: 5001, hi: 7499, text: 'more than 50 and under 75 percent' },
  ...over,
});

describe('PSC conditions (the only ground for the words "ultimate beneficial owner")', () => {
  it('more than 25 percent of shares or votes: the band must start above 25', () => {
    expect(meetsPsc(band(2501, 5000))).toBe(true);
    expect(meetsPsc(band(5001, 7499))).toBe(true);
    expect(meetsPsc(band(7500, 10000))).toBe(true);
    expect(meetsPsc(band(0, 2500))).toBe(false);
    expect(meetsPsc(band(1, 2500))).toBe(false);
  });
  it('the right to appoint or remove directors, and significant influence, are conditions too', () => {
    expect(meetsPsc(band(null, null, uiText.bands.appoints_directors))).toBe(true);
    expect(meetsPsc(band(null, null, uiText.bands.significant_influence))).toBe(true);
  });
  it('another kind of control, or no information, is not enough', () => {
    expect(meetsPsc(band(null, null, uiText.bands.other))).toBe(false);
    expect(meetsPsc(band(null, null, null))).toBe(false);
    expect(meetsPsc(band(null, null, 'something else'))).toBe(false);
  });
});

describe('owner label of a chain card', () => {
  it('a person at the top whose effective band is above 25 percent is an ultimate beneficial owner, as filed', () => {
    expect(ownerLabel(card({}))).toBe('ubo');
  });
  it('below the threshold the person is only "connected"', () => {
    expect(ownerLabel(card({ effective: { lo: 1, hi: 2500, text: 'x' } }))).toBe('connected');
  });
  it('with no effective band, the first direct link decides', () => {
    expect(ownerLabel(card({ effective: null }))).toBe('ubo');
    const weak = card({ effective: null });
    weak.hops[0]!.edge = { ...weak.hops[0]!.edge!, lo: 1, hi: 2500, text: 'x' };
    expect(ownerLabel(weak)).toBe('connected');
    weak.hops[0]!.edge = null;
    expect(ownerLabel(weak)).toBe(null);
  });
  it('an entity or company at the top, or any variant but owners, gets no label at all', () => {
    expect(ownerLabel(card({ topLabel: 'Entity' }))).toBe(null);
    expect(ownerLabel(card({ topLabel: 'Company' }))).toBe(null);
    expect(ownerLabel(card({ variant: 'path' }))).toBe(null);
    expect(ownerLabel(card({ variant: 'outside_uk' }))).toBe(null);
  });
});

describe('fix B1: a band edge must be a whole number before it can name a beneficial owner', () => {
  it('a string, a float, NaN or a missing edge never meets the threshold', () => {
    for (const lo of ['3000', '2501', 2500.9999, 2501.5, Number.NaN, Number.POSITIVE_INFINITY, undefined, {}, [3000]]) {
      expect(meetsPsc({ lo: lo as unknown as number, hi: 10000, text: null }), String(lo)).toBe(false);
    }
  });
  it('a whole number at or above 2501 still does', () => {
    expect(meetsPsc(band(2501, 5000))).toBe(true);
  });
  it('a chain with a string lo is "connected", not "ubo"', () => {
    const c = card({ effective: { lo: '3000' as unknown as number, hi: 7499, text: 'x' } });
    expect(ownerLabel(c)).toBe('connected');
  });
});

describe('PAGES-P2 fix M1: an optional exclusion keeps a person who is not ranked or protected out of the label', () => {
  // the rule as it stood before the exclusion argument existed, kept here as the reference the default call must equal
  const before = (c: ChainCard): 'ubo' | 'connected' | null => {
    if (c.variant !== 'owners') return null;
    const top = c.hops[0];
    if (!top || top.node.label !== 'Person') return null;
    const b = c.effective ?? (top.edge ? { lo: top.edge.lo, hi: top.edge.hi, text: top.edge.text } : null);
    return b ? (meetsPsc(b) ? 'ubo' : 'connected') : null;
  };
  const variants: ChainCard['variant'][] = ['owners', 'path', 'outside_uk'];
  const tops = ['Person', 'Entity', 'Company'] as const;
  const effs = [null, { lo: 5001, hi: 7499, text: 'x' }, { lo: 1, hi: 2500, text: 'x' }, { lo: 2501, hi: 5000, text: 'x' }];
  const cases = variants.flatMap((variant) => tops.flatMap((topLabel) => effs.flatMap((effective) => [false, true].map((noEdge) => {
    const c = card({ variant, topLabel, effective });
    if (noEdge) c.hops[0]!.edge = null;
    return c;
  }))));
  it('the default call is exactly what it was, on every variant, top kind and band', () => {
    expect(cases).toHaveLength(72);
    for (const c of cases) {
      expect(ownerLabel(c)).toBe(before(c));
      expect(ownerLabel(c, undefined)).toBe(before(c));
      expect(ownerLabel(c, () => false)).toBe(before(c));
    }
  });
  it('an excluded top person gets no label at all, even above 25 percent', () => {
    const c = card({});
    expect(ownerLabel(c)).toBe('ubo');
    expect(ownerLabel(c, (id) => id === 'p:P1')).toBeNull();
    expect(ownerLabel(c, (id) => id === 'p:OTHER')).toBe('ubo');
  });
  it('the exclusion is asked about the person at the top of the chain, nobody else', () => {
    const asked: string[] = [];
    ownerLabel(card({}), (id) => { asked.push(id); return false; });
    expect(asked).toEqual(['p:P1']);
    asked.length = 0;
    ownerLabel(card({ topLabel: 'Company' }), (id) => { asked.push(id); return false; });
    expect(asked).toEqual([]);
  });
});

// AI-T2c (Orbit ruling): the register's test for an indirect holding (Companies Act 2006 Sch 1A para 18, with para 9). The person
// needs more than 50 percent in each entity of the chain except the last, and the last entity must hold more than 25 percent of the target.
// AI-T2e (Orbit Q3): a link also counts as a majority when it is filed with the right to appoint directors (para 18(3)(b)); a link
// filed as significant influence only never does (para 18(3)(d) is dominant influence, which the bands cannot show).
describe('AI-T2c: registerTest, the register\'s test by the filed share bands and board rights (AI-T2e Q3)', () => {
  const B = uiText.bands;
  const RT = (uiText as unknown as { register_test: Record<string, string> & { reasons: Record<string, string>; lines: Record<string, string> } }).register_test;
  const link = (text: string | null, lo: number | null = null, hi: number | null = null) => ({ lo, hi, text });
  const L25 = link(B['25_50'], 2501, 5000);
  const L50 = link(B['50_75'], 5001, 7499);
  const L75 = link(B['75_100'], 7500, 10000);

  it('passes: every link above the last is more than 50 percent and the last is more than 25 percent', () => {
    const t = registerTest([L75, L50, L25])!;
    expect(t.label).toBe('ubo');
    expect(t.reason).toBeNull();
    expect(t.line).toBeNull();
    expect(t.text).toBe("beneficial owner (by the register's test)"); // AI-T2e Q5: the demo words when no source is given
    expect(t.text).toBe(RT.ubo_demo);
  });

  it('a 25 to 50 percent link in the middle: connected, with one plain reason line', () => {
    const t = registerTest([L75, L25, L50])!;
    expect(t.label).toBe('connected');
    expect(t.reason).toBe('under_half');
    expect(t.text).toBe(`connected: ${RT.reasons.under_half}`);
    expect(t.line).toBe(RT.lines.under_half);
    expect(RT.reasons.under_half).toMatch(/under half/);
    expect(RT.lines.under_half).toMatch(/under half/);
    expect(RT.lines.under_half).toMatch(/register's test does not count/);
    expect(RT.lines.under_half).toMatch(/no right to appoint directors/); // AI-T2e Q3: a board right would have counted
  });

  it('a 25 to 50 percent top link is a link above the last too: connected', () => {
    expect(registerTest([L25, L75])!.reason).toBe('under_half');
  });

  it('a 25 to 50 percent last link only: passes', () => {
    expect(registerTest([L50, L75, L25])!.label).toBe('ubo');
    expect(registerTest([L75, L25])!.label).toBe('ubo');
  });

  // AI-T2e (Orbit Q3): Sch 1A para 18(3)(b), "the right to appoint or remove a majority of the board of directors of B", is a majority
  // stake. A link filed with the right to appoint directors counts as a majority link, whatever its share band (the 15 demo chains flip back).
  it('Q3: a link filed with the right to appoint directors counts as a majority link, whatever its share band (para 18(3)(b))', () => {
    const withRight = link(`${B['25_50']}; ${B.appoints_directors}`, 5001, 10000);
    expect(registerTest([withRight, L75])!.label).toBe('ubo');
    expect(registerTest([L75, withRight, L25])!.label).toBe('ubo');
    expect(registerTest([L75, withRight])!.label).toBe('ubo'); // as the last link it holds the right in the company
    expect(registerTest([link(`${B['50_75']}; ${B.appoints_directors}`, 5001, 10000), L25])!.label).toBe('ubo');
    expect(registerTest([link(`${B.more_than_25}; ${B.appoints_directors}`, 5001, 10000), L75])!.label).toBe('ubo');
    // the right alone (a real filing can carry no share band) and the right next to significant influence count the same way
    expect(registerTest([link(B.appoints_directors, 5001, 10000), L75])!.label).toBe('ubo');
    expect(registerTest([L75, link(B.appoints_directors, 5001, 10000)])!.label).toBe('ubo');
    expect(registerTest([link(`${B.appoints_directors}; ${B.significant_influence}`, 5001, 10000), L25])!.label).toBe('ubo');
    // only the right's own words count: the range the graph file gives the link is not read, and a word that only looks like it is not it
    expect(registerTest([link(B['25_50'], 5001, 10000), L75])!.reason).toBe('under_half');
    expect(registerTest([link(`${B['25_50']}; right to appoint some directors`, 5001, 10000), L75])!.reason).toBe('under_half');
  });

  // AI-T2e (Orbit Q3): para 18(3)(d) is DOMINANT influence or control, not the PSC "significant influence or control". A link filed as
  // significant influence only is never a majority link: the owner stays connected, with its own reason line.
  it('Q3: a significant-influence-only link is not a majority link: connected, with a reason line that says so', () => {
    const si = link(B.significant_influence, 0, 2500);
    const t = registerTest([si, L75])!;
    expect(t.label).toBe('connected');
    expect(t.reason).toBe('influence_only');
    expect(t.text).toBe(`connected: ${RT.reasons.influence_only}`);
    expect(t.line).toBe(RT.lines.influence_only);
    expect(registerTest([L75, si, L25])!.reason).toBe('influence_only');
    expect(registerTest([L75, si])!.reason).toBe('last_link'); // as the last link it is not more than 25 percent and no board right
    expect(RT.reasons.influence_only).toMatch(/significant influence only/);
    expect(RT.lines.influence_only).toMatch(/significant influence only/i);
    expect(RT.lines.influence_only).toMatch(/not a majority/);
    expect(RT.lines.influence_only).toMatch(/register's test does not count/);
  });

  it('a link with no share band and no board right is never a majority, and as the last link it is not more than 25 percent', () => {
    for (const right of [B.other, null, 'something else']) {
      const r = link(right, 5001, 10000);
      expect(registerTest([r, L75])!.reason, String(right)).toBe('no_share_band');
      expect(registerTest([L75, r])!.reason, String(right)).toBe('last_link');
    }
    // the reason lines name the board right now that it counts (Q3), and no longer say the test reads the share bands alone
    for (const k of ['under_half', 'no_share_band', 'last_link']) {
      expect(RT.lines[k], k).toMatch(/right to appoint directors/);
      expect(RT.lines[k], k).not.toMatch(/by the share bands/i);
    }
    // a reason line also shows on a demo or recorded card, which never says "as filed" (rulings TR3, FX0d): only the label says it
    for (const k of ['under_half', 'no_share_band', 'last_link', 'direct', 'influence_only']) {
      expect(RT.lines[k], k).not.toMatch(/filed|UK register|demo data/i);
      expect(RT.reasons[k], k).not.toMatch(/filed|UK register|demo data/i);
    }
    expect(RT.reasons.last_link).toMatch(/last link/);
    expect(RT.lines.last_link).toMatch(/last link/);
  });

  it('Q5: the beneficial-owner words always follow the fictional-data contract', () => {
    expect(registerTest([L75, L25])!.text).toBe("beneficial owner (by the register's test)");
    expect(registerTest([L75, L25])!.text).toBe(RT.ubo_demo);
    expect(registerTest([L25])!.text).toBe(RT.ubo_demo);
    expect(RT.ubo_demo).not.toMatch(/filed|UK register/i);
    expect(registerTest([L25, L75])!.text).toMatch(/^connected:/);
  });

  it('"more than 25 percent" (an overseas filing) is more than 25 but not a majority', () => {
    const over = link(B.more_than_25, 2501, 10000);
    expect(registerTest([over, L75])!.reason).toBe('under_half');
    expect(registerTest([L75, over])!.label).toBe('ubo');
  });

  it('the first failing link names the reason, top first', () => {
    expect(registerTest([L25, link(B.significant_influence), L25])!.reason).toBe('under_half');
    expect(registerTest([link(B.significant_influence), L25, link(B.significant_influence)])!.reason).toBe('influence_only');
    expect(registerTest([link(B.other), L25, link(B.significant_influence)])!.reason).toBe('no_share_band');
  });

  it('one link (a direct holding) is the PSC condition as filed, unchanged: a right such as significant influence counts', () => {
    expect(registerTest([L25])!.label).toBe('ubo');
    expect(registerTest([link(B.significant_influence, 0, 2500)])!.label).toBe('ubo');
    expect(registerTest([link(B.appoints_directors, 5001, 10000)])!.label).toBe('ubo');
    const weak = registerTest([link(B.other, 0, 2500)])!;
    expect(weak.label).toBe('connected');
    expect(weak.reason).toBe('direct');
    expect(weak.text).toBe(`connected: ${RT.reasons.direct}`);
    expect(weak.line).toBe(RT.lines.direct);
  });

  it('no link, or a missing link, gives no label', () => {
    expect(registerTest([])).toBeNull();
    expect(registerTest([L75, null])).toBeNull();
    expect(registerTest([undefined, L25])).toBeNull();
  });

  it('no wording of the test says "controls"', () => {
    expect(JSON.stringify(RT)).not.toMatch(/\bcontrols\b/i);
  });
});

describe('AI-T2c: chainTest, the register\'s test of a chain card', () => {
  const B = uiText.bands;
  const three = (texts: string[], topLabel: 'Person' | 'Entity' | 'Company' = 'Person', variant: ChainCard['variant'] = 'owners'): ChainCard => ({
    kind: 'chain_card', key: 'c0', title: 't', refs: { nodes: [], edges: [] }, truncated: false, variant, reason: null, layers: texts.length,
    hops: [
      ...texts.map((text, i) => ({
        node: i === 0 ? { id: 'p:P1', label: topLabel, text: 'Jane D.', sub: null, badge: null } : { id: `c:${i}`, label: 'Company' as const, text: `Co ${i}`, sub: null, badge: null },
        edge: { id: `r:${i}`, type: 'CONTROLS' as const, src: i === 0 ? 'p:P1' : `c:${i}`, dst: `c:${i + 1}`, lo: 2501, hi: 5000, text },
      })),
      { node: { id: `c:${texts.length}`, label: 'Company' as const, text: 'Target', sub: null, badge: null }, edge: null },
    ],
    // the worked-out range (here 6 percent) is never read by the test
    effective: { lo: 600, hi: 1875, text: 'x' },
  });

  it('reads the filed links of the card, top first, never its worked-out range', () => {
    expect(chainTest(three([B['75_100'], B['50_75'], B['25_50']]))!.label).toBe('ubo');
    expect(chainTest(three([B['75_100'], B['25_50'], B['50_75']]))!.reason).toBe('under_half');
  });

  it('only a person at the top of an owners card gets a label; the exclusion is asked first', () => {
    expect(chainTest(three([B['75_100'], B['25_50']], 'Company'))).toBeNull();
    expect(chainTest(three([B['75_100'], B['25_50']], 'Entity'))).toBeNull();
    expect(chainTest(three([B['75_100'], B['25_50']], 'Person', 'path'))).toBeNull();
    expect(chainTest(three([B['75_100'], B['25_50']], 'Person', 'outside_uk'))).toBeNull();
    expect(chainTest(three([B['75_100'], B['25_50']]), (id) => id === 'p:P1')).toBeNull();
    expect(chainTest(three([B['75_100'], B['25_50']]), () => false)!.label).toBe('ubo');
  });
});
