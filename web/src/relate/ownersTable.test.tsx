// AI-T2d (Orbit rulings S1 and S2 on the AI-T2 review). The Without AI owners table:
// S1: a per-link band never sits next to a bar that shows a different number. The stake says what each link holds, in words only
//     ("Each link: 75 percent or more, or significant influence"). The bar has its own column, labelled "Worked out through the chain",
//     and its words are its own range. A chain with a link filed with influence only (no share) draws no bar: "Influence, no share filed".
// S2: the table shows the value it is ranked by. The rows are in the order of the worked-out range (graph/logic.ts traceChains: low edge,
//     then high edge, highest first), the payload's sort names that column, and its header is the bar's label.
// AI-T2f (Orbit ruling [3]): a one-link "more than 25 up to 50 percent; right to appoint directors" row read 25 to 50 in words beside
//     a 50 to 100 bar. Both numbers stay; the words change: the row reads "25-50% of shares, plus the right to appoint most directors" and
//     a bar whose majority comes from a board right says "majority control through board rights" (Sch 1A para 18(3)(b)).
// AI-T2g (Orbit (5)): the same for every band filed with the right. A one-link "more than 50 and under 75 percent; right to appoint
//     directors" row reads "50-75% of shares, plus the right to appoint most directors", and a majority bar whose shares make the majority
//     on a chain that also holds a board right says "majority control through shares and board rights". No majority bar beside a band with
//     a right is left unlabelled.
// AI-T2h (Orbit (c)): no "majority control" in the shown words: beside 25 to 50 percent of shares it reads as a share majority. Both
//     labels become the register's conditions in words, "control through shares and the right to appoint most directors (<range>)".
// The oracle is the graph file and the walker (ownersWalk), not the page engine's own cells.
import { renderToString } from 'preact-render-to-string';
import { describe, expect, it } from 'vitest';
import demoGraph from '../../public/data/demo/graph.json';
import uiText from '../../../contracts/ui_text.json';
import type { GraphData } from '../backend/types';
import type { BandValue, Table } from '../contracts/ui';
import { TableView } from '../genui/table';
import { rangeText } from '../graph/bands.mjs';
import { indexGraph } from '../graph/logic';
import { createPageEngine } from './pageEngine';
import { MAX_DEPTH, ownersWalk } from './walk';

const DEMO = demoGraph as unknown as GraphData;
const EDGE = new Map(DEMO.edges.map((e) => [e.id, e]));
const INDEX = indexGraph(DEMO);
const COMPANIES = DEMO.nodes.filter((n) => n.label === 'Company').map((n) => n.id);
const W = (uiText as unknown as { bands: Record<string, string> }).bands;
const R = (uiText as unknown as { relate: { result: { col: Record<string, string>; no_share: string } } }).relate.result;
const SHARES = new Set([W['75_100'], W['50_75'], W['25_50'], W.more_than_25]);
const isBand = (c: unknown): c is BandValue => typeof c === 'object' && c !== null && 'lo' in c && 'hi' in c;
const hasShare = (edge: string) => SHARES.has((EDGE.get(edge)!.text ?? '').split('; ')[0]);
const RIGHT = W.appoints_directors!;
const BOARD_LINK = `${W['25_50']}; ${RIGHT}`;
/** A link whose majority comes from the board right alone: a share band of at most 50 percent, filed with the right to appoint directors. */
const rightLifts = (edge: string) => {
  const parts = (EDGE.get(edge)!.text ?? '').split('; ');
  return parts.includes(RIGHT) && (parts[0] === W['25_50'] || parts[0] === W.more_than_25);
};
/** A link filed with the right to appoint directors, on any share band. */
const hasRight = (edge: string) => (EDGE.get(edge)!.text ?? '').split('; ').includes(RIGHT);
/** A row whose bar is a majority only through a board right: its worked-out low edge is over 50 percent and a link's shares alone are not. */
const boardBar = (item: { eff: [number, number] | null; edges: string[] }) => item.eff![0] >= 5001 && item.edges.some(rightLifts);
/** A row whose bar is a majority by shares on a chain that also holds a board right (AI-T2g, Orbit (5)). */
const sharesBoardBar = (item: { eff: [number, number] | null; edges: string[] }) => item.eff![0] >= 5001 && !boardBar(item) && item.edges.some(hasRight);
/** The register's conditions in words, the label of a majority bar on a chain with a board right (AI-T2h, Orbit (c)). */
const CONTROL_WORDS = 'control through shares and the right to appoint most directors';
/** The words of a bar: its own range, labelled with the register's conditions when a board right is on the chain and the bar is a majority. */
const barWords = (item: { eff: [number, number] | null; edges: string[] }) => {
  const range = rangeText(item.eff![0], item.eff![1], W);
  return boardBar(item) || sharesBoardBar(item) ? `${CONTROL_WORDS} (${range})` : range;
};
/** The words of a one-link row filed "<share band>; right to appoint directors", by its share band (ruling [3] and Orbit (5)). */
const BOARD_ROW: Record<string, string> = {
  [W['25_50']!]: '25-50% of shares, plus the right to appoint most directors',
  [W['50_75']!]: '50-75% of shares, plus the right to appoint most directors',
  [W['75_100']!]: '75% or more of shares, plus the right to appoint most directors',
  [W.more_than_25!]: 'more than 25% of shares, plus the right to appoint most directors',
};
const BOARD_LINK_50_75 = `${W['50_75']}; ${RIGHT}`;

