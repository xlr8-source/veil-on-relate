// The switch: two tabs that follow the APG tabs pattern with automatic activation (design G1b-modes §2).
import { h } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeElement, installDom } from '../../genui/testdom';
import { voiceViolations } from '../testkit';
import { L } from '../shared/layoutStrings';
import { ModeTabs } from './ModeTabs';
import type { ExploreMode } from './modes';

const ids = { ai: { tab: 'explore-tab-ai', panel: 'explore-panel-ai' }, relate: { tab: 'explore-tab-relate', panel: 'explore-panel-relate' } };
let undo: (() => void) | null = null;
let root: FakeElement | null = null;
let focused: FakeElement[] = [];
beforeEach(() => {
  undo = installDom();
  focused = [];
  (FakeElement.prototype as unknown as { focus(): void }).focus = function (this: FakeElement) { focused.push(this); };
});
afterEach(async () => {
  if (root) await act(async () => { (await import('preact')).render(null, root as unknown as Element); });
  root = null;
  delete (FakeElement.prototype as unknown as { focus?: unknown }).focus;
  undo?.();
});
async function mount(mode: ExploreMode | null, onChange = vi.fn()) {
  const { render } = await import('preact');
  root = new FakeElement('div', null);
  await act(async () => { render(h(ModeTabs, { mode, onChange, ids }), root as unknown as Element); });
  return { r: root, onChange };
}

describe('roles and names', () => {
  it('a tablist named "How to explore" with two tab buttons named Ask and Trace (code ids ai and relate)', async () => {
    const { r } = await mount('ai');
    const list = r.byAttr('role', 'tablist')[0]!;
    expect(list.getAttribute('aria-label')).toBe('How to explore');
    const tabs = r.byAttr('role', 'tab');
    expect(tabs.map((t) => t.localName)).toEqual(['button', 'button']);
    expect(tabs.map((t) => t.text)).toEqual(['Ask', 'Trace']);
    expect(tabs.map((t) => t.getAttribute('id'))).toEqual(['explore-tab-ai', 'explore-tab-relate']);
    expect(tabs.map((t) => t.getAttribute('aria-controls'))).toEqual(['explore-panel-ai', 'explore-panel-relate']);
    expect(tabs.every((t) => t.getAttribute('type') === 'button')).toBe(true);
  });
  it('the labels are the layout strings, with no "Relate only" at G1b, and pass the voice rules', () => {
    expect(L.explore.tabs.ai).toBe('Ask');
    expect(L.explore.tabs.relate).toBe('Trace');
    expect(L.explore.tabsLabel).toBe('How to explore');
    for (const s of [L.explore.tabs.ai, L.explore.tabs.relate, L.explore.tabsLabel]) { expect(voiceViolations(s)).toEqual([]); expect(s).not.toMatch(/relate only/i); }
  });
  // WOA-WORDING (owner #381, Orbit; WITHOUT-AI-DESIGN sec 4 option B rows 1-2): the phone opener and sheet use the tab words, and no
  // label of the switch, the opener or the sheet says With AI, Without AI, no AI or AI off.
  it('the phone opener and the sheet title read Ask and Trace, the opener\'s name says which one it opens', () => {
    expect(L.sheet.opener).toEqual({ ai: 'Ask', relate: 'Trace' });
    expect(L.sheet.title).toEqual({ ai: 'Ask', relate: 'Trace' });
    expect(L.sheet.openerLabel).toEqual({ ai: 'Open Ask', relate: 'Open Trace' });
    const all = [L.explore.tabs, L.sheet.opener, L.sheet.title, L.sheet.openerLabel].flatMap((o) => [o.ai, o.relate]);
    for (const s of all) { expect(voiceViolations(s)).toEqual([]); expect(s).not.toMatch(/\b(with\s+ai|without\s+ai|no\s+ai|ai\s+off)\b/i); }
  });
  it('aria-selected and roving tabindex follow the mode', async () => {
    for (const mode of ['ai', 'relate'] as const) {
      await act(async () => { if (root) (await import('preact')).render(null, root as unknown as Element); });
      const { r } = await mount(mode);
      const tabs = r.byAttr('role', 'tab');
      const sel = tabs.map((t) => t.getAttribute('aria-selected'));
      expect(sel).toEqual(mode === 'ai' ? ['true', 'false'] : ['false', 'true']);
      expect(tabs.map((t) => t.getAttribute('tabindex'))).toEqual(mode === 'ai' ? ['0', '-1'] : ['-1', '0']);
    }
  });
});

