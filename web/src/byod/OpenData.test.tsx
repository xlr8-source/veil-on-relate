// "Upload your .rl file" (17c, renamed #953) and the file actions, as a page mounts them: what the visitor reads and what each control does.
// The button (FileControl) sits in the page's top bar beside Save case; the row (OpenData) holds the status and the plain error. OWNER-963 (owner #963): the quiet privacy line under the button is gone; what the file does and where it stays is said in the facts box behind the "?" button (DataFacts.test.tsx).
import { h } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLoadedRuntime } from '../core/relate';
import { FakeElement, installDom } from '../genui/testdom';
import { voiceViolations } from '../pages/testkit';
import { fileOf, gz, withName, world, type World } from './byod.testutil';
import { byodState, openFile, resetByod } from './loaded';
import { FileControl, OpenData } from './OpenData';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { BYOD, CLONE_LINE } from './strings';

let undo: (() => void) | null = null;
let root: FakeElement | null = null;
let w: World;
// The button calls backToFile() with the page's own dependencies (a real worker); the test hands it the fake world's, as it hands them to openFile.
vi.mock('./loaded', async (importOriginal) => {
  const real = await importOriginal<typeof import('./loaded')>();
  return { ...real, backToFile: () => real.backToFile(w.deps) };
});
beforeEach(() => { undo = installDom(); w = world(); resetByod(); });
afterEach(async () => {
  if (root) await act(async () => { (await import('preact')).render(null, root as unknown as Element); });
  root = null;
  resetByod();
  setLoadedRuntime(null);
  undo?.();
});
async function mount(switchInRow = false) {
  const { render } = await import('preact');
  root = new FakeElement('div', null);
  await act(async () => { render(h('div', null, h(FileControl, { switchInRow }), h(OpenData, { switchInRow })), root as unknown as Element); });
  return root;
}
const by = (r: FakeElement, control: string) => r.byAttr('data-control', control)[0];
const textOf = (r: FakeElement, key: string) => r.byAttr('data-byod', key).map((e) => e.text);
/** The one group (row) the file controls are drawn in: Upload or the file button, and the button beside it. */
const groupOf = (el: FakeElement | undefined): FakeElement | null => {
  for (let n = el?.parentNode as FakeElement | null; n; n = n.parentNode as FakeElement | null) if (n.className.split(' ').includes('open-data-group')) return n;
  return null;
};

describe('before a file is open', () => {
  it('shows the Upload your .rl file button and nothing else: no privacy line, no loaded-file line, no status (OWNER-963)', async () => {
    const r = await mount();
    expect(by(r, 'open-data')?.text).toBe('Upload your .rl file');
    expect(by(r, 'open-data')?.getAttribute('type')).toBe('button');
    expect(textOf(r, 'privacy')).toEqual([]);
    expect(r.byAttr('data-byod', 'open')[0]!.childNodes).toHaveLength(0);   // an empty row: nothing is drawn for it
    expect(r.text).not.toMatch(/Updates Explore and Insights|nothing leaves this machine/i);
    expect(by(r, 'file-menu')).toBeUndefined();
    expect(by(r, 'replace-file')).toBeUndefined();
  });
  it('the button\'s name is its text and its tooltip; it points at no description (the line it used to point at is gone), and the row holds no button of its own', async () => {
    const r = await mount();
    expect(r.byAttr('data-byod', 'open')[0]!.byAttr('data-control', 'open-data')).toHaveLength(0);
    expect('privacy' in BYOD).toBe(false);
    expect(by(r, 'open-data')?.getAttribute('title')).toBe(BYOD.open);
    expect(by(r, 'open-data')?.getAttribute('aria-describedby')).toBeNull();
    expect(r.byAttr('id', 'open-data-privacy')).toHaveLength(0);
  });
  it('the old name is gone from every word of the feature', () => {
    expect(JSON.stringify(BYOD)).not.toContain('Open your data');
    expect(BYOD.open).toBe('Upload your .rl file');
  });
  it('the page holds no file field: pressing the button makes one, for one file, and a pick on it opens the file', async () => {
    const r = await mount();
    expect(r.byTag('input')).toHaveLength(0);
    const made: FakeElement[] = [];
    const doc = globalThis.document as unknown as { createElement(tag: string): FakeElement };
    const create = doc.createElement.bind(doc);
    doc.createElement = (tag) => { const e = create(tag); if (tag === 'input') made.push(e); return e; };
    await act(async () => { by(r, 'open-data')!.fire('click'); });
    expect(made).toHaveLength(1);
    const input = made[0]! as unknown as { type: string; accept: string; files?: unknown[] } & FakeElement;
    expect([input.type, input.accept.includes('.gz'), input.accept.split(',').includes('.rl')]).toEqual(['file', true, true]);
    expect(r.byTag('input')).toHaveLength(0);
    // the page uses the real deps: this runtime has no Worker, so Relate cannot open the file, and the pick ends in the plain message (awaited, so it cannot leak into the next test)
    input.files = [fileOf(gz(withName('visitor')), 'picked.jsonl.gz')];
    await act(async () => {
      input.fire('change');
      for (let i = 0; i < 300 && (byodState().error === null || byodState().busy); i++) await new Promise((x) => setTimeout(x, 10));
    });
    expect(byodState()).toMatchObject({ busy: false, loaded: null, error: BYOD.startFailed });
  });
  it('a refused file shows its plain message in an alert and the button stays', async () => {
    const r = await mount();
    await act(async () => { await openFile(fileOf(new Uint8Array([1, 2, 3, 4])), w.deps); });
    const err = r.byAttr('data-byod', 'error')[0]!;
    expect(err.text).toBe(BYOD.file.notPack);
    expect(err.getAttribute('role')).toBe('alert');
    expect(by(r, 'open-data')).toBeDefined();
  });
  it('shows a status line while a file is being opened and disables the button', async () => {
    const r = await mount();
    w.next = 'hang';
    let p: Promise<void> | null = null;
    await act(async () => { p = openFile(fileOf(gz(withName('visitor'))), w.deps); for (let i = 0; i < 300 && w.made.length === 0; i++) await new Promise((x) => setTimeout(x, 10)); });
    expect(textOf(r, 'working')).toEqual([BYOD.working]);
    expect(by(r, 'open-data')?.getAttribute('disabled')).not.toBeNull();
    await act(async () => { const { backToDemo } = await import('./loaded'); await backToDemo(w.deps); await p; });
  });
});

