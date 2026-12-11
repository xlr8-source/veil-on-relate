// OWNER-1019 B: a copy button beside the company name in Insights > Ranked list > Selected company. It puts the exact name on the clipboard, so the owner can paste it into Trace.
// What this proves (the paste into Trace is the browser spec, e2e/copy-name-1019.spec.mjs; Enter and Space on a focused button are the browser's own, proved there too):
//  - the pane's title row holds one focusable <button type="button"> with the aria-label and the tooltip text "Copy name", drawn with the page's icon set;
//  - a press writes the name exactly as the row holds it (spaces, accents and an ampersand kept), and the button says "Copied" (tooltip, label for screen readers, a status line) and then says "Copy name" again;
//  - another company in the pane gives a fresh button (no "Copied" carried over) that copies that company's name;
//  - with no clipboard, or one that refuses, the button never says "Copied": it says the copy was unavailable.
import { h } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import uiText from '../../../../contracts/ui_text.json';
import { type FakeElement, installDom, mount, tick } from '../../genui/testdom';
import { SENTINEL_MODEL } from '../../insights/testing/fakeModel';
import type { QueueRow } from '../../insights/model';

vi.mock('./CompanyGraph', () => ({ CompanyGraph: () => h('div', { 'data-cg': '' }) }));
const { CompanyPane } = await import('./CompanyPane');

const W = uiText.insights;
const NAME = 'Sentinel  One & Söhne Ltd';
const ROW: QueueRow = { rank: 1, id: 'c:S1', name: NAME, flags: ['loop'] as never };
const OTHER: QueueRow = { rank: 2, id: 'c:S2', name: 'Sentinel Two Ltd', flags: ['chain'] as never };

let undo: () => void;
const written: string[] = [];
const clipboard = { writeText: vi.fn(async (t: string) => { written.push(t); }) };
beforeEach(() => { written.length = 0; clipboard.writeText.mockClear(); undo = installDom({ clipboard }); });
afterEach(() => { undo(); vi.useRealTimers(); });

const pane = (row: QueueRow | null) => h(CompanyPane, { model: SENTINEL_MODEL, row, graph: null });
const button = (root: FakeElement): FakeElement => root.byAttr('data-copy-name')[0]!;
async function press(btn: FakeElement): Promise<void> { await act(async () => { btn.click(); await tick(1); }); }

describe('the copy button in the selected-company pane', () => {
  it('is one focusable button with the aria-label and tooltip "Copy name", beside the name, drawn with the page icon set', async () => {
    const root = await mount(pane(ROW));
    const btns = root.byAttr('data-copy-name');
    expect(btns.length).toBe(1);
    const btn = btns[0]!;
    expect(btn.localName).toBe('button');
    expect(btn.getAttribute('type')).toBe('button');
    expect(btn.getAttribute('aria-label')).toBe('Copy name');
    expect(btn.getAttribute('data-tip')).toBe('Copy name');
    expect(W.pane.copy).toBe('Copy name');
    expect(btn.getAttribute('tabindex')).toBeNull();
    expect(btn.getAttribute('disabled')).toBeNull();
    // a native button is what makes Enter and Space press it: nothing on it takes those keys away
    expect(btn.listeners.get('keydown') ?? []).toEqual([]);
    expect(btn.listeners.get('keyup') ?? []).toEqual([]);
    const svg = btn.byTag('svg')[0]!;
    expect(svg.className).toContain('ins-ico');
    expect(svg.getAttribute('aria-hidden')).toBe('true');
    // the title and the button share one row, the title first
    const row = btn.parentNode as FakeElement;
    expect(row.byTag('h3').length).toBe(1);
    expect(row.byTag('h3')[0]!.textContent).toBe(NAME);
    expect(row.childNodes.indexOf(row.byTag('h3')[0]!)).toBeLessThan(row.childNodes.indexOf(btn));
  });

  it('a press writes the exact name, then says Copied, then goes back to Copy name', async () => {
    const root = await mount(pane(ROW));
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });   // after the mount: the mount's own waits are real
    const status = (): string => root.byAttr('role', 'status').map((e) => e.text).join('');
    expect(status()).toBe('');
    await act(async () => { button(root).click(); await Promise.resolve(); await Promise.resolve(); });
    expect(written).toEqual([NAME]);
    expect(written[0]).toBe('Sentinel  One & Söhne Ltd');   // nothing trimmed, nothing collapsed
    expect(button(root).getAttribute('data-tip')).toBe(W.pane.copied);
    expect(button(root).getAttribute('data-copied')).toBe('');
    expect(status()).toBe('Copied');
    expect(W.pane.copied).toBe('Copied');
    expect(button(root).getAttribute('aria-label')).toBe('Copy name');   // the button's name does not change under a screen reader that is on it; the status line says it
    await act(async () => { vi.advanceTimersByTime(3000); });
    expect(button(root).getAttribute('data-tip')).toBe('Copy name');
    expect(button(root).getAttribute('data-copied')).toBeNull();
    expect(status()).toBe('');
  });

  it('another company in the pane has a fresh button that copies its own name', async () => {
    const root = await mount(pane(ROW));
    await press(button(root));
    expect(button(root).getAttribute('data-copied')).toBe('');
    await act(async () => { const { render } = await import('preact'); render(pane(OTHER), root as unknown as Element); await tick(1); });
    expect(root.byTag('h3')[0]!.text).toBe('Sentinel Two Ltd');
    expect(button(root).getAttribute('data-copied')).toBeNull();
    expect(button(root).getAttribute('data-tip')).toBe('Copy name');
    await press(button(root));
    expect(written).toEqual([NAME, 'Sentinel Two Ltd']);
  });

  it('with a clipboard that refuses, it never says Copied', async () => {
    clipboard.writeText.mockImplementationOnce(async () => { throw new Error('denied'); });
    const root = await mount(pane(ROW));
    await press(button(root));
    expect(button(root).getAttribute('data-copied')).toBeNull();
    expect(button(root).getAttribute('data-tip')).toBe(W.pane.copyFailed);
    expect(root.byAttr('role', 'status').map((e) => e.text).join('')).toBe(W.pane.copyFailed);
    expect(root.text).not.toContain('Copied');
  });

  it('with no clipboard at all, it never says Copied', async () => {
    undo(); undo = installDom({ clipboard: null });
    const root = await mount(pane(ROW));
    await press(button(root));
    expect(button(root).getAttribute('data-copied')).toBeNull();
    expect(button(root).getAttribute('data-tip')).toBe(W.pane.copyFailed);
    expect(root.text).not.toContain('Copied');
  });

  it('the pane with no company has no copy button', async () => {
    const root = await mount(pane(null));
    expect(root.byAttr('data-copy-name').length).toBe(0);
  });
});
