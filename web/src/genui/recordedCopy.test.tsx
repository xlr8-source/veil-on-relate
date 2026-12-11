// FX0d item 1 (Orbit FX0c ruling (a), FX0 rule 3): the recorded runs were made on an earlier small example set (the hand fixture), not on
// the demo world the site draws. A card that plays one of them says so on every door: "in an earlier small example set", never "in the
// demo data" and never "as filed". The page's own answers (Without AI, worked out on the demo world) keep "in the demo data", true for them.
// The two places that play a recording mark it: the chat's example turns (With AI) and the Landing's "How Relate answers" diagram.
import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import uiText from '../../../contracts/ui_text.json';
import { BackendContext, ThemeContext } from '../app/context';
import { createFixtureBackend } from '../backend/fixture';
import type { Backend } from '../backend/types';
import healthDemo from '../fixtures/health_demo.json';
import healthFixture from '../fixtures/health.json';
import { parseUiPayload, type ChainCard, type UiPayload } from '../contracts/ui';
import { exampleFiles } from '../testing/contracts';
import { withDoor } from '../pages/testkit';
import { createActionHub } from './actions';
import { GenUiPayload } from './render';
import { T } from './strings';
import { FakeElement, graphDouble, installDom, mount, tick } from './testdom';

const build = vi.hoisted(() => ({ target: 'site' as 'site' | 'local' }));
vi.mock('../app/target', async (importOriginal) => ({ ...(await importOriginal<object>()), get TARGET() { return build.target; }, get IS_LOCAL() { return build.target === 'local'; } }));
vi.mock('../graph/GraphPanel', async () => {
  const { useEffect } = await import('preact/hooks');
  const { graphDouble: double } = await import('./testdom');
  return { GraphPanel: (p: { onView?: (v: unknown) => void }) => { useEffect(() => { p.onView?.(double()); }, []); return h('div', { 'data-testid': 'graph-panel' }); } };
});
vi.mock('../home-hero', () => ({ HomeHero: () => h('div', { 'data-hero': 'stub' }) }));

const RECORDED_UBO = "Beneficial owner (by the register's test, in an earlier small example set)"; // AI-T2c (Orbit)
const RECORDED_CONNECTED = 'Connected, in an earlier small example set';
/** The example card names two queries (the owners query, then another): its source line lists both, then where the data is from. */
const RECORDED_SOURCE = 'Source: the owners query, the query, an earlier small example set';
const RECORDED_LABEL = 'Illustrated example, written by hand on an earlier small example set';
const DEMO_UBO = "Beneficial owner (by the register's test, in the demo data)";
/** Words a recorded card must never say: the demo world's name for itself, and any filing claim. */
const FALSE_FOR_RECORDED = /demo data|as filed|Companies House|filed bands/i;

const example = (): UiPayload => parseUiPayload(exampleFiles('ui').find((f) => f.name === 'chain_card.json')!.data);
const chain = (p: UiPayload) => p.components.find((c) => c.kind === 'chain_card' && c.variant === 'owners') as unknown as ChainCard;
const weak = (): UiPayload => {
  const p = example();
  const c = chain(p);
  const w: ChainCard = { ...c, effective: { lo: 1, hi: 2500, text: 'up to 25 percent' }, hops: c.hops.map((x, i) => (i === 0 ? { ...x, edge: { ...x.edge!, lo: 1, hi: 2500, text: 'up to 25 percent' } } : x)) };
  return { ...p, components: [w] };
};

afterEach(() => { build.target = 'site'; });

