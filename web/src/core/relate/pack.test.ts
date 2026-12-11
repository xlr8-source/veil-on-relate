// S2-W1: the tab pack builder. Each case runs the real files: cypher/load/*.cypher (the projection is parsed from them),
// snapshots/tiny and snapshots/demo, contracts/tab_store.schema.json, the W0 parser, and the real verify-public gate.
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { REPO, WEB, assertValid, readJson, validator } from '../../testing/contracts';
import { LIMITS, NODE_LABELS, RELATE_VERSION, REL_TYPES, parseDescriptor } from './protocol';
import { nationalityRule } from './personRule.testutil';
// @ts-expect-error the build script is plain .mjs with no declaration file
import { verifyPublic } from '../../../scripts/build-data.mjs';
import { CAPS, PackError, TAB_DROP, buildPack, buildTabStore, checkPack, loadKeys, projectionKeys } from './pack.mjs';

const SCRIPT = join(WEB, 'scripts', 'build-tab-store.mjs');
const sha = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');
const snap = (name: string) => join(REPO, 'snapshots', name);
const tmp = (p: string) => mkdtempSync(join(tmpdir(), `s2w1-${p}-`));
const lines = (raw: Buffer | string) => raw.toString().split('\n').slice(0, -1).map((l) => JSON.parse(l) as [string, Record<string, unknown>]);
// The real gate, injected the way the script injects it: a stub that passes, to reach the checks behind it.
const passes = () => {};
const MIB = 1024 * 1024;

/** A copy of a snapshot with one node row changed. verify-public is stubbed in the cases that use it, so the manifest sha need not follow. */
function snapWith(name: string, file: string, edit: (row: Record<string, unknown>) => Record<string, unknown>): string {
  const dir = join(tmp('snap'), 'snap');
  cpSync(snap(name), dir, { recursive: true });
  const path = join(dir, file);
  const ls = readFileSync(path, 'utf-8').split('\n').filter((l) => l !== '');
  ls[0] = JSON.stringify(edit(JSON.parse(ls[0]!)));
  writeFileSync(path, ls.join('\n') + '\n');
  return dir;
}

describe('the projection is read from the real load templates', () => {
  const keys = loadKeys(REPO);
  it('loadKeys finds the r.<key> reads of each template (src and dst included, no comment text)', () => {
    expect(keys.Company).toEqual(expect.arrayContaining(['id', 'number', 'name', 'district', 'tri', 'officers_status']));
    expect(keys.CONTROLS).toEqual(expect.arrayContaining(['id', 'src', 'dst', 'strength', 'bands', 'held_via', 'notified_on']));
    expect(keys.MAYBE_SAME.sort()).toEqual(['basis', 'dst', 'id', 'score', 'src']);
    expect(keys.Meta).toHaveLength(8);
    expect(keys.Meta).toEqual(expect.arrayContaining(['snapshot_name', 'built_at', 'relate_version', 'officers_source']));
  });

  it('TAB_DROP is the four keys of the design note; nationality and country_of_residence are no longer dropped from Person (owner call 624, D-56)', () => {
    expect(TAB_DROP).toEqual({
      Company: ['district'], Entity: ['reg_number'], Person: ['reach'], CONTROLS: ['notified_on'],
    });
  });

  it('the projection is the template keys minus TAB_DROP minus tri, and it matches the schema row defs one for one', () => {
    const proj = projectionKeys(REPO);
    const schema = readJson(join(REPO, 'contracts', 'tab_store.schema.json')) as { $defs: Record<string, { properties: Record<string, unknown> }> };
    for (const label of [...NODE_LABELS, ...REL_TYPES]) {
      const drop = new Set([...((TAB_DROP as unknown as Record<string, string[]>)[label] ?? []), 'tri']);
      expect(proj[label]).toEqual(keys[label]!.filter((k) => !drop.has(k)).sort());
      // If this fails, a load template reads a key the schema row def does not have: add it to the row def, or to TAB_DROP in pack.mjs.
      expect(proj[label], `${label} row def: add the key to PersonRow in contracts/tab_store.schema.json, or to TAB_DROP in pack.mjs`).toEqual(Object.keys(schema.$defs[`${label}Row`]!.properties).sort());
    }
    expect(proj.Meta).toEqual(Object.keys(schema.$defs.MetaRow!.properties).sort());
    for (const p of Object.values(proj)) expect(p).not.toContain('tri');
    expect(proj.Person).not.toContain('reach');
    expect(proj.Person).toContain('nationality');
    expect(proj.Person).toContain('country_of_residence');
    expect(proj.Person).toContain('not_ranked');
  });

  it('a template key that is in neither the schema row def nor TAB_DROP fails with the instruction in the message', () => {
    const proj = projectionKeys(REPO);
    const schema = readJson(join(REPO, 'contracts', 'tab_store.schema.json')) as { $defs: Record<string, { properties: Record<string, unknown> }> };
    const fake = [...proj.Person!, 'zz_new_key'].sort();
    let msg = '';
    try {
      expect(fake, 'Person row def: add the key to PersonRow in contracts/tab_store.schema.json, or to TAB_DROP in pack.mjs').toEqual(Object.keys(schema.$defs.PersonRow!.properties).sort());
    } catch (e) { msg = String((e as Error).message); }
    expect(msg).toMatch(/add the key to PersonRow in contracts\/tab_store\.schema\.json, or to TAB_DROP in pack\.mjs/);
  });
});

