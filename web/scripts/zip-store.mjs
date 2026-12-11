// Zip one Relate store for the "Take the store" block of the Built on Relate page (PAGES P5a).
//
//   node web/scripts/zip-store.mjs <dataset> [--store-root DIR] [--snapshot-root DIR] [--out DIR] [--max-bytes N]
//
// Reads store/<dataset>, writes <out>/<dataset>-store.zip and records its sha256 and size in <out>/stores.json
// (default out: web/public/downloads). The zip is a plain "stored" zip (no compression, no dependency), built the same
// way every time: files in byte order, fixed timestamps, so the same store gives the same bytes and the same sha256.
//
// One file may not be larger than 25 MiB (the Cloudflare Pages per-file limit as the owner knows it, ruling Q11; check
// the live limit before the submission). Over the cap the script writes nothing (no zip, no stores.json, earlier files
// stay as they were), says why in plain words and exits 1.
//
// stores.json: { format: 'ubograph-stores/1', stores: { <dataset>: { file, sha256, bytes, manifest_sha256 } } }.
// manifest_sha256 is the sha256 of snapshots/<dataset>/manifest.json (the snapshot identity), or null if there is none.
// The page offers the download only when that sha equals the one in the dataset's meta.json.
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const CAP = 25 * 1024 * 1024;
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;

function fail(message) {
  process.stderr.write(`zip-store: ${message}\n`);
  process.exit(1);
}

function parseArgs(argv) {
  const opts = { storeRoot: join(ROOT, 'store'), snapshotRoot: join(ROOT, 'snapshots'), out: join(ROOT, 'web', 'public', 'downloads'), maxBytes: CAP };
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const take = () => { if (i + 1 >= argv.length) fail(`${a} needs a value`); return argv[++i]; };
    if (a === '--store-root') opts.storeRoot = resolve(take());
    else if (a === '--snapshot-root') opts.snapshotRoot = resolve(take());
    else if (a === '--out') opts.out = resolve(take());
    else if (a === '--max-bytes') {
      const v = take();
      if (!/^[1-9][0-9]*$/.test(v)) fail('--max-bytes must be a whole number above 0');
      opts.maxBytes = Number(v);
    } else if (a.startsWith('--')) fail(`unknown option ${a}`);
    else rest.push(a);
  }
  if (rest.length !== 1) fail('give exactly one dataset name, for example: node web/scripts/zip-store.mjs demo');
  if (!NAME_RE.test(rest[0])) fail(`"${rest[0]}" is not a plain dataset name`);
  opts.dataset = rest[0];
  return opts;
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// Every regular file under dir, as { rel, path, size }, in byte order of rel. Anything else (a link) stops the run.
function listFiles(dir) {
  const out = [];
  const walk = (abs, rel) => {
    for (const name of readdirSync(abs)) {
      const p = join(abs, name);
      const r = rel ? `${rel}/${name}` : name;
      const st = lstatSync(p);
      if (st.isDirectory()) walk(p, r);
      else if (st.isFile()) out.push({ rel: r, path: p, size: st.size });
      else fail(`${p} is not a plain file or folder`);
    }
  };
  walk(dir, '');
  out.sort((a, b) => Buffer.compare(Buffer.from(a.rel), Buffer.from(b.rel)));
  return out;
}

const DOS_TIME = 0;
const DOS_DATE = (0 << 9) | (1 << 5) | 1; // 1980-01-01

// Size of the zip for these entries, known before any file is read.
function zipSize(entries) {
  let total = 22;
  for (const e of entries) total += 30 + e.nameBytes.length + e.size + 46 + e.nameBytes.length;
  return total;
}

function buildZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const e of entries) {
    const data = readFileSync(e.path);
    if (data.length !== e.size) fail(`${e.path} changed while it was being read`);
    const crc = crc32(data);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(10, 4); // version needed
    lh.writeUInt16LE(0x0800, 6); // utf-8 names
    lh.writeUInt16LE(0, 8); // method 0 = stored
    lh.writeUInt16LE(DOS_TIME, 10);
    lh.writeUInt16LE(DOS_DATE, 12);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(data.length, 18);
    lh.writeUInt32LE(data.length, 22);
    lh.writeUInt16LE(e.nameBytes.length, 26);
    lh.writeUInt16LE(0, 28);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE((3 << 8) | 20, 4); // made by unix, spec 2.0
    ch.writeUInt16LE(10, 6);
    ch.writeUInt16LE(0x0800, 8);
    ch.writeUInt16LE(0, 10);
    ch.writeUInt16LE(DOS_TIME, 12);
    ch.writeUInt16LE(DOS_DATE, 14);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(data.length, 20);
    ch.writeUInt32LE(data.length, 24);
    ch.writeUInt16LE(e.nameBytes.length, 28);
    ch.writeUInt32LE(((0o100644 << 16) >>> 0), 38); // regular file, rw-r--r--
    ch.writeUInt32LE(offset, 42);
    locals.push(lh, e.nameBytes, data);
    centrals.push(ch, e.nameBytes);
    offset += lh.length + e.nameBytes.length + data.length;
  }
  const cdSize = centrals.reduce((n, b) => n + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(cdSize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, ...centrals, end]);
}

function capText(max) {
  return max === CAP ? '25 MiB' : `${max} bytes`;
}

function main() {
  const o = parseArgs(process.argv.slice(2));
  const storeDir = join(o.storeRoot, o.dataset);
  if (!existsSync(storeDir) || !lstatSync(storeDir).isDirectory()) {
    fail(`there is no store for "${o.dataset}" at ${storeDir}. Build it first: make store`);
  }
  const files = listFiles(storeDir);
  if (files.length === 0) fail(`the store for "${o.dataset}" at ${storeDir} has no files`);
  const entries = files.map((f) => ({ ...f, nameBytes: Buffer.from(`${o.dataset}/${f.rel}`, 'utf8') }));
  const expected = zipSize(entries);
  if (expected > o.maxBytes) {
    fail(`the zip of the "${o.dataset}" store would be ${expected} bytes, over the per-file limit of ${capText(o.maxBytes)} (${o.maxBytes} bytes). Nothing was written.`);
  }
  const zip = buildZip(entries);
  if (zip.length !== expected || zip.length > o.maxBytes) fail(`the zip of the "${o.dataset}" store came out at ${zip.length} bytes, over the per-file limit of ${capText(o.maxBytes)}. Nothing was written.`);

  const storesPath = join(o.out, 'stores.json');
  let doc = { format: 'ubograph-stores/1', stores: {} };
  if (existsSync(storesPath)) {
    try {
      doc = JSON.parse(readFileSync(storesPath, 'utf8'));
    } catch {
      fail(`${storesPath} is not valid JSON. Delete it and run again.`);
    }
    if (doc.format !== 'ubograph-stores/1' || typeof doc.stores !== 'object' || doc.stores === null) {
      fail(`${storesPath} is not a ubograph-stores/1 file. Delete it and run again.`);
    }
  }
  const manifestPath = join(o.snapshotRoot, o.dataset, 'manifest.json');
  const file = `${o.dataset}-store.zip`;
  doc.stores[o.dataset] = {
    file,
    sha256: createHash('sha256').update(zip).digest('hex'),
    bytes: zip.length,
    manifest_sha256: existsSync(manifestPath) ? createHash('sha256').update(readFileSync(manifestPath)).digest('hex') : null,
  };
  const sorted = { format: doc.format, stores: Object.fromEntries(Object.entries(doc.stores).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) };

  mkdirSync(o.out, { recursive: true });
  const zipTmp = join(o.out, `.${file}.tmp`);
  const storesTmp = join(o.out, '.stores.json.tmp');
  writeFileSync(zipTmp, zip);
  writeFileSync(storesTmp, `${JSON.stringify(sorted, null, 2)}\n`);
  renameSync(zipTmp, join(o.out, file));
  renameSync(storesTmp, storesPath);
  process.stdout.write(`zip-store: ${file} ${zip.length} bytes sha256 ${doc.stores[o.dataset].sha256}\n`);
}

main();
