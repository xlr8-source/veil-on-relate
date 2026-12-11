// P1a-fix1: the NodeCard effect itself is run (preact's hooks are replaced by a recorder, the component is called as a function), so the
// wiring "a docked pinned card is not followed, and a transform left from floating is cleared" is held by a test, not just followCard alone.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NodeChip } from '../contracts/ui';

type Effect = () => void | (() => void);
const hooks = vi.hoisted(() => ({ effects: [] as { fn: unknown; deps: unknown[] | undefined }[], refs: [] as { current: unknown }[], card: null as unknown }));

vi.mock('preact/hooks', () => ({
  useEffect: (fn: unknown, deps?: unknown[]) => { hooks.effects.push({ fn, deps }); },
  // the first ref a render asks for is the card element (el), the second is the anchor function holder
  useRef: (init: unknown) => { const r = { current: hooks.refs.length === 0 ? hooks.card : init }; hooks.refs.push(r); return r; },
}));

const { NodeCard } = await import('./NodeCard');

const company: NodeChip = { id: 'c:ZZ000501', label: 'Company', text: 'Brindle Mill Foods Ltd', sub: '01234567', badge: null };
const stage = { offsetLeft: 0, offsetTop: 0, clientWidth: 390, clientHeight: 300 };
const makeCard = (transform = '') => ({ style: { transform, visibility: '' } as Record<string, string>, offsetWidth: 120, offsetHeight: 60, parentElement: { querySelector: () => stage }, focus() {} });

/** Render the component once (its hooks are recorded) and run the effects it asked for; returns what each effect returned (the cleanups). */
function run(card: ReturnType<typeof makeCard>, props: { variant: 'hover' | 'pinned'; docked?: boolean }): (() => void)[] {
  hooks.effects.length = 0; hooks.refs.length = 0; hooks.card = card;
  (NodeCard as unknown as (p: object) => unknown)({ node: company, anchorOf: () => ({ x: 200, y: 100 }), ...props });
  return hooks.effects.map((e) => (e.fn as Effect)()).filter((c): c is () => void => typeof c === 'function');
}

describe('P1a-fix1: the NodeCard effect', () => {
  let raf: ReturnType<typeof vi.fn>;
  let caf: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    raf = vi.fn(() => 9);
    caf = vi.fn();
    vi.stubGlobal('requestAnimationFrame', raf);
    vi.stubGlobal('cancelAnimationFrame', caf);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('floating pinned card: the frame loop runs and the card gets a transform and is shown', () => {
    const card = makeCard();
    run(card, { variant: 'pinned', docked: false });
    expect(raf).toHaveBeenCalledTimes(1);
    expect(card.style['transform']).toMatch(/^translate\(/);
    expect(card.style['visibility']).toBe('visible');
  });

  it('docked pinned card: no frame loop, no transform written, nothing placed', () => {
    const card = makeCard();
    run(card, { variant: 'pinned', docked: true });
    expect(raf).not.toHaveBeenCalled();
    expect(card.style['transform']).toBe('');
  });

  it('docked pinned card that was floating: the place the loop last wrote is cleared, along with the hidden-until-placed visibility', () => {
    const card = makeCard('translate(40px, 12px)');
    card.style['visibility'] = 'visible';
    run(card, { variant: 'pinned', docked: true });
    expect(card.style['transform']).toBe('');
    expect(card.style['visibility']).toBe('');
    expect(raf).not.toHaveBeenCalled();
  });

  it('switching float to docked: the float loop is stopped by the cleanup, then the dock clears the transform', () => {
    const card = makeCard();
    const stops = run(card, { variant: 'pinned', docked: false });
    expect(card.style['transform']).toMatch(/^translate\(/);
    stops.forEach((s) => s()); // the effect's cleanup before the next one
    expect(caf).toHaveBeenCalledWith(9);
    run(card, { variant: 'pinned', docked: true });
    expect(card.style['transform']).toBe('');
    expect(raf).toHaveBeenCalledTimes(1); // only the float one
  });

  it('the hover popover is never docked: it keeps following its node on a phone', () => {
    const card = makeCard();
    run(card, { variant: 'hover', docked: true });
    expect(raf).toHaveBeenCalledTimes(1);
    expect(card.style['transform']).toMatch(/^translate\(/);
  });

  it('the effect re-runs when the node, the variant or the dock changes', () => {
    run(makeCard(), { variant: 'pinned', docked: true });
    const follow = hooks.effects[0]!;
    expect(follow.deps).toEqual([company.id, 'pinned', true]);
  });
});
