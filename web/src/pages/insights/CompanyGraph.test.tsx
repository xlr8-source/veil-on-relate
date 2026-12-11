// Slice C1 of Insights v2: the selected company's mini graph (INSIGHTS-V2-BUILD-DESIGN sec 4.1 and 7.1 C). The graph view is replaced by a recorder (what the pane
// sends to it is what is asserted); the real view runs only in the list-mode test. All rows are sentinels of the REAL columns of the two reads (fakeModel.ts).
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { h } from 'preact';
import { act } from 'preact/test-utils';
import { renderToString } from 'preact-render-to-string';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import uiText from '../../../../contracts/ui_text.json';
import type { GraphData } from '../../backend/types';
import type { Sync } from '../../contracts/ui';
import { HELPER_TEXTS } from '../../core/relate/exec';
import { FakeElement, installDom, tick } from '../../genui/testdom';
import { CONTROLS_AIR, TOP_PAD, fitPads, fitRatio } from '../../graph/camera';
import type { GraphView } from '../../graph/types';
import type { ViewOptions } from '../../graph/view';
import { graphEdge, graphNode } from '../../graph/chips.mjs';
import type { CompanyGraph as CompanyGraphData } from '../../insights/companyGraph';
import type { Read } from '../../insights/model';
import { SENTINEL_ROWS } from '../../insights/testing/fakeModel';
import { WEB } from '../../testing/contracts';
import { voiceViolations } from '../testkit';

// ---- a recording stand-in for the graph view -------------------------------------------------------------------------------------------------------------------
interface Fake extends GraphView {
  opts: ViewOptions;
  log: { op: string; arg?: unknown }[];
  destroyed: boolean;
  mountedOn: unknown;
  setMode(m: GraphView['mode']): void;
}
const held = vi.hoisted(() => ({ views: [] as unknown[], mode: 'webgl' as 'webgl' | 'list', real: false, realOpts: {} as Record<string, unknown> }));

vi.mock('../../graph/view', async (orig) => {
  const real = await orig<typeof import('../../graph/view')>();
  return {
    ...real,
    createGraphView: (opts: ViewOptions) => {
      if (held.real) return real.createGraphView({ ...opts, ...held.realOpts });
      let mode: GraphView['mode'] = held.mode;
      const v: Fake = {
        opts, log: [], destroyed: false, mountedOn: null,
        get mode() { return mode; },
        setMode(m) { mode = m; },
        get ready() { return Promise.resolve(); },
        mount(el) { v.mountedOn = el; v.log.push({ op: 'mount' }); },
        setData(d) { v.log.push({ op: 'setData', arg: d }); },
        apply(s) { v.log.push({ op: 'apply', arg: s }); },
        zoomTo() {}, screenPos: () => null,
        destroy() { v.destroyed = true; v.log.push({ op: 'destroy' }); },
        setSize() {}, getSize: () => 'all',
        counts: () => ({ loaded: { nodes: 0, edges: 0 }, shown: { nodes: 0, edges: 0 }, step: 'all' }),
        zoomBy(f) { v.log.push({ op: 'zoomBy', arg: f }); },
        fit() { v.log.push({ op: 'fit' }); },
        setCover() {}, setSource() {},
      };
      held.views.push(v);
      return v;
    },
  };
});

const { CompanyGraph, STAGE_LIFT, loadNamedRenderer, namedAtFit } = await import('./CompanyGraph');
const { createGraphView } = await vi.importActual<typeof import('../../graph/view')>('../../graph/view');

// ---- sentinel graphs, shaped the way lane A shapes the two reads ---------------------------------------------------------------------------------------------------
const WORDS = uiText.bands;
function shaped(company: string, people: string[], opts: { more?: boolean } = {}): CompanyGraphData {
  const nodes = [graphNode('Company', { id: company, name: `Co ${company}`, number: null }), ...people.map((p) => graphNode('Person', { id: `p:${p}`, display: `Display ${p}` }))];
  const edges = people.map((p, i) => graphEdge('CONTROLS', { id: `r:${company.slice(2)}${i}`, src: `p:${p}`, dst: company, bands: ['shares_75_100'] }, WORDS));
  return { data: { nodes, edges, layout: {} } as GraphData, focus: company, more: opts.more ?? false };
}
const okRead = (g: CompanyGraphData, over: Partial<Read<CompanyGraphData>> = {}): Read<CompanyGraphData> =>
  ({ status: 'ok', data: g, ranBy: 'relate_tab', ms: 12, rows: g.data.edges.length, error: null, text: HELPER_TEXTS.insight_company_up, query: 'insight_company_up', ...over });
const noData = (status: Read<CompanyGraphData>['status'], error: Read<CompanyGraphData>['error'] = null): Read<CompanyGraphData> =>
  ({ status, data: null, ranBy: null, ms: null, rows: null, error, text: HELPER_TEXTS.insight_company_up, query: 'insight_company_up' });

const A = shaped('c:S1', ['S5']);
const B = shaped('c:S2', ['S6', 'S7']);
const states = uiText.insights.states;
const pane = uiText.insights.pane;

