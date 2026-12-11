// Test rig for the footer door tests (ruling F2): the app (on the Insights placeholder route: every route has the footer, and the Explore mount leaves the fake DOM hooks unusable for a second open) in the fake DOM on a fixture backend whose Health reports a chosen door, so effects
// run and Health resolves. Not a test file; footerDoors.test.tsx (site build) and footerDoorsLocal.test.tsx (local build) use it.
import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { createFixtureBackend } from '../backend/fixture';
import type { Door } from '../backend/types';
import { FakeElement, installDom, tick } from '../genui/testdom';
import { App } from './shell';

/** door 'never' is a Health that does not arrive (the moment before the first answer). */
export async function openFooter(door: Door | 'never') {
  const backend = createFixtureBackend();
  const base = await backend.health();
  backend.health = door === 'never' ? () => new Promise(() => {}) : async () => ({ ...base, door });
  const undoDom = installDom();
  const g = globalThis as { MutationObserver?: unknown };
  const had = 'MutationObserver' in g;
  const prior = g.MutationObserver;
  // the real hero's engine watches data-theme with a MutationObserver; the fake DOM has none
  g.MutationObserver = class { observe() {} disconnect() {} };
  (globalThis.document as unknown as { documentElement: unknown }).documentElement = { dataset: {} };
  (globalThis.window as unknown as { location: unknown }).location = { hash: '' };
  Object.assign(globalThis.window, { addEventListener() {}, removeEventListener() {} });
  const root = new FakeElement('div', null);
  await act(async () => { render(h(App, { backend, path: '/insights' }), root as unknown as Element); await tick(10); });
  await act(async () => { await tick(150); }); // effects can wait up to 100 ms for a frame outside act; Health resolves after them
  const close = async () => {
    await act(async () => { render(null, root as unknown as Element); await tick(10); });
    if (had) g.MutationObserver = prior; else delete g.MutationObserver;
    undoDom();
  };
  return {
    label: root.byAttr('data-footer', 'data-label')[0]!.text,
    download: root.byAttr('data-footer-link', 'about')[0]!.text,
    downloadHref: root.byAttr('data-footer-link', 'about')[0]!.getAttribute('href'),
    /** the door the page's door line reports ('unknown' until Health arrives): proof Health had arrived when the footer was read */
    door: root.byAttr('data-door')[0]?.getAttribute('data-door') ?? null,
    close,
  };
}
