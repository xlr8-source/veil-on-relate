// The Landing's own CSS (landing.css, diagram.css): tokens only, no raw colour or time, motion on opacity and transform only (keyframes
// included), every control with hover, press and focus, and the official marks scaled only: no animation, transform, filter or shadow.
// Class names never carry a brand file word, so the switch-off build stays free of them (brandSwitch.test.ts FORBIDDEN).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { WEB } from '../../testing/contracts';

const FILES = ['src/pages/landing/landing.css', 'src/pages/landing/diagram.css'];
const read = (f: string) => readFileSync(join(WEB, f), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '');
const theme = ['tokens.css', 'typography.css', 'motion.css'].map((f) => readFileSync(join(WEB, 'src/theme', f), 'utf-8')).join('\n');
const defined = new Set([...theme.matchAll(/(--[a-z0-9-]+)\s*:/g)].map((m) => m[1]!));
const all = FILES.map(read).join('\n');

describe.each(FILES)('%s', (file) => {
  const css = read(file);
  it('writes no raw colour and no raw duration', () => {
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(css).not.toMatch(/\b(rgba?|hsla?|oklch)\(/);
    for (const m of css.matchAll(/(transition|animation)[^;{]*;/g)) expect(m[0], m[0]).not.toMatch(/\b\d+(\.\d+)?m?s\b/);
  });
  it('uses only tokens the theme defines, or its own', () => {
    const own = new Set([...css.matchAll(/(--[a-z0-9-]+)\s*:/g)].map((m) => m[1]!));
    for (const m of css.matchAll(/var\((--[a-z0-9-]+)/g)) expect(defined.has(m[1]!) || own.has(m[1]!), m[1]).toBe(true);
  });
  it('transitions and keyframes move only opacity and transform', () => {
    for (const m of css.matchAll(/transition:\s*([^;]+);/g)) for (const part of m[1]!.split(',')) expect(part.trim().split(/\s+/)[0], part).toMatch(/^(opacity|transform|none)$/);
    for (const kf of css.matchAll(/@keyframes\s+[\w-]+\s*\{([\s\S]*?\})\s*\}/g)) {
      for (const d of kf[1]!.matchAll(/([a-z-]+)\s*:/g)) expect(d[1], kf[0].slice(0, 40)).toMatch(/^(opacity|transform)$/);
    }
  });
  it('no !important, and no class name with a brand file word in it', () => {
    expect(css).not.toContain('!important');
    expect(css).not.toMatch(/archie|logomark|brand-neo4j/i);
  });
});

describe('no scroller (G6, review F4)', () => {
  // a scroll container in the Landing styles would hide part of an answer card; whole-file scan, comments already stripped
  const SCROLLER = /(^|[;{\s])overflow(-x|-y)?\s*:\s*[^;}]*\b(auto|scroll)\b/;
  it('neither file sets overflow, overflow-x or overflow-y to auto or scroll', () => {
    for (const f of FILES) expect(read(f), f).not.toMatch(SCROLLER);
  });
  it('the scan catches every spelling (so a re-added scroller turns it red)', () => {
    for (const bad of ['.landing-cell .gu-code { overflow-x: auto; }', 'a{overflow:scroll}', 'a { overflow-y:auto }', 'a { overflow: hidden auto; }']) expect(bad, bad).toMatch(SCROLLER);
    for (const ok of ['a { overflow: hidden; }', 'a { overflow-x: clip; }', 'a { overflow: visible }']) expect(ok, ok).not.toMatch(SCROLLER);
  });
});

describe('the hero box (hero lane contract): full width, its own ratio, no crop', () => {
  const land = read('src/pages/landing/landing.css');
  it('no 16 / 9 ratio, no 56rem cap and no cover-sizing on the hero, and the frame is not a size container or a fixed ratio', () => {
    expect(land).not.toMatch(/16\s*\/\s*9/);
    expect(land).not.toMatch(/56rem/);
    expect(land).not.toMatch(/\bcqw\b|\bcqh\b|container-type/);
    expect(land).not.toMatch(/\.landing-hero-frame\s*\{[^}]*aspect-ratio/);
  });
  it('.landing-hero spans the full width (the hero sets its own 1366 / 620 ratio inline), and the waiting box has the same ratio, 360 / 450 on a phone', () => {
    expect(land).toMatch(/\.landing-hero\s*\{[^}]*width:\s*100%/);
    expect(land).toMatch(/\.landing-hero-wait\s*\{[^}]*aspect-ratio:\s*1366\s*\/\s*620/);
    expect(land).toMatch(/@media \(max-width: 700px\)[^{]*\{[^@]*\.landing-hero-wait\s*\{[^}]*aspect-ratio:\s*360\s*\/\s*450/);
    expect(land).not.toMatch(/\.landing-hero\s*\{[^}]*(max-width|height):\s*[1-9]/);
  });
  it('RV20: the hero stretches to the whole frame (nav bottom to hero bottom), and a phone has only 4 px under the ask field before the graph (and 12 px above the lockup: HERO-LOCKUP MUST-1, Orbit)', () => {
    expect(land).toMatch(/\.landing-hero-frame\s*>\s*\.landing-hero\s*\{[^}]*align-self:\s*stretch/);
    expect(land).toMatch(/@media \(max-width: 480px\)\s*\{\s*\.landing-hero-copy\s*\{[^}]*padding-block:\s*var\(--space-3\) var\(--space-1\)/);
  });
  it('the frame sits in the flow (grid area with the copy), so the section grows to the hero and nothing is cut', () => {
    expect(land).toMatch(/\.landing-hero-frame[^{]*\{[^}]*grid-area:\s*1\s*\/\s*1/);
    expect(land).not.toMatch(/\.landing-hero-frame\s*\{[^}]*position:\s*absolute/);
  });
});

describe('the hero ask field: the approved neumorphic look, no plate, a round send inside it', () => {
  const land = read('src/pages/landing/landing.css');
  const rule = (sel: string): string => {
    const m = [...land.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((r) => r[1]!.split(',').map((x) => x.trim()).includes(sel));
    expect(m.length, sel).toBeGreaterThan(0);
    return m.map((r) => r[2]!).join(';');
  };
  it('the wrapper is only a column: no background, shadow, padding or radius of its own (no backing plate)', () => {
    const w = rule('.landing-ask');
    expect(w).not.toMatch(/background|box-shadow|padding|border/);
    expect(w).toMatch(/max-width/);
    expect(land).not.toMatch(/ask-dock|ask-box/);
  });
  it('the field is the shared neumorphic input: 52 px, 18 px radius, 20 px before the text, the raised shadow, pressed in on focus, all from tokens', () => {
    const f = rule('.landing-ask-field');
    expect(f).toMatch(/display:\s*flex/);
    expect(f).toMatch(/height:\s*var\(--ask-h\)/);
    expect(f).toMatch(/border-radius:\s*var\(--input-radius\)/);
    expect(f).toMatch(/background:\s*var\(--input-bg\)/);
    expect(f).toMatch(/box-shadow:\s*var\(--ask-edge\), var\(--input-shadow\)/);
    expect(f).toMatch(/padding:\s*var\(--ask-pad\) var\(--ask-pad\) var\(--ask-pad\) var\(--ask-left\)/);
    expect(f).toMatch(/--ask-left:\s*var\(--space-5\)/);
    expect(rule('.landing-ask')).toMatch(/--ask-h:\s*var\(--input-height\)/);
    expect(rule('.landing-ask-field:focus-within')).toMatch(/var\(--input-shadow-focus\)/);
    expect(land).not.toMatch(/box-shadow:[^;]*inset 0 0 0 1px var\(--edge\)/); // the thin border of the rejected version
  });
  it('the shared tokens carry the approved numbers: 52 px field, 36 px knob, 18 px radius, so the knob has the same 8 px above, below and at the right', () => {
    expect(theme).toMatch(/--input-height:\s*52px/);
    expect(theme).toMatch(/--input-btn:\s*36px/);
    expect(theme).toMatch(/--input-radius:\s*18px/);
    expect((52 - 36) / 2).toBe(8);
    expect(rule('.landing-ask')).toMatch(/--ask-pad:\s*calc\(\(var\(--input-height\) - var\(--input-btn\)\) \/ 2\)/);
  });
  it('the send is a round 36 px knob in the field\'s own fill with its own raised shadow, solid ink once there is text, pressed in on press', () => {
    const b = rule('.landing-ask-send');
    expect(b).toMatch(/width:\s*var\(--input-btn\)/);
    expect(b).toMatch(/height:\s*var\(--input-btn\)/);
    expect(b).toMatch(/border-radius:\s*var\(--radius-round\)/);
    expect(b).toMatch(/background:\s*var\(--input-idle-bg\)/);
    expect(b).toMatch(/color:\s*var\(--input-idle-ink\)/);
    expect(b).toMatch(/var\(--input-btn-shadow\)/);
    expect(rule('.landing-ask-field[data-state="typing"] .landing-ask-send')).toMatch(/background:\s*var\(--input-send-bg\)/);
    expect(rule('.landing-ask-send:active')).toMatch(/var\(--input-btn-press\)/);
    expect(rule('.landing-ask-send:hover')).toMatch(/scale\(1\.04\)/);
  });
  it('the text is 15 px on desktop and 16 px on a phone (it does not zoom on focus), and the placeholder uses the input placeholder colour', () => {
    expect(rule('.landing-ask')).toMatch(/--ask-fs:\s*15px/);
    expect(rule('.landing-ask-text')).toMatch(/font-size:\s*var\(--ask-fs\)/);
    expect(land).toMatch(/@media \(max-width: 700px\)[^{]*\{[^@]*\.landing-ask\s*\{[^}]*--ask-fs:\s*16px/);
    expect(rule('.landing-ask-text::placeholder')).toMatch(/var\(--input-placeholder\)/);
  });
  it('the send has hover, press and a focus ring of its own; the field draws a 2 px ring with a gap, and steps it aside while the button has the keyboard', () => {
    for (const st of [':hover', ':active', ':focus-visible']) expect(land).toContain(`.landing-ask-send${st}`);
    expect(land).toContain('.landing-ask-send[aria-disabled="true"]');
    expect(land).toMatch(/\.landing-ask-field:focus-within::after\s*\{[^}]*opacity:\s*1/);
    expect(land).toMatch(/\.landing-ask-field::after\s*\{[^}]*outline:\s*var\(--focus-width\) solid var\(--focus\)/);
    expect(land).toMatch(/\.landing-ask-field::after\s*\{[^}]*outline-offset:\s*var\(--focus-offset\)/);
    expect(land).toMatch(/\.landing-ask-field::after\s*\{[^}]*border-radius:\s*inherit/);
    expect(land).toMatch(/:has\(\.landing-ask-send:focus-visible\)::after\s*\{[^}]*opacity:\s*0/);
    expect(rule('.landing-ask-send:focus-visible')).toMatch(/outline:\s*var\(--focus-width\) solid var\(--focus\)/);
  });
  it('the system contrast setting brings back a real 1 px edge', () => {
    expect(land).toMatch(/@media \(prefers-contrast: more\)[^{]*\{[^}]*\.landing-ask-field\s*\{[^}]*--ask-edge:\s*inset 0 0 0 1px var\(--input-border-more\)/);
  });
  it('it never draws a glass or blur layer over the animating graph (frame cost), and the field is opaque', () => {
    expect(land).not.toMatch(/backdrop-filter|filter:\s*blur/);
    expect(rule('.landing-ask-field')).not.toMatch(/background:\s*(transparent|none)/);
  });
  it('forced colours: the field and the button keep a system-colour edge', () => {
    const fc = land.slice(land.indexOf('@media (forced-colors: active)'));
    expect(fc).toMatch(/\.landing-ask-field\s*\{[^}]*CanvasText/);
    expect(fc).toMatch(/\.landing-ask-send\s*\{[^}]*ButtonText/);
    expect(fc).toMatch(/\.landing-ask-field::after\s*\{[^}]*Highlight/);
  });
});

describe('RV42 (replaces RV18): the text zone of the hero takes the pointer; the rest of the copy column lets it through to the graph', () => {
  const land = read('src/pages/landing/landing.css');
  it('the copy column takes no pointer; the zone round the headline, the sub line and the field does, and is only as big as they are', () => {
    expect(land).toMatch(/\.landing-hero-copy\s*\{\s*pointer-events:\s*none/);
    const zone = /\.landing-hero-zone\s*\{([^}]*)\}/.exec(land)![1]!;
    expect(zone).toMatch(/pointer-events:\s*auto/);
    expect(zone).toMatch(/width:\s*fit-content/);
    expect(zone).toMatch(/max-width:\s*100%/);
    expect(zone).not.toMatch(/padding|margin/);
  });
  it('nothing inside the zone hands the pointer back to the graph', () => {
    expect(land).not.toMatch(/\.landing-(headline|sub|ask)(?![\w-])[^{]*\{[^}]*pointer-events:\s*none/);
  });
  it('no scrim of the page colour is laid over the field any more: the hero fades itself, by its own mask (RV18, kept)', () => {
    expect(land).not.toMatch(/\.landing-hero-frame::after/);
    expect(land).not.toMatch(/color-mix\(in srgb, var\(--ground\)/);
  });
});

describe('controls and marks', () => {
  for (const cls of ['.dg-replay', '.landing-cta']) {
    it(`${cls}: hover, press and focus ring`, () => {
      expect(all).toContain(`${cls}:hover`);
      expect(all).toContain(`${cls}:active`);
      expect(all).toContain(`${cls}:focus-visible`);
    });
  }
  it('the official marks are only sized: no animation, transition, transform, filter, opacity or shadow on them', () => {
    for (const sel of ['.landing-t1-img', '.landing-t1-lockup', '.landing-pair-img', '.landing-tile-logo', '.landing-tile-relate', '.landing-t1-logo']) {
      for (const m of all.matchAll(new RegExp(`${sel.replace('.', '\\.')}[^{,]*\\{([^}]*)\\}`, 'g'))) {
        expect(m[1], sel).not.toMatch(/animation|transition|transform|filter|opacity|box-shadow|mix-blend/);
      }
    }
  });
  it('the Relate by Neo4j lockup is the unchanged file (RV-R1; a mask box since #710), only sized: no svg rule, no fill, stroke, filter or colour rule on it', () => {
    expect(all).not.toMatch(/\.landing-t1-lockup\s+svg/);
    for (const m of all.matchAll(/\.landing-t1-(lockup|logo)[^{,]*\{([^}]*)\}/g)) expect(m[2], m[0]).not.toMatch(/fill|stroke|filter|opacity|animation|transition|transform|mix-blend|\bcolor:/);
  });
  it('OWNER-1002 (owner #995): the Neo4j logo in its credit box is the unchanged file, only sized; in dark mode it sits on a plain surface-token plate', () => {
    const rules = [...all.matchAll(/(\.landing-t1-(?:neo4j|backing))[^{,]*\{([^}]*)\}/g)];
    expect(rules.length).toBeGreaterThanOrEqual(2);
    for (const m of rules) expect(m[2], m[0]).not.toMatch(/fill|stroke|filter|opacity|animation|transition|transform|mix-blend|\bcolor:|box-shadow|border(?!-radius)/);
    // sized by its own width and height attributes (the same 41 px as the Relate lockup), never stretched
    const img = /\.landing-t1-neo4j\s*\{([^}]*)\}/.exec(all)![1]!;
    expect(img).toMatch(/height:\s*auto/);
    expect(img).not.toMatch(/(^|[^-])width:\s*\d/);
    const plate = /\[data-theme="dark"\] \.landing-t1-backing\s*\{([^}]*)\}/.exec(all)![1]!;
    expect(plate).toMatch(/background:\s*var\(--text\)/);
    expect(plate).toMatch(/forced-color-adjust:\s*none/);
    expect(all).not.toMatch(/(^|\})\s*\.landing-t1-backing\s*\{[^}]*background/); // no plate in light mode
  });
  it('RV8: the two tier-1 marks sit in slots of one fixed height, centred, so "Relate by Neo4j" and "Neo4j" start on one line', () => {
    const rule = /\.landing-t1-mark\s*\{([^}]*)\}/.exec(all)![1]!;
    const slot = /\bheight:\s*([\d.]+)rem/.exec(rule);
    expect(slot, 'fixed height in rem').not.toBeNull();
    expect(rule).toMatch(/display:\s*flex/);
    expect(rule).toMatch(/align-items:\s*center/);
    expect(rule).not.toMatch(/min-height|max-height/);
    // the Relate lockup tile (41 px high, 2.5625rem) fits the slot
    expect(41 / 16).toBeLessThanOrEqual(Number(slot![1]));
    // both tiles are the same column layout, and the name block is the first thing after the slot in each
    expect(all).toMatch(/\.landing-t1\[data-credit="relate"\], \.landing-t1\[data-credit="neo4j"\]\s*\{[^}]*flex-direction:\s*column/);
  });
  it('the diagram is a row of four steps and the tall card from 1100 px, two columns of steps below, one on a phone; the ask box is sized against the viewport', () => {
    const d = read('src/pages/landing/diagram.css');
    expect(d).toMatch(/\.dg-steps-first\s*\{[^}]*grid-template-columns:\s*minmax[^;]*minmax[^;]*minmax[^;]*minmax[^;]*;/);
    expect(d).toMatch(/@media \(max-width: 1099px\)[\s\S]*repeat\(2,/);
    expect(d).toMatch(/@media \(max-width: 640px\)[\s\S]*grid-template-columns:\s*minmax\(0, 1fr\)/);
    expect(read('src/pages/landing/landing.css')).toMatch(/\.landing-hero-section\s*\{[^}]*min-height:\s*clamp\([^;]*100dvh/);
  });
  it('reduced motion and forced colours are handled: a calm state and forced-colour rules', () => {
    expect(all).toMatch(/\[data-motion="calm"\][^{]*\{[^}]*animation:\s*none/);
    expect(all).toMatch(/@media \(forced-colors: active\)/);
  });
});

describe('the hero is tight and the placeholder ends cleanly', () => {
  const land = read('src/pages/landing/landing.css');
  it('the hero section keeps 20 px under the 56 px header and stops at the fold, capped at 52rem: 824 px tall at 1440 x 900, so the next section starts at 880 and the edges are tight', () => {
    expect(land).toMatch(/--landing-top:\s*76px/);
    expect(land).toMatch(/\.landing-hero-section\s*\{[^}]*min-height:\s*clamp\(30rem,\s*calc\(100dvh - var\(--landing-top\)\),\s*52rem\)/);
    expect(900 - 76).toBe(824);
    expect(824).toBeLessThanOrEqual(52 * 16);
  });
  it('a placeholder too long for the field ends in an ellipsis, focused or not, without a change to its words', () => {
    const ph = land.match(/\.landing-ask-text::placeholder\s*\{([^}]*)\}/)?.[1] ?? '';
    expect(ph).toMatch(/text-overflow:\s*ellipsis/);
    expect(land.match(/\.landing-ask-text\s*\{([^}]*)\}/)?.[1] ?? '').toMatch(/white-space:\s*nowrap/);
  });
  it('a focused input shows no ellipsis of its own, so the field draws the same words (data-ph) with one, over the hidden placeholder', () => {
    const supports = land.slice(land.indexOf('@supports selector(:has(a))'));
    expect(supports).toMatch(/\.landing-ask-text::placeholder\s*\{[^}]*color:\s*transparent/);
    const ghost = supports.match(/\.landing-ask-field:has\(\.landing-ask-text:placeholder-shown\)::before\s*\{([^}]*)\}/)?.[1] ?? '';
    expect(ghost).toMatch(/content:\s*attr\(data-ph\)/);
    expect(ghost).toMatch(/text-overflow:\s*ellipsis/);
    expect(ghost).toMatch(/white-space:\s*nowrap/);
    expect(ghost).toMatch(/overflow:\s*hidden/);
    expect(ghost).toMatch(/pointer-events:\s*none/);
    expect(ghost).toMatch(/left:\s*var\(--ask-left\)/);
    expect(ghost).toMatch(/right:\s*calc\(var\(--ask-pad\) \+ var\(--ask-h\) - 2 \* var\(--ask-pad\) \+ var\(--space-2\)\)/);
    expect(ghost).toMatch(/line-height:\s*var\(--ask-h\)/);
    expect(ghost).toMatch(/font-size:\s*var\(--ask-fs\)/);
    expect(ghost).toMatch(/color:\s*var\(--input-placeholder\)/);
    const fc = land.slice(land.indexOf('@media (forced-colors: active)'));
    expect(fc).toMatch(/\.landing-ask-field:has\(\.landing-ask-text:placeholder-shown\)::before\s*\{[^}]*GrayText/);
  });
});

// ---- RV-R4 -----------------------------------------------------------------------------------------------------------------------------

const rules = (css: string): { sel: string; body: string }[] => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ sel: m[1]!.trim(), body: m[2]! }));
const one = (css: string, sel: string): string => {
  const m = rules(css).filter((r) => r.sel.split(',').map((x) => x.trim()).includes(sel));
  expect(m.length, sel).toBeGreaterThan(0);
  return m.map((r) => r.body).join(';');
};

/** The look of a waiting box, resolved from the stylesheet: every rule whose selector reaches `box` (the plain rule, then the wait rules, which
 *  win by specificity), the last value of each property. `pseudo` reads the box's ::before. A small cascade model, not a browser: the real-browser
 *  numbers (computed fill and edge of each box, both themes) are in the lane report, from the same build. */
function waitLook(css: string, box: string, pseudo = ''): Record<string, string> {
  const WAIT = '.dg-step[data-state="wait"]';
  const reaches = (sel: string): 'plain' | 'wait' | null => {
    for (const part of sel.split(/,(?![^(]*\))/).map((x) => x.trim())) {
      if (part === box + pseudo) return 'plain';
      if (part === `${WAIT} ${box}${pseudo}`) return 'wait';
      const m = /^\.dg-step\[data-state="wait"\] :is\(([^)]*)\)(::before)?$/.exec(part);
      if (m && m[1]!.split(',').map((x) => x.trim()).includes(box) && (m[2] ?? '') === pseudo) return 'wait';
    }
    return null;
  };
  const out: Record<string, string> = {};
  for (const layer of ['plain', 'wait'] as const) {
    for (const r of rules(css)) {
      if (reaches(r.sel) !== layer) continue;
      for (const d of r.body.split(';')) {
        const i = d.indexOf(':');
        if (i < 0) continue;
        let prop = d.slice(0, i).trim();
        if (prop === 'background-color') prop = 'background';
        out[prop] = d.slice(i + 1).trim();
      }
    }
  }
  return out;
}

describe('RV13 and D-08 4: all five steps wait as one silhouette, the card included', () => {
  const d = read('src/pages/landing/diagram.css');
  // STEP3-LOGO (owner 18 Nov): step 3 has no box any more, its silhouette is the dimmed logo; the other four boxes keep RV13
  const BOXES = ['.dg-ask', '.dg-term', '.dg-graph', '.dg-card'];
  it('one wait rule dims every picture the same (opacity and offset), and no rule gives the card its own wait state', () => {
    expect(d).toMatch(/\.dg-step\[data-state="wait"\] \.dg-art\s*\{\s*opacity:\s*\.34;\s*transform:\s*translateY\(6px\);\s*\}/);
    const waits = rules(d).filter((r) => r.sel.includes('[data-state="wait"]'));
    for (const r of waits) {
      if (/opacity|transform/.test(r.body)) expect(r.sel, r.sel).toMatch(/^\.dg-step(-relate)?\[data-state="wait"\] (\.dg-art|\.dg-skel|\.dg-logo)$/);
      expect(r.sel, r.sel).not.toMatch(/dg-step-card/);
    }
    expect(one(d, '.dg-card')).not.toMatch(/opacity|transform|visibility|display:\s*none/);
    for (const r of rules(d)) if (/dg-step-card/.test(r.sel)) expect(r.body, r.sel).not.toMatch(/opacity|transform/);
  });
  it('the ghost rule names the four boxes: the ask, the terminal, the chain and the card (step 3 is the logo alone, no box: STEP3-LOGO)', () => {
    const r = rules(d).find((x) => x.sel.startsWith('.dg-step[data-state="wait"] :is('))!;
    expect(r, 'ghost rule').toBeDefined();
    for (const box of BOXES) expect(r.sel, box).toContain(box);
    expect(r.sel).not.toContain('.dg-stage');
  });
  it('STEP3-LOGO: the engine art is no box in any state (no fill, no edge, no shadow, no radius), and the word dims then settles by a wrapper', () => {
    for (const r of rules(d)) {
      if (!r.sel.split(',').some((x) => /\.dg-stage(?![-\w])/.test(x))) continue;
      expect(r.body, r.sel).not.toMatch(/background|box-shadow|border|outline|border-radius/);
    }
    expect(d).not.toMatch(/dg-stage-tile|dg-stage-facts/);
    expect(one(d, '.dg-logo')).toMatch(/transition:\s*transform/);
    expect(one(d, '.dg-step-relate[data-state="wait"] .dg-logo')).toMatch(/transform:\s*scale\(\.9\d?\)/);
  });
  it('OWNER-974: the engine art sizes to its marks at desktop and phone widths', () => {
    for (const rule of rules(d).filter(({ sel }) => sel === '.dg-stage')) {
      expect(rule.body).not.toMatch(/min-height:/);
    }
    expect(d, 'OWNER-1002: the Neo4j logo left step 3').not.toMatch(/dg-neo4j/);
  });
  it('LOOK (review F1): every waiting box has the same transparent fill, no shadow, and the same visible dashed edge, so none reads as a solid plate or a dark slab', () => {
    const looks = BOXES.map((b) => ({ b, l: waitLook(d, b) }));
    for (const { b, l } of looks) {
      expect(l['background'], `${b} fill`).toBe('transparent');
      expect(l['box-shadow'], `${b} shadow`).toBe('none');
      expect(l['outline'], `${b} edge`).toBe('1px dashed var(--edge)');
    }
    expect(new Set(looks.map((x) => x.l['background'])).size).toBe(1);
    expect(new Set(looks.map((x) => x.l['outline'])).size).toBe(1);
  });
  it('LOOK (review F1): a plate colour is never the card ghost: the skeleton layer has no fill of its own, so its edge cannot be its own colour', () => {
    expect(one(d, '.dg-skel')).not.toMatch(/background/);
  });
  it('LOOK (review F1): the terminal and the card wait with a few dim placeholder bars (3 or more), drawn in the edge tone like the other boxes', () => {
    const bars = (v: string | undefined): number => (v ?? '').split('linear-gradient').length - 1;
    const term = waitLook(d, '.dg-code');
    expect(bars(term['background']), 'terminal bars').toBeGreaterThanOrEqual(3);
    expect(term['background']).toMatch(/var\(--edge\)/);
    // HOW-PACE (b): the card's bars are real skeleton elements (Diagram.tsx, data-skel-bar; counted in diagram.test.tsx), in the edge tone
    expect(one(d, '.dg-skel-bar')).toMatch(/background:\s*var\(--edge\)/);
    expect(one(d, '.dg-step[data-state="wait"] .dg-skel')).toMatch(/opacity:\s*1/); // shown while it waits
    expect(one(d, '.dg-skel')).toMatch(/opacity:\s*0/); // gone once the card is on
  });
  it('HOW-PACE (b): the skeleton shimmers only while the run plays (data-loading), by transform; calm, reduced motion and forced colours get no shimmer', () => {
    const shine = rules(d).filter((r) => /animation:\s*dg-shine/.test(r.body));
    expect(shine.length).toBe(1);
    expect(shine[0]!.sel).toBe('.dg-card[data-loading] .dg-skel-bar::after');
    expect(d).toMatch(/@keyframes dg-shine\s*\{[^@]*transform/);
    const raw = readFileSync(join(WEB, 'src/pages/landing/diagram.css'), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(raw).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.dg-skel-bar::after\s*\{\s*display:\s*none;?\s*\}/);
    expect(raw).toMatch(/@media \(forced-colors: active\)\s*\{[^@]*\.dg-skel\s*\{\s*display:\s*none;?\s*\}/);
    expect(d).toMatch(/\.dg\[data-motion="calm"\] \*::after[^{]*\{\s*animation:\s*none/);
  });
  it('LOOK (review F1): the terminal waits as a faded box in light too: its bar goes clear with muted words, not a dark slab', () => {
    expect(waitLook(d, '.dg-term-bar')['background']).toBe('transparent');
    expect(waitLook(d, '.dg-term-bar')['color']).toBe('var(--muted)');
    expect(waitLook(d, '.dg-term-origin')['color']).toBe('var(--muted)');
  });
  it('the card box sits behind the card at all times (the ghost: its own radius and size), so before the step it is a silhouette, never blank', () => {
    const ghost = one(d, '.dg-skel');
    expect(ghost).toMatch(/position:\s*absolute/);
    expect(ghost).toMatch(/inset:\s*0/);
    expect(ghost).toMatch(/border-radius:\s*inherit/);
    expect(one(d, '.dg-card')).toMatch(/position:\s*relative/);
    expect(one(d, '.dg-card-in')).toMatch(/position:\s*relative/); // above the ghost
  });
  it('the card step has no label of its own dimming: the card art is a .dg-art like the other four', () => {
    expect(readFileSync(join(WEB, 'src/pages/landing/Diagram.tsx'), 'utf-8')).toMatch(/class="dg-art dg-card" data-art="card"/);
  });
});

describe('RV5: "Your turn" fills the room under the first four steps', () => {
  const d = read('src/pages/landing/diagram.css');
  it('from 1100 px the layout has the steps over the aside in column one and the card spanning all three rows in column two', () => {
    const l = one(d, '.dg-layout');
    expect(l).toMatch(/display:\s*grid/);
    expect(l).toMatch(/grid-template-areas:\s*"first last" "first last" "aside last" "\. facts"/); // STEP3-LOGO: the facts row under the card
    expect(l).toMatch(/grid-template-columns:\s*minmax\(0, 4\.2fr\) minmax\(0, 1\.5fr\)/);
    expect(l).toMatch(/grid-template-rows:\s*auto auto minmax\(0, 1fr\)/); // the heads, the small pictures, and the extra height goes to the aside row
    expect(one(d, '.dg-steps-first')).toMatch(/grid-area:\s*first/);
    expect(one(d, '.dg-steps-last')).toMatch(/grid-area:\s*last/);
    expect(one(d, '.dg-aside')).toMatch(/grid-area:\s*aside/);
    expect(one(d, '.dg-aside')).toMatch(/align-self:\s*stretch/);
  });
  it('below 1100 px, and on a phone, it is one column in the order steps, card, aside', () => {
    const m = d.slice(d.indexOf('@media (max-width: 1099px)'));
    // STEP3-LOGO: the facts line (counts, fingerprint) sits right under the card, before the aside
    expect(m).toMatch(/\.dg-layout\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\)[^}]*grid-template-areas:\s*"first" "last" "facts" "aside"/);
  });
  it('step 4 keeps its track to the card (no blanket last-child rule), and only the card ends the track', () => {
    expect(d).not.toMatch(/\.dg-step:last-child/);
    expect(d).toMatch(/\.dg-steps-last \.dg-step::before, \.dg-steps-last \.dg-step::after\s*\{\s*display:\s*none;/);
  });
  it('the old stand-alone pair section style is gone: no section padding on .landing-pair, which now lives inside the diagram aside', () => {
    expect(one(land(), '.landing-pair')).not.toMatch(/padding|margin/);
  });
});
const land = () => read('src/pages/landing/landing.css');

describe('RV6: "Your turn" is vibrant and alive, with no strip under the V', () => {
  it('no border-bottom, border or rule under the stage of the V and Archie', () => {
    for (const r of rules(land())) if (r.sel.includes('.landing-pair')) expect(r.body, r.sel).not.toMatch(/border-bottom|border:|border-top/);
    expect(one(land(), '.landing-pair-stage')).not.toMatch(/border/);
  });
  it('the panel is a wash of the live violet and the Relate teal, on the page surface, with a violet edge, in both themes (tokens only)', () => {
    const p = one(land(), '.landing-pair-in');
    expect(p).toMatch(/radial-gradient[^;]*var\(--live\)/);
    expect(p).toMatch(/radial-gradient[^;]*var\(--relate-pulse\)/);
    expect(p).toMatch(/var\(--p1\)/);
    expect(p).toMatch(/box-shadow:[^;]*var\(--live-strong\)/);
    expect(land()).not.toMatch(/\.landing-pair-in\s*\{[^}]*background:\s*var\(--p2\)/);
  });
  it('every animation of the panel runs only while it is live (data-loop="running"): off screen and under reduced motion nothing moves', () => {
    const anim = rules(land()).filter((r) => /animation/.test(r.body));
    const pair = anim.filter((r) => r.sel.includes('landing-pair'));
    expect(pair.length).toBeGreaterThanOrEqual(1); // RV39: the corner graph and its ping are gone, the spot still breathes
    for (const r of pair) expect(r.sel, r.sel).toContain('.landing-pair[data-loop="running"]');
  });
  it('the animations move only opacity and transform, on slow loops (no per-frame script)', () => {
    for (const kf of ['landing-breathe']) {
      const m = new RegExp(`@keyframes ${kf}\\s*\\{([\\s\\S]*?\\})\\s*\\}`).exec(land());
      expect(m, kf).not.toBeNull();
      for (const x of m![1]!.matchAll(/([a-z-]+)\s*:/g)) expect(x[1], kf).toMatch(/^(opacity|transform)$/);
    }
  });
  it('the button has a violet glow and the same hover, press and focus as before', () => {
    expect(one(land(), '.landing-cta')).toMatch(/box-shadow:[^;]*var\(--live-strong\)/);
  });
});

describe('RV14: the open-source stack is symmetric', () => {
  /** The body of every @media (max-width: Npx) block, found by matching braces. */
  const narrowBlocks = (css: string): { max: number; body: string }[] => {
    const out: { max: number; body: string }[] = [];
    for (const m of css.matchAll(/@media \(max-width: (\d+)px\)\s*\{/g)) {
      let depth = 1; let i = m.index! + m[0].length; const start = i;
      for (; i < css.length && depth > 0; i++) depth += css[i] === '{' ? 1 : css[i] === '}' ? -1 : 0;
      out.push({ max: Number(m[1]), body: css.slice(start, i - 1) });
    }
    return out;
  };
  const cols = (width: number): number => {
    let c = Number(/\.landing-wall\s*\{[^}]*--wall-cols:\s*(\d+)/.exec(land())![1]);
    // the narrowest block that applies wins
    for (const b of narrowBlocks(land()).sort((x, y) => y.max - x.max)) {
      const n = /\.landing-wall\s*\{\s*--wall-cols:\s*(\d+)/.exec(b.body);
      if (n && width <= b.max) c = Number(n[1]);
    }
    return c;
  };
  const rowsOf = (n: number, c: number): number[] => { const out: number[] = []; for (let left = n; left > 0; left -= c) out.push(Math.min(c, left)); return out; };
  it('the rows are centred and every tile is one size (the same flex basis and cap)', () => {
    const w = one(land(), '.landing-wall');
    expect(w).toMatch(/display:\s*flex/);
    expect(w).toMatch(/flex-wrap:\s*wrap/);
    expect(w).toMatch(/justify-content:\s*center/);
    expect(one(land(), '.landing-tile')).toMatch(/flex:\s*0 0 calc\(\(100% - \(var\(--wall-cols\) - 1\) \* var\(--space-3\)\) \/ var\(--wall-cols\)\)/);
    expect(one(land(), '.landing-tile')).toMatch(/max-width:\s*14rem/);
    expect(one(land(), '.landing-wall-lead')).toMatch(/text-align:\s*center/);
  });
  it('at 1440 and 1366 the four page tiles sit centred over the five tool tiles (4 then 5); at 390 two columns, 2 and 2 then 2, 2 and one centred', () => {
    for (const w of [1440, 1366]) { expect(rowsOf(4, cols(w)), String(w)).toEqual([4]); expect(rowsOf(5, cols(w)), String(w)).toEqual([5]); }
    expect(rowsOf(4, cols(390))).toEqual([2, 2]);
    expect(rowsOf(5, cols(390))).toEqual([2, 2, 1]);
    // the page column is 72rem less 2 * 16 px of padding = 1120 px: five tiles and four 12 px gaps share it, each (1120 - 48) / 5 = 214 px, under the 14rem cap
    expect((72 * 16 - 32 - 4 * 12) / 5).toBeLessThanOrEqual(14 * 16);
  });
});

describe('RV-R4 fix1 F4: the five pictures start on one top line and no hole is left under a short one', () => {
  const d = read('src/pages/landing/diagram.css');
  const desk = d.slice(d.indexOf('@media (min-width: 1100px)'), d.indexOf('@media (max-width: 1099px)'));
  it('from 1100 px, with subgrid, the first four steps and the card share the layout rows: heads in row one, pictures from row two', () => {
    expect(desk).toMatch(/@supports \(grid-template-rows: subgrid\)/);
    expect(desk).toMatch(/\.dg-steps-first, \.dg-steps-last \{[^}]*grid-template-rows:\s*subgrid/);
    expect(desk).toMatch(/\.dg-steps-first > \.dg-step \{[^}]*grid-row:\s*1 \/ span 2;[^}]*grid-template-rows:\s*subgrid/);
    expect(desk).toMatch(/\.dg-steps-last > \.dg-step \{[^}]*grid-row:\s*1 \/ span 3;[^}]*grid-template-rows:\s*subgrid/);
    expect(desk).toMatch(/\.dg-steps-last \.dg-art \{[^}]*grid-row:\s*2 \/ span 2/); // the card runs down to the bottom of "Your turn"
  });
  it('the heads keep their title and caption at the top of the shared row, so the five titles and the five captions each share one line', () => {
    expect(desk).toMatch(/\.dg-head \{[^}]*align-content:\s*start/);
  });
  it('the small pictures fill their row (no short box with a hole under it): the ask box, the terminal and the chain stretch, the engine box is the row', () => {
    expect(desk).toMatch(/\.dg-ask \{[^}]*flex-direction:\s*column/);
    expect(desk).toMatch(/\.dg-term \{[^}]*flex-direction:\s*column/);
    expect(desk).toMatch(/\.dg-code \{[^}]*flex:\s*1/);
    expect(desk).toMatch(/\.dg-graph \{[^}]*align-items:\s*center/);
    expect(one(d, '.dg-stage')).toMatch(/align-items:\s*center/); // STEP3-LOGO: no box; the logo sits in the middle of the row
    expect(one(d, '.dg-stage')).toMatch(/justify-content:\s*center/);
  });
});

describe('RV-R4 fix1 optional: the "Illustrated example" label and Replay sit on the intro line', () => {
  it('the top row aligns its items on the last baseline, so the label and the button words share the baseline of the intro line (not the gap between title and intro)', () => {
    expect(one(read('src/pages/landing/diagram.css'), '.dg-top')).toMatch(/align-items:\s*last baseline/);
  });
});

describe('RV39 (replaces RV-R4 fix1 F3): the corner drawing in "Your turn" is gone; the hero background nodes fill the panel instead', () => {
  const land = read('src/pages/landing/landing.css');
  it('no rule is left for the corner drawing or its ping (the decorative field has its own style sheet, deco-nodes.css)', () => {
    expect(land).not.toMatch(/landing-pair-deco|landing-pair-ping|landing-ping/);
  });
});

describe('the ownership example sits on the plain site background', () => {
  const how = one(read('src/pages/landing/landing.css'), '.landing-how');
  it('the band paints the site ground (the body colour, light and dark from the same token), with no grid lines drawn', () => {
    expect(how).toMatch(/background(-color)?:\s*var\(--ground\)/);
    expect(how).not.toMatch(/linear-gradient|var\(--grid\)|background-size|background-image/);
  });
  it('OWNER-974: the band keeps its hairlines and compact inner padding on both breakpoints', () => {
    expect(how).toMatch(/border-block:\s*1px solid var\(--hair\)/);
    const css = read('src/pages/landing/landing.css');
    // OWNER-1002: the foot of the band is one step tighter than OWNER-974 left it (bottom 16 px, was 24 px) on both breakpoints; the top is unchanged
    expect(one(css, '.landing-how-in')).toMatch(/padding:\s*var\(--space-4\) var\(--space-6\) var\(--space-4\)/);
    expect(css).toMatch(/\.landing-how-in\s*\{\s*padding:\s*var\(--space-6\) var\(--space-4\) var\(--space-4\)/);
  });
  it('OWNER-1002 (owner #1002): the section is shorter from the bottom: the room under the four steps, "Your turn" and the foot are tight', () => {
    const land = read('src/pages/landing/landing.css');
    const d = read('src/pages/landing/diagram.css');
    // desktop: the aside sits 12 px under the pictures (was 20), its panel has 12 px above and below (was 16), the button adds no margin of its own (was 8)
    const desk = d.slice(d.indexOf('@media (min-width: 1100px)'), d.indexOf('@media (max-width: 1099px)'));
    expect(desk).toMatch(/\.dg-aside \{[^}]*margin-top:\s*var\(--space-3\)/);
    expect(one(land, '.landing-pair-in')).toMatch(/padding:\s*var\(--space-3\) var\(--space-8\)/);
    expect(one(land, '.landing-cta')).toMatch(/margin-top:\s*0\b/);
    // phone: the panel is 16 px above and below (was 24)
    expect(land).toMatch(/@media \(max-width: 720px\)\s*\{\s*\.landing-pair-in\s*\{[^}]*padding:\s*var\(--space-4\) var\(--space-5\)/);
  });
  it('OWNER-1002: below 1100 px the gaps between the steps and the groups are 24 px (was 32), and the track, the facts line and the gap agree', () => {
    const d = read('src/pages/landing/diagram.css');
    const m = d.slice(d.indexOf('@media (max-width: 1099px)'));
    expect(m).toMatch(/\.dg-layout\s*\{[^}]*row-gap:\s*var\(--space-6\)/);
    expect(m).toMatch(/\.dg-steps-first\s*\{[^}]*row-gap:\s*var\(--space-6\)/);
    expect(m).toMatch(/\.dg-facts\s*\{\s*margin-top:\s*calc\(var\(--space-2\) - var\(--space-6\)\)/);
    // on a phone the track from each number to the next runs across that same gap
    const phone = d.slice(d.indexOf('@media (max-width: 640px)'));
    expect(phone).toMatch(/\.dg-steps-first\s*\{[^}]*row-gap:\s*var\(--space-6\)/);
    expect(phone).toMatch(/bottom:\s*calc\(-1 \* var\(--space-6\) \+ 6px\)/);
    expect(d.slice(d.indexOf('@media (max-width: 1099px)'))).not.toMatch(/--space-8/);
  });
});
