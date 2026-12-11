// The empty Ask thread links to Trace and Insights. The key and local setup belong in the Ask dock.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FakeElement } from '../genui/testdom';
import { REPO } from '../testing/contracts';
import { caseBridge } from '../savecase/bridge';
import { KEY_CARD, KEY_GATE, S } from './strings';
import { rig, type Rig } from './testrig';

let current: Rig | null = null;
afterEach(async () => { await current?.dispose(); current = null; });

const WAYS = { trace: vi.fn(), insights: '#/insights' };
const open = async (props: Record<string, unknown> = {}) => (current = await rig({ props: { examplesOnly: true, ways: WAYS, ...props } }));
const card = (r: Rig) => r.root.byAttr('data-chat', 'key-card')[0];
describe('the navigation with no key', () => {
  it('offers only the Trace and Insights controls in the navigation', async () => {
    const r = await open();
    const nav = card(r)!;
    expect(nav.localName).toBe('nav');
    expect(nav.getAttribute('aria-label')).toBe(KEY_CARD.label);
    expect(nav.text).toBe(KEY_CARD.trace + KEY_CARD.insights);
  });

  it('sits in the empty thread with the welcome line, and the worked examples stay below it in the foot', async () => {
    const r = await open();
    const thread = r.root.byClass('chat-thread')[0]!;
    expect(thread.byClass('chat-welcome')[0]!.text).toBe(S.noAiWelcome);
    expect(thread.byAttr('data-chat', 'key-card').length).toBe(1);
    const foot = r.root.byClass('chat-foot')[0]!;
    expect(foot.byAttr('data-chat', 'key-card').length).toBe(0);
    expect(foot.byAttr('data-chat', 'chip').length).toBeGreaterThan(0);
  });

  it('is not drawn on a live door, and not once the thread holds a turn', async () => {
    const live = await open({ examplesOnly: false });
    expect(card(live)).toBeUndefined();
    await live.dispose();
    const r = await open({ initialAsk: 'Who owns Acme Ltd?' });
    await r.advance(700);
    expect(r.turns().length).toBeGreaterThan(0);
    expect(card(r)).toBeUndefined();
  });

  // Owner #953: New case only empties the chat. The card (with Open Insights) is the intro to a thread nobody has used, so a thread emptied after use does not draw it.
  it('is not drawn again when New case empties a thread that held a turn: no Open Insights button appears', async () => {
    const r = await open({ initialAsk: 'Who owns Acme Ltd?' });
    await r.advance(700);
    expect(r.turns().length).toBeGreaterThan(0);
    expect(card(r)).toBeUndefined();
    await r.act(() => { caseBridge.startNewChat(false); });
    expect(r.turns()).toHaveLength(0);
    expect(card(r)).toBeUndefined();
    expect(r.root.byAttr('data-chat', 'key-insights')).toHaveLength(0);
    expect(r.root.byClass('chat-welcome')).toHaveLength(1);   // the thread is empty and still says how to start
  });
  it('New case on a thread nobody has used changes nothing: the first-view card stays', async () => {
    const r = await open();
    await r.act(() => { caseBridge.startNewChat(false); });
    expect(card(r)).toBeDefined();
  });
});

describe('the empty thread opens at its top', () => {
  it('is not scrolled to its end on mount, so the welcome line and part one are what shows first', async () => {
    Object.defineProperty(FakeElement.prototype, 'scrollHeight', { configurable: true, get: () => 900 }); // a tall thread: the card is taller than the box
    try {
      const r = await open();
      const thread = r.root.byClass('chat-thread')[0]! as FakeElement & { scrollTop?: number };
      expect(thread.scrollTop ?? 0).toBe(0);
    } finally {
      delete (FakeElement.prototype as unknown as { scrollHeight?: unknown }).scrollHeight;
    }
  });
});

describe('part one: what works now', () => {
  it('Open Trace is a button that calls the page\'s own mode switch, and Open Insights is a link to the Insights route', async () => {
    WAYS.trace.mockClear();
    const r = await open();
    const trace = card(r)!.byAttr('data-chat', 'key-trace')[0]!;
    expect(trace.localName).toBe('button');
    expect(trace.getAttribute('type')).toBe('button');
    expect(trace.text).toBe(KEY_CARD.trace);
    await r.act(() => { trace.click(); });
    expect(WAYS.trace).toHaveBeenCalledTimes(1);
    const insights = card(r)!.byAttr('data-chat', 'key-insights')[0]!;
    expect(insights.localName).toBe('a');
    expect(insights.getAttribute('href')).toBe('#/insights');
    expect(insights.text).toBe(KEY_CARD.insights);
  });

  it('is not drawn when the page gives no way to Trace or Insights', async () => {
    const r = await open({ ways: undefined });
    expect(card(r)).toBeUndefined();
    expect(r.root.byAttr('data-chat', 'key-trace').length).toBe(0);
    expect(r.root.byAttr('data-chat', 'key-insights').length).toBe(0);
  });
});

describe('the local route (AI-KEY-954 point 4, OWNER-1015)', () => {
  it('points to the local Ask command and the README Keys section', () => {
    const readme = readFileSync(join(REPO, 'README.md'), 'utf8');
    expect(KEY_GATE.command).toBe('ANTHROPIC_API_KEY=your-key make ai-dev');
    expect(`${KEY_GATE.selfBefore}${KEY_GATE.selfPath}${KEY_GATE.selfAfter}`).toBe('Then start the page in a second shell. All steps are in README.md (section Keys).');
    expect(readme).toContain('make ai-dev');
    expect(readme).toContain('ANTHROPIC_API_KEY');
    expect(readme).toContain(KEY_GATE.add);
  });
});

describe('the words follow the voice rules', () => {
  const words = [...Object.values(KEY_CARD), ...Object.values(KEY_GATE).filter((w) => !w.startsWith('https://'))];
  it('has no em dash, semicolon or exclamation mark, and every sentence is 20 words or fewer', () => {
    for (const w of words) {
      expect(w, w).not.toMatch(/[—–;!]/);
      for (const sentence of w.split(/(?<=\.)\s+/)) expect(sentence.split(/\s+/).length, sentence).toBeLessThanOrEqual(20);
    }
  });
  it('does not use the words the wording gate bans', () => {
    for (const w of words) expect(w, w).not.toMatch(/With AI|Without AI|no AI|AI off/);
  });
});
