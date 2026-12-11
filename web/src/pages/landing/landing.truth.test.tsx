// Every Landing claim is true for the door that serves the page (rulings T6, T7, G5, G10, copy M1, M2, M4, M7, S2, S3, S5-S8).
// One block per door: fixture (the site build today, a recorded demo), unknown (Health not back yet: counts as fixture), local and site
// (the local runtime store). Claims that need it show there; fixture wording never claims a live run or a canned timing.
import { h } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BackendContext, ThemeContext } from '../../app/context';
import { createFixtureBackend } from '../../backend/fixture';
import type { Backend } from '../../backend/types';
import { FakeElement, installDom, mount, tick } from '../../genui/testdom';
import uiText from '../../../../contracts/ui_text.json';
import { P } from '../shared/strings';
import { voiceViolations, withDoor } from '../testkit';

vi.mock('../../home-hero', () => ({ HomeHero: () => h('div', { 'data-hero': 'stub', role: 'img', 'aria-label': 'Preview' }) }));
// R1 S6: Home's run of the worked example, set by the test (useHomeRun.test.tsx covers the hook itself); what the page was asked with is kept
const home = vi.hoisted(() => ({ run: { kind: 'recorded' } as any, calls: [] as [boolean, unknown][] }));
vi.mock('./useHomeRun', () => ({ useHomeRun: (inView: boolean, health: unknown) => { home.calls.push([inView, health]); return home.run; } }));
const { Landing } = await import('./Landing');

let undo: (() => void) | null = null;
beforeEach(() => { undo = installDom(); home.run = { kind: 'recorded' }; home.calls = []; });
afterEach(() => { undo?.(); undo = null; });

async function open(backend: Backend): Promise<FakeElement> {
  const root = await mount(h(BackendContext.Provider, { value: backend }, h(ThemeContext.Provider, { value: 'light' }, h(Landing as never, {} as never))));
  await act(async () => { await tick(20); });
  return root;
}
const unknown = (): Backend => { const b = createFixtureBackend(); b.health = () => new Promise(() => {}); return b; };
const L = P.landing;

/** Phrases that are false on the fixture door (T7 and the copy report), checked against the whole rendered page. */
const FIXTURE_FALSE = [
  /ships? in the page(?! today)/i, /under every answer/i, /store is a file/i, /run(s)? just now/i, /\bas filed\b/i,
  /real (Relate )?quer/i, /\b\d+ ?ms\b/, /on your machine/i, /UK company/i, /filings behind it/i,
];
// "You asked" on the recorded card (M6) is lane chat's: it words the card from hub.hasGraph === false (see the todo at the end).

