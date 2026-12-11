// The chat panel on the fixture backend (and on small doubles of it): what a sent text, a chip, typed Cypher and a failure do.
// Voice is in voice.test.ts; the input's own states are in input.test.tsx.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFixtureBackend } from '../backend/fixture';
import type { Backend, ExploreStep, TryAsking } from '../backend/types';
import { parseUiPayload } from '../contracts/ui';
import { exampleFiles } from '../testing/contracts';
import { V_PERSONA, chatPersona } from '../mascot/registry';
import { ALLOWANCE_FIXTURE, S, allowanceLine } from './strings';
import { FakeRecognition as FakeRec, rig, type Rig } from './testrig';
import { FakeElement } from '../genui/testdom';

let current: Rig | null = null;
afterEach(async () => { await current?.dispose(); current = null; FakeRec.last = null; FakeRec.count = 0; });
const open = async (opts: Parameters<typeof rig>[0] = {}) => (current = await rig(opts));

const fixture = createFixtureBackend();
const tableExample = (exampleFiles('ui').find((f) => f.name === 'table.json')!.data) as Record<string, any>;

/** The fixture step with its envelopes' time and/or its payload changed. */
async function step(edit: (s: ExploreStep) => void = () => {}): Promise<ExploreStep> {
  const s = await fixture.explore({ text: 'x' });
  edit(s);
  return s;
}
const backendOf = (steps: ExploreStep[] | (() => Promise<ExploreStep>), extra: Partial<Backend> = {}): Backend => {
  let i = 0;
  return { ...fixture, explore: typeof steps === 'function' ? steps : async () => structuredClone(steps[Math.min(i++, steps.length - 1)]!), ...extra };
};
const text = (e: { text: string }) => e.text;

describe('a sent text', () => {
  it('calls backend.explore with the text, then shows the question, the caption, the components and the line with the Relate time and the Cypher', async () => {
    const r = await open();
    await r.type('Who controls Brindle Mill Foods Ltd?');
    await r.press('send');
    await r.advance(10);
    expect(r.explore).toHaveBeenCalledTimes(1);
    expect(r.explore).toHaveBeenCalledWith({ text: 'Who controls Brindle Mill Foods Ltd?' });
    const turns = r.turns();
    expect(turns.map((t) => t.getAttribute('data-role'))).toEqual(['user', 'answer']);
    expect(text(turns[0]!)).toContain('Who controls Brindle Mill Foods Ltd?');
    const caption = r.root.byAttr('data-chat', 'caption')[0]!;
    expect(text(caption)).toBe('Owners of Brindle Mill Foods Ltd, two layers deep.');
    expect(r.root.byAttr('data-genui-card').length).toBe(2); // chain_card and cypher_block
    expect(r.root.byAttr('data-kind', 'cypher_block').length).toBe(1);
    expect(text(r.root.byAttr('data-relate')[0]!)).toBe('ran in Relate, 5 ms');
    // E8: the Cypher is always shown: no Show or Hide control, no folded query
    const cy = r.root.byAttr('data-kind', 'cypher_block')[0]!;
    expect(cy.text).not.toMatch(/Show Cypher|Hide Cypher/);
    expect(cy.byAttr('data-control', 'toggle').length).toBe(0);
    expect(cy.byAttr('data-query').length).toBeGreaterThan(0);
    expect(cy.byAttr('data-query').some((q) => q.attrs.has('hidden'))).toBe(false);
    expect(cy.byAttr('data-control', 'copy')[0]!.getAttribute('aria-label')).toBe('Copy Cypher');
  });

  it('the milliseconds come from the envelopes (summed), never from the payload', async () => {
    const s = await step((x) => { x.envelopes = [{ ...x.envelopes[0]!, elapsed_ms: 7 }, { ...x.envelopes[0]!, elapsed_ms: 12 }]; });
    const r = await open({ backend: backendOf([s]) });
    await r.type('q');
    await r.enter();
    await r.advance(10);
    expect(text(r.root.byAttr('data-relate')[0]!)).toBe('ran in Relate, 19 ms');
  });

  it('a restored view (no envelope, no query ran) prints no Relate time', async () => {
    const s = await step((x) => { x.envelopes = []; });
    const r = await open({ backend: backendOf([s]) });
    await r.type('undo');
    await r.enter();
    await r.advance(10);
    expect(r.root.byAttr('data-relate').length).toBe(0);
  });

  it('Enter sends; an empty or blank question is never sent', async () => {
    const r = await open();
    await r.press('send');
    await r.enter();
    await r.type('   ');
    await r.enter();
    await r.press('send');
    expect(r.explore).not.toHaveBeenCalled();
    await r.type('top 100');
    await r.enter();
    await r.advance(10);
    expect(r.explore).toHaveBeenCalledTimes(1);
  });

  it('empties the field immediately while the answer is pending', async () => {
    let release!: (s: ExploreStep) => void;
    const pending = new Promise<ExploreStep>((res) => { release = res; });
    const r = await open({ backend: backendOf(() => pending) });
    await r.type('who owns it');
    await r.press('send');
    expect(r.field().value).toBe('');
    expect(r.root.byAttr('data-chat', 'field')[0]!.getAttribute('data-state')).toBe('sending');
    await r.press('send');
    await r.enter();
    expect(r.turns().length).toBe(1); // the question only, and no second send
    release(await step());
    await r.advance(10);
    expect(r.field().value).toBe('');
    expect(r.turns().length).toBe(2);
    await r.advance(400); // the result is held through the wake; the panel is busy until it is delivered
    expect(r.root.byAttr('data-chat', 'field')[0]!.getAttribute('data-state')).toBe('rest');
  });

  it('every answer shows the Relate line and the "N of 50 today" slot stays by the input', async () => {
    const r = await open();
    expect(text(r.root.byAttr('data-chat', 'allowance')[0]!)).toBe(allowanceLine(ALLOWANCE_FIXTURE.used, 50));
    expect(allowanceLine(12, 50)).toBe('12 of 50 today');
    for (const q of ['one', 'two']) {
      await r.type(q);
      await r.enter();
      await r.advance(500); // past the wake: the panel takes the next question once the held result is delivered
      expect(r.root.byAttr('data-chat', 'allowance').length).toBe(1);
      expect(text(r.root.byAttr('data-chat', 'allowance')[0]!)).toBe('12 of 50 today');
    }
    expect(r.root.byAttr('data-relate').length).toBe(2);
  });
});

