// E3: the allowance as a visual meter with the REAL count (used of the cap from the contract), never an invented number. The bar is decorative
// (aria-hidden); the words "N of 50 today" stay as the one thing assistive tech reads. At the cap the meter says so.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { h } from 'preact';
import { afterEach, describe, expect, it } from 'vitest';
import { FakeElement, installDom, mount } from '../genui/testdom';
import { MODES, contrast } from './cssTokens';
import { Meter, segmentFills, SEGMENTS } from './meter';
import { CAP } from './strings';
import { rig, type Rig } from './testrig';

const DIR = dirname(fileURLToPath(import.meta.url));
const css = readFileSync(join(DIR, 'chat.css'), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '');

let current: Rig | null = null;
afterEach(async () => { await current?.dispose(); current = null; });

const atText = (e: FakeElement): string => {
  const walk = (n: { childNodes: unknown[] }): string => n.childNodes.map((c) => (c instanceof FakeElement ? (c.getAttribute('aria-hidden') === 'true' ? '' : walk(c)) : (c as { textContent: string }).textContent)).join('');
  return walk(e).replace(/\s+/g, ' ').trim();
};
const fills = (e: FakeElement) => e.byClass('chat-meter-seg').map((s) => Number(s.style['--chat-fill']));

describe('the meter shows the real count', () => {
  it('the cap is the contract cap (50)', () => {
    expect(CAP).toBe(50);
  });

  it('segmentFills spreads used over the cap: whole segments, one part segment, the rest empty', () => {
    expect(SEGMENTS).toBe(10);
    expect(segmentFills(0, 50)).toEqual(Array(10).fill(0));
    expect(segmentFills(50, 50)).toEqual(Array(10).fill(1));
    expect(segmentFills(25, 50)).toEqual([1, 1, 1, 1, 1, 0, 0, 0, 0, 0]);
    expect(segmentFills(12, 50).map((n) => Math.round(n * 100) / 100)).toEqual([1, 1, 0.4, 0, 0, 0, 0, 0, 0, 0]);
  });

  it('what is drawn adds back to the count: the sum of the fills times the segment size is used, for every count 0 to 50', () => {
    for (let used = 0; used <= 50; used++) {
      const sum = segmentFills(used, 50).reduce((a, b) => a + b, 0);
      expect(Math.round(sum * 5 * 1000) / 1000, `used ${used}`).toBe(used);
    }
  });

  it('a count past the cap, a negative count and nonsense are clamped, never drawn past the track', () => {
    expect(segmentFills(80, 50)).toEqual(Array(10).fill(1));
    expect(segmentFills(-3, 50)).toEqual(Array(10).fill(0));
    expect(segmentFills(Number.NaN, 50)).toEqual(Array(10).fill(0));
    expect(segmentFills(3, 0)).toEqual(Array(10).fill(1)); // a cap of nothing is a full meter, not a division by zero
  });

  it('the panel draws the count it was given (7 of 50), and the words say it', async () => {
    current = await rig({ props: { allowance: { used: 7, cap: 50 } } });
    const m = current.root.byAttr('data-chat', 'meter')[0]!;
    expect(fills(m).reduce((a, b) => a + b, 0) * 5).toBeCloseTo(7, 5);
    expect(atText(m)).toBe('7 of 50 today');
  });
});

describe('what a screen reader gets', () => {
  it('the bar is aria-hidden, the words are the only text, and they appear once', async () => {
    current = await rig({ props: { allowance: { used: 12, cap: 50 } } });
    const m = current.root.byAttr('data-chat', 'meter')[0]!;
    expect(m.byClass('chat-meter-track')[0]!.getAttribute('aria-hidden')).toBe('true');
    expect(atText(m)).toBe('12 of 50 today');
    expect(current.root.byAttr('data-chat', 'allowance').length).toBe(1);
    expect(current.root.byAttr('data-chat', 'allowance')[0]!.text).toBe('12 of 50 today');
  });
});

