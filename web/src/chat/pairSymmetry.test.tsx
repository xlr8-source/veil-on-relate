// RV10 (owner REVIEW 1): Archie sits inside a box (a padded, shadowed, rounded frame) and the V does not. The two are one symmetric pair
// with the same treatment: no box, no card, no halo on either; the same size and the same bottom line. Archie stays the official still
// image (no animation; the archieStill pins hold).
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { parseRules } from './cssTokens';
import { PANE_ARCHIE_H, PANE_ARCHIE_W, PANE_V } from './paneMascot';
import { rig, type Rig } from './testrig';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..');
const mascotRules = parseRules(readFileSync(join(SRC, 'mascot', 'mascot.css'), 'utf-8'));
const chatRules = parseRules(readFileSync(join(SRC, 'chat', 'chat.css'), 'utf-8'));
const BOX = /^(background(-color|-image)?|padding(-.*)?|box-shadow|border(-.*)?|outline(-.*)?|filter|backdrop-filter)$/;

let current: Rig | null = null;
afterEach(async () => { await current?.dispose(); current = null; });

describe('RV10: Archie is out of its box', () => {
  it('no mascot.css rule for the frame, its halo or the image draws a background, padding, shadow, border, outline or radius box', () => {
    const rs = mascotRules.filter((r) => /mascot-frame|mascot-img/.test(r.selector));
    for (const r of rs) {
      for (const p of r.decls.keys()) expect(BOX.test(p) || p === 'border-radius', `${r.selector} { ${p} }`).toBe(false);
    }
    expect(mascotRules.some((r) => /::?(before|after)/.test(r.selector) && /mascot-frame/.test(r.selector))).toBe(false); // the glow box is gone
  });

  it('no chat.css rule gives the pair a box either: the same plain treatment for both, in any state', () => {
    for (const r of chatRules.filter((x) => /\.chat-head/.test(x.selector) && /mascot/.test(x.selector))) {
      for (const p of r.decls.keys()) expect(BOX.test(p), `${r.selector} { ${p} }`).toBe(false);
    }
  });

  // MODE-PANELS (c), on purpose: one size in every state now (the mark of the header band), where it was 96 empty and 48 in talk.
  // PANE-MASCOT: "one size" is one drawn height, not one square: the V's art fills 55 percent of its square, Archie's picture all of his box.
  it('symmetry: the V and Archie are drawn at one height (no frame to subtract), in the empty panel and in talk, V first', async () => {
    current = await rig();
    const r = current;
    const sizes = () => r.root.byClass('chat-head')[0]!.all((e) => e.localName === 'svg' || e.localName === 'img').map((e) => [e.getAttribute('width'), e.getAttribute('height')]);
    expect(sizes()).toEqual([[String(PANE_V), String(PANE_V)], [String(PANE_ARCHIE_W), String(PANE_ARCHIE_H)]]);
    await r.type('Who controls Brindle Mill Foods Ltd?');
    await r.enter();
    await r.advance(600);
    expect(sizes()).toEqual([[String(PANE_V), String(PANE_V)], [String(PANE_ARCHIE_W), String(PANE_ARCHIE_H)]]);
    const order = r.root.byClass('mascot').map((m) => m.getAttribute('data-persona'));
    expect(order).toEqual(['v', 'archie']);
  });

  it('Archie stays the official still image: the same file, no style, a held frame, no status line', async () => {
    current = await rig();
    const archie = current.root.byClass('mascot').find((m) => m.getAttribute('data-persona') === 'archie')!;
    expect(archie.byTag('img')[0]!.getAttribute('src')).toMatch(/archie-mascot\.png$/);
    expect(archie.byTag('img')[0]!.getAttribute('style')).toBeNull();
    expect(archie.byClass('mascot-frame')[0]!.getAttribute('data-motion')).toBe('off');
    expect(archie.byAttr('role', 'status').length).toBe(0);
  });
});
