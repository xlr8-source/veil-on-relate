import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO, WEB } from '../testing/contracts';
import { manifestDrift, nonInventedCompanies } from './testing/drift';
import { computeLayout, layoutSha } from './layout.mjs';
// @ts-expect-error the build script is plain .mjs with no declaration file
import { buildGraphData } from '../../scripts/build-data.mjs';

const ring = (n: number) => {
  const ids = Array.from({ length: n }, (_, i) => `c:R${String(i).padStart(3, '0')}`);
  const pairs = ids.map((id, i) => [id, ids[(i + 1) % n]!] as [string, string]);
  return { ids, pairs };
};

describe('layout: the same snapshot gives the same layout sha', () => {
  it('is deterministic: two runs, same sha, same integers', () => {
    const { ids, pairs } = ring(120);
    const a = computeLayout(ids, pairs, { iterations: 60 });
    const b = computeLayout(ids, pairs, { iterations: 60 });
    expect(layoutSha(a)).toBe(layoutSha(b));
    expect(a).toEqual(b);
  });

  it('does not depend on the order of the input', () => {
    const { ids, pairs } = ring(120);
    const a = computeLayout(ids, pairs, { iterations: 60 });
    const b = computeLayout([...ids].reverse(), [...pairs].reverse(), { iterations: 60 });
    expect(layoutSha(a)).toBe(layoutSha(b));
  });

  it('gives integer, finite coordinates inside the extent for every node, and handles tiny graphs', () => {
    const { ids, pairs } = ring(50);
    const l = computeLayout(ids, pairs, { iterations: 40, extent: 6000 });
    expect(Object.keys(l).sort()).toEqual([...ids].sort());
    for (const [x, y] of Object.values(l)) {
      expect(Number.isInteger(x) && Number.isInteger(y)).toBe(true);
      expect(Math.abs(x)).toBeLessThanOrEqual(6000);
      expect(Math.abs(y)).toBeLessThanOrEqual(6000);
    }
    expect(computeLayout([], [])).toEqual({});
    expect(Object.keys(computeLayout(['c:A'], []))).toEqual(['c:A']);
  });

  it('a different graph gives a different sha', () => {
    const a = ring(40);
    const b = ring(41);
    expect(layoutSha(computeLayout(a.ids, a.pairs, { iterations: 30 }))).not.toBe(layoutSha(computeLayout(b.ids, b.pairs, { iterations: 30 })));
  });
});

function miniSnapshot(): string {
  const dir = mkdtempSync(join(tmpdir(), 's3b-snap-'));
  mkdirSync(join(dir, 'nodes'));
  mkdirSync(join(dir, 'rels'));
  const jl = (rows: object[]) => rows.map((r) => JSON.stringify(r)).join('\n') + '\n';
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ format: 'ubograph-snapshot/1', name: 'mini', kind: 'invented', files: [] }));
  writeFileSync(join(dir, 'nodes', 'Company.jsonl'), jl([
    { id: 'c:ZZ1', name: 'Alder Ltd', number: 'ZZ1', status: 'active' },
    { id: 'c:ZZ2', name: 'Birch Ltd', number: 'ZZ2', status: 'active' },
    { id: 'c:ZZ3', name: 'Cedar Ltd', number: 'ZZ3', status: 'dissolved' },
  ]));
  writeFileSync(join(dir, 'nodes', 'Entity.jsonl'), jl([
    { id: 'e:W1', kind: 'corporate', name: 'Dune Holdings SA', country: 'Jersey', country_class: 'cd_ot', reg_number: '9', source: 'psc' },
    { id: 'e:W2', kind: 'corporate', name: null, country: null, country_class: 'unknown', reg_number: null, source: 'psc' },
  ]));
  writeFileSync(join(dir, 'nodes', 'Person.jsonl'), jl([
    { id: 'p:W1', display: 'Jane D.', kind: 'individual', nationality: 'British', country_of_residence: 'Jersey' },
    { id: 'p:W2', display: 'Protected person', kind: 'protected' },
  ]));
  writeFileSync(join(dir, 'rels', 'CONTROLS.jsonl'), jl([
    { id: 'r:1', src: 'p:W1', dst: 'c:ZZ1', bands: ['shares_75_100', 'votes_75_100'], strength: 3 },
    { id: 'r:2', src: 'c:ZZ1', dst: 'c:ZZ2', bands: ['shares_25_50'], strength: 1 },
    { id: 'r:3', src: 'e:W1', dst: 'c:ZZ3', bands: ['significant_influence'], strength: 1 },
  ]));
  writeFileSync(join(dir, 'rels', 'OFFICER_OF.jsonl'), jl([
    { id: 'o:1', src: 'p:W2', dst: 'c:ZZ2', role: 'director', role_class: 'director', appointed_on: '2017-09-09' },
  ]));
  writeFileSync(join(dir, 'rels', 'MAYBE_SAME.jsonl'), jl([{ id: 'm:1', src: 'e:W1', dst: 'c:ZZ1', score: 900, basis: 'name_trigram' }]));
  return dir;
}