describe('a recorded card says where it was recorded, on every door', () => {
  let undo = () => {};
  afterEach(() => { undo(); undo = () => {}; });

  async function card(payload: UiPayload, opts: { target: 'site' | 'local'; door: 'fixture' | 'local' | 'site' | null; recorded: boolean }): Promise<FakeElement> {
    build.target = opts.target;
    undo = installDom();
    const hub = createActionHub({ graph: null, base: payload.sync });
    const tree = h(GenUiPayload as never, { payload, hub, applySync: false, recorded: opts.recorded } as never);
    const root = await mount(opts.door === null ? tree : h(BackendContext.Provider, { value: withDoor(createFixtureBackend(), opts.door) }, tree));
    await act(async () => { await tick(10); });
    return root;
  }
  const doors = [
    ['site build, fixture door (the site today)', 'site', 'fixture'],
    ['site build, site door', 'site', 'site'],
    ['local build, local runtime store door', 'local', 'local'],
    ['no app around the card', 'site', null],
  ] as const;

  it.each(doors)('%s: both kickers and the source line name the earlier small example set', async (_n, target, door) => {
    const root = await card(example(), { target, door, recorded: true });
    expect(root.byAttr('data-owner-label')[0]!.text).toBe(RECORDED_UBO);
    expect(root.byAttr('data-source')[0]!.text).toBe(RECORDED_SOURCE);
    expect(root.text).not.toMatch(FALSE_FOR_RECORDED);
    undo();
    const w = await card(weak(), { target, door, recorded: true });
    expect(w.byAttr('data-owner-label')[0]!.text).toBe(RECORDED_CONNECTED);
    expect(w.text).not.toMatch(FALSE_FOR_RECORDED);
  });

  it('the same card, not recorded, on the demo world keeps "in the demo data" (the page works it out on that data)', async () => {
    const root = await card(example(), { target: 'site', door: 'fixture', recorded: false });
    expect(root.byAttr('data-owner-label')[0]!.text).toBe(DEMO_UBO);
    expect(root.byAttr('data-source')[0]!.text).toBe('Source: the owners query, the query, demo data');
  });

  it('the words are the contract\'s (the voice test holds every card label to it)', () => {
    expect(T.uboKickerRecorded).toBe(RECORDED_UBO);
    expect(T.connectedKickerRecorded).toBe(RECORDED_CONNECTED);
    expect(T.sourceRecorded).toBe('an earlier small example set');
    const g = uiText.genui as Record<string, unknown>;
    expect(g['owners_kicker_recorded']).toBe(RECORDED_UBO);
    expect(g['connected_kicker_recorded']).toBe(RECORDED_CONNECTED);
    expect(g['source_recorded']).toBe('an earlier small example set');
  });
});

// FX0f (FX0 review2 MUST-1): the answer card's verdict chip said "Backed by the register" on a worked example. The example was written by hand
// on an earlier small example set: no register backs it. A played example's chips use the recorded twins (contract claims_recorded); a real
// run keeps the register words (contract claims). Words: Orbit 19 Nov for "supported"; the other two on the same pattern.
const CLAIMS_RECORDED = {
  supported: 'Example data, not the register',
  unsupported: 'Example data, no record found for this',
  invalid: 'Example data, does not match the record',
} as const;
/** A chip or line that says the register (or a filing) backs a fact: never on a worked example. */
const REGISTER_BACKED = /backed by the register|as filed|Companies House/i;
const answerExample = (): UiPayload => parseUiPayload(exampleFiles('ui').find((f) => f.name === 'answer.json')!.data);