describe('the allowance slot', () => {
  it('shows whatever value it is given', async () => {
    const r = await open({ props: { allowance: { used: 49, cap: 50 } } });
    expect(text(r.root.byAttr('data-chat', 'allowance')[0]!)).toBe('49 of 50 today');
  });

  it('at the cap the input is disabled with the reason in words, and nothing is sent', async () => {
    const r = await open({ props: { allowance: { used: 50, cap: 50 } } });
    expect(r.root.byAttr('data-chat', 'field')[0]!.getAttribute('data-state')).toBe('disabled');
    expect(r.field().getAttribute('placeholder')).toBe(S.limitReached);
    expect(text(r.root.byAttr('data-chat', 'allowance')[0]!)).toBe('50 of 50 today');
    await r.press('send');
    await r.enter();
    expect(r.explore).not.toHaveBeenCalled();
  });
});

describe('try-asking chips', () => {
  it('shows the chips the contract marks as shown, and a click sends the chip text', async () => {
    const items = [
      { id: 'a', text: 'Show only the top 100', chip: 'Top 100', category: 'commands', route: 'grammar', show_chip: true },
      { id: 'b', text: 'a hidden one', chip: 'Hidden', category: 'x', route: 'agent', show_chip: false },
      { id: 'c', text: 'Who controls Brindle Mill Foods Ltd?', chip: 'Who controls it', category: 'ownership', route: 'agent', show_chip: true },
    ];
    const r = await open({ backend: backendOf([await step()], { tryAsking: async () => ({ format: 'ubograph-try-asking/1', items } as TryAsking) }) });
    const chips = r.root.byAttr('data-chat', 'chip');
    expect(chips.map((c) => c.text)).toEqual(['Top 100', 'Who controls it']);
    await r.advance(0);
    await (async () => { chips[1]!.click(); await r.advance(10); })();
    expect(r.explore).toHaveBeenCalledWith({ text: 'Who controls Brindle Mill Foods Ltd?' });
    expect(text(r.turns()[0]!)).toContain('Who controls Brindle Mill Foods Ltd?');
  });

  it('the fixture chips render, and a chip that holds raw Cypher is routed as Cypher too', async () => {
    const items = [{ id: 'q', text: 'cypher: MATCH (c:Company) RETURN c LIMIT 3', chip: 'Ten companies', category: 'x', route: 'cypher', show_chip: true }];
    const r = await open({ backend: backendOf([await step()], { tryAsking: async () => ({ format: 'ubograph-try-asking/1', items } as TryAsking) }) });
    r.root.byAttr('data-chat', 'chip')[0]!.click();
    await r.advance(10);
    expect(r.explore).toHaveBeenCalledWith({ command: { op: 'cypher', statement: 'MATCH (c:Company) RETURN c LIMIT 3', why: 'typed by you' } });
    const plain = await open();
    expect(plain.root.byAttr('data-chat', 'chip').length).toBeGreaterThan(0);
  });

  // OWNER #1043 (design OWNER-1041 sec 7.9): a chart question is in the suggestions, right after "Who controls it" so it sits in the first row and not behind More.
  // It names no company, so it holds on the demo and on any file. A click asks its text like any chip.
  it('the fixture offers a chart chip second, and a click asks its question', async () => {
    const r = await open();
    const chips = r.root.byAttr('data-chat', 'chip');
    expect(chips.map((c) => c.text).slice(0, 2)).toEqual(['Who controls it', 'Chart by country']);
    await r.advance(0);
    chips[1]!.click();
    await r.advance(10);
    expect(r.explore).toHaveBeenCalledWith({ text: 'Show me a chart of companies held outside the UK, by country' });
    const chart = (await fixture.tryAsking()).items.find((i) => i.id === 'ta-05')!;
    expect(chart).toMatchObject({ category: 'charts', route: 'agent', show_chip: true });
    expect(chart.text).not.toMatch(/\b(Ltd|Plc|Limited)\b/);
  });

  it('chips that fail to load leave no chips and no error', async () => {
    const r = await open({ backend: backendOf([await step()], { tryAsking: async () => { throw new Error('no'); } }) });
    expect(r.root.byAttr('data-chat', 'chip').length).toBe(0);
    expect(r.root.byAttr('role', 'alert').length).toBe(0);
  });
});

