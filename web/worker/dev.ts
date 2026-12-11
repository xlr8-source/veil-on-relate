// The local door (STEP3 S3, design sec 3 dev.ts, sec 7): a node http adapter over the real door handler (worker/src/index.ts handle);
// none of the door's logic is copied here. The Worker env comes from process.env only, by the names the Worker knows (never a file),
// and never ALLOWED_ORIGINS, so CORS stays on localhost pages (the handler's dev mode). The ledger is the in-memory one. It binds
// 127.0.0.1 only, port 8787. Each turn is held as Cloudflare's ctx.waitUntil holds it, so a client that goes away does not lose the
// turn's settle (S2b), and close() waits for every held turn and its reply, so a client that stays still gets its answer (S3 review
// SHOULD-3). A mock Anthropic is reached only through an upstream fetch made here
// (mockRoute): web/worker/src keeps its one fixed Anthropic URL. With no key in the env, health says no_key. Logging: the handler's one
// line per request (route, status, code) and a start line with the address; never a request's content or an error's text.
// Run: make ai-dev (or node web/worker/run.mjs web/worker/dev.ts [--port N]). SIGINT or SIGTERM stops it once its turns have settled.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Env } from './src/config';
import { handle, type DoorDeps } from './src/index';
import { memLedger, type LedgerPort } from './src/ledger';
import { ANTHROPIC_URL } from './src/upstream';
import { MAX_BODY_BYTES } from './src/validate';

export const DEV_HOST = '127.0.0.1';
export const DEV_PORT = 8787;
/** The Worker env names passed on from process.env. Not ALLOWED_ORIGINS: CORS stays on localhost pages. */
export const DEV_ENV_KEYS = ['ANTHROPIC_API_KEY', 'SIG_KEY', 'IP_SALT', 'TURNSTILE_SECRET', 'LIVE', 'LIVE_FROM', 'LIVE_UNTIL', 'DAILY_BUDGET_MICRO', 'UPSTREAM_TIMEOUT_MS'] as const;
const USAGE = 'usage: node web/worker/run.mjs web/worker/dev.ts [--port N]   (a key, if any, comes from ANTHROPIC_API_KEY in the environment)';
/** Headers that belong to the socket, not the request; cf-connecting-ip is set from the socket instead, as Cloudflare's edge sets it. */
const SOCKET_HEADERS = new Set(['connection', 'keep-alive', 'transfer-encoding', 'upgrade', 'proxy-connection', 'te', 'trailer', 'expect', 'host', 'cf-connecting-ip']);

/** The Worker env from a process env: the known names only. */
export function devEnv(penv: Record<string, string | undefined>): Env {
  const env: Record<string, string> = {};
  for (const k of DEV_ENV_KEYS) {
    const v = penv[k];
    if (v !== undefined) env[k] = v;
  }
  return env as Env;
}

/** The upstream fetch that sends the door's Anthropic call to a mock at http://127.0.0.1:<port> instead; any other URL is refused. */
export function mockRoute(base: string, f: typeof fetch = (input, init) => fetch(input, init)): typeof fetch {
  if (!/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(base)) throw new Error('the mock route takes http://127.0.0.1:<port> only');
  return ((input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if (url !== ANTHROPIC_URL) return Promise.reject(new Error('the mock route takes the Anthropic messages call only'));
    return f(`${base}/v1/messages`, init);
  }) as typeof fetch;
}

export interface DevOptions {
  env: Env;
  /** Default DEV_PORT; 0 picks a free port (tests). */
  port?: number;
  /** A mock Anthropic at http://127.0.0.1:<port>: the door's upstream call goes there (mockRoute). */
  mock?: string;
  /** The upstream fetch (tests); with `mock`, the fetch the route uses. Default: the real one. */
  fetch?: typeof fetch;
  /** Default: a new in-memory ledger (its counts go with the process). */
  ledger?: LedgerPort;
  now?: () => number;
  log?: (line: string) => void;
}
export interface DevDoor { url: string; port: number; ledger: LedgerPort; close(): Promise<void> }

/** The request body, at most MAX_BODY_BYTES + 1 bytes kept (the handler then answers too_large); undefined if the client went away. */
function readBody(req: IncomingMessage): Promise<Uint8Array<ArrayBuffer> | undefined> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let kept = 0;
    req.on('data', (c: Buffer) => {
      if (kept > MAX_BODY_BYTES) return;
      const part = c.subarray(0, MAX_BODY_BYTES + 1 - kept);
      chunks.push(part);
      kept += part.length;
    });
    req.on('end', () => resolve(new Uint8Array(Buffer.concat(chunks))));
    req.on('error', () => resolve(undefined));
    req.on('close', () => { if (!req.complete) resolve(undefined); });
  });
}

