// Reader of a Relate `.rl` file (the single-file bundle: magic MDBCLB01, version 1, 4096 byte pages), for "Upload your .rl file" (17c .rl). Written from
// relate-storage/src/vfs/bundle/catalog.rs (read_super, load_catalog, apply_wal_tail); the container is documented as frozen. Pure: bytes in, files
// out, no DOM, no storage, no network, no wasm. The page reads it before it sends the file on, and the worker reads it again (it never trusts the page).
//
// The tab's engine (relate-wasm 1.0.1) has no call that takes `.rl` bytes and cannot read Parquet, so the worker unpacks the bundle's inner files
// into OPFS slots (`encodeOpfsCatalog` is the catalog the engine reads) and opens that store read-only. That works only for a file saved in the JSON
// snapshot codec: `readJsonBundle` is the guard. Without it a Parquet file opens as an EMPTY graph with no error (seen in the spike).
// Every length and page number is checked against the file before it is used, and any failure is an RlError, never a RangeError or a stack.

export const RL_MAGIC = 'MDBCLB01';
const PAGE = 4096;
/** The engine's OPFS store has 64 slots (relate-wasm opfs.js OPFS_SLOT_COUNT); a JSON bundle holds 4 files. */
export const OPFS_SLOTS = 64;
const MANIFEST_MAX = 64 * 1024;

/** Text-direction controls (embeddings, overrides, isolates), raw or as a JSON escape: a name could be shown in a different order than it is stored. One regex for the pack and the .rl door. */
export const BIDI = /[\u202A-\u202E\u2066-\u2069]|\\u(?:202[a-e]|206[6-9])/i;
export const RL_HIDDEN_MARKS = 'The .rl file has hidden text-direction marks in its names. Remove them, save the file again, then open it.';

