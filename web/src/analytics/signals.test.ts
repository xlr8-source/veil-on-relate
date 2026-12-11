import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO } from '../testing/contracts';
import { signalsOf, UNDISCLOSED, PARTNERSHIP_BASES, isUndisclosed } from './signals';
import { findLeaks, verdictHits } from './privacy';
import { A } from './text';
import { FACTS, IDS, storyWorld } from './testing/testWorld';
import { SIGNAL_CODES, type Facts, type SignalCode, type World } from './types';

const world = storyWorld();
const codes = (id: string, w: World = world): SignalCode[] => signalsOf(w, id).map((s) => s.code);

// one company that shows each code, and one that does not
const POSITIVE: Record<SignalCode, string> = {
  no_psc_registered: IDS.lonely, psc_statement: IDS.kelvane, undisclosed_controller: IDS.kelvaneChild, single_controller_75: IDS.jerseySole,
  chain_depth_3plus: IDS.brook, in_cycle: IDS.loopA, controlled_through_loop: IDS.underLoop, control_outside_uk: IDS.jerseySole,
  controller_unnamed: IDS.jersey, address_shared_20plus: IDS.jerseySole, status_not_active: IDS.jerseySole, slice_edge: IDS.g3,
};
const NEGATIVE: Record<SignalCode, string> = {
  no_psc_registered: IDS.alder, psc_statement: IDS.alder, undisclosed_controller: IDS.alder, single_controller_75: IDS.alder,
  chain_depth_3plus: IDS.alderTrading, in_cycle: IDS.alder, controlled_through_loop: IDS.alder, control_outside_uk: IDS.alder,
  controller_unnamed: IDS.alder, address_shared_20plus: IDS.alder, status_not_active: IDS.alder, slice_edge: IDS.alder,
};

describe('each of the twelve codes fires for one company and not for another', () => {
  for (const code of SIGNAL_CODES) {
    it(code, () => {
      expect(codes(POSITIVE[code])).toContain(code);
      expect(codes(NEGATIVE[code])).not.toContain(code);
    });
  }
});

describe('the rules, one by one', () => {
  it('no_psc_registered: no holder and no statement that says a controller exists. A company with an undisclosed statement is not "no controller"', () => {
    expect(codes(IDS.lonely)).toContain('no_psc_registered');
    expect(codes(IDS.kelvane)).not.toContain('no_psc_registered');
  });
  it('a statement in the fictional data shows once with its code as the argument and its words in the text', () => {
    const s = signalsOf(world, IDS.kelvane).filter((x) => x.code === 'psc_statement');
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({
      arg: 'psc-exists-but-not-identified',
      text: `Statement in this data: ${A.statements['psc-exists-but-not-identified']}.`,
    });
  });
  it('an unknown statement code reads as the generic line and prints no slug', () => {
    const facts: Facts = { ...FACTS, companies: { ...FACTS.companies, [IDS.lonely]: { ...FACTS.companies[IDS.lonely]!, statements: ['brand-new-code-from-2027'] } } };
    const s = signalsOf(storyWorld(null, facts), IDS.lonely).find((x) => x.code === 'psc_statement')!;
    expect(s.text).toBe(`Statement in this data: ${A.statements.other}.`);
    expect(s.text).not.toContain('brand-new');
  });
  it('single_controller_75: exactly one holder at 75 percent or more; two holders do not count', () => {
    expect(codes(IDS.jerseySole)).toContain('single_controller_75');
    expect(codes(IDS.jersey)).not.toContain('single_controller_75');
  });
  it('control_outside_uk: the filed country decides, and the chain and the entity are the refs', () => {
    const s = signalsOf(world, IDS.jerseySole).find((x) => x.code === 'control_outside_uk')!;
    expect(s.refs.nodes).toEqual([IDS.jerseySole, IDS.trust].sort());
    expect(s.refs.edges).toHaveLength(1);
  });
  it('controlled_through_loop: names the company in the loop on the chain, not the company itself', () => {
    const s = signalsOf(world, IDS.underLoop).find((x) => x.code === 'controlled_through_loop')!;
    expect(s.refs.nodes).toEqual(expect.arrayContaining([IDS.loopA]));
    expect(codes(IDS.underLoop)).not.toContain('in_cycle');
  });
  it('status_not_active says the status in words; "active" is silent', () => {
    expect(signalsOf(world, IDS.jerseySole).find((x) => x.code === 'status_not_active')!.text).toBe('The company status is dissolved.');
    expect(codes(IDS.jersey)).not.toContain('status_not_active');
  });
  it('status_not_active with a status the copy does not know reads "another status, as filed", not the raw slug', () => {
    const facts: Facts = { ...FACTS, companies: { ...FACTS.companies, [IDS.alder]: { ...FACTS.companies[IDS.alder]!, status: 'brand-new-status' } } };
    const s = signalsOf(storyWorld(null, facts), IDS.alder).find((x) => x.code === 'status_not_active')!;
    expect(s.text).toBe('The company status is another status in this data.');
  });
  it('address_shared_20plus uses the fixed scope of the invented dataset', () => {
    expect(signalsOf(world, IDS.jerseySole).find((x) => x.code === 'address_shared_20plus')!.text).toBe(
      A.signals.address_shared_20plus.replace('{address_scope}', A.address_scope.demo));
  });
  it('slice_edge needs cut_below above 0', () => {
    expect(codes(IDS.g3)).toContain('slice_edge');
    expect(codes(IDS.g2)).not.toContain('slice_edge');
  });
  it('a company the facts do not know has no signals', () => {
    expect(signalsOf(world, IDS.ghost)).toEqual([]);
  });
});

