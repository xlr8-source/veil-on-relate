// Explore on the fixture backend, with the graph drawing replaced by a recording stand-in (the real one needs a browser's WebGL): the page's
// wiring is what is tested here. Proof highlight and clear, the person line, the collapse, the mic note, the Landing hand-off.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { h } from 'preact';
import { useEffect } from 'preact/hooks';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import uiText from '../../../../contracts/ui_text.json';
import { BackendContext } from '../../app/context';
import { createFixtureBackend } from '../../backend/fixture';
import { clearVoiceConsent } from '../../chat/consent';
import { FakeRecognition } from '../../chat/testrig';
import { FakeElement, graphDouble, installDom } from '../../genui/testdom';
import { WEB } from '../../testing/contracts';
import { withDoor } from '../testkit';

const shared = vi.hoisted(() => ({ props: [] as any[], view: null as any }));
vi.mock('../../graph/GraphPanel', () => ({
  GraphPanel: (p: any) => {
    shared.props.push(p);
    useEffect(() => { p.onView?.(shared.view); }, []);
    return h('div', { 'data-testid': 'graph-panel' });
  },
}));

const { Explore } = await import('./Explore');
const { nodeLine } = await import('./personLine');
const { P } = await import('../shared/strings');
const { L } = await import('../shared/layoutStrings');

let undo: (() => void) | null = null;
let root: FakeElement | null = null;
let focused: FakeElement | null = null;
let replaced: string[] = [];
beforeEach(() => {
  vi.useFakeTimers();
  undo = installDom();
  shared.props.length = 0;
  shared.view = graphDouble();
  // the fake DOM has no focus and no history: record both
  focused = null;
  replaced = [];
  (FakeElement.prototype as unknown as { focus(): void }).focus = function (this: FakeElement) { focused = this; };
  Object.assign(globalThis.window, { history: { replaceState: (_s: unknown, _t: string, url: string) => { replaced.push(url); } } });
});
afterEach(async () => {
  if (root) await act(async () => { (await import('preact')).render(null, root as unknown as Element); });
  root = null;
  delete (FakeElement.prototype as unknown as { focus?: unknown }).focus;
  vi.useRealTimers();
  undo?.();
});

async function open(props: Record<string, unknown> = {}, backend = createFixtureBackend()) {
  const { render } = await import('preact');
  root = new FakeElement('div', null);
  await act(async () => {
    render(h(BackendContext.Provider, { value: backend }, h(Explore, { speech: null, ...props })), root as unknown as Element);
    await vi.advanceTimersByTimeAsync(5);
  });
  return root;
}
const advance = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const graph = () => shared.view as ReturnType<typeof graphDouble>;
const lastPanel = () => shared.props[shared.props.length - 1];
/** Play the first recorded example: with no AI connected (the fixture door) the chips are the only way to an answer (M2). */
async function ask(r: FakeElement, _q?: string) {
  await act(async () => { r.byAttr('data-chat', 'chip')[0]!.click(); await vi.advanceTimersByTimeAsync(0); });
  await advance(600);
}
/** The fixture backend with a hosted agent behind it: the live path (typed questions go to explore(), the mic is drawn). */
const withAgent = (b = createFixtureBackend()) => ({ ...b, health: async () => ({ ...(await b.health()), agent: 'hosted' as const }) });
async function typeAsk(r: FakeElement, q: string) {
  const f = r.byTag('input')[0]! as FakeElement & { value?: string };
  if (!('value' in f)) f.value = '';
  await act(async () => { f.value = q; f.fire('input'); await vi.advanceTimersByTimeAsync(0); });
  await act(async () => { f.fire('keydown', { key: 'Enter' }); await vi.advanceTimersByTimeAsync(0); });
  await advance(600);
}
/** An answer row that lights its own nodes on hover (any element of the answer with a mouseenter listener). */
const hoverable = (r: FakeElement): FakeElement => {
  const el = r.byAttr('data-chat', 'turn').flatMap((t) => t.all((e) => (e.listeners.get('mouseenter')?.length ?? 0) > 0))[0];
  expect(el, 'the fixture answer has a row that lights nodes on hover').toBeTruthy();
  return el!;
};
const fixtureProof = async () => {
  const run = await createFixtureBackend().replay('fixture-owners-1'); // the recorded example the first chip plays (M2)
  return run.ui.sync;
};

