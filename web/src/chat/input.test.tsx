// The chat input: structure, the five states, the one style hook, the keyboard. Picking option 1, 2 or 3 later changes CSS only.
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { renderToString } from 'preact-render-to-string';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { ChatInput, INPUT_STYLE_DEFAULT, inputState } from './input';
import { S } from './strings';
import { FakeElement, installDom, mount, tick } from '../genui/testdom';

let undo = () => {};
afterEach(() => undo());

const base = { value: '', onInput: () => {}, onSubmit: () => {}, onMic: () => {} };
const html = (p: Partial<Parameters<typeof ChatInput>[0]> = {}) => renderToString(<ChatInput {...base} {...p} />);

describe('inputState: the four states script decides (focus is the CSS :focus-within)', () => {
  it('rest, typing, sending, disabled, with disabled winning over sending over typing', () => {
    expect(inputState({ value: '', sending: false, disabled: false })).toBe('rest');
    expect(inputState({ value: '   ', sending: false, disabled: false })).toBe('rest');
    expect(inputState({ value: 'who', sending: false, disabled: false })).toBe('typing');
    expect(inputState({ value: 'who', sending: true, disabled: false })).toBe('sending');
    expect(inputState({ value: 'who', sending: true, disabled: true })).toBe('disabled');
    expect(inputState({ value: '', sending: false, disabled: true })).toBe('disabled');
  });
});

