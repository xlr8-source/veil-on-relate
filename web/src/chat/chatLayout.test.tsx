// G1b v2 chat lane: the pair (V left and alive, Archie right and still), the thinking beat and the build-in, the folded "Try asking",
// the voice note per ruling G1, the "more below" cue, and the CSS that holds the layout (panel fills its cell, the thread is the one scroller).
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MASCOT_STATES } from '../contracts/mascot';
import uiText from '../../../contracts/ui_text.json';
import { FakeElement } from '../genui/testdom';
import { T } from '../genui/strings';
import { P } from '../pages/shared/strings';
import { V_PERSONA, chatPersona } from '../mascot/registry';
import { parseRules } from './cssTokens';
import { PANE_ARCHIE_W, PANE_V } from './paneMascot';
import { S } from './strings';
import { FakeRecognition, rig, withTokens, type Rig } from './testrig';

const DIR = dirname(fileURLToPath(import.meta.url));
const cssSource = readFileSync(join(DIR, 'chat.css'), 'utf-8');
const rules = parseRules(cssSource);
const decl = (sel: string, prop: string, at: string | null = null) => rules.find((r) => r.at === at && r.selector === sel)?.decls.get(prop);

let current: Rig | null = null;
afterEach(async () => { await current?.dispose(); current = null; FakeRecognition.last = null; FakeRecognition.count = 0; vi.resetModules(); });
const open = async (opts: Parameters<typeof rig>[0] = {}) => (current = await rig(opts));

/** Every string inside a value (a string, a list or an object), as a flat list. */
function flatStrings(v: unknown): string[] {
  if (typeof v === 'string') return [v];
  if (v && typeof v === 'object') return Object.values(v).flatMap(flatStrings);
  return [];
}
/** The sentences of the text that name Relate, Neo4j or Archie and also carry a word of checking, verifying, approving or reviewing. */
const ASSURANCE = /supervis|check|verif|approv|validat|review|guarantee|vet|signs? off|signed off|vouch|endors|oversee/i;
function brandAssurance(text: string): string[] {
  return text.split(/(?<=[.!?])\s+/).filter((sentence) => /\b(relate|neo4j|archie)\b/i.test(sentence) && ASSURANCE.test(sentence));
}
async function ask(r: Rig, q = 'Who controls Brindle Mill Foods Ltd?') {
  await r.type(q);
  await r.enter();
}

