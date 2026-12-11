// OWNER-1041 lane C: the two model spec blocks `facts` and `compare`, and the cap on how big a spec may be (12 gallery specs, gallerySpecs.testutil.ts).
import { describe, expect, it } from 'vitest';
import { ALLOWANCE } from './contract';
import { ContractError } from '../contracts/common';
import { parseViewSpec } from '../genui/spec';
import { GALLERY_SPECS } from './gallerySpecs.testutil';

const lead = '"lead":{"t":"x","s":[]}';
const spec = (blocks: string): string => `{"v":1,${lead},"blocks":[${blocks}]}`;

describe('spec: facts and compare blocks', () => {
  it('a facts block names one result', () => {
    expect(parseViewSpec(spec('{"k":"facts","r":"r2"}')).blocks).toEqual([{ k: 'facts', r: 'r2' }]);
  });
  it('a facts block takes no other key and a result reference, not a cell', () => {
    expect(() => parseViewSpec(spec('{"k":"facts","r":"r2","top":3}'))).toThrow(ContractError);
    expect(() => parseViewSpec(spec('{"k":"facts","r":"r2.1.name"}'))).toThrow(ContractError);
    expect(() => parseViewSpec(spec('{"k":"facts"}'))).toThrow(ContractError);
  });
  it('a compare block names two results, a and b', () => {
    expect(parseViewSpec(spec('{"k":"compare","a":"r3","b":"r4"}')).blocks).toEqual([{ k: 'compare', a: 'r3', b: 'r4' }]);
  });
  it('a compare block needs both and takes nothing else', () => {
    expect(() => parseViewSpec(spec('{"k":"compare","a":"r3"}'))).toThrow(ContractError);
    expect(() => parseViewSpec(spec('{"k":"compare","a":"r3","b":"r4","r":"r1"}'))).toThrow(ContractError);
    expect(() => parseViewSpec(spec('{"k":"compare","a":"r3.total","b":"r4"}'))).toThrow(ContractError);
  });
});

// OWNER-1039 ADD2 chart (design OWNER-1041 sec 7.3): `bars` names one result, and may say how many bars and counts or shares. No title, label or colour field exists.
describe('spec: the bars block', () => {
  it('names one result; top and as are optional', () => {
    expect(parseViewSpec(spec('{"k":"bars","r":"r1"}')).blocks).toEqual([{ k: 'bars', r: 'r1' }]);
    expect(parseViewSpec(spec('{"k":"bars","r":"r2","top":5,"as":"share"}')).blocks).toEqual([{ k: 'bars', r: 'r2', top: 5, as: 'share' }]);
    expect(parseViewSpec(spec('{"k":"bars","r":"r2","as":"count"}')).blocks).toEqual([{ k: 'bars', r: 'r2', as: 'count' }]);
  });
  it('needs a result reference, not a cell, and takes no key outside k, r, top, as (no title, label or colour)', () => {
    expect(() => parseViewSpec(spec('{"k":"bars"}'))).toThrow(ContractError);
    expect(() => parseViewSpec(spec('{"k":"bars","r":"r1.1.group"}'))).toThrow(ContractError);
    for (const extra of ['"title":"x"', '"label":"x"', '"color":"red"', '"cols":["a"]']) expect(() => parseViewSpec(spec(`{"k":"bars","r":"r1",${extra}}`)), extra).toThrow(ContractError);
  });
  it('top is 3 to 12 and as is count or share', () => {
    for (const top of [2, 13, 0, -1, 4.5, '5']) expect(() => parseViewSpec(spec(`{"k":"bars","r":"r1","top":${JSON.stringify(top)}}`)), String(top)).toThrow(ContractError);
    for (const top of [3, 12]) expect(parseViewSpec(spec(`{"k":"bars","r":"r1","top":${top}}`)).blocks).toEqual([{ k: 'bars', r: 'r1', top }]);
    for (const as of ['percent', 'pct', 'Share', 1]) expect(() => parseViewSpec(spec(`{"k":"bars","r":"r1","as":${JSON.stringify(as)}}`)), String(as)).toThrow(ContractError);
  });
});

describe('spec size: the 14 gallery specs stay small', () => {
  it('there are 14: the 12 cards and the two charts', () => { expect(GALLERY_SPECS).toHaveLength(14); });
  it('each is at most 1,000 characters and 4 blocks, and parses', () => {
    for (const s of GALLERY_SPECS) {
      expect(s.length, s).toBeLessThanOrEqual(1000);
      expect((parseViewSpec(s).blocks ?? []).length).toBeLessThanOrEqual(4);
    }
  });
  it('even if every character cost a token, none stops a turn at max_tokens (768; 512 stopped two recorded present turns)', () => {
    expect(ALLOWANCE.max_tokens).toBe(768);
    for (const s of GALLERY_SPECS) expect(JSON.stringify(s).length, s).toBeLessThan(ALLOWANCE.max_tokens);
  });
});
