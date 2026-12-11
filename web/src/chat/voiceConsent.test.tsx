// RV11 (owner REVIEW 1): the always-visible voice line is gone. A press on the mic opens a popover from the mic button with the notice and an
// explicit "Turn on" (and a cancel) BEFORE the mic activates. The choice is kept for the session only. The popover is a small dialog:
// focus moves in and goes back to the mic on close, Escape closes it without clearing the graph, reduced motion has no rise, forced colours
// give it a real edge.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeElement } from '../genui/testdom';
import { VOICE_CONSENT_KEY, clearVoiceConsent, grantVoiceConsent, hasVoiceConsent } from './consent';
import { MODES, contrast, parseRules } from './cssTokens';
import { S } from './strings';
import { FakeRecognition, rig, type Rig } from './testrig';

const DIR = dirname(fileURLToPath(import.meta.url));
const rules = parseRules(readFileSync(join(DIR, 'chat.css'), 'utf-8'));
const rule = (sel: string, at: string | null = null) => rules.find((r) => r.at === at && r.selector === sel)?.decls;

const NOTICE = "Voice uses your browser's speech service, which sends your audio to its provider (Google in Chrome).";
const focusLog: FakeElement[] = [];
const g = globalThis as Record<string, unknown>;
let current: Rig | null = null;

beforeEach(() => {
  focusLog.length = 0;
  (FakeElement.prototype as unknown as { focus: () => void }).focus = function (this: FakeElement) { focusLog.push(this); };
});
afterEach(async () => {
  await current?.dispose();
  current = null;
  FakeRecognition.last = null;
  FakeRecognition.count = 0;
  delete (FakeElement.prototype as unknown as { focus?: unknown }).focus;
  delete g['sessionStorage'];
  clearVoiceConsent();
});
/** A panel with a speech engine and NO consent yet (the test rig grants it by default, so the older voice tests stay about the voice). */
const open = async (opts: Parameters<typeof rig>[0] = {}) => (current = await rig({ speech: FakeRecognition, consent: false, ...opts }));
const pop = (r: Rig) => r.root.byAttr('data-chat', 'voice-consent')[0];
const part = (r: Rig, name: string) => r.root.byAttr('data-chat', name)[0]!;
const mic = (r: Rig) => part(r, 'mic');
const lastFocus = () => focusLog[focusLog.length - 1];

describe('RV11: the always-visible voice line is gone', () => {
  it('the dock holds no voice note, in any state, and the panel text never says the sentence until the popover is open', async () => {
    const r = await open();
    expect(r.root.byAttr('data-chat', 'voice-note').length).toBe(0);
    expect(r.root.text).not.toContain('speech service');
    expect(r.root.byAttr('data-chat', 'voice-info').length).toBe(0);
    expect(mic(r).getAttribute('aria-describedby')).toBeNull(); // nothing on the page for it to point at
    await r.press('mic');
    await r.press('voice-on');
    await r.advance(400);
    expect(r.root.byAttr('data-chat', 'voice-note').length).toBe(0);
    expect(r.root.byAttr('data-chat', 'voice-info').length).toBe(0);
  });

  it('the strings: the exact owner-approved notice sentence is kept, and the two buttons say "Turn on" and "Cancel"', () => {
    expect(S.voiceNote).toBe(NOTICE);
    expect(S.voiceOn).toBe('Turn on');
    expect(S.voiceCancel).toBe('Cancel');
  });
});

