// Run with: node --test scripts/check-bundle.test.mjs   (vitest only includes src/**, so this file uses node:test)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, existsSync, readFileSync, readdirSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { ALLOWED_BRAND_FILES, DIST_BRAND_NAMES, agentPath, analyzeDist, analyzeBrand, checkBundle, loadMarks, scanSource, workerMarker, BYOK_ONLY, HOSTED_BANNED, MAX_FILE_BYTES, MAX_WASM_BYTES, NO_AGENT_TEXTS } from './check-bundle.mjs';
import { SKIP_NO_MARKS } from './brand-presence.mjs'; // fix3: the brand tests skip in the public tree, with the reason (guard: publish-check.test.mjs)

const here = dirname(fileURLToPath(import.meta.url));
const REAL_DIST = resolve(here, '..', 'dist-site');
const REAL_SRC = resolve(here, '..', 'src');

const html = (base, scripts, extra = '') =>
  `<!doctype html><html><head>${scripts.map((s) => `<script type="module" crossorigin src="${base}assets/${s}"></script>`).join('')}${extra}</head><body><div id="root"></div></body></html>`;

/** A small dist in the shape Vite emits: landing and app share main.js, the runtime sits behind a dynamic import. */
function makeDist(over = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'cb-dist-'));
  const files = {
    'index.html': html('./', ['main-AAAAAAAA.js']),
    'app/index.html': html('../', ['main-AAAAAAAA.js']),
    'assets/main-AAAAAAAA.js': 'import{a}from"./motion-BBBBBBBB.js";a();import("./explore-CCCCCCCC.js");',
    'assets/motion-BBBBBBBB.js': 'export const a=()=>1;',
    'assets/explore-CCCCCCCC.js': 'export const e=1;',
    'assets/client-DDDDDDDD.js': 'export const start=()=>new Worker(new URL("worker-EEEEEEEE.js",import.meta.url),{type:"module"});',
    'assets/worker-EEEEEEEE.js': 'import w from"./relate_wasm-FFFFFFFF.wasm?x";export default w;',
    ...over,
  };
  for (const [name, body] of Object.entries(files)) {
    if (body === null) continue;
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), body);
  }
  return dir;
}
const withWasm = (n = 1, size = 16) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`assets/relate_wasm-${i === 0 ? 'FFFFFFFF' : 'GGGGGGG' + i}.wasm`, Buffer.alloc(size, 1)]));
const cleanup = (dir) => rmSync(dir, { recursive: true, force: true });
/** Every file under a folder (node_modules aside). */
const readdirSyncDeep = (d) => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.name === 'node_modules' ? [] : e.isDirectory() ? readdirSyncDeep(join(d, e.name)) : [join(d, e.name)]));

test('a good fixture passes, with and without the wasm', () => {
  const dir = makeDist();
  const dirWasm = makeDist(withWasm(1));
  try {
    assert.deepEqual(analyzeDist(dir).errors, []);
    assert.deepEqual(analyzeDist(dirWasm).errors, []);
    assert.deepEqual(analyzeDist(dir, { requireWasm: false }).errors, []);
  } finally {
    cleanup(dir);
    cleanup(dirWasm);
  }
});

test('omitting compression totals still validates the bundle', () => {
  const good = makeDist();
  const bad = makeDist({ 'assets/main-AAAAAAAA.js': 'import"./worker-EEEEEEEE.js";' });
  try {
    const result = checkBundle({ dist: good, measureCompression: false });
    assert.equal(result.ok, true);
    assert.equal(result.totals.gz, null);
    assert.equal(result.totals.br, null);
    const rejected = checkBundle({ dist: bad, measureCompression: false });
    assert.equal(rejected.ok, false);
    assert.ok(rejected.errors.some((error) => error.startsWith('landing:')));
  } finally {
    cleanup(good);
    cleanup(bad);
  }
});

test('FAILS when Landing imports the worker (a script tag, a static import, a modulepreload, or a direct new Worker)', () => {
  const cases = {
    'static import in main.js': { 'assets/main-AAAAAAAA.js': 'import"./worker-EEEEEEEE.js";import("./explore-CCCCCCCC.js");' },
    'script tag in index.html': { 'index.html': html('./', ['main-AAAAAAAA.js', 'worker-EEEEEEEE.js']) },
    'modulepreload in index.html': { 'index.html': html('./', ['main-AAAAAAAA.js'], '<link rel="modulepreload" href="./assets/worker-EEEEEEEE.js">') },
    'new Worker in main.js': { 'assets/main-AAAAAAAA.js': 'new Worker(new URL("worker-EEEEEEEE.js",import.meta.url));import("./explore-CCCCCCCC.js");' },
  };
  for (const [name, over] of Object.entries(cases)) {
    const dir = makeDist(over);
    try {
      const r = analyzeDist(dir);
      assert.ok(r.errors.some((e) => e.startsWith('landing:') && e.includes('worker-EEEEEEEE.js')), `${name}: ${JSON.stringify(r.errors)}`);
    } finally {
      cleanup(dir);
    }
  }
});

test('FAILS when Landing names the wasm, even through a preload hint', () => {
  const dir = makeDist({ ...withWasm(1), 'index.html': html('./', ['main-AAAAAAAA.js'], '<link rel="preload" href="./assets/relate_wasm-FFFFFFFF.wasm" as="fetch" crossorigin>') });
  try {
    assert.ok(analyzeDist(dir).errors.some((e) => e.startsWith('landing:') && e.includes('relate_wasm-FFFFFFFF.wasm')));
  } finally {
    cleanup(dir);
  }
});

// What Vite 7 really emits for `new Worker(new URL("./tabEngine.ts", import.meta.url), { type: "module" })`: the URL is wrapped twice.
const VITE7_WORKER = 'new Worker(new URL(""+new URL("tabEngine-WWWWWWWW.js",import.meta.url).href,import.meta.url),{type:"module"})';

test('FAILS on the nested Worker form Vite 7 emits, for a worker file whose name has no "worker" in it', () => {
  const cases = {
    'direct in main.js': { 'assets/main-AAAAAAAA.js': `${VITE7_WORKER};import("./explore-CCCCCCCC.js");` },
    'through a statically imported chunk': { 'assets/main-AAAAAAAA.js': 'import"./client-DDDDDDDD.js";import("./explore-CCCCCCCC.js");' },
    'static import of the worker file': { 'assets/main-AAAAAAAA.js': 'import"./tabEngine-WWWWWWWW.js";import("./explore-CCCCCCCC.js");' },
  };
  for (const [name, over] of Object.entries(cases)) {
    const dir = makeDist({ 'assets/client-DDDDDDDD.js': `export const start=()=>${VITE7_WORKER};`, 'assets/tabEngine-WWWWWWWW.js': 'export const t=1;', ...over });
    try {
      const r = analyzeDist(dir);
      assert.ok(r.errors.some((e) => e.startsWith('landing:') && e.includes('tabEngine-WWWWWWWW.js')), `${name}: ${JSON.stringify(r.errors)}`);
    } finally {
      cleanup(dir);
    }
  }
});

test('the nested Worker form behind a dynamic import is allowed', () => {
  const dir = makeDist({
    'assets/main-AAAAAAAA.js': 'import{a}from"./motion-BBBBBBBB.js";a();import("./client-DDDDDDDD.js").then(m=>m.start());',
    'assets/client-DDDDDDDD.js': `export const start=()=>${VITE7_WORKER};`,
    'assets/tabEngine-WWWWWWWW.js': 'export const t=1;',
  });
  try {
    assert.deepEqual(analyzeDist(dir).errors, []);
  } finally {
    cleanup(dir);
  }
});

test('FAILS on an unhashed top-level file in assets (the immutable rule assumes hashing); subfolders are fine', () => {
  const bad = makeDist({ 'assets/loose.js': 'export const l=1;' });
  const badCss = makeDist({ 'assets/short-abc.css': 'a{}' });
  const ok = makeDist({ 'assets/hero/graph.json': '{}', 'assets/mascot/pose.svg': '<svg/>', 'assets/d3-logo-DZzxrDCc.svg': '<svg/>', 'assets/bench-DG_-mqi0.css': 'a{}' });
  try {
    assert.ok(analyzeDist(bad).errors.some((e) => e.includes('assets/loose.js') && e.includes('hash')), JSON.stringify(analyzeDist(bad).errors));
    assert.ok(analyzeDist(badCss).errors.some((e) => e.includes('assets/short-abc.css')));
    assert.deepEqual(analyzeDist(ok).errors, []);
  } finally {
    cleanup(bad);
    cleanup(badCss);
    cleanup(ok);
  }
});

test('FAILS on a static worker import in the app entry (and only in the app entry)', () => {
  const dir = makeDist({
    'app/index.html': html('../', ['main-AAAAAAAA.js', 'app-HHHHHHHH.js']),
    'assets/app-HHHHHHHH.js': 'import"./worker-EEEEEEEE.js";',
  });
  try {
    const errs = analyzeDist(dir).errors;
    assert.ok(errs.some((e) => e.startsWith('app:') && e.includes('worker-EEEEEEEE.js')), JSON.stringify(errs));
    assert.ok(!errs.some((e) => e.startsWith('landing:')), JSON.stringify(errs));
  } finally {
    cleanup(dir);
  }
});

test('a dynamic import of the client chunk from the app entry is allowed', () => {
  const dir = makeDist({ 'assets/main-AAAAAAAA.js': 'import{a}from"./motion-BBBBBBBB.js";a();import("./client-DDDDDDDD.js").then(m=>m.start());' });
  try {
    assert.deepEqual(analyzeDist(dir).errors, []);
  } finally {
    cleanup(dir);
  }
});

