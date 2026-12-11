// The gated driver: a panel drives the graph only while its mode is active; it records its last sync so the page can re-apply it on return.
import { describe, expect, it } from 'vitest';
import { EMPTY_SYNC } from '../../genui';
import { graphDouble } from '../../genui/testdom';
import type { Sync } from '../../contracts/ui';
import { createModeDriver } from './modeDriver';

const lit: Sync = { highlight: { nodes: ['c:C1'], edges: ['r:R1'] }, glow: ['c:C1'], focus: 'c:C1' };

describe('createModeDriver', () => {
  it('forwards apply and zoomTo while active, and records the last sync', () => {
    const view = graphDouble({ 'c:C1': { x: 1, y: 2 } });
    const d = createModeDriver(view, () => true);
    expect(d.last()).toBeNull();
    d.apply(lit);
    d.zoomTo('c:C1');
    expect(view.calls).toEqual([{ op: 'apply', arg: lit }, { op: 'zoomTo', arg: 'c:C1' }]);
    expect(d.last()).toEqual(lit);
    expect(d.screenPos('c:C1')).toEqual({ x: 1, y: 2 });
  });
  it('while inactive it records but never touches the graph (apply and zoomTo)', () => {
    const view = graphDouble();
    let on = false;
    const d = createModeDriver(view, () => on);
    d.apply(lit);
    d.zoomTo('c:C1');
    expect(view.calls).toEqual([]);
    expect(d.last()).toEqual(lit);
    on = true;
    d.reapply();
    expect(view.applied()).toEqual([lit]);
  });
  it('OWNER-983: a light-only sync (a hover on a report line) is forwarded but never recorded, so the page re-applies the last full sync when the mode returns', () => {
    const view = graphDouble();
    let on = true;
    const d = createModeDriver(view, () => on);
    const hover: Sync = { ...lit, highlight: { nodes: ['c:C2'], edges: [] }, lightOnly: true };
    d.apply(lit);
    d.apply(hover);
    expect(view.applied()).toEqual([lit, hover]);
    expect(d.last()).toEqual(lit);
    on = false;
    d.apply(hover); // the pointer was on a line when the mode changed
    expect(d.last()).toEqual(lit);
    on = true;
    d.reapply();
    expect(view.applied().at(-1)).toEqual(lit);
  });
  it('reapply with nothing recorded shows nothing lit', () => {
    const view = graphDouble();
    createModeDriver(view, () => true).reapply();
    expect(view.applied()).toEqual([EMPTY_SYNC]);
  });
  it('reapply while inactive does nothing', () => {
    const view = graphDouble();
    createModeDriver(view, () => false).reapply();
    expect(view.calls).toEqual([]);
  });
});