/** Every demo company with an owner, with its Without AI owners table and the walk behind it. Built once. */
const TABLES = (async () => {
  const engine = createPageEngine(DEMO);
  const out: { id: string; table: Table; walk: ReturnType<typeof ownersWalk> }[] = [];
  for (const id of COMPANIES) {
    const walk = ownersWalk(INDEX, id, MAX_DEPTH);
    if (walk.items.length === 0) continue;
    const page = await engine.run('owners', { company: id, n: MAX_DEPTH });
    out.push({ id, walk, table: page.ui.components.find((c) => c.kind === 'table') as Table });
  }
  return out;
})();

describe('S1: no row shows band words that disagree with its bar (AI-T2d)', () => {
  it('the stake is words only; the one bar is the worked-out range, its words its own range; a no-share chain draws no bar', async () => {
    const tables = await TABLES;
    expect(tables.length).toBeGreaterThan(430);  // OWNER-998B: the 800-node cut (was 1000)
    let bars = 0;
    let noShare = 0;
    let longer = 0;
    for (const { id, table, walk } of tables) {
      expect(table.columns.map((c) => [c.key, c.type]), id).toEqual([['rank', 'rank'], ['who', 'node'], ['stake', 'text'], ['through', 'band'], ['test', 'text'], ['layers', 'int']]);
      table.rows.forEach((row, k) => {
        const item = walk.items[k]!;
        const where = `${id} row ${k}`;
        // every band cell in the row: its words are its own bar's range (AI-T2f: with the board-rights label when the right makes it a majority)
        for (const [key, cell] of Object.entries(row.cells)) {
          if (isBand(cell)) expect([key, cell.text], where).toEqual(['through', barWords(item)]);
          if (isBand(cell)) expect(cell.text, where).toContain(rangeText(cell.lo, cell.hi, W));
        }
        expect(typeof row.cells.stake, where).toBe('string');
        if (item.layers > 1) {
          longer++;
          expect(row.cells.stake as string, where).toMatch(/^Each link: /);
        }
        if (item.edges.every(hasShare)) {
          bars++;
          expect(row.cells.through, where).toEqual({ lo: item.eff![0], hi: item.eff![1], text: barWords(item) });
        } else {
          noShare++;
          expect(row.cells.through, where).toBe(R.no_share);
        }
      });
    }
    expect(bars).toBeGreaterThan(410);  // OWNER-998B: the 800-node cut (was 3000)
    expect(noShare).toBeGreaterThan(26);  // OWNER-998B: the 800-node cut (was 100)
    expect(longer).toBeGreaterThan(110);  // OWNER-998B: the 800-node cut (was 500)
  });

  it('the words: "Each link: X, or Y" (S1), and the bar label and no-share line as ruled', () => {
    expect(R.col.through).toBe('Worked out through the chain');
    expect(R.no_share).toBe('Influence, no share in this data');
    expect(W.every_link!.replace('{band}', 'X')).toBe('Each link: X');
    expect(W.either!.replace('{a}', '75 percent or more').replace('{b}', 'significant influence')).toBe('75 percent or more, or significant influence');
  });
});

