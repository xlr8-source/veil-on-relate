// The phone menu (G1b v2, score item 5): one header row at 390 px, the nav and the switches in a disclosure. The markup is the same on every
// width (CSS decides what shows), so the server render already holds real buttons with their pressed state, and the disclosure is tested
// here in the fake DOM: open, Escape closes and returns focus, an outside press closes, a press inside does not.
import { renderToString } from 'preact-render-to-string';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { createFixtureBackend } from '../backend/fixture';
import { FakeElement, installDom, tick } from '../genui/testdom';
import { L } from '../pages/shared/layoutStrings';
import { voiceViolations } from '../pages/testkit';
import { App } from './shell';

describe('the menu in the server render', () => {
  const html = renderToString(h(App, { backend: createFixtureBackend(), path: '/explore' }));
  const header = /<header[\s\S]*?<\/header>/.exec(html)?.[0] ?? '';

  it('the header has one menu button: named, closed, and pointing at the menu it controls', () => {
    const btn = /<button[^>]*data-control="menu"[^>]*>/.exec(header)?.[0] ?? '';
    expect(btn).toContain('type="button"');
    expect(btn).toContain(`aria-label="${L.menu.label}"`);
    expect(btn).toContain('aria-expanded="false"');
    expect(btn).toContain('aria-controls="brand-menu"');
    expect(header).toContain('id="brand-menu"');
  });

  it('the nav and theme switch are inside the menu, with a real button for the theme switch', () => {
    const menu = /<div[^>]*id="brand-menu"[\s\S]*?<\/header>/.exec(header)?.[0] ?? '';
    expect(menu).toContain('<nav');
    expect(menu).toMatch(/<button[^>]*data-control="theme"[^>]*aria-pressed="false"/);
    expect(menu).not.toContain('data-control="contrast"');
  });

  it('RV29, RV30: no demo label in the header; the GitHub link sits in the menu with the theme switch', () => {
    expect(header).not.toContain('data-demo-label');
    const menu = /<div[^>]*id="brand-menu"[\s\S]*?<\/header>/.exec(header)?.[0] ?? '';
    expect(menu).toMatch(/<a[^>]*data-link="github"/);
  });

  it('the menu words are plain and pass the voice rules', () => {
    expect(voiceViolations(L.menu.label)).toEqual([]);
  });
});

describe('the menu in the fake DOM', () => {
  let undo: () => void;
  let root: FakeElement;
  let focused: FakeElement | null;
  let docListeners: Map<string, ((e: unknown) => void)[]>;
  const g = globalThis as { MutationObserver?: unknown };
  const had = 'MutationObserver' in g;
  const prior = g.MutationObserver;

  beforeEach(async () => {
    undo = installDom();
    g.MutationObserver = class { observe() {} disconnect() {} };
    focused = null;
    (FakeElement.prototype as unknown as { focus(): void }).focus = function (this: FakeElement) { focused = this; };
    docListeners = new Map();
    const doc = globalThis.document as unknown as Record<string, unknown>;
    doc['documentElement'] = { dataset: {} };
    doc['addEventListener'] = (t: string, f: (e: unknown) => void) => docListeners.set(t, [...(docListeners.get(t) ?? []), f]);
    doc['removeEventListener'] = (t: string, f: (e: unknown) => void) => docListeners.set(t, (docListeners.get(t) ?? []).filter((x) => x !== f));
    (globalThis.window as unknown as { location: unknown }).location = { hash: '' };
    Object.assign(globalThis.window, { addEventListener() {}, removeEventListener() {} });
    root = new FakeElement('div', null);
    await act(async () => { render(h(App, { backend: createFixtureBackend(), path: '/insights' }), root as unknown as Element); await tick(10); });
  });
  afterEach(async () => {
    await act(async () => { render(null, root as unknown as Element); await tick(10); });
    delete (FakeElement.prototype as unknown as { focus?: unknown }).focus;
    if (had) g.MutationObserver = prior; else delete g.MutationObserver;
    undo();
  });

  const button = () => root.byAttr('data-control', 'menu')[0]!;
  const menu = () => root.byAttr('id', 'brand-menu')[0]!;
  const press = (el: FakeElement) => act(async () => { el.click(); await tick(0); });
  const outside = () => act(async () => {
    const target = root.byTag('footer')[0]!;
    for (const f of docListeners.get('pointerdown') ?? []) f({ type: 'pointerdown', target });
    await tick(0);
  });

  it('starts closed; the button opens it and a second press closes it, reporting the state each time', async () => {
    expect(button().getAttribute('aria-expanded')).toBe('false');
    expect(menu().getAttribute('data-open')).toBe('false');
    await press(button());
    expect(button().getAttribute('aria-expanded')).toBe('true');
    expect(menu().getAttribute('data-open')).toBe('true');
    await press(button());
    expect(button().getAttribute('aria-expanded')).toBe('false');
  });

  it('Escape closes it and returns focus to the button', async () => {
    await press(button());
    focused = null;
    await act(async () => { root.byAttr('data-control', 'theme')[0]!.key('Escape'); await tick(0); });
    expect(menu().getAttribute('data-open')).toBe('false');
    expect(button().getAttribute('aria-expanded')).toBe('false');
    expect(focused).toBe(button());
  });

  it('a press outside the header closes it; a press inside it does not', async () => {
    await press(button());
    await act(async () => {
      const target = root.byAttr('data-control', 'theme')[0]!;
      for (const f of docListeners.get('pointerdown') ?? []) f({ type: 'pointerdown', target });
      await tick(0);
    });
    expect(menu().getAttribute('data-open')).toBe('true');
    await outside();
    expect(menu().getAttribute('data-open')).toBe('false');
  });

  it('the outside-press listener is on the document only while the menu is open', async () => {
    expect(docListeners.get('pointerdown')?.length ?? 0).toBe(0);
    await press(button());
    expect(docListeners.get('pointerdown')?.length).toBe(1);
    await press(button());
    expect(docListeners.get('pointerdown')?.length ?? 0).toBe(0);
  });

  it('choosing a page closes it', async () => {
    await press(button());
    await press(root.byTag('nav')[0]!.byTag('a')[0]!);
    expect(menu().getAttribute('data-open')).toBe('false');
  });

  it('the switches still work from inside the menu and the menu stays open', async () => {
    await press(button());
    await press(root.byAttr('data-control', 'theme')[0]!);
    expect(root.byAttr('data-control', 'theme')[0]!.getAttribute('aria-pressed')).toBe('true');
    expect(menu().getAttribute('data-open')).toBe('true');
  });
});
