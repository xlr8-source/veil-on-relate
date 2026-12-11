// AI-KEY-954 (owner #954, #955): "when there's no AI, the text box should be shut, and we should only let them select the worked examples
// from the chat. And the API key process should be straightforward and easy." With no key the field is gone (not greyed): one line, the
// worked examples and an "Add your AI key" button take its place. The button opens a small dialog: where to get a key, a paste field,
// Save, and what happens to the key. A saved key brings the field back with a Forget key control; a refused key reopens the dialog.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createKeyStore, type KeyStore } from '../agent/keyStore';
import { FakeElement } from '../genui/testdom';
import { KEY_GATE, RECORDED_PLAIN, recordedKicker, S } from './strings';
import { rig, type Rig } from './testrig';

const FAKE = 'test-fake-key-not-real-0004';

class MemStorage {
  m = new Map<string, string>();
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { this.m.set(k, v); }
  removeItem(k: string) { this.m.delete(k); }
}

let current: Rig | null = null;
let keys: KeyStore;
beforeEach(() => { vi.stubGlobal('sessionStorage', new MemStorage()); keys = createKeyStore(); });
afterEach(async () => { await current?.dispose(); current = null; vi.unstubAllGlobals(); });

const open = async (props: Record<string, unknown> = {}) => (current = await rig({ props: { examplesOnly: true, keys, ...props } }));
const one = (r: Rig, name: string) => r.root.byAttr('data-chat', name)[0];
const dialog = (r: Rig) => r.root.byAttr('data-chat', 'key-dialog')[0];
const askField = (r: Rig) => r.root.byAttr('data-chat', 'field')[0];
const paste = async (r: Rig, text: string) => {
  const input = dialog(r)!.byTag('input')[0]! as FakeElement & { value: string };
  await r.act(() => { input.value = text; input.fire('input'); });
};
const submit = async (r: Rig) => { await r.act(() => { dialog(r)!.byTag('form')[0]!.fire('submit'); }); };

