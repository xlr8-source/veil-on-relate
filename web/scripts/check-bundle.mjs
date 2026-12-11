// Bundle gate for the hosted build (design note S2-wiring-design sec 5). Run after `npm run build:site`; `npm run build:public` runs it on dist-public,
// and `npm run build:hosted` (`make web-hosted URL=...`) runs it with --hosted on the site built with the AI door's URL.
//   node scripts/check-bundle.mjs [--dist <dir>] [--src <dir>] [--require-wasm] [--hosted] [--pages] [--no-compression]
// Checks, all of which must pass (exit 1 otherwise):
//   1. Landing: no file reachable from index.html (script, modulepreload, static import) names a .wasm or the worker chunk.
//   2. App entry: the worker chunk is never reached by a static import, a script tag, a preload hint or a direct `new Worker`.
//      It may only be reached through a dynamic import (which is not an edge of the static graph).
//   3. At most one .wasm (exactly one with --require-wasm, for after W2 lands). The .wasm is at most 7.5 MB raw. With --require-wasm it must also
//      be reachable: a worker chunk names it and a client chunk outside both entries' static graph names that worker (R1 W3 fix1).
//   4. Every file in the dist is at most 25 MiB. Every top-level file in dist/assets is content-hashed (the immutable cache rule needs it).
//   5. Source scan: `.free(` outside src/core/relate only in relate/tabEngine.ts (tier 2, AI-BRAIN design 3.4); only the Explore and company (dossier) routes and the Insights page entry (pages/insights/index.ts, D-42) may start the runtime. Landing never imports src/core/relate;
//      Built on Relate and every other Insights file never start it; graph code (src/graph) never imports the runtime starter (R1 W3) and never starts it
//      (no shouldAutoStart, no useRelateAutoStart hook, no .start call, R1 W3 fix1). Nothing outside src/core/relate spawns a worker or names the wasm package.
//      Other pages and graph code cannot import Insights. Within Insights, files cannot import the page entry. Only Explore may import runDemoExample.
//   6. Brand (STEP4-BRAND, D-59): every build, the public one included, ships exactly five files from web/brand-neo4j/: the Relate lockup
//      (relate-lockup-light.svg) and two poses of Archie (archie-relate-laptop.webp, archie-mascot.png), unmodified, and beside them the Apache-2.0 text
//      (LICENSE-relate-web-Apache-2.0.txt) and the notice (NOTICE.md), at brand-neo4j/ at the top of the dist. The gate checks them by name and
//      bytes: the three official files against their recorded sha256 (ALLOWED_BRAND_FILES), the two notice files against the copies in
//      web/brand-neo4j/ (DIST_BRAND_NAMES). A dist that holds any official file must also hold the other official files and both notice files: a missing one fails.
//      It fails any other file in a brand-neo4j folder (SOURCES.json, another image such as the kit's faceless arch or sparkle flair, the Neo4j logo, a nested copy, a changed byte), any copy of a brand file elsewhere (by name, bytes, base64 or path data: the lockup is a file, never code), any other Archie
//      image elsewhere by its path (the kit's arch or flair under a Vite-hashed name), the
//      standalone Neo4j logo (its file name, bytes, base64 or path data) and the retired pixel logomark. Code may name the official files, the
//      folder, Archie and the trademark line. Any symlink in the dist fails.
//   7. STEP3 S4 (design STEP3-BUILD sec 3): a build without VITE_AGENT_URL holds none of the door path. No file names the door turn URL,
//      and none holds door Worker code (a marker read from web/worker/src/index.ts, so it cannot drift). AI-KEY-954 (owner #954, #955):
//      the visitor's own key calls Anthropic from the tab, from one lazy chunk only (assets/byok-<hash>.js, src/backend/byok.ts). The
//      Anthropic API host and x-api-key (both in any case) sit in that chunk and in no other file; at most one such chunk, never reached by
//      a static import, script tag or preload hint from any HTML page, and it shows the tool rule compiled off (DEV_SERVER:!1). No file
//      shows the tool rule compiled on.
//   8. STEP3 S5-GATE (S4 review SHOULD-2), with --hosted and instead of 7: the hosted build, VITE_AGENT_URL set. The door turn URL is in
//      the hosted chunk (assets/hosted-<hash>.js, which must exist) and in no other file. No file holds the Anthropic API host or
//      x-api-key (both in any case) or door Worker code. The tool rule of src/agent/policy.ts shows compiled off in the hosted chunk
//      (DEV_SERVER:!1) and on nowhere, and no file holds the page tools flag compiled in with a value. S5-GATE-FIX (review S-1): the
//      same rule shows a production build in the hosted chunk (DEV:!1) and no file shows a development build (DEV:!0), which would ship
//      this checkout's absolute source paths. Checks 1 to 6 run as without it.
// Prints raw, gzip and brotli totals. Starting after first paint, never with Save-Data or low memory, is W3's job, not this script's.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { dirname, join, relative, resolve, sep, basename, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync, brotliCompressSync, constants as zc } from 'node:zlib';

export const MAX_FILE_BYTES = 25 * 1024 * 1024;
export const MAX_WASM_BYTES = 7_500_000;

const here = dirname(fileURLToPath(import.meta.url));