describe('the page mounts the merged parts', () => {
  it('gives the graph the backend data, and the chat the graph view as its driver', async () => {
    const r = await open();
    await advance(5);
    expect(lastPanel().data.nodes.length).toBeGreaterThan(5);
    expect(r.byAttr('data-chat', 'panel').length).toBe(1);
    await ask(r, 'who owns it');
    expect(graph().applied().length).toBeGreaterThan(0);
  });

  it('G16: no meter and no "N of 50 today" on the fixture door (no real count exists yet)', async () => {
    const r = await open();
    expect(r.byAttr('data-chat', 'allowance').length).toBe(0);
    expect(r.byAttr('data-chat', 'meter').length).toBe(0);
    expect(uiText.quota.cap).toBe(50);
  });
});

describe('an answer highlights exactly its proof ids, and leaving the answer clears them', () => {
  it('the graph is told the answer\'s own node ids and edge ids, none other', async () => {
    const r = await open();
    await ask(r, 'who owns it');
    const want = await fixtureProof();
    const last = graph().applied().at(-1)!;
    expect([...last.highlight.nodes].sort()).toEqual([...want.highlight.nodes].sort());
    expect([...last.highlight.edges].sort()).toEqual([...want.highlight.edges].sort());
    expect(last.glow.every((id) => want.highlight.nodes.includes(id))).toBe(true);
    expect(last.highlight.nodes.length).toBeGreaterThan(0);
  });

  it('a click on the empty graph clears the highlight (the "selected" strip is gone, E7)', async () => {
    const r = await open();
    await ask(r, 'who owns it');
    await act(async () => { lastPanel().onSelect('p:P501'); });
    await act(async () => { lastPanel().onSelect(null); });
    const last = graph().applied().at(-1)!;
    expect(last.highlight).toEqual({ nodes: [], edges: [] });
    expect(last.glow).toEqual([]);
    expect(last.focus).toBeNull();
    expect(r.byAttr('data-explore', 'selected').length).toBe(0);
  });

  it('Escape does the same, from the keyboard', async () => {
    const r = await open();
    await ask(r, 'who owns it');
    await act(async () => { r.byAttr('data-route', 'explore')[0]!.fire('keydown', { key: 'Escape' }); });
    expect(graph().applied().at(-1)!.highlight.nodes).toEqual([]);
  });

  it('after Escape, hovering an answer row and leaving it lights nothing (the chat hub forgot the answer too)', async () => {
    const r = await open();
    await ask(r, 'who owns it');
    const row = hoverable(r);
    await act(async () => { r.byAttr('data-route', 'explore')[0]!.fire('keydown', { key: 'Escape' }); });
    await act(async () => { row.hover(); });
    expect(graph().applied().at(-1)!.highlight.nodes.length).toBeGreaterThan(0); // hover lights the row's own proof, as it should
    await act(async () => { row.unhover(); await vi.advanceTimersByTimeAsync(300); });
    const last = graph().applied().at(-1)!;
    expect(last.highlight).toEqual({ nodes: [], edges: [] });
    expect(last.glow).toEqual([]);
    expect(last.focus).toBeNull();
  });

  it('a click on the empty graph does the same: hover in and out after it lights nothing', async () => {
    const r = await open();
    await ask(r, 'who owns it');
    const row = hoverable(r);
    await act(async () => { lastPanel().onSelect(null); });
    await act(async () => { row.hover(); row.unhover(); await vi.advanceTimersByTimeAsync(300); });
    expect(graph().applied().at(-1)!.highlight).toEqual({ nodes: [], edges: [] });
  });

  // AI-KEY-954: the chat field exists only where the AI is live (the worked examples have none), so this runs on the live path.
  it('Escape inside the chat field (for example while the mic listens) does not clear the graph; Escape on the page does', async () => {
    const r = await open({}, withAgent());
    await ask(r, 'who owns it');
    const before = graph().applied().length;
    const lit = graph().applied().at(-1)!.highlight.nodes.length;
    expect(lit).toBeGreaterThan(0);
    await act(async () => { r.byAttr('data-chat', 'field')[0]!.byTag('input')[0]!.fire('keydown', { key: 'Escape' }); });
    await advance(300);
    expect(graph().applied().length).toBe(before);
    expect(graph().applied().at(-1)!.highlight.nodes.length).toBe(lit);
    await act(async () => { r.byClass('explore-stage')[0]!.fire('keydown', { key: 'Escape' }); });
    expect(graph().applied().at(-1)!.highlight.nodes).toEqual([]);
  });

  it('Escape on the chat toggle (not in the field) still clears the graph', async () => {
    const r = await open();
    await ask(r, 'who owns it');
    await act(async () => { r.byAttr('data-control', 'chat-toggle')[0]!.fire('keydown', { key: 'Escape' }); });
    expect(graph().applied().at(-1)!.highlight.nodes).toEqual([]);
  });
});

