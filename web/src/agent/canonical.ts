// Canonical JSON and sha256, the tab's port of src/ubograph/canonical.py (contracts/canonical_vectors.json pins both).
// No whitespace; keys sorted by UTF-16 code unit; JSON.stringify string escapes (the same as Python's with ensure_ascii off);
// integers only, within +/- (2^53 - 1); a lone surrogate, a float or any non-JSON value throws. No imports: the Worker uses this file too.

export class CanonicalError extends Error {}

const LONE_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;

function str(s: string): string {
  if (LONE_SURROGATE.test(s)) throw new CanonicalError('string holds a lone surrogate');
  return JSON.stringify(s);
}

function write(x: unknown): string {
  if (x === null) return 'null';
  if (x === true) return 'true';
  if (x === false) return 'false';
  if (typeof x === 'string') return str(x);
  if (typeof x === 'number') {
    if (!Number.isInteger(x)) throw new CanonicalError('floats are not allowed in canonical JSON');
    if (!Number.isSafeInteger(x)) throw new CanonicalError('integer outside the safe range');
    return String(x);
  }
  if (Array.isArray(x)) return `[${x.map(write).join(',')}]`;
  if (typeof x === 'object' && Object.getPrototypeOf(x) === Object.prototype) {
    const o = x as Record<string, unknown>;
    return `{${Object.keys(o).sort().map((k) => `${str(k)}:${write(o[k])}`).join(',')}}`;
  }
  throw new CanonicalError(`not a JSON value: ${typeof x}`);
}

/** The one byte-exact JSON text of a value. Throws CanonicalError on anything outside the rules. */
export function canonical(x: unknown): string {
  return write(x);
}

/** sha256 of the UTF-8 bytes of a text, as 64 lowercase hex characters (WebCrypto: browsers, node 20+ and Workers). */
export async function sha256Hex(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** sha256Hex(canonical(x)). */
export const canonicalSha256 = (x: unknown): Promise<string> => sha256Hex(canonical(x));
