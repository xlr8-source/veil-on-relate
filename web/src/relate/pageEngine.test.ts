import { describe, expect, it } from 'vitest';
import goldenJson from '../../../contracts/golden/templates/demo.json';
import hardJson from '../../../contracts/golden/templates/hard.json';
import graph from '../fixtures/graph.json';
import type { GraphData } from '../backend/types';
import { parseUiPayload, type CypherBlock, type Notice, type Table, type ChainCard, type UiPayload } from '../contracts/ui';
import vectorFile from '../../../contracts/golden/analytics/ubo_rule_vectors.json';
import uiText from '../../../contracts/ui_text.json';
import { ownerLabel } from '../genui/psc';
import { chainEffective, indexGraph } from '../graph/logic';
import { chip, edge } from '../graph/testing/builders';
import { chainCard, createPageEngine, everyLink } from './pageEngine';
import { ownersWalk, pathWalk } from './walk';
import { TEMPLATES, renderCypher, sentenceText, templateById } from './templates';

interface Case { id: string; template: string; args: Record<string, string | number>; rows: string[]; nodes: string[]; edges: string[] }
const golden = goldenJson as unknown as { cases: Case[] };
const hard = hardJson as unknown as { graph: GraphData; cases: Case[] };
const data = graph as unknown as GraphData;
const engine = createPageEngine(data);
const hardEngine = createPageEngine(hard.graph);
const sorted = (xs: string[]) => [...xs].sort();
const names = new Map(data.nodes.map((n) => [n.id, n.text]));

const rowsOf = (ui: UiPayload, template: string): string[] => {
  const t = ui.components.find((c) => c.kind === 'table') as Table | undefined;
  const card = ui.components.find((c) => c.kind === 'chain_card') as ChainCard | undefined;
  if (template === 'path') return card ? card.hops.map((h) => h.node.id) : [];
  if (!t) return [];
  if (template === 'loops') return t.rows.flatMap((r) => (r.on_hover?.do === 'highlight' ? r.on_hover.nodes : []));
  return t.rows.map((r) => r.node!);
};

