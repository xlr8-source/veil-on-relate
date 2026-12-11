// 17c: with a file open the footer names it on every page (owner #953: Insights must not call a visitor's file invented; FOLLOWUP-1204, Orbit
// ruling 3: no page may either, so the Fictional data line shows only while the demo is loaded). This renders the whole app, with a file open or
// not, and reads the footer as a visitor sees it.
import { h, render } from 'preact';
import { useEffect } from 'preact/hooks';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFixtureBackend } from '../backend/fixture';
import { fileOf, gz, withName, world } from '../byod/byod.testutil';
import { openFile, resetByod } from '../byod/loaded';
import { FakeElement, graphDouble, installDom } from '../genui/testdom';

vi.mock('../graph/GraphPanel', () => ({
  GraphPanel: (p: { onView?: (v: unknown) => void }) => {
    useEffect(() => { p.onView?.(graphDouble()); }, []);
    return h('div', { 'data-testid': 'graph-panel' });
  },
}));
const { App } = await import('./shell');

let undo: (() => void) | null = null;
let root: FakeElement | null = null;
beforeEach(() => {
  vi.useFakeTimers();
  undo = installDom();
  const g = globalThis as { MutationObserver?: unknown; matchMedia?: unknown };
  g.MutationObserver = class { observe() {} disconnect() {} };   // the landing hero watches data-theme; the fake DOM has none
  g.matchMedia = (q: string) => ({ matches: false, media: q, addEventListener: () => {}, removeEventListener: () => {} });
  (globalThis.document as unknown as { documentElement: unknown }).documentElement = { dataset: {} };
  (FakeElement.prototype as unknown as { focus(): void }).focus = function () {};
  Object.assign(globalThis.window, { history: { replaceState: () => {}, pushState: () => {} }, location: { hash: '' }, addEventListener: () => {}, removeEventListener: () => {} });
  resetByod();
});
afterEach(async () => {
  if (root) await act(async () => { render(null, root as unknown as Element); });
  root = null;
  resetByod();
  delete (FakeElement.prototype as unknown as { focus?: unknown }).focus;
  const g = globalThis as { MutationObserver?: unknown; matchMedia?: unknown };
  delete g.MutationObserver;
  delete g.matchMedia;
  vi.useRealTimers();
  undo?.();
});

/** Open a file (unless `open` is false: the demo), draw the whole app at `path`, and return the footer's data line and whether it carries the file name as its title. */
async function footerWithFileOpen(path: string, open = true) {
  const w = world();
  if (open) await act(async () => { await openFile(fileOf(gz(withName('visitor')), 'mine.jsonl.gz'), w.deps); await vi.advanceTimersByTimeAsync(50); });
  root = new FakeElement('div', null);
  await act(async () => { render(h(App, { backend: createFixtureBackend(), path }), root as unknown as Element); await vi.advanceTimersByTimeAsync(10); });
  await act(async () => { await vi.advanceTimersByTimeAsync(150); });
  const foot = root.byAttr('data-footer', 'data-label');
  expect(foot).toHaveLength(1);
  return { line: foot[0]!.text, titled: foot[0]!.attrs.has('title') };
}

describe('the footer data line, through the shell', () => {
  it('on a page that does not show the file (How it works) a file open names the file and never says Fictional data', async () => {
    const { line, titled } = await footerWithFileOpen('/how-it-works');
    expect(line).toBe('Your file: mine.jsonl.gz. Read in this tab; nothing leaves this machine.');
    expect(line).not.toContain('Fictional data');
    expect(titled).toBe(true);
  });
  it('on a page that does not show the file (How it works) the demo keeps the Fictional data line', async () => {
    const { line, titled } = await footerWithFileOpen('/how-it-works', false);
    expect(line).toMatch(/^Fictional data: /);
    expect(line).not.toContain('Your file');
    expect(titled).toBe(false);
  });
  it('on Insights it names the open file, the same line Explore shows, and never says the data is invented', async () => {
    const { line, titled } = await footerWithFileOpen('/insights');
    expect(line).toBe('Your file: mine.jsonl.gz. Read in this tab; nothing leaves this machine.');
    expect(line).not.toContain('Fictional data');
    expect(titled).toBe(true);
  });
  it('on Explore it names the open file', async () => {
    const { line, titled } = await footerWithFileOpen('/explore');
    expect(line).toBe('Your file: mine.jsonl.gz. Read in this tab; nothing leaves this machine.');
    expect(line).not.toContain('Fictional data');
    expect(titled).toBe(true);
  });
});
