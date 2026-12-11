// AI-T2c (Orbit ruling on the AI-T2b owner label): "more than 25 percent at every link, so she controls each link" was wrong. A holding
// of 25 to 50 percent is significant, not control. The register's test for an indirect holding (Companies Act 2006 Sch 1A para 18, with
// para 9) needs more than 50 percent in each entity of the chain except the last, and more than 25 percent held by the last entity in the
// company. Our bands cannot show board rights or dominant influence, so the test is read by the share bands as filed.
// AI-T2e (Orbit): Q3, a link filed with the right to appoint directors is a majority link (Sch 1A para 18(3)(b)); a link filed as
// significant influence only is not (para 18(3)(d) is dominant influence). Q5, on the invented demo world the words never say "as filed".
// One rule (genui/psc.ts registerTest) labels the With AI tool row, the Without AI owners table and the chain card the dossier draws. The
// oracle here is written apart from it, from the filed band words of each link in the graph file.
import { h } from 'preact';
import { renderToString } from 'preact-render-to-string';
import { describe, expect, it } from 'vitest';
import demoGraph from '../../public/data/demo/graph.json';
import uiText from '../../../contracts/ui_text.json';
import type { GraphData } from '../backend/types';
import type { ChainCard, MiniGraph, Table, UiPayload } from '../contracts/ui';
import { BackendContext } from '../app/context';
import { createFixtureBackend } from '../backend/fixture';
import { createActionHub } from '../genui/actions';
import { chainTest } from '../genui/psc';
import { GenUiPayload } from '../genui/render';
import { listHtml } from '../graph/fallback';
import { indexGraph } from '../graph/logic';
import { chainCard, createPageEngine, uiPayload } from '../relate/pageEngine';
import { MAX_DEPTH, ownersWalk } from '../relate/walk';
import { CHAT } from './contract';
import { renderForModel, type LinkT } from './render';
import { runTool } from './tools';

const DEMO = demoGraph as unknown as GraphData;
const INDEX = indexGraph(DEMO);
const NODE = new Map(DEMO.nodes.map((n) => [n.id, n]));
const EDGE = new Map(DEMO.edges.map((e) => [e.id, e]));
const COMPANIES = DEMO.nodes.filter((n) => n.label === 'Company').map((n) => n.id);
const W = (uiText as unknown as { bands: Record<string, string> }).bands;
const RT = (uiText as unknown as { register_test: Record<string, string> & { reasons: Record<string, string>; lines: Record<string, string> } }).register_test;
const COL = (uiText as unknown as { relate: { result: { col: Record<string, string> } } }).relate.result.col;
const CONTROLS = /\bcontrols\b/i;

interface Item { nodes: [string, string | null, string | null][]; links: LinkT[]; layers: number; row?: Record<string, unknown> }
const docOf = (text: string) => JSON.parse(text.slice(text.indexOf('\n') + 1, text.lastIndexOf('\n'))) as { items: Item[] };

/** The share floor a filed link text states by its share band, in basis points; null when it states no share band. */
function floorOf(text: string | null): number | null {
  const first = (text ?? '').split('; ')[0];
  if (first === W['75_100']) return 7500;
  if (first === W['50_75']) return 5001;
  if (first === W['25_50'] || first === W.more_than_25) return 2501;
  return null;
}

/** The oracle: the words the register's test gives a person at the top of a chain whose filed links, top first, are `texts`. */
function expected(texts: (string | null)[]): string {
  const connected = (why: string) => `connected: ${RT.reasons[why]}`;
  const ubo = RT.ubo_demo!;
  const board = (t: string | null) => (t ?? '').split('; ').includes(W.appoints_directors!);
  if (texts.length === 1) {
    const parts = (texts[0] ?? '').split('; ');
    const ok = (floorOf(texts[0]!) ?? 0) >= 2501 || parts.includes(W.appoints_directors!) || parts.includes(W.significant_influence!);
    return ok ? ubo : connected('direct');
  }
  for (const t of texts.slice(0, -1)) {
    if (board(t)) continue; // AI-T2e Q3: the right to appoint directors is a majority stake, whatever the share band
    const f = floorOf(t);
    if (f === null) return connected(t === W.significant_influence ? 'influence_only' : 'no_share_band');
    if (f < 5001) return connected('under_half');
  }
  return (floorOf(texts.at(-1)!) ?? 0) >= 2501 || board(texts.at(-1)!) ? ubo : connected('last_link');
}

