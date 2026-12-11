import { describe, expect, it } from 'vitest';
import graph from '../fixtures/graph.json';
import type { GraphData } from '../backend/types';
import { chip } from '../graph/testing/builders';
import { searchCompanies } from './search';

const data = graph as unknown as GraphData;

describe('company search over the page graph', () => {
  it('finds a company by name, by part of a name and by number, ignoring case and accents', () => {
    expect(searchCompanies(data, 'brindle').map((h) => h.id)).toEqual(['c:ZZ000501']);
    expect(searchCompanies(data, 'MILL foods').map((h) => h.id)).toEqual(['c:ZZ000501']);
    expect(searchCompanies(data, 'zz000503').map((h) => h.id)).toEqual(['c:ZZ000503']);
    expect(searchCompanies({ ...data, nodes: [...data.nodes, { ...chip('c:X1', 'Café Noël Ltd'), sub: 'X1' }] }, 'cafe noel').map((h) => h.id)).toEqual(['c:X1']);
  });

  it('a hit is {id, label: Company, text, sub}', () => {
    expect(searchCompanies(data, 'hollow')[0]).toEqual({ id: 'c:ZZ000502', label: 'Company', text: 'Hollow Oak Group Ltd', sub: 'ZZ000502' });
  });

  it('never returns a Person or an Entity, by name, by id or by number', () => {
    for (const q of ['Jane', 'Omar', 'Lena', 'P501', 'p:P501', 'Tamarisk', 'E501', 'e:E501', 'Holdings', 'Jersey', 'Entity']) {
      expect(searchCompanies(data, q), q).toEqual([]);
    }
    for (const q of ['a', 'o', 'e', ' ', 'ltd', 'wharf', 'z']) for (const h of searchCompanies(data, q)) expect(h.label).toBe('Company');
  });

  it('ranks an exact number, then a name that starts with the text, then a word that does, then any match; ties by name', () => {
    const d = { ...data, nodes: [chip('c:1', 'Oak Ltd'), chip('c:2', 'Big Oak Ltd'), chip('c:3', 'Soaked Ltd'), chip('c:4', 'Oakwood Ltd')] } as unknown as GraphData;
    expect(searchCompanies(d, 'oak').map((h) => h.id)).toEqual(['c:1', 'c:4', 'c:2', 'c:3']);
  });

  it('returns at most k hits, 8 by default, and nothing for an empty or blank query', () => {
    const many = { ...data, nodes: Array.from({ length: 20 }, (_, i) => chip(`c:N${i}`, `Wharf ${String(i).padStart(2, '0')} Ltd`)) } as unknown as GraphData;
    expect(searchCompanies(many, 'wharf')).toHaveLength(8);
    expect(searchCompanies(many, 'wharf', 3)).toHaveLength(3);
    expect(searchCompanies(data, '')).toEqual([]);
    expect(searchCompanies(data, '   ')).toEqual([]);
  });
});
