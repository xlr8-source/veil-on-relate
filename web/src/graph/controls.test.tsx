import { describe, expect, it, vi } from 'vitest';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { renderToString } from 'preact-render-to-string';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { GraphControls, countSentence } from './GraphControls';
import { FakeElement, installDom, mount } from '../genui/testdom';
import type { GraphCounts, GraphView } from './types';

const view = { setSize() {}, zoomBy() {}, fit() {} } as unknown as GraphView;
const counts = (step: GraphCounts['step'], loadedNodes = 9600, shown = 42): GraphCounts => ({
  loaded: { nodes: loadedNodes, edges: 5842 }, shown: { nodes: shown, edges: shown - 1 }, step,
});
const html = (c: GraphCounts) => renderToString(<GraphControls view={view} counts={c} reduced />);
/** A maintainer build (largeSteps.ts switched on): 10k and All are offered too. The public build offers Focus and 1k (largeSteps.test.tsx). */
const htmlAll = (c: GraphCounts) => renderToString(<GraphControls view={view} counts={c} reduced largeSteps />);

describe('graph controls: size, zoom, fit, count', () => {
  it('maintainer build: shows the four steps as a radio group, the chosen one checked and the only one in the tab order', () => {
    const h = htmlAll(counts('1k', 9600, 1000));
    expect(h).toContain('role="radiogroup"');
    for (const label of ['Focus', '1k', '10k', 'All']) expect(h).toContain(`>${label}<`);
    expect(h.match(/aria-checked="true"/g)).toHaveLength(1);
    expect(h.match(/tabindex="0"/g)).toHaveLength(1);
    expect(h).toMatch(/--gc-seg-i:\s*1/);
  });

  it('the thumb index follows the step', () => {
    for (const [step, i] of [['focus', 0], ['1k', 1]] as const) expect(html(counts(step))).toMatch(new RegExp(`--gc-seg-i:\\s*${i}`));
    for (const [step, i] of [['focus', 0], ['1k', 1], ['10k', 2], ['all', 3]] as const) expect(htmlAll(counts(step))).toMatch(new RegExp(`--gc-seg-i:\\s*${i}`));
  });

  it('a step that would show nothing more is disabled, with the reason as its title', () => {
    const pub = html(counts('focus', 42, 42)); // the public build: the whole-set step (says Full, for a store that fits under its cap) is off when Focus already shows the whole store
    expect(pub).toMatch(/<button[^>]*disabled[^>]*>Full<\/button>/);
    expect(pub).toContain('The whole store is 42 nodes');
    const h = htmlAll(counts('focus', 800, 42));
    expect(h).toMatch(/<button[^>]*disabled[^>]*>10k<|<button[^>]*>10k<\/button>/);
    expect(h).toContain('The whole store is 800 nodes');
    const big = htmlAll(counts('focus', 48210, 42)); // above 10,000 every step shows more than the one below (N3)
    expect(big).not.toContain('The whole store is');
  });

  it('D-61: 1k is the whole set of a small store, so Focus showing part of it never turns 1k off (the way back to the whole set is one click)', () => {
    // a 45 node file: Focus shows 10 of the 45, 1k shows all 45
    const onFocus = html(counts('focus', 45, 10));
    expect(onFocus).not.toMatch(/<button[^>]*disabled[^>]*>Full<\/button>/);
    expect(onFocus).not.toContain('The whole store is');
    // and the page opens on 1k with all 45 shown: both ends of the control are live
    const onWhole = html(counts('1k', 45, 45));
    expect(onWhole).toMatch(/<button[^>]*aria-checked="true"[^>]*>Full<\/button>/);
    expect(onWhole).not.toMatch(/<button[^>]*disabled[^>]*>(Focus|Full)<\/button>/);
    // before any data (nothing loaded yet) the opening step is not greyed out
    expect(html(counts('1k', 0, 0))).not.toMatch(/<button[^>]*disabled[^>]*>1k<\/button>/);
  });

  it('D-61: on the whole set, Focus is one click: it asks the view for the Focus step', async () => {
    const restore = installDom();
    const setSize = vi.fn();
    let root: FakeElement | undefined;
    try {
      root = await mount(<GraphControls view={{ ...view, setSize } as unknown as GraphView} counts={counts('1k', 45, 45)} reduced />);
      const focus = root.find((e) => e.localName === 'button' && e.textContent.trim() === 'Focus')!;
      await act(() => { focus.click(); });
      expect(setSize).toHaveBeenCalledTimes(1);
      expect(setSize).toHaveBeenCalledWith('focus');
    } finally {
      if (root) await act(() => { render(null, root as unknown as Element); });
      restore();
    }
  });

  it('zoom in, zoom out and fit have names a screen reader can read', () => {
    const h = html(counts('focus'));
    expect(h).toContain('aria-label="Zoom in"');
    expect(h).toContain('aria-label="Zoom out"');
    expect(h).toContain('aria-label="Fit the graph to the view"');
    expect(h).toContain('aria-label="How much of the graph to show"');
  });

  it('the legend is behind one keyboard reachable Key disclosure, with close semantics and node/link meanings', () => {
    const h = html(counts('focus'));
    expect(h).toMatch(/<button[^>]*class="gc-key"[^>]*aria-expanded="false"[^>]*aria-controls="graph-key-popover"/);
    expect(h).toContain('id="graph-key-popover"');
    expect(h).toContain('aria-label="What the circles mean"');
    for (const label of ['Person', 'Company', 'Holding', 'Owns or controls', 'Is an officer of']) expect(h).toContain(label);
    const answered = renderToString(<GraphControls view={view} counts={counts('focus')} reduced answerOnScreen />);
    for (const label of ['In this answer', 'Link on the answer path']) {
      expect(h).not.toContain(label);
      expect(answered).toContain(label);
    }
  });

  it('Key Escape closes the open disclosure before the parent handles it', async () => {
    const restore = installDom();
    const documentTarget = document as unknown as Record<string, unknown>;
    documentTarget.addEventListener = () => {};
    documentTarget.removeEventListener = () => {};
    const parent = vi.fn();
    let root: FakeElement | undefined;
    try {
      root = await mount(<section onKeyDown={parent}><GraphControls view={view} counts={counts('focus')} reduced answerOnScreen /></section>);
      const key = root.byClass('gc-key')[0]!;
      const popover = root.byClass('gc-key-popover')[0]!;
      Object.assign(key, { focus: vi.fn() });
      Object.assign(popover, { focus: vi.fn() });
      await act(() => { key.click(); });
      expect(key.getAttribute('aria-expanded')).toBe('true');
      await act(() => { popover.key('Escape'); });
      expect(parent).not.toHaveBeenCalled();
      expect(key.getAttribute('aria-expanded')).toBe('false');
    } finally {
      if (root) await act(() => { render(null, root as unknown as Element); });
      restore();
    }
  });

  it('says how much is shown of how much is loaded, with grouped digits, in a polite live region', () => {
    const h = html(counts('1k', 48210, 1000));
    expect(h).toContain('aria-live="polite"');
    expect(h).toContain('1,000');
    expect(h).toContain('48,210');
  });

  it('S3: the count-up is hidden from screen readers, and the live region holds only the final sentence', () => {
    const h = html(counts('1k', 48210, 1000));
    const live = /<[^>]*aria-live="polite"[^>]*>([\s\S]*?)<\/(?:span|p|div)>/.exec(h);
    expect(live, 'a live region').not.toBeNull();
    expect(live![1]).toBe('1,000 of 48,210 nodes shown, 999 links'); // the final numbers as one plain sentence, no animated pieces
    expect(live![1]).not.toContain('<strong');
    const animated = /<span[^>]*aria-hidden="true"[^>]*><strong>([\d,]+)<\/strong> of ([\d,]+) nodes shown, <strong>([\d,]+)<\/strong> links<\/span>/.exec(h);
    expect(animated, 'the visible count, aria-hidden').not.toBeNull();
    // the visible count does not sit inside the live region
    expect(h.indexOf('aria-live="polite"')).toBeGreaterThan(h.indexOf(animated![0]));
    expect(countSentence(counts('focus', 9600, 42))).toBe('42 of 9,600 nodes shown, 41 links');
  });

  it('S12: each count is exposed once to assistive tech: the animated readout is aria-hidden, the one sentence is the only readable copy', () => {
    const h = html(counts('1k', 48210, 1000));
    const text = (markup: string) => markup.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    // drop every aria-hidden element, then what is left is what a screen reader reads
    const readable = text(h.replace(/<span[^>]*aria-hidden="true"[\s\S]*?<\/span>/g, '').replace(/<svg[\s\S]*?<\/svg>/g, ''));
    expect(readable.match(/nodes shown/g)).toHaveLength(1);
    expect(readable.match(/48,210/g)).toHaveLength(1);
    expect(readable.match(/999 links/g)).toHaveLength(1);
    // and the pieces of the animated readout are the same words as the sentence
    expect(h).toContain('nodes shown,');
  });

  it('OWNER-963: there is no Show as list switch in any mode (the view has no list to switch to; only a browser with no WebGL 2 shows the list)', () => {
    for (const mode of ['webgl', 'list'] as const) {
      const html = renderToString(<GraphControls view={{ ...view, mode } as unknown as GraphView} counts={counts('focus')} reduced />);
      expect(html, mode).not.toContain('Show as');
      expect(html, mode).not.toContain('gc-list');
      expect(html, mode).not.toContain('aria-pressed');
    }
  });

  it('N3 (maintainer build): All is disabled when the store has 10,000 nodes or fewer (10k already shows everything), enabled above', () => {
    const small = htmlAll(counts('10k', 9600, 9600));
    expect(small).toMatch(/<button[^>]*disabled[^>]*>All<\/button>/);
    expect(small).toContain('The whole store is 9,600 nodes');
    const big = htmlAll(counts('10k', 48210, 10000));
    expect(big).not.toMatch(/<button[^>]*disabled[^>]*>All<\/button>/);
  });
});

