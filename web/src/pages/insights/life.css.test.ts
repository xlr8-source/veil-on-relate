// INSIGHTS-LIFE css pins: the entrance animation stops under prefers-reduced-motion, the pop-up fits a 390 px phone, the page behind it is locked, the jump bar sticks.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { WEB } from '../../testing/contracts';

const CSS = readFileSync(join(WEB, 'src', 'pages', 'insights', 'insights.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
/** The body of an at-rule block that starts with `head`, braces balanced. */
function block(head: string): string {
  const at = CSS.indexOf(head);
  if (at < 0) throw new Error(`no block ${head}`);
  const open = CSS.indexOf('{', at);
  let depth = 1;
  let j = open + 1;
  while (j < CSS.length && depth > 0) { if (CSS[j] === '{') depth++; else if (CSS[j] === '}') depth--; j++; }
  return CSS.slice(open + 1, j - 1);
}

describe('insights.css, life', () => {
  it('the entrance animation exists only for a chart that waited (data-anim) and is cancelled under prefers-reduced-motion', () => {
    expect(CSS).toMatch(/\[data-anim="wait"\]/);
    expect(CSS).toMatch(/\[data-anim\][^{]*\{[^}]*transition/);
    const reduced = block('@media (prefers-reduced-motion: reduce)');
    expect(reduced).toMatch(/\[data-anim\]/);
    expect(reduced).toMatch(/transition:\s*none/);
    expect(reduced).toMatch(/animation:\s*none/);
    expect(reduced).toMatch(/\.ins-tip/);
  });
  it('the pop-up is capped to the window on a phone, scrolls its Cypher, and the page behind it is locked', () => {
    expect(CSS).toMatch(/\.ins-dialog\s*\{[^}]*max-width:\s*min\(\d+px,\s*calc\(100vw\s*-\s*\d+px\)\)/);
    expect(CSS).toMatch(/\.ins-dialog\s*\{[^}]*max-height:\s*calc\(100dvh\s*-/);
    expect(CSS).toMatch(/\.ins-dialog::backdrop/);
    expect(CSS).toMatch(/html\.ins-locked\s*\{[^}]*overflow:\s*hidden/);
  });
  it('the jump bar sticks under the header, and is a row of chips that scrolls sideways on a phone', () => {
    expect(CSS).toMatch(/\.ins-jump\s*\{[^}]*position:\s*sticky/);
    expect(block('@media (max-width: 720px)')).toMatch(/\.ins-jump-items\s*\{[^}]*overflow-x:\s*auto/);
  });
  it('a tooltip is fixed to the window and never takes the pointer', () => {
    expect(CSS).toMatch(/\.ins-tip\s*\{[^}]*position:\s*fixed/);
    expect(CSS).toMatch(/\.ins-tip\s*\{[^}]*pointer-events:\s*none/);
  });
});