describe('the chat with no key', () => {
  it('has no text field at all: the shell route (a line and one command), the worked examples and an Add your AI key button stand in its place', async () => {
    const r = await open();
    expect(askField(r)).toBeUndefined();
    expect(r.root.byClass('chat-foot')[0]!.byTag('input').length).toBe(0);
    expect(one(r, 'key-line')!.text).toBe('Run Ask locally with your own AI key.');
    expect(r.root.byAttr('data-chat', 'chip').length).toBeGreaterThan(0);
    expect(one(r, 'key-add')!.text).toBe('Add your AI key');
  });

  // OWNER-1015 (owner #1014, #1015): the gate leads with the shell route, simple enough to do by hand: one short line, one command to copy, and where
  // the steps are. Pasting a key in the tab is the smaller option after it.
  it('leads with one command to copy, then where the steps are, then the in-tab option', async () => {
    const r = await open();
    const cmd = one(r, 'key-cmd')!;
    expect(cmd.localName).toBe('code');
    expect(cmd.text).toBe('ANTHROPIC_API_KEY=your-key make ai-dev');
    expect(KEY_GATE.command).toBe(cmd.text);
    expect(one(r, 'key-self')!.text).toBe('Then start the page in a second shell. All steps are in README.md (section Keys).');
    expect(one(r, 'key-or')!.text).toBe('Or add your key in this tab.');
  });

  // owner #1016: the UI never links to a repo file. The pointer is a plain path in code style, and the gate holds no link at all.
  it('names README.md (section Keys) as plain code text, not a link', async () => {
    const r = await open();
    const gate = one(r, 'key-gate')!;
    const self = one(r, 'key-self')!;
    expect(self.byTag('code').map((c) => c.text)).toEqual(['README.md']);
    expect(gate.byTag('a')).toEqual([]);
    expect(gate.byAttr('href')).toEqual([]);
    expect(self.text).toContain('(section Keys)');
  });

  // OWNER-1013 (owner #1013): the no-key panel must not read as fake. It says what to do (use your own AI key) and what the examples are
  // (they show what an AI answer looks like), and never that the AI does not run or is not called. Every line stays true.
  it('the no-key panel says to use your own key and what the worked examples show, and never that the AI does not run or is not called', async () => {
    const r = await open();
    expect(S.noAiWelcome).toBe('Worked examples show what an AI answer looks like.');
    expect(r.root.byClass('chat-welcome')[0]!.text).toBe(S.noAiWelcome);
    expect(r.root.text).toContain(KEY_GATE.line);
    expect(r.root.text).not.toMatch(/does not run|do not run|calls the AI|not real|no AI here|not called/i);
    for (const [k, v] of [...Object.entries(KEY_GATE), ...Object.entries(S)]) expect(String(v), k).not.toMatch(/does not run here|calls the AI|not real|no AI here/i);
  });

  // OWNER-1015: the order is the point. The shell command comes first, with its line before it and its pointer after it; the in-tab option
  // (its line, then the button) comes last, so CSS can put the button at the right end of the last row.
  it('the gate is the line, the command, the pointer, then the in-tab line and its button, in that order', async () => {
    const r = await open();
    const gate = one(r, 'key-gate')!;
    const kids = gate.childNodes.filter((n): n is FakeElement => n instanceof FakeElement);
    expect(kids.map((k) => k.getAttribute('data-chat'))).toEqual(['key-line', 'key-cmd', 'key-self', 'key-or', 'key-add']);
  });

  it('a worked example still plays from its chip', async () => {
    const r = await open();
    await r.act(() => { r.root.byAttr('data-chat', 'chip')[0]!.click(); });
    await r.advance(2000);
    expect(r.turns().length).toBeGreaterThan(0);
  });

  // AI-KEY-954 FIX1 (review P2-2): a build with no key store (VITE_AGENT_URL, the 9 to 17 Dec window) has no way to add a key, so no line
  // there tells the visitor to add one: the gate says only to pick a worked example, and the notice for a question no example holds says the same.
  it('a door that cannot take a key (a hosted build) says only to pick a worked example: no key copy, no button, no README pointer', async () => {
    const r = await open({ keys: undefined });
    expect(askField(r)).toBeUndefined();
    expect(one(r, 'key-line')!.text).toBe('Pick a worked example.');
    expect(one(r, 'key-add')).toBeUndefined();
    expect(one(r, 'key-cmd')).toBeUndefined();
    expect(one(r, 'key-self')).toBeUndefined();
    expect(one(r, 'key-or')).toBeUndefined();
    expect(one(r, 'key-gate')!.text).not.toMatch(/key/i);
  });

  it('a question no worked example holds: the notice names the key only where a key can be added', async () => {
    const hosted = await open({ keys: undefined, initialAsk: 'Who owns Acme Ltd?' });
    await hosted.advance(700);
    expect(hosted.turns()[1]!.text).toBe(S.noAiNotice);
    expect(hosted.turns()[1]!.text).not.toMatch(/key/i);
    await hosted.dispose();
    const own = await open({ initialAsk: 'Who owns Acme Ltd?' });
    await own.advance(700);
    expect(own.turns()[1]!.text).toBe(`${S.noAiNotice} ${KEY_GATE.askOwn}`);
    expect(KEY_GATE.askOwn).toBe('Add your AI key to ask your own questions.');
  });

  // review P1: the dialog promises "Forget key removes it", so a held key must always have a Forget key control, in the gate too.
  it('a key held while the gate shows (the live path dropped, or its chunk would not load) still has Forget key, and it forgets the key', async () => {
    keys.save(FAKE);
    const r = await open();
    expect(one(r, 'key-gate')).toBeDefined();
    expect(one(r, 'key-forget')!.text).toBe('Forget key');
    expect(one(r, 'key-add')).toBeDefined();
    await r.press('key-forget');
    expect(keys.get()).toBeNull();
    expect(one(r, 'key-forget')).toBeUndefined();
    expect(sessionStorage.getItem('veil.aiKey')).toBeNull();
  });

  it('with no key held there is no Forget key control in the gate', async () => {
    const r = await open();
    expect(one(r, 'key-forget')).toBeUndefined();
  });
});