describe('a recorded answer card: its verdict chips say example data, never that the register backs it (FX0f MUST-1)', () => {
  let undo = () => {};
  afterEach(() => { undo(); undo = () => {}; });
  async function card(opts: { target: 'site' | 'local'; door: 'fixture' | 'local' | 'site' | null; recorded: boolean }): Promise<FakeElement> {
    build.target = opts.target;
    undo = installDom();
    const payload = answerExample();
    const hub = createActionHub({ graph: null, base: payload.sync });
    const tree = h(GenUiPayload as never, { payload, hub, applySync: false, recorded: opts.recorded } as never);
    const root = await mount(opts.door === null ? tree : h(BackendContext.Provider, { value: withDoor(createFixtureBackend(), opts.door) }, tree));
    await act(async () => { await tick(10); });
    return root;
  }
  const doors = [
    ['site build, fixture door (the site today)', 'site', 'fixture'],
    ['site build, site door', 'site', 'site'],
    ['local build, local runtime store door', 'local', 'local'],
    ['no app around the card', 'site', null],
  ] as const;

  it.each(doors)('%s: each verdict shows its recorded twin; nothing in the card says the register backs it', async (_n, target, door) => {
    const r = await card({ target, door, recorded: true });
    const seen = r.byAttr('data-claim').map((li) => [li.getAttribute('data-verdict'), li.byClass('gu-verdict')[0]!.text]);
    expect(seen).toEqual([
      ['supported', CLAIMS_RECORDED.supported], ['supported', CLAIMS_RECORDED.supported],
      ['unsupported', CLAIMS_RECORDED.unsupported], ['invalid', CLAIMS_RECORDED.invalid],
    ]);
    expect(r.text).not.toMatch(REGISTER_BACKED);
    for (const li of r.byAttr('data-claim')) expect(li.byClass('gu-verdict')[0]!.text).toMatch(/^Example data, /);
  });

  it('the same card, not recorded (a real run), keeps the contract\'s register words', async () => {
    const r = await card({ target: 'local', door: 'local', recorded: false });
    const words = r.byAttr('data-claim').map((li) => li.byClass('gu-verdict')[0]!.text);
    expect(words).toEqual([uiText.claims.supported, uiText.claims.supported, uiText.claims.unsupported, uiText.claims.invalid]);
    expect(words[0]).toBe('Backed by this data');
  });

  it('the twins are the contract\'s, one per verdict, and the cards read them from it', () => {
    const c = uiText as unknown as { claims: Record<string, string>; claims_recorded: Record<string, string> };
    expect(Object.keys(c.claims_recorded).sort()).toEqual(Object.keys(c.claims).sort());
    expect(c.claims_recorded).toEqual(CLAIMS_RECORDED);
    expect((T as unknown as { claimsRecorded: unknown }).claimsRecorded).toEqual(CLAIMS_RECORDED);
    for (const w of Object.values(c.claims_recorded)) {
      expect(w).toMatch(/^Example data, /);
      expect(w).not.toMatch(/backed|Companies House|filed|demo data/i);
    }
  });
});

describe('the fact the words rest on: every recorded run was made on the hand fixture, not on the demo world', () => {
  it('each replay names the hand fixture store (its fingerprint), which is not the demo world the site draws', async () => {
    const b = createFixtureBackend({ dataset: 'demo' });
    const index = await b.replays();
    expect(index.items.length).toBeGreaterThan(0);
    for (const item of index.items) {
      const run = await b.replay(item.id);
      // re-recorded on the demo world one day? Then this fails: change the recorded words (genui/strings.ts) with it
      expect(run.replay.store.manifest_sha256, item.id).toBe(healthFixture.store.sha);
      expect(run.replay.store.manifest_sha256, item.id).not.toBe(healthDemo.store.sha);
      expect(run.replay.store.snapshot_name, item.id).toBe('fixture');
    }
    // and the hand fixture is the small set: 6 companies, against the demo world's 5,000
    expect(healthFixture.store.counts.Company).toBeLessThan(10);
    expect(healthDemo.store.counts.Company).toBe(488);  // OWNER-998B: the 800-node cut (was 490)
  });
});

// ---- the two places that play a recording, in the page that holds them -------------------------------------------------------------

let undoDom: (() => void) | null = null;
let root: FakeElement | null = null;
beforeEach(() => { undoDom = null; root = null; });
afterEach(async () => {
  if (root) await act(async () => { render(null, root as unknown as Element); });
  root = null;
  delete (FakeElement.prototype as unknown as { focus?: unknown }).focus;
  vi.useRealTimers();
  undoDom?.();
});

async function explore(backend: Backend): Promise<FakeElement> {
  vi.useFakeTimers();
  undoDom = installDom();
  (FakeElement.prototype as unknown as { focus(): void }).focus = function () {};
  Object.assign(globalThis.window, {
    history: { replaceState() {}, pushState() {} },
    location: { hash: '#/explore' },
    addEventListener() {}, removeEventListener() {},
  });
  const { Explore } = await import('../pages/explore/Explore');
  root = new FakeElement('div', null);
  await act(async () => {
    render(h(BackendContext.Provider, { value: backend }, h(Explore, { speech: null })), root as unknown as Element);
    await vi.advanceTimersByTimeAsync(50);
  });
  await act(async () => { await vi.advanceTimersByTimeAsync(50); });
  return root;
}
async function pick(r: FakeElement, i: number): Promise<FakeElement> {
  await act(async () => { r.byAttr('data-chat', 'chip')[i]!.click(); await vi.advanceTimersByTimeAsync(5000); });
  await vi.dynamicImportSettled();
  await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
  const answers = r.byAttr('data-chat', 'turn').filter((t) => t.getAttribute('data-role') === 'answer');
  return answers[answers.length - 1]!;
}

