// The diagram's timeline and motion: the pure plan and frames, the typed text that never changes the DOM text, the play-once-in-view rule,
// Replay, and the calm final state under reduced motion. The truth of the words per door is in landing.truth.test.tsx.
import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { createFixtureBackend } from '../../backend/fixture';
import uiText from '../../../../contracts/ui_text.json';
import demoOwners from '../../fixtures/demo-owners.json';
import type { AgentRun } from '../../backend/types';
import { EMPTY_SYNC, createActionHub, tokenizeCypher } from '../../genui';
import { FakeElement, installDom, mount, tick } from '../../genui/testdom';
import { withDoor } from '../testkit';
import { P, fill } from '../shared/strings';
import { splitTyped } from './CypherWriter';
import { Diagram, IDLE, PACE, cardLoading, diagramData, finalFrame, frameAt, planFor, type DiagramData } from './Diagram';

async function sample(): Promise<DiagramData> {
  const b = createFixtureBackend();
  return diagramData(await b.replay('fixture-owners-1'))!;
}
const miniIds = (run: AgentRun): Set<string> => {
  const mini = run.ui.components.find((c) => c.kind === 'mini_graph') as Extract<AgentRun['ui']['components'][number], { kind: 'mini_graph' }>;
  return new Set(mini.nodes.map((n) => n.id));
};

describe('diagramData: what the recorded answer gives the five steps', () => {
  it('the recorded question, the recorded query, the chain top owner first, the card alone, and no elapsed time (G18)', async () => {
    const d = await sample();
    expect(d.question).toBe('Who controls Brindle Mill Foods Ltd?');
    expect(d.query.origin).toBe('agent');
    expect(d.query.text).toContain('MATCH');
    expect(d.chain).toEqual(['Jane D.', 'Hollow Oak Group Ltd', 'Brindle Mill Foods Ltd']);
    expect(d.card.components.map((c) => c.kind)).toEqual(['chain_card']);
    expect(d.card.sync).toEqual(EMPTY_SYNC);
    expect('ms' in d).toBe(false); // the 9 ms is a hand-made fixture's: nothing carries it to the page
    expect('agent' in d).toBe(false);
  });

  it('the graph draws the chain lit-able in order, the context nodes faint (from the run\'s own mini graph, R1 S6), and invents no node', async () => {
    const b = createFixtureBackend();
    const d = await sample();
    const ids = miniIds(await b.replay('fixture-owners-1'));
    for (const dot of d.dots) expect(ids.has(dot.id), dot.id).toBe(true);
    expect(d.dots.filter((x) => x.chain !== null).map((x) => x.chain)).toEqual([0, 1, 2]);
    expect(d.lines.filter((l) => l.chain !== null).length).toBe(2);
    expect(d.dots.filter((x) => x.chain === null).length).toBeLessThanOrEqual(4);
  });

  it('with no mini graph the chain still draws; a run with no chain card or no query gives null', async () => {
    const b = createFixtureBackend();
    const run = await b.replay('fixture-owners-1');
    expect(diagramData({ ...run, ui: { ...run.ui, components: run.ui.components.filter((c) => c.kind !== 'mini_graph') } })!.dots.length).toBe(3);
    expect(diagramData({ ...run, ui: { ...run.ui, components: run.ui.components.filter((c) => c.kind !== 'chain_card') } })).toBeNull();
    expect(diagramData({ ...run, ui: { ...run.ui, components: run.ui.components.filter((c) => c.kind !== 'cypher_block') } })).toBeNull();
  });

  it('R1 S6: the demo recording (demo-owners.json, the query make verify runs) gives the lead chain ending at c:ZZ030010 and at most 4 context dots, all in its mini graph', () => {
    const run = structuredClone(demoOwners) as unknown as AgentRun;
    const d = diagramData(run)!;
    const chain = d.dots.filter((x) => x.chain !== null).sort((a, b) => a.chain! - b.chain!).map((x) => x.id);
    expect(chain.at(-1)).toBe('c:ZZ030010');
    expect(chain).toEqual(['p:W0001', 'c:ZZ030008', 'c:ZZ030010']);
    const context = d.dots.filter((x) => x.chain === null);
    expect(context.length).toBeGreaterThan(0);
    expect(context.length).toBeLessThanOrEqual(4);
    const ids = miniIds(run);
    for (const dot of d.dots) expect(ids.has(dot.id), dot.id).toBe(true);
    for (const l of d.lines) expect(ids.has(l.a) && ids.has(l.b), l.id).toBe(true);
    expect(d.question).toBe('Who controls Brindle Property Ltd?');
  });
});