describe.each([
  ['fixture', () => createFixtureBackend()],
  ['unknown (Health not back yet)', unknown],
])('the %s door: a recorded demo on sample data', (_name, make) => {
  it('says what it is, and makes none of the real-store claims', async () => {
    const root = await open(make());
    const t = root.text;
    expect(root.byAttr('id', 'section-how')[0]!.text).toBe('Follow an ownership answer');
    for (const re of FIXTURE_FALSE) expect(t, String(re)).not.toMatch(re);
    expect(root.byAttr('data-relate').length).toBe(0); // no elapsed time from a hand-made fixture (G18)
    expect(root.byAttr('data-store-sha').length).toBe(0); // S2: the fixture sha matches no file
  });

  it('headline both doors; the demo sub and the S7 placeholder; no "UK company", no "filings behind it"', async () => {
    const root = await open(make());
    expect(root.byTag('h1')[0]!.text).toBe('Ask who controls a company. Follow the chain.');
    expect(root.text).toContain(L.subDemo);
    expect(root.text).not.toContain(L.sub);
    expect(root.byTag('input')[0]!.getAttribute('placeholder')).toBe('Try: Who controls Eddy Park Health Ltd?'); // FX0c: a demo-world company
    expect(root.byAttr('role', 'search')[0]!.getAttribute('aria-label')).toBe('Ask a question. The answer opens in Explore.');
  });

  it('M1 credits: the demo Relate line; the packages the page ships, then the tools it is built and tested with; no relate-wasm tile (RV14)', async () => {
    const root = await open(make());
    const credits = root.byAttr('data-section', 'credits')[0]!;
    // Orbit FX0 MUST-2 (the demo's AI answers are hand-written worked examples) and OWNER-1018 P2-3 (Home says Relate runs in the tab on Explore)
    expect(credits.text).toContain('The graph engine VEIL is built on. On Explore, Trace runs on Relate in your browser tab once it has started. This demo shows worked examples.');
    const page = credits.byAttr('data-wall', 'page')[0]!;
    expect(page.text).toContain('These packages ship in the page today. Each keeps its own licence.');
    expect(page.byAttr('data-stack', '@relate/relate-wasm').length).toBe(0);
    expect(credits.byAttr('data-wall', 'later').length).toBe(0);
    expect(credits.byAttr('data-stack', '@relate/relate-wasm').length).toBe(0);
    expect(credits.text).not.toContain('The local and tab builds also use:');
    expect(credits.text).not.toContain('local and tab builds');
    expect(credits.byAttr('data-wall', 'tools')[0]!.text).toContain('Built and tested with:');
    expect(credits.byAttr('data-wall').map((w) => w.getAttribute('data-wall'))).toEqual(['page', 'tools']);
  });

  it('the Relate step says what Relate is and where it runs on Explore, not that this page ran the example; counts only once Health is known, under the card (STEP3-LOGO)', async () => {
    const root = await open(make());
    if (_name !== 'fixture') { // R1 S6: with Health not back, the example waits (it is picked by the door), so no step and no counts yet
      expect(root.byAttr('data-diagram').length).toBe(0);
      expect(root.byAttr('data-fact', 'counts').length).toBe(0);
      return;
    }
    const relate = root.byAttr('data-step', 'relate')[0]!;
    expect(relate.text).toContain('Relate is the embedded graph engine. On Explore it runs in your browser tab once it has started.'); // OWNER-1018 P2-3
    expect(relate.text).not.toContain('local build'); // the demo door's step no longer sends the reader to a build that is not this page
    expect(relate.byAttr('data-fact', 'counts').length).toBe(0); // STEP3-LOGO: the art is the logo alone; the counts moved under the card
    if (_name === 'fixture') expect(root.byAttr('data-facts')[0]!.byAttr('data-fact', 'counts')[0]!.text).toMatch(/Sample data: \d+ companies, \d+ control links/);
    else expect(root.byAttr('data-fact', 'counts').length).toBe(0);
  });
});

describe.each(['local', 'site'] as const)('the %s door: the local runtime store serves the page', (door) => {
  it('says what the build is, shows the store fingerprint and no elapsed time, and keeps the claims that are true here', async () => {
    const backend = withDoor(createFixtureBackend(), door);
    const health = await backend.health();
    const root = await open(backend);
    expect(root.byAttr('id', 'section-how')[0]!.text).toBe('Follow an ownership answer');
    expect(root.text).not.toMatch(/recorded (demo|answer)/);
    expect(root.text).toContain(L.sub);
    expect(root.text).not.toContain(L.subDemo);
    // G18: the 9 ms is a hand-made fixture's, so no door shows "Recorded run: ran in Relate, 9 ms" or any elapsed time
    expect(root.byAttr('data-relate').length).toBe(0);
    expect(root.text).not.toContain('Recorded run');
    expect(root.byAttr('data-store-sha')[0]!.text).toContain(health.store.sha.slice(0, 12));
    expect(root.byAttr('data-facts')[0]!.byAttr('data-store-sha').length).toBe(1); // STEP3-LOGO: moved under the card, never dropped
    expect(root.byAttr('data-step', 'relate')[0]!.byAttr('data-store-sha').length).toBe(0);
    expect(root.text).toContain('Relate is the embedded graph engine in the local build.');
    expect(root.text).toContain('The graph engine VEIL is built on. In the repo, Python builds the ownership graph into a Relate store.');
    expect(root.text).toContain(L.credits.relateBody);
    expect(root.text).toContain('Look for the Cypher query on answers about the data.');
    expect(root.byTag('input')[0]!.getAttribute('placeholder')).not.toBe(L.askPlaceholderDemo);
    expect(root.text).not.toMatch(/run(s)? just now|ships with the page/i);
  });
});

