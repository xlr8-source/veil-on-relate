import { useState } from 'preact/hooks';
import type { Cell, NodeChip, Table, TableRow } from '../contracts/ui';
import { kindFromLabel } from '../graph/kinds';
import { Badge, Card, Counter, NodeDot, Part, RangeBar } from './card';
import { useGenUi } from './context';
import { fill, T } from './strings';

type Order = 'asc' | 'desc';
const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

const isChip = (c: Cell | undefined): c is NodeChip => typeof c === 'object' && c !== null && 'label' in c;
const isBand = (c: Cell | undefined): c is { lo: number; hi: number; text: string } => typeof c === 'object' && c !== null && 'lo' in c;

/** What a cell sorts by: numbers by value, a band by its lower edge, a node by its name, text with numbers in natural order. */
function sortKey(c: Cell | undefined): number | string {
  if (isChip(c)) return c.text;
  if (isBand(c)) return c.lo;
  return c ?? '';
}

export function sortRows(rows: TableRow[], key: string, order: Order): TableRow[] {
  const dir = order === 'asc' ? 1 : -1;
  return rows
    .map((r, i) => ({ r, i }))
    .sort((a, b) => {
      const x = sortKey(a.r.cells[key]);
      const y = sortKey(b.r.cells[key]);
      const d = typeof x === 'number' && typeof y === 'number' ? x - y : collator.compare(String(x), String(y));
      return d * dir || a.i - b.i; // equal values keep the order the payload gave, in both directions
    })
    .map((e) => e.r);
}

/**
 * A person is labelled "Name of Company". It is drawn as two spans inside one name span, so a wide table reads it as one run and a narrow
 * panel can put "of Company" on a line of its own, under the name. The text is the same either way; a company name is never split.
 */
function NodeName({ chip }: { chip: NodeChip }) {
  const at = chip.label === 'Person' ? chip.text.indexOf(' of ') : -1;
  if (at <= 0) return <span class="gu-cell-name"><span class="gu-cell-first">{chip.text}</span></span>;
  return (
    <span class="gu-cell-name">
      <span class="gu-cell-first">{chip.text.slice(0, at)}</span><span class="gu-cell-of">{chip.text.slice(at)}</span>
    </span>
  );
}

function CellView({ cell, type, still }: { cell: Cell | undefined; type: string; still: boolean }) {
  if (cell === undefined) return null;
  if (isChip(cell)) {
    return (
      <span class="gu-cell-node">
        <NodeDot kind={kindFromLabel(cell.label)} />
        <NodeName chip={cell} />
        {cell.sub ? <span class="gu-cell-sub">{cell.sub}</span> : null}
        {cell.badge ? <Badge text={cell.badge} /> : null}
      </span>
    );
  }
  if (isBand(cell)) {
    return (
      <span class="gu-cell-band">
        <span class="gu-cell-band-text">{cell.text}</span>
        <RangeBar lo={cell.lo} hi={cell.hi} class="gu-range-sm" />
      </span>
    );
  }
  if (type === 'rank') return <span class="gu-rank">{String(cell)}</span>;
  if (type === 'int' && typeof cell === 'number') return <Counter value={cell} from={still ? cell : 0} />;
  return <span class="gu-cell-text">{String(cell)}</span>;
}

/**
 * The line under a cut table. When the payload knows the full count it says "12 of 40 shown". When the rows were cut and the payload
 * knows no more than the rows it has (total equals the rows), the full count is not known: it says "First 200 shown", never "200 of 200".
 */
export function cutLine(c: Pick<Table, 'truncated' | 'total' | 'rows'>): string {
  const shown = c.rows.length;
  return c.truncated && c.total <= shown ? fill(T.cypher.list_first, { shown }) : fill(T.cypher.list_cut, { shown, total: c.total });
}

