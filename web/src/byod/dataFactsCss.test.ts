// OWNER-963 (owner #963): the "?" button's open look. Seen in the browser: with the box open and the pointer still on the button, the Save group's hover wash (a
// pale layer behind the glyph) sat over the strong fill, so the white "?" read faintly on lilac. An open button keeps its strong fill under the pointer.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseRules } from '../chat/cssTokens';

const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'dataFacts.css'), 'utf8');
const rules = parseRules(css);

describe('the "?" button, open', () => {
  it('has the strong fill and the hover wash is switched off while it is open', () => {
    const open = rules.filter((r) => r.selector === '.data-facts-btn[aria-expanded="true"]' && r.at === null);
    expect(open).toHaveLength(1);
    expect(open[0]!.decls.get('background')).toBe('var(--live-strong)');
    const wash = rules.filter((r) => r.selector === '.explore-save-btn.data-facts-btn[aria-expanded="true"]::before' && r.at === null);
    expect(wash).toHaveLength(1);
    expect(wash[0]!.decls.get('opacity')).toBe('0');
  });
});

// OWNER-987 (owner #987): the box opened off to the right under "Upload", anchored to the whole Save group. It now hangs from the "?" itself. OWNER-1001 (owner #1001) lifted the anchor, the
// box's place and paint and the pointer into hang.css, shared with Save case and Saved cases (hangCss.test.ts reads them); this sheet keeps the "?" box's own size and contents.
describe('the "?" box is anchored at the "?"', () => {
  const one = (selector: string) => {
    const hit = rules.filter((r) => r.selector === selector && r.at === null);
    expect(hit, selector).toHaveLength(1);
    return hit[0]!.decls;
  };

  it('the box is the shared hanging box: this sheet gives it a size and contents, and neither places nor paints it', () => {
    const d = one('.data-facts-popover');
    expect(d.get('width')).toBe('min(19rem, calc(100vw - 2 * var(--space-3)))');
    expect(d.get('display')).toBe('grid');
    for (const own of ['position', 'top', 'left', 'right', 'margin-left', 'border', 'border-radius', 'background', 'box-shadow']) expect(d.has(own), own).toBe(false);
  });

  it('the old phone offset that pushed the box off the group is gone', () => {
    expect(css).not.toMatch(/\.sheet-bar \.data-facts-popover/);
  });
});