describe('RV11: the mic press asks first, and nothing listens before the answer', () => {
  it('a press opens the popover with the notice, Turn on and Cancel, and starts no recognition', async () => {
    const r = await open();
    expect(pop(r)).toBeUndefined();
    await r.press('mic');
    expect(pop(r)).toBeDefined();
    expect(pop(r)!.text).toContain(NOTICE);
    expect(part(r, 'voice-on').text).toBe('Turn on');
    expect(part(r, 'voice-cancel').text).toBe('Cancel');
    expect(part(r, 'voice-on').localName).toBe('button');
    expect(part(r, 'voice-cancel').localName).toBe('button');
    expect(FakeRecognition.count).toBe(0); // no engine was even constructed
    expect(r.mascotState()).toBe('asleep');
    expect(mic(r).getAttribute('aria-pressed')).toBe('false');
    r.root.byTag('input').forEach((i) => expect(i.getAttribute('placeholder')).not.toBe(S.listeningPlaceholder));
  });

  it('Turn on starts the mic at once, closes the popover, keeps consent, and the focus goes back to the mic', async () => {
    const r = await open();
    await r.press('mic');
    await r.press('voice-on');
    expect(FakeRecognition.count).toBe(1);
    expect(FakeRecognition.last!.started).toBe(1);
    expect(pop(r)).toBeUndefined();
    expect(hasVoiceConsent()).toBe(true);
    expect(lastFocus()).toBe(mic(r));
    expect(mic(r).getAttribute('aria-pressed')).toBe('true');
    await r.advance(400);
    expect(r.mascotState()).toBe('listening');
  });

  it('Cancel closes it, starts nothing, remembers nothing, and the focus goes back to the mic; the next press asks again', async () => {
    const r = await open();
    await r.press('mic');
    await r.press('voice-cancel');
    expect(pop(r)).toBeUndefined();
    expect(FakeRecognition.count).toBe(0);
    expect(hasVoiceConsent()).toBe(false);
    expect(lastFocus()).toBe(mic(r));
    await r.press('mic');
    expect(pop(r)).toBeDefined();
    expect(FakeRecognition.count).toBe(0);
  });

  it('a second press on the mic while the popover is open closes it (no recognition)', async () => {
    const r = await open();
    await r.press('mic');
    await r.press('mic');
    expect(pop(r)).toBeUndefined();
    expect(FakeRecognition.count).toBe(0);
    expect(lastFocus()).toBe(mic(r));
  });

  it('Enter and typing never start voice: only the Turn on button does', async () => {
    const r = await open();
    await r.press('mic');
    await r.type('who owns it');
    await r.enter();
    await r.advance(10);
    expect(FakeRecognition.count).toBe(0);
  });

  it('with no speech engine there is no mic and so no popover', async () => {
    const r = await open({ speech: null });
    expect(r.root.byAttr('data-chat', 'mic').length).toBe(0);
    expect(pop(r)).toBeUndefined();
  });
});

describe('RV11: consent is kept for the session only', () => {
  it('after Turn on the next mic press (and a remount of the panel in the same session) starts the mic with no popover', async () => {
    const r = await open();
    await r.press('mic');
    await r.press('voice-on');
    await r.act(async () => { FakeRecognition.last!.say('who owns it', true); });
    await r.advance(50);
    expect(FakeRecognition.count).toBe(1);
    await r.press('mic');
    expect(pop(r)).toBeUndefined();
    expect(FakeRecognition.count).toBe(2);
    await r.dispose();
    const again = await open({ consent: 'keep' }); // a fresh panel in the same session: the rig neither grants nor clears
    expect(hasVoiceConsent()).toBe(true);
    await again.press('mic');
    expect(pop(again)).toBeUndefined();
  });

  it('it lives in sessionStorage (dies with the tab), as the flag "1" and nothing else', () => {
    const store = new Map<string, string>();
    g['sessionStorage'] = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) };
    expect(hasVoiceConsent()).toBe(false);
    grantVoiceConsent();
    expect(store.get(VOICE_CONSENT_KEY)).toBe('1');
    expect([...store.keys()]).toEqual([VOICE_CONSENT_KEY]);
    expect(hasVoiceConsent()).toBe(true);
    clearVoiceConsent();
    expect(store.size).toBe(0);
    expect(hasVoiceConsent()).toBe(false);
    expect(g['localStorage']).toBeUndefined(); // never the long-lived store
  });

  it('where sessionStorage is blocked (it throws) the consent still holds in memory for the page', () => {
    const boom = () => { throw new Error('blocked'); };
    g['sessionStorage'] = { getItem: boom, setItem: boom, removeItem: boom };
    expect(hasVoiceConsent()).toBe(false);
    grantVoiceConsent();
    expect(hasVoiceConsent()).toBe(true);
    clearVoiceConsent();
    expect(hasVoiceConsent()).toBe(false);
  });
});