/** Texts a build without VITE_AGENT_URL never holds: a build with no door URL has no turn to send. */
export const NO_AGENT_TEXTS = [
  { what: 'the door turn URL', text: '/v1/agent/turn' },
];
/** AI-KEY-954: texts a build without VITE_AGENT_URL holds in its byok chunk only (in any case): the one place the tab calls Anthropic with the visitor's key. */
export const BYOK_ONLY = [
  { what: 'the Anthropic API host', text: 'api.anthropic.com' },
  { what: 'the x-api-key header', text: 'x-api-key' },
];
/** PAGES-1095: texts the Pages build (no key slot) holds in no file at all, in any case: the Anthropic host and the key header (not key-add: that string may sit in a bundle). */
export const PAGES_BANNED = BYOK_ONLY;
/** AI-KEY-954: the one chunk of a build without VITE_AGENT_URL that may call Anthropic (src/backend/byok.ts, loaded by a dynamic import). */
const BYOK_CHUNK = /^assets\/byok-[A-Za-z0-9_-]{8}\.js$/;
const WORKER_INDEX = resolve(here, '..', 'worker', 'src', 'index.ts');

/**
 * The door Worker's marker: the methods its CORS preflight allows, a string literal no site file has. Read from the Worker's own source
 * (web/worker/src/index.ts), so the gate follows the Worker; a Worker without it throws, so the gate never quietly checks nothing.
 */
export function workerMarker(indexPath = WORKER_INDEX) {
  const m = /'access-control-allow-methods':\s*'([^']{10,})'/.exec(readFileSync(indexPath, 'utf8'));
  if (!m) throw new Error(`the door Worker marker (its access-control-allow-methods value) is not in ${indexPath}`);
  return m[1];
}

/** The door turn URL: the one request a hosted page sends the door besides health (src/agent/client.ts). */
const TURN_URL = '/v1/agent/turn';
/** STEP3 S5-GATE: the one chunk of a hosted build that may hold the turn URL (src/backend/hosted.ts, which main.tsx loads by a dynamic import). */
const HOSTED_CHUNK = /^assets\/hosted-[A-Za-z0-9_-]{8}\.js$/;
/** Texts no hosted build holds, in any case: the page never calls Anthropic, and never holds a key header. The Worker marker joins them. */
export const HOSTED_BANNED = [
  { what: 'the Anthropic API host', text: 'api.anthropic.com' },
  { what: 'the x-api-key header', text: 'x-api-key' },
];
/** The tool rule as `vite build` compiles it, pageToolsAllowed({DEV_SERVER:<boolean>,...}): esbuild writes false as !1 and true as !0. */
const TOOL_RULE = /\bDEV_SERVER\s*:\s*(!0|!1|true|false)(?![\w$])/g;
/** The page tools flag compiled in with a value, as a build that took VITE_AGENT_PAGE_TOOLS writes it: anything but void 0 or undefined. */
const PAGE_TOOLS_FLAG = /\bVITE_AGENT_PAGE_TOOLS\s*:\s*(?!void 0(?![\w$])|undefined(?![\w$]))[^\s,}]/;
/**
 * S5-GATE-FIX (review S-1): Vite's DEV in the same compiled rule, {DEV_SERVER:!1,DEV:<boolean>,...}: !1 in a production build, !0 in a
 * NODE_ENV=development one. `\bDEV\s*:` never matches DEV_SERVER: (the colon must follow DEV), nor the rule's body (e.DEV===!0).
 */
const DEV_FLAG = /\bDEV\s*:\s*(!0|!1|true|false)(?![\w$])/g;

/** Plain files under dir, depth first. Symlinks are never followed; `links` (if given) collects them so the brand half can fail on them. */
function walk(dir, links) {
  const out = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isSymbolicLink()) links?.push(p);
    else if (e.isDirectory()) out.push(...walk(p, links));
    else if (e.isFile()) out.push(p);
  }
  return out;
}

/** Targets of the HTML tags that load code: module scripts and modulepreload links. Other hints (preload, prefetch) are caught by the name check. */
function htmlEdges(html) {
  const refs = [];
  for (const m of html.matchAll(/<script\b[^>]*?\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi)) refs.push(m[1]);
  for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
    if (/\brel\s*=\s*["'][^"']*\b(modulepreload|preload|prefetch)\b/i.test(m[0])) {
      const h = m[0].match(/\bhref\s*=\s*["']([^"']+)["']/i);
      if (h) refs.push(h[1]);
    }
  }
  return refs;
}