describe('the timeline (pure)', () => {
  const plan = planFor(36, 87, 3);

  it('HOW-PACE (a): the steps start in order and the whole run takes about 3.2 s (the recorded example), about 4 s at most for a long one', () => {
    const [s1, s2, s3, s4, s5] = plan.starts;
    expect(s1).toBe(0);
    expect(s2).toBe(Math.min(36 * PACE.qChar, PACE.qMax) + PACE.qHold);
    expect(s3).toBe(s2 + Math.min(87 * PACE.cyChar, PACE.cyMax) + PACE.cyHold);
    expect(s4).toBe(s3 + PACE.relate);
    expect(s5).toBe(s4 + 3 * PACE.node + PACE.graphHold);
    expect(plan.end).toBe(s5 + PACE.card);
    // owner HOW-PACE (a), 18 Nov: about x1.4 slower than the 2.3 s run (2306 ms), still one run: 3216 ms for the recorded example
    expect(plan.end).toBe(3216);
    expect(plan.end).toBeGreaterThanOrEqual(3000);
    expect(plan.end).toBeLessThanOrEqual(3400);
    // a long question and a long query are capped, so a longer record still plays in about 4 s (five chain nodes)
    expect(planFor(90, 600, 5).end).toBeLessThanOrEqual(4100);
  });

  it('HOW-PACE (a): every PACE value is the old one times about 1.4, and the style sheet runs its step motion at the same factor', () => {
    // the pace before HOW-PACE (the 2.3 s run), kept here so the factor is pinned value by value
    const OLD = { qChar: 14, qMax: 600, qHold: 80, cyChar: 6, cyMax: 700, cyHold: 80, relate: 240, node: 140, graphHold: 80, card: 380 };
    expect(Object.keys(PACE).sort()).toEqual(Object.keys(OLD).sort());
    for (const [k, v] of Object.entries(OLD)) {
      const f = PACE[k as keyof typeof PACE] / v;
      expect(f, k).toBeGreaterThanOrEqual(1.33);
      expect(f, k).toBeLessThanOrEqual(1.45);
    }
    const css = readFileSync(new URL('diagram.css', new URL('.', import.meta.url)), 'utf-8');
    expect(css).toMatch(/\.dg \{[^}]*--dg-pace:\s*1\.4;/);
  });

  it('HOW-PACE (b): the card shows its loading skeleton only while steps 1 to 4 play, never before the run, at the card or after', () => {
    expect(cardLoading(IDLE)).toBe(false);
    for (const t of [0, plan.starts[1], plan.starts[2], plan.starts[3], plan.starts[4] - 1]) expect(cardLoading(frameAt(t, plan)), String(t)).toBe(true);
    expect(cardLoading(frameAt(plan.starts[4], plan))).toBe(false);
    expect(cardLoading(finalFrame(plan))).toBe(false);
  });

  it('frames: idle before the run, the question types first, then the Cypher, then the nodes light one by one, then the final state', () => {
    expect(IDLE).toEqual({ step: 0, q: 0, cy: 0, lit: 0 });
    expect(frameAt(0, plan)).toEqual({ step: 1, q: 0, cy: 0, lit: 0 });
    expect(frameAt(plan.starts[1] - PACE.qHold - 1, plan).q).toBeGreaterThan(30);
    expect(frameAt(plan.starts[1] - 1, plan)).toMatchObject({ step: 1, q: 36, cy: 0 });
    expect(frameAt(plan.starts[1] + 20, plan)).toMatchObject({ step: 2 });
    expect(frameAt(plan.starts[1] + 20, plan).cy).toBeGreaterThan(0);
    expect(frameAt(plan.starts[2] - 1, plan)).toMatchObject({ step: 2, cy: 87 });
    expect(frameAt(plan.starts[2], plan)).toMatchObject({ step: 3, cy: 87, lit: 0 });
    expect(frameAt(plan.starts[3], plan).lit).toBe(1);
    expect(frameAt(plan.starts[3] + PACE.node, plan).lit).toBe(2);
    expect(frameAt(plan.starts[3] + 9 * PACE.node, plan).lit).toBe(3);
    expect(frameAt(plan.starts[4], plan).step).toBe(5);
    expect(frameAt(plan.end, plan)).toEqual(finalFrame(plan));
    expect(finalFrame(plan)).toEqual({ step: 6, q: 36, cy: 87, lit: 3 });
  });

  it('RV13: every one of the five steps, the card included, waits as a silhouette, then lights, then is done: wait comes first for each', () => {
    const order = (i: number): string[] => {
      const seen: string[] = [];
      for (const t of [-1, ...Array.from({ length: plan.end + 20 }, (_, k) => k)]) {
        const f = t < 0 ? IDLE : frameAt(t, plan);
        const s = f.step > i ? 'done' : f.step === i ? 'on' : 'wait';
        if (seen[seen.length - 1] !== s) seen.push(s);
      }
      return seen;
    };
    for (const i of [1, 2, 3, 4, 5]) expect(order(i), `step ${i}`).toEqual(['wait', 'on', 'done']);
  });

  it('typing never changes the text: every cut of the tokens joins back to the same Cypher', () => {
    const text = 'MATCH p = (x:Person)-[:CONTROLS*1..8]->(c:Company)\nWHERE c.id IN $ids\nRETURN p LIMIT 1001';
    const tokens = tokenizeCypher(text);
    for (let n = 0; n <= text.length; n += 7) {
      const runs = splitTyped(tokens, n);
      expect(runs.map((r) => r.text).join('')).toBe(text);
      expect(runs.filter((r) => r.typed).map((r) => r.text).join('')).toBe(text.slice(0, n));
    }
  });
});

