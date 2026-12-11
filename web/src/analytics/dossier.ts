// The company dossier as a pure view model: the facts, the direct holders, the people, the chains, loops, owners outside the UK, the group,
// the similar names and the signals, each block with the recorded Relate run of its own query. The blocks are computed with the Explore
// walkers (relate/walk.ts, relate/pageEngine.ts), so Explore and the dossier can never disagree, and the label on a person is the one rule
// (genui/psc.ts). Nothing here makes a link to a person, shows a raw reach id, or shows a person who asked not to be shown.
import type { BandBar, BandChart, BandValue, ChainCard, Component, EdgeChip, MiniGraph, NodeChip, NodeId, UiPayload } from '../contracts/ui';
import { chainTest, meetsPsc, type OwnerLabel } from '../genui/psc';
import { rangeText } from '../graph/bands.mjs';
import type { GraphIndex } from '../graph/logic';
import { chainCard, resultComponent, uiPayload } from '../relate/pageEngine';
import { templateById } from '../relate/templates';
import { groupWalk, loopsWalk, outsideWalk, ownersWalk, type ChainItem, type Found, type GroupItem } from '../relate/walk';
import uiText from '../../../contracts/ui_text.json';
import { runFor } from './runs';
import { signalsFrom } from './signals';
import { A, fill } from './text';
import { companyIdOf } from './world';
import type { Dossier, DossierBlock, DossierBlockId, DossierResult, HolderRow, PscLabel, PscRow, QueryId, SimilarRow, World } from './types';

/** A payload holds at most 8 components (parseUiPayload), so the chains block shows the 8 strongest and says it is truncated. */
export const OWNER_CARDS = 8;
const GROUP_LIMIT = 200;
const MAX_DEPTH = 8;
const MINI_NODES = 60;
const MINI_EDGES = 120;
const WORDS = uiText.bands as Record<string, string>;

/**
 * The index a dossier reads: the world's own, except that a protected person is no longer a person with a name. Whatever the chip carries,
 * the page shows the protected-person label and nothing else about them. Built once per world and kept.
 */
const safeIndexes = new WeakMap<World, GraphIndex>();
function safeIndex(world: World): GraphIndex {
  const hit = safeIndexes.get(world);
  if (hit) return hit;
  const hidden = Object.entries(world.facts.persons).filter(([, f]) => f.protected === 1).map(([id]) => id);
  let idx = world.index;
  if (hidden.length > 0) {
    const nodes = new Map(world.index.nodes);
    for (const id of hidden) {
      const c = nodes.get(id);
      if (c) nodes.set(id, { ...c, text: A.company.pscs.labels.protected, sub: null, badge: null });
    }
    idx = { ...world.index, nodes };
  }
  safeIndexes.set(world, idx);
  return idx;
}

function bandOf(e: EdgeChip): BandValue {
  const lo = e.lo ?? 0;
  const hi = e.hi ?? 2500;
  return { lo, hi, text: e.text ?? rangeText(lo, hi, WORDS) };
}

const kindOf = (c: NodeChip): HolderRow['kind'] => (c.label === 'Person' ? 'person' : c.label === 'Entity' ? 'entity' : 'company');
const refsOf = (nodes: Iterable<string>, edges: Iterable<string>) => ({ nodes: [...new Set(nodes)].sort(), edges: [...new Set(edges)].sort() });

function payload(tool: string, components: Component[], nodes: Iterable<string>, edges: Iterable<string>, focus: NodeId): UiPayload {
  const r = refsOf(nodes, edges);
  return uiPayload(tool, null, components, { highlight: r, glow: [], focus });
}

function pscLabel(world: World, e: EdgeChip): PscLabel {
  const f = world.facts.persons[e.src];
  if (f?.protected) return 'protected';
  if (f?.not_ranked) return 'not_ranked';
  return meetsPsc({ lo: e.lo, hi: e.hi, text: e.text }) ? 'ubo' : 'connected';
}