/** Every demo company with an owner, with its rendered owners_of result and its page owners table. Built once. */
const OWNED = (async () => {
  const engine = createPageEngine(DEMO);
  const out: { id: string; text: string; table: Table }[] = [];
  for (const id of COMPANIES) {
    if (ownersWalk(INDEX, id, MAX_DEPTH).items.length === 0) continue;
    const run = await runTool(engine, 'owners_of', { id });
    const page = await engine.run('owners', { company: id, n: 8 });
    out.push({ id, text: renderForModel(run), table: page.ui.components.find((c) => c.kind === 'table') as Table });
  }
  return out;
})();

const idOf = (name: string) => DEMO.nodes.find((n) => n.text === name)!.id;
const ownersOf = async (name: string) => docOf(renderForModel(await runTool(createPageEngine(DEMO), 'owners_of', { id: idOf(name) }))).items;

describe('(1) the three ruled cases, on the demo world', () => {
  it('Eddy Park Health Ltd (owner preview, Q1): Amara H. holds 25 to 50 percent of Maple Green Packaging Ltd, so she is connected, not a beneficial owner', async () => {
    const items = await ownersOf('Eddy Park Health Ltd');
    expect(items).toHaveLength(1);
    const item = items[0]!;
    expect(item.layers).toBe(7);
    expect(item.links[0]!.band).toBe(W['25_50']); // the top link: under half, and above the last
    expect(item.row).toEqual({ who: 'Amara H.', stake: 'Each link: more than 25 percent', test: `connected: ${RT.reasons.under_half}` }); // AI-T2d: S1 wording
  });

  it('a chain that passes: majority links down to a last link of more than 25 percent', async () => {
    let seen = 0;
    for (const { text } of await OWNED) {
      for (const item of docOf(text).items) {
        const links = item.links.map((l) => l.band);
        if (item.layers < 2 || item.nodes[0]![1] !== 'Person') continue;
        if (!links.slice(0, -1).every((l) => (floorOf(l) ?? 0) >= 5001) || floorOf(links.at(-1)!) !== 2501) continue;
        expect(item.row!.test).toBe(RT.ubo_demo); // the 25 to 50 percent last link alone does not stop it (AI-T2e Q5: the demo words)
        seen++;
      }
    }
    expect(seen).toBeGreaterThan(14);  // OWNER-998B: the 800-node cut (was 20)
  });

  it('a 25 to 50 percent link above the last: connected, with the reason line', async () => {
    let seen = 0;
    for (const { text } of await OWNED) {
      for (const item of docOf(text).items) {
        const links = item.links.map((l) => l.band);
        if (item.layers < 2 || item.nodes[0]![1] !== 'Person' || !links.slice(0, -1).some((l) => floorOf(l) === 2501 && !l!.includes(W.appoints_directors!))) continue;
        expect(String(item.row!.test)).toMatch(/^connected: /);
        seen++;
      }
    }
    expect(seen).toBeGreaterThan(20);
  });
});

