import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import uiText from '../../../contracts/ui_text.json';
import type { NodeChip } from '../contracts/ui';
import { WEB } from '../testing/contracts';
import { A } from './text';
import { PrivacyError, assertPublic, findLeaks, personText, verdictHits } from './privacy';

const chip = (over: Partial<NodeChip>): NodeChip => ({ id: 'p:W1', label: 'Person', text: 'Jane D.', sub: 'British, lives in United Kingdom', badge: null, ...over });

describe('personText: the name, the nationality and the country of residence, nothing else (sec 8 item 1)', () => {
  it('reads as one line', () => {
    expect(personText(chip({}))).toBe('Jane D., British, lives in United Kingdom');
  });
  it('a missing value shows nothing, never a guess', () => {
    expect(personText(chip({ sub: 'lives in France' }))).toBe('Jane D., lives in France');
    expect(personText(chip({ sub: null }))).toBe('Jane D.');
    expect(personText(chip({ sub: '  ' }))).toBe('Jane D.');
  });
  it('only a person reads this way: a company is its name', () => {
    expect(personText(chip({ id: 'c:ZZ1', label: 'Company', text: 'Alder Ltd', sub: 'ZZ1' }))).toBe('Alder Ltd');
  });
});

describe('findLeaks', () => {
  it('finds a reach id, a register path, a birth key or word, an exact percent and an officer, and names the path, not the value', () => {
    const leaks = findLeaks({
      a: 'x k:abcdefghijklmnopqrstuvwxyz y', b: ['https://api.example/officers/123'], c: { date_of_birth: '1980-01' },
      d: 'born in May', e: 'holds 33.5%', f: 'holds 51 %', g: { id: 'o:001' }, h: 'type OFFICER_OF',
    });
    expect(leaks.map((l) => l.rule).sort()).toEqual(['birth', 'birth', 'exact_percent', 'exact_percent', 'officer', 'officer', 'register_path', 'reach_id'].sort());
    expect(leaks.find((l) => l.rule === 'reach_id')!.path).toBe('$.a');
    expect(JSON.stringify(leaks)).not.toContain('abcdefghijklmnopqrstuvwxyz');
  });
  it('lets the words of a range through: "more than 25 percent" is a band, not an exact figure', () => {
    expect(findLeaks({ t: 'more than 25 percent', u: 'between 20 and 50 percent' })).toEqual([]);
  });
  it('a company called Shell is not a verdict: names are data and are not scanned for verdict words', () => {
    expect(findLeaks({ text: 'Shell Energy Ltd' })).toEqual([]);
  });
  it('assertPublic throws a PrivacyError that lists the rules and paths only', () => {
    expect(() => assertPublic({ q: 'k:abcdefghijklmnopqrstuvwxyz' }, 'dossier')).toThrow(PrivacyError);
    expect(() => assertPublic({ q: 'ok' }, 'dossier')).not.toThrow();
    try { assertPublic({ q: 'k:abcdefghijklmnopqrstuvwxyz' }, 'dossier'); } catch (e) { expect((e as Error).message).toBe('dossier: reach_id at $.q'); }
  });
});

describe('verdictHits: no verdict word in any string these pages say (sec 8 item 8)', () => {
  it('finds the words and ignores key names', () => {
    expect(verdictHits({ score: 3, t: 'A suspicious shell company' }).map((h) => h.word).sort()).toEqual(['shell', 'suspicious']);
    expect(verdictHits({ t: 'Signals are facts from the filings, not a finding of wrongdoing.' })).toEqual([]);
  });
  it('the whole analytics copy in ui_text has none', () => {
    expect(verdictHits(A)).toEqual([]);
  });
});

describe('the copy the pages read keeps its promises (Orbit Q2)', () => {
  const all = JSON.stringify([A.insights.ubo.how, A.company.owners.note, A.company.pscs.rule_note]);
  it('says each chain is judged on its own and separate routes are not added up yet', () => {
    expect(A.insights.ubo.how).toMatch(/judged on its own/);
    expect(A.insights.ubo.how).toMatch(/not added up yet/);
    expect(A.company.owners.note).toMatch(/judged on its own/);
    expect(A.company.owners.note).toMatch(/not added up yet/);
  });
  it('never claims the legal or statutory PSC test, and says it is not the legal test', () => {
    expect(A.insights.ubo.how).toMatch(/not the legal test/);
    expect(A.company.pscs.rule_note).toMatch(/not the legal test/);
    expect(all).not.toMatch(/statutory|meets the (legal|PSC)|is the (legal|PSC) test|under the (law|Act)/i);
  });
});

describe('the shipped analytics source holds no person anchor, no officer fetch, no register path', () => {
  const read = (f: string) => readFileSync(join(WEB, 'src', 'analytics', f), 'utf-8');
  for (const f of ['world.ts', 'dossier.ts', 'signals.ts', 'runs.ts', 'insights.ts']) {
    it(`${f}`, () => {
      const code = read(f).replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
      expect(code).not.toMatch(/\/officers\/|\/persons-with-significant-control\/|OFFICER_OF|hrefFor\(\s*'person'|#\/person/);
    });
  }
  it('ui_text has the neutral-word guard the scan above relies on', () => {
    expect(uiText.analytics.signals_note).toMatch(/not a finding of wrongdoing/);
  });
});