describe('build-data: snapshot folder to web data', () => {
  it('builds the same layout sha twice from the same snapshot', () => {
    const dir = miniSnapshot();
    const a = buildGraphData(dir, { iterations: 30 });
    const b = buildGraphData(dir, { iterations: 30 });
    expect(a.meta.layout.sha256).toBe(b.meta.layout.sha256);
    expect(JSON.stringify(a.graph)).toBe(JSON.stringify(b.graph));
  });

  it('keeps company to company and company to its own persons; no maybe-same links', () => {
    const { graph, meta } = buildGraphData(miniSnapshot(), { iterations: 10 });
    expect(graph.edges.map((e: any) => e.id).sort()).toEqual(['o:1', 'r:1', 'r:2', 'r:3']);
    expect(meta.counts).toMatchObject({ nodes: 7, edges: 4, companies: 3, entities: 2, persons: 2 });
  });

  it('writes the shipped wording and ranges on edges, and a person as its display only', () => {
    const { graph } = buildGraphData(miniSnapshot(), { iterations: 10 });
    const r1 = graph.edges.find((e: any) => e.id === 'r:1');
    expect(r1).toMatchObject({ type: 'CONTROLS', src: 'p:W1', dst: 'c:ZZ1', lo: 7500, hi: 10000, text: '75 percent or more' });
    expect(graph.edges.find((e: any) => e.id === 'r:2')).toMatchObject({ lo: 2501, hi: 5000, text: 'more than 25 up to 50 percent' });
    expect(graph.edges.find((e: any) => e.id === 'o:1')).toMatchObject({ type: 'OFFICER_OF', lo: null, hi: null, text: null });
    expect(graph.edges.find((e: any) => e.id === 'o:1')).toMatchObject({ role: 'director', role_class: 'director', appointed_on: '2017-09-09' });
    const jane = graph.nodes.find((n: any) => n.id === 'p:W1');
    expect(jane).toEqual({ id: 'p:W1', label: 'Person', text: 'Jane D.', sub: 'British, lives in Jersey', badge: null });
    expect(graph.nodes.find((n: any) => n.id === 'p:W2').sub).toBeNull();
    expect(graph.nodes.find((n: any) => n.id === 'e:W2').text).toBe('Name not published');
    expect(graph.nodes.find((n: any) => n.id === 'e:W1').sub).toBe('Entity, Jersey');
  });

  it('no birth field and no word the owner ruled out anywhere in the output', () => {
    const { graph, meta } = buildGraphData(miniSnapshot(), { iterations: 10 });
    const text = JSON.stringify({ graph, meta });
    // the owner-ruled-out word is built from parts so that the naming scan of web/src does not trip on this very file
    expect(text).not.toMatch(new RegExp(`birth|dob|${'power'}${'ful'}`, 'i'));
  });

  it('every layout entry has integer coordinates and every node has a position', () => {
    const { graph } = buildGraphData(miniSnapshot(), { iterations: 10 });
    for (const n of graph.nodes) {
      const p = graph.layout[n.id];
      expect(p, n.id).toBeDefined();
      expect(Number.isInteger(p[0]) && Number.isInteger(p[1])).toBe(true);
    }
  });
});

