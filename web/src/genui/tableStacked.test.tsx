import { renderToString } from 'preact-render-to-string';
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseUiPayload, type Table } from '../contracts/ui';
import { exampleFiles, WEB } from '../testing/contracts';
import { TableView } from './table';

// RV19: one table markup serves two forms (a table in a wide panel, stacked rows in a narrow one). This file checks the markup that both forms
// share: roles a screen reader follows in either form, the three-line pieces of a ranked row, and no content twice. The layout itself is
// measured in a real browser in tableLayout.browser.test.ts.
const payload = parseUiPayload(exampleFiles('ui').find((f) => f.name === 'table.json')!.data);
const tables = payload.components.filter((c): c is Table => c.kind === 'table');
const ranked = tables.find((t) => t.variant === 'ranked')!;
const fixture = parseUiPayload((JSON.parse(readFileSync(join(WEB, 'src', 'fixtures', 'agent_run.json'), 'utf-8')) as { ui: unknown }).ui);
const rankedFixture = fixture.components.find((c): c is Table => c.kind === 'table' && c.variant === 'ranked')!;
const html = (t: Table) => renderToString(<TableView c={t} index={0} />);
const textOf = (s: string) => s.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&');

describe('table markup: roles stay explicit so stacked rows keep their table meaning', () => {
  it('every variant names table, rowgroup, row, columnheader and cell', () => {
    for (const t of tables) {
      const h = html(t);
      expect(h, t.variant).toMatch(/<table[^>]* role="table"/);
      expect(h, t.variant).toMatch(/<thead[^>]* role="rowgroup"/);
      expect(h, t.variant).toMatch(/<tbody[^>]* role="rowgroup"/);
      expect((h.match(/<tr[^>]* role="row"/g) ?? []).length, t.variant).toBe(t.rows.length + 1);
      expect((h.match(/<th[^>]* role="columnheader"/g) ?? []).length, t.variant).toBe(t.columns.length);
      expect((h.match(/<td[^>]* role="cell"/g) ?? []).length, t.variant).toBe(t.rows.length * t.columns.length);
    }
  });
});

describe('ranked rows: the pieces of the three stacked lines', () => {
  it('a person "Name of Company" is split into the name and the "of company" line, the text unchanged', () => {
    const h = html(rankedFixture);
    expect(h).toContain('<span class="gu-cell-first">Jane D.</span><span class="gu-cell-of"> of Hollow Oak Group Ltd</span>');
    expect(textOf(h)).toContain('Jane D. of Hollow Oak Group Ltd');
    expect(h).toContain('British, lives in Jersey');
  });

  it('a company name (even one with "of" in it) is never split', () => {
    const h = html(tables.find((t) => t.variant === 'list')!);
    expect(h).not.toContain('gu-cell-of');
    expect(h).toContain('<span class="gu-cell-name"><span class="gu-cell-first">Brindle Mill Foods Ltd</span></span>');
  });

  it('a company with "of" in its name is never split (only a person label is)', () => {
    const t = tables.find((x) => x.variant === 'list')!;
    const row = t.rows[0]!;
    const chip = row.cells['name'] as { text: string };
    const bank: Table = { ...t, rows: [{ ...row, cells: { ...row.cells, name: { ...chip, text: 'Bank of Scotland Ltd' } as never } }] };
    expect(html(bank)).toContain('<span class="gu-cell-first">Bank of Scotland Ltd</span></span>');
    expect(html(bank)).not.toContain('gu-cell-of');
  });

  it('a cell after the name carries its column label for the stacked form, hidden from a screen reader (the column header says it once)', () => {
    const h = html(rankedFixture);
    expect(h).toContain('<span class="gu-cell-label" aria-hidden="true">Companies controlled</span>');
    // the rank, the name and the stake bar (its text says what it is) carry no label
    for (const none of ['Rank', 'Who', 'Own stake']) expect(h).not.toContain(`aria-hidden="true">${none}</span>`);
  });

  it('each name and each stake text appears once in the row (nothing is drawn twice for the two forms)', () => {
    const h = textOf(html(rankedFixture));
    for (const needle of ['Jane D.', 'Omar K.', '75 percent or more', 'more than 25 up to 50 percent', 'British, lives in Jersey']) {
      expect(h.split(needle).length - 1, needle).toBe(1);
    }
  });

  it('the stack marks its three lines: a lead cell, the cells that follow, and the rank', () => {
    const h = html(rankedFixture);
    expect((h.match(/gu-td-rank/g) ?? []).length).toBe(rankedFixture.rows.length);
    expect((h.match(/data-lead="true"/g) ?? []).length).toBe(rankedFixture.rows.length);
  });
});