describe('E1: the V on the left (alive), Archie on the right (still)', () => {
  it('the registry: the chat persona is Archie, a still image (switch on); the V rig is the live one on the left', () => {
    expect(chatPersona().id).toBe('archie');
    expect(chatPersona().kind).toBe('static');
    expect(V_PERSONA.kind).toBe('rig');
  });

  it('the head holds the V first and Archie second, both inside the one header', async () => {
    const r = await open();
    const head = r.root.byClass('chat-head')[0]!;
    const pair = head.byClass('mascot');
    expect(pair.map((m) => m.getAttribute('data-persona'))).toEqual(['v', 'archie']);
    expect(pair[0]!.byTag('svg').length).toBe(1);
    expect(pair[1]!.byTag('img').length).toBe(1);
  });

  it('Archie is the official file as it is: the same src, the image never gets an animation hook, the frame is held still and says no status', async () => {
    const r = await open();
    const archie = r.root.byClass('mascot').find((m) => m.getAttribute('data-persona') === 'archie')!;
    const img = archie.byTag('img')[0]!;
    expect(img.getAttribute('src')).toMatch(/archie-mascot\.png$/);
    expect(img.getAttribute('style')).toBeNull();
    const frame = archie.byClass('mascot-frame')[0]!;
    expect(frame.getAttribute('data-motion')).toBe('off');
    expect(archie.byAttr('role', 'status').length).toBe(0);
    // through a whole exchange the V changes state and Archie's frame does not
    const seen = new Set<string>();
    withTokens();
    await ask(r);
    for (let i = 0; i < 40; i++) {
      await r.advance(50);
      seen.add(frame.getAttribute('data-state')!);
      expect(frame.getAttribute('data-motion')).toBe('off');
    }
    expect([...seen]).toEqual(['asleep']);
    expect(img.getAttribute('src')).toMatch(/archie-mascot\.png$/);
  });

  it('the V is the one the machine drives: it wakes and thinks while Archie sits', async () => {
    const r = await open();
    withTokens();
    await ask(r);
    await r.advance(10);
    expect(r.mascotState()).toBe('waking');
    await r.advance(400);
    expect(r.mascotState()).toBe('thinking');
  });

  // MODE-PANELS (c), on purpose: the pair no longer sits big in the middle of the empty panel (96) and in a row of its own after it (48).
  // It is the mark of the header band in every state (the sizes of paneMascot.ts), so the panel reads as one surface.
  it('the pair is the mark of the header band, at the pane sizes, before and after the first answer, V left, Archie right', async () => {
    const r = await open();
    const panel = r.root.byAttr('data-chat', 'panel')[0]!;
    expect(panel.getAttribute('data-empty')).toBe('true');
    const px = () => r.root.byClass('chat-head')[0]!.all((e) => e.localName === 'svg' || e.localName === 'img').map((e) => e.getAttribute('width'));
    expect(px()).toEqual([String(PANE_V), String(PANE_ARCHIE_W)]); // RV10: no frame on Archie; PANE-MASCOT: his picture is as high as the V's drawn body
    expect(r.root.byClass('chat-head')[0]!.byClass('mode-head-mark')[0]!.byClass('mascot').length).toBe(2);
    await ask(r);
    await r.advance(600);
    expect(panel.attrs.has('data-empty')).toBe(false);
    expect(px()).toEqual([String(PANE_V), String(PANE_ARCHIE_W)]);
  });

  it('the band says the mode after the pair: the label and the line the page computed, in one row with the figures', async () => {
    const r = await open({ props: { head: { label: 'Worked examples', line: 'Pick one to see how Ask answers.' } } });
    const head = r.root.byClass('chat-head')[0]!;
    expect(head.className.split(' ')).toEqual(['mode-head', 'chat-head']);
    expect(head.getAttribute('data-chat')).toBe('head');
    expect(head.byTag('h2')[0]!.text).toBe('Worked examples');
    expect(head.byClass('mode-head-line')[0]!.text).toBe('Pick one to see how Ask answers.');
    // the welcome line is still the empty thread's own (RV31 wording), centred under the band, not a second header
    expect(r.root.byClass('chat-thread')[0]!.byClass('chat-welcome').length).toBe(1);
    await r.dispose();
    current = await rig();
    expect(current.root.byClass('chat-head')[0]!.byTag('h2').length).toBe(0); // no words given, none invented: the text is never static
  });

  it('switch off: the V is alone in the band\'s mark slot, still alive, and the words follow it (one-flip fallback)', async () => {
    vi.resetModules();
    vi.doMock('../brand', async (orig) => ({ ...(await orig<typeof import('../brand')>()), BRAND_ON: false }));
    const registry = await import('../mascot/registry');
    expect(registry.chatPersona().id).toBe('v'); // with the switch off the chat persona is the V, so the panel draws the V once
    expect(Object.keys(registry.PERSONAS)).toEqual(['v']);
    const fresh = await import('./testrig');
    const r = await fresh.rig({ props: { head: { label: 'Worked examples', line: 'Pick one to see how Ask answers.' } } });
    try {
      expect(r.root.byClass('mascot').map((m) => m.getAttribute('data-persona'))).toEqual(['v']);
      expect(r.root.byTag('img').length).toBe(0);
      expect(r.root.byAttr('data-chat', 'panel')[0]!.getAttribute('data-empty')).toBe('true');
      const head = r.root.byClass('chat-head')[0]!;
      expect(head.byClass('mode-head-mark')[0]!.byClass('mascot').length).toBe(1);
      expect(head.byTag('h2')[0]!.text).toBe('Worked examples');
    } finally {
      await r.dispose();
      vi.doUnmock('../brand');
    }
  });

  it('no text says Relate or Neo4j supervises, checks or approves the answers (MA1: the pairing is visual only)', async () => {
    const r = await open();
    await ask(r);
    await r.advance(600);
    expect(r.root.text).not.toMatch(/supervis|approv|oversee|vouch|endors/i);
    for (const v of Object.values(S)) expect(v).not.toMatch(/supervis|approv|oversee|vouch|endors/i);
    // MA1 widened: a sentence that names Relate, Neo4j or Archie never carries a word of checking, vetting or backing the answer
    const strings = [r.root.text, ...flatStrings(S), ...flatStrings(T), ...flatStrings(P), ...flatStrings(uiText)];
    expect(strings.length).toBeGreaterThan(50);
    for (const text of strings) expect(brandAssurance(text), text).toEqual([]);
  });

  it('the guard itself: it flags "Relate checks your answer" and "Neo4j verifies it" and lets unrelated sentences through', () => {
    expect(brandAssurance('Relate checks your answer.')).toEqual(['Relate checks your answer.']);
    expect(brandAssurance('Ask. Neo4j verifies it.')).toEqual(['Neo4j verifies it.']);
    expect(brandAssurance('Thinking. Archie checks the answer.').length).toBe(1);
    expect(brandAssurance('Check the date. Relate is built on Neo4j.')).toEqual([]);
    expect(brandAssurance('Answer ready. Relate signs off on it.')).toEqual(['Relate signs off on it.']);
    expect(brandAssurance('Relate vouches for the rest.')).toEqual(['Relate vouches for the rest.']);
  });
});

