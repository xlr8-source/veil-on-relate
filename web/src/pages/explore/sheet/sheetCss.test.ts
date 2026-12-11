// P1b: what the style sheets promise, read as text (no browser here; the browser checks are in the lane report). One breakpoint, motion,
// forced colours, scroll rules, touch rules, and the desktop pin: nothing of the sheet exists above 40rem.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PHONE_MQ } from '../../../graph/phone';
import { WEB } from '../../../testing/contracts';

const read = (f: string) => readFileSync(join(WEB, f), 'utf-8');
const strip = (c: string) => c.replace(/\/\*[\s\S]*?\*\//g, '');
const sheet = strip(read('src/pages/explore/sheet/sheet.css'));
const explore = strip(read('src/pages/explore/explore.css'));
const shell = strip(read('src/app/shell.css'));
const tokens = read('src/theme/tokens.css');

/** Every top-level at-rule head and its block, with nested braces kept. */
function blocks(css: string): { head: string; body: string }[] {
  const out: { head: string; body: string }[] = [];
  let i = 0;
  while (i < css.length) {
    const open = css.indexOf('{', i);
    if (open < 0) break;
    let depth = 1;
    let j = open + 1;
    while (j < css.length && depth > 0) { if (css[j] === '{') depth++; else if (css[j] === '}') depth--; j++; }
    out.push({ head: css.slice(i, open).trim(), body: css.slice(open + 1, j - 1) });
    i = j;
  }
  return out;
}
const rulesIn = (body: string): { sel: string; decl: string }[] => [...body.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ sel: m[1]!.trim(), decl: m[2]! }));
const prop = (decl: string, p: string) => decl.match(new RegExp(`(?:^|;|\\s)${p}:\\s*([^;]+)`))?.[1]?.trim();
const phoneBody = blocks(sheet).filter((b) => b.head === `@media ${PHONE_MQ}`).map((b) => b.body).join('\n');
const rule = (sel: string) => rulesIn(phoneBody).filter((r) => r.sel.split(',').map((s) => s.trim()).includes(sel));

describe('one breakpoint', () => {
  it('every rule of sheet.css sits behind (max-width: 40rem), the value graph/phone.ts exports', () => {
    expect(PHONE_MQ).toBe('(max-width: 40rem)');
    const heads = blocks(sheet).map((b) => b.head);
    expect(heads.length).toBeGreaterThan(0);
    for (const h of heads) expect(h, h).toMatch(/^@media \(max-width: 40rem\)/);
  });
  it('the explore.css and shell.css phone additions use the same value', () => {
    expect(explore).toContain(`@media ${PHONE_MQ} {`);
    expect(shell).toContain(`@media ${PHONE_MQ} {`);
  });
});

describe('the desktop is untouched', () => {
  it('no sheet rule exists outside the phone query, and the rules the page added for a phone sit in it', () => {
    const outside = blocks(sheet).filter((b) => !b.head.startsWith('@media (max-width: 40rem)'));
    expect(outside).toEqual([]);
    expect(blocks(explore).filter((b) => b.head === `@media ${PHONE_MQ}`).length).toBe(1);
  });
});

describe('the sheet box', () => {
  it('is fixed, sits on the keyboard (--kb), takes its height from --sheet-h, and slides with transform', () => {
    const r = rule('.explore-sheet')[0]!.decl;
    expect(prop(r, 'position')).toBe('fixed');
    expect(prop(r, 'bottom')).toBe('var(--kb, 0px)');
    expect(prop(r, 'height')).toBe('var(--sheet-h)');
    expect(prop(r, 'transition')).toContain('transform');
    expect(prop(r, 'overscroll-behavior')).toBe('contain');
  });
  it('closed: out of sight, unreachable, and the slide finishes before it is hidden', () => {
    const r = rule('.explore-sheet[data-snap="closed"]')[0]!.decl;
    expect(prop(r, 'transform')).toBe('translateY(100%)');
    expect(prop(r, 'visibility')).toBe('hidden');
    expect(prop(r, 'transition')).toMatch(/visibility 0s linear var\(--dur-move\)/);
  });
  it('a held sheet has no transition', () => {
    expect(prop(rule('.explore-sheet[data-dragging]')[0]!.decl, 'transition')).toBe('none');
  });
  it('the scrim is invisible at half, dim (--scrim) at full, and still takes the tap at both', () => {
    expect(prop(rule('.sheet-scrim')[0]!.decl, 'background')).toBe('var(--scrim)');
    expect(prop(rule('.sheet-scrim')[0]!.decl, 'opacity')).toBe('0');
    expect(rule('.sheet-scrim[data-snap="full"]').map((r) => prop(r.decl, 'opacity')).filter(Boolean)).toEqual(['1']);
    expect(rule('.sheet-scrim[data-snap="half"]').map((r) => prop(r.decl, 'pointer-events')).filter(Boolean)).toEqual(['auto']);
    expect(rule('.sheet-scrim[data-snap="full"]').map((r) => prop(r.decl, 'pointer-events')).filter(Boolean)).toEqual(['auto']);
  });
  it('--scrim exists in both themes', () => {
    expect(tokens.match(/--scrim:/g)?.length).toBe(2);
  });
});

