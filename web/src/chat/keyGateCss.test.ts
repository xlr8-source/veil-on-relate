// OWNER-1013 (owner #1013): "Add your AI key" sits at the right end of the gate row, drawn as the Save case button (same size and style),
// and the row's two edges are the chips' two edges above it. Read from the two stylesheets, so the button cannot drift from Save case.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseRules } from './cssTokens';

const DIR = dirname(fileURLToPath(import.meta.url));
const chat = parseRules(readFileSync(join(DIR, 'chat.css'), 'utf-8'));
const save = parseRules(readFileSync(join(DIR, '..', 'savecase', 'saveCase.css'), 'utf-8'));

type Rules = ReturnType<typeof parseRules>;
/** What reaches `cls` itself (not a state or a descendant) in one at-rule context, later rules winning, as the cascade does for equal weight. */
const decls = (rules: Rules, cls: string, at: string | null = null): Map<string, string> => {
  const out = new Map<string, string>();
  for (const r of rules) if (r.at === at && r.selector.split(',').map((s) => s.trim()).includes(cls)) for (const [k, v] of r.decls) out.set(k, v);
  return out;
};
const COARSE = '@media (pointer: coarse), (max-width: 480px)';
const COARSE_CHAT = '@media (pointer: coarse)';

describe('the Add your AI key button is a Save case button (owner #1013)', () => {
  const add = decls(chat, '.chat-keygate-add');
  const sav = decls(save, '.explore-save-btn');

  it('has Save case\'s fill, ink, shadow, corner, padding and type', () => {
    for (const p of ['padding', 'border', 'border-radius', 'background', 'color', 'box-shadow', 'font-size', 'font-weight', 'white-space']) {
      expect(add.get(p), p).toBeDefined();
      expect(add.get(p), p).toBe(sav.get(p));
    }
  });

  it('is as tall as Save case (32 px), and 44 px where Save case is: touch and narrow screens', () => {
    expect(sav.get('height')).toBe('32px');
    expect(add.get('min-height')).toBe(sav.get('height'));
    expect(decls(save, '.explore-save-btn', COARSE).get('min-height')).toBe('44px');
    // the button's own touch size: the narrow-screen half is Save case's, the pointer half was already here
    expect(decls(chat, '.chat-keygate-add', COARSE_CHAT).get('min-height')).toBe('44px');
    expect(decls(chat, '.chat-keygate-add', '@media (max-width: 480px)').get('min-height')).toBe('44px');
  });

  it('has Save case\'s hover wash (the same pale fill over the same panel colour) and its press, and no lift of its own', () => {
    expect(decls(chat, '.chat-keygate-add:hover').get('background')).toBe('linear-gradient(var(--live-soft), var(--live-soft)), var(--p1)');
    expect(decls(save, '.explore-save-btn:hover::before').get('opacity')).toBe('1');
    expect(save.find((r) => r.selector.includes('.explore-save-btn::before'))?.decls.get('background')).toBe('var(--live-soft)');
    // the press is the group's, the same as Save case's; the lift on hover belongs to the other chat buttons, Save case has none, so this one has none
    expect(decls(chat, '.chat-keygate-add:active').get('transform')).toBe(decls(save, '.explore-save-btn:active').get('transform'));
    expect(decls(chat, '.chat-keygate-add:hover').get('transform')).toBeUndefined();
  });
});

describe('the gate (owner #1013, #1015)', () => {
  const gate = decls(chat, '.chat-keygate');

  // the shell route leads and takes the whole width: its line, its command, its pointer. The in-tab option is the last row: its line on the left,
  // the Add button at the right end (OWNER-1013's place for it).
  it('is a grid: the line, the command and the pointer take the whole width, then the in-tab line and its button share a row, the button at the right end', () => {
    expect(gate.get('display')).toBe('grid');
    expect(gate.get('grid-template-columns')).toBe('minmax(0, 1fr) auto');
    expect(gate.get('align-items')).toBe('center');
    for (const c of ['.chat-keygate-line', '.chat-keygate-cmd', '.chat-keygate-self']) expect(decls(chat, c).get('grid-column'), c).toBe('1 / -1');
    expect(decls(chat, '.chat-keygate-or').get('grid-column')).toBeUndefined();
    expect(decls(chat, '.chat-keygate-add').get('justify-self')).toBe('end');
  });

  // owner #1015: a judge copies this by hand. One click selects the whole line; it is code (the code face), it wraps instead of scrolling, and it
  // reads as an inset line of its own, not a button.
  it('draws the command as one selectable code line that wraps instead of scrolling', () => {
    const cmd = decls(chat, '.chat-keygate-cmd');
    expect(cmd.get('font-family')).toBe('var(--font-code)');
    expect(cmd.get('user-select')).toBe('all');
    expect(cmd.get('overflow-wrap')).toBe('anywhere');
    expect(cmd.get('white-space')).toBe('pre-wrap');
    expect(cmd.get('cursor')).toBeUndefined();
    expect(cmd.get('overflow')).toBeUndefined();
    expect(cmd.get('overflow-x')).toBeUndefined();
    expect(cmd.get('box-shadow')).toContain('var(--hair)');
  });

  // the in-tab option is the smaller one: quiet type (the meta size, muted), and nothing else draws a second primary
  it('keeps the in-tab line quiet: meta size, muted ink', () => {
    const or = decls(chat, '.chat-keygate-or');
    expect(or.get('font-size')).toBe('var(--fs-meta)');
    expect(or.get('color')).toBe('var(--muted)');
  });

  it('reaches the chips\' edges: the dock keeps 22 px round a field\'s shadow, the gate has no field, so it takes the chips\' 16 px', () => {
    const chips = decls(chat, '.chat-chips');
    expect(chips.get('padding')).toBe('0 var(--space-4) var(--space-2)');
    expect(decls(chat, '.ask-dock.chat-dock').get('padding')).toBe('calc(var(--space-5) + 2px)');
    expect(gate.get('margin-inline')).toBe('calc(var(--space-4) - var(--space-5) - 2px)');
  });
});