// ---- rendering helpers -------------------------------------------------------------------------------------------------------------------------------------------
let undo: (() => void) | null = null;
let root: FakeElement | null = null;
beforeEach(() => { undo = installDom(); vi.stubGlobal('cancelAnimationFrame', (id: number) => clearTimeout(id)); held.views.length = 0; held.mode = 'webgl'; held.real = false; });
afterEach(async () => {
  if (root) await act(async () => { (await import('preact')).render(null, root as unknown as Element); });
  root = null;
  undo?.();
  vi.unstubAllGlobals();
  vi.resetModules();
});
const views = () => held.views as Fake[];
const setDatas = (v: Fake) => v.log.filter((c) => c.op === 'setData').map((c) => c.arg as GraphData);
const applies = (v: Fake) => v.log.filter((c) => c.op === 'apply').map((c) => c.arg as Sync);
async function show(props: Record<string, unknown>): Promise<FakeElement> {
  const { render } = await import('preact');
  root ??= new FakeElement('div', null);
  await act(() => { render(h(CompanyGraph as never, props), root as unknown as Element); });
  await tick(1);
  return root;
}

describe('the S0 stub contract still holds', () => {
  it('no read yet: nothing is rendered and no view is made', async () => {
    expect(renderToString(h(CompanyGraph, { selected: null, graph: null }))).toBe('');
    const r = await show({ selected: null, graph: null });
    expect(r.text).toBe('');
    expect(views()).toHaveLength(0);
  });
});

describe('the data the view is given', () => {
  it('one view, initialSize all, mounted on the stage; its data is exactly the shaped rows; the company is the focus', async () => {
    const r = await show({ selected: A.focus, graph: okRead(A) });
    expect(views()).toHaveLength(1);
    const v = views()[0]!;
    expect(v.opts.initialSize).toBe('all');
    expect(v.mountedOn).toBe(r.byAttr('data-testid', 'company-graph-stage')[0]);
    expect(setDatas(v)).toEqual([A.data]);
    expect(setDatas(v)[0]).toBe(A.data); // the same object, not a copy that could drift
    expect(applies(v).at(-1)).toEqual({ highlight: { nodes: [], edges: [] }, glow: [], focus: 'c:S1' });
    // setData always comes before apply for the same selection, and the marked picture is fitted whole (G5)
    expect(v.log.map((c) => c.op).filter((o) => o !== 'mount')).toEqual(['setData', 'apply', 'fit']);
  });

  it('a new selection reuses the view (no remount, one WebGL context): new data, then the new focus', async () => {
    await show({ selected: A.focus, graph: okRead(A) });
    await show({ selected: B.focus, graph: okRead(B) });
    expect(views()).toHaveLength(1);
    const v = views()[0]!;
    expect(v.destroyed).toBe(false);
    expect(setDatas(v)).toEqual([A.data, B.data]);
    expect(applies(v).map((s) => s.focus)).toEqual(['c:S1', 'c:S2']);
  });

  it('unmounting destroys the view', async () => {
    await show({ selected: A.focus, graph: okRead(A) });
    const { render } = await import('preact');
    await act(() => { render(null, root as unknown as Element); });
    expect(views()[0]!.destroyed).toBe(true);
  });
});

describe('focus and loops', () => {
  it('a company on a loop: the loop path is highlighted, the company is the asked focus, nothing glows', async () => {
    const loop = { nodes: ['c:S1', 'c:S2', 'c:S1'], edges: ['r:S12', 'r:S21'] };
    await show({ selected: A.focus, graph: okRead(A), loop });
    expect(applies(views()[0]!).at(-1)).toEqual({ highlight: { nodes: loop.nodes, edges: loop.edges }, glow: [], focus: 'c:S1' });
  });

  it('a loop that arrives or goes later re-marks the same picture without setting the data again', async () => {
    const loop = { nodes: ['c:S1', 'c:S2', 'c:S1'], edges: ['r:S12', 'r:S21'] };
    await show({ selected: A.focus, graph: okRead(A), loop: null });
    await show({ selected: A.focus, graph: okRead(A), loop });
    await show({ selected: A.focus, graph: okRead(A), loop: null });
    const v = views()[0]!;
    expect(setDatas(v)).toHaveLength(1);
    expect(applies(v).map((s) => s.highlight.nodes.length)).toEqual([0, 3, 0]);
  });

  it('each mark is followed by a fit of the whole picture, so a switch lands on the whole group with its names (owner #888 G5)', async () => {
    const loop = { nodes: ['c:S2', 'p:S6', 'c:S2'], edges: ['r:S20', 'r:S21'] };
    await show({ selected: A.focus, graph: okRead(A) });
    await show({ selected: B.focus, graph: okRead(B), loop: null });
    await show({ selected: B.focus, graph: okRead(B), loop });
    const ops = views()[0]!.log.map((c) => c.op).filter((o) => o !== 'mount');
    expect(ops).toEqual(['setData', 'apply', 'fit', 'setData', 'apply', 'fit', 'apply', 'fit']);
  });
});

