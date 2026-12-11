// Test helper (never imported by the app): a small invented world with one company for each thing the dossier has to show, as the same
// types the pages get. Every id is invented (ZZ1 numbers); facts and runs pass the P0 parsers and match the runtime shapes.
// It lives under analytics/testing/ because five test files share it, and the app source holds no test world.
import type { GraphData } from '../../backend/types';
import uiText from '../../../../contracts/ui_text.json';
import type { EdgeChip, NodeChip } from '../../contracts/ui';
import { indexGraph } from '../../graph/logic';
import { parseFacts, parseRuns } from '../parse';
import type { CompanyFacts, DatasetRef, Facts, Runs, World } from '../types';

const W = uiText.bands as Record<string, string>;
export const DATASET: DatasetRef = { id: 'demo', kind: 'invented', manifest_sha256: 'aea70f28f1024842b1b5e4c141824b8035d182076b39d85ffb534cd751c466cc', slice_rule: null };

const node = (id: string, text: string, sub: string | null = null): NodeChip =>
  ({ id, label: id.startsWith('c:') ? 'Company' : id.startsWith('e:') ? 'Entity' : 'Person', text, sub: sub ?? (id.startsWith('c:') ? id.slice(2) : null), badge: null });

const BAND = {
  b2550: [2501, 5000, W['25_50']!], b5075: [5001, 7499, W['50_75']!], b75: [7500, 10000, W['75_100']!],
  si: [0, 2500, W.significant_influence!], other: [0, 2500, W.other!],
} as const;
type BandKey = keyof typeof BAND;
let n = 0;
const link = (src: string, dst: string, b: BandKey): EdgeChip => {
  const [lo, hi, text] = BAND[b];
  return { id: `r:${String(++n).padStart(3, '0')}`, type: 'CONTROLS', src, dst, lo, hi, text };
};

export const IDS = {
  alder: 'c:ZZ100001', alderTrading: 'c:ZZ100002',
  brook: 'c:ZZ100005', brookMid: 'c:ZZ100004', brookTop: 'c:ZZ100003',
  loopA: 'c:ZZ100010', loopB: 'c:ZZ100011', loopC: 'c:ZZ100012', underLoop: 'c:ZZ100013',
  jersey: 'c:ZZ100020', jerseySole: 'c:ZZ100021',
  kelvane: 'c:ZZ100030', kelvaneChild: 'c:ZZ100031',
  lonely: 'c:ZZ100040',
  g0: 'c:ZZ100050', g1: 'c:ZZ100051', g2: 'c:ZZ100052', g3: 'c:ZZ100053',
  nine: 'c:ZZ100060', influence: 'c:ZZ100070', unranked: 'c:ZZ100080', ghost: 'c:ZZ100099',
  jane: 'p:W1', omar: 'p:W2', lena: 'p:W3', sam: 'p:W4', secret: 'p:P5', jane2: 'p:W9', sia: 'p:W6',
  trust: 'e:E1', nameless: 'e:E2',
} as const;

const nodes: NodeChip[] = [
  node(IDS.alder, 'Alder Holdings Ltd'), node(IDS.alderTrading, 'Alder Trading Ltd'),
  node(IDS.brookTop, 'Brook Top Ltd'), node(IDS.brookMid, 'Brook Mid Ltd'), node(IDS.brook, 'Brook Low Ltd'),
  node(IDS.loopA, 'Ring One Ltd'), node(IDS.loopB, 'Ring Two Ltd'), node(IDS.loopC, 'Ring Three Ltd'), node(IDS.underLoop, 'Under Ring Ltd'),
  node(IDS.jersey, 'Ostrel Retail Ltd'), node(IDS.jerseySole, 'Ostrel Sole Ltd'),
  node(IDS.kelvane, 'Kelvane Group Plc'), node(IDS.kelvaneChild, 'Kelvane North Ltd'), node(IDS.lonely, 'Lonely Ltd'),
  node(IDS.g0, 'Group Zero Ltd'), node(IDS.g1, 'Group One Ltd'), node(IDS.g2, 'Group Two Ltd'), node(IDS.g3, 'Group Three Ltd'),
  node(IDS.nine, 'Nine Ltd'), node(IDS.influence, 'Influence Ltd'), node(IDS.unranked, 'Unranked Ltd'),
  node(IDS.jane, 'Jane D.', 'British, lives in United Kingdom'), node(IDS.omar, 'Omar K.', 'Moroccan, lives in United Kingdom'),
  node(IDS.lena, 'Lena V.', 'Dutch'), node(IDS.sam, 'Sam T.', 'lives in France'),
  // a protected person: whatever the chip carries, the page must show none of it
  node(IDS.secret, 'Real Secret Name', 'Spanish, lives in Spain'), node(IDS.jane2, 'Jane D.', 'British, lives in Jersey'), node(IDS.sia, 'Sia M.', 'Kenyan, lives in Kenya'),
  node(IDS.trust, 'Ostrel Trust Company', 'Entity, Jersey'), node(IDS.nameless, 'Unnamed owner', 'Entity, Luxembourg'),
];