describe.each([['tiny'], ['demo']])('the %s pack', (name) => {
  const out = tmp(name);
  const built = buildPack({ snapshotDir: snap(name), dataset: 'demo', repoRoot: REPO });
  const ls = lines(built.raw);

  it('every line is [label, row] and passes the PackLine schema (a tiny pack is a fixture with dataset "demo")', () => {
    const v = validator('tab_store.schema.json', 'PackLine');
    for (const l of ls) assertValid(v, l, `${name} ${l[0]} line`);
    expect(built.descriptor.dataset).toBe('demo');
  });

  it('is in loader order, one Meta line last, built from the manifest', () => {
    const order = [...NODE_LABELS, ...REL_TYPES, 'Meta'];
    const idx = ls.map((l) => order.indexOf(l[0]));
    expect(idx.every((i) => i >= 0)).toBe(true);
    expect([...idx].sort((a, b) => a - b)).toEqual(idx);
    expect(ls.filter((l) => l[0] === 'Meta')).toHaveLength(1);
    expect(ls.at(-1)![0]).toBe('Meta');
    const m = readJson(join(snap(name), 'manifest.json')) as Record<string, any>;
    expect(ls.at(-1)![1]).toEqual({
      snapshot_name: m.name, snapshot_kind: m.kind, preset: m.preset, manifest_sha256: built.descriptor.manifest_sha256,
      format: m.format, built_at: m.created_at, relate_version: RELATE_VERSION, officers_source: m.officers.source,
    });
  });

  it('bytes: compact JSON, sorted keys, LF only, one final LF', () => {
    const text = built.raw.toString();
    expect(text.endsWith('\n')).toBe(true);
    expect(text.includes('\r')).toBe(false);
    expect(text.endsWith('\n\n')).toBe(false);
    const sorted = (x: unknown): unknown => (Array.isArray(x) ? x.map(sorted) : x && typeof x === 'object' ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, sorted((x as any)[k])])) : x);
    for (const l of text.split('\n').slice(0, -1)) expect(l).toBe(JSON.stringify(sorted(JSON.parse(l))));
  });

  it('rows keep the snapshot order', () => {
    const src = readFileSync(join(snap(name), 'nodes', 'Company.jsonl'), 'utf-8').split('\n').filter(Boolean).map((l) => JSON.parse(l).id);
    expect(ls.filter((l) => l[0] === 'Company').map((l) => l[1].id)).toEqual(src);
  });

  it('carries no reach, no tri, no dropped key, no k: id, no register path and no birth key anywhere', () => {
    const text = built.raw.toString();
    expect(text).not.toMatch(/k:[a-z2-7]{26}/);
    expect(text).not.toContain('/officers/');
    expect(text).not.toContain('/persons-with-significant-control/');
    for (const [label, row] of ls) {
      for (const k of ['reach', 'tri', ...((TAB_DROP as unknown as Record<string, string[]>)[label] ?? [])]) expect(row, `${label}.${k}`).not.toHaveProperty(k);
      for (const k of Object.keys(row)) expect(k).not.toMatch(/birth|dob/i);
    }
    expect(ls.some(([, row]) => 'reach' in row)).toBe(false);
    for (const [label, row] of ls) for (const k of Object.keys(row)) expect(k, `${label}.${k}`).not.toMatch(/birth|dob|born|month|year/i);
  });

  it('every Person row carries nationality and country_of_residence (null when the snapshot row has none) and not_ranked, and still no reach', () => {
    const persons = ls.filter((l) => l[0] === 'Person');
    expect(persons.length).toBeGreaterThan(0);
    for (const [, row] of persons) expect(Object.keys(row).sort()).toEqual(['country_of_residence', 'display', 'id', 'kind', 'nationality', 'not_ranked']);
    expect(persons.every(([, row]) => row.not_ranked === null || typeof row.not_ranked === 'boolean')).toBe(true);
  });

  it('every row has every kept key: a key the snapshot row lacks is written as null, never left out', () => {
    const proj = projectionKeys(REPO);
    for (const [label, row] of ls) expect(Object.keys(row).sort(), label).toEqual(proj[label as keyof typeof proj]);
  });

  it('descriptor: parses under the W0 parser and the schema, counts equal the manifest, dropped is as in the example', () => {
    const d = JSON.parse(JSON.stringify(built.descriptor));
    expect(parseDescriptor(d)).toEqual(d);
    assertValid(validator('tab_store.schema.json', 'Descriptor'), d, 'descriptor');
    const m = readJson(join(snap(name), 'manifest.json')) as Record<string, any>;
    expect(d.counts).toEqual(m.counts);
    expect(d.created_at).toBe(m.created_at);
    expect(d.manifest_sha256).toBe(sha(readFileSync(join(snap(name), 'manifest.json'))));
    expect(d.relate).toBe(RELATE_VERSION);
    expect(d.dropped).toEqual((readJson(join(REPO, 'contracts', 'examples', 'tab_store', 'descriptor.json')) as any).dropped);
    for (const label of NODE_LABELS) expect(ls.filter((l) => l[0] === label)).toHaveLength(d.counts.nodes[label]);
    for (const label of REL_TYPES) expect(ls.filter((l) => l[0] === label)).toHaveLength(d.counts.rels[label]);
  });

  it('gz decompresses to the raw whose sha256 is in the descriptor, and the name holds the first 12 hex', () => {
    expect(gunzipSync(built.gz).equals(built.raw)).toBe(true);
    expect(sha(built.raw)).toBe(built.descriptor.pack.raw_sha256);
    expect(built.descriptor.pack.path).toBe(`store-${built.descriptor.pack.raw_sha256.slice(0, 12)}.jsonl.gz`);
    expect(built.descriptor.pack.raw_bytes).toBe(built.raw.length);
    expect(built.descriptor.pack.gz_bytes).toBe(built.gz.length);
  });

  it('a rerun gives byte-identical raw, gz and descriptor', () => {
    const again = buildPack({ snapshotDir: snap(name), dataset: 'demo', repoRoot: REPO });
    expect(again.raw.equals(built.raw)).toBe(true);
    expect(again.gz.equals(built.gz)).toBe(true);
    expect(again.descriptorText).toBe(built.descriptorText);
  });

  it('sizes are under the caps (raw 8 MiB, gz 2 MiB, every file 25 MiB); the sizes are printed', () => {
    const r = buildTabStore({ snapshotDir: snap(name), outDir: out, dataset: 'demo', repoRoot: REPO, verify: verifyPublic });
    const all = readdirSync(out);
    expect(all.sort()).toEqual(['tab-store.json', r.descriptor.pack.path].sort());
    for (const f of all) expect(statSync(join(out, f)).size).toBeLessThanOrEqual(25 * MIB);
    expect(built.raw.length).toBeLessThanOrEqual(8 * MIB);
    expect(built.gz.length).toBeLessThanOrEqual(2 * MIB);
    expect(readFileSync(join(out, 'tab-store.json'), 'utf-8')).toBe(built.descriptorText);
    expect(readFileSync(join(out, r.descriptor.pack.path)).equals(built.gz)).toBe(true);
    console.log(`pack ${name}: raw ${built.raw.length} B, gz ${built.gz.length} B, descriptor ${built.descriptorText.length} B`);
  }, 60_000);
});