describe('RV11: the popover is a small dialog (a11y)', () => {
  it('role dialog, named and described by its own words, not modal; the mic announces the popup and its state', async () => {
    const r = await open();
    expect(mic(r).getAttribute('aria-haspopup')).toBe('dialog');
    expect(mic(r).getAttribute('aria-expanded')).toBe('false');
    await r.press('mic');
    const p = pop(r)!;
    expect(p.getAttribute('role')).toBe('dialog');
    expect(p.getAttribute('aria-modal')).not.toBe('true');
    const byId = (id: string | null) => r.root.all((e) => e.getAttribute('id') === id)[0];
    expect(byId(p.getAttribute('aria-labelledby'))!.text).toBe(S.voiceTitle);
    expect(byId(p.getAttribute('aria-describedby'))!.text).toBe(NOTICE);
    expect(p.getAttribute('tabindex')).toBe('-1');
    expect(mic(r).getAttribute('aria-expanded')).toBe('true');
    expect(mic(r).getAttribute('aria-controls')).toBe(p.getAttribute('id'));
  });

  it('focus moves into the popover when it opens', async () => {
    const r = await open();
    await r.press('mic');
    expect(lastFocus()).toBe(pop(r));
  });

  it('Escape closes it, returns the focus to the mic, starts nothing, and does not reach the page (so the graph is not cleared)', async () => {
    const r = await open();
    const reached = vi.fn();
    r.root.addEventListener('keydown', reached);
    const applied = r.graph.applied().length;
    await r.press('mic');
    const e = pop(r)!.key('Escape');
    await r.advance(0);
    expect(e.defaultPrevented).toBe(true);
    expect(reached).not.toHaveBeenCalled();
    expect(pop(r)).toBeUndefined();
    expect(lastFocus()).toBe(mic(r));
    expect(FakeRecognition.count).toBe(0);
    expect(r.graph.applied().length).toBe(applied);
  });

  it('Tab stays inside: from Cancel it wraps to Turn on, and Shift+Tab from Turn on wraps to Cancel', async () => {
    const r = await open();
    await r.press('mic');
    const on = part(r, 'voice-on');
    const cancel = part(r, 'voice-cancel');
    const t1 = cancel.fire('keydown', { key: 'Tab', shiftKey: false });
    expect(t1.defaultPrevented).toBe(true);
    expect(lastFocus()).toBe(on);
    const t2 = on.fire('keydown', { key: 'Tab', shiftKey: true });
    expect(t2.defaultPrevented).toBe(true);
    expect(lastFocus()).toBe(cancel);
    const t3 = on.fire('keydown', { key: 'Tab', shiftKey: false }); // the normal step Turn on -> Cancel is the browser's own
    expect(t3.defaultPrevented).toBe(false);
  });

  it('a click outside the popover closes it (the focus stays where the click put it)', async () => {
    const handlers: Array<(e: { target: unknown }) => void> = [];
    const r = await open();
    const doc = g['document'] as { addEventListener?: unknown; removeEventListener?: unknown };
    doc.addEventListener = (t: string, fn: (e: { target: unknown }) => void) => { if (t === 'pointerdown') handlers.push(fn); };
    doc.removeEventListener = () => {};
    await r.press('mic');
    expect(handlers.length).toBe(1);
    const before = focusLog.length;
    await r.act(() => { handlers[0]!({ target: pop(r)!.byTag('button')[0] }); }); // inside: stays
    expect(pop(r)).toBeDefined();
    await r.act(() => { handlers[0]!({ target: r.root.byClass('chat-thread')[0] }); }); // outside: closes
    expect(pop(r)).toBeUndefined();
    expect(focusLog.length).toBe(before);
    expect(FakeRecognition.count).toBe(0);
  });

  it('closing the panel (open=false) while the popover is up closes it and starts nothing', async () => {
    const r = await open();
    await r.press('mic');
    await r.setProps({ open: false });
    expect(pop(r)).toBeUndefined();
    expect(FakeRecognition.count).toBe(0);
  });

  it('while an answer is on its way the mic is disabled and no popover opens', async () => {
    const r = await open();
    await r.type('who owns it');
    await r.enter();
    await r.press('mic');
    expect(pop(r)).toBeUndefined();
  });
});