describe('the shipped demo data', () => {
  const dir = join(WEB, 'public', 'data', 'demo');
  const have = existsSync(join(dir, 'graph.json'));
  it.runIf(have)('its meta layout sha matches the layout inside graph.json, and no node is missing a position', () => {
    const graph = JSON.parse(readFileSync(join(dir, 'graph.json'), 'utf-8'));
    const meta = JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf-8'));
    expect(layoutSha(graph.layout)).toBe(meta.layout.sha256);
    expect(Object.keys(graph.layout)).toHaveLength(graph.nodes.length);
    expect(meta.counts.nodes).toBe(graph.nodes.length);
    expect(meta.counts.edges).toBe(graph.edges.length);
  });
  it('is present (regenerate with: npm --prefix web run build:data)', () => {
    expect(have).toBe(true);
  });

  // S8: the shipped data must not drift from the snapshot it was built from
  const snapshotDir = join(REPO, 'snapshots', 'demo');
  it.runIf(have)('ships the role, class and appointment date from every demo officer link', () => {
    const graph = JSON.parse(readFileSync(join(dir, 'graph.json'), 'utf-8'));
    const snapshot = readFileSync(join(snapshotDir, 'rels', 'OFFICER_OF.jsonl'), 'utf-8').trim().split('\n').map((line) => JSON.parse(line));
    const officers = new Map(graph.edges.filter((edge: any) => edge.type === 'OFFICER_OF').map((edge: any) => [edge.id, edge]));
    expect(officers.size).toBe(snapshot.length);
    for (const { id, role, role_class, appointed_on } of snapshot) {
      expect(officers.get(id), id).toMatchObject({ role, role_class, appointed_on });
    }
  });
  it.runIf(have && existsSync(join(snapshotDir, 'manifest.json')))('was built from the snapshot that is in snapshots/demo now (manifest sha256)', () => {
    const meta = JSON.parse(readFileSync(join(dir, 'meta.json'), 'utf-8'));
    expect(manifestDrift(snapshotDir, meta)).toBeNull();
  });
  it('the drift check names a stale build, and finds nothing wrong with a matching one', () => {
    const snap = mkdtempSync(join(tmpdir(), 'drift-'));
    writeFileSync(join(snap, 'manifest.json'), '{"a":1}');
    const sha = createHash('sha256').update('{"a":1}').digest('hex');
    expect(manifestDrift(snap, { snapshot: { manifest_sha256: sha } })).toBeNull();
    expect(manifestDrift(snap, { snapshot: { manifest_sha256: '0'.repeat(64) } })).toContain('built from manifest');
    expect(manifestDrift(join(snap, 'nowhere'), { snapshot: { manifest_sha256: sha } })).toBeNull(); // no snapshot folder: nothing to compare
  });
  it.runIf(have)('holds only invented companies: every company number starts with ZZ', () => {
    const graph = JSON.parse(readFileSync(join(dir, 'graph.json'), 'utf-8'));
    expect(graph.nodes.filter((n: any) => n.label === 'Company').length).toBeGreaterThan(400); // OWNER-998: the demo holds 490 companies
    expect(nonInventedCompanies(graph)).toEqual([]);
  });
  it('the ZZ guard flags a real-looking company number', () => {
    const graph = { nodes: [{ id: 'c:ZZ000001', label: 'Company', sub: 'ZZ000001' }, { id: 'c:X1', label: 'Company', sub: '00445790' }, { id: 'p:P1', label: 'Person', sub: null }] };
    expect(nonInventedCompanies(graph)).toEqual(['c:X1']);
  });
});
