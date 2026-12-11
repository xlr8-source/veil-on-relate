// OWNER-1061 (owner #1061): the app, opened on an old company-page address in the browser, ends on Trace in Explore. The page the visitor sees at once is Explore with the
// company as the subject (no not-found page in between); the address is REPLACED (no history entry for the dead address, so Back does not return to it).
// Explore itself is a stand-in here: what is checked is the props the shell hands it, which are the ones its own address reading takes (shell.tsx Page).
import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFixtureBackend } from '../backend/fixture';
import { FakeElement, installDom } from '../genui/testdom';

vi.mock('../pages/explore', () => ({
  Explore: (p: { mode?: string | null; subject?: string | null }) => h('main', { 'data-route': 'explore', 'data-mode': p.mode ?? '', 'data-subject': p.subject ?? '' }),
}));
const { App } = await import('./shell');

let undo: (() => void) | null = null;
let root: FakeElement | null = null;
const replaced: string[] = [];
const loc = { hash: '' };
beforeEach(() => {
  undo = installDom();
  (globalThis.document as unknown as { documentElement: unknown }).documentElement = { dataset: {} };
  replaced.length = 0;
  Object.assign(globalThis.window, {
    history: { replaceState: () => {}, pushState: () => {} },
    scrollTo: () => {},
    location: { get hash() { return loc.hash; }, replace: (to: string) => { replaced.push(to); loc.hash = to; globalThis.window.dispatchEvent(new Event('hashchange')); } },
  });
});
afterEach(async () => {
  if (root) await act(async () => { render(null, root as unknown as Element); });
  root = null;
  undo?.();
});

async function open(hash: string): Promise<FakeElement> {
  loc.hash = hash;
  root = new FakeElement('div', null);
  await act(async () => { render(h(App, { backend: createFixtureBackend() }), root as unknown as Element); });
  return root;
}
const page = (r: FakeElement) => r.byAttr('data-route', 'explore')[0];

describe('the browser opens an old company-page address', () => {
  it('lands on Explore with Trace on that company, and replaces the address with the Trace address', async () => {
    const r = await open('#/company/ZZ030005');
    expect(replaced).toEqual(['#/explore?mode=relate&subject=c%3AZZ030005']);
    expect(loc.hash).toBe('#/explore?mode=relate&subject=c%3AZZ030005');
    expect(r.byAttr('data-route', 'explore')).toHaveLength(1);
    expect(page(r)?.getAttribute('data-mode')).toBe('relate');
    expect(page(r)?.getAttribute('data-subject')).toBe('c:ZZ030005');
    expect(r.byAttr('data-route', 'notfound')).toHaveLength(0);
  });
  it('a number that is no company number lands on the Trace list: Trace, no subject', async () => {
    const r = await open('#/company/a');
    expect(replaced).toEqual(['#/explore?mode=relate']);
    expect(page(r)?.getAttribute('data-mode')).toBe('relate');
    expect(page(r)?.getAttribute('data-subject')).toBe('');
  });
  it('an address that is not an old company address is left alone: no replace', async () => {
    const r = await open('#/explore?mode=relate&subject=c%3AZZ030005');
    expect(replaced).toEqual([]);
    expect(page(r)?.getAttribute('data-subject')).toBe('c:ZZ030005');
  });
  it('a link followed to an old company address while the app is open goes the same way', async () => {
    const r = await open('#/explore');
    expect(replaced).toEqual([]);
    await act(async () => { loc.hash = '#/company/ZZ030010'; globalThis.window.dispatchEvent(new Event('hashchange')); });
    expect(replaced).toEqual(['#/explore?mode=relate&subject=c%3AZZ030010']);
    expect(page(r)?.getAttribute('data-subject')).toBe('c:ZZ030010');
  });
});

describe('the server render and the tests, which pass the path', () => {
  it('draws the same Explore at once and never touches window.location', async () => {
    root = new FakeElement('div', null);
    await act(async () => { render(h(App, { backend: createFixtureBackend(), path: '/company/ZZ030005' }), root as unknown as Element); });
    expect(page(root)?.getAttribute('data-subject')).toBe('c:ZZ030005');
    expect(replaced).toEqual([]);
  });
});