describe('the list', () => {
  it('follows the order of the contract list, one entry per code except the statements', () => {
    for (const id of Object.values(IDS).filter((v) => v.startsWith('c:'))) {
      const got = codes(id);
      const order = got.map((c) => SIGNAL_CODES.indexOf(c));
      expect(order, id).toEqual([...order].sort((a, b) => a - b));
    }
  });
  it('is neutral: no officer code, no verdict word, no exact percent, no register path', () => {
    for (const id of Object.values(IDS).filter((v) => v.startsWith('c:'))) {
      const s = signalsOf(world, id);
      expect(s.every((x) => (SIGNAL_CODES as readonly string[]).includes(x.code))).toBe(true);
      expect(JSON.stringify(s).toLowerCase()).not.toMatch(/officer|duplicate|maybe/);
      expect(verdictHits(s.map((x) => x.text))).toEqual([]);
      expect(findLeaks(s)).toEqual([]);
    }
  });
  it('is the same on every call', () => {
    expect(signalsOf(world, IDS.jerseySole)).toEqual(signalsOf(world, IDS.jerseySole));
  });
});

describe('UNDISCLOSED is the same set as the build uses (src/ubograph/vocab/statements.py)', () => {
  const py = readFileSync(join(REPO, 'src', 'ubograph', 'vocab', 'statements.py'), 'utf-8');
  const block = /UNDISCLOSED: frozenset\[str\] = frozenset\(\{([\s\S]*?)\}\)/.exec(py)![1]!;
  const fromPython = [...block.matchAll(/"([a-z-]+)"/g)].map((m) => m[1]!).sort();
  it('has the same codes', () => {
    expect(fromPython.length).toBeGreaterThan(8);
    expect([...UNDISCLOSED].sort()).toEqual(fromPython);
  });
  it('has the same seven partnership bases', () => {
    const b = /PARTNERSHIP_BASES: frozenset\[str\] = frozenset\(\{([\s\S]*?)\}\)/.exec(py)![1]!;
    expect([...PARTNERSHIP_BASES].sort()).toEqual([...b.matchAll(/"([a-z-]+)"/g)].map((m) => m[1]!).sort());
    expect(PARTNERSHIP_BASES.size).toBe(7);
  });
  it('a partnership form reads like its base', () => {
    expect(isUndisclosed(['psc-exists-but-not-identified-partnership'])).toBe(true);
    expect(isUndisclosed(['all-beneficial-owners-identified'])).toBe(false);
    expect(isUndisclosed([])).toBe(false);
  });
});