/** Whether a person is kept out of every owner label: not ranked, or asked not to be shown. The same two the people card holds back. */
const heldBack = (world: World) => (personId: string): boolean => {
  const f = world.facts.persons[personId];
  return !!f && (f.not_ranked === 1 || f.protected === 1);
};

/**
 * The owner label of one chain card of this world's dossier: the register's test the card draws (genui/psc.ts chainTest, AI-T2c), after the
 * exclusion. A person who is not ranked or protected at the top of a chain gets null, never ubo or connected.
 */
export function ownerLabelOf(world: World, card: ChainCard): OwnerLabel {
  return chainTest(card, heldBack(world))?.label ?? null;
}

/**
 * The other companies controlled by people of the same reach group, in this dataset only, the person's own other companies included (the
 * person is a member of the group). Never for a person who is not ranked or is protected, and never theirs for anybody else.
 */
function alsoOf(world: World, personId: NodeId, companyId: NodeId): NodeId[] {
  const f = world.facts.persons[personId];
  if (!f || f.reach === undefined || f.not_ranked || f.protected) return [];
  const out = new Set<NodeId>();
  for (const member of world.facts.reach[String(f.reach)] ?? []) {
    if (world.facts.persons[member]?.not_ranked || world.facts.persons[member]?.protected) continue;
    for (const e of world.index.outControls.get(member) ?? []) if (e.dst !== companyId && world.index.nodes.get(e.dst)?.label === 'Company') out.add(e.dst);
  }
  return [...out].sort();
}

function holdersChart(holders: HolderRow[], world: World, id: NodeId): UiPayload {
  const bars: BandBar[] = holders.map((h) => {
    const hidden = world.facts.persons[h.holder.id]?.protected === 1;
    return {
      key: h.edge.id, node: hidden ? null : h.holder, label: hidden ? A.company.pscs.labels.protected : h.holder.text, lo: h.band.lo, hi: h.band.hi,
      value: null, text: h.band.text, edge_ids: [h.edge.id], on_click: null,
    };
  });
  const chart: BandChart = {
    kind: 'band_chart', key: 'c0', title: A.company.holders.title, refs: refsOf(holders.map((h) => h.holder.id), holders.map((h) => h.edge.id)), truncated: false,
    mode: 'band', scale_max: 10000, bars,
  };
  return payload('holders', [chart], [id, ...holders.map((h) => h.holder.id)], holders.map((h) => h.edge.id), id);
}

function ownersPayload(idx: GraphIndex, found: Found<ChainItem>, id: NodeId): UiPayload {
  const shown = found.items.slice(0, OWNER_CARDS);
  const cards = shown.map((it, i) => chainCard(`c${i}`, fill(A.company.owners.kicker_other, { n: i + 1 }), it, 'owners', idx));
  return payload(templateById('owners')!.tool, cards, shown.flatMap((i) => i.nodes), shown.flatMap((i) => i.edges), id);
}

function loopsPayload(idx: GraphIndex, found: Found<ChainItem>, id: NodeId): { ui: UiPayload; cut: boolean } {
  const nodes = new Set<string>();
  const edges = new Set<string>();
  let cut = found.truncated;
  for (const l of found.items) {
    const n2 = new Set([...nodes, ...l.nodes]);
    const e2 = new Set([...edges, ...l.edges]);
    if (n2.size > MINI_NODES || e2.size > MINI_EDGES) { cut = true; break; }
    l.nodes.forEach((n) => nodes.add(n));
    l.edges.forEach((e) => edges.add(e));
  }
  const graph: MiniGraph = {
    kind: 'mini_graph', key: 'c0', title: A.company.loops.title, refs: refsOf(nodes, edges), truncated: cut, layout: 'loop',
    nodes: [...nodes].sort().map((n) => idx.nodes.get(n)!), edges: [...edges].sort().map((e) => idx.edges.get(e)!), focus: id, groups: null,
  };
  return { ui: payload(templateById('loops')!.tool, [graph], nodes, edges, id), cut };
}

