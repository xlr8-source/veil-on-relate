// Build one-variable mutants of the archive's known-good JSON .rl fixture.
// MDBCLB01 v1 offsets and catalog records are from the spike appendix.
import { crc32 } from 'node:zlib';
import { readFileSync } from 'node:fs';

const PAGE = 4096;
const baseline = readFileSync(new URL('../../../tests/fixtures/byod/small.rl', import.meta.url));

interface Entry {
  name: string;
  id: number;
  length: bigint;
  extents: [page: number, count: number][];
}

function catalogOf(bytes: Buffer) {
  const headers = [bytes.subarray(0, PAGE), bytes.subarray(PAGE, 2 * PAGE)].filter((header) =>
    header.toString('ascii', 0, 8) === 'MDBCLB01' && crc32(header.subarray(0, 48)) === header.readUInt32LE(48),
  );
  const [a, b] = headers;
  if (!a) throw new Error('The control fixture has no valid header');
  const header = b && b.readBigUInt64LE(16) > a.readBigUInt64LE(16) ? b : a;
  const start = header.readUInt32LE(24) * PAGE;
  const length = header.readUInt32LE(28);
  if (length > PAGE || start + PAGE > bytes.length) throw new Error('The control fixture needs a one-page catalog');
  const data = bytes.subarray(start, start + length);
  let offset = 0;
  const u32 = () => { const value = data.readUInt32LE(offset); offset += 4; return value; };
  const count = u32();
  const entries = Array.from({ length: count }, (): Entry => {
    const nameLength = u32();
    const name = data.toString('utf8', offset, offset + nameLength);
    offset += nameLength;
    const id = u32();
    const length = data.readBigUInt64LE(offset);
    offset += 8;
    const extentCount = u32();
    const extents = Array.from({ length: extentCount }, (): [number, number] => [u32(), u32()]);
    return { name, id, length, extents };
  });
  return { header, start, entries, trailer: data.subarray(offset) };
}

const u32bytes = (n: number) => {
  const out = Buffer.alloc(4);
  out.writeUInt32LE(n);
  return out;
};

function record(entry: Entry) {
  const name = Buffer.from(entry.name);
  const fields = Buffer.alloc(16);
  fields.writeUInt32LE(entry.id);
  fields.writeBigUInt64LE(entry.length, 4);
  fields.writeUInt32LE(entry.extents.length, 12);
  return Buffer.concat([u32bytes(name.length), name, fields, ...entry.extents.flatMap(([page, count]) => [u32bytes(page), u32bytes(count)])]);
}

function entryOf(entries: Entry[], name: string) {
  const entry = entries.find((item) => item.name === name);
  if (!entry) throw new Error(`Control fixture lacks ${name}`);
  return entry;
}

function mutate(edit: (entries: Entry[], bytes: Buffer) => void, freeGraph = false) {
  const bytes = Buffer.from(baseline);
  const { header, start, entries, trailer } = catalogOf(bytes);
  const nextHeader = Buffer.from(header);
  const graph = entryOf(entries, 'graph.json');
  edit(entries, bytes);
  // The control catalog has an empty freelist. If graph.json is removed,
  // return its pages to the freelist and keep next-inode and next-page intact.
  if (freeGraph && trailer.readUInt32LE(0) !== 0) throw new Error('Expected an empty freelist in the control fixture');
  const tail = freeGraph
    ? Buffer.concat([u32bytes(graph.extents.length), ...graph.extents.flatMap(([page, count]) => [u32bytes(page), u32bytes(count)]), trailer.subarray(4)])
    : trailer;
  const catalog = Buffer.concat([u32bytes(entries.length), ...entries.map(record), tail]);
  if (catalog.length > PAGE) throw new Error('Fixture catalog does not fit');
  bytes.fill(0, start, start + PAGE);
  catalog.copy(bytes, start);
  nextHeader.writeUInt32LE(catalog.length, 28);
  nextHeader.writeUInt32LE(crc32(nextHeader.subarray(0, 48)), 48);
  // Give both header slots the same valid view so fallback cannot bypass the mutation.
  nextHeader.copy(bytes, 0);
  nextHeader.copy(bytes, PAGE);
  if (bytes.length >= 200_000 || bytes.equals(baseline)) throw new Error('Unexpected .rl fixture bytes');
  return bytes;
}

const renameSchema = (name: string) => mutate((entries) => {
  entryOf(entries, '.cypherlite/schema/schema.cypher').name = name;
});

function changeManifest(edit: (manifest: Record<string, unknown>) => void) {
  return mutate((entries, bytes) => {
    const entry = entryOf(entries, 'manifest.json');
    const [page, count] = entry.extents[0]!;
    if (entry.extents.length !== 1 || count !== 1) throw new Error('The control manifest needs one page');
    const start = page * PAGE;
    const manifest = JSON.parse(bytes.toString('utf8', start, start + Number(entry.length))) as Record<string, unknown>;
    edit(manifest);
    const changed = Buffer.from(JSON.stringify(manifest));
    if (changed.length > PAGE) throw new Error('Fixture manifest does not fit');
    bytes.fill(0, start, start + PAGE);
    changed.copy(bytes, start);
    entry.length = BigInt(changed.length);
  });
}

export const originalBundle = () => Buffer.from(baseline);

export const bundleFixtures = [
  { id: '5-dotdot', bytes: () => renameSchema('../schema.cypher'), marker: '../schema.cypher' },
  { id: '5-absolute', bytes: () => renameSchema('/outside/schema.cypher'), marker: '/outside/schema.cypher' },
  { id: '5-backslash', bytes: () => renameSchema('sub\\schema.cypher'), marker: 'sub\\schema.cypher' },
  { id: '5-duplicate-name', bytes: () => renameSchema('graph.json') },
  // The build brief does not define native manifest size or count field names.
  // These tests propose validating the optional declarations if supplied.
  { id: '5-manifest-size', bytes: () => changeManifest((manifest) => { manifest.graph_bytes = 52990; }) },
  { id: '5-manifest-count', bytes: () => changeManifest((manifest) => { manifest.node_count = 47; }) },
  { id: '5-other-codec', bytes: () => changeManifest((manifest) => { manifest.codec = 'parquet'; }), conversion: true },
  { id: '5-no-codec', bytes: () => changeManifest((manifest) => { delete manifest.codec; }) },
  { id: '5-no-graph', bytes: () => mutate((entries) => { entries.splice(entries.indexOf(entryOf(entries, 'graph.json')), 1); }, true) },
  { id: '5-extent-past-end', bytes: () => mutate((entries, bytes) => {
    const graph = entryOf(entries, 'graph.json');
    graph.extents = [[bytes.length / PAGE, graph.extents[0]![1]]];
  }) },
  { id: '5-length-overflow', bytes: () => mutate((entries) => {
    entryOf(entries, 'graph.json').length = (1n << 64n) - 1n;
  }) },
];
