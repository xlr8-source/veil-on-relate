// D-58 (owner #630, review of the AI pane): the decorative nodes belong INSIDE the panels, never on the page ground round them.
//  1. Nothing is drawn behind or beside the panel: the three page-ground fields (explore-left, -gap, -right) stood in the gutters and read as
//     leftovers behind the chat panel, so they are gone, with their rules and their surface lines.
//  2. The chat panel carries its own faint field again, as the older versions did: the two layers (chat-top, chat-bottom) lie in the body
//     between the two opaque bands, under the thread. They stay subtle by the tokens the decoration already uses (the hero's node colour, the
//     thin --deco-link line, half strength): no kind colour, no bold fill, no label, nothing that reads as data.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { h } from 'preact';
import { useEffect } from 'preact/hooks';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BackendContext } from '../../app/context';
import { createFixtureBackend } from '../../backend/fixture';
import { MODES, parseRules, token } from '../../chat/cssTokens';
import { DECO_LEVELS, buildDeco } from '../../deco-nodes/deco';
import { DECO_SURFACES } from '../../deco-nodes/surfaces';
import { FakeElement, graphDouble, installDom } from '../../genui/testdom';
import { WEB } from '../../testing/contracts';

vi.mock('../../graph/GraphPanel', () => ({
  GraphPanel: (p: { onView?: (v: unknown) => void }) => {
    useEffect(() => { p.onView?.(graphDouble()); }, []);
    return h('div', { 'data-testid': 'graph-panel' });
  },
}));

const { Explore } = await import('./Explore');

