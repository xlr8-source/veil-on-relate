// OWNER-963 (owner #963), item 1: the Trace "Open question form" is gone, entirely. Trace is the ownership report and nothing else: no button to open a form, no form in the
// panel, no address or prop that opens one, and none of its code is left. A company question handed over from the Landing now opens the report on that company (it used to
// fill and run the form). A case saved while the form existed still opens, as the report: it never turns into a notice.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { h } from 'preact';
import { useEffect } from 'preact/hooks';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BackendContext } from '../../app/context';
import { createFixtureBackend } from '../../backend/fixture';
import { FakeElement, graphDouble, installDom } from '../../genui/testdom';
import { caseBridge } from '../../savecase/bridge';
import { WEB } from '../../testing/contracts';

vi.mock('../../graph/GraphPanel', () => ({
  GraphPanel: (p: { onView?: (v: unknown) => void }) => {
    useEffect(() => { p.onView?.(graphDouble()); }, []);
    return h('div', { 'data-testid': 'graph-panel' });
  },
}));
const { Explore } = await import('./Explore');

let undo: (() => void) | null = null;
let root: FakeElement | null = null;
beforeEach(() => {
  vi.useFakeTimers();
  undo = installDom();
  caseBridge.reset();
  (FakeElement.prototype as unknown as { focus(): void }).focus = function () {};
  Object.assign(globalThis.window, { history: { replaceState() {}, pushState() {} }, location: { hash: '#/explore' }, addEventListener() {}, removeEventListener() {} });
});
afterEach(async () => {
  if (root) await act(async () => { (await import('preact')).render(null, root as unknown as Element); });
  root = null;
  delete (FakeElement.prototype as unknown as { focus?: unknown }).focus;
  vi.useRealTimers();
  undo?.();
});
async function mount(props: Record<string, unknown>): Promise<FakeElement> {
  const { render } = await import('preact');
  root = new FakeElement('div', null);
  await act(async () => {
    render(h(BackendContext.Provider, { value: createFixtureBackend() }, h(Explore, { speech: null, ...props })), root as unknown as Element);
    await vi.advanceTimersByTimeAsync(20);
  });
  await act(async () => { await vi.advanceTimersByTimeAsync(700); });
  return root;
}
const reports = (r: FakeElement) => r.byAttr('data-report');
const WORDS = /Open question form|Open ownership report|question form/i;

describe('Trace is the ownership report and nothing else', () => {
  it('no switch button, no form, no question picker: the report fills Trace', async () => {
    const r = await mount({ mode: 'relate' });
    expect(reports(r)).toHaveLength(1);
    expect(r.byClass('report-switch')).toHaveLength(0);
    expect(r.byAttr('role', 'radiogroup')).toHaveLength(0);
    expect(r.byAttr('data-rp')).toHaveLength(0);
    expect(r.text).not.toMatch(WORDS);
  });

  it('what used to open the form opens nothing: the old templateForm prop and a handed question both leave Trace on the report', async () => {
    const r = await mount({ mode: 'relate', templateForm: true });
    expect(reports(r)).toHaveLength(1);
    expect(r.byAttr('role', 'radiogroup')).toHaveLength(0);
    expect(r.byClass('report-switch')).toHaveLength(0);
  });

  it('a company question handed over from the Landing opens Trace on that company\'s report: no form is filled or run, and the report has no Back step to go back to', async () => {
    const r = await mount({ ask: 'Who controls Hollow Oak Group Ltd?' });
    expect(r.byAttr('data-route', 'explore')[0]!.getAttribute('data-mode')).toBe('relate');
    expect(reports(r)).toHaveLength(1);
    expect(reports(r)[0]!.getAttribute('data-subject')).toBe('c:ZZ000502');
    expect(r.byAttr('role', 'radiogroup')).toHaveLength(0);
    expect(r.byAttr('data-report-back')[0]!.getAttribute('aria-disabled')).toBe('true');
  });

  it('a case saved with the form (its old `f` part) still opens: Trace on the report, with its view, and no notice that it was bad or stale', async () => {
    const r = await mount({ mode: 'relate' });
    await act(async () => { caseBridge.request({ v: 1, d: 'demo', f: { q: 'owners', a: 'c:ZZ000501', n: 8, r: 1 }, w: { s: '1k' } }); await vi.advanceTimersByTimeAsync(50); });
    expect(reports(r)).toHaveLength(1);
    expect(r.byAttr('role', 'radiogroup')).toHaveLength(0);
    expect(caseBridge.notice()).toBeNull();
  });
});

describe('no code of the form is left', () => {
  const gone = [
    'relate/RelatePanel.tsx', 'relate/SentenceForm.tsx', 'relate/QuestionPicker.tsx', 'relate/CompanyField.tsx', 'relate/ResultsPanel.tsx', 'relate/TraceSteps.tsx',
    'relate/relate.css', 'relate/cypherBreaks.ts', 'relate/preview.ts', 'relate/suggest.ts', 'savecase/useFormCase.ts',
  ];
  it.each(gone)('src/%s is deleted', (file) => {
    expect(existsSync(join(WEB, 'src', file))).toBe(false);
  });
});
