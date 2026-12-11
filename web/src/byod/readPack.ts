// Reading a pack file the visitor picked, in the tab (17c). Shared by every page that mounts "Upload your .rl file". Nothing here touches the network.
// Steps, each one plain and each refusing with words a visitor can read (never a stack): size cap, strict gzip start, capped inflate (a bomb is
// stopped as soon as it passes the raw cap), UTF-8, one JSON pair per line, the SHARED schema check (the same sentences `make pack` prints), then the
// pack's own strict row check (the one the worker runs again) and the descriptor. The pack text is only ever parsed as JSON data: never run, never
// put into the page as markup. The store key comes from the SHA-256 of the unpacked bytes computed here, never from the file's name or its content.
import type { PackLine, TabStoreDescriptor } from '../core/relate/protocol';
import { BIDI } from './rlBundle';
import { PACK_LIMITS, checkSchema, factsFromPackLines } from './schemaCheck.mjs';
import { BYOD } from './strings';

/** A refusal with a plain message for the page. */
export class PackFileError extends Error {}

/** What the picker gives (a File). `slice` is optional so a test can pass a plain object; the router then reads the whole file. */
export interface PickedFile { name: string; size: number; arrayBuffer(): Promise<ArrayBuffer>; slice?(start: number, end: number): { arrayBuffer(): Promise<ArrayBuffer> } }
export interface ReadPack {
  /** The file's own name, shown on the page as text. */
  name: string;
  /** The gzip bytes as picked; the worker fetches these through a blob URL. */
  bytes: Uint8Array;
  /** `pack.path` is the plain `store-<12 hex>.jsonl.gz`; the loader puts the blob URL in front. */
  descriptor: TabStoreDescriptor;
}

/** Bounds on the unpacked text, checked before any line is parsed: the demo pack has 1,527 rows and its longest row is 375 characters, so these are generous. The .rl door has no row cap, only the 25 MiB file cap, so the two doors are bounded differently. */
const MAX_ROWS = 100_000;
const MAX_LINE = 16_384;

/** The columns the tab never holds: the demo's own list (a test keeps it equal to the pack builder's TAB_DROP). */
const DROPPED = { Company: ['district'], Entity: ['reg_number'], Person: ['reach'], CONTROLS: ['notified_on'] };

/** Inflate gzip, stopping with `bomb` as soon as more than `max` bytes have come out (the rest is never held). */
async function inflate(bytes: Uint8Array, max: number): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') throw new PackFileError(BYOD.file.unsupported);
  const reader = new Blob([bytes as unknown as ArrayBuffer]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.length;
      if (total > max) {
        void reader.cancel().catch(() => undefined);
        throw new PackFileError(BYOD.file.bomb);
      }
      parts.push(value);
    }
  } catch (e) {
    if (e instanceof PackFileError) throw e;
    throw new PackFileError(BYOD.file.notText);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}

/** One `[label, row]` pair per line, checked loosely: enough to run the schema check first, in the shared words. */
function pairsOf(text: string): [string, Record<string, unknown>][] {
  const lines = text.split('\n');
  if (lines.length > MAX_ROWS) throw new PackFileError(BYOD.file.tooManyRows);   // before any line is parsed: a file of empty rows must not hold the tab
  if (lines.pop() !== '') throw new PackFileError(BYOD.file.notLines(lines.length + 1));   // the text must end in a line feed
  const out: [string, Record<string, unknown>][] = [];
  for (const [i, line] of lines.entries()) {
    if (line.length > MAX_LINE) throw new PackFileError(BYOD.file.lineTooLong(i + 1));
    if (BIDI.test(line)) throw new PackFileError(BYOD.file.hiddenMarks(i + 1));
    let x: unknown;
    try { x = JSON.parse(line); } catch { throw new PackFileError(BYOD.file.notLines(i + 1)); }
    const row = Array.isArray(x) ? x[1] : null;
    if (!Array.isArray(x) || x.length !== 2 || typeof x[0] !== 'string' || typeof row !== 'object' || row === null || Array.isArray(row)) throw new PackFileError(BYOD.file.notLines(i + 1));
    out.push([x[0], row as Record<string, unknown>]);
  }
  if (out.length === 0) throw new PackFileError(BYOD.file.notLines(1));
  return out;
}

export async function readPackFile(file: PickedFile): Promise<ReadPack> {
  if (file.size > PACK_LIMITS.gzBytes) throw new PackFileError(BYOD.file.tooBig);
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.length > PACK_LIMITS.gzBytes) throw new PackFileError(BYOD.file.tooBig);
  if (bytes.length < 18 || bytes[0] !== 0x1f || bytes[1] !== 0x8b || bytes[2] !== 8) throw new PackFileError(BYOD.file.notPack);
  const raw = await inflate(bytes, PACK_LIMITS.rawBytes);
  // One member only: the last four bytes of a gzip member say how long its text is. Several members add up to more (browsers differ on how many they read, and `make pack` writes one).
  if (new DataView(bytes.buffer, bytes.byteOffset, bytes.length).getUint32(bytes.length - 4, true) !== raw.length) throw new PackFileError(BYOD.file.parts);
  let text: string;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(raw); } catch { throw new PackFileError(BYOD.file.notText); }
  const pairs = pairsOf(text);
  const problems = checkSchema(factsFromPackLines(pairs));
  if (problems.length) throw new PackFileError(problems.join(' '));
  // The strict check is the loader's own (the worker runs it again on the fetched bytes). It is loaded only now, so it stays out of the page's first chunk.
  const { packLines, countLines, sha256Hex } = await import('../core/relate/loader');
  const { parseDescriptor, RELATE_VERSION } = await import('../core/relate/protocol');
  let lines: PackLine[];
  try {
    lines = [...packLines(text)];
  } catch (e) {
    throw new PackFileError(BYOD.file.invalid(e instanceof Error ? e.message : ''));
  }
  const rawSha = await sha256Hex(raw);
  const meta = lines[lines.length - 1]![1];   // its built_at is shown as the build date; its manifest_sha256 is the file's own claim and names nothing here: the page identity is the sha of the bytes (rawSha)
  try {
    const descriptor = parseDescriptor({
      format: 'ubograph-tab-store/1', dataset: 'demo', manifest_sha256: rawSha, created_at: meta.built_at, relate: RELATE_VERSION,
      pack: { path: `store-${rawSha.slice(0, 12)}.jsonl.gz`, raw_sha256: rawSha, raw_bytes: raw.length, gz_bytes: bytes.length },
      counts: countLines(lines), dropped: DROPPED,
    });
    return { name: file.name, bytes, descriptor };
  } catch {
    throw new PackFileError(BYOD.file.invalid('The description of the file is not valid.'));
  }
}