/** Static import and re-export specifiers of a built JS file. `import("x")` (dynamic) does not match. */
function jsStaticEdges(js) {
  const refs = [];
  for (const m of js.matchAll(/\b(?:import|export)\s*(?:[^'"`;()]*?\bfrom\s*)?["']([^"']+)["']/g)) refs.push(m[1]);
  return refs;
}

function resolveRef(fromFile, spec, distDir) {
  if (!spec.startsWith('.') && !spec.startsWith('/')) return null;
  const clean = spec.split(/[?#]/)[0];
  const abs = clean.startsWith('/') ? join(distDir, clean) : resolve(dirname(fromFile), clean);
  return existsSync(abs) && statSync(abs).isFile() ? abs : null;
}

/** All files reachable from one html entry through script, modulepreload and static imports. */
function staticGraph(entryHtml, distDir) {
  const seen = new Set();
  const edges = []; // [from, to]
  const stack = [entryHtml];
  while (stack.length) {
    const f = stack.pop();
    if (seen.has(f)) continue;
    seen.add(f);
    const ext = extname(f);
    let specs = [];
    if (ext === '.html') specs = htmlEdges(readFileSync(f, 'utf8'));
    else if (ext === '.js' || ext === '.mjs') specs = jsStaticEdges(readFileSync(f, 'utf8'));
    for (const s of specs) {
      const t = resolveRef(f, s, distDir);
      if (!t) continue;
      edges.push([f, t]);
      if (['.js', '.mjs', '.html'].includes(extname(t))) stack.push(t);
    }
  }
  return { files: [...seen], edges };
}

// Plain `new Worker(new URL("x.js", import.meta.url))` and the nested form Vite 7 emits:
// `new Worker(new URL(""+new URL("x-HASH.js",import.meta.url).href,import.meta.url),{type:"module"})`.
const WORKER_CTOR = /new\s+Worker\(\s*new\s+URL\(\s*(?:""\s*\+\s*new\s+URL\(\s*)?["'`]([^"'`]+)["'`]/g;

/** Basenames of worker chunks: any js named like a worker, plus any js file a `new Worker(new URL("..."))` names. */
function workerChunks(jsFiles) {
  const names = new Set();
  for (const f of jsFiles) {
    if (/worker/i.test(basename(f))) names.add(basename(f));
    for (const m of readFileSync(f, 'utf8').matchAll(WORKER_CTOR)) names.add(basename(m[1].split(/[?#]/)[0]));
  }
  return names;
}

const HASHED = /-[A-Za-z0-9_-]{8}\.[A-Za-z0-9.]+$/;

const rel = (distDir, f) => relative(distDir, f).split(sep).join('/');

/**
 * The AI path half of the gate: check 7, or check 8 with `hosted`. Returns { errors, hosted }: `hosted` is null without the option, else
 * the hosted chunk found (or null) and how often the tool rule shows compiled off in it. Symlinks are not followed (the brand half fails them).
 */
export function agentPath(distDir, { hosted = false, pages = false, workerIndex } = {}) {
  const errors = [];
  let marker = null;
  try {
    marker = workerMarker(workerIndex);
  } catch (e) {
    errors.push(String(e.message));
  }
  const files = walk(distDir);
  if (!hosted) {
    const forbidden = [...NO_AGENT_TEXTS, ...(marker ? [{ what: 'door Worker code', text: marker }] : [])];
    const byok = files.map((f) => rel(distDir, f)).filter((r) => BYOK_CHUNK.test(r));
    if (byok.length > 1) errors.push(`more than one byok chunk (${byok.join(', ')}): a build without VITE_AGENT_URL has one at most`);
    // every HTML page of the build is an entry (landing, app, bench, any added later), so none may load the byok chunk up front
    const reached = new Set(files.filter((f) => extname(f) === '.html')
      .flatMap((h) => staticGraph(h, distDir).files.map((f) => rel(distDir, f))));
    let toolRuleOff = 0;
    let toolRuleOn = 0;
    for (const f of files) {
      const r = rel(distDir, f);
      const buf = readFileSync(f);
      const text = buf.toString('latin1');
      const inByok = byok.includes(r);
      for (const t of forbidden) {
        if (buf.includes(t.text)) errors.push(`${r} holds ${t.what} ("${t.text}"): a build without VITE_AGENT_URL must hold none of the AI path`);
      }
      if (!inByok) {
        for (const t of BYOK_ONLY) if (text.toLowerCase().includes(t.text)) errors.push(`${r} holds ${t.what} ("${t.text}", in any case): a build without VITE_AGENT_URL holds it in the byok chunk only`);
      }
      for (const m of text.matchAll(TOOL_RULE)) {
        if (m[1] === '!1' || m[1] === 'false') toolRuleOff += inByok ? 1 : 0;
        else { toolRuleOn++; errors.push(`${r} holds the tool rule compiled on ("${m[0]}"): the AI could use the page's own query code, and no build may allow that`); }
      }
    }
    if (pages) {
      if (byok.length > 0) errors.push(`pages: a byok chunk (${byok.join(', ')}): the Pages build has no key slot`);
      for (const f of files) {
        const lower = readFileSync(f).toString('latin1').toLowerCase();
        for (const t of PAGES_BANNED) if (lower.includes(t.text)) errors.push(`${rel(distDir, f)} holds ${t.what} ("${t.text}", in any case): the Pages build holds none of the key slot`);
      }
    }
    for (const r of byok) if (reached.has(r)) errors.push(`${r} is reached by a static import, script tag or preload hint from an HTML page: the byok chunk loads by a dynamic import only`);
    if (byok.length === 1 && toolRuleOff === 0 && toolRuleOn === 0) errors.push(`${byok[0]} does not show the tool rule compiled off (DEV_SERVER:!1, src/agent/policy.ts), so the gate cannot prove page tools are off`);
    return { errors, hosted: null };
  }
  const chunks = files.map((f) => rel(distDir, f)).filter((r) => HOSTED_CHUNK.test(r));
  if (chunks.length === 0) errors.push('hosted: no hosted chunk (assets/hosted-<hash>.js), so this build has no door URL; build it with make web-hosted URL=<the door Worker URL>');
  if (chunks.length > 1) errors.push(`hosted: more than one hosted chunk (${chunks.join(', ')})`);
  let toolRuleOff = 0;
  let productionShown = 0;
  for (const f of files) {
    const r = rel(distDir, f);
    const buf = readFileSync(f);
    const text = buf.toString('latin1');
    const lower = text.toLowerCase();
    const inChunk = chunks.includes(r);
    if (!inChunk && buf.includes(TURN_URL)) errors.push(`${r} holds the door turn URL ("${TURN_URL}"): a hosted build holds it in the hosted chunk only`);
    if (inChunk && !buf.includes(TURN_URL)) errors.push(`hosted: ${r} does not hold the door turn URL ("${TURN_URL}"), so it is not the hosted chunk this gate knows`);
    for (const t of HOSTED_BANNED) if (lower.includes(t.text)) errors.push(`${r} holds ${t.what} ("${t.text}", in any case): a hosted build never does`);
    if (marker && buf.includes(marker)) errors.push(`${r} holds door Worker code ("${marker}"): a hosted build never does`);
    for (const m of text.matchAll(TOOL_RULE)) {
      if (m[1] === '!1' || m[1] === 'false') toolRuleOff += inChunk ? 1 : 0;
      else errors.push(`${r} holds the tool rule compiled on ("${m[0]}"): the AI could use the page's own query code, and no build may allow that`);
    }
    if (PAGE_TOOLS_FLAG.test(text)) errors.push(`${r} holds the page tools flag compiled in (VITE_AGENT_PAGE_TOOLS with a value): vite build must never take it`);
    for (const m of text.matchAll(DEV_FLAG)) {
      if (m[1] === '!1' || m[1] === 'false') productionShown += inChunk ? 1 : 0;
      else errors.push(`${r} holds a development build ("${m[0]}"): a hosted build is a production build only (a development build ships this checkout's absolute source paths)`);
    }
  }
  if (chunks.length === 1 && toolRuleOff === 0) errors.push(`hosted: ${chunks[0]} does not show the tool rule compiled off (DEV_SERVER:!1, src/agent/policy.ts), so the gate cannot prove page tools are off`);
  if (chunks.length === 1 && productionShown === 0) errors.push(`hosted: ${chunks[0]} does not show a production build (DEV:!1 in the tool rule, src/agent/policy.ts), so the gate cannot prove it is not a development build`);
  return { errors, hosted: { chunk: chunks.length === 1 ? chunks[0] : null, toolRuleOff } };
}

/** Dist half of the gate. Returns { errors, totals, wasm, hosted } (hosted: what check 8 saw, or null without opts.hosted). */
export function analyzeDist(distDir, opts = {}) {
  const maxFile = opts.maxFileBytes ?? MAX_FILE_BYTES;
  const maxWasm = opts.maxWasmBytes ?? MAX_WASM_BYTES;
  const errors = [];
  const all = walk(distDir);
  const jsFiles = all.filter((f) => ['.js', '.mjs'].includes(extname(f)));
  const wasmFiles = all.filter((f) => extname(f) === '.wasm');
  const workers = workerChunks(jsFiles);
  const wasmNames = new Set(wasmFiles.map((f) => basename(f)));

  // The _headers rule marks /assets/:file immutable, which is only safe for content-hashed names (Vite: name-8chars.ext).
  for (const f of all) {
    const r = rel(distDir, f);
    if (/^assets\/[^/]+$/.test(r) && !HASHED.test(basename(f))) errors.push(`${r} is a top-level file in assets without a content hash (the immutable cache rule assumes hashed names)`);
  }

  // 7 (or 8 with opts.hosted): the AI path.
  const ai = agentPath(distDir, { hosted: opts.hosted === true, pages: opts.pages === true, workerIndex: opts.workerIndex });
  errors.push(...ai.errors);

  // 3 and 4: counts and sizes.
  if (wasmFiles.length > 1) errors.push(`more than one .wasm in the build (${wasmFiles.length}): ${wasmFiles.map((f) => rel(distDir, f)).join(', ')}`);
  if (opts.requireWasm && wasmFiles.length !== 1) errors.push(`expected exactly one .wasm in the build, found ${wasmFiles.length}`);
  for (const f of wasmFiles) {
    const n = statSync(f).size;
    if (n > maxWasm) errors.push(`${rel(distDir, f)} is ${n} bytes raw, over the ${maxWasm} byte wasm cap`);
  }
  let raw = 0;
  for (const f of all) {
    const size = statSync(f).size;
    if (size > maxFile) errors.push(`${rel(distDir, f)} is ${size} bytes, over the ${maxFile} byte per-file cap`);
    raw += size;
  }

  // 1 and 2: the static graphs of the two entries.
  const staticFiles = new Set();
  const entries = [
    ['landing', join(distDir, 'index.html')],
    ['app', join(distDir, 'app', 'index.html')],
  ];
  for (const [label, html] of entries) {
    if (!existsSync(html)) {
      errors.push(`${label} entry ${rel(distDir, html)} is missing from the build`);
      continue;
    }
    const g = staticGraph(html, distDir);
    for (const [from, to] of g.edges) {
      if (workers.has(basename(to))) errors.push(`${label}: ${rel(distDir, from)} loads the worker chunk ${basename(to)} statically (only a dynamic import is allowed)`);
      if (extname(to) === '.wasm') errors.push(`${label}: ${rel(distDir, from)} loads ${basename(to)} statically`);
    }
    for (const f of g.files) {
      staticFiles.add(f);
      const text = readFileSync(f, 'utf8');
      for (const w of workers) {
        if (text.includes(w)) errors.push(`${label}: ${rel(distDir, f)} names the worker chunk ${w} (not through a dynamic import)`);
      }
      if (label === 'landing') {
        for (const w of wasmNames) if (text.includes(w)) errors.push(`landing: ${rel(distDir, f)} names the wasm ${w}`);
        if (/\.wasm\b/.test(text)) errors.push(`landing: ${rel(distDir, f)} mentions a .wasm file`);
      }
    }
  }
  // 3 with --require-wasm (R1 W3 fix1, review SHOULD-1): the one wasm must be reachable. A worker chunk names it, and a client chunk names that
  // worker: a JS file that is not a worker chunk and is outside the static graph of both entries (rule 2 keeps that graph clean). Without
  // this, an orphan wasm (Rollup dropped the unused client, Vite still emitted the worker and its wasm) would pass.
  if (opts.requireWasm && wasmFiles.length === 1) {
    const wasm = basename(wasmFiles[0]);
    const carriers = jsFiles.filter((f) => workers.has(basename(f)) && readFileSync(f, 'utf8').includes(wasm));
    const clients = jsFiles.filter((f) => !workers.has(basename(f)) && !staticFiles.has(f));
    const reached = carriers.some((w) => clients.some((c) => readFileSync(c, 'utf8').includes(basename(w))));
    if (carriers.length === 0) errors.push(`the wasm ${wasm} is not reachable: no worker chunk names it`);
    else if (!reached) errors.push(`the wasm ${wasm} is not reachable: no client chunk (outside the entries' static graph) names the worker chunk ${carriers.map((f) => basename(f)).join(', ')}`);
  }
  const totals = { files: all.length, raw, gz: null, br: null };
  // Compression estimates describe passing builds. Failed builds still run every validation above.
  if (errors.length === 0 && opts.measureCompression !== false) {
    totals.gz = 0;
    totals.br = 0;
    for (const f of all) {
      const buf = readFileSync(f);
      totals.gz += gzipSync(buf, { level: 9 }).length;
      totals.br += brotliCompressSync(buf, { params: { [zc.BROTLI_PARAM_QUALITY]: 11, [zc.BROTLI_PARAM_SIZE_HINT]: buf.length } }).length;
    }
  }
  return { errors: [...new Set(errors)], totals, wasm: wasmFiles.map((f) => ({ file: rel(distDir, f), bytes: statSync(f).size })), hosted: ai.hosted };
}

// ---- brand half (STEP4-BRAND) ----
const WEB_ROOT = resolve(here, '..');
/**
 * The brand folder, and the one mark outside it: the standalone Neo4j logo. Owner #995: it ships unmodified on Home, as the one file
 * assets/neo4j-logo-<Vite hash>.svg with exactly these bytes (analyzeBrand). Any other copy of it, or name for it, still fails.
 */
export const BRAND_DIR = join(WEB_ROOT, 'brand-neo4j');
const NEO4J_LOGO = join(WEB_ROOT, 'src', 'pages', 'landing', 'logos', 'neo4j-logo.svg');
export const EXTRA_MARKS = [NEO4J_LOGO];
const NEO4J_LOGO_SHA = '47ef2925035bfc097a4f429830a0a8836591d9afcc7f1095457386dd28184885';
const NEO4J_LOGO_ASSET = /^assets\/neo4j-logo-[\w-]{8}\.svg$/;

/** The three official files that may ship (D-59: the lockup and two Archie poses), by name and the sha256 of their recorded originals (web/brand-neo4j/SOURCES.json). */
export const ALLOWED_BRAND_FILES = {
  'archie-mascot.png': '573e3b47d31946b36580c65ee2ca4a86c181a821d45b04a9cd335752524f0db3',
  'archie-relate-laptop.webp': '09cd8fe786c918e20f4aab10f53442f1d1c0bbc74bdc6b0d4f29f5e73362f8a4',
  'relate-lockup-light.svg': '7b8704fdb33790c6f0230186e14a77c8504832df4da5aac8b68e94550684074c',
};

/**
 * D-59 follow-up: Apache-2.0 asks for its text and the notice wherever the files travel, so a dist that ships the official files carries these two
 * beside them, byte for byte as web/brand-neo4j/ holds them. SOURCES.json is not shipped.
 */
export const NOTICE_FILES = ['LICENSE-relate-web-Apache-2.0.txt', 'NOTICE.md'];

/** Every name a dist or the public tree may hold in brand-neo4j/ (the three official files and the two notice files; publish-check.mjs reads this list too). */
export const DIST_BRAND_NAMES = [...Object.keys(ALLOWED_BRAND_FILES), ...NOTICE_FILES];
/** The names as an error line writes them. */
export const DIST_NAMES = [...DIST_BRAND_NAMES].sort().join(', ');

/**
 * Strings no build may hold. `what` ends the error line; `path` also tests the file's path in the dist (`'only'`: the path and not the content).
 * The words Archie, the lockup and the trademark line are not here any more (D-59): the code that ships the official files names them.
 * The last one keeps the kit's other Archie art (the faceless arch, the sparkle flair) out under any name: an image whose file name starts a
 * word with archie ("hierarchies" is not one) and is neither official pose. Not seen: inline art (the same files as a data URI or inline SVG in a
 * chunk) stays unseen unless its bytes become a reference mark (a copy of the kit file in web/brand-neo4j/), because a path is all this reads.
 */
export const BRAND_SIGNATURES = [
  { re: /Logo_FullColor|neo4j-logo(?!-[\w-]{8}\.svg)/, what: 'the Neo4j logo (its file name)', path: true },
  { re: /logomark|M3 0h6v1h-6zM2 1h8v1h-8z/i, what: 'the retired Relate pixel logomark', path: true },
  { re: /(?<![a-z])archie(?!-relate-laptop\.webp$|-mascot\.png$)[^/]*\.(png|webp|svg|jpe?g|gif|avif)$/i, what: 'an Archie image that is not one of the two poses', path: 'only' },
];

/** Notice names any folder may have: found by their bytes and their folder, never by name. */
const GENERIC_STEM = /^(NOTICE|SOURCES|README|LICENSE)$/i;

/**
 * What the gate looks for, per mark file: its label, its name stem (Vite keeps it: name-HASH.ext), its sha256, a 64-character window
 * from the middle of its base64 (the same in any base64 copy of the whole file, so a data URI shows it), and the first 20 characters of
 * each path of an SVG. Every file of the brand folder counts, so a file added there later is covered without a change here. `allowed` marks
 * the official files that may ship (ALLOWED_BRAND_FILES): code may name them, but a copy elsewhere still fails.
 */
export function loadMarks({ brandDir = BRAND_DIR, extra = EXTRA_MARKS } = {}) {
  const found = [
    ...(existsSync(brandDir) ? walk(brandDir).map((f) => [f, `web/brand-neo4j/${rel(brandDir, f)}`]) : []),
    ...extra.filter((f) => existsSync(f)).map((f) => [f, rel(dirname(WEB_ROOT), f)]),
  ];
  return found.map(([file, label]) => {
    const bytes = readFileSync(file);
    const name = basename(file);
    const stem = name.replace(/\.[^.]*$/, '');
    const b64 = bytes.toString('base64');
    const at = Math.floor(b64.length / 8) * 4;
    const paths = extname(name) === '.svg' ? [...bytes.toString('utf8').matchAll(/\sd="([^"]{20,})"/g)].map((m) => m[1].slice(0, 20)) : [];
    return {
      file, label, name,
      stem: GENERIC_STEM.test(stem) ? null : stem,
      allowed: (file.startsWith(brandDir) && Object.hasOwn(ALLOWED_BRAND_FILES, name)) || file === NEO4J_LOGO,
      sha256: createHash('sha256').update(bytes).digest('hex'),
      b64: b64.length >= 128 ? b64.slice(at, at + 64) : null,
      paths: [...new Set(paths)],
    };
  });
}

const TEXT_EXT = new Set(['.js', '.mjs', '.css', '.html', '.svg', '.json', '.txt', '.md', '.map', '.xml', '.webmanifest']);
/** `%2C` back to `,`: an SVG data URI (Vite's, or encodeURIComponent) hides path data behind percent escapes. */
const pctDecode = (s) => s.replace(/%([0-9A-Fa-f]{2})/g, (_, x) => String.fromCharCode(parseInt(x, 16)));
const IN_BRAND_FOLDER = /(^|\/)brand-neo4j\//;

/** The sha256 a file of brand-neo4j/ must have in a dist: the recorded one for an official file, the folder's own copy for a notice file, else none. */
export function expectedSha(name, brandDir) {
  if (Object.hasOwn(ALLOWED_BRAND_FILES, name)) return ALLOWED_BRAND_FILES[name];
  const copy = join(brandDir, name);
  if (NOTICE_FILES.includes(name) && existsSync(copy)) return createHash('sha256').update(readFileSync(copy)).digest('hex');
  return null;
}

/**
 * The names (of `names`) missing from a set of paths: when `folder` (`brand-neo4j` of a dist, `web/brand-neo4j` of the public tree) holds any of the
 * three official files, every one of `names` must be beside it. With none of them there is nothing to attribute or to ship together: the answer is empty.
 * Called with the notice files (a Relate file carries the Apache-2.0 text and the notice) and with the official files (they ship together, so a pose
 * gone from a dist is an image that 404s).
 */
export function missingBeside(present, folder, names) {
  if (!Object.keys(ALLOWED_BRAND_FILES).some((n) => present.has(`${folder}/${n}`))) return [];
  return names.filter((n) => !present.has(`${folder}/${n}`));
}
/** The names of the official files as the missing-file error writes them, sorted. */
export const OFFICIAL_NAMES = Object.keys(ALLOWED_BRAND_FILES).sort().join(', ');

/** Brand half of the gate: one error line per finding, `brand: <path in the dist> <what>`. `brandDir` holds the notice files a dist is compared with. */
export function analyzeBrand(distDir, marks = loadMarks(), brandDir = BRAND_DIR) {
  const errors = [];
  const links = [];
  const files = walk(distDir, links);
  let logo = false; // the one Neo4j logo file
  for (const l of links) errors.push(`brand: ${rel(distDir, l)} is a symlink (Vite never writes one; the gate reads plain files only)`);
  for (const f of files) {
    const r = rel(distDir, f);
    const sigs = BRAND_SIGNATURES;
    const buf = readFileSync(f);
    const sha = createHash('sha256').update(buf).digest('hex');
    if (!logo && sha === NEO4J_LOGO_SHA && NEO4J_LOGO_ASSET.test(r)) {
      logo = true;
      continue;
    }
    if (IN_BRAND_FOLDER.test(r)) {
      // D-59: only brand-neo4j/<name> at the top, one of the allowed files, with its bytes
      const name = r.slice('brand-neo4j/'.length);
      if (!(r.startsWith('brand-neo4j/') && expectedSha(name, brandDir) === sha)) {
        errors.push(`brand: ${r} is a file from web/brand-neo4j/ that is not one of the files allowed there (${DIST_NAMES}, unmodified)`);
      }
      continue;
    }
    const same = marks.filter((m) => m.sha256 === sha);
    if (same.length) {
      for (const m of same) errors.push(`brand: ${r} has the bytes of ${m.label}`);
      continue;
    }
    for (const m of marks) if (m.stem && basename(r).includes(m.stem)) errors.push(`brand: ${r} is named like ${m.label}`);
    for (const s of sigs) if (s.path && s.re.test(r)) errors.push(`brand: ${r} is named like ${s.what}`);
    const raw = buf.toString('latin1');
    const text = TEXT_EXT.has(extname(f)) && raw.includes('%') ? `${raw}\n${pctDecode(raw)}` : raw;
    for (const s of sigs) if (s.path !== 'only' && s.re.test(text)) errors.push(`brand: ${r} holds ${s.what}`);
    for (const m of marks) {
      if (m.stem && !m.allowed && text.includes(m.stem)) errors.push(`brand: ${r} holds the name of ${m.label}`);
      if (m.b64 && raw.includes(m.b64)) errors.push(`brand: ${r} holds ${m.label} as base64`);
      if (m.paths.some((p) => text.includes(p))) errors.push(`brand: ${r} holds the path data of ${m.label}`);
    }
  }
  // D-59 follow-up: a dist that ships a Relate file carries the Apache-2.0 text and the notice beside it
  const present = new Set(files.map((f) => rel(distDir, f)));
  for (const n of missingBeside(present, 'brand-neo4j', NOTICE_FILES)) errors.push(`brand: brand-neo4j/${n} is missing: a build that ships the Relate lockup or Archie carries the Apache-2.0 text and the notice beside them (the copy in web/brand-neo4j/)`);
  for (const n of missingBeside(present, 'brand-neo4j', Object.keys(ALLOWED_BRAND_FILES))) errors.push(`brand: brand-neo4j/${n} is missing: the official brand files ship together (${OFFICIAL_NAMES}), so a build that holds one holds all of them`);
  return [...new Set(errors)];
}

// ---- source scan ----
function srcFiles(srcDir) {
  return walk(srcDir).filter((f) => /\.(ts|tsx|js|jsx|mjs)$/.test(f) && !/\.test\.(ts|tsx|js|jsx|mjs)$/.test(f) && !/\.testutil\./.test(f));
}

/** Specifiers of import, export-from and dynamic import in a source file. */
function srcSpecs(text) {
  const specs = [];
  for (const m of text.matchAll(/\b(?:import|export)\s*(?:type\s+)?(?:[^'"`;()]*?\bfrom\s*)?["']([^"']+)["']/g)) specs.push(m[1]);
  for (const m of text.matchAll(/\bimport\s*\(\s*["']([^"']+)["']\s*\)/g)) specs.push(m[1]);
  return specs;
}

const STARTERS = new Set(['client', 'runtime', 'worker']);
const START_RE = /\b(?:shouldAutoStart|useRelateAutoStart)\b|\.start\s*\(/;

const FREE_CALL = /\.free\s*\(/;
const FREE_BRACKET = /\[\s*(['"])free\1\s*\]/;
const FREE_DESTRUCTURE = /\{(?:[^{}]*,\s*)?\s*free\s*(?=[:,}=])[^{}]*\}\s*=/;
const FREE_METHOD = /\.free\s*\.\s*(?:call|apply|bind)\b/;

/** Source half of the gate. Returns the list of errors. */
export function scanSource(srcDir) {
  const errors = [];
  const coreRelate = join(srcDir, 'core', 'relate') + sep;
  const pages = join(srcDir, 'pages');
  const insights = join(pages, 'insights');
  const insightsEntry = join(insights, 'index');
  const runExample = join(pages, 'explore', 'runExample');
  const area = (f, name) => f.startsWith(join(srcDir, 'pages', name) + sep);
  for (const f of srcFiles(srcDir)) {
    const text = readFileSync(f, 'utf8');
    const specs = srcSpecs(text);
    const where = relative(srcDir, f).split(sep).join('/');
    const inside = f.startsWith(coreRelate);
    const freeAccess = FREE_CALL.test(text) || FREE_BRACKET.test(text) || FREE_DESTRUCTURE.test(text) || FREE_METHOD.test(text);
    if (!inside && where !== 'relate/tabEngine.ts' && freeAccess) errors.push(`${where}: calls .free( or accesses free outside src/core/relate; tier 2 runs only through relate/tabEngine.ts cypher()`);
    if (!inside) {
      if (/\bnew\s+Worker\s*\(/.test(text)) errors.push(`${where}: spawns a worker outside src/core/relate`);
      if (specs.some((s) => s.startsWith('@relate/relate-wasm') || /\.wasm(\?|$)/.test(s)) || /new\s+URL\(\s*["'`][^"'`]*\.wasm/.test(text)) {
        errors.push(`${where}: imports the wasm package or a .wasm file outside src/core/relate`);
      }
    }
    const landing = area(f, 'landing');
    // R1 S6 (R1-DESIGN-1202 S6): Home runs the worked example live. Its run hook, pages/landing/useHomeRun.ts, and only it, reaches Relate through
    // src/core/relate/index.ts (no runtime module past it) and imports runDemoExample. It starts Relate only through useRelateAutoStart('landing'),
    // which keeps the Save-Data and memory rules; the page passes 'landing' only once the example is in view (landing-no-wasm: nothing at load).
    const homeRun = f === join(srcDir, 'pages', 'landing', 'useHomeRun.ts');
    const fromInsights = area(f, 'insights');
    const noStart = fromInsights || area(f, 'relate');
    // D-42 (Orbit): the Insights page entry, and only that file, starts Relate (useRelateAutoStart, .start) so the page runs live. It still reaches the runtime through core/relate/index.ts only (the
    // starter-import check below still applies to it); every other Insights file, Built on Relate, the landing and graph code stay forbidden.
    const mayStart = f === join(srcDir, 'pages', 'insights', 'index.ts');
    // R1 W3 (RELATE-DESIGN sec 5.3): graph code reads Relate through src/core/relate/index.ts only, never the runtime starter.
    const graph = f.startsWith(join(srcDir, 'graph') + sep);
    for (const spec of specs) {
      const relativeSpec = spec.startsWith('.');
      if (!relativeSpec && !spec.startsWith('/src/')) continue;
      const path = spec.split(/[?#]/)[0];
      const target = relativeSpec ? resolve(dirname(f), path) : join(srcDir, path.slice('/src/'.length));
      const modulePath = target.replace(/\.(?:[jt]sx?|[cm][jt]s)$/, '');
      if (modulePath === runExample && !area(f, 'explore') && !homeRun) {
        errors.push(`${where}: only Explore may import runDemoExample (${spec})`);
      }
      if (fromInsights) {
        if (target === insights || modulePath === insightsEntry) {
          errors.push(`${where}: Insights files must not import the Insights page entry (${spec})`);
        }
      } else if ((f.startsWith(pages + sep) || graph) && (target === insights || target.startsWith(insights + sep))) {
        errors.push(`${where}: pages and graph code outside Insights must not import pages/insights (${spec})`);
      }
      if ((!landing && !noStart && !graph) || !relativeSpec) continue;
      const intoRuntime = (target + sep).startsWith(coreRelate) || target === join(srcDir, 'core', 'relate');
      if (!intoRuntime) continue;
      const leaf = target.slice(coreRelate.length).split(sep)[0].replace(/\.[a-z]+$/, '');
      const viaIndex = modulePath === join(srcDir, 'core', 'relate') || modulePath === join(srcDir, 'core', 'relate', 'index');
      if (landing) { if (!(homeRun && viaIndex)) errors.push(`${where}: Landing must not import src/core/relate (${spec})`); }
      else if (STARTERS.has(leaf)) errors.push(`${where}: must not import the runtime starter ${spec} (only Explore and company may start it)`);
    }
    // R1 W3 fix1 (review MUST-1): the start hook useRelateAutoStart is a start too, and graph code may not start the runtime through the index either
    if (((noStart && !mayStart) || graph) && START_RE.test(text)) {
      errors.push(`${where}: ${graph ? 'graph code (src/graph) never auto-starts' : 'Built on Relate and every Insights file but the page entry (pages/insights/index.ts) never auto-start'} the runtime (no start hook, no .start call)`);
    }
  }
  return errors;
}

/** Whole gate. The brand half always runs; `marks` defaults to the real brand folder. `hosted`: check 8. */
export function checkBundle({ dist, src, marks, brandDir, ...opts }) {
  const m = marks ?? loadMarks();
  const b = analyzeBrand(dist, m, brandDir);
  const source = src ? scanSource(src).map((e) => `source: ${e}`) : [];
  const d = analyzeDist(dist, { ...opts, measureCompression: opts.measureCompression !== false && b.length + source.length === 0 });
  const errors = [...d.errors, ...b, ...source];
  return { ok: errors.length === 0, errors, totals: d.totals, wasm: d.wasm, brand: { marks: m.length, signatures: BRAND_SIGNATURES.length, found: b.length }, hosted: d.hosted };
}

const mb = (n) => `${(n / 1_000_000).toFixed(3)} MB`;

function main(argv) {
  const arg = (name, dflt) => {
    const i = argv.indexOf(name);
    return i >= 0 ? resolve(argv[i + 1]) : dflt;
  };
  const dist = arg('--dist', resolve(here, '..', 'dist-site'));
  const src = arg('--src', resolve(here, '..', 'src'));
  const hosted = argv.includes('--hosted');
  if (!existsSync(dist)) {
    console.error(`check-bundle: ${dist} not found. Run ${hosted ? 'make web-hosted URL=<the door Worker URL>' : 'npm run build:site'} first.`);
    return 1;
  }
  const r = checkBundle({ dist, src, requireWasm: argv.includes('--require-wasm'), hosted, pages: argv.includes('--pages'), measureCompression: !argv.includes('--no-compression') });
  const compressed = r.totals.gz === null ? '' : `, gzip ${mb(r.totals.gz)}, brotli q11 ${mb(r.totals.br)}`;
  console.log(`check-bundle: ${r.totals.files} files, raw ${mb(r.totals.raw)}${compressed}`);
  console.log(`check-bundle: wasm files ${r.wasm.length}${r.wasm.map((w) => ` (${w.file} ${w.bytes} bytes)`).join('')}`);
  console.log(`check-bundle: brand: ${r.brand.marks} mark files and ${r.brand.signatures} signatures, ${r.brand.found} found`);
  if (r.hosted) console.log(`check-bundle: hosted build: ${r.hosted.chunk ?? 'no single hosted chunk'}, tool rule compiled off ${r.hosted.toolRuleOff} time${r.hosted.toolRuleOff === 1 ? '' : 's'}`);
  for (const e of r.errors) console.error(`FAIL ${e}`);
  console.log(r.ok ? 'check-bundle: PASS' : `check-bundle: FAIL (${r.errors.length})`);
  return r.ok ? 0 : 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
