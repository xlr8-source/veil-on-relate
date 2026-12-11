// `make insights-check` in a source archive that has no web dependencies (U1 gap 4): it must print ONE line that names the install step, exit 1, and
// never throw (it used to die with a TypeError on the missing Vitest binary). The script is copied into a scratch tree shaped like an archive
// (web/e2e/insights-check.mjs, no web/node_modules), so the real node_modules never decides the result. Run with `npm --prefix web run test:node`.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const INSTALL = 'insights-check: FAIL, the web dependencies are not installed. Run `npm --prefix web ci` from the directory that holds the Makefile, then run `make insights-check` again.\n';

function archiveShape(t) {
  const root = mkdtempSync(join(tmpdir(), 'insights-check-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'web', 'e2e'), { recursive: true });
  const script = join(root, 'web', 'e2e', 'insights-check.mjs');
  copyFileSync(new URL('./insights-check.mjs', import.meta.url), script);
  return { root, script };
}

function runCheck({ root, script }) {
  const run = spawnSync(process.execPath, [script], { cwd: root, encoding: 'utf8' });
  assert.ifError(run.error);
  return run;
}

test('no web/node_modules: one line naming the install step, exit 1, no TypeError', (t) => {
  const run = runCheck(archiveShape(t));
  assert.equal(run.status, 1);
  assert.equal(run.stdout, INSTALL);
  assert.equal(run.stderr, '');
});

test('an empty web/node_modules (a half install) gets the same message', (t) => {
  const tree = archiveShape(t);
  mkdirSync(join(tree.root, 'web', 'node_modules', '.bin'), { recursive: true });
  const run = runCheck(tree);
  assert.equal(run.status, 1);
  assert.equal(run.stdout, INSTALL);
  assert.equal(run.stderr, '');
});

test('a Vitest binary that cannot start fails with one line and exit 1, not a TypeError', (t) => {
  const tree = archiveShape(t);
  const bin = join(tree.root, 'web', 'node_modules', '.bin');
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, 'vitest'), '#!/bin/sh\nexit 0\n');
  chmodSync(join(bin, 'vitest'), 0o644);   // present but not executable: spawn fails with EACCES
  const run = runCheck(tree);
  assert.equal(run.status, 1);
  assert.match(run.stdout, /^insights-check: FAIL, could not start Vitest \(.*EACCES\)\. Reinstall with `npm --prefix web ci`\.\n$/);
  assert.equal(run.stderr, '');
});
