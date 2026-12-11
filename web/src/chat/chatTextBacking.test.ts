// MODE-PANELS 2d (Orbit 19 Nov, after P2c): no node pixel touches a letter of the chat. P2c halved the brand field, but a faint node could
// still sit on the "Recorded example" label above an answer (review/mode-panels/P2c/compare-recorded-example-*). Each chat text line that
// lies on the field gets a soft backing in the panel's own colour: a solid core the size of the words and a feathered edge (a blurred shadow
// of the same colour), no border, no box. The field stays visible in the gutters, between messages and beside short labels.
// The text that sits on an opaque card already (the visitor's bubble, a notice) keeps its card and gets no backing.
// The pixel probe (built site, 8 states) is in the lane report.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { WEB } from '../testing/contracts';
import { MODES, parseRules, token } from './cssTokens';

const css = parseRules(readFileSync(join(WEB, 'src/chat/chat.css'), 'utf-8'));
const panel = readFileSync(join(WEB, 'src/chat/ChatPanel.tsx'), 'utf-8');
const sheet = parseRules(readFileSync(join(WEB, 'src/pages/explore/sheet/sheet.css'), 'utf-8'));

/** The chat's own text lines that can lie on the field: the label over an answer, the caption, the paragraph of facts, the welcome line. */
const ON_FIELD = ['.chat-answer > .chat-kicker', '.chat-caption', '.chat-welcome', '.chat-summary'];   // OWNER-1068: the paragraph above an answer's cards is one of them
const split = (sel: string) => sel.split(',').map((s) => s.trim());
const backing = css.filter((r) => r.at === null && ON_FIELD.every((s) => split(r.selector).includes(s)));

describe('MODE-PANELS 2d: a soft backing behind the chat text that lies on the field', () => {
  it('one rule, at no media query, backs the label over an answer, the caption and the welcome line', () => {
    expect(backing.length).toBe(1);
    // the visitor's bubble keeps its own colour: the label inside it is never backed (that would be a white box in a purple bubble)
    for (const s of split(backing[0]!.selector)) expect(s).not.toMatch(/chat-bubble|chat-user/);
  });
  it('the backing is the panel colour, solid under the words, feathered at the edge, with no border: no visible box', () => {
    const d = backing[0]!.decls;
    expect(d.get('background')).toBe('var(--p1)');
    // two shadows of the same colour, no offset: a thin solid ring that keeps the core solid past the rounding of the text box (the probe
    // found 1 to 4 faint pixels at the box edge without it), then a real blur: the soft edge
    const layers = (d.get('box-shadow') ?? '').split(/,\s*/);
    expect(layers.length).toBe(2);
    for (const l of layers) expect(l).toMatch(/^0 0 \S+ \S+ var\(--p1\)$/);
    const [ring, feather] = layers.map((l) => l.split(' '));
    expect(ring![2]).toBe('0');
    expect(ring![3]).toMatch(/^[1-9]\d*px$/);
    expect(['0', '0px']).not.toContain(feather![2]);
    expect(d.get('border')).toBeUndefined();
    expect(d.get('outline')).toBeUndefined();
    // the backing hugs the words: the block is as wide as its text, so the field shows beside a short label
    expect(d.get('width')).toBe('fit-content');
  });
  it('the panel colour is the ground under the chat on a desktop and in the phone sheet, so the backing reads as the panel itself', () => {
    expect(css.find((r) => r.at === null && r.selector === '.chat-panel')!.decls.get('background')).toBe('var(--p1)');
    // in the sheet the chat panel is see-through and the sheet is the ground, in the same colour
    const sheetGround = sheet.find((r) => r.selector === '.explore-sheet' && r.decls.has('background'));
    expect(sheetGround?.decls.get('background')).toBe('var(--p1)');
    expect(sheet.find((r) => r.selector === '.explore-sheet .chat-panel')!.decls.get('background')).toBe('transparent');
  });
  it('every other text block of the thread sits on an opaque card in every theme (bubble, notice)', () => {
    const cards: Record<string, string> = { '.chat-bubble': 'var(--live-soft)', '.chat-notice': 'var(--p3)' };
    for (const [sel, bg] of Object.entries(cards)) {
      expect(css.find((r) => r.at === null && r.selector === sel)!.decls.get('background'), sel).toBe(bg);
      for (const m of MODES) expect(token(m, bg.slice(4, -1)), `${sel} ${m}`).toMatch(/^#[0-9a-f]{6}$/i);
    }
  });
  it('the thread draws no text block that is neither backed nor carded (a new one must join one list or the other)', () => {
    const known = new Set(['chat-welcome', 'chat-kicker', 'chat-caption', 'chat-summary', 'chat-bubble', 'chat-notice', 'chat-sr', 'chat-turn', 'chat-user', 'chat-answer', 'chat-pending', 'chat-skel',
      // OWNER-1040: the introduction's example questions are buttons on the chip's own opaque card (--p3), so they are carded
      'chat-examples', 'chat-chip']);
    const thread = panel.slice(panel.indexOf('const renderTurn'), panel.indexOf('const empty ='));
    const welcome = /<p class="(chat-welcome)"/.exec(panel)?.[1];
    const classes = [...thread.matchAll(/class="([^"]+)"/g)].flatMap((m) => m[1]!.split(/\s+/));
    expect(welcome).toBe('chat-welcome');
    expect(classes.filter((c) => !known.has(c))).toEqual([]);
  });
  it('the field keeps its half strength and its place: the backing changes the words, not the field (its weight is the shared layer\'s, deco-nodes.css; chat.css has no rule for it)', () => {
    expect(css.filter((r) => /deco-nodes/.test(r.selector)).map((r) => r.selector)).toEqual([]);
    const shared = parseRules(readFileSync(join(WEB, 'src/deco-nodes/deco-nodes.css'), 'utf-8')).find((r) => r.selector === '.deco-nodes' && r.at === null)!;
    expect(shared.decls.get('opacity')).toBe('.5');
  });
});