describe('the page engine answers the five templates from the page graph', () => {
  for (const [world, eng, cases] of [['demo', engine, golden.cases], ['hard', hardEngine, hard.cases]] as const) for (const c of cases) {
    it(`${world} ${c.id}: same golden as Relate, a valid payload, highlight exactly the named nodes`, async () => {
      const res = await eng.run(c.template, c.args);
      expect(res.ranBy).toBe('page');
      expect(res.ms).toBeNull();
      expect(res.template).toBe(c.template);
      const ui = parseUiPayload(JSON.parse(JSON.stringify(res.ui)));
      expect(ui.format).toBe('ubograph-ui/1');
      expect(ui.source).toEqual({ kind: 'tool', tools: [templateById(c.template)!.tool], digests: [] });
      expect(sorted(ui.sync.highlight.nodes)).toEqual(c.nodes);
      expect(sorted(ui.sync.highlight.edges)).toEqual(c.edges);
      expect(ui.sync.focus).toBe(c.args.company ?? c.args.a);
      expect(ui.mascot).toBeNull();
      const named = c.template === 'path' ? rowsOf(ui, 'path') : sorted([...new Set(rowsOf(ui, c.template))]);
      if (c.template === 'loops') expect(sorted(named.filter((id) => id !== c.args.company))).toEqual(c.rows);
      else if (c.template === 'path') expect(named).toEqual(c.rows);
      else expect(named).toEqual(c.rows);
    });
  }

  it('a result carries the fixed query exactly as it would run: origin typed, literal depth, copy text with name and params', async () => {
    const res = await engine.run('owners', { company: 'c:ZZ000501', n: 3 });
    const cb = res.ui.components.find((c) => c.kind === 'cypher_block') as CypherBlock;
    const want = renderCypher(templateById('owners')!, { company: 'c:ZZ000501', n: 3 });
    expect(cb.queries).toHaveLength(1);
    expect(cb.queries[0]).toMatchObject({ name: 'owners_of', text: want.text, params: { id: 'c:ZZ000501' }, params_cut: [], origin: 'typed' });
    expect(cb.copy_text).toBe(`// owners_of\n// params: ${JSON.stringify(want.params)}\n${want.text}`);
    expect(cb.none_reason).toBeNull();
    expect(cb.queries[0]!.count).toBe(1);
  });

  it('an empty answer is an info notice plus the query, with no claim that a query ran, and still focuses the company', async () => {
    const res = await engine.run('loops', { company: 'c:ZZ000501' });
    const notice = res.ui.components.find((c) => c.kind === 'notice') as Notice;
    expect(notice).toMatchObject({ level: 'info', code: 'no_rows' });
    const cb = res.ui.components.find((c) => c.kind === 'cypher_block') as CypherBlock;
    expect(cb.none_reason).toBeNull();  // the notice says the answer is empty; "the query ran and found nothing" would claim a run
    expect(cb.queries[0]!.count).toBe(1);
    expect(res.ui.sync).toEqual({ highlight: { nodes: [], edges: [] }, glow: [], focus: 'c:ZZ000501' });
    expect(res.ranBy).toBe('page');
  });

  it('TRACE-DEPTH-WORDING: an empty owners, loops or outside answer names the layers it looked within, and never says none exists', async () => {
    const text = async (template: string, args: Record<string, string | number>) => {
      const res = await createPageEngine({ nodes: [chip('c:ZZ000900')], edges: [], layout: {} }).run(template, args);
      return (res.ui.components.find((c) => c.kind === 'notice') as Notice).text;
    };
    expect(await text('owners', { company: 'c:ZZ000900', n: 1 })).toBe('No owner found within 1 layer.');
    expect(await text('owners', { company: 'c:ZZ000900', n: 3 })).toBe('No owner found within 3 layers.');
    expect(await text('owners', { company: 'c:ZZ000900' })).toBe('No owner found within 8 layers.');
    expect(await text('loops', { company: 'c:ZZ000900' })).toBe('No ownership loop found within 8 layers.');
    expect(await text('outside', { company: 'c:ZZ000900' })).toBe('No owner outside the UK found within 8 layers.');
  });

  it('a table cut by a cap says truncated, and one that is not cut does not', async () => {
    const spokes = (n: number) => createPageEngine({
      nodes: ['c:A', ...Array.from({ length: n }, (_, k) => `c:B${k}`)].map((x) => ({ id: x, label: 'Company' as const, text: x, sub: null, badge: null })),
      edges: Array.from({ length: n }, (_, k) => k).flatMap((k) => [['a', 'c:A', `c:B${k}`], ['b', `c:B${k}`, 'c:A']].map(([p, s, d]) => (
        { id: `r:${p}${k}`, type: 'CONTROLS' as const, src: s!, dst: d!, lo: 5001, hi: 7499, text: null }))),
      layout: {},
    });
    const table = async (n: number) => ((await spokes(n).run('loops', { company: 'c:A' })).ui.components.find((c) => c.kind === 'table') as Table);
    expect((await table(200)).truncated).toBe(false);
    const cut = await table(201);
    expect(cut.truncated).toBe(true);
    expect(cut.rows).toHaveLength(200);
    expect((await engine.run('owners', { company: 'c:ZZ000501', n: 8 })).ui.components.every((c) => !c.truncated)).toBe(true);
  });

  it('bad input is a refused notice and no query; nothing throws', async () => {
    for (const [id, args, code] of [
      ['owners', {}, 'bad_args'], ['owners', { company: 'c:ZZ000501', n: 99 }, 'bad_args'], ['owners', { company: 'c:NOPE' }, 'not_found'],
      ['path', { a: 'c:ZZ000501', b: 'c:ZZ000501' }, 'same_company'], ['path', { a: 'c:ZZ000501', b: 'c:NOPE' }, 'not_found'],
      ['loops', { company: 'p:P501' }, 'bad_args'],
    ] as const) {
      const res = await engine.run(id, args);
      const kinds = res.ui.components.map((c) => c.kind);
      expect(kinds, `${id} ${JSON.stringify(args)}`).toEqual(['notice']);
      expect((res.ui.components[0] as Notice).level).toBe('refused');
      expect((res.ui.components[0] as Notice).code).toBe(code);
      expect(res.ms).toBeNull();
      expect(res.ui.sync.highlight).toEqual({ nodes: [], edges: [] });
    }
  });

  it('an unknown template id throws (a programming error, not a visitor mistake)', async () => {
    await expect(engine.run('nope', {})).rejects.toThrow(/template/);
  });

  it('a table row hovers to exactly its own chain, and a click zooms to its owner', async () => {
    const res = await engine.run('owners', { company: 'c:ZZ000501', n: 8 });
    const t = res.ui.components.find((c) => c.kind === 'table') as Table;
    const jane = t.rows.find((r) => r.node === 'p:P501')!;
    expect(jane.on_hover).toEqual({ do: 'highlight', nodes: ['p:P501', 'c:ZZ000502', 'c:ZZ000501'], edges: ['r:501', 'r:503'] });
    expect(jane.on_click).toEqual({ do: 'zoom', node: 'p:P501' });
    expect(t.total).toBe(3);
    for (const r of t.rows) expect(Object.keys(r.cells)).toEqual(t.columns.map((c) => c.key));
  });

  it('stake wording comes from the filed bands, never an exact figure: one link is its band, a longer chain what every link holds (AI-T2b)', async () => {
    const res = await engine.run('owners', { company: 'c:ZZ000501', n: 8 });
    const t = res.ui.components.find((c) => c.kind === 'table') as Table;
    const cell = (id: string) => t.rows.find((r) => r.node === id)!.cells.stake;
    expect(cell('p:P502')).toBe('more than 25 up to 50 percent');
    expect(cell('p:P501')).toBe('Each link: 75 percent or more'); // AI-T2d (S1): words only, the bar is in the worked-out column
    const bar = (id: string) => t.rows.find((r) => r.node === id)!.cells.through;
    expect(bar('p:P502')).toEqual({ lo: 2501, hi: 5000, text: 'between 25 and 50 percent' });
    expect(bar('p:P501')).toEqual({ lo: 7500, hi: 10000, text: 'between 75 and 100 percent' });
  });

  it('every string in the payload, the query card included, reads as plain English: no Relate-ran claim, no ms, no word of an agent', async () => {
    for (const [eng, cases] of [[engine, golden.cases], [hardEngine, hard.cases]] as const) {
      for (const c of cases) {
        const text = JSON.stringify((await eng.run(c.template, c.args)).ui.components);
        expect(text, c.id).not.toMatch(/relate|\bms\b|\bran\b|agent|picked|chose/i);
      }
    }
  });

  it('the caption is the sentence with names filled in', async () => {
    const res = await engine.run('owners', { company: 'c:ZZ000501', n: 8 });
    expect(res.ui.caption).toBe(sentenceText(templateById('owners')!, { company: names.get('c:ZZ000501')!, n: 8 }));
    expect(TEMPLATES.items.length).toBe(5);
  });

  it('search on the page engine is company-only', async () => {
    expect((await engine.search('brindle')).map((h) => h.id)).toEqual(['c:ZZ000501']);
    expect(await engine.search('Jane')).toEqual([]);
    expect(engine.cypher).toBeUndefined();
  });
});