const read = (f: string): string => readFileSync(join(WEB, f), 'utf-8');
const bare = (f: string): string => read(f).replace(/\/\*[\s\S]*?\*\//g, '');

let undo: (() => void) | null = null;
let root: FakeElement | null = null;
beforeEach(() => {
  vi.useFakeTimers();
  undo = installDom();
  (FakeElement.prototype as unknown as { focus(): void }).focus = function () {};
  Object.assign(globalThis.window, {
    history: { replaceState: () => {}, pushState: () => {} },
    location: { hash: '#/explore?mode=ai' },
    addEventListener: () => {},
    removeEventListener: () => {},
  });
});
afterEach(async () => {
  if (root) await act(async () => { (await import('preact')).render(null, root as unknown as Element); });
  root = null;
  delete (FakeElement.prototype as unknown as { focus?: unknown }).focus;
  vi.useRealTimers();
  undo?.();
});

async function page(): Promise<FakeElement> {
  const { render } = await import('preact');
  root = new FakeElement('div', null);
  await act(async () => {
    render(h(BackendContext.Provider, { value: createFixtureBackend() }, h(Explore, { speech: null })), root as unknown as Element);
    await vi.advanceTimersByTimeAsync(5);
  });
  await act(async () => { await vi.advanceTimersByTimeAsync(50); });
  return root;
}
const layers = (el: FakeElement): FakeElement[] => el.byClass('deco-nodes');
const inside = (el: FakeElement, ancestor: FakeElement): boolean => {
  for (let n = el.parentNode; n; n = (n as FakeElement).parentNode) if (n === ancestor) return true;
  return false;
};

describe('D-58 item 1: no decorative node behind or round the panel', () => {
  it('the drawn page has no decorative layer on the page ground: every layer lies inside a panel, none is a child of the page', async () => {
    const top = await page();
    const main = top.byClass('explore')[0]!;
    expect(layers(main).length).toBeGreaterThan(0); // the page does draw layers (the panels'), so the check below is not vacuous
    expect(main.childNodes.filter((n): n is FakeElement => n instanceof FakeElement && n.className.split(/\s+/).includes('deco-nodes'))).toEqual([]);
    const panels = [top.byAttr('id', 'explore-panel-ai')[0]!, top.byAttr('id', 'explore-panel-relate')[0]!];
    for (const l of layers(main)) expect(panels.some((p) => inside(l, p)), `${l.getAttribute('data-deco')} lies in a panel`).toBe(true);
    expect(layers(main).map((l) => l.getAttribute('data-deco')).filter((d) => /^explore-/.test(d ?? ''))).toEqual([]);
  });
  // no CSS rule styles a page-ground layer: chatFieldStrength.test.ts pins that across every Explore stylesheet
  it('no page field is drawn from the source or listed as a surface', () => {
    expect(read('src/pages/explore/Explore.tsx')).not.toMatch(/surface="explore-/);
    expect(Object.keys(DECO_SURFACES).filter((k) => k.startsWith('explore-'))).toEqual([]);
  });
});

describe('D-58 item 2: faint nodes inside the chat panel', () => {
  it('the chat body holds the two fields, the top one then the bottom one, before the thread and under the same stacking context as the panel', async () => {
    const top = await page();
    const ai = top.byAttr('id', 'explore-panel-ai')[0]!;
    const body = ai.byClass('chat-body')[0]!;
    const kids = body.childNodes.filter((n): n is FakeElement => n instanceof FakeElement);
    expect(kids.map((k) => k.getAttribute('data-deco') ?? k.className)).toEqual(['chat-top', 'chat-bottom', 'chat-thread']);
    for (const k of kids.slice(0, 2)) {
      expect(k.className.split(/\s+/)).toContain('deco-nodes');
      expect(k.getAttribute('aria-hidden')).toBe('true');
    }
    expect(layers(ai)).toHaveLength(2);
  });
  it('the Trace panel is the ownership report and draws no field of its own (its question form, which drew relate-bottom, is gone); the chat keeps its two', async () => {
    const top = await page();
    const relate = top.byAttr('id', 'explore-panel-relate')[0]!;
    expect(layers(relate)).toHaveLength(0);
    expect(Object.keys(DECO_SURFACES)).not.toContain('relate-bottom');
    const seeds = ['chat-top', 'chat-bottom'].map((k) => DECO_SURFACES[k as 'chat-top'].seed);
    expect(new Set(seeds).size).toBe(2);
  });

  const css = parseRules(read('src/deco-nodes/deco-nodes.css'));
  const chat = parseRules(read('src/chat/chat.css'));
  const tokens = bare('src/theme/tokens.css');

  it('half strength by one rule, and the two fields are faint grey: the strongest node of either is under a third of the node colour once halved', () => {
    // the one rule is the shared layer's (deco-nodes.css, HOME-DECO-FAINT); chat.css has none of its own
    expect(css.filter((r) => r.selector === '.deco-nodes' && r.at === null).map((r) => r.decls.get('opacity'))).toEqual(['.5']);
    expect(chat.filter((r) => /deco-nodes/.test(r.selector) && r.decls.has('opacity'))).toEqual([]);
    for (const id of ['chat-top', 'chat-bottom'] as const) {
      const f = buildDeco(DECO_SURFACES[id]);
      expect(f.n, id).toBeGreaterThan(20); // there is a field to see
      expect((Math.max(...f.alpha) / DECO_LEVELS) * 0.5, id).toBeLessThan(1 / 3);
    }
  });
  it('the nodes are the hero\'s grey (--node) and the lines the thin deco line (--deco-link at --deco-link-width): no kind colour, no literal colour, no weight', () => {
    const dn = css.filter((r) => /\.dn-/.test(r.selector));
    const decls = dn.flatMap((r) => [...r.decls.entries()]);
    expect(dn.find((r) => r.selector === '.dn-node')!.decls.get('fill')).toBe('var(--node)');
    expect(decls.map(([k]) => k)).not.toContain('font-weight');
    expect(decls.map(([, v]) => v).join(' ')).not.toMatch(/--node-company|--node-holding|#[0-9a-f]{3,8}\b|rgb\(|hsl\(/i);
    for (const [k, v] of decls) if (k === 'stroke-width') expect(['var(--link-width)', 'var(--deco-link-width)'], v).toContain(v);
    // on every page (HOME-DECO-FAINT), not only on Explore's
    expect(css.find((r) => r.selector === '.dn-edge')!.decls.get('stroke')).toBe('var(--deco-link)');
    expect(css.find((r) => r.selector === '.dn-edge')!.decls.get('stroke-width')).toBe('var(--deco-link-width)');
    expect(css.find((r) => r.selector === '.deco-nodes')!.decls.get('pointer-events')).toBe('none');
  });
  it('the thin line is thin in every theme, and the field draws no text: nothing reads as data', () => {
    for (const m of MODES) expect(parseFloat(token(m, '--deco-link-width')), m).toBeLessThanOrEqual(1.5);
    expect(tokens).toMatch(/--deco-link-width:\s*1\.1px/);
    const f = buildDeco(DECO_SURFACES['chat-top']);
    expect(f.n).toBeGreaterThan(0);
    expect(read('src/deco-nodes/deco.ts')).not.toMatch(/<text|<title|aria-label|font-/);
  });
});
