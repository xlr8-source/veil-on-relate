// MODE-PANELS (a) on the page: Explore computes the chat's header once, from what it knows (health.agent and the engine's
// ranBy), with the one pure function (modeHead.ts). Real doors only here: the fixture door (the page
// answers, worked examples) and the local door (Relate answers). The hosted rows are covered by modeHead.test.ts alone, since no
// hosted backend exists yet.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { h } from 'preact';
import { useEffect } from 'preact/hooks';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BackendContext } from '../../app/context';
import type { Backend } from '../../backend/types';
import { createFixtureBackend } from '../../backend/fixture';
import { FakeElement, graphDouble, installDom } from '../../genui/testdom';
import { WEB } from '../../testing/contracts';
import { withDoor } from '../testkit';

vi.mock('../../graph/GraphPanel', () => ({
  GraphPanel: (p: { onView?: (v: unknown) => void }) => {
    useEffect(() => { p.onView?.(graphDouble()); }, []);
    return h('div', { 'data-testid': 'graph-panel' });
  },
}));

const { Explore } = await import('./Explore');
const { modeHead } = await import('./modeHead');

let undo: (() => void) | null = null;
let root: FakeElement | null = null;
beforeEach(() => {
  vi.useFakeTimers();
  undo = installDom();
  (FakeElement.prototype as unknown as { focus(): void }).focus = function () {};
  Object.assign(globalThis.window, {
    history: { replaceState: () => {}, pushState: () => {} },
    location: { hash: '#/explore' },
    addEventListener: () => {},
    removeEventListener: () => {},
  });
});
afterEach(async () => {
  if (root) await act(async () => { (await import('preact')).render(null, root as unknown as Element); });
  root = null;
  delete (FakeElement.prototype as unknown as { focus?: unknown }).focus;
  vi.useRealTimers();
  undo?.();
});

async function mount(backend: Backend): Promise<FakeElement> {
  const { render } = await import('preact');
  root = new FakeElement('div', null);
  await act(async () => {
    render(h(BackendContext.Provider, { value: backend }, h(Explore, { speech: null })), root as unknown as Element);
    await vi.advanceTimersByTimeAsync(5);
  });
  // the effects ran at the end of the first act; Health and the graph arrive now
  await act(async () => { await vi.advanceTimersByTimeAsync(50); });
  // proof that Health arrived (the facts box is drawn from its counts), so no header below is the "not known yet" default
  expect(root.byAttr('data-facts', 'companies')[0]!.text).not.toBe('Not counted yet');
  return root;
}
const headOf = (r: FakeElement, mode: 'ai' | 'relate') => {
  const band = r.byAttr('id', `explore-panel-${mode}`)[0]!.byClass('mode-head')[0]!;
  return { label: band.byTag('h2')[0]?.text, line: band.byClass('mode-head-line')[0]?.text };
};

// OWNER-963 (owner #963): Trace is the ownership report, which has its own header; the "Fixed queries" / "Relate only" band belonged to the question form and is gone.
describe('Explore hands the chat the header its door earns', () => {
  it('the fixture door (worked examples, the page answers): "Worked examples" over the chat, and no mode band over Trace', async () => {
    const r = await mount(createFixtureBackend());
    expect(headOf(r, 'ai')).toEqual(modeHead('ai', 'replay_only', 'page'));
    expect(headOf(r, 'ai')).toEqual({ label: 'Worked examples', line: 'Pick one to see how Ask answers.' });
    expect(r.byAttr('id', 'explore-panel-relate')[0]!.byClass('mode-head')).toHaveLength(0);
    expect(r.byAttr('id', 'explore-panel-relate')[0]!.text).not.toMatch(/Fixed queries|Relate only/);
  });
  it('the local door (Relate answers, still no live AI): the chat still says worked examples, and Trace has no form band', async () => {
    const r = await mount(withDoor(createFixtureBackend(), 'local'));
    expect(headOf(r, 'ai')).toEqual({ label: 'Worked examples', line: 'Pick one to see how Ask answers.' });
    expect(r.byAttr('id', 'explore-panel-relate')[0]!.byClass('relate-head')).toHaveLength(0);
  });
  it('the band is the first thing in the chat panel, so the chat says what it is at its top', async () => {
    const r = await mount(createFixtureBackend());
    const firstBand = (id: string) => r.byAttr('id', id)[0]!.all((e) => (e.className ?? '').split(/\s+/).includes('mode-head') || e.localName === 'p' || e.localName === 'button')[0]!;
    expect(firstBand('explore-panel-ai').className).toBe('mode-head chat-head');
  });
  // R2 W5b: the With AI header reads the agent's engine (agentRanBy: Relate in the tab is not the agent's until R4). It comes from the one function, never a written header.
  it('Explore.tsx computes it with the one function, from health.agent and the engine\'s ranBy (never a written header), and writes no Trace band', () => {
    const src = readFileSync(join(WEB, 'src/pages/explore/Explore.tsx'), 'utf-8');
    expect(src).toMatch(/head=\{modeHead\('ai', health\?\.agent, agentRanBy\(engine\?\.ranBy\)\)\}/);
    expect(src).not.toMatch(/modeHead\('relate'/);
  });
});
