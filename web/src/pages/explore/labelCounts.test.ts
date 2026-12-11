// 16d: the per-label count chips on Explore. The figures are Relate's rows of the fixed helper counts_nodes, added up by label here; nothing is typed.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import uiText from '../../../../contracts/ui_text.json';
import { HELPER_TEXTS } from '../../core/relate/exec';
import { COUNT_LABELS, COUNTS_HELPER, COUNTS_NAME, chipsFromRows } from './labelCounts';

const ROWS = [{ l: ['Company', 'Named'], k: 5000 }, { l: ['Entity', 'Named'], k: 600 }, { l: ['Person'], k: 4000 }];

describe('chipsFromRows: Relate\'s label rows become one chip per label the page has a word for', () => {
  it('Company, Person, Entity, in that order, each with the count Relate gave and the page\'s own word', () => {
    expect(chipsFromRows(ROWS)).toEqual([
      { label: 'Company', word: 'Companies', count: 5000 },
      { label: 'Person', word: 'People', count: 4000 },
      { label: 'Entity', word: 'Entities', count: 600 },
    ]);
  });

  it('a label on two rows is added up; Named, Meta and labels the page has no word for make no chip', () => {
    const rows = [{ l: ['Company', 'Named'], k: 2 }, { l: ['Company'], k: 3 }, { l: ['Meta'], k: 1 }, { l: ['Place'], k: 9 }, { l: ['Named'], k: 7 }];
    expect(chipsFromRows(rows)).toEqual([{ label: 'Company', word: 'Companies', count: 5 }]);
  });

  it('a label the database does not hold makes no chip (no zero is drawn); no rows make no chips', () => {
    expect(chipsFromRows([{ l: ['Person'], k: 4 }]).map((c) => c.label)).toEqual(['Person']);
    expect(chipsFromRows([])).toEqual([]);
  });

  it('rows that are not what Relate sends (no list, a count that is not a whole number) are left out, never turned into a figure', () => {
    const bad = [{ l: 'Company', k: 5 }, { l: ['Person'], k: 'x' }, { l: ['Entity'], k: -1 }, { l: ['Company'], k: 1.5 }, { l: null, k: 3 }] as never;
    expect(chipsFromRows(bad)).toEqual([]);
  });
});

describe('the words and the text', () => {
  it('the words are the ones the page already uses (ui_text agent.whole), not new ones', () => {
    const w = uiText.agent.whole;
    expect(COUNT_LABELS.map((c) => c.word)).toEqual([w.fact.companies, w.fact.people, w.col.entities]);
  });

  it('the row\'s name is plain English: one short sentence, no em dash, no typed figure', () => {
    expect(COUNTS_NAME).toMatch(/^[A-Z][^.]*$/);
    expect(COUNTS_NAME.split(/\s+/).length).toBeLessThanOrEqual(12);
    expect(COUNTS_NAME).not.toMatch(/[—–]|\d/);
  });

  it('the row\'s name says the demo data (nothing else can be loaded yet), the same as the changelog line', () => {
    expect(COUNTS_NAME).toBe('What the demo data holds, by kind');
  });

  it('the helper is the one fixed text counts_nodes (Meta left out), added nowhere else', () => {
    expect(COUNTS_HELPER).toBe('counts_nodes');
    expect(HELPER_TEXTS.counts_nodes).toBe('MATCH (n) WHERE NOT n:Meta RETURN labels(n) AS l, count(*) AS k');
    const src = readFileSync(join(__dirname, 'labelCounts.ts'), 'utf-8');
    expect(src).not.toMatch(/MATCH\s*\(/);
  });
});