describe('S2: the table shows the value it is ranked by, and its header matches the sort (AI-T2d)', () => {
  it('the payload sort is the worked-out column, highest first, and its header is the bar label', async () => {
    for (const { id, table } of await TABLES) {
      expect(table.sort, id).toEqual({ key: 'through', order: 'desc' });
      expect(table.columns.find((c) => c.key === table.sort.key)!.label, id).toBe(R.col.through);
    }
  });

  it('the rows are in the order of the value they show: each shown range is no higher than the one above; a no-share row sits only where the range is 0', async () => {
    let checked = 0;
    for (const { id, table, walk } of await TABLES) {
      let prev: [number, number] | null = null;
      let sawNoShare = false;
      table.rows.forEach((row, k) => {
        const cell = row.cells.through;
        // the hidden order is the walk's: low edge, then high edge, highest first
        if (k > 0) {
          const [a, b] = [walk.items[k - 1]!.eff!, walk.items[k]!.eff!];
          expect(a[0] > b[0] || (a[0] === b[0] && a[1] >= b[1]), `${id} row ${k} walk order`).toBe(true);
        }
        if (!isBand(cell)) {
          sawNoShare = true;
          expect(walk.items[k]!.eff![0], `${id} row ${k}: a no-share chain works out to a low edge of 0`).toBe(0);
          return;
        }
        if (sawNoShare) expect(cell.lo, `${id} row ${k} after a no-share row`).toBe(0);
        if (prev) expect(prev[0] > cell.lo || (prev[0] === cell.lo && prev[1] >= cell.hi), `${id} row ${k}`).toBe(true);
        prev = [cell.lo, cell.hi];
        checked++;
      });
    }
    expect(checked).toBeGreaterThan(410);  // OWNER-998B: the 800-node cut (was 3000)
  });

  it('drawn: the header says "Worked out through the chain" and is marked as the sorted column; the stake cell draws no bar', async () => {
    const amara = (await TABLES).find(({ table }) => table.rows.some((r) => (r.cells.layers as number) > 3 && isBand(r.cells.through)))!;
    const h = renderToString(<TableView c={amara.table} index={0} />);
    expect(h).toMatch(/<th[^>]*data-col="through"[^>]*aria-sort="descending"[^>]*>|<th[^>]*aria-sort="descending"[^>]*data-col="through"/);
    expect(h).toContain(`<span class="gu-th-label">${R.col.through}</span>`);
    for (const td of h.match(/<td[^>]*data-col="stake"[^>]*>.*?<\/td>/g) ?? []) expect(td).not.toContain('gu-range');
    // the stacked form names the bar too: its cell carries the column label
    expect(h).toContain(`<span class="gu-cell-label" aria-hidden="true">${R.col.through}</span>`);
  });
});