describe('typed raw Cypher', () => {
  it.each([
    ['MATCH (c:Company) RETURN c LIMIT 5', 'MATCH (c:Company) RETURN c LIMIT 5'],
    ['cypher: MATCH (a)-[r]->(b) RETURN a', 'MATCH (a)-[r]->(b) RETURN a'],
    ['```cypher\nMATCH (p:Person) RETURN p\n```', 'MATCH (p:Person) RETURN p'],
  ])('%j is routed as a Cypher command, never as English', async (typed, statement) => {
    const r = await open();
    await r.type(typed);
    await r.enter();
    await r.advance(10);
    expect(r.explore).toHaveBeenCalledTimes(1);
    expect(r.explore).toHaveBeenCalledWith({ command: { op: 'cypher', statement, why: 'typed by you' } });
  });

  it('English that only looks a little like Cypher goes as text', async () => {
    const r = await open();
    await r.type('match companies in jersey');
    await r.enter();
    await r.advance(10);
    expect(r.explore).toHaveBeenCalledWith({ text: 'match companies in jersey' });
  });

  it('the question bubble shows what was typed', async () => {
    const r = await open();
    await r.type('MATCH (c:Company) RETURN c');
    await r.enter();
    await r.advance(10);
    expect(text(r.turns()[0]!)).toContain('MATCH (c:Company) RETURN c');
  });
});

describe('a Cypher statement over the 2,000 character limit', () => {
  it('is refused in the thread with a plain notice and never sent', async () => {
    const r = await open();
    await r.type('MATCH (c:Company) WHERE c.name = "' + 'x'.repeat(2000) + '" RETURN c');
    await r.enter();
    await r.advance(10);
    expect(r.explore).not.toHaveBeenCalled();
    expect(r.turns().map((t) => t.getAttribute('data-role'))).toEqual(['user', 'notice']);
    expect(r.root.text).toContain(S.tooLong);
  });
});