describe('Ask: the demo ownership capture when the runtime cannot start', () => {
  it('labels the fallback and identifies the actual demo data without claiming a live run', async () => {
    const r = await explore(createFixtureBackend({ dataset: 'demo' }));
    const turn = await pick(r, 0);
    expect(turn.byAttr('data-chat', 'example')[0]!.text).toBe('Worked example · Recorded in Relate (tab unavailable)');
    expect(turn.byAttr('data-owner-label')[0]!.text).toBe(DEMO_UBO);
    const source = turn.byAttr('data-source').map((s) => s.text);
    expect(source.length).toBeGreaterThan(0);
    expect(source.join('\n')).toContain('the owners query');
    expect(turn.text).not.toMatch(/earlier small example set|Relate ran this in your browser tab/);
  });

  it('the answer names a controller in the demo graph and does not claim register backing', async () => {
    const r = await explore(createFixtureBackend({ dataset: 'demo' }));
    const turn = await pick(r, 0);
    // OWNER-1018 P2-1: the first line names the person at the end of the chain, as Trace does for the same company
    expect(turn.byClass('gu-answer-lead')[0]!.text).toContain('Ostrel B. holds control of Brindle Property Ltd through Brindle Group Plc.');
    expect(turn.text).not.toMatch(REGISTER_BACKED);
  });

  it('the model field of a recording ("fixture") and its provider are never shown: not in the turns, not in the panel', async () => {
    const base = createFixtureBackend({ dataset: 'demo' });
    // The committed worked example now records no model and no provider (null: no AI ran). The guard stays live by replaying it with a
    // model name and a provider written in, as an older recording carried them: neither may reach the page.
    expect((await base.replay('demo-owners-1')).replay.model).toBeNull();
    const backend: Backend = {
      ...base,
      replay: async (id) => {
        const real = await base.replay(id);
        return { ...real, replay: { ...real.replay, model: 'fixture', provider: 'anthropic' } };
      },
    };
    const run = await backend.replay('demo-owners-1');
    expect(run.replay.model).toBe('fixture'); // the premise: the recording carries a model name that is no model
    const r = await explore(backend);
    await pick(r, 0);
    await pick(r, 1);
    const panel = r.byAttr('data-chat', 'panel')[0]!;
    expect(panel.byAttr('data-chat', 'turn').length).toBeGreaterThanOrEqual(3);
    expect(panel.text).not.toMatch(/fixture|anthropic|openai|claude|model/i);
  });
});

describe('the Landing: "How Relate answers" replays a recording', () => {
  async function landing(backend: Backend): Promise<FakeElement> {
    undoDom = installDom();
    const { Landing } = await import('../pages/landing/Landing');
    const el = await mount(h(BackendContext.Provider, { value: backend }, h(ThemeContext.Provider, { value: 'light' }, h(Landing as never, {} as never))));
    await act(async () => { await tick(20); });
    return el;
  }

  // R1 S6: the demo door now plays the worked example recorded on the demo data (demo-owners.json); the hand-made example is the other doors'
  it('the hand-made example: its label and its card say it was made on an earlier small example set; no "demo data" in the diagram', async () => {
    const el = await landing(createFixtureBackend());
    const dg = el.byAttr('data-diagram')[0]!;
    expect(dg.byAttr('data-diagram-label')[0]!.text).toBe(RECORDED_LABEL);
    expect(dg.byAttr('data-owner-label')[0]!.text).toBe(RECORDED_UBO);
    expect(dg.text).not.toMatch(/demo data|as filed/i);
    expect(el.text).not.toMatch(/fixture/i);
  });

  it('R1 S6, the demo door: the worked example recorded on the demo data; its label says recorded and its card says the demo data, never the earlier set', async () => {
    const el = await landing(createFixtureBackend({ dataset: 'demo', loadDemo: async () => ({ nodes: [], edges: [] }) }));
    const dg = el.byAttr('data-diagram')[0]!;
    expect(dg.byAttr('data-diagram-label')[0]!.text).toBe(uiText.landing.how.recorded);
    expect(dg.byAttr('data-owner-label')[0]!.text).toBe(uiText.genui.owners_kicker_demo);
    expect(dg.text).not.toMatch(/earlier small example set|as filed/i);
    expect(el.text).not.toMatch(/fixture/i);
  });
});