// PAGES-P2: the chain card the dossier draws carries the chain's effective range, so ownerLabel judges the whole chain by the one rule and
// not the first link. A one-layer chain stays as it was: no effective band, the filed link decides. AI-T2h (Orbit (b)): except a one
// link filed with the board right, whose block has the link's own range (so the label is the same) and the register's conditions in words.
interface VHop { lo: number | null; hi: number | null; band: string }
interface Vec { id: string; person: string; layers: number; hops: VHop[]; eff: [number, number]; expected: string }
const ranked = (vectorFile as unknown as { cases: Vec[] }).cases.filter((v) => v.person === 'ranked');
const bandWords = uiText.bands as Record<string, string>;
const hopText = (h: VHop): string =>
  h.band === 'range' ? bandWords.range!.replace('{lo}', String(Math.floor((h.lo ?? 0) / 100))).replace('{hi}', String(Math.floor((h.hi ?? 0) / 100))) : bandWords[h.band] ?? '';

function vectorWorld(v: Vec) {
  const ids = ['p:P1', ...v.hops.map((_, i) => `c:K${i + 1}`)];
  const edges = v.hops.map((h, i) => ({ ...edge(`r:${i + 1}`, ids[i]!, ids[i + 1]!, h.lo, h.hi), text: hopText(h) }));
  return { index: indexGraph({ nodes: ids.map((id) => chip(id)), edges }), target: ids[ids.length - 1]! };
}