describe('E2: the thinking beat and the build-in', () => {
  it('while the answer is pending the V thinks and a calm skeleton row stands in the thread; the cards arrive after one beat', async () => {
    const r = await open();
    withTokens();
    await ask(r);
    await r.advance(10);
    const skeleton = () => r.root.byAttr('data-chat', 'pending');
    expect(skeleton().length).toBe(1);
    expect(skeleton()[0]!.getAttribute('aria-hidden')).toBe('true');
    expect(r.root.byAttr('data-genui-card').length).toBe(0);
    await r.advance(400); // the wake ends: the V is thinking, the skeleton stays
    expect(r.mascotState()).toBe('thinking');
    expect(skeleton().length).toBe(1);
    expect(r.root.byAttr('data-genui-card').length).toBe(0);
    await r.advance(400); // one beat of thinking, then the answer
    expect(skeleton().length).toBe(0);
    expect(r.root.byAttr('data-genui-card').length).toBeGreaterThan(0);
    await r.advance(10);
    expect(['highlighting', 'done']).toContain(r.mascotState());
  });

  it('the screen reader hears "thinking" and then the caption, never a claim about where the answer ran', async () => {
    const r = await open();
    withTokens();
    await ask(r);
    await r.advance(10);
    const say = () => r.root.byAttr('data-chat', 'announce')[0]!.text;
    expect(say()).toBe(S.thinking);
    expect(S.thinking).not.toMatch(/relate|running|live|query|ran\b/i);
    await r.advance(900);
    expect(say()).toBe('Owners of Brindle Mill Foods Ltd, two layers deep.'); // the fixture caption, unchanged (S10 waits for pass 2)
  });

  it('reduced motion: no skeleton wait, the final state at once, and the cards say motion is reduced', async () => {
    const r = await open({ reduced: true });
    withTokens();
    await ask(r);
    await r.advance(10);
    expect(r.root.byAttr('data-chat', 'pending').length).toBe(0);
    expect(r.root.byAttr('data-genui-card').length).toBeGreaterThan(0);
    expect(r.root.byAttr('data-genui', 'payload')[0]!.getAttribute('data-motion')).toBe('reduced');
    for (const c of r.root.byAttr('data-genui-card')) expect(c.getAttribute('data-motion')).toBe('reduced');
  });

  it('a page that cannot read the motion tokens invents no wait either: the answer is there at once (the old path)', async () => {
    const r = await open();
    await ask(r);
    await r.advance(10);
    expect(r.root.byAttr('data-chat', 'pending').length).toBe(0);
    expect(r.root.byAttr('data-genui-card').length).toBeGreaterThan(0);
  });

  it('a failure ends the thinking: the skeleton goes, the notice shows, and the field is free again', async () => {
    const failing = { ...(await open()).backend, explore: async () => { throw new Error('boom'); } };
    await current!.dispose();
    const r = await open({ backend: failing as never });
    withTokens();
    await ask(r, 'q');
    await r.advance(50);
    expect(r.root.byAttr('data-chat', 'pending').length).toBe(0);
    expect(r.root.byAttr('data-level', 'error').length).toBe(1);
  });

  it('the cards build in in order: each card carries its place, its parts are numbered in the order they sit, and never skip back', async () => {
    const r = await open();
    await ask(r);
    await r.advance(600);
    const cards = r.root.byAttr('data-genui-card');
    expect(cards.length).toBeGreaterThanOrEqual(2);
    const places = cards.map((c) => Number(c.style['--card']));
    expect(places).toEqual([...places].sort((a, b) => a - b));
    expect(new Set(places).size).toBe(places.length);
    for (const c of cards) {
      const parts = c.byAttr('data-part').map((p) => Number(p.getAttribute('data-part')));
      expect(parts.length).toBeGreaterThan(1);
      expect(parts).toEqual([...parts].sort((a, b) => a - b));
      expect(parts[0]).toBe(1);
      for (const p of c.byAttr('data-part')) expect(p.style['--part']).toBe(p.getAttribute('data-part'));
    }
    // the chain draws and the counters count: the markup the keyframes act on is there
    const chain = r.root.byAttr('data-kind', 'chain_card')[0]!;
    expect(chain.byClass('gu-comet').length).toBeGreaterThan(0);
    expect(chain.byClass('gu-count-live').length).toBeGreaterThan(0);
  });

  it('the CSS of the build-in moves only opacity and transform and reads its times from tokens; the caption and skeleton animate only where motion is allowed', () => {
    const anim = rules.filter((r) => r.decls.has('animation'));
    expect(anim.length).toBeGreaterThan(1);
    for (const a of anim) expect(a.at, a.selector).toMatch(/prefers-reduced-motion:\s*no-preference/);
    expect(decl('.chat-skel', 'animation', '@media (prefers-reduced-motion: no-preference)')).toMatch(/var\(--cycle-calm\)/);
    expect(decl('.chat-caption', 'animation', '@media (prefers-reduced-motion: no-preference)')).toMatch(/var\(--dur-build\) var\(--ease-out\)/);
  });
});

