import { runFor } from '../../analytics/runs';
import { signalsFrom, statementWords } from '../../analytics/signals';
import type { Insights, World } from '../../analytics/types';
import type { JsonObject } from '../../contracts/common';
import type { Refs } from '../../contracts/ui';
import { planFixed } from '../../core/relate/fixed';
import type { FixedRef } from '../../core/relate/runner';
import type { GraphIndex } from '../../graph/logic';
import { foundOf } from '../derive';
import type { RelateEngine, TemplateArgs } from '../engine';
import { refusalOf } from '../pageEngine';
import { templateById } from '../templates';
import { MAX_DEPTH, walkTemplate, type ChainItem, type Found } from '../walk';
import { OWNERS_ULTIMATE, ownersCutTitle, ownersEmpty, sectionsFor, type SectionSpec } from './sections';
import { nameOf, refsOf, shapeControl, shapeRows, stoppedByLimit, strings } from './shape';
import type { SubjectKind } from './subject';

export interface ReportSubject { id: string; kind: SubjectKind }
export interface ReportOptions {
  depth: number;
  path?: string | undefined;
  world?: World | undefined;
  insights?: Insights | undefined;
  signal?: AbortSignal;
  onSection?: (section: ReportSection) => void;
}
export interface Evidence {
  origin: 'relate_tab' | 'page' | 'recorded';
  name: string;
  text: string;
  params: JsonObject;
  rows: number | null;
  ms: number | null;
  statements: number;
  mode?: 'ro_built' | 'ro_cached';
}
export interface ReportSection extends SectionSpec {
  status: 'ok' | 'empty' | 'refused' | 'error' | 'waiting';
  rows: JsonObject[];
  answer: string;
  runs: Evidence[];
  lit: Refs;
  found?: Found<ChainItem>;
  pageJoin?: string;
}

const uniq = <T>(xs: T[]): T[] => [...new Set(xs)];
/** The owners section's own words: "ultimate" only when no chain was stopped by the Layers limit, else the limit is named. Nothing found names the limit too. */
const ownersWords = (rows: JsonObject[], depth: number): Partial<ReportSection> =>
  !rows.length ? { answer: ownersEmpty(depth) } : { title: rows.some(row => row.cut === true) ? ownersCutTitle(depth) : OWNERS_ULTIMATE };
const held = (status: ReportSection['status']) => status === 'ok' || status === 'empty';