test('FAILS on a second wasm, and --require-wasm needs exactly one', () => {
  const two = makeDist(withWasm(2));
  const none = makeDist();
  const one = makeDist(withWasm(1));
  try {
    assert.ok(analyzeDist(two).errors.some((e) => e.includes('more than one .wasm')));
    assert.ok(analyzeDist(none, { requireWasm: true }).errors.some((e) => e.includes('exactly one .wasm')));
    assert.deepEqual(analyzeDist(one, { requireWasm: true }).errors, []);
  } finally {
    cleanup(two);
    cleanup(none);
    cleanup(one);
  }
});

test('--require-wasm FAILS on an orphan wasm: the worker chunk must name the wasm, and a client chunk outside the entries must name the worker (review SHOULD-1)', () => {
  const cases = {
    // what the build gives when Rollup drops client.ts as unused: the worker and its wasm are emitted, and nothing names the worker
    'orphan worker and wasm, no client chunk': { 'assets/client-DDDDDDDD.js': null },
    'a client chunk that names no worker': { 'assets/client-DDDDDDDD.js': 'export const start=()=>null;' },
    'a worker chunk that names no wasm': { 'assets/worker-EEEEEEEE.js': 'export default 1;' },
  };
  for (const [name, over] of Object.entries(cases)) {
    const dir = makeDist({ ...withWasm(1), ...over });
    try {
      const errors = analyzeDist(dir, { requireWasm: true }).errors;
      assert.ok(errors.some((e) => e.includes('not reachable')), `${name}: ${errors.join(' | ')}`);
      assert.deepEqual(analyzeDist(dir, { requireWasm: false }).errors, [], name);
    } finally {
      cleanup(dir);
    }
  }
  // a referrer in the static graph of an entry does not count (rule 2 already refuses it)
  const staticOnly = makeDist({ ...withWasm(1), 'assets/client-DDDDDDDD.js': null, 'assets/motion-BBBBBBBB.js': 'export const a=()=>"worker-EEEEEEEE.js";' });
  try {
    const errors = analyzeDist(staticOnly, { requireWasm: true }).errors;
    assert.ok(errors.some((e) => e.includes('not reachable')), errors.join(' | '));
  } finally {
    cleanup(staticOnly);
  }
});

test('FAILS on an oversize wasm and on an oversize file', () => {
  const big = makeDist(withWasm(1, 2000));
  const huge = makeDist({ 'assets/blob-ZZZZZZZZ.bin': Buffer.alloc(3000, 1) });
  try {
    assert.ok(analyzeDist(big, { maxWasmBytes: 1000 }).errors.some((e) => e.includes('wasm cap')));
    assert.ok(analyzeDist(huge, { maxFileBytes: 2999 }).errors.some((e) => e.includes('per-file cap')));
    assert.deepEqual(analyzeDist(huge, { maxFileBytes: 3000 }).errors, []);
  } finally {
    cleanup(big);
    cleanup(huge);
  }
});

test('the real caps are 25 MiB per file and 7.5 MB for the wasm', () => {
  assert.equal(MAX_FILE_BYTES, 26_214_400);
  assert.equal(MAX_WASM_BYTES, 7_500_000);
});

test('totals are counted', () => {
  const dir = makeDist();
  try {
    const t = analyzeDist(dir).totals;
    assert.equal(t.files, 7);
    assert.ok(t.raw > 0 && t.gz > 0 && t.br > 0);
  } finally {
    cleanup(dir);
  }
});

// ---- source scan ----
function makeSrc(files) {
  const dir = mkdtempSync(join(tmpdir(), 'cb-src-'));
  const base = { 'core/relate/index.ts': 'export const X=1;', 'core/relate/client.ts': 'export const start=1;', 'pages/explore/Explore.tsx': 'export const E=1;' };
  for (const [name, body] of Object.entries({ ...base, ...files })) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), body);
  }
  return dir;
}

test('source scan: Explore may start the runtime, and another page may read it through the index', () => {
  const dir = makeSrc({
    'pages/explore/Explore.tsx': "import('../../core/relate/client').then((m) => m.start());",
    'pages/how/index.ts': "import { useRelateTab } from '../../core/relate';",
  });
  try {
    assert.deepEqual(scanSource(dir), []);
  } finally {
    cleanup(dir);
  }
});

test('source scan: FAILS when Landing, Built on Relate or any Insights file but the page entry start it', () => {
  const cases = {
    'pages/landing/Landing.tsx': "import { X } from '../../core/relate';",
    'pages/landing/AskBox.tsx': "import type { T } from '../../core/relate/protocol';",
    'pages/landing/start.ts': "import { tabRuntime } from '../../core/relate';\nexport const go = () => tabRuntime('demo').start();",
    'pages/insights/Insights.tsx': "import('../../core/relate/client').then((m) => m.start());",
    'pages/insights/useInsights.ts': "import { tabRuntime } from '../../core/relate';\nexport const go = () => tabRuntime('demo').start();",
    'pages/insights/people/PeopleSection.tsx': 'if (shouldAutoStart(r, env)) rt.start();',
    'pages/relate/index.ts': "import { start } from '../../core/relate/client';",
  };
  for (const [name, body] of Object.entries(cases)) {
    const dir = makeSrc({ [name]: body });
    try {
      assert.ok(scanSource(dir).some((e) => e.startsWith(name)), name);
    } finally {
      cleanup(dir);
    }
  }
  const dir = makeSrc({ 'pages/insights/Insights.tsx': 'if (shouldAutoStart(r, env)) rt.start();' });
  try {
    assert.ok(scanSource(dir).some((e) => e.includes('never auto-start')));
  } finally {
    cleanup(dir);
  }
});

test('source scan (D-42): the Insights page entry, pages/insights/index.ts, and only it, may start the runtime through the index', () => {
  const start = "import { useRelateAutoStart, tabRuntime } from '../../core/relate';\nexport const go = () => { useRelateAutoStart('insights', 'demo'); tabRuntime('demo').start(); };";
  const entry = makeSrc({
    'pages/insights/index.ts': start,
  });
  try {
    assert.deepEqual(scanSource(entry), []);
  } finally {
    cleanup(entry);
  }
  // the exception is the entry file and nothing near it: same name one folder down, another entry (Landing, Built on Relate), and the runtime starter import all still fail
  const bad = {
    'pages/insights/people/index.ts': 'if (shouldAutoStart(r, env)) rt.start();',
    'pages/insights/indexX.ts': start,
    'pages/insights/index.tsx': start,
    'pages/insights/index.js': start,
    'pages/insights/entry.ts': start,
    'pages/insights/sub/pages/insights/index.ts': start,
    'pages/relate/pages/insights/index.ts': start,
    'pages/landing/index.ts': "import { useRelateAutoStart } from '../../core/relate';\nuseRelateAutoStart('landing', 'demo');",
    'pages/relate/index.ts': "import { tabRuntime } from '../../core/relate';\nexport const go = () => tabRuntime('demo').start();",
    'graph/index.ts': "import { tabRuntime } from '../core/relate';\nexport const go = () => tabRuntime('demo').start();",
  };
  for (const [name, body] of Object.entries(bad)) {
    const dir = makeSrc({ [name]: body });
    try {
      assert.ok(scanSource(dir).some((e) => e.startsWith(name)), name);
    } finally {
      cleanup(dir);
    }
  }
  // even the entry reaches the runtime only through core/relate/index.ts: importing the starter module directly still fails
  for (const spec of ['../../core/relate/runtime', '../../core/relate/client', '../../core/relate/worker']) {
    const dir = makeSrc({ 'pages/insights/index.ts': `import { x } from '${spec}';` });
    try {
      assert.ok(scanSource(dir).some((e) => e.startsWith('pages/insights/index.ts') && e.includes('runtime starter')), spec);
    } finally {
      cleanup(dir);
    }
  }
});

test('source scan (R1 S6): Home\'s run hook, pages/landing/useHomeRun.ts, and only it, may reach Relate through the index and import runDemoExample', () => {
  const hook = "import { useRelateAutoStart, useRelateTab } from '../../core/relate';\nimport { runDemoExample } from '../explore/runExample';\nexport const go = () => { useRelateAutoStart('landing', 'demo'); return [useRelateTab('demo'), runDemoExample]; };";
  const ok = makeSrc({ 'pages/landing/useHomeRun.ts': hook });
  try {
    assert.deepEqual(scanSource(ok), []);
  } finally {
    cleanup(ok);
  }
  // the exception is that one file reaching the index: every other Landing file, a near name, and a runtime module past the index still fail
  const bad = {
    'pages/landing/Landing.tsx': hook,
    'pages/landing/Diagram.tsx': hook,
    'pages/landing/useHomeRun.tsx': hook,
    'pages/landing/sub/useHomeRun.ts': hook.replace("'../../core/relate'", "'../../../core/relate'").replace("'../explore/runExample'", "'../../explore/runExample'"),
    'pages/landing/useHomeRunX.ts': hook,
  };
  for (const [name, body] of Object.entries(bad)) {
    const dir = makeSrc({ [name]: body });
    try {
      const errors = scanSource(dir);
      assert.ok(errors.some((e) => e.startsWith(name) && e.includes('Landing must not import src/core/relate')), `${name}: ${JSON.stringify(errors)}`);
      assert.ok(errors.some((e) => e.startsWith(name) && e.includes('runDemoExample')), `${name}: ${JSON.stringify(errors)}`);
    } finally {
      cleanup(dir);
    }
  }
  for (const spec of ['../../core/relate/runtime', '../../core/relate/client', '../../core/relate/hooks', '../../core/relate/protocol']) {
    const dir = makeSrc({ 'pages/landing/useHomeRun.ts': `import { x } from '${spec}';` });
    try {
      assert.ok(scanSource(dir).some((e) => e.startsWith('pages/landing/useHomeRun.ts') && e.includes('Landing must not import src/core/relate')), spec);
    } finally {
      cleanup(dir);
    }
  }
});

