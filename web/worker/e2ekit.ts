// Test helpers for the STEP3 S3 suites (imported by web/worker/*.test.ts only): the door called in-process as a fetch, a guard that
// refuses every fetch off 127.0.0.1, scratch files, and the canary check. No network: the door is the real handler, called directly.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Env } from './src/config';
import { handle, type DoorDeps } from './src/index';
import { CANARIES, IP } from './src/testkit';

/** The door's address in the in-process suites: never resolved, every request goes to handle(). */
export const DOOR = 'http://door.test';

/** One request as it reached the door: its method, its path and, for a POST, its JSON body. */
export interface DoorHit { method: string; path: string; body: Record<string, unknown> | null }

/** A fetch that hands each request to the real door handler with `e` and `d`, as the edge does (it sets cf-connecting-ip). */
export function doorFetch(e: Env, d: DoorDeps, hits: DoorHit[] = []): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = new Request(input, init);
    const text = req.method === 'POST' ? await req.clone().text() : '';
    let body: Record<string, unknown> | null = null;
    try { body = text === '' ? null : (JSON.parse(text) as Record<string, unknown>); } catch { body = null; }
    hits.push({ method: req.method, path: new URL(req.url).pathname, body });
    const headers = new Headers(req.headers);
    headers.set('cf-connecting-ip', IP);
    return handle(new Request(req, { headers }), e, d);
  }) as typeof fetch;
}

/** Wraps globalThis.fetch: 127.0.0.1 passes, any other host is refused and recorded, so no test can reach a network. */
export function netGuard(): { off: string[]; restore(): void } {
  const real = globalThis.fetch;
  const off: string[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.hostname !== '127.0.0.1') {
      off.push(url.origin);
      throw new Error('no network in tests');
    }
    return real(input, init);
  }) as typeof fetch;
  return { off, restore: () => { globalThis.fetch = real; } };
}

/** A new scratch folder under the system temp folder, and a way to remove it. */
export function scratch(): { dir: string; file(name: string, text: string): string; path(name: string): string; remove(): void } {
  const dir = mkdtempSync(join(tmpdir(), 'veil-s3-'));
  return {
    dir,
    file: (name, text) => { const p = join(dir, name); writeFileSync(p, text); return p; },
    path: (name) => join(dir, name),
    remove: () => rmSync(dir, { recursive: true, force: true }),
  };
}

/** Which canaries (testkit CANARIES: the key, SIG_KEY, IP_SALT) show in `text`, whole or by their first or last 12 characters. */
export function canaryHits(text: string): string[] {
  const hits: string[] = [];
  CANARIES.forEach((secret, i) => {
    for (const [part, where] of [[secret, 'whole'], [secret.slice(0, 12), 'head'], [secret.slice(-12), 'tail']] as const) {
      if (text.includes(part)) hits.push(`canary ${i} ${where}`);
    }
  });
  if (/canary/i.test(text)) hits.push('the word canary');
  return hits;
}