export type RlCode = 'not_bundle' | 'corrupt' | 'codec' | 'hidden_marks';
/** A bundle refusal. `codec` is the manifest's codec name when it was a string other than json. */
export class RlError extends Error {
  constructor(readonly code: RlCode, message: string, readonly codec?: string) { super(message); }
}
const corrupt = (why: string): RlError => new RlError('corrupt', `The .rl file is damaged: ${why}.`);

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
export function crc32(u8: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

interface Super { version: number; generation: bigint; root: number; clen: number; filePages: number; walInode: number; walLen: number }
function readSuper(u8: Uint8Array, dv: DataView, page: number): Super | null {
  const o = page * PAGE;
  if (u8.length < o + PAGE) return null;
  for (let i = 0; i < RL_MAGIC.length; i++) if (u8[o + i] !== RL_MAGIC.charCodeAt(i)) return null;
  if (crc32(u8.subarray(o, o + 48)) !== dv.getUint32(o + 48, true)) return null;
  if (dv.getUint32(o + 12, true) !== PAGE) throw corrupt('an unsupported page size');
  return {
    version: dv.getUint32(o + 8, true), generation: dv.getBigUint64(o + 16, true), root: dv.getUint32(o + 24, true), clen: dv.getUint32(o + 28, true),
    filePages: dv.getUint32(o + 32, true), walInode: dv.getUint32(o + 36, true), walLen: Number(dv.getBigUint64(o + 40, true)),
  };
}

/** A name is one relative path the engine could have written: no empty part, no `.` or `..`, no leading slash, no backslash, no NUL. */
function safeName(name: string): boolean {
  return name.length > 0 && name.length <= 256 && !name.includes('\\') && !name.includes('\0') && name.split('/').every((p) => p !== '' && p !== '.' && p !== '..');
}

interface Inode { name: string; id: number; len: number; extents: [number, number][] }
function parse(u8: Uint8Array): Map<string, Uint8Array> {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  const a = readSuper(u8, dv, 0);
  const b = readSuper(u8, dv, 1);
  const sb = a && b ? (a.generation >= b.generation ? a : b) : (a ?? b);
  if (!sb) throw new RlError('not_bundle', 'This is not a Relate .rl file (the first bytes are not MDBCLB01).');
  if (sb.version !== 1) throw corrupt('an unsupported bundle version');
  if (sb.filePages < 2 || sb.filePages * PAGE > u8.length) throw corrupt('it is shorter than it says');
  const files = new Map<string, Uint8Array>();
  if (sb.clen === 0) return files;
  const start = sb.root * PAGE;
  if (sb.root < 2 || sb.root >= sb.filePages || start + sb.clen > sb.filePages * PAGE) throw corrupt('the catalog is outside the file');
  const cat = u8.subarray(start, start + sb.clen);
  const cv = new DataView(cat.buffer, cat.byteOffset, cat.byteLength);
  let i = 0;
  const u32 = (): number => { const v = cv.getUint32(i, true); i += 4; return v; };
  const inodes: Inode[] = [];
  const n = u32();
  if (n > OPFS_SLOTS - 1) throw corrupt('too many files in it');
  let total = 0;                                              // files of an honest bundle do not share pages, so their lengths add up to at most the file
  for (let k = 0; k < n; k++) {
    const nl = u32();
    if (nl > 256 || i + nl > cat.length) throw corrupt('a file name is cut short');
    const name = new TextDecoder('utf-8', { fatal: true }).decode(cat.subarray(i, i + nl));
    i += nl;
    const id = u32();
    const len = Number(cv.getBigUint64(i, true));
    i += 8;
    const ne = u32();
    total += len;
    if (!(len <= u8.length) || !(total <= u8.length) || ne > sb.filePages) throw corrupt('a file is longer than the file itself');
    const extents: [number, number][] = [];
    for (let e = 0; e < ne; e++) extents.push([u32(), u32()]);
    inodes.push({ name, id, len, extents });
  }
  const nf = u32();
  for (let k = 0; k < nf; k++) { u32(); u32(); }
  u32();
  const nextPage = u32();
  // WAL tail hint: the WAL inode may have grown past its catalog length into the pages after next_page (apply_wal_tail).
  for (const ino of inodes) {
    if (ino.id === sb.walInode && (ino.name === 'wal' || ino.name.startsWith('wal/'))) {
      const extra = sb.filePages - nextPage;
      if (extra > 0 && nextPage >= 2) ino.extents.push([nextPage, extra]);
      total += sb.walLen - ino.len;                           // the log counts at its real length
      if (!(sb.walLen <= u8.length) || !(total <= u8.length)) throw corrupt('the log is longer than the file itself');
      ino.len = sb.walLen;
    }
  }
  for (const ino of inodes) {
    if (!safeName(ino.name)) throw corrupt('a file name is not safe');
    if (files.has(ino.name)) throw corrupt('two files have the same name');
    const out = new Uint8Array(ino.len);
    let at = 0;
    for (const [pg, cnt] of ino.extents) {
      if (at >= ino.len) break;
      if (pg < 2 || cnt < 1 || pg + cnt > sb.filePages) throw corrupt('a file points outside the file');
      const take = Math.min(cnt * PAGE, ino.len - at);
      out.set(u8.subarray(pg * PAGE, pg * PAGE + take), at);
      at += take;
    }
    if (at !== ino.len) throw corrupt('a file is longer than its pages');
    files.set(ino.name, out);
  }
  return files;
}

/** Every inner file of the bundle as virtual path to bytes. Throws RlError (not_bundle: wrong first bytes; corrupt: anything else wrong). */
export function readBundle(bytes: Uint8Array): Map<string, Uint8Array> {
  try {
    return parse(bytes);
  } catch (e) {
    throw e instanceof RlError ? e : corrupt('it could not be read');
  }
}

/**
 * The guard: the bundle's files, but only when `manifest.json` says `"codec": "json"` and `graph.json` is there. Any other codec is `codec`
 * (the Relate command line saves Parquet by default, which the tab cannot read); a missing manifest or graph is `corrupt`.
 */
export function readJsonBundle(bytes: Uint8Array): { files: Map<string, Uint8Array>; manifest: Record<string, unknown> } {
  const files = readBundle(bytes);
  if (files.size >= OPFS_SLOTS) throw corrupt('too many files in it');
  const raw = files.get('manifest.json');
  if (!raw || raw.length > MANIFEST_MAX) throw corrupt('it has no manifest');
  let manifest: unknown;
  try { manifest = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(raw)); } catch { throw corrupt('its manifest is not readable'); }
  if (typeof manifest !== 'object' || manifest === null || Array.isArray(manifest)) throw corrupt('its manifest is not readable');
  const m = manifest as Record<string, unknown>;
  if (m.codec !== 'json') throw new RlError('codec', 'The .rl file was not saved in the JSON format.', typeof m.codec === 'string' ? m.codec.slice(0, 16) : undefined);
  const graph = files.get('graph.json');
  if (!graph) throw corrupt('it has no graph');
  if (BIDI.test(new TextDecoder().decode(graph))) throw new RlError('hidden_marks', RL_HIDDEN_MARKS);
  return { files, manifest: m };
}

/**
 * The OPFS catalog of relate-wasm 1.0.1 (surfaces/relate-wasm/src/opfs/catalog.rs): `MDBOPF01`, u32 1, u32 count, then (u32 slot, u32 path length,
 * path bytes) sorted by path, then the CRC32 of everything before it. Little endian. Internal to that package version, which is pinned.
 */
export function encodeOpfsCatalog(entries: readonly (readonly [path: string, slot: number])[]): Uint8Array {
  const enc = new TextEncoder();
  const sorted = [...entries].sort((x, y) => (x[0] < y[0] ? -1 : x[0] > y[0] ? 1 : 0));
  const parts = sorted.map(([p]) => enc.encode(p));
  const out = new Uint8Array(8 + 4 + 4 + sorted.length * 8 + parts.reduce((s, p) => s + p.length, 0) + 4);
  const dv = new DataView(out.buffer);
  out.set(enc.encode('MDBOPF01'), 0);
  dv.setUint32(8, 1, true);
  dv.setUint32(12, sorted.length, true);
  let o = 16;
  sorted.forEach(([, slot], k) => {
    const p = parts[k]!;
    dv.setUint32(o, slot, true);
    dv.setUint32(o + 4, p.length, true);
    out.set(p, o + 8);
    o += 8 + p.length;
  });
  dv.setUint32(o, crc32(out.subarray(0, o)), true);
  return out;
}