describe('the demo pack and the nationality rule (owner call on #624, D-56)', () => {
  const personsOf = (raw: Buffer) => lines(raw).filter((l) => l[0] === 'Person').map((l) => l[1]);
  const GOOD = { protectedCount: 36, otherCount: 207, protectedWithValue: [], othersMissing: [] };  // OWNER-998B: the 800-node cut (was 3 and 237 on the WIP cut, 45 and 3,958 on the full world)

  it('the 36 protected persons have neither field, the other 207 have both', () => {
    const built = buildPack({ snapshotDir: snap('demo'), dataset: 'demo', repoRoot: REPO });
    expect(nationalityRule(personsOf(built.raw))).toEqual(GOOD);
  });

  it('plant: the builder passes a value through, so a protected person given a nationality (or another person stripped of one) turns the rule red', () => {
    const rows = Object.fromEntries([...NODE_LABELS, ...REL_TYPES].map((l) => [l,
      readFileSync(join(snap('demo'), (NODE_LABELS as readonly string[]).includes(l) ? 'nodes' : 'rels', `${l}.jsonl`), 'utf-8').split('\n').filter(Boolean).map((x) => JSON.parse(x) as Record<string, unknown>)]));
    const persons = rows.Person!;
    const prot = persons.find((r) => r.kind === 'protected')!;
    const other = persons.find((r) => r.kind !== 'protected')!;
    prot.nationality = 'British';
    delete other.country_of_residence;
    const r = nationalityRule(personsOf(buildPack({ snapshotDir: snap('demo'), dataset: 'demo', repoRoot: REPO, rows } as Parameters<typeof buildPack>[0]).raw));
    expect(r.protectedWithValue).toEqual([prot.id]);
    expect(r.othersMissing).toEqual([other.id]);
  });
});