describe('a backend failure', () => {
  const failing = () => backendOf(() => Promise.reject(new Error('boom: internal detail')));

  it('keeps the question in the thread and leaves the field empty on failure', async () => {
    const r = await open({ backend: failing() });
    await r.type('who owns it');
    await r.enter();
    await r.advance(10);
    const alerts = r.root.byAttr('role', 'alert');
    expect(alerts.length).toBe(1);
    expect(text(alerts[0]!)).toBe(S.failed);
    expect(r.root.text).not.toContain('boom');
    expect(r.turns().map((t) => t.getAttribute('data-role'))).toEqual(['user', 'notice']);
    expect(text(r.turns()[0]!)).toContain('who owns it');
    expect(r.field().value).toBe('');
    expect(r.mascotState()).toBe('error');
  });

  it('after a failure the next send works and the mascot leaves error', async () => {
    let n = 0;
    const s = await step();
    const r = await open({ backend: backendOf(async () => { if (n++ === 0) throw new Error('x'); return structuredClone(s); }) });
    await r.type('q');
    await r.enter();
    await r.advance(10);
    await r.type('q');
    await r.enter();
    await r.advance(500);
    expect(r.turns().map((t) => t.getAttribute('data-role'))).toEqual(['user', 'notice', 'user', 'answer']);
    expect(r.mascotState()).not.toBe('error');
  });
});

describe('the mascot follows the chat (driven through send only)', () => {
  it('uses the chat persona from the registry: the V is the first mascot (left), the companion Archie the second (right) with the switch on', async () => {
    const r = await open();
    expect(r.root.byClass('mascot')[0]!.getAttribute('data-persona')).toBe(V_PERSONA.id);
    expect(r.root.byClass('mascot')[1]!.getAttribute('data-persona')).toBe(chatPersona().id); // Archie: the registry's chat persona, a still image
  });

  it('a send wakes, thinks and is done even when the backend answers inside the 400 ms wake', async () => {
    const r = await open();
    expect(r.mascotState()).toBe('asleep');
    await r.type('q');
    await r.enter();
    await r.advance(10); // the fixture answered long ago
    expect(r.mascotState()).toBe('waking');
    await r.advance(400);
    expect(r.mascotState()).toBe('done'); // the result was held until the wake ended, not dropped
    await r.advance(1000);
    expect(r.mascotState()).toBe('asleep');
  });

  it('a slow answer: thinking until the result, then done', async () => {
    let release!: () => void;
    const s = await step();
    const r = await open({ backend: backendOf(() => new Promise((res) => { release = () => res(structuredClone(s)); })) });
    await r.type('q');
    await r.enter();
    await r.advance(500);
    expect(r.mascotState()).toBe('thinking');
    release();
    await r.advance(0);
    expect(r.mascotState()).toBe('done');
  });

  it('an answer with a gesture target points at the node when the graph knows where it is', async () => {
    const s = await step((x) => { x.ui = parseUiPayload(tableExample); });
    const r = await open({ backend: backendOf([s]), positions: { 'p:P501': { x: 300, y: 200 } } });
    await r.type('q');
    await r.enter();
    await r.advance(500);
    expect(r.mascotState()).toBe('highlighting');
  });

  it('a gesture whose node is not drawn just finishes (done)', async () => {
    const s = await step((x) => { x.ui = parseUiPayload(tableExample); });
    const r = await open({ backend: backendOf([s]) });
    await r.type('q');
    await r.enter();
    await r.advance(500);
    expect(r.mascotState()).toBe('done');
  });
});