describe('(2) sweep: every demo owner chain, on every answer path', () => {
  it('owners_of (the With AI tool row): a person row carries the test the rule gives; any other row says it does not apply; nothing says "controls"', async () => {
    const owned = await OWNED;
    expect(owned.length).toBeGreaterThan(430);  // OWNER-998B: the 800-node cut (was 1000)
    const count = { ubo: 0, connected: 0, none: 0 };
    for (const { id, text } of owned) {
      expect(text, id).not.toMatch(CONTROLS);
      for (const item of docOf(text).items) {
        const top = NODE.get(item.nodes[0]![0])!;
        if (top.label !== 'Person') { expect(item.row!.test, id).toBe(RT.not_person); count.none++; continue; }
        const want = expected(item.links.map((l) => EDGE.get(l.id)!.text));
        expect(item.row!.test, `${id} ${top.id}`).toBe(want);
        if (want === RT.ubo_demo) count.ubo++; else count.connected++;
      }
    }
    expect(count.ubo).toBeGreaterThan(100);
    expect(count.connected).toBeGreaterThan(51);  // OWNER-998B: the 800-node cut (was 100)
    expect(count.none).toBeGreaterThan(100);
  });

  it('the page owners table (Without AI) shows the same test in its own column; no cell says "controls"', async () => {
    for (const { id, table, text } of await OWNED) {
      const items = docOf(text).items;
      expect(table.columns.map((c) => c.key), id).toEqual(['rank', 'who', 'stake', 'through', 'test', 'layers']); // AI-T2d: the worked-out column (S1, S2)
      expect(table.columns.find((c) => c.key === 'test')!.label).toBe(COL.test);
      table.rows.forEach((row, k) => {
        expect(row.cells.test, id).toBe(items[k]!.row!.test);
        for (const cell of Object.values(row.cells)) expect(JSON.stringify(cell), id).not.toMatch(CONTROLS);
      });
    }
  });

  it('the chain card (the dossier owners block and Explore): its label is the same rule, read from its filed links; the card never says "controls"', async () => {
    let people = 0;
    let drawn = 0;
    for (const { id } of await OWNED) {
      for (const it of ownersWalk(INDEX, id, MAX_DEPTH).items) {
        const card: ChainCard = chainCard('c0', 'Chain 1', it, 'owners', INDEX);
        const t = chainTest(card);
        if (NODE.get(it.top)!.label !== 'Person') { expect(t).toBeNull(); continue; }
        people++;
        expect(t!.text, `${id} ${it.top}`).toBe(expected(it.edges.map((e) => EDGE.get(e)!.text)));
        if (card.effective) expect(card.effective.text).not.toMatch(CONTROLS);
        if (drawn < 300 && it.layers > 1) {
          drawn++;
          const p: UiPayload = uiPayload('owners_of', null, [card], { highlight: { nodes: [], edges: [] }, glow: [], focus: null });
          const html = renderToString(h(GenUiPayload as never, { payload: p, hub: createActionHub({ graph: null, base: p.sync }), applySync: false } as never));
          expect(html, id).not.toMatch(CONTROLS);
          if (t!.label === 'connected') { expect(html, id).toContain(`data-owner-reason="${t!.reason}"`); expect(html, id).toContain(t!.line!.split('. ')[0]); }
          else expect(html, id).not.toContain('data-owner-reason');
        }
      }
    }
    expect(people).toBeGreaterThan(340);  // OWNER-998B: the 800-node cut (was 1000)
    expect(drawn).toBe(102);  // OWNER-998B: the 800-node cut (was 300)
  });
});

describe('AI-T2e Q3 (Orbit): a board right is a majority link (Sch 1A para 18(3)(b)); significant influence only is not (18(3)(d))', () => {
  /** Every demo person chain, with its filed link texts, top first. */
  const chains = () => COMPANIES.flatMap((id) => ownersWalk(INDEX, id, MAX_DEPTH).items
    .filter((it) => NODE.get(it.top)!.label === 'Person')
    .map((it) => ({ id, it, texts: it.edges.map((e) => EDGE.get(e)!.text) })));

  it('a chain whose only weak link above the last is "25 to 50 percent; right to appoint directors" is a beneficial owner (the 15 flip back)', async () => {
    const flipped = chains().filter(({ texts }) => texts.length > 1
      && texts.slice(0, -1).some((t) => t === `${W['25_50']}; ${W.appoints_directors}`)
      && texts.slice(0, -1).every((t) => (floorOf(t) ?? 0) >= 5001 || t!.includes(W.appoints_directors!))
      && ((floorOf(texts.at(-1)!) ?? 0) >= 2501 || texts.at(-1)!.includes(W.appoints_directors!)));
    expect(flipped).toHaveLength(2);  // OWNER-998B: the 800-node cut (was 15)
    const engine = createPageEngine(DEMO);
    for (const { id, it } of flipped) {
      expect(chainTest(chainCard('c0', 'Chain 1', it, 'owners', INDEX))!.label, id).toBe('ubo');
      const items = docOf(renderForModel(await runTool(engine, 'owners_of', { id }))).items;
      const row = items.find((x) => x.nodes[0]![0] === it.top && x.links.map((l) => l.id).join() === it.edges.join())!;
      expect(row.row!.test, id).toBe(RT.ubo_demo);
    }
  });

  it('a chain with a significant-influence-only link above the last stays connected, with the influence reason line on its card', () => {
    const si = chains().filter(({ texts }) => texts.length > 1 && texts.slice(0, -1).some((t) => t === W.significant_influence));
    expect(si.length).toBeGreaterThan(1);  // OWNER-998B: the 800-node cut (was 20)
    let lined = 0;
    for (const { id, it, texts } of si) {
      const t = chainTest(chainCard('c0', 'Chain 1', it, 'owners', INDEX))!;
      expect(t.label, id).toBe('connected');
      const firstWeak = texts.slice(0, -1).find((x) => !(x ?? '').includes(W.appoints_directors!) && (floorOf(x) ?? 0) < 5001);
      if (firstWeak !== W.significant_influence) continue;
      expect(t.reason, id).toBe('influence_only');
      if (lined++ < 20) {
        const p: UiPayload = uiPayload('owners_of', null, [chainCard('c0', 'Chain 1', it, 'owners', INDEX)], { highlight: { nodes: [], edges: [] }, glow: [], focus: null });
        const html = renderToString(h(GenUiPayload as never, { payload: p, hub: createActionHub({ graph: null, base: p.sync }), applySync: false } as never));
        expect(html, id).toContain('data-owner-reason="influence_only"');
        expect(html, id).toContain(RT.lines.influence_only!.split(', ')[0]);
      }
    }
    expect(lined).toBeGreaterThan(1);  // OWNER-998B: the 800-node cut (was 20)
  });
});

