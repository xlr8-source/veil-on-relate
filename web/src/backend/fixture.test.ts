import { describe, expect, it, vi } from 'vitest';
import { assertValid, validator } from '../testing/contracts';
import { parseUiPayload } from '../contracts/ui';
import type { UiPayload } from '../contracts/ui';
import type { Backend } from './types';
import { createFixtureBackend } from './fixture';
import { loadGraph } from '../data/files';

// R1 S3: the demo door reads its graph through the one dataset reader (data/files.ts). The spy calls the real reader, so the tests that
// load the real demo world still do.
vi.mock('../data/files', async (orig) => {
  const real = await orig<typeof import('../data/files')>();
  return { ...real, loadGraph: vi.fn(real.loadGraph) };
});

const ui = (data: unknown, what: string): UiPayload => {
  assertValid(validator('ui_payload.schema.json'), data, what);
  return parseUiPayload(data);
};
const envelope = (data: unknown, what: string) => assertValid(validator('envelope.schema.json'), data, what);
const run = (data: any, what: string) => {
  assertValid(validator('replay.schema.json'), data.replay, `${what}.replay`);
  for (const step of data.replay.steps) if (step.type === 'tool_call') envelope(step.envelope, `${what}.replay envelope`);
  ui(data.ui, `${what}.ui`);
  expect(['byok', 'hosted', 'replay']).toContain(data.agent);
  expect(data.check === null || typeof data.check === 'object').toBe(true);
};

describe('the fixture backend returns schema-valid data from every Backend method', () => {
  const b: Backend = createFixtureBackend();

  it('health: fixture door, a store sha, counts, an agent mode and the Relate version', async () => {
    const h = await b.health();
    expect(h.door).toBe('fixture');
    expect(h.store.sha).toMatch(/^[0-9a-f]{64}$/);
    expect(Object.values(h.store.counts).every((n) => Number.isInteger(n) && n >= 0)).toBe(true);
    expect(['byok', 'hosted', 'replay_only']).toContain(h.agent);
    expect(h.relate).toBe('1.0.1');
  });

  it('graph: node and edge chips validate and the layout holds an integer pair per node', async () => {
    const g = await b.graph();
    expect(g.nodes.length).toBeGreaterThan(5);
    for (const n of g.nodes) assertValid(validator('ui_payload.schema.json', 'NodeChip'), n, n.id);
    for (const e of g.edges) assertValid(validator('ui_payload.schema.json', 'EdgeChip'), e, e.id);
    expect(Object.keys(g.layout).sort()).toEqual(g.nodes.map((n) => n.id).sort());
    for (const [x, y] of Object.values(g.layout)) {
      expect(Number.isInteger(x) && Number.isInteger(y)).toBe(true);
    }
    const ids = new Set(g.nodes.map((n) => n.id));
    for (const e of g.edges) expect(ids.has(e.src) && ids.has(e.dst)).toBe(true);
  });

  it('graph: every id a UI payload of the fixture mentions is in the graph', async () => {
    const g = await b.graph();
    const nodes = new Set(g.nodes.map((n) => n.id));
    const edges = new Set(g.edges.map((e) => e.id));
    const payloads = [(await b.tool('owners_of', { company: 'c:ZZ000501' })).ui, (await b.ask('who owns it')).ui];
    for (const p of payloads) {
      for (const c of p.components) {
        for (const id of c.refs.nodes) expect(nodes.has(id), id).toBe(true);
        for (const id of c.refs.edges) expect(edges.has(id), id).toBe(true);
      }
      for (const id of p.sync.highlight.nodes) expect(nodes.has(id), id).toBe(true);
      for (const id of p.sync.highlight.edges) expect(edges.has(id), id).toBe(true);
    }
  });

  it('tool: a known tool returns an envelope and a payload that validate', async () => {
    for (const name of ['find_company', 'owners_of']) {
      const r = await b.tool(name, {});
      envelope(r.envelope, name);
      expect(r.envelope.ok).toBe(true);
      expect(r.envelope.tool).toBe(name);
      ui(r.ui, name);
    }
  });

  it('tool: an unknown tool returns a failed envelope and a notice, never a throw', async () => {
    const r = await b.tool('no_such_tool', { x: 1 });
    envelope(r.envelope, 'unknown tool');
    expect(r.envelope.ok).toBe(false);
    expect(r.envelope.error?.code).toBe('bad_args');
    expect(ui(r.ui, 'unknown tool').components[0]?.kind).toBe('notice');
  });

  it('explore: text and command each give valid envelopes, a view state and a payload', async () => {
    for (const input of [{ text: 'who controls Brindle Mill Foods Ltd' }, { command: { op: 'top_n', n: 100 } }]) {
      const s = await b.explore(input);
      expect(s.envelopes.length).toBeGreaterThan(0);
      for (const e of s.envelopes) envelope(e, 'explore envelope');
      ui(s.ui, 'explore.ui');
      expect(s.state.v).toBe(1);
      expect(typeof s.state.caption).toBe('string');
      expect(['grammar', 'llm', 'agent']).toContain(s.source);
    }
  });

  it('explore: no text and no command is refused', async () => {
    await expect(b.explore({})).rejects.toThrow(/text or command/);
  });

  it('ask: the curated run validates (replay, check, ui)', async () => {
    run(await b.ask('Who controls Brindle Mill Foods Ltd?'), 'ask');
  });

  it('ask: an empty question is refused', async () => {
    await expect(b.ask('   ')).rejects.toThrow(/question/);
  });

  it('replays: an index of runs, and each id returns a valid run', async () => {
    const idx = await b.replays();
    expect(idx.items.length).toBeGreaterThan(0);
    for (const item of idx.items) {
      expect(item.id).toMatch(/\S/);
      expect(item.question).toMatch(/\S/);
      run(await b.replay(item.id), `replay ${item.id}`);
    }
  });

  it('replay: the refused run asks for a fact the data does not hold (a date of birth), not for person reach', async () => {
    const idx = await b.replays();
    const item = idx.items.find((i) => i.id === 'fixture-refused-1');
    expect(item, 'the replay index lists the refused run').toBeDefined();
    expect(item!.question).toMatch(/date of birth/i);
    expect(item!.question).not.toMatch(/what else|own\?/i);
    const r: any = await b.replay('fixture-refused-1');
    expect(r.replay.answer).toBeNull();
    expect(r.replay.end).toBe('no_answer');
    const notice = ui(r.ui, 'refused.ui').components[0] as any;
    expect(notice.kind).toBe('notice');
    expect(notice.level).toBe('refused');
    expect(notice.code).toBe('not_in_data');
    expect(JSON.stringify(r)).not.toMatch(/across companies|one company only/i);
  });

  it('replay: an unknown id is refused', async () => {
    await expect(b.replay('nope')).rejects.toThrow(/replay/);
  });

  it('tryAsking: chips with an id, text, chip label and route', async () => {
    const t = await b.tryAsking();
    expect(t.format).toBe('ubograph-try-asking/1');
    expect(t.items.length).toBeGreaterThanOrEqual(3);
    expect(new Set(t.items.map((i) => i.id)).size).toBe(t.items.length);
    for (const i of t.items) {
      expect(i.text).toMatch(/\S/);
      expect(i.chip).toMatch(/\S/);
      expect(['grammar', 'cypher', 'translate', 'agent']).toContain(i.route);
      expect(typeof i.show_chip).toBe('boolean');
    }
  });

  it('every answer is a fresh copy: a caller that edits it does not change the next one', async () => {
    const a = await b.graph();
    a.nodes.length = 0;
    expect((await b.graph()).nodes.length).toBeGreaterThan(0);
  });

  it('holds no birth field and no title or middle-name field anywhere', async () => {
    const all = JSON.stringify([await b.health(), await b.graph(), await b.ask('x'), await b.tryAsking()]);
    expect(all).not.toMatch(/"(birth|dob|date_of_birth|born|middle|title_of|honorific)[a-z_]*"/i);
  });
});