describe('the graph (one hub per graph)', () => {
  const two = async () => {
    const first = await step();
    const second = await step((x) => {
      x.ui = parseUiPayload(tableExample);
      x.ui.sync = { highlight: { nodes: ['p:P501'], edges: [] }, glow: [], focus: null };
    });
    return [first, second];
  };

  it('only the newest answer sets the standing highlight on the graph', async () => {
    const [first, second] = await two();
    const r = await open({ backend: backendOf([first!, second!]) });
    for (const q of ['one', 'two']) { await r.type(q); await r.enter(); await r.advance(500); }
    const applied = r.graph.applied();
    expect(applied.length).toBe(2);
    expect(applied[0]!.highlight.nodes).toEqual(first!.ui.sync.highlight.nodes);
    expect(applied[1]!.highlight.nodes).toEqual(['p:P501']);
  });

  it('leaving a row of an older answer puts back the NEWEST answer state (applySync is false on older answers)', async () => {
    // the older answer is the table (hover rows); the newest is the chain fixture
    const older = await step((x) => { x.ui = parseUiPayload(tableExample); });
    const newest = await step();
    const r = await open({ backend: backendOf([older, newest]) });
    for (const q of ['one', 'two']) { await r.type(q); await r.enter(); await r.advance(500); }
    const before = r.graph.applied().length;
    const row = r.root.byAttr('data-row', 'p0')[0]!;
    row.hover();
    row.unhover();
    await r.advance(50);
    const after = r.graph.applied().slice(before);
    expect(after.length).toBeGreaterThanOrEqual(2); // the transient hover, then the restore
    expect(after[after.length - 1]!.highlight.nodes).toEqual(newest.ui.sync.highlight.nodes);
  });

  it('typing in the field does not re-send a payload to the graph (the payload object is stable per answer)', async () => {
    const r = await open();
    await r.type('q');
    await r.enter();
    await r.advance(500);
    const n = r.graph.applied().length;
    await r.type('a');
    await r.type('ab');
    await r.advance(50);
    expect(r.graph.applied().length).toBe(n);
  });

  it('a `run` action on a card goes through backend.explore as a command', async () => {
    const run = { do: 'run', command: { op: 'view_owners', id: 'c:ZZ000501' } };
    const s = await step((x) => {
      const ui = structuredClone(tableExample);
      ui.components.find((c: any) => c.kind === 'table' && c.variant === 'ranked').rows[0].on_click = run;
      x.ui = parseUiPayload(ui);
    });
    const r = await open({ backend: backendOf([s]) });
    await r.type('q');
    await r.enter();
    await r.advance(500);
    r.root.byAttr('data-row', 'p0')[0]!.byClass('gu-row-hit')[0]!.click();
    await r.advance(10);
    expect(r.explore).toHaveBeenLastCalledWith({ command: run.command });
  });

  it('a hover restore still pending when the panel closes never reaches the graph', async () => {
    const older = await step((x) => { x.ui = parseUiPayload(tableExample); });
    const r = await open({ backend: backendOf([older]) });
    await r.type('q');
    await r.enter();
    await r.advance(500);
    const row = r.root.byAttr('data-row', 'p0')[0]!;
    row.hover();
    const before = r.graph.calls.length;
    row.unhover(); // schedules the restore on the next frame
    await r.unmount();
    await r.advance(100); // the frame that was going to restore the standing state fires here, into nothing
    expect(r.graph.calls.length).toBe(before);
  });
});

describe('the panel', () => {
  it('has a welcome line when empty, a labelled conversation region, and no guide line', async () => {
    const r = await open();
    expect(r.root.text).toContain(S.welcomeTyped); // the rig has no speech engine, so the typed welcome (SF1)
    const log = r.root.byAttr('role', 'region')[0]!;
    expect(log.getAttribute('aria-label')).toBe(S.thread);
    await r.type('q');
    await r.enter();
    await r.advance(500);
    expect(r.root.text).not.toContain(S.welcomeTyped);
    expect(r.root.byTag('line').length).toBe(0);
  });

  it('visible words are plain: no em dash, no exclamation mark, no ranking word the naming rule bans', () => {
    const all = Object.values(S).join(' ');
    expect(all).not.toMatch(new RegExp(['\\u2014', '\\u2013', '!', 'power' + 'ful'].join('|'), 'i'));
  });
});

