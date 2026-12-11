// The one reader of the per-dataset files in web/public/data/<ds>/ (meta, graph, insights, facts, runs). The pages use it, and from D1-e on the
// fixture door does too, so a dataset file is fetched once. Lazy import.meta.glob (the bench still imports the demo graph file directly).
// A missing dataset is a rejected promise with code no_dataset; a missing file inside a dataset is load_failed; a file that does not match
// its contract is a ContractError (the pages show bad_file). A failed load is forgotten, so Retry loads again.
import type { GraphData } from '../backend/types';
import { parseFacts, parseInsights, parseRuns } from '../analytics/parse';
import type { Facts, Insights, Runs } from '../analytics/types';
import type { DatasetId } from './datasets';

/** meta.json, format ubograph-web-graph/1 (web/scripts/build-data.mjs). `dataset` is added by D1-e. */
export interface WebMeta {
  format: 'ubograph-web-graph/1';
  snapshot: { name: string; kind: 'invented'; manifest_sha256: string };
  counts: Record<string, number>;
  layout: { algorithm: string; iterations: number; sha256: string };
  download?: { file: string; bytes: number; sha256: string };
  dataset?: { id: DatasetId; kind: 'invented'; dates: null; rule?: string };
}

export type DataErrorCode = 'no_dataset' | 'load_failed';
export class DataError extends Error {
  readonly code: DataErrorCode;
  constructor(code: DataErrorCode, message: string) {
    super(message);
    this.name = 'DataError';
    this.code = code;
  }
}

export type Loaders = Record<string, () => Promise<unknown>>;
export interface Sources { meta: Loaders; graph: Loaders; insights: Loaders; facts: Loaders; runs: Loaders }
const FILES = ['meta', 'graph', 'insights', 'facts', 'runs'] as const;
type FileName = (typeof FILES)[number];
const KNOWN: readonly DatasetId[] = ['demo'];

const dsOf = (path: string): DatasetId | null => {
  const m = /\/public\/data\/([^/]+)\/[^/]+\.json$/.exec(path);
  return m && (KNOWN as readonly string[]).includes(m[1]!) ? (m[1] as DatasetId) : null;
};

export function makeFiles(sources: Sources) {
  const byFile = {} as Record<FileName, Map<DatasetId, () => Promise<unknown>>>;
  for (const f of FILES) {
    byFile[f] = new Map();
    for (const [path, load] of Object.entries(sources[f])) {
      const ds = dsOf(path);
      if (ds) byFile[f].set(ds, load);
    }
  }
  const memo = new Map<string, Promise<unknown>>();

  function availableDatasets(): DatasetId[] {
    return KNOWN.filter((d) => byFile.meta.has(d));
  }
  function defaultDataset(): DatasetId {
    return 'demo';
  }
  function read(file: FileName, ds: DatasetId): Promise<unknown> {
    const key = `${file}:${ds}`;
    const hit = memo.get(key);
    if (hit) return hit;
    if (!byFile.meta.has(ds)) return Promise.reject(new DataError('no_dataset', `The dataset ${ds} is not in this build.`));
    const load = byFile[file].get(ds);
    if (!load) return Promise.reject(new DataError('load_failed', `${ds}/${file}.json is not in this build.`));
    const p = load().catch((e: unknown) => {
      memo.delete(key);
      throw new DataError('load_failed', `${ds}/${file}.json did not load: ${e instanceof Error ? e.message : 'unknown error'}`);
    });
    memo.set(key, p);
    return p;
  }
  // parse once per load: the memo holds the parsed value, a bad file is a ContractError and is forgotten like any failed load
  function parsed<T>(file: FileName, ds: DatasetId, parse: (x: unknown) => T): Promise<T> {
    const key = `parsed:${file}:${ds}`;
    const hit = memo.get(key);
    if (hit) return hit as Promise<T>;
    const p = read(file, ds).then(parse);
    memo.set(key, p);
    p.catch(() => memo.delete(key));
    return p;
  }
  return {
    availableDatasets,
    defaultDataset,
    loadMeta: (ds: DatasetId) => read('meta', ds) as Promise<WebMeta>,
    loadGraph: (ds: DatasetId) => read('graph', ds) as Promise<GraphData>,
    loadInsights: (ds: DatasetId): Promise<Insights> => parsed('insights', ds, parseInsights),
    loadFacts: (ds: DatasetId): Promise<Facts> => parsed('facts', ds, parseFacts),
    loadRuns: (ds: DatasetId): Promise<Runs> => parsed('runs', ds, parseRuns),
  };
}

const files = makeFiles({
  meta: import.meta.glob('../../public/data/*/meta.json', { import: 'default' }),
  graph: import.meta.glob('../../public/data/*/graph.json', { import: 'default' }),
  insights: import.meta.glob('../../public/data/*/insights.json', { import: 'default' }),
  facts: import.meta.glob('../../public/data/*/facts.json', { import: 'default' }),
  runs: import.meta.glob('../../public/data/*/runs.json', { import: 'default' }),
});

/** The invented dataset this build holds. */
export const availableDatasets = (): DatasetId[] => files.availableDatasets();
/** The invented dataset is the default. */
export const defaultDataset = (): DatasetId => files.defaultDataset();
export const loadMeta = (ds: DatasetId): Promise<WebMeta> => files.loadMeta(ds);
export const loadGraph = (ds: DatasetId): Promise<GraphData> => files.loadGraph(ds);
export const loadInsights = (ds: DatasetId): Promise<Insights> => files.loadInsights(ds);
export const loadFacts = (ds: DatasetId): Promise<Facts> => files.loadFacts(ds);
export const loadRuns = (ds: DatasetId): Promise<Runs> => files.loadRuns(ds);