describe('C2: "Try asking" is full rows, and one row after the first answer', () => {
  const group = (r: Rig) => r.root.byClass('chat-chips')[0]!;
  const chipTexts = (r: Rig) => r.root.byAttr('data-chat', 'chip').map((c) => c.text);

  it('empty panel: all five chips (the chart chip second, OWNER #1043), no More button', async () => {
    const r = await open();
    await r.advance(5);
    expect(chipTexts(r)).toEqual(['Who controls it', 'Chart by country', 'Top 100', 'Held outside the UK', 'Ownership loops']);
    expect(r.root.byAttr('data-chat', 'chips-more').length).toBe(0);
    expect(group(r).attrs.has('data-folded')).toBe(false);
  });

  it('after the first answer the row folds to the first two chips and a More button that names what it opens', async () => {
    const r = await open();
    await r.advance(5);
    await ask(r);
    await r.advance(600);
    expect(chipTexts(r)).toEqual(['Who controls it', 'Chart by country']);   // the chart chip is in the first row, not behind More
    expect(group(r).getAttribute('data-folded')).toBe('true');
    const more = r.root.byAttr('data-chat', 'chips-more')[0]!;
    expect(more.text).toBe('More');
    expect(more.getAttribute('aria-expanded')).toBe('false');
    expect(r.root.byAttr('id', more.getAttribute('aria-controls')!).length).toBe(1);
  });

  it('More opens the rest and says Fewer; Fewer folds it again; a chip in the open row still asks', async () => {
    const r = await open();
    await r.advance(5);
    await ask(r);
    await r.advance(600);
    await r.press('chips-more');
    expect(chipTexts(r).length).toBe(5);
    expect(r.root.byAttr('data-chat', 'chips-more')[0]!.text).toBe('Fewer');
    expect(r.root.byAttr('data-chat', 'chips-more')[0]!.getAttribute('aria-expanded')).toBe('true');
    expect(group(r).attrs.has('data-folded')).toBe(false);
    await r.press('chips-more');
    expect(chipTexts(r).length).toBe(2);
    const before = r.explore.mock.calls.length;
    r.root.byAttr('data-chat', 'chip')[1]!.click();
    await r.advance(600);
    expect(r.explore.mock.calls.length).toBe(before + 1);
  });

  it('the CSS: the chips wrap and each one grows, so every row runs the full width (rows of 90% or more)', () => {
    expect(decl('.chat-chips', 'flex-wrap')).toBe('wrap');
    expect(decl('.chat-chip', 'flex')).toBe('1 1 auto');
    expect(decl('.chat-chip', 'text-align')).toBe('center');
    expect(decl('.chat-chips-label', 'flex')).toBe('1 0 100%'); // the label is its own line, so a row of chips is chips only
    expect(decl('.chat-chips[data-folded="true"] .chat-chips-label', 'display')).toBe('none');
  });
});

