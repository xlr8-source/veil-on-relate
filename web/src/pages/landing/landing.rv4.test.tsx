// Owner REVIEW 1, lane RV-R4: the Landing's "Your turn" panel inside "How Relate answers" (RV5), the V that loops through its poses (RV6),
// and the open-source stack without the Relate tile (RV14).
// The diagram's own timeline and silhouettes are in diagram.test.tsx; the style pins are in landingCss.test.ts.
import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BackendContext, ThemeContext } from '../../app/context';
import { createFixtureBackend } from '../../backend/fixture';
import type { Backend } from '../../backend/types';
import { MASCOT_STATES } from '../../contracts/mascot';
import { FakeElement, installDom, mount, tick } from '../../genui/testdom';
import { P } from '../shared/strings';
import { V_LOOP, V_LOOP_MS, V_STILL } from './vLoop';

vi.mock('../../home-hero', () => ({ HomeHero: () => h('div', { 'data-hero': 'stub' }) }));
const { Landing } = await import('./Landing');

type Entry = { isIntersecting: boolean };
const observers: { cb: (e: Entry[]) => void; el: FakeElement | null; live: boolean; opts?: { threshold?: number | number[] } }[] = [];
const g = globalThis as Record<string, unknown>;
const saved = { io: g['IntersectionObserver'] };
let undo: (() => void) | null = null;
beforeEach(() => {
  observers.length = 0;
  undo = installDom();
  g['IntersectionObserver'] = class {
    rec: (typeof observers)[number];
    constructor(cb: (e: Entry[]) => void, opts?: { threshold?: number | number[] }) { this.rec = { cb, el: null, live: true, opts }; observers.push(this.rec); }
    observe(el: FakeElement) { this.rec.el = el; }
    disconnect() { this.rec.live = false; }
  };
});
afterEach(() => {
  vi.useRealTimers();
  undo?.(); undo = null;
  g['IntersectionObserver'] = saved.io;
});

async function open(opts: { backend?: Backend; props?: Record<string, unknown> } = {}): Promise<FakeElement> {
  const root = await mount(h(BackendContext.Provider, { value: opts.backend ?? createFixtureBackend() }, h(ThemeContext.Provider, { value: 'light' }, h(Landing as never, (opts.props ?? {}) as never))));
  await act(async () => { await tick(20); });
  await act(async () => { await tick(120); }); // the Pair moves into the diagram when the answer lands: let its effects (and the old one's cleanup) run
  return root;
}
const pairBox = () => observers.filter((o) => o.live && o.el?.getAttribute('data-section') === 'pair').pop();
const see = async (on: boolean) => { await act(async () => { pairBox()!.cb([{ isIntersecting: on }]); await tick(20); }); };
const pose = (root: FakeElement) => root.byAttr('data-pose')[0]!.getAttribute('data-pose');
const advance = async (ms: number) => { await act(async () => { vi.advanceTimersByTime(ms); }); };

describe('RV5: "Your turn" sits in the room under the first four steps of "How Relate answers"', () => {
  it('it is part of the how section, after the five steps in the DOM, so a phone reads the steps, the card, then Your turn; it is no longer a section of its own', async () => {
    const root = await open();
    const how = root.byAttr('data-section', 'how')[0]!;
    const all = how.all(() => true);
    const at = (el: FakeElement | undefined) => all.indexOf(el!);
    const pair = how.byAttr('data-section', 'pair')[0];
    expect(pair, 'pair inside how').toBeDefined();
    const steps = ['ask', 'cypher', 'relate', 'graph', 'card'].map((id) => at(how.byAttr('data-step', id)[0]));
    expect([...steps].sort((a, b) => a - b)).toEqual(steps);
    expect(at(pair)).toBeGreaterThan(steps[4]!);
    expect(root.byAttr('data-section').map((e) => e.getAttribute('data-section')).filter((s) => ['hero', 'how', 'credits', 'pair'].includes(s!))).toEqual(['hero', 'how', 'pair', 'credits']);
    expect(root.all((n) => n.localName === 'section' && n.getAttribute('data-section') === 'pair').length).toBe(0);
    // the "Talk to VEIL" button is still there, once, and the words are the owner's (pair.body on the real door is not changed)
    expect(pair!.byAttr('data-control', 'talk').length).toBe(1);
    expect(pair!.text).toContain(P.landing.pair.title);
    expect(pair!.text).toContain(P.landing.pair.bodyDemo);
    expect(P.landing.pair.body).toBe('Open Explore and ask about any company in the store.');
  });

  it('the diagram puts it in its aside slot, under the list of the first four steps and beside the tall card, not inside any list of steps', async () => {
    const root = await open();
    const aside = root.byClass('dg-aside')[0]!;
    expect(aside.byAttr('data-section', 'pair').length).toBe(1);
    expect(root.byClass('dg-layout')[0]!.childNodes.map((n) => (n as FakeElement).className)).toEqual(['dg-steps dg-steps-first', 'dg-steps dg-steps-last', 'dg-facts', 'dg-aside']); // STEP3-LOGO: the facts line under the card
    for (const list of root.byTag('ol')) expect(list.byAttr('data-section', 'pair').length).toBe(0);
    expect(root.byClass('dg-steps-first')[0]!.byAttr('data-step').map((e) => e.getAttribute('data-step'))).toEqual(['ask', 'cypher', 'relate', 'graph']);
    expect(root.byClass('dg-steps-last')[0]!.byAttr('data-step').map((e) => e.getAttribute('data-step'))).toEqual(['card']);
    expect(root.byClass('dg-steps-last')[0]!.getAttribute('start')).toBe('5');
  });

  it('with no recorded answer the panel is still on the page, after the calm line', async () => {
    const backend = createFixtureBackend();
    backend.replays = async () => { throw new Error('down'); };
    const root = await open({ backend });
    const how = root.byAttr('data-section', 'how')[0]!;
    expect(how.byAttr('data-section', 'pair').length).toBe(1);
    expect(how.text.indexOf(P.landing.how.failed)).toBeLessThan(how.text.indexOf(P.landing.pair.title));
    expect(how.byAttr('data-control', 'talk').length).toBe(1);
  });
});