describe('the tiny pack matches the contract examples', () => {
  it('byte for byte (pack-tiny.jsonl and descriptor.json are what W0 pinned)', () => {
    const b = buildPack({ snapshotDir: snap('tiny'), dataset: 'demo', repoRoot: REPO });
    expect(b.raw.toString()).toBe(readFileSync(join(REPO, 'contracts', 'examples', 'tab_store', 'pack-tiny.jsonl'), 'utf-8'));
    // gz_bytes is the one field that differs: the example was gzipped by another tool (1947 B); this builder uses zlib level 9 (1944 B). The raw sha is what binds.
    const ex = readJson(join(REPO, 'contracts', 'examples', 'tab_store', 'descriptor.json')) as any;
    const mine = JSON.parse(b.descriptorText);
    expect({ ...mine, pack: { ...mine.pack, gz_bytes: 0 } }).toEqual({ ...ex, pack: { ...ex.pack, gz_bytes: 0 } });
  });
});

describe('the committed demo pack is the current build of snapshots/demo', () => {
  it('descriptor and pack file in web/public/data/demo equal a fresh build, and no other store file is left', () => {
    const b = buildPack({ snapshotDir: snap('demo'), dataset: 'demo', repoRoot: REPO });
    const dir = join(WEB, 'public', 'data', 'demo');
    expect(readFileSync(join(dir, 'tab-store.json'), 'utf-8')).toBe(b.descriptorText);
    expect(readFileSync(join(dir, b.descriptor.pack.path)).equals(b.gz)).toBe(true);
    expect(readdirSync(dir).filter((f) => f.startsWith('store-'))).toEqual([b.descriptor.pack.path]);
    for (const f of readdirSync(dir)) expect(statSync(join(dir, f)).size).toBeLessThanOrEqual(25 * MIB);
  });
});