describe('the Cypher step is worded by the recorded origin (G10, M7)', () => {
  it('an agent-labelled recorded query (G15, G18): titled "The query", no word of an agent or of Relate running it; the chip says "fixed query"', async () => {
    const root = await open(createFixtureBackend());
    const s = root.byAttr('data-step', 'cypher')[0]!;
    expect(s.getAttribute('data-origin')).toBe('agent');
    expect(s.byTag('h3')[0]!.text).toBe('The query');
    expect(s.text).toContain('A fixed query for this kind of question.');
    expect(s.text).not.toMatch(/agent|Relate (runs|ran)/i);
    expect(s.byAttr('data-origin-chip')[0]!.text).toBe('fixed query');
  });

  it('a fixed (typed) query reads the same: "The query" and the chip "fixed query"', async () => {
    const backend = createFixtureBackend();
    const real = backend.replay.bind(backend);
    backend.replay = async (id) => {
      const r = await real(id);
      for (const c of r.ui.components) if (c.kind === 'cypher_block') for (const q of c.queries) q.origin = 'typed';
      return r;
    };
    const root = await open(backend);
    const s = root.byAttr('data-step', 'cypher')[0]!;
    expect(s.byTag('h3')[0]!.text).toBe('The query');
    expect(s.byAttr('data-origin-chip')[0]!.text).toBe('fixed query');
    expect(root.text).not.toContain('The agent writes');
  });
});

describe('G15: no door says or implies the agent WRITES the Cypher', () => {
  const doors: [string, () => Backend][] = [
    ['fixture', () => createFixtureBackend()],
    ['unknown', unknown],
    ['local', () => withDoor(createFixtureBackend(), 'local')],
    ['site', () => withDoor(createFixtureBackend(), 'site')],
  ];
  it.each(doors)('the rendered Landing, %s door: no "agent writes/wrote/writing", no "writes the Cypher", in text, aria-label, alt or title', async (_n, make) => {
    const root = await open(make());
    const seen: string[] = [root.text];
    for (const n of root.all(() => true)) for (const a of ['aria-label', 'alt', 'title', 'placeholder']) { const v = n.getAttribute(a); if (v) seen.push(v); }
    expect(seen.length).toBeGreaterThan(5);
    for (const t of seen) {
      expect(t).not.toMatch(/agent (writes|wrote|writing)/i);
      expect(t).not.toMatch(/writes the Cypher/i);
    }
  });
  it('the strings themselves: none says the agent writes, and the Cypher step strings pass the voice guide', () => {
    const all: string[] = [];
    const walk = (v: unknown): void => {
      if (typeof v === 'string') all.push(v);
      else if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === 'object') Object.values(v).forEach(walk);
    };
    walk(P);
    for (const t of all) expect(t).not.toMatch(/agent (writes|wrote|writing)|writes the Cypher/i);
    const c = L.how.steps.cypher;
    expect([c.title, c.body, c.chip]).toEqual(['The query', 'A fixed query for this kind of question.', 'fixed query']);
    for (const t of [c.title, c.body, c.chip]) expect(voiceViolations(t), t).toEqual([]);
  });
});


