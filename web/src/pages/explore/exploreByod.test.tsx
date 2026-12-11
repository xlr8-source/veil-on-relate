// 17c on the page: Explore mounts "Upload your .rl file" in the top bar beside Save case (in the sheet bar on a phone); with a file open it names the file, shows the file's own
// figures in the facts box (the "?" button, OWNER-963, which replaced the store line over the graph), drops the fictional-data mark, and everything returns on Back to the demo.
// The upload transport is faked. The Trace regression uses real Relate reads from the second sample.
import { readFileSync } from 'node:fs';
import { h } from 'preact';
import { useEffect } from 'preact/hooks';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BackendContext } from '../../app/context';
import { createFixtureBackend } from '../../backend/fixture';
import type { Backend } from '../../backend/types';
import { fileOf, gz, tiny, withName, world, type World } from '../../byod/byod.testutil';
import { backToDemo, backToFile, openFile, resetByod } from '../../byod/loaded';
import { openBundleInMemory, SECOND_RL } from '../../byod/secondDemo.testutil';
import { FakeElement, graphDouble, installDom } from '../../genui/testdom';
import { readTabProjection } from '../../graph/tabData';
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
// The phone breakpoint, switched per test: false is the wide layout, true puts the chat in the bottom sheet (its head holds the data label).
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
async function mount(props: Record<string, unknown> = {}, backend: Backend = createFixtureBackend()): Promise<FakeElement> {
  const { render } = await import('preact');
  root = new FakeElement('div', null);
  await act(async () => {
    // the shell draws the footer below the page; here it sits beside Explore so one tree shows both strings
    render(h(BackendContext.Provider, { value: backend }, h(Explore, { speech: null, ...props }), h(SourceLines, { repoUrl: null })), root as unknown as Element);
    await vi.advanceTimersByTimeAsync(5);
  });
  await act(async () => { await vi.advanceTimersByTimeAsync(50); });
  return root;
}
const fact = (r: FakeElement, key: string) => r.byAttr('data-facts', key)[0]?.text ?? '';
/** 1 while the facts box says Fictional data (the demo), 0 on a file. The head and the sheet carry no data tag of their own any more. */
const tag = (r: FakeElement) => r.byAttr('data-facts', 'fictional').length;