test('source scan: only Explore may import runDemoExample and only the Insights entry may use startRelate', () => {
  const dir = makeSrc({
    'app/shell.tsx': "import { Insights } from '../pages/insights';",
    'pages/explore/Explore.tsx': "import { runDemoExample } from './runExample';",
    'pages/insights/index.ts': "import { InsightsView } from './Insights';",
    'pages/insights/Insights.tsx': "import { modeHead } from '../explore/modeHead';",
  });
  const cases = [
    ['pages/landing/Landing.tsx', "import { startRelate } from '../insights'; void startRelate();", 'Insights'],
    ['pages/relate/index.ts', "import { startRelate } from '../insights'; void startRelate();", 'Insights'],
    ['pages/insights/useInsights.ts', "import { startRelate } from '.'; void startRelate();", 'Insights'],
    ['pages/landing/entry.ts', "import { Insights } from '../insights';", 'Insights'],
    ['pages/landing/view.ts', "import { InsightsView } from '../insights/Insights';", 'Insights'],
    ['pages/landing/deferred.ts', "void import('../insights').then((m) => m.startRelate());", 'Insights'],
    ['pages/insights/load.ts', "export { Insights } from './index.ts';", 'Insights'],
    ['pages/how/index.ts', "import { Insights } from '/src/pages/insights/index.js';", 'Insights'],
    ['graph/load.ts', "export { Insights } from '../pages/insights';", 'Insights'],
    ['pages/landing/example.ts', "import { runDemoExample } from '../explore/runExample';", 'runDemoExample'],
    ['pages/relate/example.ts', "void import('../explore/runExample.ts').then((m) => m.runDemoExample());", 'runDemoExample'],
  ];
  try {
    assert.deepEqual(scanSource(dir), []);
    for (const [name, body] of cases) {
      mkdirSync(dirname(join(dir, name)), { recursive: true });
      writeFileSync(join(dir, name), body);
    }
    const errors = scanSource(dir);
    const missed = cases.filter(([name, , what]) => !errors.some((e) => e.startsWith(`${name}:`) && e.includes(what)));
    assert.deepEqual(missed.map(([name]) => name), []);
    const entry = readFileSync(join(REAL_SRC, 'pages/insights/index.ts'), 'utf8');
    assert.doesNotMatch(entry, /\bexport\s+(?:(?:async\s+)?function\s+startRelate\b|\{[^}]*\bstartRelate\b)/);
  } finally {
    cleanup(dir);
  }
});

test('source scan (AI-BRAIN design 3.4): `.free(` outside src/core/relate is allowed only in relate/tabEngine.ts, the one caller of tier 2', () => {
  const ok = makeSrc({ 'relate/tabEngine.ts': 'export const f = (tab) => tab.free(text);', 'core/relate/cache.ts': 'db.free();' });
  try {
    assert.deepEqual(scanSource(ok), []);
  } finally {
    cleanup(ok);
  }
  const bad = { 'graph/view.ts': 'rt.free(statement);', 'agent/tools.ts': 'await engine.runtime.free(q);', 'relate/wholeTab.ts': 'tab.free(text)', 'pages/explore/Explore.tsx': 'tab.free (text);' };
  for (const [name, body] of Object.entries(bad)) {
    const dir = makeSrc({ [name]: body });
    try {
      assert.ok(scanSource(dir).some((e) => e.startsWith(name) && e.includes('.free(')), name);
    } finally {
      cleanup(dir);
    }
  }
});