describe('touch and scroll rules', () => {
  it('touch-action none is on the head only', () => {
    expect(prop(rule('.sheet-head')[0]!.decl, 'touch-action')).toBe('none');
    const withNone = rulesIn(phoneBody).filter((r) => /touch-action:\s*none/.test(r.decl)).map((r) => r.sel);
    expect(withNone.sort()).toEqual(['.sheet-head', '.sheet-scrim']);
  });
  it('the chat thread and Trace report each manage their own vertical scrolling', () => {
    expect(prop(rule('.explore-sheet')[0]!.decl, 'overflow')).toBe('hidden');
    const scrollers = rulesIn(phoneBody).filter((r) => /overflow(-y)?:\s*(auto|scroll)/.test(r.decl)).map((r) => r.sel);
    expect(scrollers).toEqual([]);
    const thread = read('src/chat/chat.css').match(/\n\.chat-thread \{[^}]*\}/)![0];
    expect(prop(thread, 'overflow-y')).toBe('auto');
    expect(prop(thread, 'overscroll-behavior')).toBe('contain');
    const report = blocks(read('src/relate/report/report.css')).find((b) => b.head === '.report-explore')!.body;
    expect(prop(report, 'overflow')).toBe('auto');
    expect(prop(report, 'overscroll-behavior')).toBe('contain');
  });
  it('the page behind gets no overscroll while the sheet is open', () => {
    expect(phoneBody).toMatch(/html:has\(\.explore-sheet:not\(\[data-snap="closed"\]\)\)\s*\{\s*overscroll-behavior:\s*none/);
  });
  it('every control of the head and the opener is at least 44 px (the handle is the single-pointer alternative: 24 px tall and the full width of the head)', () => {
    expect(prop(rule('.sheet-close')[0]!.decl, 'width')).toBe('44px');
    expect(prop(rule('.sheet-close')[0]!.decl, 'height')).toBe('44px');
    expect(prop(rule('.sheet-opener')[0]!.decl, 'height')).toBe('48px');
  });
});

describe('room at half and with the keyboard up', () => {
  it('the chips lose their label line in the sheet, and step aside while the keyboard is up', () => {
    expect(prop(rule('.explore-sheet .chat-chips-label')[0]!.decl, 'display')).toBe('none');
    expect(prop(rule('.explore-sheet[data-kb] .chat-chips')[0]!.decl, 'display')).toBe('none');
  });
  // MODE-PANELS (c), on purpose: the sheet used to shrink the big empty pair (96) to 48 px in one rule for both. The pair is now the
  // 32 px mark of the header band in every state and every width, so no sheet rule sizes either figure.
  it('no sheet rule sizes the pair: the V and Archie are the one 32 px mark of the header band everywhere', () => {
    expect(rulesIn(phoneBody).filter((x) => /mascot/.test(x.sel))).toEqual([]);
    expect(rulesIn(phoneBody).filter((x) => /\.chat-head/.test(x.sel))).toEqual([]);
  });
  it('while the keyboard is up the foot sits on it (small padding), otherwise above the home indicator', () => {
    expect(prop(rule('.explore-sheet .chat-foot')[0]!.decl, 'padding-bottom')).toContain('env(safe-area-inset-bottom)');
    expect(prop(rule('.explore-sheet[data-kb] .chat-foot')[0]!.decl, 'padding-bottom')).toBe('var(--space-1)');
  });
});