describe('the page has one heading, and a question from the Landing moves focus to it', () => {
  it('exactly one h1, with the words of the strings file (visually hidden by its class)', async () => {
    const r = await open();
    const h1 = r.byTag('h1');
    expect(h1.length).toBe(1);
    expect(h1[0]!.text).toBe(P.explore.title);
    expect(h1[0]!.getAttribute('tabIndex')).toBe('-1'); // focusable by script, not by Tab
  });

  it('with a question handed over, focus moves to that heading; with none, focus is left alone', async () => {
    await open({ ask: 'who owns it' });
    expect(focused?.localName).toBe('h1');
    focused = null;
    await open();
    expect(focused).toBeNull();
  });

  it('the chat landmark has its own name, not the panel\'s ("Chat")', async () => {
    const r = await open();
    const aside = r.byTag('aside')[0]!;
    expect(aside.getAttribute('aria-label')).toBe(P.explore.chatRegion);
    expect(P.explore.chatRegion).not.toBe(r.byAttr('data-chat', 'panel')[0]!.getAttribute('aria-label'));
  });
});

describe('the question in the address is consumed once (back and reload must not ask again)', () => {
  // FX0d: a question that opens With AI. A company question the page holds opens Without AI and its address says so (askRoute.test.tsx).
  it('after handing the question over, the address is replaced with plain #/explore', async () => {
    await open({ ask: 'what does it own?' });
    expect(replaced).toEqual(['#/explore']);
  });
  it('with no question there is nothing to replace', async () => {
    await open();
    expect(replaced).toEqual([]);
  });
});

describe('copy and timing follow the door (T6)', () => {
  it('on the fixture door no timing line is shown (the fixture\'s elapsed_ms is not a measurement)', async () => {
    // A live answer (a hosted agent behind the fixture door, so explore() answers with the fixture's envelopes, elapsed_ms 5): the page
    // still draws no timing, because the fixture door is not the local runtime store. A replay would pass for the wrong reason (it has no timing).
    const r = await open({}, withAgent());
    await advance(50);
    await typeAsk(r, 'who owns it');
    expect(r.byAttr('data-chat', 'turn').some((t) => t.getAttribute('data-role') === 'answer')).toBe(true);
    expect(r.byAttr('data-relate').length).toBe(0);
    expect(r.text).not.toMatch(/\b5 ms\b/);
  });
  it('on the local runtime store door the time Relate took is shown', async () => {
    const r = await open({}, withDoor(withAgent(), 'local'));
    await advance(50);
    await typeAsk(r, 'who owns it');
    expect(r.byAttr('data-relate').length).toBeGreaterThan(0);
  });
});