for (const [shape, snippets] of [
  ['bracket access', ["tab['free'](text)", 'runtime["free"](text)']],
  ['destructuring', ['const { free } = tab;', 'const { other, free: read } = runtime;']],
  ['indirect method call', ['tab.free.call(tab, text)']],
]) {
  test(`C1: source scan catches ${shape} outside the tab engine`, () => {
    for (const source of snippets) {
      const name = 'relate/wholeTab.ts';
      const dir = makeSrc({ [name]: source, 'relate/tabEngine.ts': source, 'core/relate/runtime.ts': source });
      try {
        assert.deepEqual(scanSource(dir).map((e) => e.split(':')[0]), [name]);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  });
}

test('source scan (R1 W3, RELATE-DESIGN sec 5.3): FAILS when graph code imports the runtime starter (client, runtime or worker); the index is allowed', () => {
  const bad = {
    'graph/relatePlan.ts': "import { tabRuntime } from '../core/relate/runtime';",
    'graph/view.ts': "import('../core/relate/client').then((m) => m.connect('demo', () => {}));",
    'graph/sub/deep.ts': "import { createCore } from '../../core/relate/worker.ts';",
    'graph/runLine.ts': "export { connect } from '../core/relate/client';",
  };
  for (const [name, body] of Object.entries(bad)) {
    const dir = makeSrc({ [name]: body });
    try {
      assert.ok(scanSource(dir).some((e) => e.startsWith(name) && e.includes('runtime starter')), name);
    } finally {
      cleanup(dir);
    }
  }
  // R1 W3 fix1 (review MUST-1): the start hook and a .start( call through the index are starts too, in Insights, Built on Relate and graph code
  const starts = {
    'pages/insights/Insights.tsx': "import { useRelateAutoStart } from '../../core/relate';\nexport function I() { useRelateAutoStart('explore', 'demo'); return null; }",
    'pages/relate/Built.tsx': "import { useRelateAutoStart } from '../../core/relate/hooks';\nexport function B() { useRelateAutoStart('explore', 'demo'); return null; }",
    'graph/relatePlan.ts': "import { tabRuntime } from '../core/relate';\nexport const go = () => tabRuntime('demo').start();",
    'graph/runLine.ts': "import { useRelateAutoStart } from '../core/relate';\nexport const use = () => useRelateAutoStart('explore','demo');",
  };
  for (const [name, body] of Object.entries(starts)) {
    const dir = makeSrc({ [name]: body });
    try {
      assert.ok(scanSource(dir).some((e) => e.startsWith(name) && e.includes('never auto-start')), name);
    } finally {
      cleanup(dir);
    }
  }
  const ok = makeSrc({ 'graph/relatePlan.ts': "import { useRelateRunner, type FixedRef } from '../core/relate';\nimport type { TabState } from '../core/relate/runner';" });
  try {
    assert.deepEqual(scanSource(ok), []);
  } finally {
    cleanup(ok);
  }
});

test('source scan: Insights may read the runtime state and the live-run hook, just not start it', () => {
  const dir = makeSrc({ 'pages/insights/index.ts': "import { useLiveRun } from '../../core/relate';" });
  try {
    assert.deepEqual(scanSource(dir), []);
  } finally {
    cleanup(dir);
  }
});

test('source scan: a worker or the wasm package outside core/relate fails; test files are ignored', () => {
  const dir = makeSrc({
    'misc/a.ts': "new Worker(new URL('./w.ts', import.meta.url));",
    'misc/b.ts': "import init from '@relate/relate-wasm';",
    'pages/landing/stack.ts': "export const s = { name: '@relate/relate-wasm', what: 'a label' };",
    'pages/landing/x.test.tsx': "import '../../core/relate';",
  });
  try {
    const e = scanSource(dir);
    assert.ok(e.some((m) => m.startsWith('misc/a.ts')));
    assert.ok(e.some((m) => m.startsWith('misc/b.ts')));
    assert.ok(!e.some((m) => m.includes('x.test')));
    assert.ok(!e.some((m) => m.includes('stack.ts')), 'a display string is not an import');
  } finally {
    cleanup(dir);
  }
});

test('source scan passes on the real source today', () => {
  assert.deepEqual(scanSource(REAL_SRC), []);
});

// ---- STEP3 S4: a build without VITE_AGENT_URL holds none of the AI path ----
const WORKER_INDEX = resolve(here, '..', 'worker', 'src', 'index.ts');

// AI-KEY-954 (owner #954, #955) changes one rule on purpose: the visitor may paste their own key, and that one lazy chunk (assets/byok-<hash>.js,
// src/backend/byok.ts) calls Anthropic straight from the tab. The Anthropic API host and x-api-key may sit there and in no other file; the door
// turn URL and Worker code stay out of every file, as before.
test('the no-env texts: the door turn URL in no file, the Anthropic API host and x-api-key only in the byok chunk; the Worker marker is read from web/worker/src/index.ts, so it cannot drift', () => {
  assert.deepEqual(NO_AGENT_TEXTS.map((t) => t.text), ['/v1/agent/turn']);
  assert.deepEqual(BYOK_ONLY.map((t) => t.text), ['api.anthropic.com', 'x-api-key']);
  const marker = workerMarker();
  assert.equal(marker, workerMarker(WORKER_INDEX));
  assert.ok(marker.length >= 10, marker);
  assert.ok(readFileSync(WORKER_INDEX, 'utf8').includes(`'${marker}'`), marker);
  // the marker is the Worker's own: no site source file (tests aside) holds it, so a build can only carry it by bundling Worker code
  const walk = (d) => readdirSyncDeep(d).filter((f) => /\.(ts|tsx|mjs|js)$/.test(f) && !/\.test\./.test(f));
  for (const f of walk(REAL_SRC)) assert.ok(!readFileSync(f, 'utf8').includes(marker), f);
});

test('FAILS when a build without VITE_AGENT_URL holds any of the AI path: the Anthropic API host, the door turn URL or door Worker code, in any file', () => {
  const marker = workerMarker();
  const cases = {
    'the Anthropic API host in a lazy chunk': { 'assets/explore-CCCCCCCC.js': 'export const e=()=>fetch("https://api.anthropic.com/v1/messages");' },
    'the door turn URL in the main chunk': { 'assets/main-AAAAAAAA.js': 'import{a}from"./motion-BBBBBBBB.js";a();import("./explore-CCCCCCCC.js");const u="/v1/agent/turn";' },
    'door Worker code in a chunk nothing loads': { 'assets/hosted-HHHHHHHH.js': `export const h={"access-control-allow-methods":"${marker}"};` },
    'the host in a data file': { 'data/demo/notes.json': '{"see":"https://api.anthropic.com"}' },
    'the turn URL in an HTML entry': { 'app/index.html': html('../', ['main-AAAAAAAA.js'], '<meta name="door" content="https://door.example/v1/agent/turn">') },
  };
  for (const [what, over] of Object.entries(cases)) {
    const dir = makeDist(over);
    try {
      const errors = analyzeDist(dir).errors;
      assert.equal(errors.length, 1, `${what}: ${JSON.stringify(errors)}`);
      assert.match(errors[0], /without VITE_AGENT_URL/, what);
    } finally {
      cleanup(dir);
    }
  }
});

// The byok chunk as Vite writes it from src/backend/byok.ts: the browser key client and the tool rule compiled off (src/agent/policy.ts).
const BYOK_OK = 'function Ge(e){return e.DEV_SERVER===!0&&e.DEV===!0}const Ke=Ge({DEV_SERVER:!1,DEV:!1,VITE_AGENT_PAGE_TOOLS:void 0});'
  + 'export const turn=(k,b)=>fetch("https://api.anthropic.com/v1/messages",{method:"POST",headers:{"x-api-key":k,"anthropic-dangerous-direct-browser-access":"true"},body:b}),allow=e=>e.ranBy==="relate_tab"||Ke;';
const BYOK_MAIN = 'import{a}from"./motion-BBBBBBBB.js";a();import("./explore-CCCCCCCC.js");export const live=()=>import("./byok-KKKKKKKK.js");';
const byokErrors = (over) => {
  const dir = makeDist({ 'assets/main-AAAAAAAA.js': BYOK_MAIN, 'assets/byok-KKKKKKKK.js': BYOK_OK, ...over });
  try { return analyzeDist(dir).errors; } finally { cleanup(dir); }
};

test('AI-KEY-954: a build without VITE_AGENT_URL may hold the Anthropic API host and x-api-key in its byok chunk, loaded by a dynamic import only', () => {
  assert.deepEqual(byokErrors({}), []);
});

test('AI-KEY-954: FAILS when the Anthropic host or x-api-key (any case) leave the byok chunk, when the chunk is reached statically, doubled, holds the turn URL, or compiles the tool rule on', () => {
  const cases = {
    'x-api-key in the main chunk': [{ 'assets/main-AAAAAAAA.js': `${BYOK_MAIN}const h="X-Api-Key";` }, /main-AAAAAAAA\.js holds the x-api-key header .*byok chunk only/],
    'the host in another lazy chunk': [{ 'assets/explore-CCCCCCCC.js': 'export const e="https://API.anthropic.com";' }, /explore-CCCCCCCC\.js holds the Anthropic API host .*byok chunk only/],
    'a static import of the chunk from the app entry': [{ 'assets/main-AAAAAAAA.js': 'import{a}from"./motion-BBBBBBBB.js";import{turn}from"./byok-KKKKKKKK.js";a();import("./explore-CCCCCCCC.js");' }, /byok-KKKKKKKK\.js is reached by a static import/],
    'a modulepreload of the chunk on the landing': [{ 'index.html': html('./', ['main-AAAAAAAA.js'], '<link rel="modulepreload" href="./assets/byok-KKKKKKKK.js">') }, /byok-KKKKKKKK\.js is reached by a static import/],
    'a modulepreload of the chunk on a third page (bench)': [{ 'bench/index.html': html('../', ['main-AAAAAAAA.js'], '<link rel="modulepreload" href="../assets/byok-KKKKKKKK.js">') }, /byok-KKKKKKKK\.js is reached by a static import/],
    'two byok chunks': [{ 'assets/byok-LLLLLLLL.js': BYOK_OK }, /more than one byok chunk/],
    'the turn URL in the byok chunk': [{ 'assets/byok-KKKKKKKK.js': `${BYOK_OK}const t="/v1/agent/turn";` }, /byok-KKKKKKKK\.js holds the door turn URL/],
    'the tool rule compiled on': [{ 'assets/byok-KKKKKKKK.js': BYOK_OK.replace('DEV_SERVER:!1', 'DEV_SERVER:!0') }, /tool rule compiled on/],
    'a byok chunk without the tool rule off': [{ 'assets/byok-KKKKKKKK.js': 'export const turn=()=>fetch("https://api.anthropic.com/v1/messages",{headers:{"x-api-key":1}});' }, /does not show the tool rule compiled off/],
  };
  for (const [what, [over, re]] of Object.entries(cases)) {
    const errors = byokErrors(over);
    assert.equal(errors.length, 1, `${what}: ${JSON.stringify(errors)}`);
    assert.match(errors[0], re, what);
  }
});

test('AI-KEY-954: a hosted build still holds no Anthropic host and no x-api-key anywhere, so a byok chunk fails it', () => {
  const errors = hostedErrors({ 'assets/byok-KKKKKKKK.js': BYOK_OK });
  assert.ok(errors.some((e) => /byok-KKKKKKKK\.js holds the Anthropic API host/.test(e)), JSON.stringify(errors));
  assert.ok(errors.some((e) => /byok-KKKKKKKK\.js holds the x-api-key header/.test(e)), JSON.stringify(errors));
});

test('a Worker index without the marker fails the gate loudly (it never checks nothing)', () => {
  const dir = makeDist();
  const src = mkdtempSync(join(tmpdir(), 'cb-worker-'));
  try {
    const index = join(src, 'index.ts');
    writeFileSync(index, "export default { fetch() { return new Response('x'); } };\n");
    assert.throws(() => workerMarker(index), /marker/);
    assert.ok(analyzeDist(dir, { workerIndex: index }).errors.some((e) => /marker/.test(e)));
  } finally {
    cleanup(dir);
    cleanup(src);
  }
});

// ---- STEP3 S5-GATE (S4 review SHOULD-2): the hosted build, VITE_AGENT_URL set, read with --hosted ----
// The tool rule as Vite 7 compiles src/agent/policy.ts into the hosted chunk (the real build is pinned in src/agent/hostedGate.test.ts).
const HOSTED_OK = 'function Ge(e){return e.DEV_SERVER===!0&&e.DEV===!0&&e.VITE_AGENT_PAGE_TOOLS==="1"}const Ke=Ge({DEV_SERVER:!1,DEV:!1,VITE_AGENT_PAGE_TOOLS:void 0});'
  + 'export const turn=(u,b)=>fetch(`${u}/v1/agent/turn`,{method:"POST",headers:{"content-type":"application/json"},body:b}),allow=e=>e.ranBy==="relate_local"||Ke;';
/** A hosted dist: the main chunk holds the door URL and loads assets/hosted-HHHHHHHH.js by a dynamic import, as main.tsx does. */
const hostedDist = (over = {}) => makeDist({
  'assets/main-AAAAAAAA.js': 'import{a}from"./motion-BBBBBBBB.js";a();import("./explore-CCCCCCCC.js");const u="https://door.example.workers.dev";import("./hosted-HHHHHHHH.js").then(m=>m.turn(u));',
  'assets/hosted-HHHHHHHH.js': HOSTED_OK,
  ...over,
});
/** The hosted-mode errors of one planted dist; the dist is removed after. */
function hostedErrors(over) {
  const dir = hostedDist(over);
  try {
    return analyzeDist(dir, { hosted: true }).errors;
  } finally {
    cleanup(dir);
  }
}
// S5-GATE-FIX (review S-1): the two lines of a development build, which check 8 fails (it ships this checkout's absolute source paths).
const DEV_ON = (file, form) => `${file} holds a development build ("${form}"): a hosted build is a production build only (a development build ships this checkout's absolute source paths)`;
const NOT_PROD = 'hosted: assets/hosted-HHHHHHHH.js does not show a production build (DEV:!1 in the tool rule, src/agent/policy.ts), so the gate cannot prove it is not a development build';

test('hosted: the banned texts are the Anthropic API host and x-api-key (both in any case), plus the Worker marker read from its source', () => {
  assert.deepEqual(HOSTED_BANNED.map((t) => t.text), ['api.anthropic.com', 'x-api-key']);
});

test('hosted: a hosted dist passes --hosted (the turn URL in assets/hosted-<hash>.js only, the tool rule compiled off); the no-env mode fails it on the turn URL alone', () => {
  const dir = hostedDist();
  try {
    assert.deepEqual(analyzeDist(dir, { hosted: true }).errors, []);
    assert.deepEqual(agentPath(dir, { hosted: true }), { errors: [], hosted: { chunk: 'assets/hosted-HHHHHHHH.js', toolRuleOff: 1 } });
    const plain = analyzeDist(dir).errors;
    assert.deepEqual(plain, ['assets/hosted-HHHHHHHH.js holds the door turn URL ("/v1/agent/turn"): a build without VITE_AGENT_URL must hold none of the AI path']);
    assert.equal(agentPath(dir).hosted, null);
  } finally {
    cleanup(dir);
  }
});

test('hosted: FAILS on the door turn URL in any file but the hosted chunk (the main chunk, another lazy chunk, a data file, an HTML entry)', () => {
  const cases = {
    'assets/main-AAAAAAAA.js': { 'assets/main-AAAAAAAA.js': 'import("./explore-CCCCCCCC.js");import("./hosted-HHHHHHHH.js");const t="https://door.example.workers.dev/v1/agent/turn";' },
    'assets/explore-CCCCCCCC.js': { 'assets/explore-CCCCCCCC.js': 'export const e="/v1/agent/turn";' },
    'data/demo/notes.json': { 'data/demo/notes.json': '{"turn":"/v1/agent/turn"}' },
    'app/index.html': { 'app/index.html': html('../', ['main-AAAAAAAA.js'], '<link rel="prefetch" href="https://door.example.workers.dev/v1/agent/turn">') },
  };
  for (const [file, over] of Object.entries(cases)) {
    assert.deepEqual(hostedErrors(over), [`${file} holds the door turn URL ("/v1/agent/turn"): a hosted build holds it in the hosted chunk only`], file);
  }
});

test('hosted: FAILS on x-api-key in any file, in any case (the hosted chunk, the main chunk, a style sheet, a data file)', () => {
  const cases = {
    'assets/hosted-HHHHHHHH.js': { 'assets/hosted-HHHHHHHH.js': `${HOSTED_OK}const h={"x-api-key":k};` },
    'assets/main-AAAAAAAA.js': { 'assets/main-AAAAAAAA.js': 'import("./explore-CCCCCCCC.js");import("./hosted-HHHHHHHH.js");const h="X-API-KEY";' },
    'assets/index-SSSSSSSS.css': { 'assets/index-SSSSSSSS.css': '.k::after{content:"X-Api-Key"}' },
    'data/demo/notes.json': { 'data/demo/notes.json': '{"header":"x-Api-key"}' },
  };
  for (const [file, over] of Object.entries(cases)) {
    assert.deepEqual(hostedErrors(over), [`${file} holds the x-api-key header ("x-api-key", in any case): a hosted build never does`], file);
  }
});

test('hosted: FAILS on the Anthropic API host (in any case) and on door Worker code in any file, as the no-env mode does', () => {
  const marker = workerMarker();
  const cases = [
    ['assets/hosted-HHHHHHHH.js', { 'assets/hosted-HHHHHHHH.js': `${HOSTED_OK}const a="https://api.anthropic.com/v1/messages";` }, 'the Anthropic API host ("api.anthropic.com", in any case)'],
    ['assets/main-AAAAAAAA.js', { 'assets/main-AAAAAAAA.js': 'import("./explore-CCCCCCCC.js");import("./hosted-HHHHHHHH.js");const a="API.ANTHROPIC.COM";' }, 'the Anthropic API host ("api.anthropic.com", in any case)'],
    ['assets/explore-CCCCCCCC.js', { 'assets/explore-CCCCCCCC.js': `export const h={"access-control-allow-methods":"${marker}"};` }, `door Worker code ("${marker}")`],
  ];
  for (const [file, over, what] of cases) {
    assert.deepEqual(hostedErrors(over), [`${file} holds ${what}: a hosted build never does`], file);
  }
});

test('hosted: FAILS unless the tool rule shows compiled off in the hosted chunk: compiled on (!0 or true, anywhere), missing, elsewhere only, or the flag compiled in', () => {
  const on = (s) => `${HOSTED_OK.replace('DEV_SERVER:!1', s)}`;
  const ON = (file, form) => `${file} holds the tool rule compiled on ("${form}"): the AI could use the page's own query code, and no build may allow that`;
  const NOT_SHOWN = 'hosted: assets/hosted-HHHHHHHH.js does not show the tool rule compiled off (DEV_SERVER:!1, src/agent/policy.ts), so the gate cannot prove page tools are off';
  assert.deepEqual(hostedErrors({ 'assets/hosted-HHHHHHHH.js': on('DEV_SERVER:!0') }), [ON('assets/hosted-HHHHHHHH.js', 'DEV_SERVER:!0'), NOT_SHOWN]);
  assert.deepEqual(hostedErrors({ 'assets/hosted-HHHHHHHH.js': on('DEV_SERVER: true') }), [ON('assets/hosted-HHHHHHHH.js', 'DEV_SERVER: true'), NOT_SHOWN]);
  // a second copy of the rule in another chunk, compiled on, fails even with the hosted chunk's copy off (its DEV:!0 is a development build)
  assert.deepEqual(hostedErrors({ 'assets/explore-CCCCCCCC.js': 'export const p=Ge({DEV_SERVER:!0,DEV:!0,VITE_AGENT_PAGE_TOOLS:"1"});' }), [
    ON('assets/explore-CCCCCCCC.js', 'DEV_SERVER:!0'),
    'assets/explore-CCCCCCCC.js holds the page tools flag compiled in (VITE_AGENT_PAGE_TOOLS with a value): vite build must never take it',
    DEV_ON('assets/explore-CCCCCCCC.js', 'DEV:!0'),
  ]);
  // no rule in the hosted chunk, or the rule (off) only in another chunk: the gate cannot read it, so it fails closed
  const bare = 'export const turn=(u,b)=>fetch(`${u}/v1/agent/turn`,{method:"POST",body:b});';
  assert.deepEqual(hostedErrors({ 'assets/hosted-HHHHHHHH.js': bare }), [NOT_SHOWN, NOT_PROD]);
  assert.deepEqual(hostedErrors({ 'assets/hosted-HHHHHHHH.js': bare, 'assets/explore-CCCCCCCC.js': 'export const p=Ge({DEV_SERVER:!1});' }), [NOT_SHOWN, NOT_PROD]);
  // the flag compiled in with any value (a build that took VITE_AGENT_PAGE_TOOLS), even with the rule off
  for (const v of ['"1"', '""', "'0'"]) {
    assert.deepEqual(hostedErrors({ 'assets/hosted-HHHHHHHH.js': HOSTED_OK.replace('VITE_AGENT_PAGE_TOOLS:void 0', `VITE_AGENT_PAGE_TOOLS:${v}`) }),
      ['assets/hosted-HHHHHHHH.js holds the page tools flag compiled in (VITE_AGENT_PAGE_TOOLS with a value): vite build must never take it'], v);
  }
  // the rule's own body (e.DEV_SERVER===!0) and the flag read (e.VITE_AGENT_PAGE_TOOLS==="1") are not compiled values
  assert.ok(HOSTED_OK.includes('e.DEV_SERVER===!0') && HOSTED_OK.includes('e.VITE_AGENT_PAGE_TOOLS==="1"'));
});

test('hosted: FAILS on a development build (review S-1): DEV compiled true (!0 or true) in any file, or the hosted chunk not showing DEV:!1', () => {
  const dev = (s) => HOSTED_OK.replace('DEV:!1', s);
  // a NODE_ENV=development build compiles the rule {DEV_SERVER:!1,DEV:!0,...}: page tools stay off, but the build is not a production one
  assert.deepEqual(hostedErrors({ 'assets/hosted-HHHHHHHH.js': dev('DEV:!0') }), [DEV_ON('assets/hosted-HHHHHHHH.js', 'DEV:!0'), NOT_PROD]);
  assert.deepEqual(hostedErrors({ 'assets/hosted-HHHHHHHH.js': dev('DEV: true') }), [DEV_ON('assets/hosted-HHHHHHHH.js', 'DEV: true'), NOT_PROD]);
  // DEV compiled true in another chunk fails even with the hosted chunk's rule as a production build compiles it
  assert.deepEqual(hostedErrors({ 'assets/explore-CCCCCCCC.js': 'export const d={DEV:!0};' }), [DEV_ON('assets/explore-CCCCCCCC.js', 'DEV:!0')]);
  // the rule with no DEV in it (Rollup may fold the object), or DEV:!1 in another chunk only: the gate cannot read it, so it fails closed
  const noDev = HOSTED_OK.replace('DEV:!1,', '');
  assert.ok(noDev.includes('{DEV_SERVER:!1,VITE_AGENT_PAGE_TOOLS:void 0}'));
  assert.deepEqual(hostedErrors({ 'assets/hosted-HHHHHHHH.js': noDev }), [NOT_PROD]);
  assert.deepEqual(hostedErrors({ 'assets/hosted-HHHHHHHH.js': noDev, 'assets/explore-CCCCCCCC.js': 'export const d={DEV:!1};' }), [NOT_PROD]);
  // false reads as !1 does (an unminified build); the rule's own body (e.DEV===!0) and DEV_SERVER:!1 are not DEV values
  assert.deepEqual(hostedErrors({ 'assets/hosted-HHHHHHHH.js': dev('DEV: false') }), []);
  assert.ok(HOSTED_OK.includes('e.DEV===!0') && HOSTED_OK.includes('{DEV_SERVER:!1,DEV:!1,'));
});

test('hosted: a Worker index without the marker, or one it cannot read, fails --hosted loudly too (review N-1, plant G05)', () => {
  const dir = hostedDist();
  const src = mkdtempSync(join(tmpdir(), 'cb-worker-'));
  try {
    const index = join(src, 'index.ts');
    writeFileSync(index, "export default { fetch() { return new Response('x'); } };\n");
    assert.deepEqual(analyzeDist(dir, { hosted: true }).errors, []); // the same dist passes with the real Worker index
    assert.deepEqual(analyzeDist(dir, { hosted: true, workerIndex: index }).errors, [`the door Worker marker (its access-control-allow-methods value) is not in ${index}`]);
    const missing = analyzeDist(dir, { hosted: true, workerIndex: join(src, 'missing.ts') }).errors;
    assert.equal(missing.length, 1, JSON.stringify(missing));
    assert.match(missing[0], /ENOENT/);
  } finally {
    cleanup(dir);
    cleanup(src);
  }
});

test('hosted: FAILS with no hosted chunk (a build without VITE_AGENT_URL is no hosted build), with two, and with a hosted chunk that lacks the turn URL', () => {
  const none = makeDist();
  try {
    assert.deepEqual(analyzeDist(none, { hosted: true }).errors, ['hosted: no hosted chunk (assets/hosted-<hash>.js), so this build has no door URL; build it with make web-hosted URL=<the door Worker URL>']);
  } finally {
    cleanup(none);
  }
  const two = hostedErrors({ 'assets/hosted-IIIIIIII.js': HOSTED_OK });
  assert.deepEqual(two, ['hosted: more than one hosted chunk (assets/hosted-HHHHHHHH.js, assets/hosted-IIIIIIII.js)']);
  assert.deepEqual(hostedErrors({ 'assets/hosted-HHHHHHHH.js': 'const Ke=Ge({DEV_SERVER:!1,DEV:!1,VITE_AGENT_PAGE_TOOLS:void 0});' }),
    ['hosted: assets/hosted-HHHHHHHH.js does not hold the door turn URL ("/v1/agent/turn"), so it is not the hosted chunk this gate knows']);
});

test('hosted: every other check still runs with --hosted: the brand half and the Landing rules', () => {
  const emptySrc = makeSrc({});
  const dir = hostedDist({
    'assets/main-AAAAAAAA.js': 'import"./worker-EEEEEEEE.js";import("./explore-CCCCCCCC.js");import("./hosted-HHHHHHHH.js");',
    'assets/explore-CCCCCCCC.js': 'export const e="Logo_FullColor_RGB_TransBG.svg";',
  });
  try {
    const r = checkBundle({ dist: dir, src: emptySrc, hosted: true });
    assert.ok(r.errors.some((e) => e.startsWith('landing:') && e.includes('worker-EEEEEEEE.js')), JSON.stringify(r.errors));
    assert.ok(r.errors.includes('brand: assets/explore-CCCCCCCC.js holds the Neo4j logo (its file name)'), JSON.stringify(r.errors));
    assert.equal(r.brand.found, 1);
    assert.deepEqual(r.hosted, { chunk: 'assets/hosted-HHHHHHHH.js', toolRuleOff: 1 });
  } finally {
    cleanup(dir);
    cleanup(emptySrc);
  }
});

test('hosted: the CLI takes --hosted (exit 0 and a hosted line on a good dist, exit 1 with FAIL lines on a bad one); without it a good hosted dist fails on the turn URL', () => {
  const good = hostedDist();
  const bad = hostedDist({ 'assets/hosted-HHHHHHHH.js': `${HOSTED_OK}const h={"X-Api-Key":k};` });
  const emptySrc = makeSrc({});
  const run = (d, ...more) => spawnSync(process.execPath, [join(here, 'check-bundle.mjs'), '--dist', d, '--src', emptySrc, ...more], { encoding: 'utf8' });
  try {
    const ok = run(good, '--hosted');
    assert.equal(ok.status, 0, ok.stderr);
    assert.match(ok.stdout, /^check-bundle: hosted build: assets\/hosted-HHHHHHHH\.js, tool rule compiled off 1 time$/m);
    assert.match(ok.stdout, /^check-bundle: PASS$/m);
    const no = run(bad, '--hosted');
    assert.equal(no.status, 1);
    assert.equal(no.stderr, 'FAIL assets/hosted-HHHHHHHH.js holds the x-api-key header ("x-api-key", in any case): a hosted build never does\n');
    assert.match(no.stdout, /^check-bundle: FAIL \(1\)$/m);
    const plain = run(good);
    assert.equal(plain.status, 1);
    assert.match(plain.stderr, /^FAIL assets\/hosted-HHHHHHHH\.js holds the door turn URL/m);
    assert.doesNotMatch(plain.stdout, /hosted build:/);
  } finally {
    cleanup(good);
    cleanup(bad);
    cleanup(emptySrc);
  }
});

// ---- today's build ----
test("check-bundle passes on today's build (dist-site), with exactly one wasm since R1 W3 (Explore starts Relate in the tab)", { skip: existsSync(REAL_DIST) ? false : 'dist-site is not built; run npm run build:site first' }, () => {
  const r = checkBundle({ dist: REAL_DIST, src: REAL_SRC, requireWasm: true });
  assert.deepEqual(r.errors, []);
  assert.equal(r.wasm.length, 1);
});

test('the CLI exits 0 on a good fixture and 1 on a bad one, and prints the totals', () => {
  const good = makeDist();
  const bad = makeDist({ 'assets/main-AAAAAAAA.js': 'import"./worker-EEEEEEEE.js";' });
  try {
    const script = join(here, 'check-bundle.mjs');
    const emptySrc = makeSrc({});
    const ok = spawnSync(process.execPath, [script, '--dist', good, '--src', emptySrc], { encoding: 'utf8' });
    assert.equal(ok.status, 0, ok.stderr);
    assert.match(ok.stdout, /gzip .* brotli/);
    assert.match(ok.stdout, /check-bundle: PASS/);
    const no = spawnSync(process.execPath, [script, '--dist', bad, '--src', emptySrc], { encoding: 'utf8' });
    assert.equal(no.status, 1);
    assert.match(no.stderr, /FAIL landing/);
    cleanup(emptySrc);
  } finally {
    cleanup(good);
    cleanup(bad);
  }
});

// ---- brand marks (STEP4-BRAND): the hosted build is the public build, so no Neo4j or Relate brand asset may ship in it ----
const BRAND = resolve(here, '..', 'brand-neo4j');
const NEO4J_LOGO = resolve(here, '..', 'src', 'pages', 'landing', 'logos', 'neo4j-logo.svg');
const brandFile = (name) => readFileSync(join(BRAND, name));
const firstPath = (svg) => /\sd="([^"]+)"/.exec(svg)[1];
const brandErrors = (dir) => analyzeBrand(dir, loadMarks());
/** Every brand error for one planted dist; the dist is removed after. */
function plant(over) {
  const dir = makeDist(over);
  try {
    return brandErrors(dir);
  } finally {
    cleanup(dir);
  }
}