describe('G1 (replaced by RV11): there is no voice line under the field; the notice lives in the popover on the mic (voiceConsent.test.tsx)', () => {
  it('before, while and after listening the dock never holds the voice note or an info button', async () => {
    const r = await open({ speech: FakeRecognition });
    const none = () => {
      expect(r.root.byAttr('data-chat', 'voice-note').length).toBe(0);
      expect(r.root.byAttr('data-chat', 'voice-info').length).toBe(0);
    };
    none();
    await r.press('mic');
    await r.advance(400);
    expect(r.mascotState()).toBe('listening');
    none();
    await r.act(async () => { FakeRecognition.last!.say('who owns it', true); });
    await r.advance(50);
    none();
  });
});

describe('RV19c: a chip row that scrolls sideways says so (never a silent clip)', () => {
  it('the row carries data-more="end" only while a chip is still past its end edge', async () => {
    const r = await open();
    await r.advance(5);
    const row = r.root.byClass('chat-chips')[0]! as FakeElement & Record<string, number>;
    expect(row.attrs.has('data-more')).toBe(false);
    Object.assign(row, { scrollWidth: 480, clientWidth: 390, scrollLeft: 0 });
    await r.act(async () => { row.fire('scroll'); });
    expect(row.getAttribute('data-more')).toBe('end');
    row.scrollLeft = 88; // 2 px still past the edge
    await r.act(async () => { row.fire('scroll'); });
    expect(row.getAttribute('data-more')).toBe('end');
    row.scrollLeft = 89; // 1 px is rounding, not "more"
    await r.act(async () => { row.fire('scroll'); });
    expect(row.attrs.has('data-more')).toBe(false);
  });
});

describe('MODE-PANELS 2b: after a chip asks, the sideways row goes back to its start (the first chip is never left cut at the edge)', () => {
  // In the phone sheet at half the row scrolls sideways. A tap on a chip past the edge scrolled the row to show it, and the row stayed
  // there: the first chip was left cut at the start edge (measured in the browser: scrollLeft 90 of 90 after the tap, the first chip at -74 px).
  type Row = FakeElement & Record<string, unknown> & { scrollLeft: number };
  const scrolled = (r: Rig): Row => {
    const row = r.root.byClass('chat-chips')[0]! as Row;
    Object.assign(row, { scrollWidth: 480, clientWidth: 390, scrollLeft: 90 });
    return row;
  };
  it('a tap or a click on a chip: the row is at its start again, and stays there when the answer comes', async () => {
    const r = await open();
    await r.advance(5);
    const row = scrolled(r);
    r.root.byAttr('data-chat', 'chip')[3]!.click();
    expect(row.scrollLeft).toBe(0);
    row.scrollLeft = 90; // the browser scrolls a focused chip into view again while the answer is on its way
    await r.advance(600);
    expect(r.turns().length).toBeGreaterThan(1);
    expect(row.scrollLeft).toBe(0);
    expect(row.getAttribute('data-more')).toBe('end'); // measured again from the start: the rest of the row is past the end edge
  });
  it('a keyboard user keeps the chip they are on in view: with focus visible on a chip in the row, the row is left where it is', async () => {
    const r = await open();
    await r.advance(5);
    const row = scrolled(r);
    const chip = r.root.byAttr('data-chat', 'chip')[3]! as FakeElement & { matches?: (q: string) => boolean };
    chip.matches = (q: string) => q === ':focus-visible';
    row.contains = (n: unknown) => n === chip;
    (globalThis as unknown as { document: { activeElement: unknown } }).document.activeElement = chip;
    chip.click();
    await r.advance(600);
    expect(row.scrollLeft).toBe(90);
  });
  // review nit: an engine without :focus-visible (iOS before 15.4) throws on the selector; the row then goes home as for a tap, no error
  it('an engine that does not know :focus-visible: the call does not throw, the row goes back to its start', async () => {
    const r = await open();
    await r.advance(5);
    const row = scrolled(r);
    const chip = r.root.byAttr('data-chat', 'chip')[3]! as FakeElement & { matches?: (q: string) => boolean };
    chip.matches = (q: string) => { throw new SyntaxError(`'${q}' is not a valid selector`); };
    row.contains = (n: unknown) => n === chip;
    (globalThis as unknown as { document: { activeElement: unknown } }).document.activeElement = chip;
    chip.click();
    expect(row.scrollLeft).toBe(0);
    await r.advance(600);
    expect(row.scrollLeft).toBe(0);
  });
});