describe('the person line (E7: the strip is gone; the card now lives in the graph lane)', () => {
  it('Explore draws no selected strip and no selected line, whatever is picked', async () => {
    const r = await open();
    await advance(5);
    const before = r.text;
    await act(async () => { lastPanel().onSelect('p:P501'); });
    expect(r.byClass('explore-strip').length).toBe(0);
    expect(r.byAttr('data-explore', 'selected').length).toBe(0);
    expect(r.text).toBe(before); // picking a node adds no text to the page: the graph's own card shows it
  });

  it('a missing value shows nothing, never a guess; only the name and the sub are read (personLine.ts, used by the graph lane)', () => {
    expect(nodeLine({ label: 'Person', text: 'Jane D.', sub: null })).toBe('Jane D.');
    expect(nodeLine({ label: 'Person', text: 'Jane D.', sub: '' })).toBe('Jane D.');
    expect(nodeLine({ label: 'Person', text: 'Jane D.', sub: 'British, lives in the UK' })).toBe('Jane D., British, lives in the UK');
    const leaky = { label: 'Person', text: 'Jane D.', sub: null, birth: '1980-01', title: 'Mrs', middle: 'Q' } as never;
    expect(nodeLine(leaky)).toBe('Jane D.');
  });
});

describe('the chat collapses without covering the graph', () => {
  it('the toggle hides the panel (still mounted) and the graph keeps its own cell', async () => {
    const r = await open();
    const btn = r.byAttr('data-control', 'chat-toggle')[0]!;
    expect(btn.getAttribute('aria-expanded')).toBe('true');
    expect(r.byAttr('data-route', 'explore')[0]!.getAttribute('data-chat')).toBe('open');
    await act(async () => { btn.click(); });
    expect(btn.getAttribute('aria-expanded')).toBe('false');
    expect(btn.getAttribute('aria-label')).toBe(L.explore.chatShow);
    expect(r.byAttr('data-route', 'explore')[0]!.getAttribute('data-chat')).toBe('closed');
    expect(r.byClass('explore-chat-panel')[0]!.attrs.has('hidden')).toBe(true);
    expect(r.byAttr('data-chat', 'panel').length).toBe(1);
    expect(r.byAttr('data-testid', 'graph-panel').length).toBe(1);
  });

  it('the graph and the chat are siblings in a grid: no rule floats a panel over the graph (no absolute or fixed position on the chat)', () => {
    const css = readFileSync(join(WEB, 'src/pages/explore/explore.css'), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(css).toMatch(/\.explore\s*\{[^}]*display:\s*grid/);
    for (const rule of css.matchAll(/(\.explore-chat[^{]*)\{([^}]*)\}/g)) expect(rule[2], rule[1]).not.toMatch(/position:\s*(absolute|fixed)/);
  });

  it('chat.css and graph.css float no panel either: nothing is fixed, and every absolute rule is a known small part inside its own box', () => {
    const rules = (f: string) => [...readFileSync(join(WEB, f), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^}]*)\}/g)].map((m) => ({ sel: m[1]!.trim().replace(/\s+/g, ' '), body: m[2]! }));
    const chat = rules('src/chat/chat.css');
    const graphCss = rules('src/graph/graph.css');
    for (const r of [...chat, ...graphCss]) expect(r.body, r.sel).not.toMatch(/position:\s*fixed/);
    // chat.css: the 1 px screen-reader line, the mic's rings and the voice consent popover (RV11) with its caret are the only absolute rules; the panel itself is in flow
    const chatAbs = chat.filter((r) => /position:\s*absolute/.test(r.body)).map((r) => r.sel);
    expect(chatAbs.sort()).toEqual(['.chat-mic::before, .chat-mic::after', '.chat-sr', '.chat-voice-pop', '.chat-voice-pop::after']);
    expect(chat.find((r) => r.sel === '.chat-panel')!.body).not.toMatch(/position:/);
    // graph.css: every absolute part sits inside .graph-panel, which is the one positioned box (relative)
    expect(graphCss.find((r) => r.sel === '.graph-panel')!.body).toMatch(/position:\s*relative/);
    expect(graphCss.filter((r) => /position:\s*absolute/.test(r.body)).length).toBeGreaterThan(0);
  });
});