/** The web Request the handler takes: the method, the path, the headers (cf-connecting-ip from the socket) and the body. */
function toRequest(req: IncomingMessage, body: Uint8Array<ArrayBuffer>, base: string): Request {
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) {
    if (v === undefined || SOCKET_HEADERS.has(k)) continue;
    headers.set(k, Array.isArray(v) ? v.join(', ') : v);
  }
  headers.set('cf-connecting-ip', req.socket.remoteAddress ?? '');
  const method = req.method ?? 'GET';
  const withBody = method !== 'GET' && method !== 'HEAD' && body.length > 0;
  return new Request(new URL(req.url ?? '/', base), { method, headers, ...(withBody ? { body } : {}) });
}

/** The reply, written and handed to the socket ('finish'), or given up when its client goes away ('close'). */
async function send(res: ServerResponse, r: Response): Promise<void> {
  const body = Buffer.from(await r.arrayBuffer());
  if (res.destroyed || res.writableEnded) return;            // its client went away: the turn was settled all the same
  const headers: Record<string, string> = {};
  r.headers.forEach((v, k) => { headers[k] = v; });
  res.writeHead(r.status, headers);
  await new Promise<void>((resolve) => {
    res.once('finish', resolve);
    res.once('close', resolve);
    res.end(body);
  });
}

export async function startDev(o: DevOptions): Promise<DevDoor> {
  const ledger = o.ledger ?? memLedger();
  const log = o.log ?? ((line: string) => { process.stdout.write(`${line}\n`); });
  const upstream = o.mock !== undefined ? mockRoute(o.mock, o.fetch) : o.fetch ?? ((input: RequestInfo | URL, init?: RequestInit) => fetch(input, init));
  const deps: DoorDeps = { ledger, fetch: upstream, now: o.now ?? Date.now, log, dev: true };
  const held = new Set<Promise<void>>();
  /** ctx.waitUntil as Cloudflare gives it: the turn runs to its end whatever its client does, and close() waits for it. */
  const waitUntil = (p: Promise<unknown>): void => {
    const h: Promise<void> = p.then(() => undefined, () => undefined).finally(() => { held.delete(h); });
    held.add(h);
  };
  let base = '';
  const server = createServer((req, res) => {
    res.on('error', () => undefined);
    void (async () => {
      try {
        const body = await readBody(req);
        if (body === undefined) return;                        // gone before its request was whole: no turn began
        const turn = handle(toRequest(req, body, base), o.env, deps);
        waitUntil(turn);
        const replied = (async () => send(res, await turn))();
        waitUntil(replied);                                    // close() waits for the reply too: a client that stayed gets it
        await replied;
      } catch {
        res.destroy();                                         // a request no web Request can carry (a TRACE): dropped, never read
      }
    })();
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(o.port ?? DEV_PORT, DEV_HOST, () => { server.off('error', reject); resolve(); });
  });
  const { address, port } = server.address() as AddressInfo;
  base = `http://${address}:${port}`;                         // the address really bound, so a test of the URL tests the bind
  let closing: Promise<void> | null = null;
  return {
    url: base, port, ledger,
    close: () => {
      closing ??= (async () => {
        const closed = new Promise<void>((resolve) => server.close(() => resolve()));
        server.closeIdleConnections();
        while (held.size > 0) await Promise.all([...held]);    // every turn settles and its reply goes out first, if its client stayed
        server.closeAllConnections();
        await closed;
      })();
      return closing;
    },
  };
}

/** The command: the env from process.env, port 8787 (or --port N), until SIGINT or SIGTERM. Its number is the exit code. */
export async function main(argv: string[]): Promise<number> {
  let port = DEV_PORT;
  for (let i = 0; i < argv.length; i++) {
    const v = argv[i + 1];
    if (argv[i] === '--port' && v !== undefined && /^\d{1,5}$/.test(v) && Number(v) <= 65_535) {
      port = Number(v);
      i++;
      continue;
    }
    process.stderr.write(`${USAGE}\n`);
    return 2;
  }
  let door: DevDoor;
  try {
    door = await startDev({ env: devEnv(process.env), port });
  } catch (e) {
    const code = (e as { code?: unknown } | null)?.code;
    process.stderr.write(`dev door: cannot listen on ${DEV_HOST}:${port}${typeof code === 'string' && /^[A-Z_]{1,32}$/.test(code) ? ` (${code})` : ''}\n`);
    return 1;
  }
  process.stdout.write(`dev door on ${door.url} (in-memory ledger; Ctrl-C stops it)\n`);
  await fetch(`${door.url}/v1/health`).then((r) => r.arrayBuffer(), () => undefined);   // its log line says ok, no_key or closed
  await new Promise<void>((resolve) => { process.once('SIGINT', resolve); process.once('SIGTERM', resolve); });
  await door.close();
  return 0;
}
