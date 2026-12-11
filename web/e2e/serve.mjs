// Static server for the e2e checks: serves dist-site with exactly the rules in its _headers file (Cloudflare Pages format) and nothing else.
//   node e2e/serve.mjs [distDir] [port=4983]        binds 127.0.0.1 only
// Rules: a `*` matches any characters (one per rule), `:name` matches one path segment. Every matching rule applies; a header named twice is joined with ", ".
// No CSP is sent: the CSP waits for the hosting slice (design note S2-wiring-design sec 4).
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

export const DEFAULT_PORT = 4983;
const here = dirname(fileURLToPath(import.meta.url));

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.md': 'text/markdown; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.gz': 'application/gzip',
  '.wasm': 'application/octet-stream', // on purpose: only the _headers rule may make it application/wasm
};

/** Parse _headers text into [{ pattern, headers: [[name, value]] }]. */
export function parseHeaders(text) {
  const rules = [];
  for (const raw of text.split(/\r?\n/)) {
    if (!raw.trim() || raw.trim().startsWith('#')) continue;
    if (/^\s/.test(raw)) {
      const i = raw.indexOf(':');
      if (i < 0 || !rules.length) throw new Error(`bad _headers line: ${raw}`);
      rules[rules.length - 1].headers.push([raw.slice(0, i).trim(), raw.slice(i + 1).trim()]);
    } else {
      rules.push({ pattern: raw.trim(), headers: [] });
    }
  }
  return rules;
}

function patternToRegExp(pattern) {
  const body = pattern
    .split(/(\*|:[A-Za-z_]+)/)
    .map((part) => (part === '*' ? '.*' : part.startsWith(':') ? '[^/]+' : part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')))
    .join('');
  return new RegExp(`^${body}$`);
}

/** The headers `_headers` puts on a path, as a lowercase-name object. Content-Type is only here when a rule sets it. */
export function headersFor(rules, path) {
  const out = {};
  for (const r of rules) {
    if (!patternToRegExp(r.pattern).test(path)) continue;
    for (const [k, v] of r.headers) {
      const name = k.toLowerCase();
      out[name] = out[name] ? `${out[name]}, ${v}` : v;
    }
  }
  return out;
}

/** Start the server. Resolves to { server, port, close }. */
export async function startServer({ dist, port = DEFAULT_PORT, headersFile } = {}) {
  const root = resolve(dist);
  const file = headersFile ?? (existsSync(join(root, '_headers')) ? join(root, '_headers') : resolve(here, '..', 'public', '_headers'));
  const rules = parseHeaders(readFileSync(file, 'utf8'));
  const server = createServer(async (req, res) => {
    try {
      const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      const target = join(root, normalize(path.endsWith('/') ? `${path}index.html` : path));
      if (target !== root && !target.startsWith(root + sep)) throw new Error('outside');
      if (!(await stat(target)).isFile()) throw new Error('not a file');
      const body = await readFile(target);
      const h = { 'content-type': MIME[extname(target)] ?? 'application/octet-stream', 'content-length': body.length };
      Object.assign(h, headersFor(rules, path));
      res.writeHead(200, h);
      res.end(req.method === 'HEAD' ? undefined : body);
    } catch (e) {
      const bad = e instanceof URIError || e instanceof TypeError;
      res.writeHead(bad ? 400 : 404, { 'content-type': 'text/plain; charset=utf-8' });
      res.end(bad ? 'bad request' : 'not found');
    }
  });
  await new Promise((ok, fail) => {
    server.once('error', fail);
    server.listen(port, '127.0.0.1', ok);
  });
  return { server, port: server.address().port, close: () => new Promise((ok) => { server.close(ok); server.closeAllConnections(); }) };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dist = process.argv[2] ? resolve(process.argv[2]) : resolve(here, '..', 'dist-site');
  const s = await startServer({ dist, port: Number(process.argv[3] || DEFAULT_PORT) });
  console.log(`e2e server http://127.0.0.1:${s.port} dist=${dist} pid=${process.pid}`);
}