test('brand: the gate knows every file of web/brand-neo4j/ and the Neo4j logo of the Landing credits', { skip: SKIP_NO_MARKS }, () => {
  const marks = loadMarks();
  assert.deepEqual(marks.map((m) => m.name).sort(), [...readdirSync(BRAND), 'neo4j-logo.svg'].sort());
  for (const m of marks) assert.match(m.sha256, /^[0-9a-f]{64}$/, m.name);
  for (const m of marks.filter((x) => x.name.endsWith('.svg'))) assert.ok(m.paths.length >= 3, `${m.name}: ${m.paths.length} path fragments`);
  for (const m of marks.filter((x) => /\.(webp|svg|png)$/.test(x.name))) assert.ok(m.b64 && m.b64.length === 64, `${m.name} has a base64 window`);
  // the generic notice names are found by their bytes and their folder, not by name (a NOTICE.md elsewhere is no brand file)
  assert.deepEqual(marks.filter((m) => m.stem === null).map((m) => m.name).sort(), ['NOTICE.md', 'SOURCES.json']);
  // D-59: exactly three of them may ship from the brand folder, by name and bytes (the lockup and two Archie poses); owner #995: the Neo4j logo is the fourth mark code may name
  assert.deepEqual(marks.filter((m) => m.allowed).map((m) => m.name).sort(), ['archie-mascot.png', 'archie-relate-laptop.webp', 'neo4j-logo.svg', 'relate-lockup-light.svg']);
  assert.deepEqual(Object.keys(ALLOWED_BRAND_FILES).sort(), ['archie-mascot.png', 'archie-relate-laptop.webp', 'relate-lockup-light.svg']);
});