describe('the thread is the one scroller, with a "more below" cue', () => {
  it('the cue is aria-hidden and shows only while there is more below the visible part', async () => {
    const r = await open();
    const thread = r.root.byClass('chat-thread')[0]! as FakeElement & Record<string, number>;
    const cue = r.root.byAttr('data-chat', 'more')[0]!;
    expect(cue.getAttribute('aria-hidden')).toBe('true');
    expect(cue.attrs.has('data-show')).toBe(false);
    Object.assign(thread, { scrollHeight: 1000, clientHeight: 300, scrollTop: 0 });
    await r.act(async () => { thread.fire('scroll'); });
    expect(cue.getAttribute('data-show')).toBe('true');
    thread.scrollTop = 698; // 2 px still below
    await r.act(async () => { thread.fire('scroll'); });
    expect(cue.getAttribute('data-show')).toBe('true');
    thread.scrollTop = 699; // 1 px is rounding, not "more"
    await r.act(async () => { thread.fire('scroll'); });
    expect(cue.attrs.has('data-show')).toBe(false);
    thread.scrollTop = 700;
    await r.act(async () => { thread.fire('scroll'); });
    expect(cue.attrs.has('data-show')).toBe(false);
  });
});

describe('chat.css: the panel fills its cell and only the thread scrolls', () => {
  it('the panel is the cell high; the thread takes the rest and may shrink; nothing but the thread has an overflow of auto or scroll', () => {
    expect(decl('.chat-panel', 'height')).toBe('100%');
    expect(decl('.chat-panel', 'min-height')).toBe('0');
    expect(decl('.chat-thread', 'flex')).toBe('1');
    expect(decl('.chat-thread', 'min-height')).toBe('0');
    expect(decl('.chat-thread', 'overflow-y')).toBe('auto');
    for (const r of rules) {
      for (const p of ['overflow', 'overflow-y', 'overflow-x']) {
        const v = r.decls.get(p);
        if (v && /auto|scroll/.test(v)) expect(r.selector, `${p}: ${v}`).toBe('.chat-thread');
      }
    }
  });

  // MODE-PANELS (a, c), on purpose: the empty panel no longer centres a big pair in a head that shares the height (flex 1, centred) and
  // the talk row no longer pushes the V and Archie to opposite corners (space-between). The head is the same band in every state.
  it('the head is the same band in every state: no rule grows or centres it when the panel is empty; the empty thread centres the welcome', () => {
    expect(rules.filter((r) => /data-empty/.test(r.selector) && /\.chat-head/.test(r.selector))).toEqual([]);
    expect(decl('.chat-head', 'justify-content')).toBeUndefined();
    expect(decl('.chat-head', 'flex')).toBeUndefined(); // the band's own rule (modeHead.css) says flex: none
    expect(decl('.chat-panel[data-empty="true"] .chat-thread', 'align-items')).toBe('center');
  });

  // MODE-PANELS review MUST-1: a bare `justify-content: center` on a scroll container pushes the overflow above the start edge, where no
  // scroll reaches it, so on a short phone (360 x 740, 375 x 667, half sheet) the welcome line lost its first line. Auto block margins
  // centre the line where it fits and fall to 0 where it does not, so every line stays reachable by scroll.
  it('the empty thread centres the welcome with auto block margins, never with a bare centre on the scroller (overflow stays reachable)', () => {
    expect(decl('.chat-panel[data-empty="true"] .chat-welcome', 'margin-block')).toBe('auto');
    const sheetRules = parseRules(readFileSync(join(DIR, '../pages/explore/sheet/sheet.css'), 'utf-8'));
    for (const r of [...rules, ...sheetRules]) {
      if (!/\.chat-thread\b/.test(r.selector)) continue;
      for (const p of ['justify-content', 'align-content']) {
        const v = r.decls.get(p);
        if (v) expect(v, `${r.selector} { ${p}: ${v} }`).not.toMatch(/^(center|end|flex-end|space-around|space-evenly)$/);
      }
    }
  });

  // MODE-PANELS (b), on purpose: the cue was sticky at the foot of the thread, painted a gradient to solid --p1 over the last lines and
  // put its chevron chip on the text. It is now a row of the foot band, under the band's hairline, so it is never drawn over a bubble.
  it('the cue is a row of the foot band: in flow, not sticky, no gradient, no chip; pointer-transparent; it fades with opacity', () => {
    const d = (p: string) => decl('.chat-more', p);
    expect(d('position')).toBeUndefined();
    expect(d('margin-top')).toBeUndefined();
    expect(d('background')).toBeUndefined();
    expect(cssSource.replace(/\/\*[\s\S]*?\*\//g, '')).not.toMatch(/linear-gradient\(to bottom, transparent, var\(--p1\)\)/);
    expect(decl('.chat-more-icon', 'background')).toBeUndefined();
    expect(decl('.chat-more-icon', 'box-shadow')).toBeUndefined();
    expect(d('height')).toBe('var(--space-3)');
    expect(d('pointer-events')).toBe('none');
    expect(d('opacity')).toBe('0');
    expect(decl('.chat-more[data-show="true"]', 'opacity')).toBe('1');
    expect(d('transition')).toMatch(/^opacity var\(--dur-base\)/);
  });
});

describe('MODE-PANELS (b): the bottom of the thread is as clean as the top', () => {
  it('the cue is the first row of the foot, never inside the thread; the thread ends on its last turn', async () => {
    const r = await open();
    const thread = r.root.byClass('chat-thread')[0]!;
    const foot = r.root.byClass('chat-foot')[0]!;
    expect(thread.byAttr('data-chat', 'more').length).toBe(0);
    const footKids = foot.childNodes.filter((n): n is FakeElement => n instanceof FakeElement);
    expect(footKids[0]!.getAttribute('data-chat')).toBe('more');
    await ask(r);
    await r.advance(600);
    const kids = thread.childNodes.filter((n): n is FakeElement => n instanceof FakeElement);
    expect(kids.at(-1)!.getAttribute('data-chat')).toBe('turn');
  });

  it('in the empty panel nothing can scroll: the cue row steps aside and the chips keep their own room under the hairline', () => {
    expect(decl('.chat-panel[data-empty="true"] .chat-more', 'display')).toBe('none');
    expect(decl('.chat-panel[data-empty="true"] .chat-chips', 'padding-top')).toBe('var(--space-2)');
  });

  it('the foot is an opaque band with a hairline on top, the panel colour, its bottom corners following the panel', () => {
    expect(decl('.chat-foot', 'background')).toBe('var(--p1)');
    expect(decl('.chat-foot', 'border-top')).toBe('1px solid var(--hair)');
    expect(decl('.chat-foot', 'flex')).toBe('none');
    expect(decl('.chat-foot', 'border-bottom-left-radius')).toBe('inherit');
    expect(decl('.chat-foot', 'border-bottom-right-radius')).toBe('inherit');
  });

  it('the thread sits in the body between the two bands, with room under its last turn, so the last bubble is never cut', async () => {
    const r = await open();
    const panel = r.root.byAttr('data-chat', 'panel')[0]!;
    const kids = panel.childNodes.filter((n): n is FakeElement => n instanceof FakeElement).map((k) => k.className);
    expect(kids).toEqual(['mode-head chat-head', 'chat-body', 'chat-sr', 'chat-foot']);
    expect(r.root.byClass('chat-body')[0]!.byClass('chat-thread').length).toBe(1);
    expect(decl('.chat-body', 'position')).toBe('relative');
    expect(decl('.chat-body', 'flex')).toBe('1');
    expect(decl('.chat-body', 'min-height')).toBe('0');
    expect(decl('.chat-thread', 'padding')).toBe('var(--space-4)');
  });
});