describe('a late answer for an older selection is dropped', () => {
  it('an answer for a company that is no longer selected is not drawn, and the pane does not claim it ran', async () => {
    const r = await show({ graph: okRead(B), selected: 'c:S2' });
    expect(setDatas(views()[0]!)).toEqual([B.data]);
    // the user moved on to c:S1; the pane still holds B (the late one) until A arrives
    await show({ graph: okRead(B), selected: 'c:S1' });
    expect(setDatas(views()[0]!)).toEqual([B.data]); // no new setData, nothing for B drawn as c:S1
    expect(r.text).toContain(states.not_run);
    expect(r.byAttr('data-testid', 'company-graph-stage')[0]!.getAttribute('data-hidden')).toBe('');
    // A arrives for c:S1 and is drawn
    await show({ graph: okRead(A), selected: 'c:S1' });
    expect(setDatas(views()[0]!)).toEqual([B.data, A.data]);
    // B's late answer comes after A: dropped
    await show({ graph: okRead(B), selected: 'c:S1' });
    expect(setDatas(views()[0]!)).toEqual([B.data, A.data]);
    expect(applies(views()[0]!).at(-1)!.focus).toBe('c:S1');
  });

  it('`selected` is required: a pane handed no `selected` cannot switch the guard off, it draws nothing', async () => {
    // @ts-expect-error `selected` is required (string | null); a mount that forgets it fails to type-check, and at run time it draws nothing (F1 of REVIEW-INSIGHTS-C1)
    const props: Parameters<typeof CompanyGraph>[0] = { graph: okRead(A) };
    const r = await show(props as unknown as Record<string, unknown>);
    expect(setDatas(views()[0]!)).toEqual([]);
    expect(r.byAttr('data-testid', 'company-graph-stage')[0]!.getAttribute('data-hidden')).toBe('');
  });

  it('`selected: null` (no company selected) draws nothing for an answer in hand', async () => {
    await show({ selected: null, graph: okRead(A) });
    expect(setDatas(views()[0]!)).toEqual([]);
  });
});

describe('the states of the read', () => {
  const cases: [string, Read<CompanyGraphData>, string][] = [
    ['waiting', noData('waiting'), states.waiting],
    ['not run', noData('not_run'), states.not_run],
    ['empty', noData('empty'), states.empty],
    ['failed', noData('error', 'failed'), states.failed],
    ['too large', noData('error', 'too_large'), states.too_large],
    ['read only', noData('error', 'read_only'), states.read_only],
    ['engine error', noData('error', 'engine_error'), states.failed],
    ['ok but nothing to draw', okRead({ data: { nodes: [], edges: [], layout: {} }, focus: 'c:S1', more: false }), states.empty],
  ];
  it.each(cases)('%s: the word of the state, the stage hidden, no data sent to the view', async (_n, graph, word) => {
    const r = await show({ selected: 'c:S1', graph });
    expect(r.byAttr('data-testid', 'company-graph-state')[0]!.text).toBe(word);
    expect(r.byAttr('data-testid', 'company-graph-stage')[0]!.getAttribute('data-hidden')).toBe('');
    expect(setDatas(views()[0]!)).toEqual([]);
  });

  it('a drawn graph has no state line and a visible stage', async () => {
    const r = await show({ selected: A.focus, graph: okRead(A) });
    expect(r.byAttr('data-testid', 'company-graph-state')).toHaveLength(0);
    expect(r.byAttr('data-testid', 'company-graph-stage')[0]!.getAttribute('data-hidden')).toBeNull();
  });

  it('after an answer, a new waiting read hides the old picture (it would show another company)', async () => {
    const r = await show({ selected: A.focus, graph: okRead(A) });
    await show({ selected: 'c:S1', graph: noData('waiting') });
    expect(r.byAttr('data-testid', 'company-graph-stage')[0]!.getAttribute('data-hidden')).toBe('');
    expect(r.text).toContain(states.waiting);
  });
});

