// Reading a `.rl` file the visitor picked, in the tab (17c .rl). The sibling of readPack.ts and it gives the same result (ReadPack), so the
// controller treats both alike. Steps, each refusing in words a visitor can read (never a stack, never a name or byte of the file): size cap
// first (a file over it is not read), the bundle (rlBundle.ts), the JSON-codec guard, the SHA-256 of the file (the store key and the page identity) and a descriptor.
// The tab's store counts are NOT known here: the descriptor holds zeros, the worker counts the opened store and the controller checks those
// counts (schemaCheck.mjs checkCounts), because a file's WAL can hold rows the snapshot does not.
import { RlError, readJsonBundle, RL_MAGIC } from './rlBundle';
import { PackFileError, type PickedFile, type ReadPack } from './readPack';
import { PACK_LIMITS, RL_LIMITS } from './schemaCheck.mjs';
import { BYOD } from './strings';

/** True when the file starts with the bundle magic `MDBCLB01`. Reads only the first 8 bytes when the file can slice. */
export async function startsLikeRl(file: PickedFile): Promise<boolean> {
  if (file.size > PACK_LIMITS.gzBytes && !/\.rl$/i.test(file.name)) return false;   // too big for a pack and not named like a Relate file: refused by size, never read
  const head = new Uint8Array(await (file.slice ? file.slice(0, RL_MAGIC.length).arrayBuffer() : file.arrayBuffer())).subarray(0, RL_MAGIC.length);
  return head.length === RL_MAGIC.length && [...head].every((b, i) => b === RL_MAGIC.charCodeAt(i));
}

/** The words for a bundle refusal. */
function words(e: RlError): string {
  if (e.code === 'codec') return e.codec === 'parquet' ? BYOD.file.parquet : BYOD.file.rlOtherCodec;
  if (e.code === 'hidden_marks') return BYOD.file.rlHiddenMarks;
  return e.code === 'not_bundle' ? BYOD.file.notRl : BYOD.file.rlDamaged;
}

export async function readRlFile(file: PickedFile): Promise<ReadPack> {
  if (file.size > RL_LIMITS.bytes) throw new PackFileError(BYOD.file.rlTooBig);
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (bytes.length > RL_LIMITS.bytes) throw new PackFileError(BYOD.file.rlTooBig);
  try {
    readJsonBundle(bytes);   // the guard: a damaged bundle, another codec or hidden marks are refused here, in words
  } catch (e) {
    throw new PackFileError(e instanceof RlError ? words(e) : BYOD.file.rlDamaged);
  }
  const { sha256Hex } = await import('../core/relate/loader');
  const { parseDescriptor, RELATE_VERSION } = await import('../core/relate/protocol');
  const sha = await sha256Hex(bytes);
  const descriptor = parseDescriptor({
    format: 'ubograph-tab-store/1', dataset: 'demo', manifest_sha256: sha, created_at: new Date().toISOString().replace(/\.\d+Z$/, 'Z'), relate: RELATE_VERSION,
    pack: { path: `store-${sha.slice(0, 12)}.rl`, raw_sha256: sha, raw_bytes: bytes.length, gz_bytes: bytes.length },
    counts: { nodes: { Company: 0, Entity: 0, Person: 0 }, rels: { CONTROLS: 0, MAYBE_SAME: 0, OFFICER_OF: 0 } }, dropped: {},
  });
  return { name: file.name, bytes, descriptor };
}
