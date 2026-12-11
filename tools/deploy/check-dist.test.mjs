// WRANGLER-PIN-2: nothing from tools/deploy (wrangler and its tree) ends up in the built site output. Fixtures are built in a temp folder.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test, { after } from 'node:test';
import { checkDist, deployOnlyNames } from './check-dist.mjs';

const root = mkdtempSync(join(tmpdir(), 'veil-checkdist-'));
after(() => rmSync(root, { recursive: true, force: true }));
let n = 0;
const site = (files) => {
  const dir = join(root, `d${n++}`);
  for (const [rel, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), body);
  }
  return dir;
};
const clean = { 'index.html': '<!doctype html><title>Relate</title>', 'assets/index-abc123.js': 'console.log("hi");\n//# sourceMappingURL=index-abc123.js.map', 'data/a.json': '{"x":1}' };

test('the deploy-only package names come from the deploy lockfile, minus the web lockfile', () => {
  const names = deployOnlyNames();
  for (const n of ['wrangler', 'workerd', 'miniflare', 'sharp']) assert.ok(names.has(n), n);
  assert.ok(!names.has('typescript') && !names.has('vite'));
});

test('a clean site folder passes', () => {
  assert.deepEqual(checkDist([site(clean)]).problems, []);
});

test('a node_modules folder in the output fails', () => {
  const r = checkDist([site({ ...clean, 'node_modules/x/index.js': '1' })]);
  assert.equal(r.problems.length, 1);
  assert.match(r.problems[0], /node_modules/);
});

test('a file or folder named after a deploy package fails', () => {
  assert.equal(checkDist([site({ ...clean, 'assets/workerd.js': '1' })]).problems.length, 1);
  assert.equal(checkDist([site({ ...clean, 'vendor/miniflare/a.txt': '1' })]).problems.length, 1);
  assert.equal(checkDist([site({ ...clean, 'wrangler.toml': 'name="x"' })]).problems.length, 1);
});

test('a file that mentions wrangler, workerd, miniflare, a deploy package path or tools/deploy fails', () => {
  for (const body of ['x /* wrangler */', 'see WORKERD', 'import "miniflare"', '//# sources: ../node_modules/youch/dist/a.js', 'tools/deploy/package.json']) {
    const r = checkDist([site({ ...clean, 'assets/other.js': body })]);
    assert.equal(r.problems.length, 1, body);
    assert.match(r.problems[0], /assets\/other\.js/);
  }
});

test('a binary file is scanned too (marker bytes inside binary)', () => {
  const r = checkDist([site({ ...clean, 'fonts/a.woff2': Buffer.concat([Buffer.from([0, 1, 2, 255]), Buffer.from('node_modules/wrangler/x'), Buffer.from([0, 9])]) })]);
  assert.equal(r.problems.length, 1);
});

test('--require: a missing folder fails; without it a missing folder is skipped and said', () => {
  const missing = join(root, 'nope');
  assert.equal(checkDist([missing], { require: true }).problems.length, 1);
  const r = checkDist([missing]);
  assert.deepEqual(r.problems, []);
  assert.deepEqual(r.checked, []);
  assert.deepEqual(r.skipped, [missing]);
});

test('every folder given is checked and the file count is reported', () => {
  const a = site(clean);
  const b = site({ ...clean, 'x/workerd': '1' });
  const r = checkDist([a, b]);
  assert.equal(r.problems.length, 1);
  assert.equal(r.checked.length, 2);
  assert.ok(r.files >= 6);
});