describe('structure', () => {
  it('the root is the theme field (.ask-box) with the ONE style hook and the state; the keyboard order is field, mic, send', () => {
    const h = html();
    expect(h).toMatch(/<div[^>]*class="[^"]*\bask-box\b[^"]*"[^>]*data-input-style="neumorphic"/);
    expect(INPUT_STYLE_DEFAULT).toBe('neumorphic');
    expect(html({ inputStyle: 'capsule' })).toContain('data-input-style="capsule"');
    expect(h).toContain('data-state="rest"');
    const order = [...h.matchAll(/<(input|button)\b/g)].map((m) => m[1]);
    expect(order).toEqual(['input', 'button', 'button']);
    expect(h.indexOf('data-chat="mic"')).toBeLessThan(h.indexOf('data-chat="send"'));
  });

  it('the field, the mic and the send button have names in words, and the field is a labelled text input', () => {
    const h = html();
    expect(h).toContain(`aria-label="${S.fieldLabel}"`);
    expect(h).toContain(`aria-label="${S.mic}"`);
    expect(h).toContain(`aria-label="${S.send}"`);
    expect(h).toMatch(/<input[^>]*type="text"/);
    expect(h).toContain(`placeholder="${S.placeholder}"`);
    expect(h).toContain('autocomplete="off"');
  });

  it('an optional placeholder replaces the default rest wording only; listening and the cap keep theirs', () => {
    expect(html({ placeholder: 'Try: Who controls Brindle Mill Foods Ltd?' })).toContain('placeholder="Try: Who controls Brindle Mill Foods Ltd?"');
    expect(html({ placeholder: 'Try: x', listening: true })).toContain(`placeholder="${S.listeningPlaceholder}"`);
    expect(html({ placeholder: 'Try: x', disabled: true, disabledReason: S.limitReached })).toContain(`placeholder="${S.limitReached}"`);
  });

  it('empty field: send is aria-disabled but stays focusable (quiet, not removed); with text it is not', () => {
    expect(html()).toMatch(/data-chat="send"[^>]*aria-disabled="true"|aria-disabled="true"[^>]*data-chat="send"/);
    const typed = html({ value: 'who owns it' });
    expect(typed).toContain('data-state="typing"');
    expect(typed).not.toMatch(/data-chat="send"[^>]*aria-disabled="true"|aria-disabled="true"[^>]*data-chat="send"/);
  });

  it('sending: send is pressed and busy, the text stays in the field, which is read-only', () => {
    const h = html({ value: 'who owns it', sending: true });
    expect(h).toContain('data-state="sending"');
    expect(h).toMatch(/data-chat="send"[^>]*aria-busy="true"|aria-busy="true"[^>]*data-chat="send"/);
    expect(h).toContain('value="who owns it"');
    expect(h).toMatch(/<input[^>]*readonly/i);
  });

  it('disabled: the reason is in the field as words (no opacity trick), the field and both buttons are disabled', () => {
    const h = html({ disabled: true, disabledReason: S.limitReached });
    expect(h).toContain('data-state="disabled"');
    expect(h).toContain(`placeholder="${S.limitReached}"`);
    expect(h).toMatch(/<input[^>]*disabled/);
    expect((h.match(/<button[^>]*disabled/g) ?? []).length).toBe(2);
    expect(h).toContain('aria-disabled="true"');
  });

  it('listening: the mic says so with aria-pressed only; its name does not change (one signal, not "Stop listening, pressed")', () => {
    const h = html({ listening: true });
    expect(h).toMatch(/data-chat="mic"[^>]*aria-pressed="true"|aria-pressed="true"[^>]*data-chat="mic"/);
    expect(h).toContain(`aria-label="${S.mic}"`);
    expect(h).not.toContain('Stop listening');
    expect(h).toContain('data-listening="true"');
    expect(html()).toMatch(/aria-pressed="false"/);
  });

  it('the voice note is not a tooltip: the mic has no title, and is described by the visible note when one is named', () => {
    expect(html()).not.toMatch(/data-chat="mic"[^>]*title=/);
    expect(html({ micDescribedBy: 'chat-voice-note' })).toMatch(/data-chat="mic"[^>]*aria-describedby="chat-voice-note"/);
  });

  it('where there is no speech engine the mic is not drawn at all: the field and the send button remain', () => {
    const h = html({ mic: false });
    expect(h).not.toContain('data-chat="mic"');
    expect(h).toContain('data-chat="send"');
    expect([...h.matchAll(/<(input|button)\b/g)].map((m) => m[1])).toEqual(['input', 'button']);
  });

  it('while sending the mic is visibly disabled (not silently ignored); the send button stays pressed, not disabled', () => {
    const h = html({ value: 'x', sending: true });
    expect(h).toMatch(/<button[^>]*data-chat="mic"[^>]*\sdisabled(?:=|>|\s)/);
    expect(h).not.toMatch(/<button[^>]*data-chat="send"[^>]*\sdisabled(?:=|>|\s)/);
  });

  it('the mic and send marks are drawn as outlines (stroke, no solid fill): the mic is a violet ICON on a knob, as in the picked look', () => {
    const h = html();
    const mic = /data-chat="mic"[\s\S]*?<\/button>/.exec(h)![0];
    expect(mic).toContain('stroke="currentColor"');
    expect(mic).not.toMatch(/fill="currentColor"/);
    expect(h.match(/width="18" height="18"/g)).toHaveLength(2); // both icons scaled with the 36 px knobs (44 px knobs had 20 px icons)
    expect(h).not.toContain('width="20" height="20"');
  });

  it('no inline style, no hard-coded colour, no guide line', () => {
    expect(html({ value: 'x' })).not.toMatch(/\sstyle=|#[0-9a-f]{6}|guide|<line\b/i);
  });
});

describe('behaviour in the (fake) DOM', () => {
  async function rig(props: Partial<Parameters<typeof ChatInput>[0]> = {}) {
    undo = installDom();
    const calls = { input: [] as string[], submit: 0, mic: 0, esc: 0 };
    const root = await mount(
      <ChatInput {...base} {...props} onInput={(v) => calls.input.push(v)} onSubmit={() => calls.submit++} onMic={() => calls.mic++} onEscape={() => calls.esc++} />,
    );
    return { root, calls, field: root.byTag('input')[0] as FakeElement & { value: string } };
  }
  const btn = (root: FakeElement, name: string) => root.byAttr('data-chat', name)[0]!;

  it('RV25: the round send button sits inside the field (a direct child of the neumorphic field root) in every state, as in the hero', async () => {
    for (const p of [{}, { value: 'who' }, { value: 'who', sending: true }, { disabled: true, disabledReason: S.limitReached }, { mic: false }]) {
      const { root } = await rig(p);
      const field = root.byAttr('data-chat', 'field')[0]!;
      expect(field.getAttribute('data-input-style')).toBe('neumorphic');
      expect(field.getAttribute('class')).toMatch(/\bask-box\b/);
      expect(btn(root, 'send').parentNode).toBe(field);
      undo();
    }
  });

  it('typing reports the value; Enter submits; Shift+Enter and Enter while composing do not', async () => {
    const { field, calls } = await rig({ value: 'who' });
    field.value = 'who owns it';
    field.fire('input');
    expect(calls.input).toEqual(['who owns it']);
    field.fire('keydown', { key: 'Enter' });
    expect(calls.submit).toBe(1);
    field.fire('keydown', { key: 'Enter', shiftKey: true });
    field.fire('keydown', { key: 'Enter', isComposing: true });
    expect(calls.submit).toBe(1);
  });

  it('Escape reports itself (it stops listening)', async () => {
    const { field, calls } = await rig();
    field.fire('keydown', { key: 'Escape' });
    expect(calls.esc).toBe(1);
  });

  it('P1b: Escape is used up (defaultPrevented) only when onEscape says it did something, so the page sheet does not also close', async () => {
    undo = installDom();
    for (const [returned, prevented] of [[true, true], [false, false], [undefined, false]] as const) {
      const root = await mount(<ChatInput {...base} onInput={() => {}} onSubmit={() => {}} onMic={() => {}} onEscape={() => returned} />);
      const e = (root.byTag('input')[0] as FakeElement).fire('keydown', { key: 'Escape' });
      expect(e.defaultPrevented, `returned ${String(returned)}`).toBe(prevented);
    }
  });

  it('the send button submits only when there is text; the mic always reports a press', async () => {
    const empty = await rig();
    btn(empty.root, 'send').click();
    expect(empty.calls.submit).toBe(0);
    btn(empty.root, 'mic').click();
    expect(empty.calls.mic).toBe(1);
    undo();
    const full = await rig({ value: 'x' });
    btn(full.root, 'send').click();
    expect(full.calls.submit).toBe(1);
  });

  it('a disabled input ignores every action', async () => {
    const { root, calls, field } = await rig({ value: 'x', disabled: true });
    btn(root, 'send').click();
    btn(root, 'mic').click();
    field.fire('keydown', { key: 'Enter' });
    expect(calls.submit + calls.mic).toBe(0);
  });

  it('while sending, a second Enter or click does not send again', async () => {
    const { root, calls, field } = await rig({ value: 'x', sending: true });
    btn(root, 'send').click();
    btn(root, 'mic').click();
    field.fire('keydown', { key: 'Enter' });
    expect(calls.submit + calls.mic).toBe(0);
  });

  it('typing while the mic listens is allowed and is reported (the panel then stops listening)', async () => {
    const { field, calls } = await rig({ listening: true });
    field.value = 'a';
    field.fire('input');
    expect(calls.input).toEqual(['a']);
  });
});

const GONE = ['tra' + 'ce', 'ne' + 'on'].join('|'); // the two words that must not come back

describe('the owner dropped the edge animation (15 Nov): nothing is drawn round the field', () => {
  it('GUARD: the input renders no SVG other than the two icons (mic and send), and no edge-animation markup', () => {
    for (const h of [html(), html({ mic: false }), html({ disabled: true }), html({ value: 'hello', sending: true })]) {
      const svgs = h.match(/<svg\b[^>]*>/g) ?? [];
      expect(svgs.every((t) => /class="chat-icon"/.test(t))).toBe(true);
      expect(svgs.length).toBeLessThanOrEqual(2);
      expect(h).not.toMatch(new RegExp(`${GONE}|<filter|<clipPath|<defs|feGaussianBlur`, 'i'));
    }
    expect((html().match(/<svg\b/g) ?? []).length).toBe(2);
  });

  it('there is no switch or prop for it left: not in the module exports, and not in the input.tsx source (props and types are erased at runtime)', async () => {
    const mod = (await import('./input')) as Record<string, unknown>;
    expect(Object.keys(mod).filter((k) => new RegExp(GONE, 'i').test(k))).toEqual([]);
    const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'input.tsx'), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
    expect(src).not.toMatch(new RegExp(GONE, 'i'));
  });

  it('input stays cheap: input.tsx sets no timers, animation frames, observers, window listeners or effects', () => {
    const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'input.tsx'), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
    expect(src).not.toMatch(/setTimeout|setInterval|requestAnimationFrame|requestIdleCallback|Observer\b|addEventListener|useEffect|useLayoutEffect/);
  });
});
