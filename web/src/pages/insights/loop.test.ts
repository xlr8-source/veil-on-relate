// The loop mark of the selected company (pages/insights/loop.ts): read from the loops read of this load, never typed.
import { describe, expect, it } from 'vitest';
import { blankRead } from '../../insights/run';
import type { Read } from '../../insights/model';
import { LOOP_LIMIT } from '../../insights/shape';
import { loopOf } from './loop';

const ok = (data: unknown[]): Read<unknown> => ({ ...blankRead('insight_loops', 'not_run'), status: 'ok', data, ranBy: 'relate_tab', ms: 4, rows: data.length });
const loop = (nodes: string[], edges: string[]) => ({ nodes, names: nodes.map((n) => `name ${n}`), edges });
const A = loop(['c:A', 'c:B', 'c:C', 'c:A'], ['k:1', 'k:2', 'k:3']);
const B = loop(['c:B', 'c:C', 'c:A', 'c:B'], ['k:2', 'k:3', 'k:1']);
const SHORT = loop(['c:A', 'c:D', 'c:A'], ['k:8', 'k:9']);

describe('loopOf', () => {
  it('lights the loop that starts at the selected company, without the closing repeat of its first node', () => {
    expect(loopOf(ok([A, B]), 'c:B')).toEqual({ nodes: ['c:B', 'c:C', 'c:A'], edges: ['k:2', 'k:3', 'k:1'] });
  });
  it('the shortest loop wins, and a tie goes to the lower link ids', () => {
    expect(loopOf(ok([A, SHORT]), 'c:A')).toEqual({ nodes: ['c:A', 'c:D'], edges: ['k:8', 'k:9'] });
    const same = loop(['c:A', 'c:E', 'c:F', 'c:A'], ['k:0', 'k:5', 'k:6']);
    expect(loopOf(ok([A, same]), 'c:A')?.edges).toEqual(['k:0', 'k:5', 'k:6']);
    expect(loopOf(ok([same, A]), 'c:A')?.edges).toEqual(['k:0', 'k:5', 'k:6']);
  });
  it('a company on no loop, no company, no read, or a read that did not come back gives null', () => {
    expect(loopOf(ok([A]), 'c:Z')).toBeNull();
    expect(loopOf(ok([A]), null)).toBeNull();
    expect(loopOf(undefined, 'c:A')).toBeNull();
    expect(loopOf({ ...ok([A]), status: 'error', data: null, error: 'failed' }, 'c:A')).toBeNull();
    expect(loopOf({ ...ok([]), status: 'empty' }, 'c:A')).toBeNull();
  });
  it('a read that hit its row cap lights nothing (the shaper withholds the loops flag from it too)', () => {
    expect(loopOf(ok(Array.from({ length: LOOP_LIMIT }, () => A)), 'c:A')).toBeNull();
  });
  it('a row that is not a closed path is skipped, not drawn', () => {
    expect(loopOf(ok([{ nodes: ['c:A', 'c:B'], edges: ['k:1'] }, { nodes: 'c:A', edges: [] }, { nodes: ['c:A', 'c:B', 'c:A'], edges: ['k:1'] }]), 'c:A')).toBeNull();
  });
});