describe('the Add your AI key dialog', () => {
  it('says where to get a key, takes a paste, and says the key stays in this tab and goes only to Anthropic, in three lines at most', async () => {
    const r = await open();
    expect(dialog(r)).toBeUndefined();
    await r.press('key-add');
    const d = dialog(r)!;
    expect(d.getAttribute('role')).toBe('dialog');
    expect(d.getAttribute('aria-modal')).toBe('true');
    const link = d.byTag('a')[0]!;
    expect(link.getAttribute('href')).toBe('https://console.anthropic.com/settings/keys');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    // a text field, masked by CSS, not a password field: a password field invites the browser to save the key in its password manager,
    // and the key lives for this tab only (siteBundle.test.ts keeps every password input out of the site build)
    const input = d.byTag('input')[0]!;
    expect(input.getAttribute('type')).toBe('text');
    expect(input.getAttribute('autocomplete')).toBe('off');
    expect(input.getAttribute('data-1p-ignore')).toBe('true');
    expect(input.getAttribute('data-lpignore')).toBe('true');
    expect(d.byTag('label')[0]!.text).toBe(KEY_GATE.field);
    expect(d.byClass('chat-keydlg-line').length).toBeLessThanOrEqual(3);
    // FOLLOWUP-1204 (Orbit ruling 4): plain words, billing named, no em dash, no "Duplicate tab" line
    expect(d.byClass('chat-keydlg-line').map((l) => l.text)).toContain('Your tab sends the key only to Anthropic. Calls are billed to your Anthropic account. Your key stays in this tab until you close it or choose Forget key.');
    expect(d.text).not.toContain('Duplicate tab');
    expect(d.text).not.toContain('\u2014');
    expect(one(r, 'key-save')!.text).toBe('Save key');
  });

  // security review P3-3: were the submit handler ever missed, a plain GET would write ?ai-key=<key> into the address. method=dialog never navigates.
  it('the key form is method=dialog, so a missed submit handler could never put the key in the address', async () => {
    const r = await open();
    await r.press('key-add');
    expect(dialog(r)!.byTag('form')[0]!.getAttribute('method')).toBe('dialog');
  });

  it('Save with a pasted key brings the text field back, with a Forget key control', async () => {
    const r = await open();
    await r.press('key-add');
    await paste(r, FAKE);
    await submit(r);
    expect(keys.get()).toBe(FAKE);
    expect(dialog(r)).toBeUndefined();
    // the page follows the door's new Health: a live AI, so examplesOnly goes false (Explore.tsx)
    await r.setProps({ examplesOnly: false });
    expect(askField(r)).toBeDefined();
    expect(one(r, 'key-add')).toBeUndefined();
    expect(one(r, 'key-forget')!.text).toBe('Forget key');
    expect(r.root.text).not.toContain(FAKE);
  });

  it('after Save the field takes the focus once it appears, so the visitor can type straight away', async () => {
    let focused: unknown = null;
    const proto = FakeElement.prototype as unknown as { focus?: () => void };
    proto.focus = function (this: FakeElement) { focused = this; };
    try {
      const r = await open();
      await r.press('key-add');
      await paste(r, FAKE);
      await submit(r);
      await r.setProps({ examplesOnly: false });
      expect(focused).toBe(r.field());
    } finally {
      delete proto.focus;
    }
  });

  it('an empty or spaced paste is refused in plain words and nothing is saved', async () => {
    const r = await open();
    await r.press('key-add');
    await paste(r, 'two words');
    await submit(r);
    expect(keys.get()).toBeNull();
    expect(dialog(r)!.byAttr('role', 'alert')[0]!.text).toBe(KEY_GATE.invalid);
  });

  it('Cancel and Escape close it without saving', async () => {
    const r = await open();
    await r.press('key-add');
    await r.press('key-cancel');
    expect(dialog(r)).toBeUndefined();
    await r.press('key-add');
    await r.act(() => { dialog(r)!.fire('keydown', { key: 'Escape' }); });
    expect(dialog(r)).toBeUndefined();
    expect(keys.get()).toBeNull();
  });

  it('Forget key takes the field away again and puts the line and the button back', async () => {
    keys.save(FAKE);
    const r = await open({ examplesOnly: false });
    await r.press('key-forget');
    expect(keys.get()).toBeNull();
    await r.setProps({ examplesOnly: true });
    expect(askField(r)).toBeUndefined();
    expect(one(r, 'key-add')).toBeDefined();
  });

  it('a key the API refused opens the dialog again with one plain line', async () => {
    keys.save(FAKE);
    const r = await open({ examplesOnly: false });
    await r.act(() => { keys.refused(); });
    await r.setProps({ examplesOnly: true });
    const d = dialog(r)!;
    expect(d.byAttr('role', 'alert').length).toBe(1);
    expect(d.byAttr('role', 'alert')[0]!.text).toBe(KEY_GATE.refused);
    expect(d.text).not.toContain(FAKE);
  });
});

// PAGES-1095: the Cloudflare Pages build has no key slot (vite build --mode pages defines __PAGES__). The gate keeps the line, the command and
// the README pointer, and draws no "Or add your key in this tab." and no Add button; the recorded kicker is the plain label.
describe('the chat on the Pages build (no key slot)', () => {
  beforeEach(() => { vi.stubGlobal('__PAGES__', true); });
  it('shows the line, the command and the README pointer, and neither the or line nor the Add button', async () => {
    const r = await open({ keys: undefined });
    expect(one(r, 'key-line')!.text).toBe(KEY_GATE.line);
    expect(one(r, 'key-cmd')!.text).toBe(KEY_GATE.command);
    expect(one(r, 'key-self')!.text).toContain('README.md');
    expect(one(r, 'key-or')).toBeUndefined();
    expect(one(r, 'key-add')).toBeUndefined();
    expect(one(r, 'key-gate')!.byTag('button')).toEqual([]);
    expect(r.root.byAttr('data-chat', 'chip').length).toBeGreaterThan(0);
  });
  it('the recorded kicker is the plain label', () => {
    expect(recordedKicker(false)).toBe(`${S.exampleKicker} · ${RECORDED_PLAIN}`);
  });
});