describe('AI-T2f [3]: a board right never leaves 25 to 50 percent unlabelled beside a majority bar (Orbit, Sch 1A para 18(3)(b))', () => {
  it('the words, as ruled', () => {
    expect(W.board_row).toBe('25-50% of shares, plus the right to appoint most directors');
    // AI-T2h (Orbit (c)): one label, the register's conditions in words, for a majority bar on a chain with a board right
    expect(W.board_control!.replace('{range}', 'X')).toBe('control through shares and the right to appoint most directors (X)');
    expect(W.board_majority).toBeUndefined();
    expect(W.board_shares_majority).toBeUndefined();
    for (const [k, v] of Object.entries(W)) expect(v, k).not.toMatch(/majority control/i);
    // AI-T2g (Orbit (5)): every share band filed with the right, and the label of a share majority on a chain with a board right
    expect(W.board_row_50_75).toBe('50-75% of shares, plus the right to appoint most directors');
    expect(W.board_row_75_100).toBe('75% or more of shares, plus the right to appoint most directors');
    expect(W.board_row_more_than_25).toBe('more than 25% of shares, plus the right to appoint most directors');
  });

  it('every one-link "50 to 75 percent; right to appoint directors" row reads the band in words beside its labelled 50 to 100 bar (Orbit (5))', async () => {
    let seen = 0;
    for (const { id, table, walk } of await TABLES) {
      table.rows.forEach((row, k) => {
        const item = walk.items[k]!;
        if (item.layers !== 1 || EDGE.get(item.edges[0]!)!.text !== BOARD_LINK_50_75) return;
        seen++;
        expect(row.cells.stake, `${id} row ${k}`).toBe('50-75% of shares, plus the right to appoint most directors');
        expect(row.cells.through, `${id} row ${k}`).toEqual({ lo: 5001, hi: 10000, text: 'control through shares and the right to appoint most directors (between 50 and 100 percent)' });
      });
    }
    expect(seen).toBe(18);  // OWNER-998B: the 800-node cut (was 127)
  });

  it('every one-link "25 to 50 percent; right to appoint directors" row reads the ruled words beside its labelled 50 to 100 bar, both numbers kept', async () => {
    let seen = 0;
    for (const { id, table, walk } of await TABLES) {
      table.rows.forEach((row, k) => {
        const item = walk.items[k]!;
        if (item.layers !== 1 || EDGE.get(item.edges[0]!)!.text !== BOARD_LINK) return;
        seen++;
        expect(row.cells.stake, `${id} row ${k}`).toBe('25-50% of shares, plus the right to appoint most directors');
        expect(row.cells.through, `${id} row ${k}`).toEqual({ lo: 5001, hi: 10000, text: 'control through shares and the right to appoint most directors (between 50 and 100 percent)' });
      });
    }
    expect(seen).toBe(16);  // OWNER-998B: the 800-node cut (was 110)
  });

  it('no row anywhere: a majority bar on a chain with a board right without its label, or a one-link band with a right not in words (every band, AI-T2g)', async () => {
    let labelled = 0;
    let longer = 0;
    let sharesLabelled = 0;
    let sharesLonger = 0;
    let shareMajority = 0;
    let underHalfWithRight = 0;
    let oneLinkRight = 0;
    for (const { id, table, walk } of await TABLES) {
      table.rows.forEach((row, k) => {
        const item = walk.items[k]!;
        const filed = EDGE.get(item.edges[0]!)!.text ?? '';
        const [share, ...rest] = filed.split('; ');
        if (item.layers === 1 && rest.length === 1 && rest[0] === RIGHT && share! in BOARD_ROW) {
          oneLinkRight++;
          expect(row.cells.stake, `${id} row ${k}: "${filed}" in words`).toBe(BOARD_ROW[share!]);
        }
        const cell = row.cells.through;
        if (!isBand(cell)) return;
        const where = `${id} row ${k}: "${String(row.cells.stake)}" beside "${cell.text}"`;
        const right = item.edges.some(hasRight);
        // AI-T2h: one label for both bases; boardBar and sharesBoardBar still count the two kinds of row apart
        const said = cell.text.includes(CONTROL_WORDS);
        const label = said && boardBar(item);
        const sharesLabel = said && sharesBoardBar(item);
        expect(cell.text, where).not.toMatch(/majority control/i);
        if (cell.lo >= 5001 && /25/.test(String(row.cells.stake))) expect(said, where).toBe(true);
        if (cell.lo >= 5001 && right) expect(said, `${where}: a majority bar on a chain with a board right is labelled`).toBe(true);
        if (!right || cell.lo < 5001) expect(said, `${where}: no board right on the chain, or under half, so no label`).toBe(false);
        expect(said, where).toBe(boardBar(item) || sharesBoardBar(item));
        if (label) { labelled++; if (item.layers > 1) longer++; }
        if (sharesLabel) { sharesLabelled++; if (item.layers > 1) sharesLonger++; }
        if (cell.lo >= 5001 && !label && !sharesLabel) shareMajority++;
        if (cell.lo < 5001 && right) underHalfWithRight++;
      });
    }
    expect(labelled).toBeGreaterThanOrEqual(18); // 110 one-link rows and 26 longer chains on the demo world  // OWNER-998B: the 800-node cut (was 136)
    expect(longer).toBeGreaterThan(2);  // OWNER-998B: the 800-node cut (was 20)
    expect(sharesLabelled).toBeGreaterThanOrEqual(37); // 127 one-link 50 to 75 rows, 153 one-link 75 percent rows and 90 longer chains  // OWNER-998B: the 800-node cut (was 370)
    expect(sharesLonger).toBeGreaterThan(6);  // OWNER-998B: the 800-node cut (was 80)
    expect(oneLinkRight).toBe(53); // 110 of 25 to 50 percent, 127 of 50 to 75 percent and 153 of 75 percent or more, each with the right  // OWNER-998B: the 800-node cut (was 390)
    expect(shareMajority).toBeGreaterThan(200);  // OWNER-998B: the 800-node cut (was 1000)
    expect(underHalfWithRight).toBeGreaterThan(12); // a right mid-chain does not make the whole chain a majority: such a bar says no majority  // OWNER-998B: the 800-node cut (was 50)
  });

  it('drawn: the row shows the ruled words in the stake and the label beside the bar', async () => {
    const t = (await TABLES).find(({ table }) => table.rows.some((r) => r.cells.stake === W.board_row))!;
    const h = renderToString(<TableView c={t.table} index={0} />);
    const row = h.match(/<tr[^>]*>(?:(?!<\/tr>).)*25-50% of shares, plus the right to appoint most directors(?:(?!<\/tr>).)*<\/tr>/s)![0];
    expect(row).toMatch(/<td[^>]*data-col="stake"[^>]*>(?:(?!<\/td>).)*25-50% of shares, plus the right to appoint most directors/s);
    expect(row).toMatch(/<td[^>]*data-col="through"[^>]*>(?:(?!<\/td>).)*control through shares and the right to appoint most directors \(between 50 and 100 percent\)(?:(?!<\/td>).)*gu-range/s);
    expect(row).not.toMatch(/majority control/);
  });

  it('drawn: a 50 to 75 percent row with the right shows its words in the stake and the register\'s conditions beside the bar', async () => {
    const words = '50-75% of shares, plus the right to appoint most directors';
    const t = (await TABLES).find(({ table }) => table.rows.some((r) => r.cells.stake === words))!;
    const h = renderToString(<TableView c={t.table} index={0} />);
    const row = h.match(/<tr[^>]*>(?:(?!<\/tr>).)*50-75% of shares, plus the right to appoint most directors(?:(?!<\/tr>).)*<\/tr>/s)![0];
    expect(row).toMatch(/<td[^>]*data-col="stake"[^>]*>(?:(?!<\/td>).)*50-75% of shares, plus the right to appoint most directors/s);
    expect(row).toMatch(/<td[^>]*data-col="through"[^>]*>(?:(?!<\/td>).)*control through shares and the right to appoint most directors \(between 50 and 100 percent\)(?:(?!<\/td>).)*gu-range/s);
    expect(row).not.toMatch(/majority control/);
  });
});