describe('with WebGL: an image with a text twin', () => {
  it('the stage is an image named from ui_text; a visually hidden list says each link in words', async () => {
    const r = await show({ selected: B.focus, graph: okRead(B) });
    const stage = r.byAttr('data-testid', 'company-graph-stage')[0]!;
    expect(stage.getAttribute('role')).toBe('img');
    expect(stage.getAttribute('aria-label')).toBe(pane.graph);
    const twin = r.byAttr('data-testid', 'company-graph-twin')[0]!;
    expect(twin.getAttribute('aria-label')).toBe(pane.list);
    const band = B.data.edges[0]!.text;
    expect(band).toBe(uiText.bands['75_100']);
    expect(twin.byTag('li').map((li) => li.text)).toEqual([`Display S6 has significant control of Co c:S2, ${band}`, `Display S7 has significant control of Co c:S2, ${band}`]);
    expect(twin.className).toContain('gc-visually-hidden');
  });

  it('the company name from the pane header joins the image name', async () => {
    const r = await show({ selected: A.focus, graph: okRead(A), name: 'Sentinel One Ltd' });
    expect(r.byAttr('data-testid', 'company-graph-stage')[0]!.getAttribute('aria-label')).toBe(`${pane.graph}: Sentinel One Ltd`);
  });

  it('the three buttons call fit, zoom in and zoom out on the view', async () => {
    const r = await show({ selected: A.focus, graph: okRead(A) });
    const btn = (label: string) => r.byTag('button').find((b) => b.getAttribute('aria-label') === label)!;
    const before = views()[0]!.log.length; // the selection's own fit (G5) is not a button's
    btn('Fit the graph to the view').click();
    btn('Zoom in').click();
    btn('Zoom out').click();
    const calls = views()[0]!.log.slice(before).filter((c) => c.op === 'fit' || c.op === 'zoomBy');
    expect(calls.map((c) => c.op)).toEqual(['fit', 'zoomBy', 'zoomBy']);
    expect((calls[1]!.arg as number) > 1).toBe(true);
    expect((calls[2]!.arg as number) < 1).toBe(true);
    // no size-step control of the Explore graph here
    expect(r.byAttr('role', 'radiogroup')).toHaveLength(0);
  });

  it('"and more" is said when there are more links than are drawn', async () => {
    const r = await show({ selected: 'c:S1', graph: okRead(shaped('c:S1', ['S5'], { more: true })) });
    expect(r.byAttr('data-testid', 'company-graph-more')[0]!.text).toBe(pane.more);
    await show({ selected: A.focus, graph: okRead(A) });
    expect(r.byAttr('data-testid', 'company-graph-more')).toHaveLength(0);
  });

  it('a node click pins the card of that node and a second click closes it; hover shows the small card', async () => {
    const r = await show({ selected: A.focus, graph: okRead(A) });
    const v = views()[0]!;
    await act(() => { v.opts.onSelect?.('p:S5', 'pointer'); });
    expect(r.byAttr('data-variant', 'pinned')[0]!.text).toContain('Display S5');
    await act(() => { v.opts.onHover?.('c:S1'); });
    expect(r.byAttr('data-variant', 'hover')[0]!.text).toContain('Co c:S1');
    await act(() => { v.opts.onSelect?.('p:S5', 'pointer'); });
    expect(r.byAttr('data-variant', 'pinned')).toHaveLength(0);
  });

  it('OWNER-1027: an entity owner reads "Entity, Jersey · holding" on the card and "entity" on the tip, as on the graph (never Company)', async () => {
    const g = shaped('c:S1', []);
    g.data.nodes.push(graphNode('Entity', { id: 'e:S9', name: 'Quay Nominees Limited', country: 'Jersey' }));
    g.data.edges.push(graphEdge('CONTROLS', { id: 'r:S9', src: 'e:S9', dst: 'c:S1', bands: ['shares_75_100'] }, WORDS));
    const r = await show({ selected: g.focus, graph: okRead(g) });
    const v = views()[0]!;
    await act(() => { v.opts.onHover?.('c:S1'); });
    expect(r.byAttr('data-variant', 'hover')[0]!.text).toBe('Co c:S1, company');
    await act(() => { v.opts.onHover?.('e:S9'); });
    expect(r.byAttr('data-variant', 'hover')[0]!.text).toBe('Quay Nominees Limited, entity');
    await act(() => { v.opts.onSelect?.('e:S9', 'pointer'); });
    const card = r.byAttr('data-variant', 'pinned')[0]!;
    expect(card.byClass('node-card-kind')[0]!.text).toBe('Entity, Jersey · holding');
    expect(card.byClass('node-card-title')[0]!.text).toBe('Quay Nominees Limited');
  });

  it('a new selection drops the card of the old one', async () => {
    const r = await show({ selected: A.focus, graph: okRead(A) });
    await act(() => { views()[0]!.opts.onSelect?.('p:S5', 'pointer'); });
    expect(r.byAttr('data-variant', 'pinned')).toHaveLength(1);
    await show({ selected: B.focus, graph: okRead(B) });
    expect(r.byAttr('data-variant', 'pinned')).toHaveLength(0);
  });

  it('the same person in the next neighbourhood: the card of the old selection is still closed (the id is in the new graph, so only the reset closes it)', async () => {
    const next = shaped('c:S2', ['S5', 'S7']); // p:S5 sits above both companies
    const r = await show({ selected: A.focus, graph: okRead(A) });
    await act(() => { views()[0]!.opts.onSelect?.('p:S5', 'pointer'); });
    expect(r.byAttr('data-variant', 'pinned')[0]!.text).toContain('Display S5');
    await show({ selected: next.focus, graph: okRead(next) });
    expect(next.data.nodes.some((n) => n.id === 'p:S5')).toBe(true);
    expect(r.byAttr('data-variant', 'pinned')).toHaveLength(0);
  });

  it('Escape closes the pinned card (and a second Escape with nothing pinned is left to the page)', async () => {
    const r = await show({ selected: A.focus, graph: okRead(A) });
    const cg = r.byAttr('data-testid', 'company-graph')[0]!;
    await act(() => { views()[0]!.opts.onSelect?.('p:S5', 'pointer'); });
    expect(r.byAttr('data-variant', 'pinned')).toHaveLength(1);
    const reachedPage = vi.fn();
    r.addEventListener('keydown', reachedPage); // the page above: it sees a key only when the pane lets it through
    await act(() => { cg.key('Escape'); });
    expect(r.byAttr('data-variant', 'pinned')).toHaveLength(0);
    expect(reachedPage).not.toHaveBeenCalled(); // the pane used the key
    await act(() => { cg.key('Escape'); });
    expect(reachedPage).toHaveBeenCalledTimes(1); // nothing pinned: the key goes on to the page
  });

  it('"Open in Explore" appears only when the page hands a handler, and passes the company', async () => {
    const r0 = await show({ selected: A.focus, graph: okRead(A) });
    expect(r0.byTag('button').some((b) => b.text === pane.open)).toBe(false);
    const open = vi.fn();
    const r = await show({ selected: A.focus, graph: okRead(A), onOpenInExplore: open });
    r.byTag('button').find((b) => b.text === pane.open)!.click();
    expect(open).toHaveBeenCalledWith('c:S1');
  });
});

