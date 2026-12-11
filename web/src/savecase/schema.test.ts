import { describe, expect, it } from 'vitest';
import { CASE_MAX, CASE_PARAM, caseAddress, caseSubject, currentDataset, decodeCase, dropCaseParam, encodeCase, readCaseParam, subjectOfT, type SavedCase } from './schema';

const b64 = (v: unknown) => btoa(JSON.stringify(v)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const FULL: SavedCase = { v: 1, d: 'demo', f: { q: 'owners', a: 'c:ZZ030010', n: 8, r: 1 }, w: { s: '1k', p: 'c:ZZ030011' } };

describe('the saved case codec', () => {
  it('round trips a full Trace case, an Ask case and the smallest case', () => {
    for (const c of [FULL, { v: 1, d: 'demo', w: { s: '1k' } } satisfies SavedCase, { v: 1, d: 'demo' } satisfies SavedCase, { v: 1, d: 'demo', f: { q: 'path', a: 'c:A1', b: 'c:B2' } } satisfies SavedCase]) {
      const text = encodeCase(c);
      expect(text).toMatch(/^[A-Za-z0-9_-]+$/); // safe in an address with no escaping
      expect(decodeCase(text)).toEqual({ ok: true, value: c });
    }
  });
  it('keeps the worked example a case replays (x), and only a plain example id', () => {
    const ask: SavedCase = { v: 1, d: 'demo', x: 'demo-owners-1', w: { s: 'focus' } };
    expect(decodeCase(encodeCase(ask))).toEqual({ ok: true, value: ask });
    for (const bad of [{ v: 1, d: 'demo', x: 5 }, { v: 1, d: 'demo', x: 'Who controls it?' }, { v: 1, d: 'demo', x: '' }, { v: 1, d: 'demo', x: 'a'.repeat(41) }, { v: 1, d: 'demo', x: 'demo owners' }]) {
      expect(decodeCase(b64(bad)), JSON.stringify(bad)).toEqual({ ok: false });
    }
    expect(encodeCase(ask).length).toBeLessThan(120); // the address stays short: an id, never chat text
  });
  it('is compact: a full case is well under 160 characters', () => {
    expect(encodeCase(FULL).length).toBeLessThan(160);
  });
  it('keeps the typed slots the other lanes fill (guided step, camera) and rejects a malformed one', () => {
    const slots: SavedCase = { v: 1, d: 'demo', g: 3, c: [0.5, -0.25, 2] };
    expect(decodeCase(encodeCase(slots))).toEqual({ ok: true, value: slots });
    for (const bad of [{ v: 1, d: 'demo', g: 1.5 }, { v: 1, d: 'demo', g: -1 }, { v: 1, d: 'demo', c: [1, 2] }, { v: 1, d: 'demo', c: [1, 2, 'x'] }, { v: 1, d: 'demo', c: [1, 2, Infinity] }]) {
      expect(decodeCase(b64(bad))).toEqual({ ok: false });
    }
  });
  it('never throws and says not ok for anything else', () => {
    const bad: unknown[] = [
      '', 'not base64!', '%%%', 'AAAA', 'e30', b64(null), b64([]), b64('x'), b64(7), b64({}), b64({ v: 2, d: 'demo' }), b64({ v: 1 }), b64({ v: 1, d: 5 }),
      b64({ v: 1, d: 'demo', extra: 1 }), b64({ v: 1, d: 'demo', f: {} }), b64({ v: 1, d: 'demo', f: { q: 5 } }), b64({ v: 1, d: 'demo', f: { q: 'owners', a: 'p:123' } }),
      b64({ v: 1, d: 'demo', f: { q: 'owners', a: 'c:x y' } }), b64({ v: 1, d: 'demo', f: { q: 'owners', n: 1.5 } }), b64({ v: 1, d: 'demo', f: { q: 'owners', n: 1000 } }),
      b64({ v: 1, d: 'demo', f: { q: 'owners', r: 2 } }), b64({ v: 1, d: 'demo', f: { q: 'Owners!' } }), b64({ v: 1, d: 'demo', f: { q: 'owners', z: 1 } }),
      b64({ v: 1, d: 'demo', w: { s: '5k' } }), b64({ v: 1, d: 'demo', w: { p: 'x' } }), b64({ v: 1, d: 'demo', w: { p: 'p:Abc123' } }), b64({ v: 1, d: 'demo', w: { z: 1 } }),
      'A'.repeat(CASE_MAX + 1), '__proto__',
    ];
    for (const text of bad) expect(decodeCase(text as string), String(text)).toEqual({ ok: false });
    expect(decodeCase(null as unknown as string)).toEqual({ ok: false });
    expect(decodeCase(undefined as unknown as string)).toEqual({ ok: false });
  });
  it('holds company ids and settings only: no person id is accepted anywhere in a case', () => {
    expect(decodeCase(b64({ v: 1, d: 'demo', w: { p: 'p:Abc123' } }))).toEqual({ ok: false });
    expect(decodeCase(b64({ v: 1, d: 'demo', f: { q: 'path', a: 'p:Abc123' } }))).toEqual({ ok: false });
  });
});

describe('the case address', () => {
  it('writes #/explore?mode=relate&case=... for Trace and #/explore?case=... for Ask', () => {
    expect(caseAddress('#/explore?mode=relate', 'relate', FULL)).toBe(`#/explore?mode=relate&${CASE_PARAM}=${encodeCase(FULL)}`);
    expect(caseAddress('#/explore', 'ai', { v: 1, d: 'demo' })).toBe(`#/explore?${CASE_PARAM}=${encodeCase({ v: 1, d: 'demo' })}`);
  });
  it('drops a question handed over and an older case, and keeps the dataset key', () => {
    const a = caseAddress('#/explore?ask=who+owns+it&case=OLD&data=demo&mode=ai', 'relate', { v: 1, d: 'demo' });
    expect(a).toBe(`#/explore?mode=relate&data=demo&${CASE_PARAM}=${encodeCase({ v: 1, d: 'demo' })}`);
  });
  it('reads the case from an address, and says null when there is none or it is empty', () => {
    expect(readCaseParam(caseAddress('#/explore', 'ai', FULL))).toBe(encodeCase(FULL));
    expect(readCaseParam('#/explore?mode=relate')).toBeNull();
    expect(readCaseParam('#/explore?case=')).toBeNull();
    expect(readCaseParam('#/insights?case=abc')).toBeNull(); // only Explore carries a case
    expect(readCaseParam('')).toBeNull();
  });
  it('drops the case key and nothing else', () => {
    expect(dropCaseParam('#/explore?mode=relate&case=abc')).toBe('#/explore?mode=relate');
    expect(dropCaseParam('#/explore?case=abc')).toBe('#/explore');
    expect(dropCaseParam('#/explore?mode=relate')).toBe('#/explore?mode=relate');
  });
  it('the current dataset follows the address rule of data/datasets.ts (this build carries the demo world only)', () => {
    expect(currentDataset('#/explore')).toBe('demo');
    expect(currentDataset('#/explore?data=other')).toBe('demo');
  });
});

describe('the Trace report subject in a case (t, TRACE-LIFE-948 fix f, owner #950)', () => {
  it('keeps an example the report offers by its name, or a company by its id, and opens it as that subject', () => {
    for (const t of ['person', 'holding', 'c:ZZ035002']) {
      const c: SavedCase = { v: 1, d: 'demo', t, w: { s: '1k' } };
      expect(decodeCase(encodeCase(c))).toEqual({ ok: true, value: c });
    }
    expect(caseSubject('p:W0001')).toBe('person'); // the Person example is saved by its name: no person id goes into a case
    expect(caseSubject('c:ZZ035002')).toBe('company');
    expect(caseSubject('c:ZZ030010')).toBe('c:ZZ030010');
    expect(caseSubject('p:W0042')).toBeNull(); // any other person is not kept
    expect(caseSubject(null)).toBeNull();
    expect(subjectOfT('person')).toBe('p:W0001');
    expect(subjectOfT('c:ZZ030010')).toBe('c:ZZ030010');
  });
  it('a person id or an unknown name is not a case', () => {
    expect(decodeCase(b64({ v: 1, d: 'demo', t: 'p:W0001' }))).toEqual({ ok: false });
    expect(decodeCase(b64({ v: 1, d: 'demo', t: 'nobody' }))).toEqual({ ok: false });
  });
});