test('brand: a dist with no mark passes: the VEIL lockups, the text credit and the word "hierarchies" are not brand assets', () => {
  const errors = plant({
    'assets/lockup-light-HHHHHHHH.svg': '<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0h10v10z"/></svg>',
    'assets/main-AAAAAAAA.js': 'import{a}from"./motion-BBBBBBBB.js";a();import("./explore-CCCCCCCC.js");const c="powered by Relate by Neo4j",h="ownership hierarchies",t="Built on Relate for the Relate by Neo4j Hackathon",n="Neo4j";',
    'data/NOTICE.md': 'Data notice: fictional demo data.',
  });
  assert.deepEqual(errors, []);
});

const OFFICIAL = ['archie-mascot.png', 'archie-relate-laptop.webp', 'relate-lockup-light.svg'];
/** D-59 follow-up: the five files a dist may carry in brand-neo4j/ (the three official files, the Apache-2.0 text and the notice), names sorted as the gate lists them. */
const SHIPPED = ['LICENSE-relate-web-Apache-2.0.txt', 'NOTICE.md', ...OFFICIAL];
const THIRD = (r) => `brand: ${r} is a file from web/brand-neo4j/ that is not one of the files allowed there (${SHIPPED.join(', ')}, unmodified)`;
/** The error line for an official file missing from a dist that holds another one: the official files ship together. */
const MISSING_OFFICIAL = (n) => `brand: brand-neo4j/${n} is missing: the official brand files ship together (${OFFICIAL.join(', ')}), so a build that holds one holds all of them`;
const MISSING = (n) => `brand: brand-neo4j/${n} is missing: a build that ships the Relate lockup or Archie carries the Apache-2.0 text and the notice beside them (the copy in web/brand-neo4j/)`;
const goodShipped = () => Object.fromEntries(SHIPPED.map((n) => [`brand-neo4j/${n}`, brandFile(n)]));
const flip = (buf) => {
  const b = Buffer.from(buf);
  b[Math.floor(b.length / 2)] ^= 1;
  return b;
};

test('OWNER-974-LOGO: the one Neo4j logo file passes by its name and bytes and a chunk may name it; any other copy, name, place or second file still fails', { skip: SKIP_NO_MARKS }, () => {
  const neo = readFileSync(NEO4J_LOGO);
  const asset = 'assets/neo4j-logo-AAAAAAAA.svg';
  const chunk = 'assets/main-AAAAAAAA.js';
  const named = 'const l=new URL("neo4j-logo-AAAAAAAA.svg",import.meta.url).href;';
  assert.deepEqual(plant({ ...goodShipped(), [asset]: neo, [chunk]: named }), []);
  const bytes = (e) => e.some((x) => x.includes('has the bytes of web/src/pages/landing/logos/neo4j-logo.svg'));
  assert.ok(plant({ ...goodShipped(), [asset]: flip(neo), [chunk]: named }).some((e) => e.startsWith(`brand: ${asset} `)), 'one byte changed');
  assert.ok(bytes(plant({ ...goodShipped(), [asset]: neo, 'assets/neo4j-logo-BBBBBBBB.svg': neo })), 'a second copy of the logo');
  assert.ok(bytes(plant({ ...goodShipped(), 'assets/neo4j-ZZZZZZZZ.svg': neo })), 'another file name');
  assert.ok(bytes(plant({ ...goodShipped(), 'neo4j-logo-AAAAAAAA.svg': neo })), 'not under assets/');
  assert.ok(bytes(plant({ ...goodShipped(), 'assets/neo4j-logo-AAAAAAAA.png': neo })), 'not an svg name');
  assert.ok(plant({ ...goodShipped(), [asset]: neo, [chunk]: 'const l="neo4j-logo.svg";' }).some((e) => e === `brand: ${chunk} holds the Neo4j logo (its file name)`), 'a chunk naming the bare file');
});

