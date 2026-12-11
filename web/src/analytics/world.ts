// The world a page works in: the graph (indexed once), the facts and the recorded runs of one dataset. Pure assembly plus one memoised loader.
// A failed load is forgotten so Retry loads again. A runs file this build does not hold is a world with no runs (every run then reads
// "not built"). A runs file that is in the build but did not load (network, bad bytes) is an error state, never "not built". A runs or
// facts file that belongs to another snapshot is refused, never shown.
import { useEffect, useState } from 'preact/hooks';
import type { GraphData } from '../backend/types';
import { ContractError } from '../contracts/common';
import type { NodeId } from '../contracts/ui';
import type { DatasetId } from '../data/datasets';
import { DataError, loadFacts, loadGraph, loadRuns } from '../data/files';
import { indexGraph } from '../graph/logic';
import type { Facts, PageMeasure, Runs, World } from './types';

export type WorldState = { state: 'loading' } | { state: 'ready'; world: World } | { state: 'error'; code: 'no_dataset' | 'load_failed' | 'bad_file' };

/** Assembles a world. The graph is indexed here, once; `facts.dataset` names the dataset. */
export function makeWorld(parts: { graph: GraphData; facts: Facts; runs: Runs | null }): World {
  return { dataset: parts.facts.dataset, graph: parts.graph, index: indexGraph(parts.graph), facts: parts.facts, runs: parts.runs };
}

const worlds = new Map<DatasetId, Promise<World>>();
/** Forget every loaded world. For tests, and for a Retry that wants a clean start. */
export const forgetWorlds = (): void => worlds.clear();

/** True for the one failure of data/files.ts that means "this build has no such file", as against "the file is there and did not load". */
export const isNotInBuild = (e: unknown): boolean => e instanceof DataError && e.code === 'load_failed' && / is not in this build\.$/.test(e.message);

async function load(ds: DatasetId): Promise<World> {
  const [graph, facts] = await Promise.all([loadGraph(ds), loadFacts(ds)]);
  if (facts.dataset.id !== ds) throw new ContractError('facts.dataset.id', `is ${facts.dataset.id}, not ${ds}`);
  let runs: Runs | null;
  try {
    runs = await loadRuns(ds);
  } catch (e) {
    if (isNotInBuild(e)) runs = null;
    else throw e;
  }
  if (runs && runs.dataset.manifest_sha256 !== facts.dataset.manifest_sha256) throw new ContractError('runs.dataset.manifest_sha256', 'is not the snapshot of the facts file');
  return makeWorld({ graph, facts, runs });
}

/** The world of a dataset, loaded once. The graph is indexed once per dataset, however many pages ask. */
export function loadWorld(ds: DatasetId): Promise<World> {
  const hit = worlds.get(ds);
  if (hit) return hit;
  const p = load(ds);
  worlds.set(ds, p);
  p.catch(() => { if (worlds.get(ds) === p) worlds.delete(ds); });
  return p;
}

const codeOf = (e: unknown): 'no_dataset' | 'load_failed' | 'bad_file' =>
  e instanceof DataError ? e.code : e instanceof ContractError ? 'bad_file' : 'load_failed';

/** The world for a page. Change `attempt` to load again after an error. */
export function useWorld(ds: DatasetId, attempt = 0, enabled = true): WorldState {
  const [s, set] = useState<WorldState>({ state: 'loading' });
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    set({ state: 'loading' });
    loadWorld(ds).then(
      (world) => { if (live) set({ state: 'ready', world }); },
      (e: unknown) => { if (live) set({ state: 'error', code: codeOf(e) }); },
    );
    return () => { live = false; };
  }, [ds, attempt, enabled]);
  return s;
}

/** A company number from the route to the node id: 2 to 10 letters and digits, any case. Anything else is null. */
export function companyIdOf(number: string): NodeId | null {
  return /^[A-Z0-9]{2,10}$/i.test(number) ? `c:${number.toUpperCase()}` : null;
}

/** Times a load with the page clock. The number is the page's own, labelled so, and is never called a Relate number. */
export async function measurePage<T>(label: string, p: Promise<T>): Promise<[T, PageMeasure]> {
  const t0 = performance.now();
  const v = await p;
  return [v, { label, value: Math.round((performance.now() - t0) * 10) / 10, unit: 'ms', measured_by: 'page' }];
}