function tablePayload(templateId: 'outside' | 'group', idx: GraphIndex, found: Found<ChainItem> | Found<GroupItem>, id: NodeId): UiPayload {
  return payload(templateById(templateId)!.tool, [resultComponent(templateById(templateId)!, found, idx)], found.nodes, found.edges, id);
}

/**
 * The dossier of a company number, from a world. `bad_number` when the number is not 2 to 10 letters and digits; `not_in_dataset` when the
 * dataset has no such company (the graph and the facts must both hold it, so the page shows nothing it cannot back).
 */
export function buildDossier(world: World, number: string): DossierResult {
  const id = companyIdOf(number);
  if (!id) return { ok: false, code: 'bad_number' };
  const facts = world.facts.companies[id];
  const idx = safeIndex(world);
  const company = idx.nodes.get(id);
  if (!facts || !company || company.label !== 'Company') return { ok: false, code: 'not_in_dataset' };

  const holders: HolderRow[] = (idx.inControls.get(id) ?? []).map((e) => {
    const holder = idx.nodes.get(e.src)!;
    return { holder, edge: e, band: bandOf(e), kind: kindOf(holder) };
  });
  const pscs: PscRow[] = holders.filter((h) => h.kind === 'person').map((h) => ({
    person: h.holder, edge: h.edge, band: h.band, label: pscLabel(world, h.edge), also: alsoOf(world, h.holder.id, id),
  }));

  const owners = ownersWalk(idx, id, MAX_DEPTH);
  const loops = loopsWalk(idx, id, MAX_DEPTH);
  const outside = outsideWalk(idx, id, MAX_DEPTH);
  const group = groupWalk(idx, id, GROUP_LIMIT, MAX_DEPTH);
  const signals = signalsFrom(world, id, { owners, outside });
  const similar: SimilarRow[] = (facts.similar ?? []).flatMap(([n, score]) => {
    const node = idx.nodes.get(n);
    return node ? [{ node, score }] : [];
  });

  const run = (q: QueryId) => runFor(q, world.runs, id);
  const block = (b: DossierBlockId, q: QueryId, status: DossierBlock['status'], ui: UiPayload | null): DossierBlock => ({ id: b, status, ui: status === 'empty' ? null : ui, run: run(q) });
  const empty = (n: number): 'ok' | 'empty' => (n === 0 ? 'empty' : 'ok');

  const loopsUi = loops.items.length > 0 ? loopsPayload(idx, loops, id) : null;
  const blocks: Record<DossierBlockId, DossierBlock> = {
    facts: block('facts', 'company_facts', 'ok', null),
    holders: block('holders', 'holders', empty(holders.length), holders.length > 0 ? holdersChart(holders, world, id) : null),
    pscs: block('pscs', 'holders', empty(pscs.length), null),
    owners: block('owners', 'owners', owners.items.length === 0 ? 'empty' : owners.items.length > OWNER_CARDS || owners.truncated ? 'truncated' : 'ok', owners.items.length > 0 ? ownersPayload(idx, owners, id) : null),
    loops: block('loops', 'loops', loops.items.length === 0 ? 'empty' : loopsUi!.cut ? 'truncated' : 'ok', loopsUi?.ui ?? null),
    outside: block('outside', 'outside', outside.items.length === 0 ? 'empty' : outside.truncated ? 'truncated' : 'ok', outside.items.length > 0 ? tablePayload('outside', idx, outside, id) : null),
    group: block('group', 'group', group.items.length === 0 ? 'empty' : group.items.length >= GROUP_LIMIT ? 'truncated' : 'ok', group.items.length > 0 ? tablePayload('group', idx, group, id) : null),
    similar: block('similar', 'similar_names', empty(similar.length), null),
    signals: block('signals', 'company_facts', empty(signals.length), null),
  };
  // the people card shows the holders run (one Run on Relate element per card), so its block says the same run
  blocks.pscs.run = blocks.holders.run;
  return { ok: true, dossier: { dataset: world.dataset, company, facts, holders, pscs, signals, similar, blocks } };
}