// AI-T2h (re-check N1): "more than 25 percent; right to appoint directors" is a band the register files, but no demo row has it, so the demo
// sweeps never reach it. A one-link fixture row does: its stake reads the band in words and its majority bar says the register's conditions.
describe('a one-link "more than 25 percent; right to appoint directors" row (fixture, AI-T2h N1)', () => {
  it('reads "more than 25% of shares, plus the right to appoint most directors" beside its labelled bar', async () => {
    const text = `${W.more_than_25}; ${RIGHT}`;
    expect(DEMO.edges.some((e) => e.text === text)).toBe(false);
    const data = {
      nodes: [{ id: 'p:A', label: 'Person', text: 'Ann B.', sub: null, badge: null }, { id: 'c:ZZ900001', label: 'Company', text: 'Target Ltd', sub: 'ZZ900001', badge: null }],
      edges: [{ id: 'r:1', type: 'CONTROLS', src: 'p:A', dst: 'c:ZZ900001', lo: 5001, hi: 10000, text }],
    } as unknown as GraphData;
    const page = await createPageEngine(data).run('owners', { company: 'c:ZZ900001', n: MAX_DEPTH });
    const table = page.ui.components.find((c) => c.kind === 'table') as Table;
    expect(table.rows).toHaveLength(1);
    expect(table.rows[0]!.cells.stake).toBe('more than 25% of shares, plus the right to appoint most directors');
    expect(table.rows[0]!.cells.through).toEqual({ lo: 5001, hi: 10000, text: 'control through shares and the right to appoint most directors (between 50 and 100 percent)' });
  });
});