describe('without WebGL: the view draws the list', () => {
  it('the pane adds no second list, no image role and no camera buttons (the view owns the list)', async () => {
    held.mode = 'list';
    const r = await show({ selected: A.focus, graph: okRead(A) });
    const stage = r.byAttr('data-testid', 'company-graph-stage')[0]!;
    expect(stage.getAttribute('role')).toBeNull();
    expect(r.byAttr('data-testid', 'company-graph-twin')).toHaveLength(0);
    expect(r.byTag('button').filter((b) => /^(Zoom|Fit)/.test(b.getAttribute('aria-label') ?? ''))).toHaveLength(0);
    // the data still reaches the view
    expect(setDatas(views()[0]!)).toEqual([A.data]);
  });

  it('the real view with no WebGL writes every node and link of the shaped rows as a list, with the focus', async () => {
    held.real = true;
    held.realOpts = { probe: () => false };
    const host = { innerHTML: '', listeners: [] as unknown[], ownerDocument: {}, addEventListener() {}, removeEventListener() {} };
    const view = createGraphView({ initialSize: 'all', probe: () => false });
    view.mount(host as unknown as HTMLElement);
    view.setData(B.data);
    view.apply({ highlight: { nodes: [], edges: [] }, glow: [], focus: 'c:S2' });
    await tick(5);
    expect(view.mode).toBe('list');
    for (const n of B.data.nodes) expect(host.innerHTML).toContain(n.text);
    expect(host.innerHTML.match(/has significant control of/g)).toHaveLength(2);
    view.destroy();
  });
});

describe('privacy: a Person is only its masked display (D-30)', () => {
  it('the read of the people above returns no personal column', () => {
    const text = HELPER_TEXTS.insight_company_up;
    const returned = [...text.slice(text.indexOf('RETURN')).matchAll(/ AS (\w+)/g)].map((m) => m[1]);
    expect(returned).toEqual(['ids', 'labels', 'names', 'countries', 'edges', 'bands']);
    expect(Object.keys(SENTINEL_ROWS.insight_company_up[0]!)).toEqual(returned);
    // a person is named by the same coalesce as a company: name, display or number, nothing else of the person
    expect(text).toMatch(/coalesce\(x\.name, x\.display, x\.number\)/);
    expect(text).not.toMatch(/nationality|birth|residence|address|officer_id|\bdob\b/i);
    const down = HELPER_TEXTS.insight_company_down;
    expect(down).not.toMatch(/Person|display|birth|nationality/i);
  });

  it('a protected sentinel: the canvas chip, the text twin and the pinned card show the masked display and nothing else of the person', async () => {
    const masked = 'Protected person 7731';
    const person = graphNode('Person', { id: 'p:S9', display: masked }); // T14 gives no nationality, residence or birth
    expect(person).toEqual({ id: 'p:S9', label: 'Person', text: masked, sub: null, badge: null });
    const g = shaped('c:S1', []);
    g.data.nodes.push(person);
    g.data.edges.push(graphEdge('CONTROLS', { id: 'r:S91', src: 'p:S9', dst: 'c:S1', bands: ['shares_25_50'] }, WORDS));
    const r = await show({ selected: g.focus, graph: okRead(g) });
    const sentTo = setDatas(views()[0]!)[0]!;
    expect(sentTo.nodes.find((n) => n.id === 'p:S9')!.text).toBe(masked);
    expect(JSON.stringify(sentTo)).not.toMatch(/nationality|birth|residence|lives in/i);
    expect(r.byAttr('data-testid', 'company-graph-twin')[0]!.text).toContain(`${masked} has significant control of`);
    await act(() => { views()[0]!.opts.onSelect?.('p:S9', 'pointer'); });
    const card = r.byAttr('data-variant', 'pinned')[0]!;
    expect(card.text).toContain(masked);
    expect(card.text).not.toMatch(/nationality|birth|resid|lives in/i);
  });
});