describe('AI-T2e Q4 (Orbit): the kicker carries the register\'s test words only where they are true for the chain it shows, and stays short', () => {
  const GU = (uiText as unknown as { genui: Record<string, string> }).genui;
  const KICKERS = ['owners_kicker_demo', 'connected_kicker_demo', 'owners_kicker_recorded', 'connected_kicker_recorded'];
  /** The kicker on this fictional dataset, or the distinct wording for a recorded answer. */
  const kickerOf = (card: ChainCard, how: 'normal' | 'recorded'): string | null => {
    const p: UiPayload = uiPayload('owners_of', null, [card], { highlight: { nodes: [], edges: [] }, glow: [], focus: null });
    const tree = h(GenUiPayload as never, { payload: p, hub: createActionHub({ graph: null, base: p.sync }), applySync: false, recorded: how === 'recorded' } as never);
    const quiet = { ...createFixtureBackend(), health: () => new Promise<never>(() => {}) };
    const html = renderToString((how === 'normal' ? h(BackendContext.Provider, { value: quiet }, tree) : tree) as never);
    const m = /data-owner-label="[a-z]+"[^>]*>([^<]*)</.exec(html);
    return m ? m[1]!.replace(/&#39;|&#x27;/g, "'") : null;
  };

  it('the register-style test appears only for a qualifying chain on ordinary and recorded cards', async () => {
    let ubo = 0;
    let connected = 0;
    for (const id of COMPANIES.slice(0, 1500)) {
      for (const it of ownersWalk(INDEX, id, MAX_DEPTH).items) {
        if (NODE.get(it.top)!.label !== 'Person') continue;
        const card = chainCard('c0', 'Chain 1', it, 'owners', INDEX);
        const t = chainTest(card)!;
        if (t.label === 'ubo' ? ubo++ > 150 : connected++ > 150) continue;
        for (const how of ['normal', 'recorded'] as const) {
          const k = kickerOf(card, how)!;
          expect(k, `${id} ${how}`).not.toBeNull();
          expect(/register's test/.test(k), `${id} ${how} ${k}`).toBe(t.label === 'ubo');
          expect(k, `${id} ${how}`).not.toMatch(/filed|Companies House/i);
        }
      }
    }
    expect(ubo).toBeGreaterThan(100);
    expect(connected).toBeGreaterThan(49);  // OWNER-998B: the 800-node cut (was 100)
  });

  it('a card with no person at the top, or not an owners card, draws no kicker at all', () => {
    const it = COMPANIES.flatMap((id) => ownersWalk(INDEX, id, MAX_DEPTH).items).find((x) => NODE.get(x.top)!.label !== 'Person')!;
    expect(kickerOf(chainCard('c0', 'Chain 1', it, 'owners', INDEX), 'normal')).toBeNull();
    const person = COMPANIES.flatMap((id) => ownersWalk(INDEX, id, MAX_DEPTH).items).find((x) => NODE.get(x.top)!.label === 'Person')!;
    expect(kickerOf(chainCard('c0', 'Chain 1', person, 'path', INDEX), 'normal')).toBeNull();
  });

  it('every kicker stays short: one line, at most 80 characters, and only the beneficial owner kickers name the test', () => {
    for (const k of KICKERS) {
      expect(GU[k]!.length, k).toBeLessThanOrEqual(80);
      expect(/register's test/.test(GU[k]!), k).toBe(k.startsWith('owners_'));
    }
  });
});

describe('Q5: every owner row uses the fictional-data words', () => {
  const AS_FILED = /as filed/i;

  it('the demo source (the default): no owners_of result and no owners table cell says "as filed"; a beneficial owner reads "by the register\'s test"', async () => {
    let ubo = 0;
    for (const { id, text, table } of await OWNED) {
      expect(text, id).not.toMatch(AS_FILED);
      for (const row of table.rows) expect(JSON.stringify(row.cells), id).not.toMatch(AS_FILED);
      ubo += table.rows.filter((r) => r.cells.test === RT.ubo_demo).length;
    }
    expect(ubo).toBeGreaterThan(290);  // OWNER-998B: the 800-node cut (was 1000)
    expect(RT.ubo_demo).toMatch(/by the register's test/);
  });

  it('owner rows and tables never claim a filing', async () => {
    const engine = createPageEngine(DEMO);
    let seen = 0;
    for (const { id } of (await OWNED).slice(0, 400)) {
      const r = renderForModel(await runTool(engine, 'owners_of', { id }));
      for (const item of docOf(r).items) {
        if (NODE.get(item.nodes[0]![0])!.label !== 'Person') continue;
        expect(item.row!.test, id).toBe(expected(item.links.map((l) => EDGE.get(l.id)!.text)));
        expect(item.row!.test, id).not.toMatch(/filed|Companies House/i);
        if (item.row!.test === RT.ubo_demo) seen++;
      }
      const table = (await engine.run('owners', { company: id, n: 8 })).ui.components.find((c) => c.kind === 'table') as Table;
      for (const row of table.rows) expect(JSON.stringify(row.cells), id).not.toMatch(AS_FILED);
    }
    expect(seen).toBeGreaterThan(100);
    expect(RT.ubo_demo).toMatch(/by the register's test/);
  });

  it('the prompt carries no "as filed" and no "filed" at all: the model gives the test in the row\'s own words, so only a real row can bring it', () => {
    expect(CHAT.prompt).not.toMatch(/filed/i);
    expect(CHAT.prompt).toMatch(/in the row's own words/);
    expect(CHAT.prompt).toMatch(/by the register's test/);
  });
});

describe('(3) the prompt: the register\'s test, by the share bands and board rights, and never "controls" for a 25 to 50 percent link', () => {
  it('drops the AI-T2b control line and gives the rule', () => {
    expect(CHAT.prompt).not.toMatch(/controls each link/);
    expect(CHAT.prompt).toMatch(/register's test/);
    expect(CHAT.prompt).toMatch(/right to appoint directors/); // AI-T2e Q3 (was "by the share bands as filed", dropped by Q5)
    expect(CHAT.prompt).toMatch(/Significant influence alone is never a majority/);
    expect(CHAT.prompt).toMatch(/more than 50 percent/);
    expect(CHAT.prompt).toMatch(/Never say "controls" for a link of 25 to 50 percent/);
    expect(CHAT.prompt).toMatch(/Never multiply the bands/);
  });

  it('AI-T2e: a group of several companies is still sentences, never a bullet list (AI-T2d live Q6 answered in bullets)', () => {
    expect(CHAT.prompt).toMatch(/No headings, lists, links, images or code/);
    expect(CHAT.prompt).toMatch(/never start a line with a dash, a bullet or a number/);
  });
});

describe('(4) the graph never says "controls" for a link: the mini graph link list and the list view without WebGL (AI-T2c)', () => {
  // the fresh-clone check found it: a played example's mini graph listed "Tamarisk Holdings Limited controls Hollow Oak Group Ltd: more than 25 up to 50 percent"
  const words = (html: string) => html.replace(/<[^>]*>/g, ' ');
  const eddy = ownersWalk(INDEX, idOf('Eddy Park Health Ltd'), MAX_DEPTH).items[0]!;
  const nodes = eddy.nodes.map((n) => NODE.get(n)!);
  const edges = eddy.edges.map((e) => EDGE.get(e)!);
  it('the chain has 25 to 50 percent links to list', () => {
    expect(edges.filter((e) => e.text === W['25_50']).length).toBeGreaterThan(0);
  });
  it('the mini graph link list says "has significant control of", never "controls"', () => {
    const mini: MiniGraph = {
      kind: 'mini_graph', key: 'c0', title: 'Chain 1', refs: { nodes: [], edges: [] }, truncated: false, layout: 'tree', nodes, edges, focus: null, groups: null,
    } as unknown as MiniGraph;
    const p: UiPayload = uiPayload('owners_of', null, [mini], { highlight: { nodes: [], edges: [] }, glow: [], focus: null });
    const text = words(renderToString(h(GenUiPayload as never, { payload: p, hub: createActionHub({ graph: null, base: p.sync }), applySync: false } as never)));
    expect(text).toContain(`Amara H. has significant control of Maple Green Packaging Ltd: ${W['25_50']}`);
    expect(text).not.toMatch(CONTROLS);
  });
  it('the list view without WebGL says the same', () => {
    const text = words(listHtml(nodes, edges, null, { nodes: nodes.length, edges: edges.length }));
    expect(text).toContain(`Amara H. has significant control of Maple Green Packaging Ltd, ${W['25_50']}`);
    expect(text).not.toMatch(CONTROLS);
  });
});