test('brand (D-59 follow-up): the gate names exactly five files for a dist, and SOURCES.json is not one of them', { skip: SKIP_NO_MARKS }, () => {
  assert.deepEqual([...DIST_BRAND_NAMES].sort(), SHIPPED);
  assert.deepEqual(Object.keys(ALLOWED_BRAND_FILES).sort(), OFFICIAL); // the three official files are pinned by sha; the two notices are compared with the folder
  assert.ok(readdirSync(BRAND).includes('SOURCES.json') && !DIST_BRAND_NAMES.includes('SOURCES.json'));
});

test('brand: FAILS on any third file inside a brand-neo4j folder, at the top or nested, whatever its bytes (red plant: a third brand file)', { skip: SKIP_NO_MARKS }, () => {
  const errors = plant({ ...goodShipped(), 'brand-neo4j/SOURCES.json': brandFile('SOURCES.json'), 'brand-neo4j/extra.webp': 'x', 'brand-neo4j/archie-mascot-flair.png': 'x', 'brand-neo4j/archie-arch.png': 'x', 'assets/brand-neo4j/x.txt': 'x', 'assets/brand-neo4j/NOTICE.md': brandFile('NOTICE.md') });
  for (const r of ['brand-neo4j/SOURCES.json', 'brand-neo4j/extra.webp', 'brand-neo4j/archie-mascot-flair.png', 'brand-neo4j/archie-arch.png', 'assets/brand-neo4j/x.txt', 'assets/brand-neo4j/NOTICE.md']) assert.ok(errors.includes(THIRD(r)), `${r}: ${JSON.stringify(errors)}`);
  // only those: the five exact files are not in the list (the flair and the faceless arch of the kit are not poses here, so they are listed nowhere)
  assert.equal(errors.filter((e) => e.startsWith('brand: brand-neo4j/') && !/SOURCES|extra|flair|archie-arch/.test(e)).length, 0, JSON.stringify(errors));
});

test('brand (red plant): a standalone Neo4j logo file fails, inside the brand folder and anywhere else', { skip: SKIP_NO_MARKS }, () => {
  const neo = readFileSync(NEO4J_LOGO);
  const errors = plant({ ...goodShipped(), 'brand-neo4j/neo4j-logo.svg': neo, 'assets/neo4j-ZZZZZZZZ.svg': neo });
  assert.ok(errors.includes(THIRD('brand-neo4j/neo4j-logo.svg')), JSON.stringify(errors));
  assert.ok(errors.includes('brand: assets/neo4j-ZZZZZZZZ.svg has the bytes of web/src/pages/landing/logos/neo4j-logo.svg'), JSON.stringify(errors));
});

test('brand (D-59): the three official files, the Apache-2.0 text and the notice may ship, byte for byte, at the top brand-neo4j/ only; a changed byte or a nested copy fails', { skip: SKIP_NO_MARKS }, () => {
  const good = goodShipped();
  assert.deepEqual(plant(good), [], 'the five files, exact, pass');
  for (const n of SHIPPED) {
    const errors = plant({ ...good, [`brand-neo4j/${n}`]: flip(brandFile(n)) });
    assert.ok(errors.includes(THIRD(`brand-neo4j/${n}`)), `${n} with one byte changed: ${JSON.stringify(errors)}`);
    const longer = plant({ ...good, [`brand-neo4j/${n}`]: Buffer.concat([brandFile(n), Buffer.from(' ')]) });
    assert.ok(longer.includes(THIRD(`brand-neo4j/${n}`)), `${n} with a byte more: ${JSON.stringify(longer)}`);
    const nested = plant({ ...good, [`assets/brand-neo4j/${n}`]: brandFile(n) });
    assert.ok(nested.includes(THIRD(`assets/brand-neo4j/${n}`)), `${n} nested: ${JSON.stringify(nested)}`);
  }
});

test('brand (D-59 follow-up, red plant): a dist that ships the Relate lockup or Archie FAILS without the Apache-2.0 text or without NOTICE.md, each named', { skip: SKIP_NO_MARKS }, () => {
  const good = goodShipped();
  for (const n of ['LICENSE-relate-web-Apache-2.0.txt', 'NOTICE.md']) {
    const errors = plant({ ...good, [`brand-neo4j/${n}`]: null });
    assert.deepEqual(errors, [MISSING(n)], `${n} deleted`);
  }
  // any official file alone is enough to need them (and the other official files, which ship with it); both notices gone is both errors
  for (const keep of OFFICIAL) {
    const want = [MISSING('LICENSE-relate-web-Apache-2.0.txt'), MISSING('NOTICE.md'), ...OFFICIAL.filter((n) => n !== keep).map(MISSING_OFFICIAL)].sort();
    assert.deepEqual(plant({ [`brand-neo4j/${keep}`]: brandFile(keep) }).sort(), want, `${keep} alone`);
  }
  // a build with none of the Relate files (the switch off) needs no notice
  assert.deepEqual(plant({}), []);
});

test('brand (red plant): a dist that ships one official file FAILS without any other official file, each named (a pose deleted from the dist is a broken image)', { skip: SKIP_NO_MARKS }, () => {
  const good = goodShipped();
  for (const n of OFFICIAL) assert.deepEqual(plant({ ...good, [`brand-neo4j/${n}`]: null }), [MISSING_OFFICIAL(n)], `${n} deleted`);
  assert.deepEqual(plant({ ...good, 'brand-neo4j/archie-mascot.png': null, 'brand-neo4j/archie-relate-laptop.webp': null }).sort(), ['archie-mascot.png', 'archie-relate-laptop.webp'].map(MISSING_OFFICIAL).sort());
});

test('brand (D-59 follow-up): the notices are compared with the copies in the brand folder given to the gate (a changed source file is a changed rule, not a pass)', { skip: SKIP_NO_MARKS }, () => {
  const dir = makeDist(goodShipped());
  const alt = mkdtempSync(join(tmpdir(), 'cb-brand-'));
  try {
    for (const n of readdirSync(BRAND)) writeFileSync(join(alt, n), brandFile(n));
    assert.deepEqual(analyzeBrand(dir, loadMarks(), alt), []);
    writeFileSync(join(alt, 'NOTICE.md'), flip(brandFile('NOTICE.md')));
    assert.deepEqual(analyzeBrand(dir, loadMarks(), alt), [THIRD('brand-neo4j/NOTICE.md')]);
    rmSync(join(alt, 'NOTICE.md'));
    assert.deepEqual(analyzeBrand(dir, loadMarks(), alt), [THIRD('brand-neo4j/NOTICE.md')], 'no reference copy: the notice cannot be shown identical, so it fails');
  } finally {
    cleanup(dir);
    cleanup(alt);
  }
});

test('brand (D-59): the code that ships the official files may name them: the folder URL, their file names, Archie, the trademark line', () => {
  const errors = plant({ 'assets/main-AAAAAAAA.js': 'const u=new URL("../brand-neo4j/"+n,import.meta.url).href;const f=["relate-lockup-light.svg","archie-relate-laptop.webp","archie-mascot.png"],a={id:"archie",alt:"Archie, the Relate mascot"},l="lockup-mark",t="Relate and Neo4j are trademarks of Neo4j, Inc. Not endorsed by Neo4j.";import("./explore-CCCCCCCC.js");' });
  assert.deepEqual(errors, []);
});

test('brand: FAILS on a brand file copied under another name (byte check), e.g. through public/ or a Vite asset import', { skip: SKIP_NO_MARKS }, () => {
  const errors = plant({ 'assets/pic-ZZZZZZZZ.webp': brandFile('archie-relate-laptop.webp'), 'relate.svg': brandFile('relate-lockup-light.svg'), 'lic.txt': brandFile('LICENSE-relate-web-Apache-2.0.txt') });
  assert.ok(errors.some((e) => e === 'brand: assets/pic-ZZZZZZZZ.webp has the bytes of web/brand-neo4j/archie-relate-laptop.webp'), JSON.stringify(errors));
  assert.ok(errors.some((e) => e === 'brand: relate.svg has the bytes of web/brand-neo4j/relate-lockup-light.svg'), JSON.stringify(errors));
  assert.ok(errors.some((e) => e === 'brand: lic.txt has the bytes of web/brand-neo4j/LICENSE-relate-web-Apache-2.0.txt'), JSON.stringify(errors));
});

test('brand: FAILS on a file named like a brand file (Vite keeps the stem: name-HASH.ext), even with other bytes', { skip: SKIP_NO_MARKS }, () => {
  const errors = plant({ 'assets/relate-lockup-light-QQQQQQQQ.svg': '<svg/>', 'assets/archie-relate-laptop-WWWWWWWW.webp': 'x' });
  assert.ok(errors.some((e) => e.startsWith('brand: assets/relate-lockup-light-QQQQQQQQ.svg is named like web/brand-neo4j/relate-lockup-light.svg')), JSON.stringify(errors));
  assert.ok(errors.some((e) => e.startsWith('brand: assets/archie-relate-laptop-WWWWWWWW.webp is named like web/brand-neo4j/archie-relate-laptop.webp')), JSON.stringify(errors));
});

