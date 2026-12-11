import { describe, expect, it } from 'vitest';
import raw from '../../../contracts/relate_templates.json';
import hardJson from '../../../contracts/golden/templates/hard.json';
import { ContractError } from '../contracts/ui';
import { TEMPLATES, parseTemplates, renderCypher, resolveValues, sentenceText, templateById } from './templates';

const clone = () => structuredClone(raw) as any;

describe('contracts/relate_templates.json (ubograph-templates/1)', () => {
  it('holds the five templates, in the order of the contract', () => {
    expect(TEMPLATES.items.map((t) => t.id)).toEqual(['owners', 'path', 'loops', 'outside', 'group']);
    expect(TEMPLATES.items.map((t) => t.tool)).toEqual(['owners_of', 'path_between', 'cycles_of', 'outside_uk', 'group_of']);
  });

  it('parses the shipped file, and refuses a wrong format', () => {
    expect(parseTemplates(raw).items).toHaveLength(5);
    const bad = clone();
    bad.format = 'ubograph-templates/2';
    expect(() => parseTemplates(bad)).toThrow(ContractError);
  });

  it('names the path of the first problem: a sentence field that is not a field, an arg that points nowhere, an unknown token', () => {
    let b = clone();
    b.items[0].sentence.push({ field: 'nope' });
    expect(() => parseTemplates(b)).toThrow(/items\[0\]\.sentence/);
    b = clone();
    b.items[1].args.a = '$zzz';
    expect(() => parseTemplates(b)).toThrow(/items\[1\]\.args/);
    b = clone();
    b.items[0].cypher.text += ' $$nothing$$';
    expect(() => parseTemplates(b)).toThrow(/items\[0\]\.cypher/);
    b = clone();
    b.items[2].fields[0].type = 'text';
    expect(() => parseTemplates(b)).toThrow(ContractError);
    b = clone();
    b.items[4].cypher.params.extra = '$company';
    b.items[4].cypher.text = b.items[4].cypher.text.replace('$limit', '$limit + 0');
    expect(() => parseTemplates(b)).toThrow(/params/);
  });

  it('every `$param` in a shown query is supplied and no param is unused', () => {
    for (const t of TEMPLATES.items) {
      const used = new Set([...t.cypher.text.matchAll(/(?<!\$)\$([A-Za-z_]\w*)/g)].map((m) => m[1]));
      expect(used, t.id).toEqual(new Set(Object.keys(t.cypher.params)));
    }
  });
});

describe('resolving what the visitor filled in', () => {
  const owners = templateById('owners')!;
  it('takes the default for an int left out, and builds the tool args', () => {
    const r = resolveValues(owners, { company: 'c:ZZ000501' });
    expect(r).toEqual({ ok: true, values: { company: 'c:ZZ000501', n: 8 }, toolArgs: { id: 'c:ZZ000501', max_depth: 8 } });
  });
  it('refuses a missing company, a malformed id and an out-of-range layer count, naming the field', () => {
    expect(resolveValues(owners, {})).toMatchObject({ ok: false, code: 'bad_args', field: 'company' });
    expect(resolveValues(owners, { company: 'p:P501' })).toMatchObject({ ok: false, field: 'company' });
    expect(resolveValues(owners, { company: 'c:ZZ000501', n: 9 })).toMatchObject({ ok: false, field: 'n' });
    expect(resolveValues(owners, { company: 'c:ZZ000501', n: 0 })).toMatchObject({ ok: false, field: 'n' });
    expect(resolveValues(owners, { company: 'c:ZZ000501', n: 2.5 })).toMatchObject({ ok: false, field: 'n' });
    expect(resolveValues(owners, { company: 'c:ZZ000501', n: '3' })).toMatchObject({ ok: false, field: 'n' });
  });
  it('a path needs two different companies', () => {
    const path = templateById('path')!;
    expect(resolveValues(path, { a: 'c:ZZ000501', b: 'c:ZZ000501' })).toMatchObject({ ok: false, code: 'same_company' });
    expect(resolveValues(path, { a: 'c:ZZ000501', b: 'c:ZZ000503' })).toMatchObject({ ok: true, toolArgs: { a: 'c:ZZ000501', b: 'c:ZZ000503', max_depth: 8 } });
  });
  it('writes the layer count into the shown query as a literal, and params as values', () => {
    const q = renderCypher(owners, { company: 'c:ZZ000501', n: 3 });
    expect(q.text).toContain('*1..3]');
    expect(q.text).toContain('length(p) = 3');
    expect(q.text).not.toContain('$$');
    expect(q.params).toEqual({ id: 'c:ZZ000501' });
    expect(renderCypher(templateById('group')!, { company: 'c:ZZ000501' }).params).toEqual({ id: 'c:ZZ000501', limit: 200 });
  });
  it('reads the sentence with the names filled in', () => {
    expect(sentenceText(owners, { company: 'Brindle Mill Foods Ltd', n: 8 })).toBe('Who controls Brindle Mill Foods Ltd, up to 8 layers?');
  });
});

describe('renderCypher', () => {
  it('refuses a depth outside the field range, with or without validation first', () => {
    const t = templateById('owners')!;
    for (const n of [0, 9, -1, 100]) expect(() => renderCypher(t, { company: 'c:ZZ000501', n }), String(n)).toThrow(ContractError);
    for (const n of [1, 8]) expect(() => renderCypher(t, { company: 'c:ZZ000501', n })).not.toThrow();
    for (const n of [1.5, NaN, Infinity, '3' as unknown as number]) expect(() => renderCypher(t, { company: 'c:ZZ000501', n })).toThrow(ContractError);
  });

  it('writes the same text the Relate pytest runs: hard.json holds the text of each template, read from the same contract file', () => {
    const want = (hardJson as unknown as { rendered: Record<string, string> }).rendered;
    for (const [k, text] of Object.entries(want)) {
      const [id, n] = k.split(':');
      const t = templateById(id!)!;
      expect(renderCypher(t, { company: 'c:ZZ000501', a: 'c:ZZ000501', b: 'c:ZZ000502', ...(n ? { n: Number(n) } : {}) }).text, k).toBe(text);
    }
  });
});