describe('motion and colours', () => {
  it('reduced motion: no transition on the sheet, the closed sheet, the scrim or the opener', () => {
    const b = blocks(sheet).find((x) => x.head === `@media ${PHONE_MQ} and (prefers-reduced-motion: reduce)`);
    expect(b).toBeTruthy();
    const r = rulesIn(b!.body)[0]!;
    for (const s of ['.explore-sheet', '.explore-sheet[data-snap="closed"]', '.sheet-scrim', '.sheet-opener']) expect(r.sel).toContain(s);
    expect(prop(r.decl, 'transition')).toBe('none');
  });
  it('forced colours: the top edge is CanvasText, the handle and the opener border ButtonText', () => {
    const b = blocks(sheet).find((x) => x.head === `@media ${PHONE_MQ} and (forced-colors: active)`);
    expect(b).toBeTruthy();
    expect(b!.body).toMatch(/\.explore-sheet\s*\{[^}]*border-top:\s*1px solid CanvasText/);
    expect(b!.body).toMatch(/\.sheet-grip\s*\{[^}]*ButtonText/);
    expect(b!.body).toMatch(/\.sheet-opener[^{]*\{[^}]*border:\s*1px solid ButtonText/);
  });
  it('no raw colour in the sheet: tokens and system colours only', () => {
    expect(sheet).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(sheet).not.toMatch(/rgba?\(/);
  });
});

describe('the shell on a phone', () => {
  it('Explore is one screen tall (100dvh) and does not scroll the document; the safe areas are respected', () => {
    const b = blocks(shell).find((x) => x.head === `@media ${PHONE_MQ}`)!;
    expect(b.body).toMatch(/\.shell\[data-page="explore"\]\s*\{[^}]*height:\s*100dvh/);
    expect(b.body).toMatch(/padding-inline:\s*env\(safe-area-inset-left\)\s*env\(safe-area-inset-right\)/);
    expect(b.body).toMatch(/env\(safe-area-inset-bottom\)/);
  });
  it('lets the inline footer links wrap within the phone viewport', () => {
    const b = blocks(explore).find((x) => x.head === `@media ${PHONE_MQ}`)!;
    const footerRules = rulesIn(b.body).filter((r) => /\.page-footer|data-footer-link/.test(r.sel));
    const noWrap = footerRules.filter((r) => prop(r.decl, 'white-space') === 'nowrap');
    expect(noWrap.map((r) => r.sel)).toEqual([]);
  });
  it('both HTML entries ask for viewport-fit=cover (env() is 0 without it) and nothing else about the viewport changes', () => {
    for (const f of ['index.html', 'app/index.html']) {
      const meta = read(f).match(/<meta name="viewport" content="([^"]+)"/)![1]!;
      expect(meta).toBe('width=device-width, initial-scale=1.0, viewport-fit=cover');
      expect(meta).not.toContain('interactive-widget');
    }
  });
});

describe('P1b-fix1: room for the answer at half', () => {
  const CHIPS = '.explore-sheet[data-snap="half"] .chat-panel:not([data-empty="true"]) .chat-chips';
  const CHIP = '.explore-sheet[data-snap="half"] .chat-panel:not([data-empty="true"]) .chat-chip';
  const SUB = '.explore[data-mode="ai"] .explore-sheet[data-snap="half"]:has(.chat-panel:not([data-empty="true"])) .sheet-sub';
  it('once there is an answer at half the chips are ONE row that scrolls sideways, with no scrollbar', () => {
    const d = rule(CHIPS)[0]!.decl;
    expect(prop(d, 'flex-wrap')).toBe('nowrap');
    expect(prop(d, 'overflow-x')).toBe('auto');
    expect(prop(d, 'scrollbar-width')).toBe('none');
    expect(phoneBody.replace(/\s+/g, ' ')).toContain(`${CHIPS}::-webkit-scrollbar { display: none; }`);
    expect(prop(d, 'touch-action')).toBe('pan-x');
  });
  it('the row keeps room above and below the chips for the 4 px focus ring, so the scroller never clips it; the sides match the other rows', () => {
    const d = rule(CHIPS)[0]!.decl;
    expect(prop(d, 'padding-block')).toBe('calc(var(--focus-width) + var(--focus-offset) + 2px)');
    expect(prop(d, 'scroll-padding-inline')).toBe('var(--space-4)');
  });
  it('each chip keeps its natural width on one line (it does not grow or shrink to fit)', () => {
    const d = rule(CHIP)[0]!.decl;
    expect(prop(d, 'flex')).toBe('none');
    expect(prop(d, 'white-space')).toBe('nowrap');
  });
  it('the chips are never hidden here (without AI they are the only way to ask)', () => {
    for (const r of [rule(CHIPS)[0]!, rule(CHIP)[0]!]) expect(prop(r.decl, 'display')).toBeUndefined();
  });
  it('the head has no store line any more (OWNER-963), so no rule hides one at half, and none styles one', () => {
    expect(rule(SUB)).toEqual([]);
    expect(rule('.sheet-sub')).toEqual([]);
    expect(rule('.sheet-read')).toEqual([]);
    expect(rule('.sheet-data-label')).toEqual([]);
  });
});

describe('COMBINED-FIX2: the report view at half keeps room for its first section', () => {
  // The half sheet on a 390 x 844 phone is 506 px. The wrapped proof lines (store line, graph read line) used to take 82 px of it and push the report's first heading past the
  // foot of its scroller, so they were hidden at half. OWNER-963 (owner #963) removed both lines from the head altogether, so the room is there at every snap and no rule is needed.
  const HIDE = '.explore[data-report-view][data-mode="relate"] .explore-sheet[data-snap="half"] .sheet-sub';
  it('no rule hides a store line or a graph read line at half in the report view: neither exists', () => {
    expect(rule(HIDE)).toEqual([]);
    expect(rule(HIDE.replace('.sheet-sub', '.sheet-read'))).toEqual([]);
  });
});

describe('RV19c: the one-row chips at half show a cue at the end edge while a chip is past it', () => {
  const CUE = '.explore-sheet[data-snap="half"] .chat-panel:not([data-empty="true"]) .chat-chips[data-more="end"]::after';
  it('the cue is a fade and a chevron pinned to the end edge, silent for a reader, and never in the way of a tap', () => {
    const d = rule(CUE)[0]!.decl;
    expect(prop(d, 'position')).toBe('sticky');
    expect(prop(d, 'inset-inline-end')).toBe('calc(var(--space-4) * -1)'); // past the row's 16 px side padding, to the visible edge
    expect(prop(d, 'flex')).toBe('none');
    expect(prop(d, 'pointer-events')).toBe('none');
    expect(prop(d, 'content')).toMatch(/\/ ""$/); // the glyph has empty alt text, so nothing is read aloud
    expect(prop(d, 'background')).toMatch(/linear-gradient\(to right, transparent, var\(--p1\)/);
  });
  it('the cue takes no room in the row: its width is cancelled by its own negative start margin', () => {
    const d = rule(CUE)[0]!.decl;
    expect(prop(d, 'width')).toBe('var(--space-8)');
    expect(prop(d, 'margin-inline-start')).toBe('calc((var(--space-8) + var(--space-2)) * -1)');
  });
});

// MODE-PANELS (b), on purpose: P1b-fix2 moved the "more below" chevron to the inline end at half, because it sat on the first answer line
// of the short thread. The chevron is now a row of the foot band, under its hairline and never over the thread, so the sheet needs no rule
// to move it, and it is not hidden here either.
describe('MODE-PANELS (b) in the sheet: the brand field stays, quieter, because the body is short', () => {
  // MODE-PANELS 2c, on purpose (Orbit 19 Nov, ruling 4): the half strength is no longer the sheet's own rule. chat.css draws the chat
  // body's field at half on every screen (chat/chatFieldStrength.test.ts), so the sheet keeps it at half without a rule of its own.
  it('the field in the chat body stays at half strength in the sheet, by the chat\'s own rule: the sheet neither repeats nor changes it', () => {
    expect(rule('.explore-sheet .chat-body > .deco-nodes')).toEqual([]);
    expect(rulesIn(phoneBody).filter((r) => /\.chat-body\s*>\s*\.deco-nodes/.test(r.sel))).toEqual([]);
    // HOME-DECO-FAINT: the one half-strength rule is the shared layer's (deco-nodes.css); chat.css keeps none
    expect(strip(read('src/chat/chat.css'))).not.toMatch(/\.deco-nodes/);
    expect(strip(read('src/deco-nodes/deco-nodes.css'))).toMatch(/(^|\})\s*\.deco-nodes\s*\{[^}]*opacity:\s*\.5;/);
  });
  it('the empty chips keep a little room under the hairline (the cue row steps aside there)', () => {
    expect(prop(rule('.explore-sheet .chat-panel[data-empty="true"] .chat-chips')[0]!.decl, 'padding-top')).toBe('var(--space-1)');
  });
});

describe('P1b-fix2, replaced: the "more below" chevron lives in the foot band, so it is never on an answer line', () => {
  it('no sheet rule moves, hides or restyles the cue', () => {
    expect(rulesIn(phoneBody).filter((x) => /\.chat-more/.test(x.sel))).toEqual([]);
  });
});