test('brand (F2 of the Archie review): FAILS on an Archie image that is not one of the two poses, anywhere outside brand-neo4j/, under a Vite-hashed name too (the kit\'s arch and flair, red plant D11)', () => {
  const NAMED = (r) => `brand: ${r} is named like an Archie image that is not one of the two poses`;
  const names = ['assets/archie-arch-Ab12Cd34.png', 'assets/archie-mascot-flair-Ab12Cd34.png', 'assets/archie-flair-Ab12Cd34.webp', 'img/Archie-Arch.SVG', 'archie-arch.jpg'];
  const errors = plant(Object.fromEntries(names.map((n) => [n, 'x'])));
  for (const n of names) assert.ok(errors.includes(NAMED(n)), `${n}: ${JSON.stringify(errors)}`);
  // the signature reads the file's path only: a file that merely holds the words (a chunk, a style sheet, register data) is no finding, and "hierarchies" holds the letters but is no Archie
  const clean = plant({ 'assets/main-AAAAAAAA.js': 'const a="archie-arch.png"', 'assets/index-SSSSSSSS.css': '.a{background:url(archie-flair.png)}', 'data/uk/archie-arch.json': '{}', 'assets/ownership-hierarchies-Ab12Cd34.svg': '<svg/>' });
  assert.deepEqual(clean.filter((e) => e.includes('Archie image')), [], JSON.stringify(clean));
});

test('brand: FAILS on a brand file inlined as a base64 data URI (Archie in a style sheet)', { skip: SKIP_NO_MARKS }, () => {
  const uri = `data:image/webp;base64,${brandFile('archie-relate-laptop.webp').toString('base64')}`;
  const errors = plant({ 'assets/index-SSSSSSSS.css': `.a{background:url(${uri})}` });
  assert.ok(errors.some((e) => e === 'brand: assets/index-SSSSSSSS.css holds web/brand-neo4j/archie-relate-laptop.webp as base64'), JSON.stringify(errors));
});

test('brand: FAILS on the Relate by Neo4j logo drawn from its path data: raw (?raw import, inline svg) and percent-encoded (svg data URI)', { skip: SKIP_NO_MARKS }, () => {
  const d = firstPath(brandFile('relate-lockup-light.svg').toString('utf8'));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg"><path d="${d}"/></svg>`;
  const raw = plant({ 'assets/explore-CCCCCCCC.js': `export const s=${JSON.stringify(svg)};` });
  assert.ok(raw.some((e) => e === 'brand: assets/explore-CCCCCCCC.js holds the path data of web/brand-neo4j/relate-lockup-light.svg'), JSON.stringify(raw));
  const encoded = encodeURIComponent(svg);
  assert.ok(!encoded.includes(d.slice(0, 20)), 'the encoded form has no raw path text, so only the decode can find it');
  const enc = plant({ 'assets/explore-CCCCCCCC.js': `export const s="data:image/svg+xml,${encoded}";` });
  assert.ok(enc.some((e) => e === 'brand: assets/explore-CCCCCCCC.js holds the path data of web/brand-neo4j/relate-lockup-light.svg'), JSON.stringify(enc));
});

test('brand: FAILS on the Neo4j logo as the Landing credits draw it with the switch on (a data URI of the file)', { skip: SKIP_NO_MARKS }, () => {
  const neo = readFileSync(NEO4J_LOGO, 'utf8');
  const errors = plant({ 'assets/main-AAAAAAAA.js': `const n={src:"data:image/svg+xml;charset=utf-8,${encodeURIComponent(neo)}"};import("./explore-CCCCCCCC.js");` });
  assert.ok(errors.some((e) => e === 'brand: assets/main-AAAAAAAA.js holds the path data of web/src/pages/landing/logos/neo4j-logo.svg'), JSON.stringify(errors));
});

test('brand: FAILS on the Neo4j logo name and the retired pixel logomark (the two strings no build may hold)', () => {
  const cases = {
    'the Neo4j logo (its file name)': '"Logo_FullColor_RGB_TransBG.svg"',
    'the retired Relate pixel logomark': '<path d="M3 0h6v1h-6zM2 1h8v1h-8z"/>',
  };
  for (const [what, body] of Object.entries(cases)) {
    const errors = plant({ 'assets/explore-CCCCCCCC.js': `export const e=${JSON.stringify(body)};` });
    assert.ok(errors.includes(`brand: assets/explore-CCCCCCCC.js holds ${what}`), `${what}: ${JSON.stringify(errors)}`);
  }
});

test('brand: with the brand folder gone the fixed signatures still hold (no mark file is needed to see the Neo4j logo name or the retired logomark)', () => {
  const dir = makeDist({ 'assets/explore-CCCCCCCC.js': 'export const e="neo4j-logo.svg",m="M3 0h6v1h-6zM2 1h8v1h-8z";' });
  try {
    assert.deepEqual(loadMarks({ brandDir: join(dir, 'no-such-folder'), extra: [] }), []);
    const errors = analyzeBrand(dir, []);
    assert.ok(errors.some((e) => e.includes('the Neo4j logo (its file name)')), JSON.stringify(errors));
    assert.ok(errors.some((e) => e.includes('the retired Relate pixel logomark')), JSON.stringify(errors));
  } finally {
    cleanup(dir);
  }
});

test('brand: checkBundle runs the brand check by default, and the CLI fails a planted dist with FAIL brand lines', { skip: SKIP_NO_MARKS }, () => {
  const bad = makeDist({ 'brand-neo4j/SOURCES.json': brandFile('SOURCES.json') });
  const good = makeDist(goodShipped());
  const emptySrc = makeSrc({});
  try {
    assert.ok(checkBundle({ dist: bad, src: emptySrc }).errors.some((e) => e.startsWith('brand: ')));
    assert.deepEqual(checkBundle({ dist: good, src: emptySrc }).errors, []);
    const script = join(here, 'check-bundle.mjs');
    const no = spawnSync(process.execPath, [script, '--dist', bad, '--src', emptySrc], { encoding: 'utf8' });
    assert.equal(no.status, 1);
    assert.match(no.stderr, /FAIL brand: brand-neo4j\/SOURCES\.json is a file from web\/brand-neo4j\//);
    const ok = spawnSync(process.execPath, [script, '--dist', good, '--src', emptySrc], { encoding: 'utf8' });
    assert.equal(ok.status, 0, ok.stderr);
    assert.match(ok.stdout, /check-bundle: brand: 7 mark files and 3 signatures, 0 found/);
  } finally {
    cleanup(bad);
    cleanup(good);
    cleanup(emptySrc);
  }
});

test('brand (D-59): the word Archie is no signature any more (register data and code pass); a copy of a mark under data/ still fails by its bytes or name', { skip: SKIP_NO_MARKS }, () => {
  // made-up rows only: no real register name is copied into a test
  const rows = JSON.stringify({ nodes: [{ id: 'p-test-1', kind: 'person', name: 'Archie Q.' }, { id: 'c-test-1', kind: 'company', name: "ARCHIE'S TEST BAKERY LTD" }] });
  assert.deepEqual(plant({ 'data/uk/graph.json': rows, 'data/demo/people-ZZZZZZZZ.json': rows, 'data/uk/archie-q.json': rows, 'assets/explore-CCCCCCCC.js': 'export const n="Archie";' }), []);
  const data = plant({ 'data/uk/c.webp': brandFile('archie-relate-laptop.webp'), 'data/uk/d.json': '{"f":"Logo_FullColor_RGB_TransBG.svg"}' });
  assert.ok(data.includes('brand: data/uk/c.webp has the bytes of web/brand-neo4j/archie-relate-laptop.webp'), JSON.stringify(data));
  assert.ok(data.includes('brand: data/uk/d.json holds the Neo4j logo (its file name)'), JSON.stringify(data));
});

test('brand: FAILS on any symlink in the dist (the walk reads plain files only, so a link would hide what it points at)', { skip: SKIP_NO_MARKS }, () => {
  const dir = makeDist();
  const target = mkdtempSync(join(tmpdir(), 'cb-link-'));
  try {
    writeFileSync(join(target, 'pic.webp'), brandFile('archie-relate-laptop.webp'));
    symlinkSync(join(target, 'pic.webp'), join(dir, 'pic.webp'));
    symlinkSync(target, join(dir, 'assets', 'linked'));
    const errors = analyzeBrand(dir, loadMarks());
    assert.ok(errors.includes('brand: pic.webp is a symlink (Vite never writes one; the gate reads plain files only)'), JSON.stringify(errors));
    assert.ok(errors.includes('brand: assets/linked is a symlink (Vite never writes one; the gate reads plain files only)'), JSON.stringify(errors));
  } finally {
    cleanup(dir);
    cleanup(target);
  }
});

// PAGES-1095: the Cloudflare Pages build (vite build --mode pages, --pages) has no key slot: no byok chunk, and no Anthropic host or x-api-key anywhere.
test('PAGES-1095: --pages passes a dist with no byok chunk and none of the key-slot texts', () => {
  const dir = makeDist();
  try { assert.deepEqual(analyzeDist(dir, { pages: true }).errors, []); } finally { cleanup(dir); }
});

test('PAGES-1095: --pages FAILS on a byok chunk, the Anthropic host or x-api-key in any file', () => {
  const cases = {
    'a byok chunk': [{ 'assets/main-AAAAAAAA.js': BYOK_MAIN, 'assets/byok-KKKKKKKK.js': BYOK_OK }, /byok chunk/],
    'the host in the main chunk': [{ 'assets/main-AAAAAAAA.js': 'export const h="https://api.anthropic.com";' }, /main-AAAAAAAA\.js holds the Anthropic API host/],
    'x-api-key in a lazy chunk': [{ 'assets/explore-CCCCCCCC.js': 'export const h="X-Api-Key";' }, /explore-CCCCCCCC\.js holds the x-api-key header/],
  };
  for (const [what, [over, re]] of Object.entries(cases)) {
    const dir = makeDist(over);
    try { assert.ok(analyzeDist(dir, { pages: true }).errors.some((e) => re.test(e)), `${what}: ${JSON.stringify(analyzeDist(dir, { pages: true }).errors)}`); } finally { cleanup(dir); }
  }
});