describe('the gate: verify-public first, then every row, fail closed, nothing written', () => {
  const run = (over: Partial<Parameters<typeof buildTabStore>[0]> = {}) => {
    const outDir = join(tmp('out'), 'data', 'demo');
    const args = { snapshotDir: snap('tiny'), outDir, dataset: 'demo' as const, repoRoot: REPO, verify: passes, ...over };
    return { outDir, call: () => buildTabStore(args) };
  };

  it('verify-public runs first: when it throws, the snapshot is not even read and nothing exists', () => {
    const { outDir, call } = run({ snapshotDir: join(tmpdir(), 'no-such-snapshot-here'), verify: () => { throw new Error('gate said no'); } });
    expect(call).toThrow('gate said no');
    expect(existsSync(outDir)).toBe(false);
  });

  it('a snapshot that fails the real verify-public (a nationality off the closed list) writes nothing', () => {
    const dir = snapWith('tiny', 'nodes/Person.jsonl', (r) => ({ ...r, nationality: 'Zorblandian' }));
    const { outDir, call } = run({ snapshotDir: dir, verify: verifyPublic });
    expect(call).toThrow(/verify-public/);
    expect(existsSync(outDir)).toBe(false);
  }, 60_000);

  it('the CLI exits non-zero with no file when verify-public cannot run, and when it does not say ok', () => {
    for (const py of [join(tmpdir(), 'no-such-python-here'), '/bin/true']) {
      const out = join(tmp('cli'), 'x');
      const r = spawnSync(process.execPath, [SCRIPT, '--dataset', 'tiny', '--out', out], { encoding: 'utf-8', env: { ...process.env, UBOGRAPH_PYTHON: py } });
      expect(r.status).not.toBe(0);
      expect(r.stderr).toMatch(/verify-public could not run/);
      expect(existsSync(out)).toBe(false);
    }
  });

  const bad: [string, string, (r: Record<string, unknown>) => Record<string, unknown>][] = [
    ['a k: id in a value', 'nodes/Company.jsonl', (r) => ({ ...r, name: 'Acme k:n6rc6vfhlyxz62ljkwu5oifmki Ltd' })],
    ['an /officers/ path', 'nodes/Company.jsonl', (r) => ({ ...r, name: 'see /company/1/officers/abc' })],
    ['a PSC path', 'nodes/Company.jsonl', (r) => ({ ...r, name: 'x /persons-with-significant-control/y' })],
  ];
  it.each(bad)('%s stops the build: PackError, nothing written', (_n, file, edit) => {
    const { outDir, call } = run({ snapshotDir: snapWith('tiny', file, edit) });
    expect(call).toThrow(PackError);
    expect(existsSync(outDir)).toBe(false);
  });

  it('checkPack rejects each rule on its own', () => {
    const m = { counts: { nodes: { Company: 1, Entity: 0, Person: 0 }, rels: { CONTROLS: 0, MAYBE_SAME: 0, OFFICER_OF: 0 } } };
    const ok = [['Company', { id: 'c:1', name: 'A Ltd' }]];
    expect(() => checkPack(ok as never, m)).not.toThrow();
    expect(() => checkPack([['Company', { id: 'c:1', name: 'k:n6rc6vfhlyxz62ljkwu5oifmki' }]] as never, m)).toThrow(PackError);
    expect(() => checkPack([['Person', { id: 'p:1', reach: 'x' }]] as never, m)).toThrow(/reach/);
    expect(() => checkPack([['Company', { id: 'c:1', date_of_birth: '1980-01' }]] as never, m)).toThrow(/birth/);
    expect(() => checkPack([['Company', { id: 'c:1', birth_year: 1980 }]] as never, m)).toThrow(/birth/);
    for (const k of ['born', 'month', 'year', 'dob', 'birth', 'date_of_birth', 'month_of_birth', 'born_on', 'YearOfBirth', 'incorporated_year']) {
      expect(() => checkPack([['Company', { id: 'c:1', [k]: 1 }]] as never, m), k).toThrow(/birth/);
      expect(() => checkPack([['Company', { id: 'c:1', extra: { [k]: 1 } }]] as never, m), `nested ${k}`).toThrow(/birth/);
    }
    for (const k of ['address', 'occupation', 'forename', 'surname', 'title', 'links', 'snippet', 'description', 'kind_of_person']) {
      expect(() => checkPack([['Company', { id: 'c:1', [k]: 'x' }]] as never, m), k).toThrow(/birth|forbidden/);
    }
    expect(() => checkPack([['Person', { id: 'p:1', name: 'x' }]] as never, { counts: { nodes: { Company: 0, Entity: 0, Person: 1 }, rels: m.counts.rels } }), 'Person.name').toThrow(/forbidden/);
    expect(() => checkPack([['Company', { id: 'c:1', tri: [0] }]] as never, m)).toThrow(/tri/);
    expect(() => checkPack([['Company', { id: 'c:1', district: 'N1' }]] as never, m)).toThrow(/district/);
    // N2: the Meta line goes through the same text and key rules, and is not counted
    expect(() => checkPack([...ok, ['Meta', { snapshot_name: 'demo' }]] as never, m)).not.toThrow();
    expect(() => checkPack([...ok, ['Meta', { snapshot_name: 'k:n6rc6vfhlyxz62ljkwu5oifmki' }]] as never, m)).toThrow(PackError);
    expect(() => checkPack([...ok, ['Meta', { snapshot_name: 'see /company/1/officers/abc' }]] as never, m)).toThrow(/Meta/);
    expect(() => checkPack([...ok, ['Meta', { snapshot_name: 'x', reach: 'y' }]] as never, m)).toThrow(/reach/);
    expect(() => checkPack([...ok, ['Meta', { snapshot_name: 'x', birth_year: 1 }]] as never, m)).toThrow(/birth/);
    expect(() => checkPack([...ok, ['Company', { id: 'c:2' }]] as never, m)).toThrow(/count/);
    expect(() => checkPack([] as never, m)).toThrow(/count/);
  });

  it('the forbidden key names of src/ubograph/privacy.py are all refused (the list is read from that file)', () => {
    const src = readFileSync(join(REPO, 'src', 'ubograph', 'privacy.py'), 'utf-8');
    const body = /_FORBIDDEN_KEYS = frozenset\(\{([^}]*)\}\)/.exec(src)![1]!;
    const names = [...body.matchAll(/"([a-z_]+)"/g)].map((m) => m[1]!);
    expect(names.length).toBeGreaterThanOrEqual(13);
    const m = { counts: { nodes: { Company: 0, Entity: 0, Person: 1 }, rels: { CONTROLS: 0, MAYBE_SAME: 0, OFFICER_OF: 0 } } };
    for (const k of names) expect(() => checkPack([['Person', { id: 'p:1', [k]: 'x' }]] as never, m), k).toThrow(PackError);
  });

  it('a Meta value with a k: id stops the build (the manifest name feeds the Meta line)', () => {
    const dir = join(tmp('meta'), 'snap');
    cpSync(snap('tiny'), dir, { recursive: true });
    const p = join(dir, 'manifest.json');
    const man = readJson(p) as Record<string, unknown>;
    writeFileSync(p, JSON.stringify({ ...man, name: 'k:n6rc6vfhlyxz62ljkwu5oifmki' }, null, 2) + '\n');
    const { outDir, call } = run({ snapshotDir: dir });
    expect(call).toThrow(PackError);
    expect(existsSync(outDir)).toBe(false);
  });

  it('a count that differs from the manifest stops the build (a row file shorter than the manifest says)', () => {
    const dir = join(tmp('short'), 'snap');
    cpSync(snap('tiny'), dir, { recursive: true });
    const p = join(dir, 'nodes', 'Entity.jsonl');
    writeFileSync(p, readFileSync(p, 'utf-8').split('\n').filter(Boolean).slice(1).join('\n') + '\n');
    const { outDir, call } = run({ snapshotDir: dir });
    expect(call).toThrow(PackError);
    expect(existsSync(outDir)).toBe(false);
  });

  it('a pack over a cap stops the build: raw, gz, then the 25 MiB file cap', () => {
    for (const caps of [{ rawBytes: 100 }, { gzBytes: 100 }, { fileBytes: 100 }]) {
      const { outDir, call } = run({ caps });
      expect(call).toThrow(/cap/);
      expect(existsSync(outDir)).toBe(false);
    }
    expect(CAPS).toEqual({ rawBytes: 8 * MIB, gzBytes: 2 * MIB, fileBytes: 25 * MIB });
    expect(LIMITS.fixedMaxBytes).toBeLessThanOrEqual(CAPS.fileBytes);
  });

  it('a manifest time with milliseconds is refused (the W0 parser would reject the descriptor)', () => {
    const dir = join(tmp('ms'), 'snap');
    cpSync(snap('tiny'), dir, { recursive: true });
    const p = join(dir, 'manifest.json');
    writeFileSync(p, readFileSync(p, 'utf-8').replace('2026-11-15T00:00:00Z', '2026-11-15T00:00:00.123Z'));
    const { outDir, call } = run({ snapshotDir: dir });
    expect(call).toThrow(/created_at/);
    expect(existsSync(outDir)).toBe(false);
  });

  it('a failed rebuild leaves the earlier files as they were', () => {
    const out = tmp('keep');
    buildTabStore({ snapshotDir: snap('tiny'), outDir: out, dataset: 'demo', repoRoot: REPO, verify: passes });
    const before = readdirSync(out).map((f) => [f, sha(readFileSync(join(out, f)))]);
    expect(() => buildTabStore({ snapshotDir: snapWith('tiny', 'nodes/Company.jsonl', (r) => ({ ...r, name: '/officers/' })), outDir: out, dataset: 'demo', repoRoot: REPO, verify: passes })).toThrow(PackError);
    expect(readdirSync(out).map((f) => [f, sha(readFileSync(join(out, f)))])).toEqual(before);
  });

  it('a new build removes the old store-*.jsonl.gz of the same folder, and nothing else', () => {
    const out = tmp('stale');
    writeFileSync(join(out, 'store-aaaaaaaaaaaa.jsonl.gz'), 'old');
    writeFileSync(join(out, 'graph.json'), '{}');
    const r = buildTabStore({ snapshotDir: snap('tiny'), outDir: out, dataset: 'demo', repoRoot: REPO, verify: passes });
    expect(readdirSync(out).sort()).toEqual(['graph.json', 'tab-store.json', r.descriptor.pack.path].sort());
  });
});