describe('privacy: the text twin says only what the chips say as `text`', () => {
  it('a chip that carries a `sub` (nationality, residence) is not read out in the twin', async () => {
    const leak = 'Leakland, lives in Leakville';
    const g = shaped('c:S1', ['S5']);
    g.data.nodes = g.data.nodes.map((n) => (n.label === 'Person' ? { ...n, sub: leak } : n));
    const r = await show({ selected: g.focus, graph: okRead(g) });
    const twin = r.byAttr('data-testid', 'company-graph-twin')[0]!;
    expect(twin.byTag('li')).toHaveLength(1);
    expect(twin.text).toContain('Display S5 has significant control of Co c:S1');
    expect(twin.text).not.toMatch(/Leak/);
  });
});

describe('the run line and no credit row', () => {
  it('a live read says who ran it with its time; the time is the read\'s own', async () => {
    const r = await show({ graph: okRead(A, { ms: 12 }) });
    expect(r.byAttr('data-testid', 'company-graph-run')[0]!.text).toMatch(/ in 12 ms/);
  });

  it('the recorded fallback has no run line and no time', async () => {
    const r = await show({ graph: okRead(A, { ranBy: 'recorded', ms: null }) });
    expect(r.byAttr('data-testid', 'company-graph-run')).toHaveLength(0);
    expect(r.text).not.toMatch(/\bms\b/);
  });

  it('no credit row: the footer holds the run line only, no brand line and no Relate image (owner #667, CREDIT-ONCE item 3)', async () => {
    const brand = await import('../../brand');
    expect(brand.PARTNER_MARK).not.toBeNull();
    const r = await show({ selected: A.focus, graph: okRead(A) });
    const row = r.byAttr('data-testid', 'company-graph-foot')[0]!;
    expect(row.byTag('img')).toHaveLength(0);
    expect(row.byClass('cg-brand')).toHaveLength(0);
    expect(r.text).not.toContain(brand.BRAND_LINE);
    expect(row.text).toBe(r.byAttr('data-testid', 'company-graph-run')[0]!.text);
    expect(row.text).toMatch(/in 12 ms/);
    expect(r.byAttr('data-relate-logo')).toHaveLength(0);
  });

  it('brand switch off: the same footer, the run line only', async () => {
    vi.stubGlobal('__BRAND__', false);
    vi.resetModules();
    const brand = await import('../../brand');
    expect(brand.PARTNER_MARK).toBeNull();
    const { CompanyGraph: Fresh } = await import('./CompanyGraph');
    const { render } = await import('preact');
    root = new FakeElement('div', null);
    await act(() => { render(h(Fresh as never, { selected: A.focus, graph: okRead(A) }), root as unknown as Element); });
    await tick(1);
    const row = root.byAttr('data-testid', 'company-graph-foot')[0]!;
    expect(row.byTag('img')).toHaveLength(0);
    expect(row.text).toMatch(/in 12 ms/);
    expect(root.text).not.toContain(brand.BRAND_LINE);
  });

  it('the recorded fallback: nothing in the footer to say, so no footer at all', async () => {
    const r = await show({ selected: A.focus, graph: okRead(A, { ranBy: 'recorded', ms: null }) });
    expect(r.byAttr('data-testid', 'company-graph-foot')).toHaveLength(0);
  });

  it('nothing of the pane is drawn before there is a selection, so the page counts of Relate images are unchanged', () => {
    expect(renderToString(h(CompanyGraph, { selected: null, graph: null }))).not.toMatch(/data-relate-logo/);
  });
});

