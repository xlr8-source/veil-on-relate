// The stylesheet's promises: tokens only, forced colours, reduced motion, pointer rules (scroll, selection), the tags' look, the layers.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const raw = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'home-hero.css'), 'utf-8');
const css = raw.replace(/\/\*[\s\S]*?\*\//g, '');
const block = (sel: string): string => {
  const i = css.indexOf(`${sel} {`);
  return i < 0 ? '' : css.slice(i, css.indexOf('}', i));
};
const media = (q: string): string => {
  const i = css.indexOf(`@media ${q} {`);
  if (i < 0) return '';
  let depth = 0;
  for (let j = css.indexOf('{', i); j < css.length; j++) {
    if (css[j] === '{') depth++;
    if (css[j] === '}' && --depth === 0) return css.slice(i, j + 1);
  }
  return css.slice(i);
};

describe('tokens only', () => {
  it('has no hex colour and no named colour outside the system colours of forced colours', () => {
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    const outside = css.replace(media('(forced-colors: active)'), '');
    expect(outside).not.toMatch(/(?<![-\w])(white|black|red|blue|green|gray|grey)(?![-\w])/i);
  });
  it('takes every time and curve from the motion tokens, and moves only opacity and filter by CSS', () => {
    for (const t of css.match(/transition:[^;]*;/g) ?? []) {
      if (t.includes('none')) continue;
      expect(t).toMatch(/var\(--dur-(fast|base)\)/);
      expect(t).toMatch(/var\(--ease-out\)/);
      expect(t).toMatch(/transition:\s*(opacity|filter)\b/);
    }
    expect(css).not.toMatch(/\b\d+ms\b|cubic-bezier|animation:|@keyframes/);
  });
  it('never sizes itself to the viewport', () => {
    expect(css).not.toMatch(/\b\d*v[hw]\b|dvh|position:\s*fixed/);
  });
});

describe('the pointer rules (RV18 guards)', () => {
  it('the stage lets a vertical swipe scroll the page and never starts a text selection', () => {
    const stage = block('.hh-stage');
    expect(stage).toMatch(/touch-action:\s*pan-y/);
    expect(stage).toMatch(/user-select:\s*none/);
  });
  it('the canvases and the tags never take the pointer, so the stage hears it and nothing else does', () => {
    expect(block('.hh-canvas')).toMatch(/pointer-events:\s*none/);
    expect(block('.hh-tag')).toMatch(/pointer-events:\s*none/);
  });
});

describe('the tags', () => {
  it('are small monospace plates: 13 px Courier Prime, 3 by 7 padding, the well fill and a hairline ring, moved by transform', () => {
    const tag = block('.hh-tag');
    expect(tag).toMatch(/font:\s*400 13px\/1\.25 "Courier Prime"/);
    expect(tag).toMatch(/padding:\s*3px 7px/);
    expect(tag).toMatch(/background:\s*var\(--well\)/);
    expect(tag).toMatch(/box-shadow:\s*0 0 0 1px var\(--hair\)/);
    expect(tag).toMatch(/will-change:\s*transform/);
  });
  it('the dimmed tag is at about 35 percent', () => {
    expect(block('.hh-tag.is-dim')).toMatch(/opacity\(0\.35\)/);
  });
  it('the owner tag sits left of its anchor, centred, in a white plate with a darker ring; the hover tag sits right of its anchor', () => {
    expect(block('.hh-owner')).toMatch(/translate:\s*-100% -50%/);
    expect(block('.hh-owner')).toMatch(/background:\s*var\(--p1\)/);
    expect(block('.hh-owner')).toMatch(/var\(--edge\)/);
    expect(block('.hh-name')).toMatch(/translate:\s*0 -50%/);
    expect(block('.hh-name')).toMatch(/font-weight:\s*700/);
    expect(block('.hh-name.is-left')).toMatch(/translate:\s*-100% -50%/);
  });
});

describe('layers', () => {
  it('the stage is hidden until the engine has drawn, then fades in over the still', () => {
    expect(block('.hh-stage')).toMatch(/opacity:\s*0/);
    expect(css).toMatch(/\.home-hero\[data-hero="live"\] \.hh-stage\s*\{[^}]*opacity:\s*1/);
    expect(css).toMatch(/\.home-hero\[data-hero="live"\] \.hh-still\s*\{[^}]*opacity:\s*0/);
  });
  it('the grid lies under the right half only: it has its own ramp that starts at 44 percent', () => {
    expect(block('.hh-grid')).toMatch(/linear-gradient\(90deg, transparent 44%/);
    expect(block('.hh-grid')).toMatch(/background-size:\s*30px 30px/);
  });
  it('the chain still is hidden at first and shown when the page asks for the still alone', () => {
    expect(block('.hh-still-chain')).toMatch(/visibility:\s*hidden/);
    expect(css).toMatch(/\.home-hero\[data-live="off"\] \.hh-still-chain\s*\{[^}]*visibility:\s*visible/);
  });
  it('the phone box is its own ratio and swaps the wide svg for the tall one', () => {
    const phone = media('(max-width: 700px)');
    expect(phone).toMatch(/aspect-ratio:\s*360 \/ 450/);
    expect(phone).toMatch(/\.hh-svg-wide\s*\{[^}]*display:\s*none/);
    expect(phone).toMatch(/\.hh-svg-tall\s*\{[^}]*display:\s*block/);
    expect(phone).toMatch(/\.hh-hint\s*\{[^}]*display:\s*none/);
  });
});

describe('forced colours', () => {
  const fc = media('(forced-colors: active)');
  it('paints the still in system colours: text colour for the field, the highlight for the chain, outlined tags', () => {
    expect(fc).toMatch(/\.hh-s-edge\s*\{[^}]*CanvasText/);
    expect(fc).toMatch(/\.hh-s-node\s*\{[^}]*CanvasText/);
    expect(fc).toMatch(/\.hh-s-chain-edge[^{]*\{[^}]*Highlight/);
    expect(fc).toMatch(/\.hh-s-tag rect[^{]*\{[^}]*stroke:\s*CanvasText/);
    expect(fc).toMatch(/\.hh-s-tag text[^{]*\{[^}]*CanvasText/);
  });
  it('the owner capsule keeps system colours in dark too: the dark theme rule is matched, not outranked, so it never turns lilac here', () => {
    expect(fc).toMatch(/\[data-theme="dark"\] \.hh-s-capsule[^{]*\{[^}]*fill:\s*CanvasText/);
    expect(fc).toMatch(/\.hh-s-capsule[^{]*\{[^}]*stroke:\s*Highlight/);
    expect(fc).toMatch(/\.hh-s-owner rect[^{]*\{[^}]*fill:\s*Canvas/);
  });
  it('shows the chain and drops the grid, so nothing vanishes or leans on a shadow; the left ramp stays, so full-strength lines never run behind the words', () => {
    expect(fc).toMatch(/\.hh-still-chain\s*\{[^}]*visibility:\s*visible/);
    expect(fc).toMatch(/\.hh-grid\s*\{[^}]*display:\s*none/);
    expect(fc).not.toMatch(/mask-image/);
  });
});

describe('the still links (HERO-RIGID)', () => {
  it('are straight 2 px strokes in the live purple with round ends, as the live chain draws them', () => {
    expect(block('.hh-s-chain-edge')).toMatch(/stroke:\s*var\(--live-text\)/);
    expect(block('.hh-s-chain-edge')).toMatch(/stroke-width:\s*2\b/);
    expect(block('.hh-s-chain-edge')).toMatch(/stroke-linecap:\s*round/);
  });
  it('have no halo round the rings any more, in any mode', () => {
    expect(css).not.toMatch(/\.hh-s-halo/);
  });
});

describe('reduced motion', () => {
  it('has no CSS transition left at all', () => {
    const rm = media('(prefers-reduced-motion: reduce)');
    expect(rm).toMatch(/\.hh-tag[^{]*\{[^}]*transition:\s*none/);
  });
});

describe('the still moves with the picture (HERO-FINAL)', () => {
  it('the wide still is moved by --hh-shift, which the engine sets from field.ts (0 when unset: forced colours and hero=off stay centred)', () => {
    expect(block('.hh-svg-wide')).toContain('transform: translateX(var(--hh-shift, 0px))');
  });
});
