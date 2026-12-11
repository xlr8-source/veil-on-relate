// Test fixture (never imported by the app, never shipped): an invented ownership-like world of any size, from a seed.
// Companies in chains and holding groups, entities and persons attached. Deterministic: same (n, seed), same graph.
import type { GraphData } from '../../backend/types';
import type { EdgeChip, NodeChip } from '../../contracts/ui';

function lcg(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

const BANDS: [number, number][] = [[2501, 5000], [5001, 7499], [7500, 10000]];

/** About `n` nodes: 52 percent companies, 6 percent entities, 42 percent persons, edges as in the demo world (about 0.6 per node). */
export function makeSyntheticGraph(n: number, seed = 7): GraphData {
  const rnd = lcg(seed);
  const nodes: NodeChip[] = [];
  const edges: EdgeChip[] = [];
  const nc = Math.round(n * 0.52);
  const ne = Math.round(n * 0.06);
  const np = n - nc - ne;
  const pad = (i: number) => String(i).padStart(6, '0');
  for (let i = 0; i < nc; i++) nodes.push({ id: `c:S${pad(i)}`, label: 'Company', text: `Synth Company ${i} Ltd`, sub: `S${pad(i)}`, badge: null });
  for (let i = 0; i < ne; i++) nodes.push({ id: `e:S${pad(i)}`, label: 'Entity', text: `Synth Holdings ${i} SA`, sub: 'Entity, Jersey', badge: null });
  for (let i = 0; i < np; i++) nodes.push({ id: `p:S${pad(i)}`, label: 'Person', text: `Person ${i} X.`, sub: null, badge: null });
  let r = 0;
  const addControl = (src: string, dst: string) => {
    const [lo, hi] = BANDS[Math.floor(rnd() * BANDS.length)]!;
    edges.push({ id: `r:S${pad(r++)}`, type: 'CONTROLS', src, dst, lo, hi, text: null });
  };
  // company chains and groups: company i is held by an earlier company in a group of about 14, or by an entity
  for (let i = 1; i < nc; i++) {
    const groupStart = i - (i % 14);
    if (i % 14 === 0) {
      if (ne > 0) addControl(`e:S${pad(Math.floor(rnd() * ne))}`, `c:S${pad(i)}`);
    } else {
      addControl(`c:S${pad(groupStart + Math.floor(rnd() * (i - groupStart)))}`, `c:S${pad(i)}`);
    }
  }
  let o = 0;
  for (let i = 0; i < np; i++) {
    const company = `c:S${pad(Math.floor(rnd() * nc))}`;
    if (rnd() < 0.7) addControl(`p:S${pad(i)}`, company);
    else edges.push({ id: `o:S${pad(o++)}`, type: 'OFFICER_OF', src: `p:S${pad(i)}`, dst: company, lo: null, hi: null, text: null });
  }
  return { nodes, edges, layout: {} };
}
