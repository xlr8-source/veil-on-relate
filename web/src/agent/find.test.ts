// find.ts: the forgiving name search (AI-REACH S2, design sec 1). A name the graph does not hold exactly is looked for again with the form
// words and the punctuation taken off, and when that finds nothing too, up to 5 near names are offered (did_you_mean). Test first.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { GraphData } from '../backend/types';
import { REPO } from '../core/relate/nodeEngine.testutil';
import { createPageEngine } from '../relate/pageEngine';
import { coreOf, dice, didYouMeanAnyone, findAnyone, hitsOf } from './find';
import { spyEngine } from './testkit';

const demo = JSON.parse(readFileSync(join(REPO, 'web', 'public', 'data', 'demo', 'graph.json'), 'utf-8')) as GraphData;
const engine = createPageEngine(demo);

describe('coreOf: what is left of a name once the noise is off', () => {
  it('folds case, drops . , \' ’ " ( ) ? !, a leading "the" and a trailing form word', () => {
    expect(coreOf('Eddy Park Health Limited')).toBe('eddy park health');
    expect(coreOf('eddy park health ltd.')).toBe('eddy park health');
    expect(coreOf('The Eddy Park Health')).toBe('eddy park health');
    expect(coreOf("  O'Neil’s (UK) PLC?! ")).toBe('oneils uk');
    expect(coreOf('Acme Public Limited Company')).toBe('acme');
    for (const w of ['ltd', 'limited', 'plc', 'llp', 'lp', 'llc', 'inc']) expect(coreOf(`Zed ${w}`), w).toBe('zed');
    expect(coreOf('Limited')).toBe('limited'); // a name that is only a form word keeps it
  });
});

describe('dice: the share of two-letter pieces two names have in common', () => {
  it('1 for the same text, 0 for none in common, between for a near miss', () => {
    expect(dice('abc', 'abc')).toBe(1);
    expect(dice('abcd', 'wxyz')).toBe(0);
    expect(dice('edy park helth', 'eddy park health')).toBeGreaterThan(0.8);
    expect(dice('a', 'a')).toBe(1);
    expect(dice('a', 'b')).toBe(0);
  });
});

describe('findAnyone and didYouMeanAnyone: companies, people and entities', () => {
  it('"Harlow Corporate Services Ltd" and "harlow corporate services." find the entity (Limited in the graph)', async () => {
    for (const q of ['Harlow Corporate Services Ltd', 'harlow corporate services.', 'The Harlow Corporate Services']) {
      const r = await findAnyone(engine, q, 5);
      const ids = r.ui.components.flatMap((c) => (c.kind === 'table' ? c.rows.map((x) => x.node) : []));
      expect(ids, q).toContain('e:W0500');
    }
  });
  it('"Harlo Corporate Servces" offers Harlow, an Entity, and never a protected person', async () => {
    const r = await findAnyone(engine, 'Harlo Corporate Servces', 5);
    expect(r.total).toBe(0);
    const near = await didYouMeanAnyone(engine, 'Harlo Corporate Servces');
    expect(near[0]).toMatchObject({ id: 'e:W0500', label: 'Entity', text: 'Harlow Corporate Services Limited' });
    const prot = await didYouMeanAnyone(engine, 'Protectd persn');
    expect(prot.map((h) => h.text)).not.toContain('Protected person');
  });
  it.each(['Anchro Ltd', 'Anchro'])('resolves the unique company with adjacent letters swapped in %s', async (q) => {
    expect(hitsOf(await findAnyone(engine, q, 5))).toEqual([
      { id: 'c:ZZ030006', label: 'Company', text: 'Anchor Ltd' },
    ]);
  });

  it('an engine with no whole is an error the tool turns into failed', async () => {
    await expect(findAnyone(spyEngine(), 'x', 5)).rejects.toThrow();
  });
});
