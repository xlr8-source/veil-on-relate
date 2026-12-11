// OWNER-963 (owner #963), items 5 and 6 on the Explore page. Item 5: the strip over the graph is gone: no store line ("5003 companies"), no count chips, no Fictional data tag,
// no "Updates Explore and Insights. Read in this tab; nothing leaves this machine." line, no "Picture from..." / "Relate read ... nodes and links" line with its Cypher. The
// "Upload your .rl file" button stays. Item 6: a "?" button right of Save case opens the facts of the data that is loaded (the demo, or the file the visitor opened), and
// changes with it. The runtimes are fakes (byod.testutil), as in exploreByod.test.tsx.
import { h } from 'preact';
import { useEffect } from 'preact/hooks';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BackendContext } from '../../app/context';
import { createFixtureBackend } from '../../backend/fixture';
import { fileOf, gz, tiny, withName, world, type World } from '../../byod/byod.testutil';
import { backToDemo, openFile, resetByod } from '../../byod/loaded';
import { FakeElement, graphDouble, installDom } from '../../genui/testdom';
import { SourceLines } from '../shared/footer';

vi.mock('../../graph/GraphPanel', () => ({
  GraphPanel: (p: { onView?: (v: unknown) => void }) => {
    useEffect(() => { p.onView?.(graphDouble()); }, []);
    return h('div', { 'data-testid': 'graph-panel' });
  },
}));
const { Explore } = await import('./Explore');

let undo: (() => void) | null = null;
let root: FakeElement | null = null;
let w: World;
const phoneNow = (on: boolean): void => {
  (globalThis as unknown as { matchMedia: unknown }).matchMedia = (q: string) => ({ matches: on && q.includes('max-width: 40rem'), media: q, addEventListener: () => {}, removeEventListener: () => {} });
};
beforeEach(() => {
  phoneNow(false);
  vi.useFakeTimers();
  undo = installDom();
  (FakeElement.prototype as unknown as { focus(): void }).focus = function () {};
  Object.assign(globalThis.window, { history: { replaceState: () => {}, pushState: () => {} }, location: { hash: '#/explore' }, addEventListener: () => {}, removeEventListener: () => {} });
  w = world();
  resetByod();
});
afterEach(async () => {
  if (root) await act(async () => { (await import('preact')).render(null, root as unknown as Element); });
  root = null;
  resetByod();
  delete (FakeElement.prototype as unknown as { focus?: unknown }).focus;
  delete (globalThis as unknown as { matchMedia?: unknown }).matchMedia;
  vi.useRealTimers();
  undo?.();
});
async function mount(props: Record<string, unknown> = {}): Promise<FakeElement> {
  const { render } = await import('preact');
  root = new FakeElement('div', null);
  await act(async () => {
    render(h(BackendContext.Provider, { value: createFixtureBackend() }, h(Explore, { speech: null, ...props }), h(SourceLines, { repoUrl: null })), root as unknown as Element);
    await vi.advanceTimersByTimeAsync(5);
  });
  await act(async () => { await vi.advanceTimersByTimeAsync(50); });
  return root;
}
/** The text under `el`, leaving out the facts box (it is in the DOM, hidden, until the "?" button opens it). */
function textWithoutBox(el: FakeElement): string {
  return el.childNodes.map((c) => (c instanceof FakeElement ? (c.getAttribute('data-facts') === 'popover' ? '' : textWithoutBox(c)) : c.textContent)).join(' ');
}
const fact = (r: FakeElement, key: string) => r.byAttr('data-facts', key)[0]?.text ?? null;
const openIt = async (r: FakeElement, file = 'mine.jsonl.gz') => {
  await act(async () => { await openFile(fileOf(gz(withName('visitor')), file), w.deps); await vi.advanceTimersByTimeAsync(50); });
  await act(async () => { await vi.advanceTimersByTimeAsync(50); });
  return r;
};
const WORDS = [/Updates Explore and Insights/, /Read in this tab; nothing leaves/, /Demo data: /, /\d[\d,]* companies, /, /counted by Relate/, /Picture from the snapshot/, /Relate read [\d,]+ nodes/, /Cypher/];