describe('words, source and style', () => {
  const dir = join(WEB, 'src', 'pages', 'insights');
  const src = readFileSync(join(dir, 'CompanyGraph.tsx'), 'utf-8');
  const css = readFileSync(join(dir, 'companyGraph.css'), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '');

  it('no em dash or en dash in the three files', () => {
    for (const f of ['CompanyGraph.tsx', 'companyGraph.css', 'CompanyGraph.test.tsx']) expect(readFileSync(join(dir, f), 'utf-8'), f).not.toMatch(new RegExp(`[${String.fromCharCode(0x2013)}${String.fromCharCode(0x2014)}]`));
  });

  it('the pane words come from ui_text and hold the voice rules; none carries a digit', () => {
    for (const w of [pane.graph, pane.list, pane.more, pane.open, ...Object.values(states)]) {
      expect(voiceViolations(w), w).toEqual([]);
      expect(w, w).not.toMatch(/\d/);
    }
    for (const m of src.matchAll(/'([^'\n]{3,})'/g)) if (/^[A-Z][a-z]+ [a-z]/.test(m[1]!)) expect(m[1], m[1]).toMatch(/^[^\d{]*$/);
  });

  it('companyGraph.css: no raw colour, no raw time, only theme tokens, transitions move only opacity and transform, and the buttons have their states', () => {
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(css).not.toMatch(/\brgba?\(/);
    const theme = ['tokens.css', 'typography.css', 'motion.css'].map((f) => readFileSync(join(WEB, 'src/theme', f), 'utf-8')).join('\n');
    const defined = new Set([...theme.matchAll(/(--[a-z0-9-]+)\s*:/g)].map((m) => m[1]!));
    const own = new Set([...css.matchAll(/(--[a-z0-9-]+)\s*:/g)].map((m) => m[1]!));
    for (const m of css.matchAll(/var\((--[a-z0-9-]+)/g)) expect(defined.has(m[1]!) || own.has(m[1]!), m[1]).toBe(true);
    for (const m of css.matchAll(/transition:\s*([^;]+);/g)) for (const part of m[1]!.split(',')) expect(part.trim().split(/\s+/)[0], part).toMatch(/^(opacity|transform)$/);
    // the glow of the graph is drawn by the renderer from the data state; this file adds none (no shadow or filter on the stage)
    expect(css).not.toMatch(/box-shadow:[^;]*(0 0 \d|glow)|filter:\s*drop-shadow|text-shadow/);
    for (const cls of ['.cg-open']) for (const st of [':hover', ':active', ':focus-visible']) expect(css, cls + st).toContain(cls + st);
  });

  it('the stage has a fixed height, a stage taller than a phone cannot cause sideways scroll, and no hex literal sits in the component', () => {
    expect(css).toMatch(/\.cg-stage-box\s*\{[^}]*height:/);
    expect(css).toMatch(/\.cg\s*\{[^}]*min-width:\s*0/);
    expect(src).not.toMatch(/#[0-9a-fA-F]{6}\b/);
  });

  it('only the three owned files of the slice sit under the CompanyGraph names', () => {
    expect(readdirSync(dir).filter((f) => /ompany[gG]raph/.test(f)).sort()).toEqual(['CompanyGraph.test.tsx', 'CompanyGraph.tsx', 'companyGraph.css']);
  });
});

// ---- FIX-C1-EYE: the picture fills its box, the names are on at the fit, the default company's graph is exactly what its reads shape --------------------------------
describe('the fit fills the box (pure calculation with the renderer\'s own camera functions)', () => {
  const DISC = 12; // the renderer's disc margin (sigmaRenderer MAX_DISC) and about the largest disc radius
  /** The part of the box the picture covers along each axis when the renderer fits `extent` (world px) in a stage that reaches `lift` px above a box of `box`. */
  function fill(box: { w: number; h: number }, lift: number, extent: { w: number; h: number }, widest: number): { w: number; h: number; binding: number } {
    const stage = { w: box.w, h: box.h + lift };
    const pads = fitPads({ left: 0, top: 0, right: stage.w, bottom: stage.h }, null, widest);
    const ratio = fitRatio(extent, stage.w, stage.h, pads, DISC);
    // the picture's own size on screen, plus a disc each side
    const w = Math.min(box.w, extent.w / ratio + 2 * 8) / box.w;
    const h = Math.min(box.h, extent.h / ratio + 2 * 8) / box.h;
    return { w, h, binding: Math.max(w, h) };
  }
  const boxes = [{ name: '1440', w: 480, h: 320 }, { name: '390', w: 358, h: 256 }];
  // a chain standing up, a pair, a small tree and a square: the long side of each is far beyond what the box can show, so the camera ratio is the fit's, not the floor's
  const extents = [{ name: 'tall chain', w: 60, h: 450 }, { name: 'pair, one link', w: 0, h: 180 }, { name: 'tree', w: 160, h: 260 }, { name: 'square', w: 260, h: 260 }];

  it('the lift leaves the renderer\'s bottom air at the bottom of the box and twice that at the top (room for the name of the highest node)', () => {
    expect(STAGE_LIFT).toBe(TOP_PAD - 2 * CONTROLS_AIR);
    expect(TOP_PAD - STAGE_LIFT).toBe(2 * CONTROLS_AIR);
  });

  for (const b of boxes) for (const e of extents) {
    it(`${b.name}, ${e.name}: the picture covers 75 to 92 percent of the box along its binding side`, () => {
      const f = fill(b, STAGE_LIFT, e, 110);
      expect(f.binding).toBeGreaterThanOrEqual(0.75);
      expect(f.binding).toBeLessThanOrEqual(0.92);
    });
    it(`${b.name}, ${e.name}: without the lift it covers less than 75 percent (the stills of 27 Nov: about a fifth to two thirds)`, () => {
      expect(fill(b, 0, e, 110).binding).toBeLessThan(0.75);
    });
  }

  it('with WebGL the stage reaches STAGE_LIFT above the box; with no WebGL (the list) it does not move', async () => {
    const r = await show({ selected: A.focus, graph: okRead(A) });
    expect(r.byAttr('data-testid', 'company-graph-stage')[0]!.style['top']).toBe(`-${STAGE_LIFT}px`);
    held.mode = 'list';
    const r2 = await show({ selected: B.focus, graph: okRead(B) });
    // the same view is reused; its mode is read again once the picture is ready, so a fresh pane is the honest check
    const { render } = await import('preact');
    await act(() => { render(null, root as unknown as Element); });
    root = null;
    held.views.length = 0;
    const r3 = await show({ selected: A.focus, graph: okRead(A) });
    expect(r3.byAttr('data-testid', 'company-graph-stage')[0]!.style['top']).toBeUndefined();
    expect(r2).toBeDefined();
  });
});

describe('the picture is fitted once it is at rest', () => {
  // Found by the eye check of 27 Nov: with motion on, the renderer fits the seed layout and the asked ring (apply with a focus) ends its "fit again when the layout has
  // settled", so the picture stayed fitted to a layout it then grew out of (a fifth of the box, or off its edge). Drawn at rest, the layout is settled off screen and
  // fitted once, so the fit is the final picture's.
  it('the view is made to draw at rest: the layout settles off screen and the fit is of the final picture', async () => {
    await show({ selected: A.focus, graph: okRead(A) });
    expect(views()[0]!.opts.reducedMotion?.()).toBe(true);
  });
});

describe('the names are on at the fit', () => {
  it('the view is given the loader that turns the names on', async () => {
    await show({ selected: A.focus, graph: okRead(A) });
    expect(typeof loadNamedRenderer).toBe('function');
    expect(views()[0]!.opts.loadRenderer).toBe(loadNamedRenderer);
  });

  it('the loader asks the renderer for a drag that moves only the dragged node (D-83; Explore keeps its group-follow)', async () => {
    const made: unknown[] = [];
    vi.doMock('../../graph/sigmaRenderer', () => ({ createSigmaRenderer: (_el: unknown, events: unknown) => { made.push(events); return {}; } }));
    try {
      const factory = await loadNamedRenderer();
      factory({} as HTMLElement, { reducedMotion: true });
      expect(made).toEqual([expect.objectContaining({ reducedMotion: true, dragAlone: true })]);
    } finally { vi.doUnmock('../../graph/sigmaRenderer'); }
  });

  it('a renderer that has not made its first fit has no threshold yet; once it has, every name is on at any zoom', () => {
    const before = namedAtFit({ namesRatio: () => null } as never) as unknown as { namesRatio(): number | null };
    expect(before.namesRatio()).toBeNull();
    const after = namedAtFit({ namesRatio: () => 0.4 } as never) as unknown as { namesRatio(): number | null };
    expect(after.namesRatio()).toBe(Number.POSITIVE_INFINITY);
    const camera = 3; // any camera ratio is below infinity: the renderer's test is `ratio <= namesRatio()`
    expect(camera <= after.namesRatio()!).toBe(true);
  });

  it('a renderer without that hook is left alone', () => {
    const plain = { fit() {} };
    expect(namedAtFit(plain as never)).toBe(plain);
    expect(Object.keys(plain)).toEqual(['fit']);
  });

  it('the hook exists in the renderer this wraps (a rename there must break this test, not the labels quietly)', () => {
    const src = readFileSync(join(WEB, 'src', 'graph', 'sigmaRenderer.ts'), 'utf8');
    expect(src).toContain('namesRatio(): number | null {');
    expect(src).toContain('const at = this.namesRatio();');
  });
});

describe('the default company of the 27 Nov demo: 6 nodes, 5 links, nothing more to say', () => {
  // the shaped rows of c:ZZ031172 (the first of the ranked queue): five companies in a chain and the person above them, from insight_company_up and _down of the demo store
  const chain = ['ZZ031169', 'ZZ031170', 'ZZ031171', 'ZZ031172', 'ZZ031173'];
  const names = ['Clover Mill Ventures Ltd', 'Larch Foods Plc', 'Pine Travel Ltd', 'Osprey Energy Plc', 'Quarry Estates Ltd'];
  const nodes = [...chain.map((id, i) => graphNode('Company', { id: `c:${id}`, name: names[i]! })), graphNode('Person', { id: 'p:W0310', display: 'Edith F.' })];
  const edges = [graphEdge('CONTROLS', { id: 'r:01179', src: 'p:W0310', dst: 'c:ZZ031169', bands: [] }, WORDS), ...chain.slice(0, 4).map((id, i) => graphEdge('CONTROLS', { id: `r:0118${i}`, src: `c:${id}`, dst: `c:${chain[i + 1]!}`, bands: [] }, WORDS))];
  const real: CompanyGraphData = { data: { nodes, edges, layout: {} } as GraphData, focus: 'c:ZZ031172', more: false };

  it('draws all six nodes, says each of the five links in words and shows no "and more"', async () => {
    expect(real.data.nodes).toHaveLength(6);
    expect(real.data.edges).toHaveLength(5);
    const r = await show({ graph: okRead(real), selected: 'c:ZZ031172', name: 'Osprey Energy Plc' });
    expect(setDatas(views()[0]!)).toEqual([real.data]);
    expect(r.byAttr('data-testid', 'company-graph-more')).toHaveLength(0);
    expect(r.byAttr('data-testid', 'company-graph-twin')[0]!.byTag('li')).toHaveLength(5);
  });
});