describe('with a file open', () => {
  async function withFile(name: string, switchInRow = false) {
    const r = await mount(switchInRow);
    await act(async () => { await openFile(fileOf(gz(withName('visitor')), name), w.deps); });
    return r;
  }
  it('shows one filename button with the Save case style and the actions initially closed', async () => {
    const r = await withFile('my-data.jsonl.gz');
    const button = by(r, 'file-menu');
    expect(button?.text).toBe('my-data.jsonl.gz');
    expect(button?.className).toContain('explore-save-btn');
    expect(button?.getAttribute('aria-expanded')).toBe('false');
    expect(by(r, 'replace-file')).toBeUndefined();
    expect(by(r, 'open-data')).toBeUndefined();
  });
  it('OWNER-985: Back to the demo is its own button beside the file button, in the same group and the same style, and the disclosure holds only Replace file', async () => {
    const r = await withFile('my-data.jsonl.gz');
    const file = by(r, 'file-menu')!;
    const back = by(r, 'back-to-demo')!;
    expect(back.text).toBe('Back to the demo');
    expect(back.getAttribute('type')).toBe('button');
    expect(back.className).toBe('explore-save-btn');
    expect(back.className).toBe(file.className);
    expect(groupOf(back)).not.toBeNull();
    expect(groupOf(back)).toBe(groupOf(file));
    await act(async () => { file.click(); });
    const menu = r.byClass('open-data-menu')[0]!;
    expect(menu.byAttr('data-control', 'replace-file')).toHaveLength(1);
    expect(menu.byAttr('data-control', 'back-to-demo')).toHaveLength(0);
    expect(r.byAttr('data-control', 'back-to-demo')).toHaveLength(1);   // one Back to the demo, never two
  });

  it('Replace file opens the picker and closes the disclosure', async () => {
    const r = await withFile('my-data.jsonl.gz');
    const inputs: FakeElement[] = [];
    const doc = globalThis.document as unknown as { createElement(tag: string): FakeElement };
    const create = doc.createElement.bind(doc);
    doc.createElement = (tag) => {
      const element = create(tag);
      if (tag === 'input') inputs.push(element);
      return element;
    };
    await act(async () => { by(r, 'file-menu')?.click(); });
    expect(by(r, 'replace-file')?.text).toBe('Replace file');
    const focused: FakeElement[] = [];
    (FakeElement.prototype as unknown as { focus(): void }).focus = function (this: FakeElement) { focused.push(this); };
    try {
      await act(async () => { by(r, 'replace-file')!.click(); });
    } finally {
      delete (FakeElement.prototype as unknown as { focus?: unknown }).focus;
    }
    expect(focused).toEqual([by(r, 'file-menu')]);
    expect(inputs.map((i) => (i as unknown as HTMLInputElement).type)).toEqual(['file']);
    expect(by(r, 'file-menu')?.getAttribute('aria-expanded')).toBe('false');
  });

  it('Escape closes the file actions and returns focus to the filename button', async () => {
    const r = await withFile('my-data.jsonl.gz');
    const focused: FakeElement[] = [];
    (FakeElement.prototype as unknown as { focus(): void }).focus = function (this: FakeElement) { focused.push(this); };
    try {
      await act(async () => { by(r, 'file-menu')?.click(); });
      expect(by(r, 'replace-file')?.text).toBe('Replace file');
      await act(async () => { by(r, 'replace-file')!.key('Escape'); });
      expect(by(r, 'replace-file')).toBeUndefined();
      expect(focused.at(-1)).toBe(by(r, 'file-menu'));
    } finally {
      delete (FakeElement.prototype as unknown as { focus?: unknown }).focus;
    }
  });

  it('the file name is text, never markup', async () => {
    const name = '<img src=x onerror=alert(1)>.jsonl.gz';
    const r = await withFile(name);
    expect(by(r, 'file-menu')?.getAttribute('title')).toBe(name);
    expect(r.byTag('img')).toHaveLength(0);
  });
  it('Back to the demo closes the file and restores the Upload button', async () => {
    const r = await withFile('x.jsonl.gz');
    await act(async () => { by(r, 'back-to-demo')!.fire('click'); await new Promise((x) => setTimeout(x, 20)); });
    expect(byodState().loaded).toBeNull();
    expect(by(r, 'open-data')).toBeDefined();
    expect(by(r, 'file-menu')).toBeUndefined();
    expect(by(r, 'back-to-demo')).toBeUndefined();
  });
  it('OWNER-985: with the demo shown and a file kept, a Back to the file button sits beside Upload in the same group and style, and names the file', async () => {
    const r = await withFile('my-data.jsonl.gz');
    await act(async () => { by(r, 'back-to-demo')!.fire('click'); await new Promise((x) => setTimeout(x, 20)); });
    const upload = by(r, 'open-data')!;
    const again = by(r, 'back-to-file')!;
    expect(again.text).toBe('Back to my-data.jsonl.gz');
    expect(again.getAttribute('title')).toBe('Back to my-data.jsonl.gz');
    expect(again.getAttribute('type')).toBe('button');
    expect(again.className).toBe(upload.className);
    expect(groupOf(again)).not.toBeNull();
    expect(groupOf(again)).toBe(groupOf(upload));
    expect(by(r, 'back-to-demo')).toBeUndefined();
  });
  it('OWNER-985: Back to the file opens the kept file at once, with no file picker, and puts focus on the file button', async () => {
    const focused: FakeElement[] = [];
    const inputs: string[] = [];
    const doc = globalThis.document as unknown as { createElement(tag: string): FakeElement };
    const create = doc.createElement.bind(doc);
    doc.createElement = (tag) => { if (tag === 'input') inputs.push(tag); return create(tag); };
    (FakeElement.prototype as unknown as { focus(): void }).focus = function (this: FakeElement) { focused.push(this); };
    try {
      const r = await withFile('my-data.jsonl.gz');
      await act(async () => { by(r, 'back-to-demo')!.fire('click'); await new Promise((x) => setTimeout(x, 20)); });
      focused.length = 0;
      await act(async () => { by(r, 'back-to-file')!.fire('click'); await new Promise((x) => setTimeout(x, 20)); });
      expect(byodState()).toMatchObject({ busy: false, kept: null, loaded: { name: 'my-data.jsonl.gz' } });
      expect(inputs).toEqual([]);
      expect(by(r, 'file-menu')?.text).toBe('my-data.jsonl.gz');
      expect(by(r, 'back-to-demo')?.text).toBe('Back to the demo');
      expect(by(r, 'back-to-file')).toBeUndefined();
      expect(focused).toEqual([by(r, 'file-menu')]);
    } finally {
      delete (FakeElement.prototype as unknown as { focus?: unknown }).focus;
    }
  });
  it('OWNER-985: a kept file whose reopening fails says so in plain words and leaves the Back to the file button in place', async () => {
    const r = await withFile('my-data.jsonl.gz');
    await act(async () => { by(r, 'back-to-demo')!.fire('click'); await new Promise((x) => setTimeout(x, 20)); });
    w.next = 'failed';
    await act(async () => { by(r, 'back-to-file')!.fire('click'); await new Promise((x) => setTimeout(x, 20)); });
    expect(textOf(r, 'error')).toEqual([BYOD.startFailed]);
    expect(by(r, 'back-to-file')).toBeDefined();
    expect(by(r, 'open-data')).toBeDefined();
  });
  it('OWNER-985: a long kept name is cut like the file button\'s and the full name is the tooltip', async () => {
    const name = `${'a'.repeat(40)}.jsonl.gz`;
    const r = await withFile(name);
    await act(async () => { by(r, 'back-to-demo')!.fire('click'); await new Promise((x) => setTimeout(x, 20)); });
    expect(by(r, 'back-to-file')?.text).toBe(`Back to ${'a'.repeat(31)}\u2026`);
    expect(by(r, 'back-to-file')?.getAttribute('title')).toBe(`Back to ${name}`);
  });
  it('OWNER-985: where the bar has no room (Explore on a phone) the switch is drawn in the row under the bar instead, once, and works the same both ways', async () => {
    (FakeElement.prototype as unknown as { focus(): void }).focus = function () {};   // the buttons take the focus back (a real element can; the fake one has none unless a test gives it)
    try {
      const r = await withFile('my-data.jsonl.gz', true);
      const row = r.byAttr('data-byod', 'open')[0]!;
      expect(by(r, 'file-menu')).toBeDefined();
      expect(groupOf(by(r, 'file-menu'))!.byAttr('data-control', 'back-to-demo')).toHaveLength(0);   // none in the bar's group
      expect(row.byAttr('data-control', 'back-to-demo')).toHaveLength(1);                           // one in the row
      expect(r.byAttr('data-control', 'back-to-demo')).toHaveLength(1);
      expect(by(r, 'back-to-demo')!.className).toBe(by(r, 'file-menu')!.className);
      expect(by(r, 'back-to-demo')!.text).toBe('Back to the demo');
      await act(async () => { by(r, 'back-to-demo')!.fire('click'); await new Promise((x) => setTimeout(x, 20)); });
      expect(byodState()).toMatchObject({ loaded: null, kept: 'my-data.jsonl.gz' });
      expect(groupOf(by(r, 'open-data'))!.byAttr('data-control', 'back-to-file')).toHaveLength(0);
      expect(row.byAttr('data-control', 'back-to-file')[0]?.text).toBe('Back to my-data.jsonl.gz');
      expect(r.byAttr('data-control', 'back-to-file')).toHaveLength(1);
      await act(async () => { by(r, 'back-to-file')!.fire('click'); await new Promise((x) => setTimeout(x, 20)); });
      expect(byodState()).toMatchObject({ loaded: { name: 'my-data.jsonl.gz' }, kept: null });
      expect(row.byAttr('data-control', 'back-to-demo')).toHaveLength(1);
    } finally {
      delete (FakeElement.prototype as unknown as { focus?: unknown }).focus;
    }
  });
  it('OWNER-985: the row stays empty (and undrawn) with nothing open and nothing kept, switch in the row or not', async () => {
    const r = await mount(true);
    expect(r.byAttr('data-byod', 'open')[0]!.childNodes).toHaveLength(0);
  });
  it('Back to the demo puts keyboard focus on the Open button, and nothing else moves focus (not the first draw, not opening a file)', async () => {
    const focused: FakeElement[] = [];
    (FakeElement.prototype as unknown as { focus(): void }).focus = function (this: FakeElement) { focused.push(this); };
    try {
      const r = await withFile('x.jsonl.gz');
      expect(focused).toHaveLength(0);
      await act(async () => { by(r, 'back-to-demo')!.fire('click'); await new Promise((x) => setTimeout(x, 20)); });
      expect(focused).toEqual([by(r, 'open-data')]);
    } finally {
      delete (FakeElement.prototype as unknown as { focus?: unknown }).focus;
    }
  });
  it('Back pressed while a Replace is still opening: the Open button is disabled then, so focus goes to it when the opening ends', async () => {
    const focused: FakeElement[] = [];
    // a browser does not focus a disabled button, so the stub does not count it either
    (FakeElement.prototype as unknown as { focus(): void }).focus = function (this: FakeElement) { if (this.getAttribute('disabled') === null) focused.push(this); };
    try {
      const r = await withFile('x.jsonl.gz');
      await act(async () => { void openFile(fileOf(gz(withName('second')), 'y.jsonl.gz'), w.deps); });   // still reading the file: no runtime yet, so Back has nothing to wait for
      expect(byodState().busy).toBe(true);
      await act(async () => { by(r, 'back-to-demo')!.fire('click'); });
      expect(byodState()).toMatchObject({ busy: true, loaded: null });   // the demo is back, the opening has not ended, the Open button is drawn disabled
      expect(by(r, 'open-data')?.getAttribute('disabled')).not.toBeNull();
      await act(async () => { await new Promise((x) => setTimeout(x, 50)); });
      expect(byodState()).toMatchObject({ busy: false, loaded: null });
      expect(focused).toEqual([by(r, 'open-data')]);
    } finally {
      delete (FakeElement.prototype as unknown as { focus?: unknown }).focus;
    }
  });
});

