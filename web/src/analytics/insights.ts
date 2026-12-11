// The read model of the Insights page: what insights.json says, with every chip resolved, every count worded, and every company given the
// number its dossier address takes. The page draws this and holds no word of its own. A person has no route here: a row names a person
// by the one line the rules allow, and a company is the only thing a row links to. The raw reach id never reaches the page (the file holds
// only g<n> keys, which stay keys).
import type { BandValue, EdgeId, NodeChip, NodeId } from '../contracts/ui';
import { personText } from './privacy';
import { statementWords } from './signals';
import { A, fill, plural } from './text';
import type { DatasetRef, InsightCounts, Insights } from './types';

/** The loops the page lists; the chip and a line state the total when there are more (arch 5.2). */
export const LOOPS_SHOWN = 12;

/** The words that say how the ranking and the chains are judged, read by key. A test pins the promises in them (Orbit Q2). */
export const METHOD = { ranking: A.insights.ubo.how, chains: A.company.owners.note, rule: A.company.pscs.rule_note } as const;

/** 'c:ZZ040201' gives 'ZZ040201': the number a dossier address takes, never the id with its prefix. */
export const companyNumber = (id: NodeId): string => id.slice(id.indexOf(':') + 1);

export interface CompanyLink { id: NodeId; number: string; name: string }
export interface BlockView<R> { status: 'ok' | 'empty'; total: number; what: string; empty: string; chip: string | null; notes: string[]; rows: R[] }
export interface UboItemView { company: CompanyLink; band: BandValue; layers: string; majority: boolean }
export interface UboRowView { rank: number; key: string; person: string; companies: number; majority: number; majorityText: string; items: UboItemView[]; more: string | null }
export interface LoopRowView { size: number; sizeText: string; companies: CompanyLink[]; nodes: NodeId[]; edges: EdgeId[] }
export interface CountryRowView { country: string; class: 'cd_ot' | 'foreign' | 'other'; companies: number; owners: number; companiesText: string; ownersText: string }
export interface OffshoreChainView { top: { id: NodeId; name: string }; company: CompanyLink; layers: number; text: string; nodes: NodeId[]; edges: EdgeId[] }
export interface GroupRowView { key: string; label: CompanyLink; members: number; membersText: string; sample: CompanyLink[]; cutBelow: string | null }
export interface StatementRowView { code: string; words: string; companies: number; companiesText: string }

export interface InsightsView {
  dataset: DatasetRef;
  scope: string;
  glance: { counts: InsightCounts; companiesLabel: string };
  ubo: BlockView<UboRowView>;
  loops: BlockView<LoopRowView> & { note: string; cut: string | null };
  offshore: BlockView<CountryRowView> & { longest: OffshoreChainView[] };
  groups: BlockView<GroupRowView>;
  unidentified: BlockView<StatementRowView>;
}

/** Builds the read model. Pure: the same file always gives the same view. */
export function insightsView(ins: Insights): InsightsView {
  const scope = A.scope.demo;
  const chipOf = (id: NodeId): NodeChip => {
    const c = ins.nodes[id];
    if (!c) throw new Error(`insights has no chip for ${id}`);
    return c;
  };
  const link = (id: NodeId): CompanyLink => ({ id, number: companyNumber(id), name: chipOf(id).text });
  const uniq = (ids: NodeId[]): NodeId[] => [...new Set(ids)];
  const base = <R>(b: { status: 'ok' | 'empty'; total: number; notes: string[] }, what: string, empty: string, chip: string | null, rows: R[]): BlockView<R> =>
    ({ status: b.status, total: b.total, what, empty, chip, notes: [...b.notes], rows });
  const emptyText = (t: string) => fill(t, { scope });

  const ub = ins.blocks.ubo_ranking;
  const ubo = base<UboRowView>(ub, fill(A.insights.ubo.what, { scope }), emptyText(A.insights.ubo.empty),
    ub.items.length > 0 ? fill(A.insights.ubo.chip, { shown: ub.items.length, total: ub.total }) : null,
    ub.items.map((r) => ({
      rank: r.rank, key: r.person.key, person: personText({ label: 'Person', text: r.person.text, sub: r.person.sub }), companies: r.companies, majority: r.majority,
      majorityText: fill(A.insights.ubo.majority_of, { majority: r.majority, companies: r.companies }),
      items: r.items.map((i) => ({ company: link(i.company), band: i.band, layers: plural(A.insights.ubo.layers, i.layers), majority: i.majority })),
      more: r.items_total > r.items.length ? plural(A.insights.ubo.more, r.items_total - r.items.length) : null,
    })));

  const lp = ins.blocks.loops;
  const shownLoops = lp.items.slice(0, LOOPS_SHOWN);
  const cut = lp.total > shownLoops.length;
  const loops = {
    ...base<LoopRowView>(lp, A.insights.loops.what, emptyText(A.insights.loops.empty),
      lp.items.length === 0 ? null : cut ? fill(A.insights.loops.chip_cut, { shown: shownLoops.length, total: lp.total }) : plural(A.insights.loops.chip, lp.total),
      shownLoops.map((l) => {
        const ids = uniq(l.nodes);
        return { size: l.size, sizeText: plural(A.insights.loops.row, ids.length), companies: ids.map(link), nodes: l.nodes, edges: l.edges };
      })),
    note: A.insights.loops.note_demo,
    cut: cut ? fill(A.insights.loops.cut, { shown: shownLoops.length, total: lp.total }) : null,
  };

  const of = ins.blocks.offshore;
  const view = of.items[0];
  const offshore = {
    ...base<CountryRowView>(of, A.insights.offshore.what, emptyText(A.insights.offshore.empty),
      of.items.length > 0 ? plural(A.insights.offshore.chip, of.total) : null,
      (view?.by_country ?? []).map((c) => ({
        country: c.country === 'other' && c.class === 'other' ? A.insights.offshore.other_countries : c.country, class: c.class, companies: c.companies, owners: c.owners,
        companiesText: plural(A.insights.offshore.chip, c.companies), ownersText: plural(A.insights.offshore.owners, c.owners),
      }))),
    longest: (view?.longest ?? []).map((c) => ({
      top: { id: c.top, name: chipOf(c.top).text }, company: link(c.company), layers: c.layers,
      text: plural(A.insights.offshore.chain, c.layers, { name: chipOf(c.top).text }), nodes: c.nodes, edges: c.edges,
    })),
  };

  const gr = ins.blocks.groups;
  const groups = base<GroupRowView>(gr, A.insights.groups.what, emptyText(A.insights.groups.empty),
    gr.items.length > 0 ? fill(A.insights.groups.chip, { shown: gr.items.length, total: gr.total }) : null,
    gr.items.map((g) => ({
      key: g.key, label: link(g.label), members: g.members, membersText: fill(A.insights.groups.members, { n: g.members }), sample: g.sample.map(link),
      cutBelow: g.cut_below && g.cut_below > 0 ? plural(A.insights.groups.cut_below, g.cut_below) : null,
    })));

  const un = ins.blocks.unidentified;
  const unidentified = base<StatementRowView>(un, A.insights.unidentified.what, emptyText(A.insights.unidentified.empty),
    un.items.length > 0 ? plural(A.insights.unidentified.chip, un.total) : null,
    un.items.map((s) => ({ code: s.code, words: statementWords(s.code), companies: s.companies, companiesText: plural(A.insights.unidentified.chip, s.companies) })));

  return {
    dataset: ins.dataset, scope,
    glance: { counts: ins.counts, companiesLabel: A.insights.glance.companies },
    ubo, loops, offshore, groups, unidentified,
  };
}