describe('at the cap', () => {
  it('the meter is full, flagged data-at-cap, and the words say 50 of 50', async () => {
    current = await rig({ props: { allowance: { used: 50, cap: 50 } } });
    const m = current.root.byAttr('data-chat', 'meter')[0]!;
    expect(m.getAttribute('data-at-cap')).toBe('true');
    expect(current.root.byAttr('data-chat', 'allowance')[0]!.getAttribute('data-at-cap')).toBe('true');
    expect(fills(m)).toEqual(Array(10).fill(1));
    expect(atText(m)).toBe('50 of 50 today');
  });
  it('below the cap neither element is flagged', async () => {
    current = await rig({ props: { allowance: { used: 49, cap: 50 } } });
    expect(current.root.byAttr('data-chat', 'meter')[0]!.attrs.has('data-at-cap')).toBe(false);
    expect(current.root.byAttr('data-chat', 'allowance')[0]!.attrs.has('data-at-cap')).toBe(false);
  });
  it('Meter alone: more than the cap reads as at the cap, and the words still show the real numbers', async () => {
    const undo = installDom();
    try {
      const root = await mount(h(Meter, { used: 53, cap: 50 }));
      const m = root.byAttr('data-chat', 'meter')[0]!;
      expect(m.getAttribute('data-at-cap')).toBe('true');
      expect(atText(m)).toBe('53 of 50 today');
    } finally {
      undo();
    }
  });
});

describe('the meter is drawn only where the count is real (showAllowance, default true)', () => {
  const drawn = (r: Rig) => ({
    meter: r.root.byAttr('data-chat', 'meter').length,
    allowance: r.root.byAttr('data-chat', 'allowance').length,
    words: /of \d+ today/.test(r.root.text),
  });
  it('default: drawn', async () => {
    current = await rig();
    expect(drawn(current)).toEqual({ meter: 1, allowance: 1, words: true });
  });
  it('fixture door (a recorded demo): showAllowance false draws no meter and no "of 50 today"', async () => {
    const { isRealStore } = await import('../pages/shared/demo');
    expect(isRealStore({ door: 'fixture' } as never)).toBe(false);
    current = await rig({ props: { showAllowance: isRealStore({ door: 'fixture' } as never) } });
    expect(drawn(current)).toEqual({ meter: 0, allowance: 0, words: false });
  });
  it('unknown door (Health not back yet counts as the fixture): nothing drawn', async () => {
    const { isRealStore } = await import('../pages/shared/demo');
    expect(isRealStore(null)).toBe(false);
    current = await rig({ props: { showAllowance: isRealStore(null) } });
    expect(drawn(current)).toEqual({ meter: 0, allowance: 0, words: false });
  });
  it('local runtime store door: drawn again', async () => {
    const { isRealStore } = await import('../pages/shared/demo');
    current = await rig({ props: { showAllowance: isRealStore({ door: 'local' } as never), allowance: { used: 3, cap: 50 } } });
    expect(drawn(current)).toEqual({ meter: 1, allowance: 1, words: true });
  });
  it('hidden, the panel still asks and answers (the cap is not enforced by a number that is not shown)', async () => {
    current = await rig({ props: { showAllowance: false } });
    await current.type('who owns it');
    await current.enter();
    await current.advance(500);
    expect(current.turns().length).toBe(2);
  });
});

describe('the meter style', () => {
  it('moves only through transform (a fill scales), from tokens', () => {
    expect(css).toMatch(/\.chat-meter-fill\s*\{[^}]*transform:\s*scaleX\(var\(--chat-fill\)\)/);
    expect(css).toMatch(/\.chat-meter-fill\s*\{[^}]*transition:\s*transform var\(--dur-slow\) var\(--ease-out\)/);
  });
  it.each(MODES)('in %s the fill is 3 to 1 on the strip, also at the cap, and the words keep 4.5 to 1', (mode) => {
    expect(contrast(mode, '--focus', '--input-dock')).toBeGreaterThanOrEqual(3);
    expect(contrast(mode, '--danger', '--input-dock')).toBeGreaterThanOrEqual(3);
    expect(contrast(mode, '--muted', '--input-dock')).toBeGreaterThanOrEqual(4.5);
    expect(contrast(mode, '--text', '--input-dock')).toBeGreaterThanOrEqual(4.5);
  });
  it('forced colours keep the fill drawn with a system colour', () => {
    expect(css).toMatch(/@media \(forced-colors: active\)[\s\S]*\.chat-meter-fill\s*\{[^}]*Highlight/);
  });
});
