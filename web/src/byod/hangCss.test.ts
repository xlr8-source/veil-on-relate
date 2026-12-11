// OWNER-1001 (owner #1001): the Save case box (the name field) and the Saved cases menu hang from their own button exactly like the "?" box (OWNER-987): one wrapper that is the anchor, one
// box 12 px under the button on its start (or end) corner, one pointer joined to the box and aimed at the button's middle. That look lives once, in hang.css; the three boxes only add
// their own size and contents. These read the real sheets; the geometry is measured in a browser (e2e/owner-987.spec.mjs for the "?", e2e/owner-1001.spec.mjs for all three).
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseRules } from '../chat/cssTokens';

const here = dirname(fileURLToPath(import.meta.url));
const read = (path: string) => readFileSync(join(here, path), 'utf8');
const hang = read('hang.css');
const hangRules = parseRules(hang);
const one = (selector: string) => {
  const hit = hangRules.filter((r) => r.selector === selector && r.at === null);
  expect(hit, selector).toHaveLength(1);
  return hit[0]!.decls;
};
/** The declarations of every plain rule of a sheet whose selector is exactly this one. */
const declared = (css: string, selector: string) => parseRules(css).filter((r) => r.selector === selector && r.at === null).flatMap((r) => [...r.decls.keys()]);

describe('hang.css: the box that hangs from a button', () => {
  it('the wrapper is the anchor: a positioned box exactly the size of the button', () => {
    const d = one('.hang');
    expect(d.get('position')).toBe('relative');
    expect(d.get('display')).toBe('inline-flex');
  });

  it('the box starts on the start edge of the button, 12 px under it, and flips to the end edge on request', () => {
    const d = one('.hang-box');
    expect(d.get('position')).toBe('absolute');
    expect(d.get('top')).toBe('calc(100% + var(--space-3))');
    expect(d.get('left')).toBe('0');
    expect(d.has('right')).toBe(false);
    expect(d.get('margin-left')).toBe('var(--hang-shift, 0px)');
    const end = one('.hang-box[data-align="end"]');
    expect(end.get('left')).toBe('auto');
    expect(end.get('right')).toBe('0');
    expect(end.get('margin-right')).toBe('calc(-1 * var(--hang-shift, 0px))');
  });

  it('the box is the page surface, one look for all three: hairline border, card radius, panel fill, overlay shadow, and it never transitions (reduced motion would hold it one frame at its unplaced spot)', () => {
    const d = one('.hang-box');
    expect(d.get('border')).toBe('1px solid var(--hair)');
    expect(d.get('border-radius')).toBe('var(--radius-card)');
    expect(d.get('background')).toBe('var(--p1)');
    expect(d.get('box-shadow')).toBe('var(--elev-2)');
    expect(d.get('transition')).toBe('none');
    expect(one('.hang-box[hidden]').get('display')).toBe('none');
  });

  it('the pointer sits over the box on the middle of the button, is a square turned 45 degrees filled like the box, and takes no pointer events', () => {
    const d = one('.hang-tip');
    expect(d.get('left')).toBe('50%');
    expect(d.get('top')).toBe('calc(100% + var(--space-3))');
    expect(d.get('background')).toBe('var(--p1)');
    expect(d.get('transform')).toContain('rotate(45deg)');
    expect(d.get('pointer-events')).toBe('none');
    expect(Number(d.get('z-index'))).toBeGreaterThan(Number(one('.hang-box').get('z-index')));
    expect(one('.hang-tip[hidden]').get('display')).toBe('none');
  });
});

describe('the three boxes use it and do not place or paint themselves', () => {
  const facts = read('dataFacts.css');
  const save = readFileSync(join(here, '..', 'savecase', 'saveCase.css'), 'utf8');
  const OWN = ['position', 'top', 'left', 'right', 'z-index', 'margin-left', 'border', 'border-radius', 'background', 'color', 'box-shadow'];

  it.each([
    ['the "?" box', facts, '.data-facts-popover'],
    ['the Saved cases menu', save, '.explore-saved'],
    ['the Save case name box', save, '.explore-save-namebox'],
  ])('%s keeps only its size and its contents in its own sheet', (_name, css, selector) => {
    const own = declared(css, selector);
    expect(own.length, selector).toBeGreaterThan(0);
    expect(own.filter((p) => OWN.includes(p)), selector).toEqual([]);
  });

  it('the old anchors are gone: no rule of the three sheets places a box against the whole group or the sheet bar, and the pointer has one copy', () => {
    expect(facts).not.toMatch(/\.data-facts-tip|\.data-facts-popover\[data-align|\.data-facts \{/);
    expect(save).not.toMatch(/\.sheet-bar \.explore-saved(?!-)|\.sheet-bar \.explore-save-namebox/);
    expect(save).not.toMatch(/\.explore-save-namebox ~|\.explore-saved:not\(\[hidden\]\) ~/);
  });

  it('the notice under the group still steps aside for an open box, now that the boxes sit inside their anchors and no longer follow it as siblings', () => {
    expect(save).toMatch(/\.explore-save:has\(\.explore-saved:not\(\[hidden\]\), \.explore-save-namebox\) \.explore-save-feedback/);
  });
});