const edges: EdgeChip[] = [
  link(IDS.jane, IDS.alder, 'b75'), link(IDS.secret, IDS.alder, 'b2550'),
  link(IDS.alder, IDS.alderTrading, 'b75'), link(IDS.omar, IDS.alderTrading, 'b2550'),
  link(IDS.omar, IDS.brookTop, 'b2550'), link(IDS.brookTop, IDS.brookMid, 'b2550'), link(IDS.brookMid, IDS.brook, 'b2550'),
  link(IDS.lena, IDS.loopA, 'b75'), link(IDS.loopA, IDS.loopB, 'b5075'), link(IDS.loopB, IDS.loopC, 'b5075'), link(IDS.loopC, IDS.loopA, 'b5075'),
  link(IDS.loopC, IDS.underLoop, 'b2550'),
  link(IDS.trust, IDS.jersey, 'b75'), link(IDS.nameless, IDS.jersey, 'b2550'), link(IDS.trust, IDS.jerseySole, 'b75'),
  link(IDS.kelvane, IDS.kelvaneChild, 'b75'),
  link(IDS.g0, IDS.g1, 'b5075'), link(IDS.g0, IDS.g2, 'b5075'), link(IDS.g2, IDS.g3, 'b5075'),
  link(IDS.jane2, IDS.nine, 'b2550'), link(IDS.sia, IDS.influence, 'si'), link(IDS.sam, IDS.unranked, 'b75'),
  { id: 'o:001', type: 'OFFICER_OF', src: IDS.omar, dst: IDS.alder, lo: null, hi: null, text: null },
];

const company = (over: Partial<CompanyFacts> = {}): CompanyFacts =>
  ({ status: 'active', category: 'private-limited-company', incorporated: '2015-03-02', sic: ['70100'], statements: [], address_shared: '2-4', origin: 'united-kingdom', ...over });

const factsDoc = {
  format: 'ubograph-facts/1', dataset: DATASET,
  companies: {
    [IDS.alder]: company({ similar: [[IDS.alderTrading, 912], ['e:E1', 903]] }), [IDS.alderTrading]: company({ address_shared: '1' }),
    [IDS.brookTop]: company(), [IDS.brookMid]: company(), [IDS.brook]: company(),
    [IDS.loopA]: company({ loop: 1 }), [IDS.loopB]: company({ loop: 1 }), [IDS.loopC]: company({ loop: 1 }), [IDS.underLoop]: company(),
    [IDS.jersey]: company(), [IDS.jerseySole]: company({ status: 'dissolved', address_shared: '20+' }),
    [IDS.kelvane]: company({ category: 'plc', statements: ['psc-exists-but-not-identified'], address_shared: null, group: ['G9', 2] }),
    [IDS.kelvaneChild]: company({ group: ['G9', 2] }),
    [IDS.lonely]: company({ category: null, incorporated: null, sic: [], origin: null, address_shared: null }),
    [IDS.g0]: company({ group: ['G1', 4] }), [IDS.g1]: company({ group: ['G1', 4] }), [IDS.g2]: company({ group: ['G1', 4] }), [IDS.g3]: company({ group: ['G1', 4], cut_below: 3 }),
    [IDS.nine]: company(), [IDS.influence]: company(), [IDS.unranked]: company(),
  },
  persons: {
    [IDS.jane]: { reach: 7 }, [IDS.jane2]: { reach: 7 }, [IDS.sam]: { not_ranked: 1 }, [IDS.secret]: { protected: 1 },
  },
  entities: { [IDS.nameless]: { unnamed: 1 } },
  reach: { '7': [IDS.jane, IDS.jane2] },
};

const names = ['company_facts', 'holders', 'owners', 'loops', 'outside', 'group', 'similar_names'];
const runsDoc = {
  format: 'ubograph-relate-runs/1', dataset: DATASET, engine: 'relate-db', relate: '1.0.1', where: 'build', at: '2026-11-24',
  dataset_runs: {
    ubo_paths: { rows: 1234, us: 412300 }, cycles_all: { rows: 88, us: 9100 }, offshore_paths: { rows: 412, us: 51800 },
    company_links: { rows: 1800, us: 7700 }, no_controller: { rows: 640, us: 3300 }, counts: { rows: 8, us: 2100 }, path: { rows: 1, us: 1900 }, search: { rows: 6, us: 1200 },
  },
  dataset_params: { path: { a: IDS.alder, b: IDS.alderTrading }, search: { q: 'Alder' } },
  company_order: names,
  company_runs: {
    [IDS.alder]: [[1, 310], [2, 420], [3, 2100], [0, 900], [0, 1200], [1, 3300], [2, 1000]],
    [IDS.jerseySole]: [[1, 280], [1, 390], [1, 1500], [0, 700], [1, 1100], [null, null], [0, 900]],
  },
};

export const FACTS: Facts = parseFacts(factsDoc);
export const RUNS: Runs = parseRuns(runsDoc);
export const GRAPH: GraphData = { nodes, edges, layout: {} };
export const NODES = nodes;
export const EDGES = edges;

/** The invented world as the page holds it: indexed once. `runs` null gives the not-built case. */
export function storyWorld(runs: Runs | null = RUNS, facts: Facts = FACTS): World {
  return { dataset: DATASET, graph: GRAPH, index: indexGraph(GRAPH), facts, runs };
}
