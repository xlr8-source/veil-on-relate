// OWNER-987 (owner #987): "Saved cases" went blank under the pointer. Cause, found by reading the cascade and the tokens: once the list is open the button is filled strong
// (text colour --on-live-strong), and the hover wash (a pale --live-soft layer between the fill and the text) then sat on top of that fill, so white text lay on pale lilac in light
// mode and near-black text on dark plum in dark mode, both about 1.2:1. The "?" button had the same bug and the same cure (dataFacts.css): while open, the wash is off.
// The real hover is measured in a browser in both themes (e2e/owner-987.spec.mjs); this reads the pairs from the real token files and the rule from the real sheet.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { MODES, parseRules, ratio, token } from '../chat/cssTokens';

const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'saveCase.css'), 'utf8');
const rules = parseRules(css).filter((r) => r.at === null);

describe('the Saved cases button under the pointer', () => {
  it('closed: the page text reads on the hover wash, in every theme', () => {
    for (const mode of MODES) expect(ratio(token(mode, '--text'), token(mode, '--live-soft')), mode).toBeGreaterThanOrEqual(4.5);
  });

  it('open: the strong fill carries its own text, in every theme', () => {
    for (const mode of MODES) expect(ratio(token(mode, '--on-live-strong'), token(mode, '--live-strong')), mode).toBeGreaterThanOrEqual(4.5);
  });

  it('the wash laid over the open fill would NOT read (the bug), so the open button under the pointer keeps its fill and the wash stays off', () => {
    for (const mode of ['light', 'dark'] as const) expect(ratio(token(mode, '--on-live-strong'), token(mode, '--live-soft')), mode).toBeLessThan(2);
    // `.explore-saved-btn:hover::before` is class + pseudo-class + pseudo-element; the off switch has one more part (the attribute), so the order of the rules never matters
    const off = rules.filter((r) => r.selector === '.explore-saved-btn[aria-expanded="true"]:hover::before');
    expect(off).toHaveLength(1);
    expect(off[0]!.decls.get('opacity')).toBe('0');
  });
});
