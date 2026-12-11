// P1b: an answer that lights the graph while the sheet covers it. The wrapper tells the page first, then lets the call through.
import { describe, expect, it } from 'vitest';
import { EMPTY_SYNC, type GraphDriver } from '../../../genui';
import { wrapForSheet } from './sheetDriver';

const lit = { highlight: { nodes: ['c:1'], edges: [] }, glow: [], focus: null };
function rig() {
  const log: string[] = [];
  const base: GraphDriver = {
    apply: () => { log.push('apply'); },
    zoomTo: () => { log.push('zoomTo'); },
    screenPos: () => ({ x: 1, y: 2 }),
  };
  return { log, driver: wrapForSheet(base, () => log.push('answer')) };
}

describe('wrapForSheet', () => {
  it('an answer is announced BEFORE the graph moves', () => {
    const { log, driver } = rig();
    driver.apply(lit);
    expect(log).toEqual(['answer', 'apply']);
  });
  it('a glow or a focus alone is an answer too', () => {
    const { log, driver } = rig();
    driver.apply({ ...EMPTY_SYNC, glow: ['c:1'] });
    driver.apply({ ...EMPTY_SYNC, focus: 'c:1' });
    expect(log).toEqual(['answer', 'apply', 'answer', 'apply']);
  });
  it('clearing the graph is not an answer', () => {
    const { log, driver } = rig();
    driver.apply(EMPTY_SYNC);
    expect(log).toEqual(['apply']);
  });
  it('a zoom is announced first, then made', () => {
    const { log, driver } = rig();
    driver.zoomTo('c:1');
    expect(log).toEqual(['answer', 'zoomTo']);
  });
  it('screenPos passes straight through', () => {
    expect(rig().driver.screenPos('c:1')).toEqual({ x: 1, y: 2 });
  });
});