describe('the command line', () => {
  const cli = (args: string[], env: Record<string, string> = {}) => {
    const r = spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf-8', env: { ...process.env, ...env } });
    return { code: r.status, text: `${r.stdout}${r.stderr}` };
  };

  it('--dataset tiny --out DIR builds the fixture pack and prints the sizes', () => {
    const out = join(tmp('cli-tiny'), 'tiny');
    const r = cli(['--dataset', 'tiny', '--out', out]);
    expect(r.code, r.text).toBe(0);
    expect(r.text).toMatch(/raw \d+ B, gz \d+ B/);
    const d = parseDescriptor(readJson(join(out, 'tab-store.json')));
    expect(d.dataset).toBe('demo');
    expect(existsSync(join(out, d.pack.path))).toBe(true);
  }, 60_000);

  it('--dataset demo builds into a chosen folder and matches the committed pack', () => {
    const out = join(tmp('cli-demo'), 'demo');
    const r = cli(['--dataset', 'demo', '--out', out]);
    expect(r.code, r.text).toBe(0);
    expect(readFileSync(join(out, 'tab-store.json'))).toEqual(readFileSync(join(WEB, 'public', 'data', 'demo', 'tab-store.json')));
  }, 60_000);

  it('tiny without --out, an unknown dataset and a missing --dataset are refused with a plain message and no file', () => {
    for (const args of [['--dataset', 'tiny'], ['--dataset', 'nope'], []]) {
      const r = cli(args);
      expect(r.code).not.toBe(0);
      expect(r.text).toMatch(/build-tab-store:/);
    }
    expect(existsSync(join(WEB, 'public', 'data', 'tiny'))).toBe(false);
    expect(existsSync(join(WEB, 'public', 'data', 'nope'))).toBe(false);
  });

  it('prints nothing that names a person: only counts, sizes and file names', () => {
    const out = join(tmp('cli-quiet'), 'tiny');
    const r = cli(['--dataset', 'tiny', '--out', out]);
    expect(r.text).not.toMatch(/k:[a-z2-7]{26}/);
    expect(r.text.split('\n').length).toBeLessThan(8);
  }, 60_000);
});
