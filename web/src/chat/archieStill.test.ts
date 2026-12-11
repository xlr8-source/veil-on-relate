// M1 (G1b-v2-chat review): Archie is the official file, shown still. No CSS rule that can reach the Archie image (or the frame and
// wrapper around it) may set animation, transform, filter, transition or opacity, in any @media or @supports block. The V keeps its
// motion; its rules name the V (data-persona="v") or the svg and are out of scope. Also S1: "Try asking" chips never get a size cap.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseRules } from './cssTokens';

const SRC = join(dirname(fileURLToPath(import.meta.url)), '..');
const file = (...p: string[]) => join(SRC, ...p);
const FILES = [
  file('chat', 'chat.css'),
  file('mascot', 'mascot.css'),
  ...readdirSync(file('theme')).filter((f) => f.endsWith('.css')).map((f) => file('theme', f)),
  file('genui', 'genui.css'),
];

/** The elements the still persona draws: the wrapper, the frame, the image. Each lists the classes and attributes it really has. */
const ELEMENTS = [
  { tag: 'img', classes: ['mascot-img'], attrs: ['class', 'src', 'alt', 'width', 'height', 'data-state'], persona: null },
  { tag: '', classes: ['mascot-frame'], attrs: ['class', 'data-state', 'data-motion'], persona: null },
  { tag: '', classes: ['mascot'], attrs: ['class', 'data-persona'], persona: 'archie' },
];
const MOVES = /^(animation|transition)(-|$)|^(transform|filter|opacity)$/;

/** True when one compound selector (no combinators) can match the Archie image, its frame or its wrapper. */
function compoundReaches(compound: string): boolean {
  if (/::?(before|after)/.test(compound)) return false; // a pseudo-element is not the image
  if (/:root\b/.test(compound)) return false;
  const bare = compound.replace(/:not\([^)]*\)/g, '').replace(/:[a-z-]+(\([^)]*\))?/g, '');
  const tag = /^[a-z][a-z0-9]*/i.exec(bare)?.[0] ?? (bare.startsWith('*') ? '*' : '');
  const classes = [...bare.matchAll(/\.([\w-]+)/g)].map((m) => m[1]!);
  const attrs = [...bare.matchAll(/\[([\w-]+)(?:\s*[~|^$*]?=\s*["']?([^"'\]]*)["']?)?\]/g)].map((m) => ({ name: m[1]!, value: m[2] }));
  return ELEMENTS.some((e) => {
    if (tag && tag !== '*' && tag !== e.tag) return false;
    if (!classes.every((c) => e.classes.includes(c))) return false;
    return attrs.every((a) => e.attrs.includes(a.name) && !(a.name === 'data-persona' && e.persona && a.value !== e.persona));
  });
}
/** True when the selector (a comma list, with descendant and child combinators) ends in a compound that can match the Archie image. */
export function reachesArchie(selector: string): boolean {
  return selector.split(',').some((part) => {
    const last = part.trim().split(/\s*[>+~]\s*|\s+/).pop() ?? '';
    return compoundReaches(last);
  });
}

export function offenders(css: string, name: string): string[] {
  const out: string[] = [];
  for (const r of parseRules(css)) {
    if (r.selector.startsWith('@')) continue; // keyframes are named, not selectors
    // the one global rule: reduced motion shortens every duration to 0.01 ms (theme/motion.css); it only ever slows a move down to nothing
    if (r.at && /prefers-reduced-motion:\s*reduce/.test(r.at) && /^(\*(::before|::after)?\s*,?\s*)+$/.test(r.selector)) continue;
    if (!reachesArchie(r.selector)) continue;
    for (const p of r.decls.keys()) if (MOVES.test(p)) out.push(`${name}: ${r.at ? r.at + ' ' : ''}${r.selector} { ${p} }`);
  }
  return out;
}

describe('M1: nothing in the CSS moves, fades, filters or transforms the Archie image', () => {
  it('the files in scope exist and are parsed', () => {
    expect(FILES.length).toBeGreaterThanOrEqual(8);
    for (const f of FILES) expect(parseRules(readFileSync(f, 'utf-8')).length, f).toBeGreaterThan(0);
  });

  it('the selector test: it reaches the image, its frame and its wrapper, and leaves the V and the glow alone', () => {
    for (const s of ['.mascot-img', '.chat-head .mascot-img', '.chat-head img', 'img', '*', '.mascot-img[data-state="thinking"]', '.chat-head .mascot', '.mascot[data-persona="archie"]', '.mascot-frame', '[data-state="thinking"]', '.a, .mascot-img']) {
      expect(reachesArchie(s), s).toBe(true);
    }
    for (const s of ['.mascot[data-persona="v"]', '.mascot svg', '.mascot-frame::before', '.mascot-frame[data-state="thinking"]::before', '.chat-head', '.chat-chip', ':root', '[data-theme="dark"]']) {
      expect(reachesArchie(s), s).toBe(false);
    }
  });

  it('the guard: it flags a move on the image, in a block too, and passes a move on the V', () => {
    expect(offenders('.chat-head .mascot-img { animation: x 1s; }', 'a')).toHaveLength(1);
    expect(offenders('@media (prefers-reduced-motion: no-preference) { .chat-head .mascot-img { animation: x 1s; } }', 'a')).toHaveLength(1);
    expect(offenders('@supports (filter: blur(1px)) { .mascot-img { filter: blur(1px); } }', 'a')).toHaveLength(1);
    expect(offenders('.mascot-img { transform: scaleX(-1); filter: saturate(1.4); }', 'a')).toHaveLength(2);
    expect(offenders('.mascot-img { transition: opacity 1s; }', 'a')).toHaveLength(1);
    expect(offenders('.mascot[data-persona="v"] { animation: x 1s; opacity: .5; }', 'a')).toEqual([]);
  });

  it('chat.css, mascot.css, the theme files and genui.css: no rule that can reach Archie sets animation, transform, filter, transition or opacity', () => {
    const all = FILES.flatMap((f) => offenders(readFileSync(f, 'utf-8'), f.slice(SRC.length + 1)));
    expect(all).toEqual([]);
  });
});

describe('S1: the "Try asking" chips take their size from the row, never from a cap', () => {
  const rules = parseRules(readFileSync(file('chat', 'chat.css'), 'utf-8'));
  it('no chat.css rule for a chip sets max-width, width or flex-basis (a cap leaves a short row or a third row)', () => {
    const chip = rules.filter((r) => /\.chat-chip\b/.test(r.selector));
    expect(chip.length).toBeGreaterThan(0);
    for (const r of chip) for (const p of ['max-width', 'width', 'flex-basis', 'min-width']) expect(r.decls.has(p), `${r.selector} ${p}`).toBe(false);
  });
});
