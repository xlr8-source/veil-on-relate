// P1a: the graph on a phone. One breakpoint (PHONE_MQ), a card that docks under the stage instead of floating over it, the tools in a column,
// the size control as the bottom bar, a cover for a sheet the page lays over the stage. Desktop (above 40rem) must not change.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { h } from 'preact';
import { renderToString } from 'preact-render-to-string';
import type { NodeChip } from '../contracts/ui';
import { GraphControls } from './GraphControls';
import { GraphPanelView } from './GraphPanel';
import { NodeCard, followCard } from './NodeCard';
import { PHONE_MQ, usePhoneQuery, watchQuery } from './phone';
import type { GraphCounts, GraphView, Renderer } from './types';
import { createGraphView } from './view';
import { makeSyntheticGraph } from './testing/synthetic';
import { textOf } from '../pages/testkit';

const rawCss = readFileSync(join(__dirname, 'graph.css'), 'utf-8');
const css = rawCss.replace(/\/\*[\s\S]*?\*\//g, '');

/** The text between the braces of the first at-rule that starts with `head` (brace counted, so nested rules are fine). */
function atBlock(src: string, head: string): string {
  const start = src.indexOf(head);
  if (start < 0) return '';
  let depth = 0;
  for (let i = src.indexOf('{', start); i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}' && --depth === 0) return src.slice(src.indexOf('{', start) + 1, i);
  }
  return '';
}
const phoneCss = atBlock(css, '@media (max-width: 40rem)');
/** The declarations of every rule whose selector list is exactly `sel` (a rule that merely ends in it, `a .sel`, is not one), joined. */
function rule(block: string, sel: string): string {
  const esc = sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return [...block.matchAll(new RegExp(`(?:^|\\})\\s*${esc}\\s*\\{([^}]*)\\}`, 'g'))].map((m) => m[1]).join(' ');
}

const counts: GraphCounts = { loaded: { nodes: 9600, edges: 5842 }, shown: { nodes: 42, edges: 41 }, step: 'focus' };
const company: NodeChip = { id: 'c:ZZ000501', label: 'Company', text: 'Brindle Mill Foods Ltd', sub: '01234567', badge: null };
const person: NodeChip = { id: 'p:P501', label: 'Person', text: 'Jane D.', sub: 'British, UK', badge: null };

describe('P1a: one phone breakpoint, written once', () => {
  it('PHONE_MQ is the value graph.css uses for its phone block', () => {
    expect(PHONE_MQ).toBe('(max-width: 40rem)');
    expect(rawCss).toContain(`@media ${PHONE_MQ} {`);
  });

  it('watchQuery reports the change and stops listening on cleanup', () => {
    const listeners = new Set<(e: { matches: boolean }) => void>();
    const mq = {
      matches: false,
      addEventListener: (_t: string, f: (e: { matches: boolean }) => void) => listeners.add(f),
      removeEventListener: (_t: string, f: (e: { matches: boolean }) => void) => listeners.delete(f),
    };
    const seen: boolean[] = [];
    const stop = watchQuery(mq, (m) => seen.push(m));
    expect(listeners.size).toBe(1);
    for (const f of listeners) f({ matches: true });
    for (const f of listeners) f({ matches: false });
    expect(seen).toEqual([true, false]);
    stop();
    expect(listeners.size).toBe(0);
  });

  describe('usePhoneQuery', () => {
    afterEach(() => vi.unstubAllGlobals());
    const Probe = () => <p>{String(usePhoneQuery())}</p>;
    it('reads the query on the first render, and is false where there is no matchMedia (the server, the tests)', () => {
      const asked: string[] = [];
      vi.stubGlobal('matchMedia', (q: string) => { asked.push(q); return { matches: true, addEventListener() {}, removeEventListener() {} }; });
      expect(textOf(renderToString(<Probe />))).toBe('true');
      expect(asked).toEqual([PHONE_MQ]);
      vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
      expect(textOf(renderToString(<Probe />))).toBe('false');
      vi.unstubAllGlobals();
      expect(textOf(renderToString(<Probe />))).toBe('false');
    });
  });
});

describe('P1a: the camera knows about a cover', () => {
  function fakeRenderer(log: string[]): Renderer {
    return { show() {}, mark() {}, zoomTo() {}, zoomBy() {}, fit() {}, screenPos: () => null, destroy() {}, setCover(px) { log.push(`cover ${px}`); } };
  }
  it('GraphView.setCover is passed to the renderer, and one set before the renderer loaded reaches it when it does', async () => {
    const log: string[] = [];
    const view = createGraphView({ probe: () => true, loadRenderer: async () => () => fakeRenderer(log), reducedMotion: () => true });
    view.setCover(120); // before mount: kept
    view.mount({} as HTMLElement);
    await new Promise((r) => setTimeout(r, 0));
    expect(log).toEqual(['cover 120']);
    view.setCover(300);
    view.setCover(0);
    expect(log).toEqual(['cover 120', 'cover 300', 'cover 0']);
  });

  it('a renderer with no setCover (the list) is not an error', () => {
    const view = createGraphView({ probe: () => false });
    view.mount({ innerHTML: '', ownerDocument: undefined } as unknown as HTMLElement);
    expect(() => view.setCover(200)).not.toThrow();
  });

  it('a negative or non-finite cover counts as 0', async () => {
    const log: string[] = [];
    const view = createGraphView({ probe: () => true, loadRenderer: async () => () => fakeRenderer(log), reducedMotion: () => true });
    view.mount({} as HTMLElement);
    await new Promise((r) => setTimeout(r, 0));
    view.setCover(-5);
    view.setCover(Number.NaN);
    expect(log).toEqual(['cover 0', 'cover 0']);
  });
});

describe('P1a: the pinned card docks on a phone', () => {
  const html = (docked: boolean, node = company) => renderToString(<NodeCard node={node} variant="pinned" controllers={2} anchorOf={() => null} docked={docked} />);

  it('docked: the class node-card-docked, visible at once (no hidden-until-placed style), same name, text and Close button', () => {
    const d = html(true);
    expect(d).toContain('node-card-docked');
    expect(d).not.toMatch(/visibility:\s*hidden/);
    expect(d).toContain('aria-label="Details of Brindle Mill Foods Ltd"');
    expect(d).toMatch(/<button[^>]*aria-label="Close"/);
    const t = textOf(d);
    expect(t).toContain('Company');
    expect(t).toContain('Brindle Mill Foods Ltd');
    expect(t).toContain('Company number 01234567');
    expect(t).toContain('Controllers in this data 2');
  });

  it('not docked: exactly as before (floating, hidden until placed, no docked class)', () => {
    const f = html(false);
    expect(f).not.toContain('node-card-docked');
    expect(f).toMatch(/visibility:\s*hidden/);
    expect(renderToString(<NodeCard node={company} variant="pinned" controllers={2} anchorOf={() => null} />)).toBe(f);
  });

  it('a person docked shows the person line and nothing more', () => {
    const t = textOf(html(true, person));
    expect(t).toContain('Person');
    expect(t).not.toContain('Company number');
  });

  it('docked: no rAF loop, no transform written; floating: the loop runs and places the card', () => {
    const card = { style: {} as Record<string, string>, offsetWidth: 100, offsetHeight: 40, parentElement: null } as unknown as HTMLElement;
    const raf = vi.fn((_cb: FrameRequestCallback) => 7);
    const caf = vi.fn();
    const stop = followCard(() => card, () => ({ x: 10, y: 10 }), true, { raf, caf });
    expect(raf).not.toHaveBeenCalled();
    expect(card.style['transform']).toBeUndefined();
    expect(card.style['visibility']).toBeUndefined();
    stop();
    expect(caf).not.toHaveBeenCalled();

    const stage = { offsetLeft: 0, offsetTop: 0, clientWidth: 390, clientHeight: 300 };
    const floating = { style: {} as Record<string, string>, offsetWidth: 100, offsetHeight: 40, parentElement: { querySelector: () => stage } } as unknown as HTMLElement;
    const stop2 = followCard(() => floating, () => ({ x: 200, y: 100 }), false, { raf, caf });
    expect(raf).toHaveBeenCalledTimes(1);
    expect((floating.style as unknown as Record<string, string>)['transform']).toMatch(/^translate\(/);
    expect((floating.style as unknown as Record<string, string>)['visibility']).toBe('visible');
    stop2();
    expect(caf).toHaveBeenCalledWith(7);
  });
});

describe('P1a: the panel on a phone', () => {
  const view = { setSize() {}, zoomBy() {}, fit() {}, mode: 'webgl' } as unknown as GraphView;
  const base = {
    stageRef: undefined, panelRef: undefined, view, counts, reduced: true, notice: '', summary: 'Ownership graph: 42 of 9,600 shown, none highlighted',
    hoverNode: null, pinnedNode: company, controllers: 2, fromKeyboard: false, anchorOf: () => () => null, onClose() {}, onKeyDown() {},
  };
  const panel = (docked: boolean, over: Record<string, unknown> = {}) => renderToString(h(GraphPanelView, { ...base, docked, ...over } as never));
  const at = (html: string, needle: string) => html.indexOf(needle);

  it('DOM order: stage, card, controls', () => {
    const p = panel(true);
    const stage = at(p, 'data-testid="graph-stage"');
    const card = at(p, 'data-variant="pinned"');
    const controls = at(p, 'data-testid="graph-controls"');
    expect(stage).toBeGreaterThan(-1);
    expect(stage).toBeLessThan(card);
    expect(card).toBeLessThan(controls);
  });

  it('the docked card is a sibling of the stage, never inside it', () => {
    const p = panel(true);
    const stageOpen = p.slice(at(p, 'data-testid="graph-stage"'));
    // the stage is an empty element: its closing tag comes before the card
    expect(stageOpen.indexOf('</div>')).toBeLessThan(stageOpen.indexOf('data-variant="pinned"'));
    expect(p).toContain('node-card-docked');
  });

  it('on a desktop width the same panel has no docked card', () => {
    expect(panel(false)).not.toContain('node-card-docked');
  });

  it('no card pinned: no card, whatever the width', () => {
    expect(panel(true, { pinnedNode: null })).not.toContain('data-variant="pinned"');
  });
});

describe('P1a: graph.css phone block', () => {
  it('there is a phone block, and it is the 40rem one', () => {
    expect(phoneCss.length).toBeGreaterThan(200);
  });

  it('the docked card is in the flow: no position absolute or fixed on it, no transform; the strip takes the full width', () => {
    const docked = rule(phoneCss, '.node-card-docked');
    expect(docked).not.toBe('');
    expect(docked).not.toMatch(/position:\s*(absolute|fixed)/);
    expect(docked).toMatch(/width:\s*100%|align-self:\s*stretch/);
    expect(docked).toMatch(/visibility:\s*visible/);
    expect(phoneCss).not.toMatch(/\.node-card-docked\s*\{[^}]*position:\s*absolute/);
  });

  it('P1a-fix1: no rule that can reach the docked card moves it: every transform, translate, scale, rotate and offset on it is none or auto', () => {
    // every rule of the file (the phone block included, flattened) whose last compound is the card itself: .node-card, .node-card-pinned,
    // .node-card-docked and any mix of them, with or without a pseudo-class. A rule on a descendant (.node-card-docked .node-card-title) does not count.
    const onCard = /^(\.node-card(-pinned|-docked)?|\[data-variant="pinned"\])+(:[a-z-]+(\([^)]*\))?)*$/;
    const reaches: string[] = [];
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const hit = m[1]!.split(',').some((sel) => onCard.test(sel.trim().split(/[\s>+~]+/).pop() ?? ''));
      if (hit) reaches.push(m[2]!);
    }
    expect(reaches.length).toBeGreaterThanOrEqual(4); // .node-card, .node-card-pinned, its :focus rules, and .node-card-docked
    for (const decls of reaches) {
      for (const d of decls.matchAll(/(?:^|;)\s*(transform|translate|scale|rotate|inset-block-start|inset-inline-start)\s*:\s*([^;]+)/g)) {
        expect(`${d[1]}: ${d[2]!.trim()}`).toMatch(/^(transform|translate|scale|rotate): none$|^inset-\w+-\w+: auto$/);
      }
    }
    // and the rule that docks it says so
    expect(rule(phoneCss, '.node-card-docked')).toMatch(/transform:\s*none/);
  });

  it('every control is at least 44 px on a phone: zoom, fit, size segments, card close', () => {
    expect(rule(phoneCss, '.gc-btn')).toMatch(/width:\s*44px/);
    expect(rule(phoneCss, '.gc-btn')).toMatch(/height:\s*44px/);
    expect(rule(phoneCss, '.gc-seg')).toMatch(/height:\s*44px/);
    expect(rule(css, '.node-card-close')).toMatch(/min-width:\s*44px/);
    expect(rule(css, '.node-card-close')).toMatch(/min-height:\s*44px/);
  });

  it('the tools are a floating column on the right edge; the count chip floats top left; the size control stays in the flow as the bottom bar', () => {
    expect(rule(phoneCss, '.graph-controls')).toMatch(/display:\s*contents/);
    expect(rule(phoneCss, '.gc-group')).toMatch(/position:\s*absolute/);
    expect(rule(phoneCss, '.gc-group')).toMatch(/flex-direction:\s*column/);
    expect(rule(phoneCss, '.gc-group')).toMatch(/(inset-inline-end|right):/);
    expect(rule(phoneCss, '.gc-count')).toMatch(/position:\s*absolute/);
    expect(rule(phoneCss, '.gc-count')).toMatch(/max-width:/);
    const size = rule(phoneCss, '.gc-size');
    expect(size).not.toMatch(/position:\s*absolute/);
    // the panel is a column, so the bar keeps its own height (it spans the width as a block, between the side margins)
    expect(size).toMatch(/flex:\s*0 0 auto/);
  });

  it('the bottom bar clears the safe area and the opener the page docks at the right (--graph-dock-end)', () => {
    const size = rule(phoneCss, '.gc-size');
    expect(size).toContain('env(safe-area-inset-bottom)');
    expect(size).toContain('var(--graph-dock-end');
  });

  it('the panel is a column that fills the page: stage grows, card and bar take their own height', () => {
    expect(rule(phoneCss, '.graph-panel')).toMatch(/flex-direction:\s*column/);
    expect(rule(phoneCss, '.graph-stage')).toMatch(/flex:\s*1 1 auto/);
  });

  it('no raw colours or durations in what was added', () => {
    expect(phoneCss).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(phoneCss).not.toMatch(/cubic-bezier|rgba?\(/);
    expect(phoneCss).not.toMatch(/\d+m?s\b(?!\w)/);
  });
});

describe('P1a: desktop graph controls and cards', () => {
  const desktop = (src: string) => src.slice(0, src.indexOf('@media (max-width: 40rem)')).replace(/\s+/g, ' ').trim();
  it('phone-only changes preserve the reviewed desktop graph CSS', () => {
    // OWNER-973: removed the desktop link card rules from the reviewed stylesheet.
    expect(createHash('sha256').update(desktop(css)).digest('hex')).toBe('269174c4af27a569be0c7a6e4d21280a991036916d58b20d69a661707892f9a8');
  });
  it('the Key uses an opaque theme surface with a visible edge and shadow', () => {
    const d = desktop(css);
    const card = rule(d, '.gc-key-popover');
    expect(card).toMatch(/background:\s*var\(--p1\)/);
    expect(card).toMatch(/border:\s*1px solid var\(--edge\)/);
    expect(card).toMatch(/box-shadow:\s*var\(--elev-2\)/);
    expect(card).toMatch(/border-radius:\s*var\(--radius-panel\)/);
  });
  it('the floating cards and the controls above 40rem still float: card absolute, controls absolute bottom left', () => {
    expect(rule(css.slice(0, css.indexOf('@media (max-width: 40rem)')), '.node-card')).toMatch(/position:\s*absolute/);
    expect(rule(css.slice(0, css.indexOf('@media (max-width: 40rem)')), '.graph-controls')).toMatch(/position:\s*absolute/);
  });
  it('desktop markup of the pinned card is unchanged (no docked prop, no wrapper)', () => {
    const f = renderToString(<NodeCard node={company} variant="pinned" controllers={2} anchorOf={() => null} />);
    expect(f).toBe('<div class="node-card node-card-pinned" data-variant="pinned" role="group" aria-label="Details of Brindle Mill Foods Ltd" tabindex="-1" style="visibility:hidden;"><p class="node-card-kind">Company</p><p class="node-card-title">Brindle Mill Foods Ltd</p><p class="node-card-row"><span class="node-card-key">Company number</span> <span class="node-card-val">01234567</span></p><p class="node-card-row"><span class="node-card-key">Controllers in this data</span> <span class="node-card-val">2</span></p><button type="button" class="node-card-close" aria-label="Close"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"></path></svg></button></div>');
  });
});