describe('the component: plays once in view, Replay plays again, calm shows the end at once', () => {
  let undo: (() => void) | null = null;
  let seen: ((entries: { isIntersecting: boolean }[]) => void) | null = null;
  let threshold: number | number[] | undefined;
  let rootMargin: string | undefined;
  let watched: FakeElement | null = null;
  let clock = 0;
  const g = globalThis as Record<string, unknown>;
  const saved = { io: g['IntersectionObserver'], perf: g['performance'] };
  beforeEach(() => {
    undo = installDom();
    clock = 0;
    g['IntersectionObserver'] = class {
      constructor(cb: (e: { isIntersecting: boolean }[]) => void, o?: { threshold?: number | number[]; rootMargin?: string }) { seen = cb; threshold = o?.threshold; rootMargin = o?.rootMargin; }
      observe(el: FakeElement) { watched = el; }
      disconnect() {}
    };
    g['performance'] = { now: () => clock };
    g['requestAnimationFrame'] = (fn: (t: number) => void) => setTimeout(() => fn(clock), 0) as unknown as number;
    g['cancelAnimationFrame'] = (id: number) => clearTimeout(id);
  });
  afterEach(() => {
    undo?.(); undo = null; seen = null; watched = null; threshold = undefined; rootMargin = undefined;
    g['IntersectionObserver'] = saved.io;
    g['performance'] = saved.perf;
  });

  const draw = async (data: DiagramData, more: Record<string, unknown> = {}) => {
    const root = await mount(h(Diagram, { data, real: false, health: null, hub: createActionHub({ graph: null, base: EMPTY_SYNC }), ...more }));
    await act(async () => { await tick(5); });
    return root;
  };
  const at = async (ms: number) => { clock = ms; await act(async () => { await tick(5); }); };
  const now = (root: FakeElement) => Number(root.byAttr('data-diagram')[0]!.getAttribute('data-step-now'));
  const win = () => (globalThis as unknown as { window: EventTarget }).window;
  // the reader scrolls (a scroll event) and the steps list is in the middle band of the screen (the observer's callback)
  const scrolled = () => { win().dispatchEvent(new Event('scroll')); };
  const inBand = async (on = true) => { await act(async () => { seen!([{ isIntersecting: on }]); await tick(5); }); };
  const reach = async () => { scrolled(); await inBand(); };

  it('waits at the start until it scrolls into view, then runs to the final state, once', async () => {
    const data = await sample();
    const plan = planFor(data.question.length, data.query.text.length, data.chain.length);
    const root = await draw(data);
    // RV13: before the run every step, the first and the card too, is a dimmed silhouette
    expect(now(root)).toBe(0);
    expect(root.byAttr('data-step').map((e) => e.getAttribute('data-state'))).toEqual(['wait', 'wait', 'wait', 'wait', 'wait']);
    expect(root.byAttr('data-card-on').length).toBe(0);
    expect(root.byAttr('data-art').map((e) => e.getAttribute('data-art'))).toEqual(['ask', 'cypher', 'relate', 'graph', 'card']);
    // the whole question is in the DOM before a single character is "typed"
    expect(root.byAttr('data-question')[0]!.text).toContain(data.question);
    await reach();
    await at(1);
    expect(root.byAttr('data-step', 'ask')[0]!.getAttribute('data-state')).toBe('on');
    expect(root.byAttr('data-step', 'card')[0]!.getAttribute('data-state')).toBe('wait');
    await at(plan.starts[2] + 1);
    expect(now(root)).toBe(3);
    expect(root.byAttr('data-step', 'cypher')[0]!.getAttribute('data-state')).toBe('done');
    await at(plan.end + 1);
    expect(now(root)).toBe(6);
    for (const s of root.byAttr('data-step')) expect(s.getAttribute('data-state')).toBe('done');
    expect(root.byAttr('data-card-on').length).toBe(1);
  });

  it('HOW-PACE (b): the card silhouette is a loading skeleton (text bars and a small chain), it shimmers while steps 1 to 4 play, and hands over to the real card at step 5', async () => {
    const data = await sample();
    const plan = planFor(data.question.length, data.query.text.length, data.chain.length);
    const root = await draw(data);
    const card = () => root.byAttr('data-art', 'card')[0]!;
    const skel = card().byAttr('data-skel')[0]!;
    expect(skel.getAttribute('aria-hidden')).toBe('true');
    expect(skel.byAttr('data-skel-bar').length).toBeGreaterThanOrEqual(3);
    expect(skel.byAttr('data-skel-graph').length).toBe(1);
    expect(skel.byAttr('data-skel-node').length).toBe(3);
    expect(skel.text.trim()).toBe(''); // no words: it reads as loading, never as content
    expect(card().getAttribute('data-loading')).toBeNull(); // before the run: a still silhouette
    await reach();
    for (const t of [1, plan.starts[1] + 1, plan.starts[2] + 1, plan.starts[3] + 1]) {
      await at(t);
      expect(card().getAttribute('data-loading'), String(t)).not.toBeNull();
      expect(card().getAttribute('data-card-on'), String(t)).toBeNull();
    }
    await at(plan.starts[4] + 1);
    expect(card().getAttribute('data-loading')).toBeNull();
    expect(card().getAttribute('data-card-on')).not.toBeNull();
    await at(plan.end + 1);
    expect(card().getAttribute('data-loading')).toBeNull();
  });

  it('the graph engine shows an accessible Relate lockup and keeps the facts under the card', async () => {
    const data = await sample();
    const b = withDoor(createFixtureBackend(), 'site');
    const health = await b.health();
    const root = await mount(h(Diagram, { data, real: true, health, hub: createActionHub({ graph: null, base: EMPTY_SYNC }) }));
    await act(async () => { await tick(5); });
    const art = root.byAttr('data-art', 'relate')[0]!;
    expect(art.byAttr('data-relate-logo')[0]!.getAttribute('aria-label')).toBe('Relate by Neo4j');
    expect(art.text.trim()).toBe('');
    expect(art.byAttr('data-fact').length + art.byAttr('data-store-sha').length).toBe(0);
    expect(root.byAttr('data-step', 'relate')[0]!.byAttr('data-store-sha').length).toBe(0);
    const facts = root.byAttr('data-facts')[0]!; // its own row under the card
    expect(facts.byAttr('data-fact', 'counts')[0]!.text).toMatch(/In the store: \d+ companies, \d+ control links/);
    expect(facts.byAttr('data-store-sha')[0]!.text).toContain(health.store.sha.slice(0, 12));
    const order = root.byAttr('data-steps').map((e) => e.getAttribute('data-steps'));
    expect(order).toEqual(['first', 'last']);
  });

  it('OWNER-1002: step 3 shows the official Relate lockup alone: the Neo4j logo left the section for Credits and stack', async () => {
    const root = await draw(await sample());
    const art = root.byAttr('data-art', 'relate')[0]!;
    const relate = art.byAttr('data-relate-logo')[0]!;
    expect(relate.getAttribute('role')).toBe('img');
    expect(relate.getAttribute('aria-label')).toBe('Relate by Neo4j');
    expect(relate.style['cssText']).toContain('relate-lockup-light.svg');
    expect(art.byTag('img').length).toBe(0);
    expect(art.text.trim()).toBe('');
    // nowhere in the section: no image, no file name, no Neo4j word beside the lockup
    expect(root.byTag('img').filter((i) => /neo4j/i.test(`${i.getAttribute('src')} ${i.getAttribute('alt')}`)).length).toBe(0);
  });

  it('HOW-SCROLL: it watches the list of the first four steps in a middle band of the screen, not by a share of the list, so a phone (a very tall list) still starts it', async () => {
    await draw(await sample());
    expect(watched?.getAttribute('data-steps')).toBe('first');
    // threshold 0 with a band cut from the top and bottom: any part of the list inside the band counts, however tall the list is
    expect(Number(threshold)).toBe(0);
    const [top, right, bottom, left] = (rootMargin ?? '').split(/\s+/);
    expect(parseFloat(top ?? '')).toBeLessThanOrEqual(-30);
    expect(parseFloat(bottom ?? '')).toBeLessThanOrEqual(-30);
    expect(top?.endsWith('%')).toBe(true);
    expect(bottom?.endsWith('%')).toBe(true);
    expect([parseFloat(right ?? ''), parseFloat(left ?? '')]).toEqual([0, 0]);
  });

  it('HOW-SCROLL: part of the list already in the band at page load does not start it; the first scroll does', async () => {
    const data = await sample();
    const plan = planFor(data.question.length, data.query.text.length, data.chain.length);
    const root = await draw(data);
    await inBand(); // a 1440 desktop: the observer reports it in view at load, nobody has scrolled
    await at(1);
    await at(plan.end + 1);
    expect(now(root)).toBe(0);
    expect(root.byAttr('data-step').map((e) => e.getAttribute('data-state'))).toEqual(['wait', 'wait', 'wait', 'wait', 'wait']);
    expect(root.byAttr('data-card-on').length).toBe(0);
    clock = 1000;
    await act(async () => { scrolled(); await tick(5); });
    await at(1001);
    expect(root.byAttr('data-step', 'ask')[0]!.getAttribute('data-state')).toBe('on');
    await at(1000 + plan.end + 1);
    expect(now(root)).toBe(6);
  });

  it('HOW-SCROLL: a scroll while the list is outside the band does not start it; it starts when the list then enters the band', async () => {
    const root = await draw(await sample());
    await inBand(false);
    scrolled();
    scrolled();
    await at(1);
    expect(now(root)).toBe(0);
    await inBand(true);
    await at(2);
    expect(now(root)).toBeGreaterThan(0);
  });

  it('HOW-SCROLL: a scroll is remembered when the plan changes before the first run: the watcher is set up again and the list entering the band then plays without another scroll', async () => {
    const data = await sample();
    const hub = createActionHub({ graph: null, base: EMPTY_SYNC });
    const root = await draw(data);
    await inBand(false);
    scrolled(); // the reader has scrolled, the list is not in the band yet
    const first = seen;
    // a different plan (a longer question) re-runs the watcher effect with a fresh observer
    await act(async () => { render(h(Diagram, { data: { ...data, question: `${data.question} And who stands behind them?` }, real: false, health: null, hub }), root as unknown as Element); await tick(5); });
    expect(seen).not.toBe(first); // a new observer, so the effect did run again
    await at(1);
    expect(now(root)).toBe(0);
    await inBand(true); // no scroll event after the change
    await at(2);
    expect(now(root)).toBeGreaterThan(0);
  });

  it('HOW-SCROLL: it plays once: more scrolling after the run does not start it again, and Replay still does', async () => {
    const data = await sample();
    const plan = planFor(data.question.length, data.query.text.length, data.chain.length);
    const root = await draw(data);
    await reach();
    await at(plan.end + 1);
    expect(now(root)).toBe(6);
    scrolled();
    await inBand();
    await at(plan.end + 2);
    expect(now(root)).toBe(6); // not reset to step 1
    clock = plan.end + 100;
    await act(async () => { root.byAttr('data-control', 'replay')[0]!.click(); await tick(5); });
    expect(now(root)).toBe(1);
  });

  it('Replay starts again from step 1', async () => {
    const data = await sample();
    const plan = planFor(data.question.length, data.query.text.length, data.chain.length);
    const root = await draw(data);
    await reach();
    await at(plan.end + 1);
    expect(now(root)).toBe(6);
    const start = plan.end + 100;
    clock = start;
    await act(async () => { root.byAttr('data-control', 'replay')[0]!.click(); await tick(5); });
    expect(now(root)).toBe(1);
    expect(root.byAttr('data-step', 'card')[0]!.getAttribute('data-state')).toBe('wait');
    await at(start + plan.end + 1);
    expect(now(root)).toBe(6);
  });

  it('R1 S6: onInView fires once, when the run would start (in the band after a scroll), not at load and not again', async () => {
    const onInView = vi.fn();
    const root = await draw(await sample(), { onInView });
    await inBand(); // in the band at load, nobody has scrolled
    expect(onInView).not.toHaveBeenCalled();
    await act(async () => { scrolled(); await tick(5); });
    expect(onInView).toHaveBeenCalledTimes(1);
    expect(now(root)).toBeGreaterThan(0);
    scrolled();
    await inBand();
    expect(onInView).toHaveBeenCalledTimes(1);
  });

  it('R1 S6: under reduced motion the diagram is calm at once, and onInView still fires when it scrolls into the band', async () => {
    undo?.();
    undo = installDom({ reduced: true });
    const onInView = vi.fn();
    const root = await draw(await sample(), { onInView });
    expect(now(root)).toBe(6);
    expect(onInView).not.toHaveBeenCalled();
    await reach();
    expect(onInView).toHaveBeenCalledTimes(1);
    expect(now(root)).toBe(6);
  });

  it('reduced motion: the final state at once, no Replay button', async () => {
    undo?.();
    undo = installDom({ reduced: true });
    const data = await sample();
    const root = await draw(data);
    expect(now(root)).toBe(6);
    expect(root.byAttr('data-diagram')[0]!.getAttribute('data-motion')).toBe('calm');
    expect(root.byAttr('data-control', 'replay')[0]!.getAttribute('hidden')).not.toBeNull();
  });
});