describe('item 5: the strip over the graph is gone', () => {
  it('wide: the head holds the tabs, the Save case group (with Upload your .rl file and the "?") and the chat toggle, and nothing else', async () => {
    const r = await mount();
    const head = r.byClass('explore-stage-head')[0]!;
    for (const cls of ['explore-store-group', 'explore-store', 'explore-read', 'explore-counts', 'explore-data-label']) expect(r.byClass(cls), cls).toHaveLength(0);
    for (const [name, value] of [['data-explore', 'store'], ['data-explore', 'graph-read'], ['data-explore', 'counts'], ['data-data-label', 'tag'], ['data-byod', 'privacy']] as const) expect(r.byAttr(name, value), `${name}=${value}`).toHaveLength(0);
    // every word the head and the stage draw, except the facts box (hidden until the "?" opens it), says none of the strip's words
    const stageWords = textWithoutBox(r.byClass('explore-stage')[0]!);
    for (const rx of WORDS) expect(stageWords).not.toMatch(rx);
    expect(head.byClass('explore-save')[0]!.byAttr('data-control', 'open-data')[0]!.text).toBe('Upload your .rl file');
    expect(head.byAttr('data-control', 'chat-toggle')).toHaveLength(1);
  });

  it('the Upload button no longer points at a privacy line that is not there (no aria-describedby to nothing)', async () => {
    const r = await mount();
    const b = r.byAttr('data-control', 'open-data')[0]!;
    expect(b.getAttribute('aria-describedby')).toBeNull();
    expect(r.byAttr('id', 'open-data-privacy')).toHaveLength(0);
  });

  it('the footer line at the very bottom stays (the one line the owner keeps)', async () => {
    const r = await mount();
    expect(r.byAttr('data-footer', 'data-label')[0]!.text).toMatch(/^Fictional data: /);
  });

  it('phone: the sheet head holds no store line, read line or data label either; the "?" is in the sheet bar with the tabs and Save case', async () => {
    phoneNow(true);
    const r = await mount();
    for (const key of ['subtitle', 'subline']) expect(r.byAttr('data-sheet', key), key).toHaveLength(0);
    expect(r.byClass('sheet-data-label')).toHaveLength(0);
    expect(r.byClass('explore-counts')).toHaveLength(0);
    expect(r.byClass('explore-save')[0]!.byAttr('data-control', 'data-facts')).toHaveLength(1);
    expect(r.byClass('explore-save')[0]!.byAttr('data-control', 'open-data')).toHaveLength(1);
    expect(r.byClass('explore-byod')[0]!.byAttr('data-byod', 'privacy')).toHaveLength(0);
  });

  it('while a file opens, its status still shows in the row (the strip went, the status and the error did not)', async () => {
    const r = await mount();
    expect(r.byClass('explore-byod')).toHaveLength(1);
    expect(r.byClass('explore-byod')[0]!.byAttr('data-byod', 'open')).toHaveLength(1);
  });
});

describe('item 6: the "?" button next to Save case', () => {
  it('is right of Save case in the head, an icon button named "About this data", closed at first', async () => {
    const r = await mount();
    const group = r.byClass('explore-save')[0]!;
    const buttons = group.byTag('button').map((b) => b.getAttribute('data-control')).filter(Boolean);
    expect(buttons.slice(0, 2)).toEqual(['save-case', 'data-facts']);
    const b = r.byAttr('data-control', 'data-facts')[0]!;
    expect(b.getAttribute('aria-label')).toBe('About this data');
    expect(b.getAttribute('aria-expanded')).toBe('false');
    expect(r.byAttr('data-facts', 'popover')[0]!.attrs.has('hidden')).toBe(true);
  });

  it('the demo: its file name, Fictional data, the store\'s figures (the fixture holds 6 companies and 8 control links), the privacy line', async () => {
    const r = await mount();
    expect(fact(r, 'name')).toBe('relate-demo.rl');
    expect(fact(r, 'fictional')).toBe('Fictional data');
    expect(fact(r, 'companies')).toBe('6');
    expect(fact(r, 'links')).toBe('8');
    expect(fact(r, 'read')).toBe('Not counted yet');   // Relate has not counted it in this tab here
    expect(fact(r, 'privacy')).toBe('Read in this tab. Nothing leaves this machine.');
  });

  it('a file opened: the facts say the file\'s name and figures, never Fictional data; Back to the demo says the demo\'s again', async () => {
    const r = await mount();
    const demo = ['companies', 'people', 'entities', 'links'].map((k) => fact(r, k));
    await openIt(r);
    expect(fact(r, 'name')).toBe('mine.jsonl.gz');
    expect(r.byAttr('data-facts', 'fictional')).toHaveLength(0);
    expect(fact(r, 'companies')).toBe(String(tiny.counts.nodes.Company));
    expect(fact(r, 'links')).toBe(String(tiny.counts.rels.CONTROLS));
    expect(fact(r, 'privacy')).toBe('Read in this tab. Nothing leaves this machine.');
    expect(r.byAttr('data-facts', 'popover')[0]!.text).not.toContain('Fictional');
    await act(async () => { await backToDemo(w.deps); await vi.advanceTimersByTimeAsync(50); });
    await act(async () => { await vi.advanceTimersByTimeAsync(50); });
    expect(fact(r, 'name')).toBe('relate-demo.rl');
    expect(fact(r, 'fictional')).toBe('Fictional data');
    expect(['companies', 'people', 'entities', 'links'].map((k) => fact(r, k))).toEqual(demo);
  });

  it('a long file name is cut in the box and whole in its title', async () => {
    const r = await mount();
    const name = `${'a-very-long-file-name-'.repeat(4)}.rl`;
    await openIt(r, name);
    const shown = r.byAttr('data-facts', 'name')[0]!;
    expect(shown.text).toBe(`${name.slice(0, 31)}…`);
    expect(shown.getAttribute('title')).toBe(name);
  });

  it('on a phone the same box opens from the sheet bar, and a file changes it the same way', async () => {
    phoneNow(true);
    const r = await mount();
    expect(fact(r, 'name')).toBe('relate-demo.rl');
    await openIt(r);
    expect(fact(r, 'name')).toBe('mine.jsonl.gz');
    expect(r.byAttr('data-facts', 'fictional')).toHaveLength(0);
  });
});