describe('chainCard fills the effective range of a multi-layer chain (PAGES-P2)', () => {
  for (const v of ranked) {
    it(`${v.id}: ownerLabel on the owners card is ${v.expected}, the label the one rule gives`, () => {
      const w = vectorWorld(v);
      const item = ownersWalk(w.index, w.target, 8).items[0]!;
      const card = chainCard('c0', 'Chain 1', item, 'owners', w.index);
      expect(ownerLabel(card)).toBe(v.expected);
      expect(ownerLabel(card, () => false)).toBe(v.expected); // PAGES-P2 fix M1: the exclusion argument changes nothing when it excludes nobody
      // AI-T2h (Orbit (b)): a one link filed with the board right carries its own range as an effective block, worded; any other stays null
      const parts = (item.edges.map((e) => w.index.edges.get(e)!.text ?? '')[0]!).split('; ');
      const right = v.layers === 1 && parts.includes(bandWords.appoints_directors!);
      // AI-T2j (review SHOULD-2): the right filed with no share band claims no shares
      const shares = /percent/.test(parts[0]!);
      if (v.layers === 1 && !right) expect(card.effective).toBeNull();
      else if (right && shares) expect(card.effective).toEqual({ lo: v.eff[0], hi: v.eff[1], text: expect.stringMatching(/^control through shares and the right to appoint most directors \(/) });
      else if (right) expect(card.effective).toEqual({ lo: v.eff[0], hi: v.eff[1], text: expect.stringMatching(/^control through the right to appoint most directors \(/) });
      else expect(card.effective).toEqual({ lo: v.eff[0], hi: v.eff[1], text: expect.any(String) });
    });
  }
  it('a multi-layer effective band is the chain range from chainEffective, worded as a range', () => {
    const w = vectorWorld(ranked.find((v) => v.layers > 1)!);
    const item = ownersWalk(w.index, w.target, 8).items[0]!;
    const card = chainCard('c0', 'Chain 1', item, 'owners', w.index);
    const eff = chainEffective(item.edges.map((id) => w.index.edges.get(id)!));
    expect([card.effective!.lo, card.effective!.hi]).toEqual(eff);
    expect(card.effective!.text).not.toMatch(/%/);
  });
  it('the old path card is unchanged: effective stays null, and Explore still shows no label on it', async () => {
    const res = await engine.run('path', { a: 'c:ZZ000501', b: 'c:ZZ000503' });
    const card = res.ui.components.find((c) => c.kind === 'chain_card') as ChainCard;
    expect(card.effective).toBeNull();
    expect(ownerLabel(card)).toBeNull();
    const i = indexGraph(data);
    const p = pathWalk(i, 'c:ZZ000501', 'c:ZZ000503', 8).items[0]!;
    expect(chainCard('c0', 't', p, 'path', i).effective).toBeNull();
  });
  it('the owners table of Explore is the same as before: no card, the stake cell of each owner', async () => {
    const res = await engine.run('owners', { company: 'c:ZZ000501', n: 8 });
    expect(res.ui.components.map((c) => c.kind)).toEqual(['table', 'cypher_block']);
  });
});

describe('everyLink: what every link of a chain holds, in words, from the filed bands (AI-T2b; worded per Orbit S1)', () => {
  const link = (text: string | null, lo: number | null, hi: number | null) => ({ id: 'r:x', type: 'CONTROLS' as const, src: 'a', dst: 'b', lo, hi, text });
  const B = (uiText as unknown as { bands: Record<string, string> }).bands;
  it('the weakest share band names the floor; a right on top of shares never lowers it', () => {
    expect(everyLink([link(B['75_100']!, 7500, 10000), link(`${B['75_100']}; ${B.appoints_directors}`, 7500, 10000)])).toBe('Each link: 75 percent or more');
    expect(everyLink([link(B['75_100']!, 7500, 10000), link(B['50_75']!, 5001, 7499)])).toBe('Each link: more than 50 percent');
    expect(everyLink([link(`${B['25_50']}; ${B.appoints_directors}`, 5001, 10000), link(B['50_75']!, 5001, 7499)])).toBe('Each link: more than 25 percent');
    expect(everyLink([link(B.more_than_25!, 2501, 10000), link(B['75_100']!, 7500, 10000)])).toBe('Each link: more than 25 percent');
  });
  it('a link filed with a right only joins the words as an alternative, so the claim stays true at every link', () => {
    expect(everyLink([link(B['25_50']!, 2501, 5000), link(B.significant_influence!, 0, 2500)])).toBe('Each link: more than 25 percent, or significant influence');
    expect(everyLink([link(B.significant_influence!, 0, 2500), link(B.appoints_directors!, 5001, 10000)])).toBe('Each link: significant influence, or right to appoint directors');
    expect(everyLink([link(null, null, null), link(B['75_100']!, 7500, 10000)])).toBe('Each link: 75 percent or more, or another kind of control');
  });
});