describe('G18: step 3 shows no processing cue', () => {
  it('no pulse rings in the markup or the style: the tile turns on like the other steps', () => {
    const here = new URL('.', import.meta.url);
    const tsx = readFileSync(new URL('Diagram.tsx', here), 'utf-8');
    const css = readFileSync(new URL('diagram.css', here), 'utf-8');
    expect(tsx).not.toMatch(/dg-ring"|dg-ring-2/);
    expect(css).not.toMatch(/dg-pulse|\.dg-ring[\s{,-]/);
    expect(tsx.split('\n').slice(0, 3).join(' ')).not.toMatch(/Relate runs it|one recorded answer|pulse/i);
  });
});

// R1 S6, truth (R4, owner #870): with a Home run the label says what the run is. Relate words and ms only when Relate really ran it in the tab.
describe('the run line (R1 S6)', () => {
  let undo: (() => void) | null = null;
  beforeEach(() => { undo = installDom(); });
  afterEach(() => { undo?.(); undo = null; });
  const T = uiText.landing.how;
  const demo = () => diagramData(structuredClone(demoOwners) as unknown as AgentRun)!;
  const draw = async (run?: unknown, health: unknown = null) => {
    const root = await mount(h(Diagram, { data: demo(), real: false, health, hub: createActionHub({ graph: null, base: EMPTY_SYNC }), run } as never));
    await act(async () => { await tick(5); });
    return root;
  };
  const label = (root: FakeElement) => root.byAttr('data-diagram-label')[0]!;

  // R1-DESIGN S6 said "A recorded run of this query": "recorded run" is what the FX0 MUST-2 guard (chat/workedExamples.test.ts) forbids, so "result"
  it('the copy (R1-DESIGN S6, "run" read "result" for the FX0 MUST-2 guard)', () => {
    expect(T.recorded).toBe('A recorded result of this query. make verify runs it in the terminal.');
    expect(T.live).toBe('Relate ran this query in your tab: {rows} paths, {ms}\u00a0ms.');
    expect(T.starting).toBe('A recorded result of this query. Relate is starting in your tab.');
  });

  it('with a run (the worked example recorded on the demo data) the card says the demo data, never "an earlier small example set"; without, the hand-made words', async () => {
    const withRun = await draw({ kind: 'recorded' });
    expect(withRun.byAttr('data-owner-label').length).toBe(1);
    expect(withRun.byAttr('data-diagram')[0]!.text).not.toMatch(/earlier small example set/);
    expect(withRun.byAttr('data-owner-label')[0]!.text).toMatch(/in the demo data\)$/);
    const hand = await mount(h(Diagram, { data: (await sample()), real: false, health: null, hub: createActionHub({ graph: null, base: EMPTY_SYNC }) }));
    await act(async () => { await tick(5); });
    expect(hand.byAttr('data-owner-label')[0]!.text).toMatch(/in an earlier small example set\)$/);
  });

  it('no run (the hand-made example): the hand-made label, no run line', async () => {
    const root = await draw();
    expect(label(root).text).toBe(P.landing.how.example);
    expect(root.byAttr('data-how-run').length).toBe(0);
  });

  it.each([
    ['recorded', T.recorded],
    ['starting', T.starting],
    ['unavailable', T.recorded],
  ])('%s: its words, no Relate-ran words, no ms, no data-relate-run', async (kind, words) => {
    const root = await draw({ kind });
    expect(label(root).text).toBe(words);
    expect(label(root).getAttribute('data-how-run')).toBe(kind);
    expect(root.text).not.toMatch(/Relate ran/);
    expect(root.text).not.toMatch(/\d\s?ms\b/);
    expect(root.byAttr('data-relate-run').length).toBe(0);
    expect(root.byAttr('data-relate-ms').length).toBe(0);
  });

  it('live: Relate ran it, with the rows and Relate\'s own ms (rounded), and the proof attributes', async () => {
    const root = await draw({ kind: 'live', ms: 7.5, rows: 2, counts: null });
    expect(label(root).textContent).toBe('Relate ran this query in your tab: 2 paths, 8\u00a0ms.'); // textContent: .text folds the no-break space
    expect(label(root).getAttribute('data-how-run')).toBe('live');
    expect(label(root).getAttribute('data-relate-run')).toBe('owners');
    expect(label(root).getAttribute('data-relate-ms')).toBe('8');
  });

  it('live under 1 ms says "<1 ms", and data-relate-ms is still a whole number', async () => {
    const root = await draw({ kind: 'live', ms: 0.3, rows: 2, counts: null });
    expect(label(root).textContent).toContain('<1\u00a0ms');
    expect(label(root).getAttribute('data-relate-ms')).toBe('0');
  });

  it('live with counts: the count line shows the figures Relate counted, not Health\'s', async () => {
    const health = { door: 'fixture', store: { sha: 'x', counts: { Company: 1, CONTROLS: 1 } } };
    const root = await draw({ kind: 'live', ms: 3, rows: 2, counts: { companies: 5003, links: 4864 } }, health);
    expect(root.byAttr('data-fact', 'counts')[0]!.text).toBe(fill(P.landing.how.steps.relate.countsDemo, { companies: '5,003', links: '4,864' }));
  });
});