describe('G18: the hand-made diagram is an illustrated example on every door that plays it, and says no more than that', () => {
  // R1 S6: the unknown door (Health not back) waits for Health before it picks an example (see "the unknown door" below)
  const doors: [string, () => Backend][] = [
    ['fixture', () => createFixtureBackend()],
    ['local', () => withDoor(createFixtureBackend(), 'local')],
    ['site', () => withDoor(createFixtureBackend(), 'site')],
  ];
  const everyText = (root: FakeElement): string[] => {
    const seen: string[] = [root.text];
    for (const n of root.all(() => true)) for (const a of ['aria-label', 'alt', 'title', 'placeholder']) { const v = n.getAttribute(a); if (v) seen.push(v); }
    return seen;
  };
  // FX0d: the diagram plays a hand-written example made on the earlier small example set, so its label says that (it said "fictional demo data")
  it.each(doors)('%s door: labelled "Illustrated example, written by hand on an earlier small example set"; no agent picks or chose, no "Relate runs/ran", no "N ms", no "store file"', async (_n, make) => {
    const root = await open(make());
    const dg = root.byAttr('data-diagram')[0]!;
    expect(dg.byAttr('data-diagram-label')[0]!.text).toBe('Illustrated example, written by hand on an earlier small example set');
    expect(L.how.example).toBe('Illustrated example, written by hand on an earlier small example set');
    expect(dg.text).not.toMatch(/\d+ ?ms/);
    expect(dg.byAttr('data-relate').length).toBe(0);
    for (const t of [...everyText(dg), ...everyText(root)]) {
      expect(t).not.toMatch(/agent (picks|picked|chose|chooses|writes|wrote)/i);
      expect(t).not.toMatch(/Relate (runs|ran)/i);
      expect(t).not.toMatch(/store file/i);
    }
    expect(root.text).not.toMatch(/Recorded run/i);
  });
  it.each(doors)('%s door: the step titles are the neutral ones', async (_n, make) => {
    const root = await open(make());
    const titles = root.byAttr('data-diagram')[0]!.byAttr('data-step').map((s) => s.byTag('h3')[0]!.text); // each step's own head
    expect(titles).toEqual(['The question', 'The query', 'The graph engine', 'The chain', 'The card']);
  });
  it('no string on the Landing says "store file" or an agent picks, chose or wrote, or that Relate runs or ran', () => {
    const all: string[] = [];
    const walk = (v: unknown): void => {
      if (typeof v === 'string') all.push(v);
      else if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === 'object') Object.values(v).forEach(walk);
    };
    walk(L);
    for (const t of all) {
      expect(t).not.toMatch(/store file|file fingerprint/i);
      expect(t).not.toMatch(/agent (picks|picked|chose|chooses|writes|wrote)|Relate (runs|ran)/i);
    }
  });
  it.each(doors)('%s door: F2, no hop button and no dead "Show on graph" button in the diagram (the hub has no graph)', async (_n, make) => {
    const root = await open(make());
    const dg = root.byAttr('data-diagram')[0]!;
    expect(dg.byAttr('data-hop').length).toBe(3);
    expect(dg.byAttr('data-control', 'hop').length).toBe(0);
    expect(dg.byAttr('data-control', 'show-on-graph').length).toBe(0);
  });
});

// G18 and truth table row 5: no query runs from any page, on any door, so no Landing text says a query runs or ran, whoever the subject is.
const RUN_QUERY = /\b(runs?|ran)\b[^.]*\bquer|\bquer(y|ies)\b[^.]*\b(runs?|ran)\b/i;
describe('G18: no Landing text says a query runs or ran, on any door', () => {
  const doors: [string, () => Backend][] = [
    ['fixture', () => createFixtureBackend()],
    ['unknown', unknown],
    ['local', () => withDoor(createFixtureBackend(), 'local')],
    ['site', () => withDoor(createFixtureBackend(), 'site')],
  ];
  it.each(doors)('the rendered Landing, %s door: no run-a-query phrase in text, aria-label, alt, title or placeholder', async (_n, make) => {
    const root = await open(make());
    const seen: string[] = [root.text];
    for (const n of root.all(() => true)) for (const a of ['aria-label', 'alt', 'title', 'placeholder']) { const v = n.getAttribute(a); if (v) seen.push(v); }
    expect(seen.length).toBeGreaterThan(5);
    for (const t of seen) expect(t).not.toMatch(RUN_QUERY);
  });
  it('the strings themselves: none says a query runs or ran', () => {
    const all: string[] = [];
    const walk = (v: unknown): void => {
      if (typeof v === 'string') all.push(v);
      else if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === 'object') Object.values(v).forEach(walk);
    };
    walk(P);
    expect(all.length).toBeGreaterThan(40);
    for (const t of all) expect(t).not.toMatch(RUN_QUERY);
  });
  it('one term for the example: no string calls it a recorded answer or a recorded demo; the waiting and failed lines', () => {
    expect(L.how.waiting).toBe('Loading the example.');
    expect(L.how.failed).toBe('The example could not be loaded. Open Explore to ask.');
    for (const t of [L.how.title, L.how.waiting, L.how.failed]) expect(t).not.toMatch(/recorded/i);
  });
});

describe('wording rules', () => {
  it('keeps the fictional-data label independent of the data door', () => {
    expect(P.data_label.tag).toBe('Fictional data');
    expect(P.data_label.short).toContain('invented companies and people');
    expect(P.data_label.long).toContain('Any likeness to a real company or person is chance.');
  });

  it('the credit says it straight: built on Relate for the hackathon; no partnership words anywhere in the Landing strings', () => {
    expect(L.how.kicker).toBe('Built on Relate for the Relate by Neo4j Hackathon');
    const all = JSON.stringify(L);
    expect(all).not.toMatch(/partner|collaborat|together with|supervis|approv|endorse/i);
    expect(L.credits.logosLine).toBe('Logos are trademarks of their owners. Used to credit the tools VEIL is built with.');
  });

  it('every Landing string, both doors, follows the voice guide', () => {
    const all: string[] = [];
    const walk = (v: unknown): void => {
      if (typeof v === 'string') all.push(v);
      else if (Array.isArray(v)) v.forEach(walk);
      else if (v && typeof v === 'object') Object.values(v).forEach(walk);
    };
    walk(L);
    expect(all.length).toBeGreaterThan(40);
    for (const l of all) expect(voiceViolations(l), l).toEqual([]);
  });

  it.todo('after lane chat merges (hub.hasGraph === false): the Landing card says "Asked about" and "Top owner", never "You asked" (M6)');
});