// ---- S2: no double sends --------------------------------------------------------------------------------------------------------
describe('no double sends (S2)', () => {
  const twoChips = [
    { id: 'a', text: 'Show only the top 100', chip: 'Top 100', category: 'commands', route: 'grammar', show_chip: true },
    { id: 'c', text: 'Who controls Brindle Mill Foods Ltd?', chip: 'Who controls it', category: 'ownership', route: 'agent', show_chip: true },
  ];
  const withChips = async (extra: Partial<Backend> = {}) =>
    backendOf([await step()], { tryAsking: async () => ({ format: 'ubograph-try-asking/1', items: twoChips } as TryAsking), ...extra });
  const chips = (r: Rig) => r.root.byAttr('data-chat', 'chip');
  const isDisabled = (e: FakeElement) => e.attrs.has('disabled');

  it('a chip clicked twice inside the 400 ms wake gives ONE explore call (busy is held until the held result is delivered)', async () => {
    const r = await open({ backend: await withChips() });
    chips(r)[1]!.click();
    await r.advance(10); // the fixture has answered, the result is held for the wake
    chips(r)[1]!.click(); // the second click of a double click
    await r.advance(400);
    expect(r.explore).toHaveBeenCalledTimes(1);
    expect(r.turns().map((t) => t.getAttribute('data-role'))).toEqual(['user', 'answer']);
  });

  it('chips are disabled while sending (through the wake) and enabled again after the result is delivered', async () => {
    const r = await open({ backend: await withChips() });
    expect(chips(r).every((c) => !isDisabled(c))).toBe(true);
    chips(r)[0]!.click();
    await r.advance(10);
    expect(chips(r).every(isDisabled)).toBe(true);
    await r.advance(400);
    expect(chips(r).every((c) => !isDisabled(c))).toBe(true);
    chips(r)[0]!.click();
    await r.advance(10);
    expect(r.explore).toHaveBeenCalledTimes(2);
  });

  it('a chip clicked while a send is in flight gives no second call', async () => {
    let release!: () => void;
    const s = await step();
    const r = await open({ backend: await withChips({ explore: () => new Promise((res) => { release = () => res(structuredClone(s)); }) }) });
    await r.type('first');
    await r.enter();
    chips(r)[0]!.click();
    chips(r)[1]!.click();
    await r.advance(0);
    expect(r.turns().map((t) => t.getAttribute('data-role'))).toEqual(['user']);
    release();
    await r.advance(400);
  });

  it('a card run while a send is in flight, or inside the wake, gives no second call', async () => {
    const run = { do: 'run', command: { op: 'view_owners', id: 'c:ZZ000501' } };
    const withRun = await step((x) => {
      const ui = structuredClone(tableExample);
      ui.components.find((c: any) => c.kind === 'table' && c.variant === 'ranked').rows[0].on_click = run;
      x.ui = parseUiPayload(ui);
    });
    const r = await open({ backend: backendOf([withRun]) });
    await r.type('q');
    await r.enter();
    await r.advance(5000); // answered, and the V is asleep again, so the next send wakes it for 400 ms
    expect(r.mascotState()).toBe('asleep');
    const hit = r.root.byAttr('data-row', 'p0')[0]!.byClass('gu-row-hit')[0]!;
    hit.click();
    hit.click(); // double click
    await r.advance(10);
    expect(r.mascotState()).toBe('waking');
    hit.click(); // inside the wake of the first run: the result is held, so the panel is still busy
    await r.advance(400);
    expect(r.explore).toHaveBeenCalledTimes(2); // the question, then ONE run
  });

  it('at the cap the chips are disabled and a click sends nothing', async () => {
    const r = await open({ backend: await withChips(), props: { allowance: { used: 50, cap: 50 } } });
    expect(chips(r).every(isDisabled)).toBe(true);
    chips(r)[0]!.click();
    await r.advance(10);
    expect(r.explore).not.toHaveBeenCalled();
  });

  it('a mic press while the answer is on its way is blocked visibly (the mic is disabled) and never starts an engine', async () => {
    let release!: () => void;
    const s = await step();
    const r = await open({ speech: FakeRec, backend: backendOf(() => new Promise((res) => { release = () => res(structuredClone(s)); })) });
    await r.type('q');
    await r.enter();
    await r.advance(500);
    expect(r.mascotState()).toBe('thinking');
    const mic = r.root.byAttr('data-chat', 'mic')[0]!;
    expect(mic.attrs.has('disabled')).toBe(true);
    mic.click();
    await r.advance(0);
    expect(FakeRec.count).toBe(0);
    expect(r.mascotState()).toBe('thinking'); // never silently cut
    release();
    await r.advance(0);
    expect(r.mascotState()).toBe('done');
    expect(r.root.byAttr('data-chat', 'mic')[0]!.attrs.has('disabled')).toBe(false);
  });
});