// FX0-T3 item 3: the page asks for the demo graph twice (the Landing, then Explore). Once loaded, a second ask must come back within the
// same task (microtasks only), so Explore can route a handed-over company question before its first paint and show no neutral frame.
// A pin, not a red-first test: Node already resolves a repeated import() in microtasks; in Chromium it did not (the FX0-T3 probe).
describe('the demo graph, once loaded', () => {
  it('comes back again within microtasks, and still as a fresh copy', async () => {
    const b = createFixtureBackend({ dataset: 'demo' });
    const first = await b.graph();
    let second: Awaited<ReturnType<typeof b.graph>> | null = null;
    void b.graph().then((g) => { second = g; });
    for (let i = 0; i < 20; i++) await Promise.resolve();
    expect(second).not.toBeNull();
    expect(second).not.toBe(first);
    expect(second!.nodes.length).toBe(first.nodes.length);
  });
});

// FX0-T3 review SHOULD-3 (M14, M16): the door keeps ONE load of the demo graph (the Landing asks, then Explore; the second ask must not load
// the chunk again), and a load that failed is not kept: the next ask loads again. The loader is the door's `loadDemo` option (tests only;
// the app uses the chunk import).
describe('the demo graph load is kept once, and a failed load is retried', () => {
  const tiny = { nodes: [{ id: 'c1', label: 'Company', text: 'Tiny Ltd', sub: 'ZZ000001' }], edges: [] };
  it('two asks, one load; each answer is its own copy', async () => {
    let loads = 0;
    const b = createFixtureBackend({ dataset: 'demo', loadDemo: async () => { loads += 1; return tiny; } });
    const [a, c] = await Promise.all([b.graph(), b.graph()]);
    const d = await b.graph();
    expect(loads).toBe(1);
    expect(a).not.toBe(c);
    expect(d).not.toBe(a);
    expect(d.nodes[0]!.text).toBe('Tiny Ltd');
  });
  it('a failed load fails that ask; the next ask loads again and answers', async () => {
    let loads = 0;
    const b = createFixtureBackend({
      dataset: 'demo',
      loadDemo: async () => { loads += 1; if (loads === 1) throw new Error('the chunk did not load'); return tiny; },
    });
    await expect(b.graph()).rejects.toThrow('the chunk did not load');
    const g = await b.graph();
    expect(loads).toBe(2);
    expect(g.nodes[0]!.text).toBe('Tiny Ltd');
  });
});

describe('the demo door loads its graph through data/files (R1 S3)', () => {
  it('two asks, one loadGraph("demo") call', async () => {
    const spy = vi.mocked(loadGraph);
    spy.mockClear();
    const b = createFixtureBackend({ dataset: 'demo' });
    const [a, c] = await Promise.all([b.graph(), b.graph()]);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy).toHaveBeenCalledWith('demo');
    expect(a.nodes.length).toBeGreaterThan(700);
    expect(c).not.toBe(a);
  });
});