// R1 S6, truth (R4, owner #870): the demo door plays the worked example recorded on the demo store, and Home may run it live on Relate in the
// tab. Relate words ("Relate ran") and data-relate-run="owners" only when the run is live; recorded and starting runs say recorded.
describe('R1 S6: the demo door, Home\'s run of the worked example', () => {
  const demo = (): Backend => createFixtureBackend({ dataset: 'demo', loadDemo: async () => ({ nodes: [], edges: [] }) });
  const T = uiText.landing.how;
  const everyText = (root: FakeElement): string[] => {
    const seen: string[] = [root.text];
    for (const n of root.all(() => true)) for (const a of ['aria-label', 'alt', 'title', 'placeholder']) { const v = n.getAttribute(a); if (v) seen.push(v); }
    return seen;
  };

  it.each(['recorded', 'starting', 'unavailable'])('%s: no "Relate ran", no ms, no data-relate-run; the label says recorded, not hand-made', async (kind) => {
    home.run = { kind };
    const root = await open(demo());
    const label = root.byAttr('data-diagram-label')[0]!;
    expect(label.text).toBe(kind === 'starting' ? T.starting : T.recorded);
    expect(label.text).not.toBe(L.how.example);
    for (const t of everyText(root)) expect(t).not.toMatch(/Relate (runs|ran)/i);
    expect(root.byAttr('data-diagram')[0]!.text).not.toMatch(/\d+\s?ms\b/);
    expect(root.byAttr('data-relate-run').length).toBe(0);
  });

  it('live: "Relate ran this query in your tab" with the rows and Relate\'s ms, data-relate-run="owners" on that line only', async () => {
    home.run = { kind: 'live', ms: 4.2, rows: 2, counts: { companies: 5003, links: 4864 } };
    const root = await open(demo());
    const proof = root.byAttr('data-relate-run');
    expect(proof.map((e) => e.getAttribute('data-relate-run'))).toEqual(['owners']);
    expect(proof[0]!.getAttribute('data-relate-ms')).toBe('4');
    expect(proof[0]!.textContent).toBe('Relate ran this query in your tab: 2 paths, 4\u00a0ms.');
  });

  it('the page asks the hook with the demo Health, and in view only after the diagram reports it (not at load)', async () => {
    const root = await open(demo());
    expect(root.byAttr('data-diagram').length).toBe(1);
    const last = home.calls.at(-1)!;
    expect(last[0]).toBe(false);
    expect((last[1] as { store: { sha: string } }).store.sha).toBe((await demo().health()).store.sha);
  });

  it.each([
    ['fixture', () => createFixtureBackend()],
    ['local', () => withDoor(createFixtureBackend(), 'local')],
  ])('%s door (the hand-made example): the hook is never in view and gets no Health, so Relate never starts there; no run line', async (_n, make) => {
    home.run = { kind: 'live', ms: 4, rows: 2, counts: null }; // even a live hook result is not shown with the hand-made example
    const root = await open(make());
    expect(home.calls.every(([inView, h]) => inView === false && h === null)).toBe(true);
    expect(root.byAttr('data-how-run').length).toBe(0);
    expect(root.byAttr('data-relate-run').length).toBe(0);
  });
});

describe('R1 S6: the unknown door (Health not back yet)', () => {
  it('waits for Health to pick the example: the waiting line, no diagram, no Relate words, no run line', async () => {
    const root = await open(unknown());
    expect(root.byAttr('data-diagram').length).toBe(0);
    expect(root.byAttr('data-section', 'how')[0]!.text).toContain(L.how.waiting);
    expect(root.text).not.toMatch(/Relate (runs|ran)/i);
    expect(root.byAttr('data-relate-run').length).toBe(0);
  });
});