export async function runReport(engine: RelateEngine, index: GraphIndex, subject: ReportSubject, options: ReportOptions): Promise<ReportSection[]> {
  const { id, kind } = subject;
  const { depth, path, world, insights, signal, onSection } = options;
  const person = index.nodes.get(id)?.label === 'Person';
  const specs = sectionsFor(kind, person);
  const tasks = new Map<string, Promise<ReportSection>>();
  // A fixed read can support multiple sections. Reusing that promise also keeps its timing from being counted twice.
  const reads = new Map<string, Promise<{ rows: JsonObject[]; evidence: Evidence } | null>>();
  const query = (ref: FixedRef, params: JsonObject) => {
    const key = JSON.stringify([ref, params]);
    const prior = reads.get(key);
    if (prior) return prior;
    const result = (async () => {
      signal?.throwIfAborted();
      const got = await engine.query?.(ref, params, signal);
      if (!got || got.mode === 'rw_memory') return null;
      const plan = planFixed(ref, params);
      return { rows: got.rows, evidence: { origin: 'relate_tab' as const, name: plan.name, text: plan.text, params: { ...plan.steps[0]?.params, ...params }, rows: got.rows.length, ms: got.ms, statements: plan.steps.length, mode: got.mode } };
    })();
    reads.set(key, result);
    return result;
  };
  let busy = 0;
  const queue: (() => void)[] = [];
  const fixed = async (...args: Parameters<typeof query>) => {
    if (busy === 3) await new Promise<void>(resolve => queue.push(resolve));
    else busy++;
    try { return await query(...args); }
    finally {
      const next = queue.shift();
      if (next) next();
      else busy--;
    }
  };
  const resolve = (spec: SectionSpec): Promise<ReportSection> => {
    const prior = tasks.get(spec.id);
    if (prior) return prior;
    const result = Promise.resolve().then(() => section(spec)).then(value => {
      if (!signal?.aborted) onSection?.(value);
      return value;
    });
    tasks.set(spec.id, result);
    return result;
  };
  const get = (key: string) => resolve(specs.find(spec => spec.id === key)!);

  async function section(spec: SectionSpec, ownerDepth = depth): Promise<ReportSection> {
    const finish = (
      rows: JsonObject[], runs: Evidence[] = [], partial: Partial<ReportSection> = {},
    ): ReportSection => ({
      ...spec, status: rows.length ? 'ok' : 'empty', rows, runs,
      answer: rows.length ? '' : spec.empty ?? 'None recorded for this subject.',
      lit: spec.id === 'C12' ? { nodes: [], edges: [] } : refsOf(index, rows), ...partial,
    });
    const waiting = () => finish([], [], { status: 'waiting', answer: 'Waits for Relate in your tab.' });
    try {
      signal?.throwIfAborted();
      if (spec.template) {
        if (spec.template === 'path' && !path) return finish([], [], { status: 'waiting', answer: 'Choose another company to trace a path.' });
        const t = templateById(spec.template)!;
        const args: TemplateArgs = spec.template === 'path' ? { a: id, b: path! } : { company: id, ...(spec.template === 'owners' ? { n: ownerDepth } : {}) };
        const check = refusalOf(t, args, index);
        if (!check.ok) return finish([], [], { status: 'refused', answer: check.ui.caption ?? 'Choose two different companies.' });
        const ref = { source: 'template', id: t.id, values: check.values } as const;
        const hit = await fixed(ref, {});
        const plan = planFixed(ref, {});
        const runs: Evidence[] = hit ? [hit.evidence] : [{ origin: 'page', name: plan.name, text: plan.text, params: plan.steps[0]!.params, rows: null, ms: null, statements: 0 }];
        let groupEdges: string[] = [];
        if (hit && t.id === 'group' && hit.rows.length) {
          const other = await fixed({ source: 'helper', id: 'group_edges' }, { ids: [id, ...hit.rows.map(row => String(row.id))] });
          if (!other) return waiting();
          runs.push(other.evidence);
          groupEdges = other.rows.map(row => String(row.id));
        }
        const found = hit ? foundOf(t.id, id, hit.rows, index, groupEdges) : walkTemplate(index, t.id, check.values);
        const rows = found.items.map((item): JsonObject => {
          if ('id' in item) return { id: item.id, hops: item.hops };
          const row: JsonObject = { nodes: item.nodes, edges: item.edges };
          return t.id === 'owners' && stoppedByLimit(index, row, ownerDepth) ? { ...row, cut: true } : row;
        });
        return finish(rows, runs, {
          lit: { nodes: found.nodes, edges: found.edges }, ...(t.id === 'group' ? {} : { found: found as Found<ChainItem> }),
          ...(t.id === 'owners' && spec.id === 'C4' ? ownersWords(rows, ownerDepth) : {}),
        });
      }
      if (spec.query) {
        const params: JsonObject = kind === 'company'
          ? ['company_facts', 'holders', 'similar_names'].includes(spec.query) ? { id } : { company: id }
          : person ? { person: id } : { entity: id };
        const hit = await fixed({ source: 'analytics', id: spec.query }, params);
        if (!hit) return waiting();
        const rows = shapeRows(index, id, spec.id, hit.rows);
        const facts = world?.facts.companies[id];
        return finish(rows, [hit.evidence], spec.id === 'C3' && rows.length === 0 && facts?.statements.length
          ? { answer: `No holder recorded. ${facts.statements.map(statementWords).join(' ')}`, pageJoin: 'Statement from the snapshot facts.' } : {});
      }
      switch (spec.id) {
        case 'C2': {
          const holders = await get('C3');
          const owners = depth === MAX_DEPTH ? await get('C4') : await section({ ...spec, template: 'owners' }, MAX_DEPTH);
          if (holders.status === 'error' || owners.status === 'error') return finish([], [], { status: 'error', answer: 'The control reads failed.' });
          const direct = held(holders.status) ? holders.rows : (index.inControls.get(id) ?? []).map(edge => ({ edge: edge.id }));
          const control = shapeControl(index, id, direct, owners.rows);
          return finish(control.answer ? [{ answer: control.answer }] : [], uniq([...holders.runs, ...owners.runs]), {
            lit: control.lit, ...(!held(holders.status) ? { pageJoin: 'Direct holdings worked out in this page.' } : {}),
          });
        }
        case 'C13': {
          if (!world) return finish([], [], { status: 'waiting', answer: 'Waits for the snapshot facts.' });
          const sources = await Promise.all(['C3', 'C4', 'C6', 'C7'].map(get));
          if (sources.some(s => s.status === 'error')) return finish([], [], { status: 'error', answer: 'A signal input failed to run.' });
          const owners = sources[1]?.found;
          const outside = sources[3]?.found;
          if (!owners || !outside) return waiting();
          const signals = signalsFrom(world, id, { owners, outside });
          return finish(signals.map(s => ({ answer: s.text })), uniq(sources.flatMap(s => s.runs)), {
            lit: { nodes: uniq(signals.flatMap(s => s.refs.nodes)), edges: uniq(signals.flatMap(s => s.refs.edges)) },
            pageJoin: 'Worked out in this page from the linked reads and snapshot facts.',
          });
        }
        case 'P1': return finish([{ answer: nameOf(index, id) }]);
        case 'P6': {
          if (!insights || !world) return finish([], [], { status: 'waiting', answer: 'Waits for the recorded ranking.' });
          const rank = insights.blocks.ubo_ranking.items.find(r => r.person.key === id || world.facts.reach[r.person.key]?.includes(id));
          const run = runFor('ubo_paths', world.runs);
          if (run.state !== 'recorded') return finish([], [], { status: 'waiting', answer: 'The build has no recorded ranking.' });
          return finish(rank ? [{ answer: `Rank ${rank.rank} among owners · ${rank.companies} companies` }] : [], [{
            origin: 'recorded', name: 'ubo_paths', text: run.query.text, params: run.query.params, rows: run.rows, ms: run.ms, statements: 0,
          }]);
        }
        case 'O2': {
          const roles = await get('O1');
          if (!held(roles.status)) return finish([], [], { status: roles.status, answer: roles.answer });
          if (!insights || !world) return finish([], [], { status: 'waiting', answer: 'Waits for the snapshot facts.' });
          const outside = new Set(insights.blocks.offshore.items.flatMap(row => row.longest.map(chain => chain.company)));
          const rows = roles.rows.flatMap(row => {
            const company = String(row.company);
            const f = world.facts.companies[company];
            const recordedOutside = runFor('outside', world.runs, company);
            const offshore = outside.has(company) || (recordedOutside.state === 'recorded' && (recordedOutside.rows ?? 0) > 0);
            const patterns = [f?.loop ? 'Ownership loop' : '', offshore ? 'Owner outside the UK' : '',
              f && !world.index.inControls.get(company)?.length ? 'No recorded holder' : ''].filter(Boolean);
            return patterns.length ? [{ ...row, answer: `${nameOf(index, company)} · ${patterns.join(' · ')}` }] : [];
          });
          return finish(rows, roles.runs, { pageJoin: 'Page join with snapshot facts, recorded outside-UK counts and the recorded offshore sample.' });
        }
        case 'O4': {
          const hit = await fixed({ source: 'helper', id: 'officer_counts' }, {});
          if (!hit) return waiting();
          const rank = hit.rows.findIndex(row => row.id === id);
          return finish(rank < 0 ? [] : [{ answer: `Rank ${rank + 1} among officers · ${hit.rows[rank]!.k} companies` }], [hit.evidence]);
        }
        case 'A2': {
          const holdings = await get('A1');
          if (!held(holdings.status)) return finish([], [], { status: holdings.status, answer: holdings.answer });
          const counts = new Map<string, number>();
          for (const row of holdings.rows) {
            const band = strings(row.bands).join(', ') || 'Band unstated';
            counts.set(band, (counts.get(band) ?? 0) + 1);
          }
          return finish([...counts].map(([band, count]) => ({ answer: band.replaceAll('_', ' '), count, total: holdings.rows.length })), holdings.runs, { lit: holdings.lit, pageJoin: 'Grouped in this page from the holding rows.' });
        }
        case 'A4': return finish([{ answer: 'This person holds too many companies to rank, so the ranking leaves them out and calls them connected.' }]);
        default: return finish([]);
      }
    } catch {
      return finish([], [], { status: 'error', answer: 'The query could not be completed.' });
    }
  }

  return Promise.all(specs.map(resolve));
}