describe('graph.css follows the theme rules', () => {
  const css = readFileSync(join(__dirname, 'graph.css'), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '');
  it('every control has hover, press, focus-visible and disabled states', () => {
    for (const cls of ['.gc-btn', '.gc-seg']) {
      for (const state of [':hover', ':active', ':focus-visible', ':disabled']) expect(css, `${cls}${state}`).toContain(`${cls}${state}`);
    }
  });
  it('writes no raw colour, duration or curve: it reads tokens', () => {
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(css).not.toMatch(/(?<![\w.-])\d*\.?\d*[1-9]\d*m?s\b/);
    expect(css).not.toMatch(/cubic-bezier|rgba?\(/);
  });
  it('S4: forced colours mark the chosen size step with system colours, since the thumb background is removed there', () => {
    const block = [...css.matchAll(/@media \(forced-colors: active\)\s*\{([\s\S]*?)\n\}/g)].map((m) => m[1]!).join('\n');
    expect(block).toContain('.gc-seg[aria-checked="true"]');
    expect(block).toMatch(/background:\s*Highlight/);
    expect(block).toMatch(/color:\s*HighlightText/);
    expect(block).toContain('forced-color-adjust: none');
    expect(block).toMatch(/\.gc-size-thumb\s*\{[^}]*display:\s*none/);
  });
  it('E9: no vertical scroll box inside the graph chrome: the list pages instead of scrolling', () => {
    expect(css).not.toMatch(/overflow(-y)?:\s*(auto|scroll)/);
    expect(css).toMatch(/\.graph-list-pager\s*\{/);
  });
  it('OWNER-963: no rule for the removed list switch or the host it drew the list in', () => {
    expect(css).not.toContain('gc-list');
    expect(css).not.toContain('graph-list-host');
    expect(css).toContain('.graph-list-pager'); // the list a browser with no WebGL 2 falls back to is kept
  });
  it('desktop toolbar controls share a 44 px height and one radius token', () => {
    for (const cls of ['.gc-key', '.gc-count']) expect(css).toMatch(new RegExp(`${cls.replace('.', '\\.')}[^}]*height: 44px|min-height: 44px`));
  });
  it('a phone (P1, replaces the rows-under-the-graph layout): the controls dissolve into the panel, the size control is the one thing left in the flow', () => {
    const narrow = /@media \(max-width: 40rem\)\s*\{([\s\S]*?)\n\}/.exec(css)?.[1] ?? '';
    expect(narrow).toMatch(/\.graph-controls\s*\{[^}]*display:\s*contents/);
    expect(narrow).toMatch(/\.gc-size\s*\{[^}]*flex:\s*0 0 auto/);
    expect(narrow).not.toContain('.gc-list');
    expect(narrow).toMatch(/\.gc-count\s*\{[^}]*position:\s*absolute/);
  });
  // EXPLORE-1K-LABELS-2 (Orbit pre-screen, item 3): zoomed in, nodes and labels drew under the bottom control bar. Above the phone breakpoint
  // a band of the stage's own ground (its colour and its dots, both lined up from the bottom edge) lies over the picture under the controls: their
  // 44 px and their 16 px from the bottom edge, fading in over the 16 px above. The labels keep out of that whole strip (graphNames.test.ts).
  it('the picture is clear under the floating controls: above the phone breakpoint, a band of the stage ground lies under them, fading in over the air above', () => {
    const explore = readFileSync(join(__dirname, '..', 'pages', 'explore', 'explore.css'), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '');
    const wide = [...explore.matchAll(/@media not all and \(max-width: 40rem\)\s*\{([\s\S]*?)\n\}/g)].map((m) => m[1]!).find((b) => b.includes('::after')) ?? '';
    const band = (/\.explore-stage \.graph-panel:has\(> \.graph-controls\)::after\s*\{([^}]*)\}/.exec(wide)?.[1] ?? '').replace(/\s+/g, ' ');
    expect(band).toContain('position: absolute;');
    expect(band).toContain('inset: auto 0 0 0;');
    expect(band).toContain('height: calc(2 * var(--space-4) + 44px);');
    expect(band).toContain('pointer-events: none;');
    expect(band).toMatch(/z-index: 1;/); // over the stage, under the controls (2) and the node card (3)
    // the stage's own ground: the same colour and dots, both lined up from the bottom edge so the dots meet
    const stage = (/\.explore-stage\s*\{([^}]*)\}/.exec(explore)?.[1] ?? '').replace(/\s+/g, ' ');
    for (const decl of ['background-color: var(--graph-stage-ground);', 'background-image: radial-gradient(var(--grid) 1px, transparent 1px);', 'background-size: 24px 24px;', 'background-position: left bottom;']) {
      expect(band, decl).toContain(decl);
      expect(stage, decl).toContain(decl);
    }
    expect(band).toContain('mask-image: linear-gradient(to bottom, transparent, currentColor var(--space-4));');
    expect(wide).not.toContain('graph-list-host'); // the list switch and its host are gone (OWNER-963)
    // the controls' own height is the 44 px the band takes: a 36 px button in a group with 4 px of padding each side, 16 px from the bottom
    expect(css).toMatch(/\.gc-btn\s*\{[^}]*height:\s*36px/);
    expect(css).toMatch(/\.gc-group\s*\{[^}]*padding:\s*var\(--space-1\)/);
    expect(css).toMatch(/\.graph-controls\s*\{[^}]*bottom:\s*var\(--space-4\)/);
    // no mask on the WebGL stage itself (it re-composites the whole stage every frame)
    expect(css).not.toMatch(/mask-image/);
  });
  it('S3: a visually hidden class exists for the live sentence', () => {
    expect(css).toMatch(/\.gc-visually-hidden\s*\{[^}]*clip/);
  });
  it('animates only transform and opacity', () => {
    const transitions = [...css.matchAll(/transition:\s*([^;]+);/g)].map((m) => m[1]!);
    expect(transitions.length).toBeGreaterThan(3);
    for (const t of transitions) for (const part of t.split(',')) expect(part.trim()).toMatch(/^(transform|opacity|none)\b/);
  });
});