describe('a refusal that has a fix to run (a Relate file saved as Parquet)', () => {
  const parquet = new Uint8Array(readFileSync(resolve(__dirname, '..', '..', '..', 'tests', 'fixtures', 'byod', 'parquet-codec.rl')));
  const clipboard = (): { sent: string[]; undo(): void } => {
    const sent: string[] = [];
    const before = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    Object.defineProperty(globalThis, 'navigator', { value: { clipboard: { writeText: async (t: string) => { sent.push(t); } } }, configurable: true });
    return { sent, undo: () => { if (before) Object.defineProperty(globalThis, 'navigator', before); else delete (globalThis as { navigator?: unknown }).navigator; } };
  };
  it('says the whole message in one alert, with the command as code inside it, and the demo and the button stay', async () => {
    const r = await mount();
    await act(async () => { await openFile(fileOf(parquet, 'cli-default.rl'), w.deps); });
    const err = r.byAttr('data-byod', 'error')[0]!;
    expect(err.text).toBe(BYOD.file.parquet);
    expect(err.getAttribute('role')).toBe('alert');
    expect(r.byAttr('data-byod', 'fix-command').map((e) => [e.localName, e.text])).toEqual([['code', CLONE_LINE]]);
    expect(by(r, 'open-data')).toBeDefined();
  });
  it('a Copy command button puts exactly the command on the clipboard, and says so in words', async () => {
    const r = await mount();
    const c = clipboard();
    try {
      await act(async () => { await openFile(fileOf(parquet, 'cli-default.rl'), w.deps); });
      const copy = by(r, 'copy-command')!;
      expect(copy.text).toBe(BYOD.copy);
      expect(copy.getAttribute('type')).toBe('button');
      await act(async () => { copy.fire('click'); await new Promise((x) => setTimeout(x, 5)); });
      expect(c.sent).toEqual([CLONE_LINE]);
      expect(by(r, 'copy-command')!.text).toBe(BYOD.copied);
    } finally { c.undo(); }
  });
  it('a refusal with nothing to run has no code and no Copy button', async () => {
    const r = await mount();
    await act(async () => { await openFile(fileOf(new Uint8Array([1, 2, 3, 4])), w.deps); });
    expect(r.byAttr('data-byod', 'error')).toHaveLength(1);
    expect(r.byAttr('data-byod', 'fix-command')).toHaveLength(0);
    expect(by(r, 'copy-command')).toBeUndefined();
  });
});

describe('the words', () => {
  it('pass the voice rules, and none holds a dash used as a dash', () => {
    const lines = [BYOD.open, BYOD.working, BYOD.replace, BYOD.back, BYOD.aiNote, BYOD.aiSend, BYOD.startFailed,
      BYOD.file.tooBig, BYOD.file.notPack, BYOD.file.bomb, BYOD.file.notText, BYOD.file.notLines(3), BYOD.file.invalid('Pack line 3 is empty.'), BYOD.file.unsupported,
      BYOD.file.parquet, BYOD.file.rlOtherCodec, BYOD.file.notRl, BYOD.file.rlTooBig, BYOD.file.rlDamaged, BYOD.copy, BYOD.copied];
    // the shell command is a literal (its flag starts with two hyphens); the words around it follow the voice rules
    for (const s of lines) expect(voiceViolations(s.replace(CLONE_LINE, 'the command'))).toEqual([]);
    expect(lines.join(' ')).not.toMatch(/[\u2013\u2014]/);
  });
});