export function TableView({ c, index }: { c: Table; index: number }) {
  const { hub } = useGenUi();
  const [sort, setSort] = useState<{ key: string; order: Order }>({ key: c.sort.key, order: c.sort.order });
  const [touched, setTouched] = useState(0);
  // The payload's rows are already in the order the payload's own sort names. Sorting starts once the reader picks a column.
  const rows = touched === 0 ? c.rows : sortRows(c.rows, sort.key, sort.order);
  const pick = (key: string) => {
    const same = sort.key === key;
    setSort({ key, order: same && sort.order === 'asc' ? 'desc' : 'asc' });
    setTouched(touched + 1);
  };
  const firstData = c.columns.find((col) => col.type !== 'rank')?.key;
  const cut = c.truncated || c.total > c.rows.length;
  const factsTable = c.variant === 'facts';
  return (
    <Card kind="table" id={c.key} title={c.title} index={index} truncated={false} parts={cut ? 2 : 1} class={`gu-table-${c.variant}`}>
      <Part n={2} class="gu-table-wrap">
        {/* The roles are written out: the narrow form lays the rows out as a grid, and a browser may drop table meaning from a table that is not drawn as one. */}
        <table class={`gu-table${c.columns.some((col) => col.sortable) ? ' has-sort' : ''}`} role="table">
          <thead role="rowgroup">
            <tr role="row">
              {c.columns.map((col) => {
                const active = sort.key === col.key;
                return (
                  <th
                    key={col.key} scope="col" role="columnheader" data-col={col.key} class={`gu-th gu-th-${col.type}${col.sortable ? '' : ' is-plain'}`}
                    aria-sort={active ? (sort.order === 'asc' ? 'ascending' : 'descending') : undefined}
                  >
                    {col.sortable ? (
                      <button type="button" class="gu-sort" data-sort={col.key} onClick={() => pick(col.key)} aria-label={`${T.sortBy} ${col.label}`}>
                        <span>{col.label}</span>
                        <svg class="gu-sort-arrow" viewBox="0 0 10 10" aria-hidden="true" focusable="false" data-dir={active ? sort.order : 'none'}>
                          <path d="M5 1.5 L8.5 6 H1.5 Z" />
                        </svg>
                      </button>
                    ) : <span class="gu-th-label">{col.label}</span>}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody key={touched} role="rowgroup" class={touched ? 'is-resorted' : ''}>
            {rows.map((r, i) => {
              const supported = !factsTable || r.node !== null;
              const act = r.on_click;
              return (
                <tr
                  key={r.key} role="row" class="gu-row" data-row={r.key} data-supported={supported ? 'true' : 'false'} style={{ '--row': String(Math.min(i, 7)) }}
                  onMouseEnter={() => r.on_hover && hub.hover(r.on_hover)} onMouseLeave={() => r.on_hover && hub.hover(null)}
                >
                  {c.columns.map((col) => {
                    const body = <CellView cell={r.cells[col.key]} type={col.type} still={touched > 0} />;
                    const hit = act && col.key === firstData;
                    return (
                      <td key={col.key} role="cell" class={`gu-td gu-td-${col.type}`} data-col={col.key} data-lead={col.key === firstData ? 'true' : undefined}>
                        {/* the column's name, drawn only in the stacked form; the column header already says it to a screen reader. A stake bar's
                            words say what it is; any other bar (the owners table's worked-out range, AI-T2d) carries its label, so it is never unnamed */}
                        {col.type !== 'rank' && !(col.type === 'band' && col.key === 'stake') && col.key !== firstData ? <span class="gu-cell-label" aria-hidden="true">{col.label}</span> : null}
                        {hit ? (
                          <button
                            type="button" class="gu-row-hit" data-control="row" onClick={() => hub.dispatch(act)}
                            onFocus={() => r.on_hover && hub.hover(r.on_hover)} onBlur={() => r.on_hover && hub.hover(null)}
                          >
                            {body}
                          </button>
                        ) : body}
                        {!supported && col.key === firstData ? <span class="gu-chip is-unsupported">{T.claims.unsupported}</span> : null}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
        {rows.length === 0 ? <p class="gu-empty">{T.noRows}</p> : null}
      </Part>
      {cut ? <Part n={3} tag="p" class="gu-cut" data-cut="">{cutLine(c)}</Part> : null}
    </Card>
  );
}
