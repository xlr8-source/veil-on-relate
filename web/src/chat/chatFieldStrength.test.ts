// MODE-PANELS 2c (Orbit 19 Nov, ruling 4): the brand field never sits at full strength under chat text, on a phone AND on a desktop.
// P2a halved the field in the phone sheet only; on a desktop a full-strength node sat on the "Recorded example" kicker (still
// review/mode-panels/P2a/ai-midscroll-desk-dark). The phone's choice now holds everywhere: the field in the chat body is drawn at half
// strength by ONE rule, the shared `.deco-nodes` rule in deco-nodes.css (HOME-DECO-FAINT: Home's "Your turn" box wears the same look, so the
// weight moved out of chat.css), outside any media query, and no other rule raises it again. The page has no fields of its own any more
// (D-58: the gutter fields explore-left, -gap and -right are gone; only the panels carry decorative nodes). The pixel probe is in the lane report.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { WEB } from '../testing/contracts';
import { parseRules } from './cssTokens';

const FILES = ['src/chat/chat.css', 'src/chat/modeHead.css', 'src/pages/explore/explore.css', 'src/pages/explore/sheet/sheet.css', 'src/deco-nodes/deco-nodes.css'];
const rules = FILES.flatMap((f) => parseRules(readFileSync(join(WEB, f), 'utf-8')).map((r) => ({ ...r, file: f })));
/** A selector that can reach the chat body's field: the body's deco layer, or a deco layer named by its chat surface. */
const reachesChatField = (sel: string) => /\.chat-body\s*>\s*\.deco-nodes|\.chat-body\s+\.deco-nodes|data-deco="chat-(top|bottom)"|\.chat-(panel|thread)[^,]*\.deco-nodes/.test(sel);

describe('MODE-PANELS 2c: the chat field at half strength on every screen', () => {
  it('the shared .deco-nodes rule draws every field, the chat body\'s too, at half strength, in a rule that no media query limits (desktop and phone alike)', () => {
    const own = rules.filter((r) => r.file === 'src/deco-nodes/deco-nodes.css' && r.selector === '.deco-nodes' && r.at === null);
    expect(own.length).toBe(1);
    expect(own[0]!.decls.get('opacity')).toBe('.5');
    // it changes the weight only, never the place: the field stays visible behind the thread and in the panel's side room
    for (const p of ['visibility', 'width', 'height', 'mask-image', 'background']) expect(own[0]!.decls.get(p), p).toBeUndefined();
  });
  it('no other rule sets the strength of the chat field (no chat, desktop or phone rule takes it back to full or halves it twice)', () => {
    const others = rules.filter((r) => reachesChatField(r.selector) && r.decls.has('opacity'));
    expect(others.map((r) => `${r.file} ${r.at ?? ''} ${r.selector}`)).toEqual([]);
  });
  it('no rule that reaches the chat field sets pointer-events: the field takes no pointer, so no chat or phone rule can give it one back', () => {
    const others = rules.filter((r) => reachesChatField(r.selector) && r.decls.has('pointer-events'));
    expect(others.map((r) => `${r.file} ${r.at ?? ''} ${r.selector}`)).toEqual([]);
  });
  it('no rule styles a decorative layer that is a child of the page: the page ground carries none (D-58)', () => {
    const page = rules.filter((r) => /\.explore\s*>\s*\.deco-nodes/.test(r.selector));
    expect(page.map((r) => `${r.file} ${r.selector}`)).toEqual([]);
  });
  it('the probe selector matcher is honest: it catches the rules it is meant to catch', () => {
    expect(reachesChatField('.explore-sheet .chat-body > .deco-nodes')).toBe(true);
    expect(reachesChatField('.deco-nodes[data-deco="chat-bottom"]')).toBe(true);
    expect(reachesChatField('.chat-panel .deco-nodes')).toBe(true);
    expect(reachesChatField('.explore > .deco-nodes')).toBe(false);
    expect(reachesChatField('.explore-sheet #explore-panel-relate > .deco-nodes')).toBe(false);
  });
});
