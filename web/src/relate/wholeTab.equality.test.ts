// AI-BRAIN B1 RELATE-RUNS-ALL (reports/AI-BRAIN-DESIGN.md sec 5, Orbit ruling (a)): in node, on the REAL relate-wasm engine holding the demo
// pack, through the REAL tab runtime (planFixed, the fixed-text wall), every whole-graph question the AI asks answers exactly as the page
// walker answers it, EVERY row, except who ran it: the tab result says ranBy relate_tab and carries the engine time of THAT call, the page
// result says ranBy page and no time. A parity failure fails this suite (the lock rule: "Relate runs every query" is claimed only when this
// file is green and the release inventory is empty). Sample by default; VEIL_FULL_EQ=1 runs neighbours_of over all 9,600 nodes and find_anyone (the whole answer, and
// Relate's ids against the page's match set) over every distinct name word of the demo (382). VEIL_EQ_TIMES=<file> writes the ms table (report only).
import { writeFileSync } from 'node:fs';
import uiText from '../../../contracts/ui_text.json';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { CHAT } from '../agent/contract';
import { findAnyone, didYouMeanAnyone } from '../agent/find';
import { runTool } from '../agent/tools';
import { renderForModel } from '../agent/render';
import { bindPresent } from '../agent/present';
import { runQuestion } from '../agent/loop';
import { createSession } from '../agent/session';
import { scriptedClient, turn } from '../agent/testkit';
import type { GraphData } from '../backend/types';
import { HELPER_TEXTS, fixedTexts, splitStatements } from '../core/relate/exec';
import { RelateTabError } from '../core/relate/runner';
import { planFixed } from '../core/relate/fixed';
import { indexGraph } from '../graph/logic';
import type { RelateEngine, WholeId, WholeResult } from './engine';
import { createPageEngine } from './pageEngine';
import { createTabEngine } from './tabEngine';
import { demoGraph, demoMetaSha, realTab, type RealTab } from './tabEngine.testutil';
import { WHOLE_IDS } from './wholeGraph';
import { fold } from './search';
import { loopsWalk, outsideWalk } from './walk';
import { findableNodes, matchAnyone } from './wholeGraph';

const FULL = process.env.VEIL_FULL_EQ === '1';
vi.setConfig({ testTimeout: 300_000 }); // real engine, whole-graph walks: several seconds per sweep in node

type Args = Record<string, string | number>;
/** Everything but who ran it: ranBy and ms are the two fields that say so. */
const comparable = (r: WholeResult): string => JSON.stringify({ template: r.template, args: r.args, ui: r.ui, total: r.total, scope: r.scope });

