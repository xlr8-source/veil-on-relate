import { describe, expect, it } from 'vitest';
import { CONTRACTS, readJson } from '../testing/contracts';
import { join } from 'node:path';
import { LOOPS_SHOWN, METHOD, companyNumber, insightsView } from './insights';
import { parseInsights } from './parse';
import { findLeaks, verdictHits } from './privacy';
import { A } from './text';
import type { Insights } from './types';

const ex = (name: string): Insights => parseInsights(readJson(join(CONTRACTS, 'examples', 'analytics', name)));
const demo = ex('insights.json');
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));

describe('companyNumber', () => {
  it('is the id without its prefix, the number a dossier address takes', () => {
    expect(companyNumber('c:ZZ040201')).toBe('ZZ040201');
    expect(companyNumber('c:SC123456')).toBe('SC123456');
  });
});

describe('the read model of the Insights page', () => {
  const v = insightsView(demo);
  it('says the scope of the dataset in words: the demo data, or the snapshot slice', () => {
    expect(v.scope).toBe(A.scope.demo);
  });
  it('glance: the counts as filed, with the label that fits the dataset (a real slice is never the register)', () => {
    expect(v.glance.counts).toEqual(demo.counts);
    expect(v.glance.companiesLabel).toBe(A.insights.glance.companies);
  });
  it('ranking: rank, a person line, counts, and companies that link by number, never a person', () => {
    expect(v.ubo.chip).toBe('Top 2 of 2');
    const r = v.ubo.rows[0]!;
    expect(r).toMatchObject({ rank: 1, key: 'g1', person: 'Sarvik B., British, lives in United Kingdom', companies: 3, majority: 2, majorityText: '2 of 3', more: null });
    expect(r.items[0]).toMatchObject({ company: { id: 'c:ZZ040201', number: 'ZZ040201', name: 'Sarvik Retail Ltd' }, layers: '1 link', majority: true });
    expect(r.items[1]!.layers).toBe('2 links');
    expect(r.items[0]!.band).toEqual({ lo: 7500, hi: 10000, text: '75 percent or more' });
    expect(JSON.stringify(v.ubo)).not.toMatch(/href|#\/person/);
  });
  it('ranking: a person with more companies than are listed says how many more', () => {
    const d = clone(demo);
    d.blocks.ubo_ranking.items[0]!.items_total = 1234;
    expect(insightsView(d).ubo.rows[0]!.more).toBe('and 1,231 more companies');
    d.blocks.ubo_ranking.items[0]!.items_total = 4;
    expect(insightsView(d).ubo.rows[0]!.more).toBe('and 1 more company');
  });
  it('the empty ranking says so in the scope of the dataset', () => {
    const d = clone(demo);
    Object.assign(d.blocks.ubo_ranking, { status: 'empty', total: 0, items: [] });
    const e = insightsView(d).ubo;
    expect(e.status).toBe('empty');
    expect(e.empty).toBe(A.insights.ubo.empty.replace('{scope}', A.scope.demo));
    expect(e.rows).toEqual([]);
  });
  it('loops: the companies of each loop once, the size in words, a chip with the total', () => {
    const l = v.loops;
    expect(l.chip).toBe('1 loop');
    expect(l.rows[0]!.companies.map((c) => c.number)).toEqual(['ZZ040101', 'ZZ040102', 'ZZ040103']);
    expect(l.rows[0]).toMatchObject({ sizeText: '3 companies in a loop' });
    expect(l.rows[0]!.edges).toEqual(['r:001', 'r:002', 'r:003']);
    expect(l.note).toBe(A.insights.loops.note_demo);
  });
  it('loops: past the cap the list is cut, the chip and the line state the total', () => {
    const d = clone(demo);
    const one = d.blocks.loops.items[0]!;
    d.blocks.loops.items = Array.from({ length: LOOPS_SHOWN + 3 }, () => one);
    d.blocks.loops.total = 40;
    const l = insightsView(d).loops;
    expect(l.rows).toHaveLength(LOOPS_SHOWN);
    expect(l.chip).toBe(`${LOOPS_SHOWN} of 40 loops`);
    expect(l.cut).toBe(`Only the first ${LOOPS_SHOWN} loops are listed, smallest first. The snapshot holds 40.`);
    expect(v.loops.cut).toBeNull();
  });
  it('outside the UK: countries as filed, the catch-all row worded, and the longest chains with the top owner by name', () => {
    const o = v.offshore;
    expect(o.chip).toBe('2 companies');
    expect(o.rows.map((c) => c.country)).toEqual(['Jersey', 'United States', A.insights.offshore.other_countries]);
    expect(o.rows[0]).toMatchObject({ companiesText: '2 companies', ownersText: '1 owner', class: 'cd_ot' });
    expect(o.longest[0]).toMatchObject({ top: { id: 'e:E5', name: 'Ostrel Trust Company' }, company: { number: 'ZZ040301' }, layers: 2, text: 'top owner Ostrel Trust Company · 2 links' });
  });
  it('groups: members, the sample, and the not-in-this-snapshot line only when something is cut', () => {
    expect(v.groups.chip).toBe('Top 2 of 2');
    expect(v.groups.rows[0]).toMatchObject({ key: 'G1', membersText: '4 companies', cutBelow: null, label: { number: 'ZZ040401' } });
    expect(v.groups.rows[0]!.sample.map((c) => c.number)).toEqual(['ZZ040402', 'ZZ040403']);
      });
  it('no identified controller: the statement in words, and an unknown code never prints its slug', () => {
    expect(v.unidentified.rows.map((r) => r.words)).toEqual([
      A.statements['psc-exists-but-not-identified'], A.statements['no-individual-or-entity-with-signficant-control'], A.statements.none_filed]);
    expect(v.unidentified.rows[0]!.companiesText).toBe('3 companies');
    const d = clone(demo);
    d.blocks.unidentified.items[0]!.code = 'code-from-2027';
    expect(insightsView(d).unidentified.rows[0]!.words).toBe(A.statements.other);
  });
});

describe('the words of the method', () => {
  it('are read by key from ui_text, and say each chain is judged on its own, separate routes are not added up yet, and it is not the legal test', () => {
    expect(METHOD.ranking).toBe(A.insights.ubo.how);
    expect(METHOD.chains).toBe(A.company.owners.note);
    expect(METHOD.rule).toBe(A.company.pscs.rule_note);
    for (const t of [METHOD.ranking, METHOD.chains]) {
      expect(t).toMatch(/judged on its own/);
      expect(t).toMatch(/not added up yet/);
    }
    expect(`${METHOD.ranking} ${METHOD.rule}`).toMatch(/not the legal test/);
    expect(`${METHOD.ranking} ${METHOD.chains} ${METHOD.rule}`).not.toMatch(/statutory|meets the PSC|is the (legal|PSC) test/i);
  });
});

describe('privacy over the read model (sec 8 items 1, 3, 5, 8)', () => {
  for (const [name, doc] of [['demo', demo]] as const) {
    it(`${name}: no reach id, register path, birth word, exact percent or officer, and no verdict word in a sentence the page prints`, () => {
      const v = insightsView(doc);
      expect(findLeaks(v)).toEqual([]);
      const sentences = [v.ubo.chip, v.ubo.what, v.ubo.empty, v.loops.chip, v.loops.note, v.offshore.chip, v.groups.chip, v.unidentified.chip,
        ...v.unidentified.rows.map((r) => r.words), ...v.loops.rows.map((r) => r.sizeText), ...v.offshore.longest.map((r) => r.text)];
      expect(verdictHits(sentences)).toEqual([]);
    });
    it(`${name}: the person key stays a key (g7) and no person has a path`, () => {
      for (const r of insightsView(doc).ubo.rows) expect(r.key).toMatch(/^(g[0-9]+|p:[A-Za-z0-9]+)$/);
    });
  }
});