describe('activation', () => {
  it('a click asks for that tab, also the selected one (the page decides: a collapsed panel opens on any pick)', async () => {
    const { r, onChange } = await mount('ai');
    const [ai, relate] = r.byAttr('role', 'tab') as [FakeElement, FakeElement];
    await act(async () => { ai.click(); });
    expect(onChange).toHaveBeenLastCalledWith('ai');
    await act(async () => { relate.click(); });
    expect(onChange).toHaveBeenLastCalledWith('relate');
    expect(onChange).toHaveBeenCalledTimes(2);
  });
  it('ArrowRight and ArrowLeft move focus to the other tab and activate it (they wrap)', async () => {
    const { r, onChange } = await mount('ai');
    const [ai, relate] = r.byAttr('role', 'tab') as [FakeElement, FakeElement];
    let e = ai.key('ArrowRight');
    expect(e.defaultPrevented).toBe(true);
    expect(onChange).toHaveBeenLastCalledWith('relate');
    expect(focused.at(-1)).toBe(relate);
    ai.key('ArrowLeft');
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(onChange).toHaveBeenLastCalledWith('relate'); // from the first tab, left wraps to the last
    e = relate.key('ArrowRight');
    expect(onChange).toHaveBeenLastCalledWith('ai');
    expect(focused.at(-1)).toBe(ai);
  });
  it('Home goes to the first tab, End to the last', async () => {
    const { r, onChange } = await mount('relate');
    const [ai, relate] = r.byAttr('role', 'tab') as [FakeElement, FakeElement];
    relate.key('Home');
    expect(onChange).toHaveBeenLastCalledWith('ai');
    expect(focused.at(-1)).toBe(ai);
    ai.key('End');
    expect(onChange).toHaveBeenLastCalledWith('relate');
    expect(focused.at(-1)).toBe(relate);
  });
  it('Tab and other keys are left alone (Tab leaves the tablist)', async () => {
    const { r, onChange } = await mount('ai');
    const ai = r.byAttr('role', 'tab')[0]!;
    for (const k of ['Tab', 'Enter', ' ', 'a', 'ArrowDown']) expect(ai.key(k).defaultPrevented, k).toBe(false);
    expect(onChange).not.toHaveBeenCalled();
  });
});

// FX0-T3: while a handed-over question is still routing, the page has no mode yet; the tabs show none selected and stay reachable by keyboard.
describe('no mode yet (mode null)', () => {
  it('no tab is selected; the first tab keeps tabindex 0 so Tab still reaches the list', async () => {
    const { r } = await mount(null);
    const tabs = r.byAttr('role', 'tab');
    expect(tabs.map((t) => t.getAttribute('aria-selected'))).toEqual(['false', 'false']);
    expect(tabs.map((t) => t.getAttribute('tabindex'))).toEqual(['0', '-1']);
  });
  it('the keys still move and ask for a mode; a click asks for its tab', async () => {
    const { r, onChange } = await mount(null);
    const [ai, relate] = r.byAttr('role', 'tab');
    await act(async () => { ai!.fire('keydown', { key: 'ArrowRight' }); });
    expect(onChange).toHaveBeenLastCalledWith('relate');
    expect(focused.at(-1)).toBe(relate);
    await act(async () => { relate!.click(); });
    expect(onChange).toHaveBeenLastCalledWith('relate');
  });
});