// ---- S3: text read as Cypher that fails ---------------------------------------------------------------------------------------
describe('a Cypher-routed send that fails (S3)', () => {
  const failing = () => backendOf(() => Promise.reject(new Error('Syntax error: internal detail')));

  it('says the text was read as Cypher and did not run, instead of the generic line (one alert, no internal detail)', async () => {
    const r = await open({ backend: failing() });
    await r.type('With Tesco (ticker: TSCO), who owns it?');
    await r.enter();
    await r.advance(10);
    expect(r.explore).toHaveBeenCalledWith({ command: { op: 'cypher', statement: 'With Tesco (ticker: TSCO), who owns it?', why: 'typed by you' } });
    const alerts = r.root.byAttr('role', 'alert');
    expect(alerts.length).toBe(1);
    expect(text(alerts[0]!)).toBe(S.cypherFailed);
    expect(S.cypherFailed).toBe('I read that as Cypher and it did not run. Ask it in plain words, or fix the query.');
    expect(r.root.text).not.toContain(S.failed);
    expect(r.root.text).not.toContain('Syntax error');
  });

  it('puts the typed text back in the field, so "fix the query" has a query to fix (review P2-2); a plain question that fails stays cleared', async () => {
    const query = 'With Tesco (ticker: TSCO), who owns it?';
    const cypher = await open({ backend: failing() });
    await cypher.type(query);
    await cypher.enter();
    await cypher.advance(10);
    expect(text(cypher.root.byAttr('role', 'alert')[0]!)).toBe(S.cypherFailed);
    expect(cypher.field().value).toBe(query);
    await cypher.dispose();
    const plain = await open({ backend: failing() });
    await plain.type('who owns it');
    await plain.enter();
    await plain.advance(10);
    expect(text(plain.root.byAttr('role', 'alert')[0]!)).toBe(S.failed);
    expect(plain.field().value).toBe('');
  });

  it('a plain question that fails still gets the generic line', async () => {
    const r = await open({ backend: failing() });
    await r.type('who owns it');
    await r.enter();
    await r.advance(10);
    expect(text(r.root.byAttr('role', 'alert')[0]!)).toBe(S.failed);
  });
});

// ---- N5: typed text is not cleared by a chip or a card run ----------------------------------------------------------------------
describe('typed text (N6)', () => {
  it('a chip that succeeds leaves what the visitor had typed in the field; a send from the field clears it', async () => {
    const items = [{ id: 'a', text: 'Show only the top 100', chip: 'Top 100', category: 'commands', route: 'grammar', show_chip: true }];
    const r = await open({ backend: backendOf([await step()], { tryAsking: async () => ({ format: 'ubograph-try-asking/1', items } as TryAsking) }) });
    await r.type('half a question');
    r.root.byAttr('data-chat', 'chip')[0]!.click();
    await r.advance(500);
    expect(r.explore).toHaveBeenCalledTimes(1);
    expect(r.field().value).toBe('half a question');
    await r.enter();
    await r.advance(500);
    expect(r.explore).toHaveBeenCalledTimes(2);
    expect(r.field().value).toBe('');
  });

  it('a card run leaves the typed text alone', async () => {
    const run = { do: 'run', command: { op: 'view_owners', id: 'c:ZZ000501' } };
    const withRun = await step((x) => {
      const ui = structuredClone(tableExample);
      ui.components.find((c: any) => c.kind === 'table' && c.variant === 'ranked').rows[0].on_click = run;
      x.ui = parseUiPayload(ui);
    });
    const r = await open({ backend: backendOf([withRun]) });
    await r.type('q');
    await r.enter();
    await r.advance(500);
    await r.type('next question');
    r.root.byAttr('data-row', 'p0')[0]!.byClass('gu-row-hit')[0]!.click();
    await r.advance(500);
    expect(r.explore).toHaveBeenCalledTimes(2);
    expect(r.field().value).toBe('next question');
  });
});

// ---- N4: what a screen reader is told -----------------------------------------------------------------------------------------
describe('the live region (N5)', () => {
  const announce = (r: Rig) => r.root.byAttr('data-chat', 'announce')[0]!;

  it('the thread is not a live region (cards are not read aloud); a separate polite region announces a short summary', async () => {
    const r = await open();
    const thread = r.root.byAttr('aria-label', S.thread)[0]!;
    expect(thread.getAttribute('aria-live')).toBeNull();
    expect(thread.getAttribute('role')).not.toBe('log');
    expect(thread.byAttr('aria-live').length).toBe(0);
    expect(announce(r).getAttribute('aria-live')).toBe('polite');
    expect(announce(r).text).toBe('');
    await r.type('q');
    await r.enter();
    await r.advance(500);
    expect(announce(r).text).toBe('Owners of Brindle Mill Foods Ltd, two layers deep.'); // the caption only, not the cards
    expect(announce(r).text).not.toContain('MATCH');
  });

  it('an answer with no caption announces a short fixed line', async () => {
    const s = await step((x) => { x.ui = parseUiPayload({ ...tableExample, caption: '' }); x.state = { ...x.state, caption: '' } as any; });
    const r = await open({ backend: backendOf([s]) });
    await r.type('q');
    await r.enter();
    await r.advance(500);
    expect(announce(r).text).toBe(S.answered);
  });

  it('a failure is announced once: one role=alert, and nothing in the polite region', async () => {
    const r = await open({ backend: backendOf(() => Promise.reject(new Error('x'))) });
    await r.type('q');
    await r.enter();
    await r.advance(10);
    expect(r.root.byAttr('role', 'alert').length).toBe(1);
    expect(r.root.byAttr('aria-live', 'assertive').length).toBe(0);
    expect(announce(r).text).toBe('');
    const thread = r.root.byAttr('aria-label', S.thread)[0]!;
    expect(thread.byAttr('aria-live').length).toBe(0);
  });
});

