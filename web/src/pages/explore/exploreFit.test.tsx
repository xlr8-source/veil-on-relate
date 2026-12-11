// Explore's own layout parts in the fake DOM (G1b v2, E4 E7 and the store line): the strip is gone, the store line is a one-line row that
// never scrolls, the chat toggle is an icon button, and the quota prop is passed through the spread seam.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { h } from 'preact';
import { useEffect } from 'preact/hooks';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BackendContext } from '../../app/context';
import { createFixtureBackend } from '../../backend/fixture';
import { FakeElement, graphDouble, installDom } from '../../genui/testdom';
import { WEB } from '../../testing/contracts';
import { L } from '../shared/layoutStrings';
import { P } from '../shared/strings';
import { voiceViolations, withDoor } from '../testkit';

vi.mock('../../graph/GraphPanel', () => ({
  GraphPanel: (p: any) => {
    useEffect(() => { p.onView?.(graphDouble()); }, []);
    return h('div', { 'data-testid': 'graph-panel' });
  },
}));
const chatProps = vi.hoisted(() => ({ last: null as Record<string, unknown> | null }));
vi.mock('../../chat', async (orig) => {
  const real = await orig<typeof import('../../chat')>();
  return { ...real, ChatPanel: (p: Record<string, unknown>) => { chatProps.last = p; return h('div', { 'data-chat': 'panel' }); } };
});

const { Explore } = await import('./Explore');

let undo: (() => void) | null = null;
let root: FakeElement | null = null;
beforeEach(() => { vi.useFakeTimers(); undo = installDom(); chatProps.last = null; });
afterEach(async () => {
  if (root) await act(async () => { (await import('preact')).render(null, root as unknown as Element); });
  root = null;
  vi.useRealTimers();
  undo?.();
});
async function open(backend = createFixtureBackend()) {
  const { render } = await import('preact');
  root = new FakeElement('div', null);
  await act(async () => {
    render(h(BackendContext.Provider, { value: backend }, h(Explore, { speech: null })), root as unknown as Element);
    await vi.advanceTimersByTimeAsync(5);
  });
  return root;
}
const src = (f: string) => readFileSync(join(WEB, 'src', f), 'utf-8');

describe('E7: the selected strip is gone', () => {
  it('no strip, no selected line, in the page or its sheet', async () => {
    const r = await open();
    expect(r.byClass('explore-strip').length).toBe(0);
    expect(r.byAttr('data-explore', 'selected').length).toBe(0);
    expect(r.text).not.toContain(P.explore.nothingSelected);
    expect(src('pages/explore/Explore.tsx')).not.toMatch(/explore-strip|data-explore="selected"|setSelected|nodeLine/);
  });
});

describe('the store line is gone; its figures are in the facts box (OWNER-963, owner #963)', () => {
  const fact = (r: FakeElement, key: string) => r.byAttr('data-facts', key)[0]!.text;
  it('on the fixture door no line over the graph says the store; the box behind the "?" says the fixture counts', async () => {
    const r = await open();
    expect(r.byAttr('data-explore', 'store')).toHaveLength(0);
    const stage = r.byClass('explore-stage')[0]!;
    expect(stage.byClass('explore-store-group')).toHaveLength(0);
    expect(stage.byClass('explore-stage-head')[0]!.byAttr('data-facts', 'popover')).toHaveLength(1);
    expect([fact(r, 'companies'), fact(r, 'links')]).toEqual(['6', '8']);
    expect(r.text).not.toMatch(/Demo data: |Relate store: /);
  });
  it('on the real door the box says the same figures, under no "Relate store" label', async () => {
    const r = await open(withDoor(createFixtureBackend(), 'local'));
    expect(r.byAttr('data-explore', 'store')).toHaveLength(0);
    expect([fact(r, 'companies'), fact(r, 'links')]).toEqual(['6', '8']);
    expect(r.text).not.toMatch(/Relate store: /);
  });
  it('the words that said the store over the graph are gone from the strings', () => {
    expect('storeDemo' in L.explore).toBe(false);
    expect('store' in P.explore).toBe(false);
  });
});

describe('E4: the chat toggle is an icon button', () => {
  it('has no text of its own, a tooltip, an aria-label from layoutStrings, and its state', async () => {
    const r = await open();
    const btn = r.byAttr('data-control', 'chat-toggle')[0]!;
    expect(btn.localName).toBe('button');
    expect(btn.text).toBe('');
    expect(btn.getAttribute('aria-label')).toBe(L.explore.chatHide);
    expect(btn.getAttribute('title')).toBe(L.explore.chatHide);
    expect(btn.getAttribute('aria-expanded')).toBe('true');
    expect(btn.getAttribute('aria-controls')).toBe('explore-chat-panel');
    expect(r.byAttr('id', 'explore-chat-panel').length).toBe(1);
    expect(btn.byTag('svg').length).toBe(1);
    expect(btn.byTag('svg')[0]!.getAttribute('aria-hidden')).toBe('true');
    await act(async () => { btn.click(); });
    expect(btn.getAttribute('aria-label')).toBe(L.explore.chatShow);
    expect(btn.getAttribute('title')).toBe(L.explore.chatShow);
    expect(btn.getAttribute('aria-expanded')).toBe('false');
  });
  it('the two names pass the voice rules', () => {
    expect(voiceViolations(L.explore.chatHide)).toEqual([]);
    expect(voiceViolations(L.explore.chatShow)).toEqual([]);
  });
});

describe('G16: the quota prop is passed through the spread seam, false on every door', () => {
  it('the fixture door and the local door both pass showAllowance false; the fixture allowance stays', async () => {
    await open();
    expect(chatProps.last?.['showAllowance']).toBe(false);
    expect(chatProps.last?.['allowance']).toBeTruthy();
    await act(async () => { (await import('preact')).render(null, root as unknown as Element); });
    root = null;
    await open(withDoor(createFixtureBackend(), 'local'));
    expect(chatProps.last?.['showAllowance']).toBe(false);
  });
  it('is written as a plain showAllowance prop, and the meter is hidden on every door (G16)', () => {
    expect(src('pages/explore/Explore.tsx')).toMatch(/showAllowance=\{false\}/);
    expect(src('pages/explore/Explore.tsx')).toMatch(/allowance=\{ALLOWANCE_FIXTURE\}/);
  });
});