describe('Explore with Upload your .rl file', () => {
  it('Trace lists the uploaded file companies and finds Tarnholt Chandlery Ltd', async () => {
    // Relate reads the real fixture. The BYOD test transport stands in for the browser Worker.
    const bytes = new Uint8Array(readFileSync(SECOND_RL));
    vi.useRealTimers();
    Object.assign(globalThis.window, { performance: globalThis.performance });
    const { rt, db, counts } = await openBundleInMemory(bytes);
    vi.useFakeTimers();
    w.counts = counts;
    const state = rt.state();
    if (state.s !== 'ready') throw new Error('The second demo runtime did not open.');
    w.deps.project = () => readTabProjection(rt, state.store);
    const makeRuntime = w.deps.runtime;
    w.deps.runtime = (descriptor, base) => ({ ...makeRuntime(descriptor, base), fixed: rt.fixed });
    const paint = (action: () => void | Promise<void>) => act(async () => { await action(); await vi.advanceTimersByTimeAsync(100); });
    const r = await mount();
    try {
      const file = fileOf(bytes, 'second-demo.rl');
      await paint(() => openFile(file, w.deps));
      await paint(() => { r.byAttr('id', 'explore-tab-relate')[0]!.click(); });
      const report = () => r.byAttr('data-report')[0]!;
      expect(r.byAttr('data-control', 'file-menu')[0]?.text).toBe('second-demo.rl');
      expect(report().getAttribute('data-subject')).toBe('');
      const browsers = report().byAttr('aria-label', 'Browse companies');
      expect(browsers, 'company list shown immediately after the upload').toHaveLength(1);
      const chooser = browsers[0]!;
      expect(chooser.text).toContain('647');  // OWNER-998B: the 1,000-node second sample (was 7,000 companies)
      const firstRow = () => chooser.byTag('li')[0]?.text;
      const firstByName = firstRow();
      expect(firstByName).toBeTruthy();
      await paint(() => { chooser.byTag('button').find(button => button.text === 'Next')!.click(); });
      expect(firstRow()).toBeTruthy();
      expect(firstRow()).not.toBe(firstByName);
      await paint(() => { chooser.byTag('select')[0]!.fire('change', { currentTarget: { value: 'number' } }); });
      expect(firstRow()).toContain('Tarnholt Marine Group Plc');
      expect(firstRow()).toContain('ZZ070001');

      const pick = async (name: string, kind: string) => {
        const field = report().byAttr('type', 'search')[0]!;
        await paint(() => { field.fire('input', { currentTarget: { value: name } }); });
        const matches = report().byAttr('aria-label', 'Matching subjects')[0]!;
        const hit = matches.byTag('button').find(button => button.text === `${name} ${kind}`);
        expect(hit?.text).toBe(`${name} ${kind}`);
        await paint(() => { hit!.click(); });
        await act(async () => { await vi.advanceTimersByTimeAsync(100); });
        expect(report().byTag('h2')[0]?.text).toBe(name);
        expect(report().byAttr('data-read-mode', 'ro_built')).toHaveLength(1);
      };
      await pick('Tarnholt Chandlery Ltd', 'Company');
      expect(report().byAttr('data-report-section', 'C4')[0]?.text).toContain('Valdrake Trust Anstalt');
      await pick('Dunvarrow M.', 'Person');
      expect(report().byAttr('data-report-section', 'P2')[0]?.getAttribute('data-status')).toBe('ok');

      const back = () => { report().byAttr('data-report-back')[0]!.click(); };
      await paint(back);
      expect(report().byTag('h2')[0]?.text).toBe('Tarnholt Chandlery Ltd');
      await paint(back);
      const firstCompany = report().byAttr('aria-label', 'Browse companies')[0]!.byTag('li')[0]!.byTag('button')[0]!;
      const companyName = firstCompany.byTag('span')[0]?.text;
      expect(companyName).toBeTruthy();
      await paint(() => { firstCompany.click(); });
      expect(report().byTag('h2')[0]?.text).toBe(companyName);
    } finally {
      await rt.close();
      db.free();
    }
  }, 240_000);

  // Owner Round 1 (#486): no band between the site header and the graph. Owner #953: the button is one control in the top bar, in the Save case group beside Save case
  // and New case. OWNER-963: the privacy line that sat in the row under the bar is gone (the facts box says it); the row is left for the status and the plain error.
  it('mounts the one button in the Save case group of the graph head, the row (status and error only) under it, never as a band above the stage', async () => {
    const r = await mount();
    const head = r.byClass('explore-stage-head')[0]!;
    expect(r.byAttr('data-control', 'open-data')).toHaveLength(1);
    expect(head.byClass('explore-save')[0]!.byAttr('data-control', 'open-data')).toHaveLength(1);
    expect(head.byClass('explore-save')[0]!.byAttr('data-control', 'open-data')[0]!.text).toBe('Upload your .rl file');
    expect(r.byClass('explore-byod')).toHaveLength(1);
    expect(head.byClass('explore-byod')).toHaveLength(1);
    expect(head.byClass('explore-byod')[0]!.byAttr('data-control', 'open-data')).toHaveLength(0);
    expect(r.byAttr('data-byod', 'privacy')).toHaveLength(0);
    const section = r.byClass('explore-graph')[0]!;
    expect(section.childNodes[0]).toBe(r.byClass('explore-stage')[0]!);   // the stage is the section's first child: nothing sits between the header and the graph
    expect(fact(r, 'name')).toBe('relate-demo.rl');
    expect(tag(r)).toBe(1);
  });
  it('on a phone the one button is in the sheet bar beside Save case, the row is in the sheet, and the graph section holds no row above the stage', async () => {
    phoneNow(true);
    const r = await mount();
    expect(r.byAttr('data-control', 'open-data')).toHaveLength(1);
    expect(r.byClass('explore-chat')[0]!.byClass('explore-save')[0]!.byAttr('data-control', 'open-data')).toHaveLength(1);
    expect(r.byClass('explore-byod')).toHaveLength(1);
    expect(r.byClass('explore-chat')[0]!.byClass('explore-byod')).toHaveLength(1);
    expect(r.byAttr('data-byod', 'privacy')).toHaveLength(0);
    expect(r.byClass('explore-graph')[0]!.byClass('explore-byod')).toHaveLength(0);
  });
  it('OWNER-985: on a phone the sheet bar has no room for a sixth 44 px button, so the switch (Back to the demo, then Back to the file) is in the row under the bar, never in the bar', async () => {
    phoneNow(true);
    const r = await mount();
    const bar = () => r.byClass('explore-chat')[0]!.byClass('explore-save')[0]!;
    const row = () => r.byClass('explore-chat')[0]!.byClass('explore-byod')[0]!;
    await act(async () => { await openFile(fileOf(gz(withName('visitor')), 'mine.jsonl.gz'), w.deps); await vi.advanceTimersByTimeAsync(50); });
    expect(bar().byAttr('data-control', 'file-menu')).toHaveLength(1);
    expect(bar().byAttr('data-control', 'back-to-demo')).toHaveLength(0);
    expect(row().byAttr('data-control', 'back-to-demo')).toHaveLength(1);
    await act(async () => { row().byAttr('data-control', 'back-to-demo')[0]!.click(); await vi.advanceTimersByTimeAsync(50); });
    expect(bar().byAttr('data-control', 'open-data')).toHaveLength(1);
    expect(bar().byAttr('data-control', 'back-to-file')).toHaveLength(0);
    expect(row().byAttr('data-control', 'back-to-file')).toHaveLength(1);
    expect(r.byAttr('data-control', 'back-to-file')).toHaveLength(1);
  });
  it('OWNER-985: on a wide screen the switch is in the bar beside the file button and the row holds none', async () => {
    const r = await mount();
    await act(async () => { await openFile(fileOf(gz(withName('visitor')), 'mine.jsonl.gz'), w.deps); await vi.advanceTimersByTimeAsync(50); });
    expect(r.byClass('explore-stage-head')[0]!.byClass('explore-save')[0]!.byAttr('data-control', 'back-to-demo')).toHaveLength(1);
    expect(r.byClass('explore-byod')[0]!.byAttr('data-control', 'back-to-demo')).toHaveLength(0);
  });
  it('puts one filename button beside Save case while a file is open', async () => {
    const r = await mount();
    await act(async () => { await openFile(fileOf(gz(withName('visitor')), 'mine.jsonl.gz'), w.deps); await vi.advanceTimersByTimeAsync(50); });
    const toolbar = r.byClass('explore-stage-head')[0]!.byClass('explore-save')[0]!;
    expect(toolbar.byAttr('data-control', 'file-menu')[0]?.text).toBe('mine.jsonl.gz');
    expect(r.byAttr('data-control', 'file-menu')).toHaveLength(1);
    expect(r.byClass('explore-byod')[0]!.text).toBe('');
  });

  it('puts the file-only note inside Ask; a door with no key draws no send line (REVIEW-1205-F P2-1)', async () => {
    const r = await mount();
    expect(r.byAttr('data-byod', 'ai-note')).toHaveLength(0);
    expect(r.byAttr('data-byod', 'ai-send')).toHaveLength(0);
    await act(async () => { await openFile(fileOf(gz(withName('visitor')), 'mine.jsonl.gz'), w.deps); await vi.advanceTimersByTimeAsync(50); });
    const ask = r.byAttr('role', 'tabpanel')[0]!;
    const notes = ask.byAttr('data-byod', 'ai-note');
    expect(notes.map((note) => note.text)).toEqual(['Trace runs on your file. The worked examples and recorded answers in Ask are from the demo.']);
    // The fixture door takes no key and no live Ask on the file, so "your questions send results ... with your key" would be untrue here (owner rule #1046, RV31).
    expect(ask.byAttr('data-byod', 'ai-send')).toHaveLength(0);
    expect(r.byAttr('data-byod', 'ai-note')).toEqual(notes);
  });

  it('a door that takes the visitor key says once, with no vendor name, what a question about the file sends (REVIEW-1205-F P2-1)', async () => {
    const { createKeyStore } = await import('../../agent/keyStore');
    const keyed = { ...createFixtureBackend(), keys: createKeyStore() };
    const r = await mount({}, keyed);
    expect(r.byAttr('data-byod', 'ai-send')).toHaveLength(0);   // no file yet
    await act(async () => { await openFile(fileOf(gz(withName('visitor')), 'mine.jsonl.gz'), w.deps); await vi.advanceTimersByTimeAsync(50); });
    const sends = r.byAttr('role', 'tabpanel')[0]!.byAttr('data-byod', 'ai-send');
    expect(sends).toHaveLength(1);
    expect(sends[0]!.text).toBe('Questions about your file send query results to the AI provider you chose, with your key.');
    expect(sends[0]!.text).not.toMatch(/anthropic|claude|haiku|openai/i);
  });

  it('with a file open: the file is named, the facts box says the file with its own figures, and the fictional-data mark is gone; Back to the demo restores all three', async () => {
    const r = await mount();
    const demoFacts = [fact(r, 'name'), fact(r, 'companies'), fact(r, 'links')];
    await act(async () => { await openFile(fileOf(gz(withName('visitor')), 'mine.jsonl.gz'), w.deps); await vi.advanceTimersByTimeAsync(50); });
    await act(async () => { await vi.advanceTimersByTimeAsync(50); });   // the new backend's Health arrives after the re-render
    expect(r.byAttr('data-control', 'file-menu')[0]?.text).toBe('mine.jsonl.gz');
    expect([fact(r, 'name'), fact(r, 'companies'), fact(r, 'links')]).toEqual(['mine.jsonl.gz', String(tiny.counts.nodes.Company), String(tiny.counts.rels.CONTROLS)]);
    expect(tag(r)).toBe(0);
    await act(async () => { await backToDemo(w.deps); await vi.advanceTimersByTimeAsync(50); });
    await act(async () => { await vi.advanceTimersByTimeAsync(50); });
    expect(r.byAttr('data-control', 'file-menu')).toHaveLength(0);
    expect([fact(r, 'name'), fact(r, 'companies'), fact(r, 'links')]).toEqual(demoFacts);
    expect(tag(r)).toBe(1);
  });
  it('OWNER-985: Back to the demo keeps the file out of sight (demo facts and footer, the file named only on the button beside Upload); Back to the file shows the file again with no picker', async () => {
    const r = await mount();
    const foot = () => r.byAttr('data-footer', 'data-label')[0]!;
    const demoFacts = [fact(r, 'name'), fact(r, 'companies'), fact(r, 'links')];
    const demoFoot = foot().text;
    await act(async () => { await openFile(fileOf(gz(withName('visitor')), 'mine.jsonl.gz'), w.deps); await vi.advanceTimersByTimeAsync(50); });
    await act(async () => { await vi.advanceTimersByTimeAsync(50); });
    const fileFacts = [fact(r, 'name'), fact(r, 'companies'), fact(r, 'links')];
    expect(fileFacts[0]).toBe('mine.jsonl.gz');
    const toolbar = r.byClass('explore-stage-head')[0]!.byClass('explore-save')[0]!;
    expect(toolbar.byAttr('data-control', 'back-to-demo')).toHaveLength(1);   // beside the file button, in the same group of the bar
    await act(async () => { toolbar.byAttr('data-control', 'back-to-demo')[0]!.click(); await vi.advanceTimersByTimeAsync(50); });
    await act(async () => { await vi.advanceTimersByTimeAsync(50); });
    expect([fact(r, 'name'), fact(r, 'companies'), fact(r, 'links')]).toEqual(demoFacts);   // D-93: the demo's own numbers, nothing of the file
    expect(tag(r)).toBe(1);
    expect(foot().text).toBe(demoFoot);
    expect(r.text.split('mine.jsonl.gz')).toHaveLength(2);   // the file's name is on the Back to the file button and nowhere else
    expect(toolbar.byAttr('data-control', 'open-data')).toHaveLength(1);
    expect(toolbar.byAttr('data-control', 'back-to-file')[0]?.text).toBe('Back to mine.jsonl.gz');
    await act(async () => { await backToFile(w.deps); await vi.advanceTimersByTimeAsync(50); });
    await act(async () => { await vi.advanceTimersByTimeAsync(50); });
    expect([fact(r, 'name'), fact(r, 'companies'), fact(r, 'links')]).toEqual(fileFacts);
    expect(tag(r)).toBe(0);
    expect(foot().text).toBe('Your file: mine.jsonl.gz. Read in this tab; nothing leaves this machine.');
    expect(r.byAttr('data-control', 'back-to-file')).toHaveLength(0);
    expect(r.byAttr('data-control', 'back-to-demo')).toHaveLength(1);
  });
  it('with a file open the footer sentence says Your file, not Fictional data, and the phone sheet carries no label of its own; Back to the demo brings the fictional line back unchanged', async () => {
    phoneNow(true);
    const r = await mount();
    const foot = () => r.byAttr('data-footer', 'data-label')[0]!;
    const demoFoot = foot().text;
    expect(demoFoot).toMatch(/^Fictional data: /);
    expect(r.byClass('sheet-data-label')).toHaveLength(0);   // OWNER-963: the sheet head no longer says the data line; the footer at the bottom does
    await act(async () => { await openFile(fileOf(gz(withName('visitor')), 'mine.jsonl.gz'), w.deps); await vi.advanceTimersByTimeAsync(50); });
    await act(async () => { await vi.advanceTimersByTimeAsync(50); });
    expect(foot().text).toBe('Your file: mine.jsonl.gz. Read in this tab; nothing leaves this machine.');
    expect(r.byClass('sheet-data-label')).toHaveLength(0);
    expect(r.byAttr('data-data-label', 'tag')).toHaveLength(0);
    expect(r.text).not.toContain('Fictional data');
    await act(async () => { await backToDemo(w.deps); await vi.advanceTimersByTimeAsync(50); });
    await act(async () => { await vi.advanceTimersByTimeAsync(50); });
    expect(foot().text).toBe(demoFoot);
    expect(foot().attrs.has('title')).toBe(false);
  });
  it('FOLLOWUP-1204: the footer alone (SourceLines with nothing passed) names the open file, with the file name as its title, and says Fictional data again on Back to the demo', async () => {
    const { render } = await import('preact');
    root = new FakeElement('div', null);
    await act(async () => { render(h(SourceLines, { repoUrl: null }), root as unknown as Element); await vi.advanceTimersByTimeAsync(5); });
    const foot = () => (root as FakeElement).byAttr('data-footer', 'data-label')[0]!;
    expect(foot().text).toMatch(/^Fictional data: /);
    await act(async () => { await openFile(fileOf(gz(withName('visitor')), 'mine.jsonl.gz'), w.deps); await vi.advanceTimersByTimeAsync(50); });
    await act(async () => { await vi.advanceTimersByTimeAsync(50); });
    expect(foot().text).toBe('Your file: mine.jsonl.gz. Read in this tab; nothing leaves this machine.');
    expect(foot().attrs.get('title')).toBe('mine.jsonl.gz');
    await act(async () => { await backToDemo(w.deps); await vi.advanceTimersByTimeAsync(50); });
    await act(async () => { await vi.advanceTimersByTimeAsync(50); });
    expect(foot().text).toMatch(/^Fictional data: /);
    expect(foot().attrs.has('title')).toBe(false);
  });
  it('a long file name is cut with an ellipsis in the footer and in the facts box, and the full name is in the title attribute of both', async () => {
    const r = await mount();
    const name = `${'a-very-long-file-name-'.repeat(4)}.jsonl.gz`;
    await act(async () => { await openFile(fileOf(gz(withName('visitor')), name), w.deps); await vi.advanceTimersByTimeAsync(50); });
    await act(async () => { await vi.advanceTimersByTimeAsync(50); });
    const cut = `${name.slice(0, 31)}\u2026`;
    const foot = r.byAttr('data-footer', 'data-label')[0]!;
    expect(foot.text).toBe(`Your file: ${cut}. Read in this tab; nothing leaves this machine.`);
    expect(foot.attrs.get('title')).toBe(name);
    const shown = r.byAttr('data-facts', 'name')[0]!;
    expect(shown.text).toBe(cut);
    expect(shown.attrs.get('title')).toBe(name);
  });
  it('R3-FIX2-1203 (Opus P3): the ownership report of the visitor\'s own file does not say Fictional data, in its tag or its foot line; the demo report does, and says it again after Back to the demo', async () => {
    const r = await mount({ mode: 'relate' });   // Without AI opens on the ownership report
    const report = () => r.byAttr('data-report')[0]!;
    expect(report().byAttr('data-data-label', 'tag')).toHaveLength(1);
    expect(report().text).toContain('Fictional data');
    await act(async () => { await openFile(fileOf(gz(withName('visitor')), 'mine.jsonl.gz'), w.deps); await vi.advanceTimersByTimeAsync(50); });
    await act(async () => { await vi.advanceTimersByTimeAsync(50); });
    expect(r.byAttr('data-control', 'file-menu')).toHaveLength(1);
    expect(report()).toBeDefined();   // the report is still drawn on the file's graph
    expect(report().byAttr('data-data-label', 'tag')).toHaveLength(0);
    expect(report().text).not.toContain('Fictional data');
    await act(async () => { await backToDemo(w.deps); await vi.advanceTimersByTimeAsync(50); });
    await act(async () => { await vi.advanceTimersByTimeAsync(50); });
    expect(report().byAttr('data-data-label', 'tag')).toHaveLength(1);
    expect(report().text).toContain('Fictional data');
  });
});