describe('RV11: the popover CSS (rise, reduced motion, forced colours, tokens)', () => {
  const css = readFileSync(join(DIR, 'chat.css'), 'utf-8');
  it('it is a floating box from the mic: absolute above the field, over the thread, with a card look from the theme tokens', () => {
    const d = rule('.chat-voice-pop')!;
    expect(d.get('position')).toBe('absolute');
    expect(d.get('bottom')).toMatch(/^calc\(100% \+/);
    expect(d.get('background')).toMatch(/^var\(--/);
    expect(d.get('z-index')).toBeTruthy();
  });
  it('the caret sits over the mic: its offset is the field right inset (--chat-pad, the hero 8 px, RV25), the send knob, the knob gap and half the mic', () => {
    expect(rule('.chat-field')!.get('--chat-pad')).toBe('calc((var(--input-height) - var(--input-btn)) / 2)');
    expect(rule('.ask-box.chat-field[data-input-style="neumorphic"]')!.get('padding')).toBe('0 var(--chat-pad) 0 var(--space-5)'); // the right padding that the caret formula assumes
    expect(rule('.chat-field')!.get('gap')).toBe('var(--space-2)');
    expect(rule('.chat-voice-pop::after')!.get('right')).toBe('calc(var(--chat-pad) + var(--input-btn) + var(--space-2) + var(--input-btn) / 2 - 6px)');
  });
  it('the rise (a keyframe on opacity and transform) runs only where motion is allowed: none under reduced motion', () => {
    expect(rule('.chat-voice-pop')!.get('animation')).toBeUndefined();
    const at = rules.find((r) => r.selector === '.chat-voice-pop' && /prefers-reduced-motion:\s*no-preference/.test(r.at ?? ''));
    expect(at, 'the rise sits inside no-preference').toBeDefined();
    expect(at!.decls.get('animation')).toMatch(/^chat-voice-rise var\(--dur-/);
    const kf = /@keyframes\s+chat-voice-rise\s*\{([\s\S]*?\})\s*\}/.exec(css.replace(/\/\*[\s\S]*?\*\//g, ''))!;
    expect(kf).not.toBeNull();
    for (const p of [...kf[1]!.matchAll(/([a-z-]+)\s*:/g)].map((m) => m[1]!)) expect(['opacity', 'transform']).toContain(p);
  });
  it('forced colours: the popover and its buttons get system-colour edges and no shadow', () => {
    const fc = (sel: string) => rules.find((r) => r.selector === sel && /forced-colors:\s*active/.test(r.at ?? ''))?.decls;
    expect(fc('.chat-voice-pop')!.get('border')).toMatch(/CanvasText/);
    expect(fc('.chat-voice-pop')!.get('background')).toBe('Canvas');
    expect(fc('.chat-voice-pop')!.get('box-shadow')).toBe('none');
    expect(fc('.chat-voice-pop .chat-pop-btn')!.get('border')).toMatch(/ButtonText/);
    expect(fc('.chat-voice-pop .chat-pop-btn:focus-visible')!.get('outline-color')).toBe('Highlight');
  });
  it.each(MODES)('in %s the popover text, the Turn on button and the Cancel edge and focus ring clear WCAG AA (4.5 to 1 text, 3 to 1 edges)', (mode) => {
    expect(contrast(mode, '--text', '--p2')).toBeGreaterThanOrEqual(4.5);
    expect(contrast(mode, '--input-send-ink', '--input-send-bg')).toBeGreaterThanOrEqual(4.5);
    expect(contrast(mode, '--edge', '--p2')).toBeGreaterThanOrEqual(3);
    expect(contrast(mode, '--focus', '--p2')).toBeGreaterThanOrEqual(3);
  });
  it('the always-visible note rule is gone with its info button', () => {
    expect(css).not.toMatch(/\.chat-voice-note|\.chat-info\b/);
  });
});