// ---- N1: the caption stays in view ------------------------------------------------------------------------------------------------
describe('scrolling (N1)', () => {
  // RV19c (Orbit RV24-T1): the question that asked it stays whole at the top of the thread, below the mascot row, so the answer lands with the
  // question's top (not the answer's top, which slid the question up under the row). Either way never the bottom of a long answer.
  it('a new answer scrolls to the TOP of the question that asked it (question and caption in view), not to the bottom of a long one', async () => {
    Object.defineProperty(FakeElement.prototype, 'offsetTop', { configurable: true, get(this: FakeElement) { const role = this.getAttribute('data-role'); return role === 'answer' ? 120 : role === 'user' ? 40 : 0; } });
    try {
      let release!: () => void;
      const s = await step();
      const r = await open({ backend: backendOf(() => new Promise((res) => { release = () => res(structuredClone(s)); })) });
      const thread = r.root.byAttr('aria-label', S.thread)[0]! as FakeElement & { scrollTo?: unknown; scrollHeight?: number };
      const calls: { top: number }[] = [];
      thread.scrollTo = (o: { top: number }) => { calls.push(o); };
      thread.scrollHeight = 999;
      await r.type('q');
      await r.enter();
      await r.advance(10);
      expect(calls[calls.length - 1]!.top).toBe(999); // the question goes to the bottom
      release();
      await r.advance(10);
      expect(calls[calls.length - 1]!.top).toBe(40); // the answer: the top of its question, so the question is never under the mascot row
    } finally {
      delete (FakeElement.prototype as any).offsetTop;
    }
  });
});

// ---- N8: the open prop ------------------------------------------------------------------------------------------------------------
describe('the open prop (N8)', () => {
  it('hiding the panel (open false) aborts the engine and sends close, leaving no timer; the panel stays mounted', async () => {
    const r = await open({ speech: FakeRec });
    await r.press('mic');
    await r.advance(400);
    expect(r.mascotState()).toBe('listening');
    const engine = FakeRec.last!;
    await r.setProps({ open: false });
    expect(engine.aborted).toBe(1);
    expect(r.mascotState()).toBe('asleep');
    expect(r.root.byAttr('data-chat', 'mic')[0]!.getAttribute('aria-pressed')).toBe('false');
    await r.advance(16_000);
    expect(r.mascotState()).toBe('asleep');
    expect(r.root.byAttr('data-chat', 'panel').length).toBe(1);
  });

  it('open defaults to true: the mic works without the prop; showing it again works', async () => {
    const r = await open({ speech: FakeRec });
    await r.setProps({ open: false });
    await r.setProps({ open: true });
    await r.press('mic');
    expect(FakeRec.count).toBe(1);
    await r.advance(400);
    expect(r.mascotState()).toBe('listening');
  });
});

describe('Escape in the field (P1b)', () => {
  it('while the mic listens it stops the voice and is used up; with nothing to stop it is left for the page (the sheet)', async () => {
    const r = await open({ speech: FakeRec });
    await r.press('mic');
    await r.advance(400);
    expect(r.mascotState()).toBe('listening');
    const field = r.root.byTag('input')[0]! as FakeElement;
    const first = field.fire('keydown', { key: 'Escape' });
    await r.advance(0);
    expect(FakeRec.last!.aborted).toBe(1);
    expect(first.defaultPrevented).toBe(true);
    const second = field.fire('keydown', { key: 'Escape' });
    expect(second.defaultPrevented).toBe(false);
    expect(FakeRec.last!.aborted).toBe(1);
  });
});

describe('words (N2, N3)', () => {
  it('the placeholder and the welcome both say "owners"; the long-query line says "2,000 characters or fewer"', () => {
    expect(S.placeholder).toBe('Ask about a company or its owners');
    expect(S.welcome).toContain('company or its owners');
    expect(S.tooLong).toBe('That query is too long. Keep it to 2,000 characters or fewer.');
  });
});