describe('Relate in the tab answers every whole-graph question exactly as the page walker does (real engine, demo pack)', () => {
  let graph: GraphData;
  let page: RelateEngine;
  let tab: RelateEngine;
  let real: RealTab;
  const times: Record<string, number[]> = {};
  const pageMs: Record<string, number[]> = {};

  beforeAll(async () => {
    graph = demoGraph();
    page = createPageEngine(graph);
    real = await realTab();
    tab = createTabEngine(real.rt, graph, { sha: demoMetaSha(), page });
  }, 120_000);

  /** Ask both engines; null when equal, else a description. The tab result must say it was run by Relate in the tab, with its own time. */
  const same = async (id: WholeId, args: Args): Promise<string | null> => {
    const t0 = performance.now();
    const p = await page.whole!(id, args);
    (pageMs[id] ??= []).push(performance.now() - t0);
    const before = real.posted.length;
    const t = await tab.whole!(id, args);
    expect(t.ranBy, `${id} ${JSON.stringify(args)}: ranBy`).toBe('relate_tab');
    expect(typeof t.ms, `${id} ${JSON.stringify(args)}: this call has its engine time`).toBe('number');
    expect(real.posted.length, `${id} ${JSON.stringify(args)}: Relate was asked`).toBeGreaterThan(before);
    expect(p.ranBy).toBe('page');
    expect(p.ms).toBeNull();
    (times[id] ??= []).push(t.ms!);
    return comparable(p) === comparable(t) ? null : `${id} ${JSON.stringify(args)}`;
  };

  const sweep = async (id: WholeId, list: Args[]): Promise<void> => {
    const diffs: string[] = [];
    for (const a of list) {
      const d = await same(id, a);
      if (d) diffs.push(d);
    }
    expect(diffs).toEqual([]);
  };

  it('dataset_stats (counts_nodes, counts_rels, entity_countries)', async () => { await sweep('dataset_stats', [{}]); });
  it('top_owners (top_holders, holder_total) at k 1, 10, 57 and 100', async () => { await sweep('top_owners', [1, 10, 57, 100].map((k) => ({ k }))); });
  it('top_officers (officer_counts, officer_total) at k 1, 10, 57 and 100', async () => { await sweep('top_officers', [1, 10, 57, 100].map((k) => ({ k }))); });
  it('loops_anywhere (cycles_all, deduped and ordered as the page) at n 1, 5, 11 and 20', async () => { await sweep('loops_anywhere', [1, 5, 11, 20].map((n) => ({ n }))); });
  it('held_outside_uk (offshore_paths, the nearest owner as the page) at n 1, 10, 50', async () => { await sweep('held_outside_uk', [1, 10, 50].map((n) => ({ n }))); });
  it('suggest_companies (cycles_all, offshore_paths, board_right, deepest_chain) at k 1 to 10', async () => {
    await sweep('suggest_companies', Array.from({ length: 10 }, (_, i) => ({ k: i + 1 })));
  }, 120_000);
  it('suggest_companies with each intent (any, loops, abroad, deep, board, uk) at k 1, 5 and 10: the same ids, in the same order, as the page', async () => {
    await sweep('suggest_companies', ['any', 'loops', 'abroad', 'deep', 'board', 'uk'].flatMap((intent) => [1, 5, 10].map((k) => ({ k, intent }))));
  }, 120_000);

  const NEEDLES = [
    'park', 'ltd', 'limited', 'amara', 'edith', 'zz03118', 's.a.', 'alder bridge', 'harlow', 'zorvex', 'EDDY PARK', 'eddy  park  health', 'zzzzqq', 'protected', 'person',
    'a', 'e:W0500', 'plc', 'holdings', 'cascade foods', 'thistle', 'lark shaw', 'harbor light', 'clover mill', 'ostrel',
  ];
  it('find_anyone (the one Relate text, rank, protected persons left out and total on the page) at k 5, 12 and 300', async () => {
    const list: Args[] = NEEDLES.flatMap((q) => [5, 12, 300].map((k) => ({ q, k })));
    list.push({ q: 'harlow' }); // the default k
    await sweep('find_anyone', list);
  }, 300_000);
  /** Every distinct word of every name that find_anyone can show (the protected persons are not findable), folded. */
  const nameWords = (): string[] => [...new Set(findableNodes(indexGraph(graph)).flatMap((f) => f.name.split(' ')).filter((w) => w !== ''))].sort();
  it('find_anyone (B1 FIX-2 S1): the ids Relate returns, kept to the findable nodes, are exactly the page\'s match set: no more and no fewer', async () => {
    const findable = findableNodes(indexGraph(graph));
    const diffs: string[] = [];
    let checked = 0;
    for (const q of FULL ? [...NEEDLES, ...nameWords()] : NEEDLES) {
      const needle = fold(q);
      if (needle === '') continue;
      const ids = new Set(((await real.rt.fixed({ source: 'helper', id: 'find_anyone' }, { q: needle }, { lane: 'user' })).rows as { id?: unknown }[]).flatMap((r) => (typeof r.id === 'string' ? [r.id] : [])));
      const mine = findable.filter((f) => ids.has(f.node.id)).map((f) => f.node.id).sort();
      const theirs = matchAnyone(findable, q).map((n) => n.id).sort();
      checked += theirs.length;
      if (JSON.stringify(mine) !== JSON.stringify(theirs)) diffs.push(`${q}: Relate ${mine.length}, page ${theirs.length}`);
    }
    expect(checked).toBeGreaterThan(1000); // the needles do match something
    expect(diffs).toEqual([]);
  });
  it.runIf(FULL)('find_anyone over every distinct name word (VEIL_FULL_EQ=1): the whole answer equals the page\'s, at k 12', async () => {
    const words = nameWords();
    expect(words.length).toBeGreaterThan(300);
    await sweep('find_anyone', words.map((q) => ({ q, k: 12 })));
  }, 600_000);
  it('find_anyone: an entity whose name is not published is no name to find, on either engine (35 on the demo)', async () => {
    for (const e of [page, tab]) {
      const r = await e.whole!('find_anyone', { q: 'published', k: 300 });
      expect(r.total).toBe(0);
      expect(r.ranBy).toBe(e === tab ? 'relate_tab' : 'page');
    }
  });
  describe('the placeholder is not a name (Orbit FIX-1): a search for it is one plain "no published name" answer, the same on both engines', () => {
    const PLACEHOLDER_ASKS = ['Name not published', 'name not published', 'NAME NOT PUBLISHED', '  Name   not  published ', 'Name\tnot\npublished', 'Náme not published'];
    const WORDS = JSON.parse(JSON.stringify(uiText)).agent.whole.empty as Record<string, string>;
    const noticeOf = (r: WholeResult): { code: string; text: string } => {
      const c = r.ui.components.find((x) => x.kind === 'notice') as { code: string; text: string } | undefined;
      return { code: c?.code ?? '', text: c?.text ?? '' };
    };
    it('says there is no published name to find: no hits, not the 35, one fixed sentence, equal on the page and in the tab', async () => {
      expect(typeof WORDS.find_anyone_unnamed).toBe('string');
      for (const q of PLACEHOLDER_ASKS) {
        const p = await page.whole!('find_anyone', { q, k: 300 });
        const t = await tab.whole!('find_anyone', { q, k: 300 });
        for (const r of [p, t]) {
          expect(r.total, q).toBe(0);
          expect(noticeOf(r), q).toEqual({ code: 'no_rows', text: WORDS.find_anyone_unnamed });
          expect(JSON.stringify(r.ui), q).not.toContain('"kind":"table"');
        }
        expect(comparable(t), q).toBe(comparable(p));
      }
      // the ordinary "nothing matches" sentence is still its own
      expect(noticeOf(await page.whole!('find_anyone', { q: 'zzzzqqqq' })).text).toBe(WORDS.find_anyone);
    });
    it('asks Relate nothing for the placeholder and does not claim it ran', async () => {
      const before = real.posted.length;
      const t = await tab.whole!('find_anyone', { q: 'Name not published' });
      expect(real.posted.length).toBe(before);
      expect(t.ranBy).toBe('page');
      expect(t.ms).toBeNull();
    });
    it('the model\'s tool gives no did-you-mean list of unnamed or near names, on either engine', async () => {
      for (const q of PLACEHOLDER_ASKS) {
        for (const e of [page, tab]) {
          const r = await runTool(e, 'find_anyone', { q });
          expect(r.ok, q).toBe(true);
          expect(r.total, q).toBe(0);
          expect(r.suggest, q).toBeUndefined();
          expect(JSON.stringify(r.named ?? null), q).not.toContain('Name not published');
        }
      }
      // a name that only contains the words is still searched as before
      expect((await runTool(page, 'find_anyone', { q: 'Eddy Park Helth Ltd' })).suggest).toBeDefined();
    });
    it('the forgiving search does not turn the placeholder into other searches', async () => {
      const before = real.posted.length;
      expect(await didYouMeanAnyone(tab, 'Name not published')).toEqual([]);
      expect(real.posted.length).toBe(before); // not one word of it was searched
      expect((await findAnyone(tab, 'Name not published Ltd', 5)).total).toBe(0); // with a form word added it is no longer the placeholder, and nothing is named by it
    });
  });
  it('find_anyone never returns a protected person, on either engine', async () => {
    const r = await tab.whole!('find_anyone', { q: 'protected', k: 300 });
    expect(r.total).toBe(0);
    for (const q of ['person', 'a']) {
      const t = await tab.whole!('find_anyone', { q, k: 300 });
      expect(JSON.stringify(t.ui)).not.toContain('Protected person');
    }
  });

  it('search provenance follows whether Relate ran, including for a needle that expands during folding', async () => {
    const q = '℀'.repeat(41); // This valid tool input folds to 123 characters.
    for (const name of ['find_anyone']) {
      const before = real.posted.length;
      const t = await runTool(tab, name, { q });
      const queried = real.posted.length > before;
      expect(t.ok, name).toBe(true);
      expect(t.ranRelate, name).toBe(queried ? true : undefined);
      if (process.env.VEIL_PARITY_GATE === '1') expect(queried, `Page-only path: ${name} with an expanded needle`).toBe(true);
    }
  });

  const nodeIds = (): string[] => graph.nodes.map((n) => n.id);
  it('neighbours_of (nbr_typed_out, nbr_typed_in): a sample of every kind, or all 800 nodes with VEIL_FULL_EQ=1', async () => {
    const index = indexGraph(graph);
    const ids = nodeIds();
    const top = ['p:W0009', 'e:W0002', 'e:W0500', 'c:ZZ031182', 'c:ZZ030001'];
    const loopC = graph.nodes.filter((n) => n.label === 'Company' && loopsWalk(index, n.id).items.length > 0).map((n) => n.id).slice(0, 20);
    const outC = graph.nodes.filter((n) => n.label === 'Company' && outsideWalk(index, n.id).items.length > 0).map((n) => n.id).slice(0, 20);
    const prot = graph.nodes.filter((n) => n.text === 'Protected person').map((n) => n.id).slice(0, 5);
    const sample = FULL ? ids : [...new Set([...top, ...loopC, ...outC, ...prot, ...ids.filter((_, i) => i % 40 === 0)])];
    expect(sample.length).toBeGreaterThanOrEqual(FULL ? 800 : 50);  // OWNER-998B: the 800-node cut (was 9,600 and 200)
    const diffs: string[] = [];
    for (const id of sample) {
      for (const k of FULL ? [50] : [20, 50, 1]) {
        const d = await same('neighbours_of', { id, k });
        if (d) diffs.push(d);
      }
    }
    expect(diffs).toEqual([]);
  }, FULL ? 7_200_000 : 300_000);

  it('owner_view (nbr_typed_out, nbr_typed_in; holdings, offices, holders and shared companies) equals the page: top holders, an officer entity, a company, a protected person, a node with no link', async () => {
    const index = indexGraph(graph);
    const prot = graph.nodes.filter((n) => n.text === 'Protected person').map((n) => n.id).slice(0, 3);
    const nolink = graph.nodes.filter((n) => !index.incident.has(n.id)).map((n) => n.id).slice(0, 2);
    expect(prot.length).toBeGreaterThan(0);
    expect(nolink.length).toBeGreaterThan(0);
    const ids = ['p:W0009', 'e:W0500', 'e:W0002', 'e:W0006', 'c:ZZ030001', 'c:ZZ031182', 'c:ZZ030047', ...prot, ...nolink];
    const list: Args[] = ids.flatMap((id) => [1, 12, 50].map((k) => ({ id, k })));
    list.push({ id: 'e:W0500' }); // the default k
    await sweep('owner_view', list);
    const none = await tab.whole!('owner_view', { id: nolink[0]! });
    expect(none.total).toBe(0);
  }, 300_000);

  it('company_view (nbr_typed_in, then nbr_typed_out of the holders) equals the page: Alder Bridge, a company with officers, one with no holder, one with no link, a holder\'s sister companies', async () => {
    const index = indexGraph(graph);
    const noHolder = graph.nodes.filter((n) => n.label === 'Company' && (index.inControls.get(n.id) ?? []).length === 0).map((n) => n.id).slice(0, 3);
    const nolink = graph.nodes.filter((n) => !index.incident.has(n.id)).map((n) => n.id).slice(0, 2);
    const withOfficers = graph.nodes.filter((n) => n.label === 'Company' && (index.incident.get(n.id) ?? []).some((e) => e.type === 'OFFICER_OF')).map((n) => n.id).slice(0, 5);
    const sample = FULL ? graph.nodes.filter((n) => n.label === 'Company').map((n) => n.id) : [];
    await sweep('company_view', [...new Set(['c:ZZ030047', 'c:ZZ031182', 'c:ZZ030001', ...withOfficers, ...noHolder, ...nolink, ...sample])].map((id) => ({ id })));
  }, FULL ? 7_200_000 : 300_000);

  it('owner_view and company_view for an id the graph does not hold are the page\'s refusal: no query, ranBy page', async () => {
    for (const id of ['owner_view', 'company_view'] as const) {
      const before = real.posted.length;
      const r = await tab.whole!(id, { id: 'c:NOPE' });
      expect([r.ranBy, r.ms, real.posted.length]).toEqual(['page', null, before]);
      expect(comparable(r)).toBe(comparable(await page.whole!(id, { id: 'c:NOPE' })));
    }
  });

  it('neighbours_of for an id the graph does not hold is the page\'s refusal: no query, ranBy page', async () => {
    const before = real.posted.length;
    const r = await tab.whole!('neighbours_of', { id: 'c:NOPE' });
    expect(r.ranBy).toBe('page');
    expect(r.ms).toBeNull();
    expect(real.posted.length).toBe(before);
    expect(comparable(r)).toBe(comparable(await page.whole!('neighbours_of', { id: 'c:NOPE' })));
  });

  it('the page and the tab refuse the same bad arguments the same way (page words, nothing sent to Relate)', async () => {
    const before = real.posted.length;
    for (const [id, args] of [['top_owners', { k: 0 }], ['top_owners', { k: 101 }], ['find_anyone', { q: '' }], ['dataset_stats', { k: 1 }], ['loops_anywhere', { n: 21 }], ['owner_view', { id: 'e:W0500', k: 51 }], ['owner_view', { id: '' }], ['company_view', { id: 'c:ZZ030047', k: 1 }], ['suggest_companies', { k: 5, intent: 'everything' }]] as [WholeId, Args][]) {
      const t = await tab.whole!(id, args);
      expect(t.ranBy).toBe('page');
      expect(comparable(t)).toBe(comparable(await page.whole!(id, args)));
    }
    expect(real.posted.length).toBe(before);
  });

  it('a time is only the engine time of this call: two asks, two times, no time carried over', async () => {
    const a = await tab.whole!('top_owners', { k: 3 });
    const b = await tab.whole!('top_owners', { k: 3 });
    expect(a).not.toBe(b);
    expect(a.ms).toBeGreaterThan(0);
    expect(b.ms).toBeGreaterThan(0);
  });

  describe('where the forgiveness comes from (Orbit ruling (c)): the normaliser, not a Relate query', () => {
    it('Ltd and Limited: the Relate text finds the name as written, the normaliser (find.ts coreOf) retries the core', async () => {
      const before = real.posted.length;
      const t = await findAnyone(tab, 'Eddy Park Health Limited', 5);
      const after = real.posted.length;
      const p = await findAnyone(page, 'Eddy Park Health Limited', 5);
      expect(t.ranBy).toBe('relate_tab');
      expect(t.total).toBeGreaterThan(0);
      expect(JSON.stringify(t.ui)).toContain('Eddy Park Health Ltd');
      expect(comparable(t)).toBe(comparable(p));
      // every statement posted for it is one fixed find_anyone text, with a plain folded needle: the typo handling is not in the text
      const mine = real.posted.slice(before, after);
      expect(mine.length).toBeGreaterThanOrEqual(2); // the name as written, then its core
      for (const c of mine) expect(c.text).toBe(HELPER_TEXTS.find_anyone);
      expect(mine.map((c) => c.params.q)).toEqual(['eddy park health limited', 'eddy park health'].slice(0, mine.length));
    });
    it('did-you-mean: a typo gets the same near names on Relate as on the page (the Dice score is the normaliser\'s)', async () => {
      for (const q of ['Eddy Park Helth Ltd', 'Harlow Corporat Services', 'Zorvex Q']) {
        const t = await didYouMeanAnyone(tab, q);
        const p = await didYouMeanAnyone(page, q);
        expect(t, q).toEqual(p);
      }
      expect((await didYouMeanAnyone(tab, 'Eddy Park Helth Ltd')).map((h) => h.text)).toContain('Eddy Park Health Ltd');
    });
    it('the tool: a name that is not there carries suggest, found through Relate', async () => {
      const t = await runTool(tab, 'find_anyone', { q: 'Eddy Park Helth Ltd' });
      const p = await runTool(page, 'find_anyone', { q: 'Eddy Park Helth Ltd' });
      expect(t.ok).toBe(true);
      expect(t.suggest).toEqual(p.suggest);
      expect(t.suggest!.map((s) => s[2])).toContain('Eddy Park Health Ltd');
    });
  });

  describe('every registered tool through runTool (the model\'s own path) says who ran it', () => {
    const CALLS: [string, Args][] = [
      ['owners_of', { id: 'c:ZZ031182' }], ['cycles_of', { id: 'c:ZZ031182' }],
      ['outside_uk', { id: 'c:ZZ031182' }], ['group_of', { id: 'c:ZZ031182' }], ['path_between', { a: 'c:ZZ030001', b: 'c:ZZ030002' }],
      ['dataset_stats', {}], ['top_owners', { k: 5 }], ['loops_anywhere', { n: 5 }], ['held_outside_uk', { n: 5 }], ['suggest_companies', { k: 5 }],
      ['find_anyone', { q: 'harlow' }], ['neighbours_of', { id: 'e:W0500', k: 10 }], ['top_officers', { k: 5 }],
      ['owner_view', { id: 'e:W0500', k: 5 }], ['company_view', { id: 'c:ZZ030047' }],
    ];
    // The ONE tool with no page-parity answer: read_cypher (D-31 tier 2) runs the model's own text, which no page walker can answer, and only on a
    // read-only store (the READ-ONLY rule). Its tab behaviour is pinned in tabCypher.aibrain.test.ts and tabCypherWhole.test.ts. Any other tool
    // that is not in CALLS (above) still fails this test.
    // recall_previous (the page's session, session.ts) and present (ends a question, lane 14b-B2) run no query at all: nothing for Relate to answer.
    // company_profile (OWNER-1039) is run by the loop, not by runTool: the page runs its own fixed set (profile.ts runProfile, pinned in profile.test.ts and profile.loop.test.ts) and writes the card.
    // They are named here one by one, never as a pattern.
    const NO_PAGE_PARITY: readonly string[] = ['insight_flags', 'breakdown', 'read_cypher', 'recall_previous', 'present', 'company_profile'];
    const queryTools = (): string[] => CHAT.tools.map((t) => t.name);
    const covered = (tools: string[]): boolean => JSON.stringify([...CALLS.map(([name]) => name), ...NO_PAGE_PARITY].sort()) === JSON.stringify([...tools].sort());
    it('accounts for the tools without page parity and catches a planted extra tool', () => {
      expect(NO_PAGE_PARITY).toEqual(['insight_flags', 'breakdown', 'read_cypher', 'recall_previous', 'present', 'company_profile']);
      expect(covered(queryTools())).toBe(true);
      expect(covered([...queryTools(), 'planted_extra_tool'])).toBe(false);
    });
    it('reads the filed Jasper facts and directed stakes through the real tab', async () => {
      const readOnly = await realTab({ mode: 'ro_built' });
      const engine = createTabEngine(readOnly.rt, graph, { sha: demoMetaSha(), page });
      const result = await runTool(engine, 'company_view', { id: 'c:ZZ030346' });
      const model = JSON.parse(renderForModel(result).split('\n')[1]!);
      expect(model.profile).toMatchObject({
        status: 'active', incorporated: '2011-01-15', accounts: 'micro-entity',
        sic: ['68100'], activity: ['Real estate'], address_shared: '2-4',
      });
      const links = model.items.flatMap((item: { links: unknown[] }) => item.links);
      for (const [id, source, target, band] of [
        ['r:00352', 'c:ZZ030345', 'c:ZZ030346', '25_50'],
        ['r:00353', 'c:ZZ030346', 'c:ZZ030347', '50_75'],
        ['r:00354', 'c:ZZ030345', 'c:ZZ030348', '25_50'],
        ['r:00355', 'c:ZZ030346', 'c:ZZ030349', '50_75'],
      ]) expect(links).toContainEqual(expect.objectContaining({
        id, holder_id: source, held_id: target, bands: expect.arrayContaining(['shares_' + band, 'votes_' + band]),
      }));
      expect(model.items.map((item: { row: unknown }) => item.row)).toEqual(expect.arrayContaining([
        expect.objectContaining({ role: 'director', appointed: '2012-03-03' }),
        expect.objectContaining({ role: 'director', appointed: '2026-08-14' }),
      ]));
    });

    it('binds filed Jasper facts and the full upstream path into the existing card', async () => {
      const readOnly = await realTab({ mode: 'ro_built' });
      const engine = createTabEngine(readOnly.rt, graph, { sha: demoMetaSha(), page });
      const id = 'c:ZZ030346';
      const profile = await runTool(engine, 'company_view', { id });
      const owners = await runTool(engine, 'owners_of', { id, max_depth: 8 });
      const spec = JSON.stringify({
        v: 1,
        lead: { t: 'The filed status is {0}, with {1} accounts and incorporation on {2}.', s: [
          'r1.profile.status', 'r1.profile.accounts', 'r1.profile.incorporated',
        ] },
        more: { t: 'The recorded activity is {0}, with a registered office shared by {1} companies.', s: [
          'r1.profile.activity', 'r1.profile.address_shared',
        ] },
        blocks: [{ k: 'table', r: 'r2', cols: ['path', 'stake', 'test'] }, { k: 'company', r: 'r1' }],
      });
      const bound = bindPresent(spec, [profile, owners], engine, 'tell me everything about jasper cross security ltd');
      expect(bound).toMatchObject({ ok: true, view: {
        lead: 'The filed status is active, with micro-entity accounts and incorporation on 2011-01-15.',
        more: 'The recorded activity is Real estate, with a registered office shared by 2-4 companies.',
        blocks: [
          { k: 'table', rows: [{ cells: [
            'Bruno O. → Jasper Roasting Ltd → Jasper Cross Security Ltd',
            'Each link: more than 25 percent', 'connected: a link in the chain is under half',
          ] }] },
          { k: 'groups' },
        ],
      } });
    });

    it('reads the Insights rankings through the real read-only tab', async () => {
      const readOnly = await realTab({ mode: 'ro_built' });
      const engine = createTabEngine(readOnly.rt, graph, { sha: demoMetaSha(), page });
      const result = await runTool(engine, 'insight_flags', { id: 'e:W0500' });
      expect(result).toMatchObject({ ok: true, ranRelate: true, total: 41 });
      expect(result.result?.ui.components.find((component) => component.kind === 'table')?.rows[0]).toMatchObject({
        node: 'c:ZZ030006',
        cells: { flags: 2, findings: 'Ownership loop · Nominee or busy officer' },
        on_hover: { do: 'highlight', edges: ['o:00069'] },
      });
    });

    it('recalls Jasper as the subject for the next related-nodes question', async () => {
      const id = 'c:ZZ030346';
      const session = createSession();
      const client = scriptedClient([
        { ok: true, turn: turn([
          { type: 'tool_use', id: 'path', name: 'owners_of', input: { id, max_depth: 8 } },
          { type: 'tool_use', id: 'profile', name: 'company_view', input: { id } },
        ], 'tool_use', 1, 's1') },
        { ok: true, turn: turn([{ type: 'text', text: 'Here are the recorded links.' }], 'end_turn', 2, 's2') },
      ]);
      const first = await runQuestion('tell me everything about jasper cross security ltd', { engine: tab, client, session });
      expect(first.kind).toBe('answered');
      const followUp = scriptedClient([
        { ok: true, turn: turn([
          { type: 'tool_use', id: 'recall', name: 'recall_previous', input: {} },
        ], 'tool_use', 1, 's1') },
        { ok: true, turn: turn([
          { type: 'tool_use', id: 'path', name: 'owners_of', input: { id, max_depth: 8 } },
          { type: 'tool_use', id: 'profile', name: 'company_view', input: { id } },
        ], 'tool_use', 2, 's2') },
        { ok: true, turn: turn([{ type: 'text', text: 'Here are the recorded links.' }], 'end_turn', 3, 's3') },
      ]);
      const second = await runQuestion('in text what can we observe about it and all of its related nodes?',
        { engine: tab, client: followUp, session });
      const result = followUp.requests[1]?.messages.at(-1)?.content[0];
      if (result?.type !== 'tool_result') throw new Error('missing recall result');
      expect(JSON.parse(result.content.split('\n')[1]!)).toMatchObject({ subjects: [id] });
      expect(second.kind).toBe('answered');
    });

    it('every tool runs a real query in the ready tab and keeps the page tool results', async () => {
      expect(covered(queryTools())).toBe(true);
      for (const [name, input] of CALLS) {
        const before = real.posted.length;
        const t = await runTool(tab, name, input);
        const p = await runTool(page, name, input);
        expect(t.ok, name).toBe(true);
        expect(t.ranRelate, name).toBe(true);
        expect(p.ranRelate, name).toBeUndefined();
        expect(real.posted.length, name).toBeGreaterThan(before);
        if (Array.isArray(t.result)) expect(t.result, name).toEqual(p.result);
        else {
          const tr = t.result as WholeResult;
          expect(tr.ranBy, name).toBe('relate_tab');
          expect(typeof tr.ms, name).toBe('number');
        }
        expect(JSON.stringify({ n: t.named, total: t.total, scope: t.scope })).toBe(JSON.stringify({ n: p.named, total: p.total, scope: p.scope }));
      }
    });
  });

  describe('the texts Relate ran are fixed texts', () => {
    it('every statement the tab posted is in fixedTexts()', () => {
      const fixed = fixedTexts();
      expect(real.posted.length).toBeGreaterThan(0);
      for (const c of real.posted) expect(fixed.has(c.text), c.text.slice(0, 60)).toBe(true);
    });
    it('every tool\'s Relate texts were really posted: the ten new helpers and the existing analytics texts', () => {
      const seen = new Set(real.posted.map((c) => c.text));
      const want = [
        'MATCH (e:Entity) RETURN e.country AS country, count(*) AS k', // entity_countries
        'MATCH (h)-[:CONTROLS]->(c:Company) RETURN h.id AS id, count(DISTINCT c) AS k ORDER BY k DESC, id LIMIT 100',
        'MATCH (h)-[:CONTROLS]->(:Company) RETURN count(DISTINCT h) AS k',
        'MATCH (h)-[:OFFICER_OF]->(c:Company) RETURN h.id AS id, count(DISTINCT c) AS k ORDER BY k DESC, id LIMIT 100',
        'MATCH (h)-[:OFFICER_OF]->(:Company) RETURN count(DISTINCT h) AS k',
        "MATCH ()-[r:CONTROLS]->(c:Company) WHERE 'appoints_directors' IN r.bands RETURN DISTINCT c.id AS id",
        'MATCH (n) WHERE NOT n:Meta AND (toLower(coalesce(n.name, n.display)) CONTAINS $q OR toLower(n.number) CONTAINS $q) RETURN n.id AS id',
        "MATCH (a)-[r]->(b) WHERE a.id IN $ids AND type(r) <> 'MAYBE_SAME' RETURN r.id AS r, type(r) AS t, a.id AS a, b.id AS b",
        "MATCH (a)<-[r]-(b) WHERE a.id IN $ids AND type(r) <> 'MAYBE_SAME' RETURN r.id AS r, type(r) AS t, a.id AS a, b.id AS b, r.bands AS bands", // CONTROL-1087: and the bands of the link
      ];
      for (const t of want) expect(seen.has(t), t.slice(0, 70)).toBe(true);
      // deepest_chain is written from the company end (B0-3: the other direction took 42.6 s)
      expect([...seen].some((t) => t.includes('MATCH p = (c)<-[:CONTROLS*1..8]-(h)') && t.includes('RETURN c.id AS id, n'))).toBe(true);
      expect([...seen].some((t) => t.includes('(h)-[:CONTROLS*1..8]->(c)') && t.includes('RETURN c.id AS id, n'))).toBe(false);
    });
    it('every WHOLE id was asked at least once above', () => {
      expect(Object.keys(times).sort()).toEqual([...WHOLE_IDS].sort());
    });
  });

  describe('the comparator itself fails on a broken answer (the plant that proves a parity failure turns the suite red)', () => {
    it('a one-row change in a Relate-side result is reported', async () => {
      const t = await tab.whole!('top_owners', { k: 10 });
      const broken = structuredClone(t);
      const table = broken.ui.components.find((c) => c.kind === 'table')! as { rows: { cells: Record<string, unknown> }[] };
      table.rows[3]!.cells.held = 9999;
      expect(comparable(broken)).not.toBe(comparable(await page.whole!('top_owners', { k: 10 })));
      expect(comparable(t)).toBe(comparable(await page.whole!('top_owners', { k: 10 })));
    });
  });

  it('wrong helper params are refused before anything is posted', () => {
    const bad = (f: () => unknown): string | null => { try { f(); return null; } catch (e) { return e instanceof RelateTabError ? e.code : 'other'; } };
    expect(bad(() => planFixed({ source: 'helper', id: 'find_anyone' }, {}))).toBe('bad_params');
    expect(bad(() => planFixed({ source: 'helper', id: 'find_anyone' }, { q: '' }))).toBe('bad_params');
    expect(bad(() => planFixed({ source: 'helper', id: 'nbr_typed_out' }, { ids: 'x' }))).toBe('bad_params');
    expect(bad(() => planFixed({ source: 'helper', id: 'nbr_typed_in' }, { ids: ['a'], q: 'x' }))).toBe('bad_params');
    expect(bad(() => planFixed({ source: 'helper', id: 'top_holders' }, { k: 1 }))).toBe('bad_params');
  });

  it('report only: the Relate time of each tool (engine ms) and the page walk (wall ms, never shown), p50 / max', () => {
    const q = (xs: number[], p: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(p * xs.length))] ?? 0;
    const line = (xs: number[]) => `n ${xs.length} p50 ${q(xs, 0.5).toFixed(1)} max ${Math.max(...xs).toFixed(1)}`;
    const out = Object.keys(times).sort().map((k) => `${k}: relate ms ${line(times[k]!)} | page wall ms ${line(pageMs[k]!)}`);
    if (process.env.VEIL_EQ_TIMES) writeFileSync(process.env.VEIL_EQ_TIMES, `${out.join('\n')}\n`);
    expect(out.length).toBe(WHOLE_IDS.length);
    void splitStatements;
  });
});