describe('voice rulings on Explore (verbatim, already in the panel)', () => {
  it('with a speech engine the mic is drawn and there is no voice line under the field (RV11: the notice is in the popover on the mic)', async () => {
    const r = await open({ speech: FakeRecognition }, withAgent());
    await advance(50);
    expect(r.byAttr('data-chat', 'voice-note').length).toBe(0);
    expect(r.text).not.toContain('speech service');
    expect(r.byAttr('data-chat', 'mic').length).toBe(1);
  });

  it('the final result fills the input and waits for one press (never auto-sent)', async () => {
    clearVoiceConsent();
    FakeRecognition.last = null;
    const r = await open({ speech: FakeRecognition }, withAgent());
    await advance(500);
    await act(async () => { r.byAttr('data-chat', 'mic')[0]!.click(); await vi.advanceTimersByTimeAsync(0); });
    await act(async () => { r.byAttr('data-chat', 'voice-on')[0]!.click(); await vi.advanceTimersByTimeAsync(0); }); // RV11: the first press asks, "Turn on" starts the mic
    expect(FakeRecognition.last).not.toBeNull();
    await act(async () => { FakeRecognition.last!.say('who owns it', true); await vi.advanceTimersByTimeAsync(0); });
    await advance(50);
    const field = r.byTag('input')[0]! as FakeElement & { value?: string };
    expect(field.value ?? field.getAttribute('value')).toBe('who owns it'); // the fake DOM keeps a value Preact set as an attribute
    expect(r.byAttr('data-chat', 'turn').length).toBe(0); // nothing was asked yet
  });

  it('with no speech engine the mic is not drawn and the welcome line does not mention one', async () => {
    const r = await open({ speech: null });
    expect(r.byAttr('data-chat', 'mic').length).toBe(0);
    expect(r.byAttr('data-chat', 'voice-note').length).toBe(0);
    expect(r.text.toLowerCase()).not.toContain('mic');
  });
});

describe('hand-over from the Landing', () => {
  it('a question in the address is asked once, and shows as the visitor turn', async () => {
    const r = await open({ ask: 'Who controls Brindle Mill Foods Ltd?' });
    await advance(600);
    const turns = r.byAttr('data-chat', 'turn');
    expect(turns[0]!.getAttribute('data-role')).toBe('user');
    expect(turns[0]!.text).toContain('Who controls Brindle Mill Foods Ltd?');
    expect(turns.some((t) => t.getAttribute('data-role') === 'answer')).toBe(true);
  });
});

describe('the chat is mounted as the S3e hand-over asks', () => {
  const src = (f: string) => readFileSync(join(WEB, 'src', f), 'utf-8');
  it('the persona comes from chatPersona(); no page file calls getPersona()', () => {
    expect(src('chat/ChatPanel.tsx')).toContain('chatPersona()');
    const pages = readdirSync(join(WEB, 'src/pages'), { recursive: true }).map(String).filter((f) => /\.(ts|tsx)$/.test(f) && !/\.test\./.test(f));
    for (const f of pages) expect(src(join('pages', f)), f).not.toMatch(/getPersona\s*\(/);
  });
  it('Explore passes the one graph view, open, the fixture allowance and no cypherOpen (the Cypher folds to "Show Cypher")', () => {
    const e = src('pages/explore/Explore.tsx');
    expect(e).toMatch(/useMemo\(\(\) => \(view \?/); // the chat's driver is a gate over that one view (modeDriver.ts)
    expect(e).toMatch(/createModeDriver\(view, /);
    // P1b: the chat's driver is still the AI gate, wrapped once for the phone sheet (an answer at full height first brings it to half)
    expect(e).toMatch(/wrapForSheet\(gates\.ai, /);
    expect(e).toMatch(/graph=\{aiGraph\}/);
    expect(e).toMatch(/open=\{\(phone \? sheetOpen : open\) && mode === 'ai'\}/); // a hidden chat (or a closed sheet) is not open: voice stops
    expect(e).toMatch(/allowance=\{ALLOWANCE_FIXTURE\}/);
    expect(e).not.toMatch(/cypherOpen/);
  });
});