describe('RV6: the V loops through all its poses, one change every 3 s', () => {
  it('the loop names every pose of the V but the error one (the seven states minus error, and the foot tap), once each, and changes every 3000 ms', () => {
    expect(V_LOOP_MS).toBe(3000);
    expect(new Set(V_LOOP.map((p) => p.id)).size).toBe(V_LOOP.length);
    for (const s of MASCOT_STATES.filter((x) => x !== 'error')) expect(V_LOOP.some((p) => p.state === s), s).toBe(true);
    expect(V_LOOP.filter((p) => p.state === 'thinking').map((p) => p.variant ?? null)).toEqual(expect.arrayContaining([null, 'foot_tap']));
    expect(V_LOOP.length).toBe(MASCOT_STATES.length); // seven states minus error, plus the foot tap
    // the first pose is an awake one: the first paint is never the sleeping V
    expect(['asleep', 'error']).not.toContain(V_LOOP[0]!.state);
  });

  it('F2: the worried "error" pose is not in the loop (beside the call to action it reads as a fault); asleep then waking stay', () => {
    expect(V_LOOP.map((p) => p.state)).not.toContain('error');
    expect(V_LOOP.map((p) => p.id)).not.toContain('error');
    const ids = V_LOOP.map((p) => p.id);
    expect(ids.indexOf('waking')).toBe(ids.indexOf('asleep') + 1); // a nap, then awake again
    expect(ids[ids.length - 1]).toBe('waking'); // and the loop ends awake, back to the first awake pose
  });

  it('F2: the landing V is decorative here: its wrapper is aria-hidden, so no cycling label ("V is sorry...") is read out; the chat V is untouched', async () => {
    const root = await open();
    const v = root.byClass('landing-pair-v')[0]!;
    expect(v.getAttribute('aria-hidden')).toBe('true');
    expect(v.byAttr('role', 'status').length).toBe(0);
    // the chat's V has no such wrapper: the Mascot component itself never sets aria-hidden, and the chat passes none
    expect(readFileSync(new URL('../../mascot/Mascot.tsx', import.meta.url), 'utf-8')).not.toMatch(/aria-hidden/);
    const chat = readFileSync(new URL('../../chat/ChatPanel.tsx', import.meta.url), 'utf-8');
    expect(chat).toMatch(/<Mascot \{\.\.\.mascotProps\} persona=\{V_PERSONA\}/);
    expect(chat).not.toMatch(/aria-hidden[^\n]*Mascot|Mascot[^\n]*aria-hidden/);
  });

  it('reduced motion keeps one still pose of the loop, an awake and friendly one', () => {
    expect(V_LOOP.map((p) => p.id)).toContain(V_STILL.id);
    expect(['asleep', 'error', 'waking']).not.toContain(V_STILL.state);
  });

  it('on screen: the pose changes every 3000 ms and not before; off screen: it stops; back on screen: it goes on', async () => {
    const root = await open();
    expect(pose(root)).toBe(V_LOOP[0]!.id);
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] }); // only the interval: preact's act() flushes with a real timeout
    await see(true);
    expect(root.byAttr('data-loop')[0]!.getAttribute('data-loop')).toBe('running');
    await advance(V_LOOP_MS - 1);
    expect(pose(root)).toBe(V_LOOP[0]!.id);
    await advance(1);
    expect(pose(root)).toBe(V_LOOP[1]!.id);
    await advance(V_LOOP_MS);
    expect(pose(root)).toBe(V_LOOP[2]!.id);
    await see(false);
    expect(root.byAttr('data-loop')[0]!.getAttribute('data-loop')).toBe('paused');
    expect(vi.getTimerCount()).toBe(0);
    await advance(V_LOOP_MS * 5);
    expect(pose(root)).toBe(V_LOOP[2]!.id);
    await see(true);
    await advance(V_LOOP_MS);
    expect(pose(root)).toBe(V_LOOP[3]!.id);
    // it wraps round: after the last pose comes the first
    await advance(V_LOOP_MS * (V_LOOP.length - 3));
    expect(pose(root)).toBe(V_LOOP[0]!.id);
  });

  it('frame cost: one timer of 3 s and one small re-render per change, no animation frame; leaving the page clears it', async () => {
    const root = await open();
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] }); // only the interval: preact's act() flushes with a real timeout
    const raf = vi.fn();
    g['requestAnimationFrame'] = raf;
    await see(true);
    expect(vi.getTimerCount()).toBe(1);
    await advance(V_LOOP_MS * 4);
    expect(raf).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(1);
    await act(async () => { render(null, root as unknown as Element); });
    expect(vi.getTimerCount()).toBe(0);
    const src = readFileSync(new URL('vLoop.ts', import.meta.url), 'utf-8');
    expect(src).toMatch(/setInterval\([\s\S]*?V_LOOP_MS\)/);
    expect(src).not.toMatch(/requestAnimationFrame|addEventListener\(\s*'scroll'/);
  });

  it('reduced motion: one still pose, no timer, the panel is marked still', async () => {
    undo?.();
    undo = installDom({ reduced: true });
    const root = await open();
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] }); // only the interval: preact's act() flushes with a real timeout
    if (pairBox()) await see(true);
    expect(pose(root)).toBe(V_STILL.id);
    expect(root.byAttr('data-loop')[0]!.getAttribute('data-loop')).toBe('still');
    expect(vi.getTimerCount()).toBe(0);
    await advance(V_LOOP_MS * 10);
    expect(pose(root)).toBe(V_STILL.id);
  });

  it('hovering or focusing "Talk to VEIL" shows the listening pose (the old behaviour), and leaving goes back to the loop', async () => {
    const root = await open();
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] }); // only the interval: preact's act() flushes with a real timeout
    await see(true);
    await advance(V_LOOP_MS * 2);
    const was = pose(root);
    expect(was).not.toBe('listening');
    const talk = root.byAttr('data-control', 'talk')[0]!;
    await act(async () => { talk.fire('mouseenter', {}, false); });
    expect(pose(root)).toBe('listening');
    await advance(V_LOOP_MS * 3);
    expect(pose(root)).toBe('listening');
    await act(async () => { talk.fire('mouseleave', {}, false); });
    expect(pose(root)).not.toBe('listening');
  });

  it('there is no empty strip under the V and Archie: the stage holds only the light behind them and the two figures', async () => {
    const root = await open();
    const stage = root.byClass('landing-pair-stage')[0]!;
    const names = stage.childNodes.map((n) => (n as FakeElement).className);
    expect(names).toEqual(['landing-pair-spot', 'landing-pair-v', 'landing-pair-mate']);
    expect(stage.byAttr('role', 'separator').length + stage.byTag('hr').length).toBe(0);
  });
});

describe('RV14: the open-source stack, two rows of tiles and no Relate tile', () => {
  it('the page group has four tiles and the tools group five, nothing else, and no tile for Relate', async () => {
    const root = await open();
    const credits = root.byAttr('data-section', 'credits')[0]!;
    const groups = credits.byAttr('data-wall');
    expect(groups.map((e) => [e.getAttribute('data-wall'), e.byClass('landing-tile').length])).toEqual([['page', 4], ['tools', 5]]);
    expect(credits.byAttr('data-stack', '@relate/relate-wasm').length).toBe(0);
    expect(credits.byClass('landing-tile-relate').length).toBe(0);
    // Relate and Neo4j stay credited above with the big logos
    expect(credits.byAttr('data-credit', 'relate').length).toBe(1);
    expect(credits.byAttr('data-credit', 'neo4j').length).toBe(1);
    expect(credits.byAttr('data-credit', 'relate')[0]!.byAttr('data-relate-logo').length).toBe(1);
  });
});
