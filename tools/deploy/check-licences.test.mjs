// The deploy tool's own licence check (WRANGLER-PIN-2): the real lockfile passes, the 16 named dev-only exceptions are allowed by name AND
// licence, and anything new fails. Run: node --test tools/deploy/check-licences.test.mjs (or `make deploy-check`).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { EXCEPTIONS, checkLockfile, licenceAllowed } from './check-licences.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const real = JSON.parse(readFileSync(join(here, 'package-lock.json'), 'utf-8'));
const plant = (name, license, version = '1.0.0') => ({
  ...real,
  packages: { ...real.packages, [`node_modules/${name}`]: { version, license, resolved: `https://registry.npmjs.org/${name}/-/x-${version}.tgz` } },
});

test('the exception list is exactly the 16 named packages: 14 @img/sharp*, @speed-highlight/core, tslib', () => {
  const names = Object.keys(EXCEPTIONS);
  assert.equal(names.length, 16);
  assert.equal(names.filter((n) => n.startsWith('@img/sharp')).length, 14);
  assert.ok(names.includes('@speed-highlight/core') && names.includes('tslib'));
  assert.equal(EXCEPTIONS['tslib'], '0BSD');
  assert.equal(EXCEPTIONS['@speed-highlight/core'], 'CC0-1.0');
  assert.equal(names.filter((n) => EXCEPTIONS[n].includes('LGPL')).length, 14);
});

test('the real lockfile passes, and uses only exceptions that are in the list', () => {
  const r = checkLockfile(real);
  assert.deepEqual(r.bad, []);
  assert.ok(r.total > 20, `only ${r.total} packages`);
  assert.ok(r.excepted.includes('tslib'));
  assert.ok(r.excepted.every((n) => n in EXCEPTIONS));
});

test('the licence expression rules match the web gate', () => {
  for (const ok of ['MIT', 'Apache-2.0', 'BSD-3-Clause', 'ISC', '(MIT OR GPL-3.0)', 'MIT AND ISC', 'MIT OR Apache-2.0', '((MIT))']) assert.equal(licenceAllowed(ok), true, ok);
  for (const no of ['0BSD', 'CC0-1.0', 'LGPL-3.0-or-later', 'GPL-3.0', 'MIT AND GPL-3.0', '(MIT', 'MIT)', 'MIT OR', 'MIT ISC', '', undefined]) assert.equal(licenceAllowed(no), false, String(no));
});

test('a planted new package with a refused licence fails, and is named', () => {
  const r = checkLockfile(plant('left-pad-gpl', 'GPL-3.0'));
  assert.equal(r.bad.length, 1);
  assert.match(r.bad[0], /left-pad-gpl@1\.0\.0 GPL-3\.0/);
});

test('a planted package with no licence field fails closed', () => {
  assert.equal(checkLockfile(plant('no-licence-pkg', undefined)).bad.length, 1);
});

test('a planted 0BSD or CC0 package is not an exception (exceptions are by name only)', () => {
  assert.equal(checkLockfile(plant('other-0bsd', '0BSD')).bad.length, 1);
  assert.equal(checkLockfile(plant('other-cc0', 'CC0-1.0')).bad.length, 1);
});

test('a planted lookalike @img package fails (no prefix wildcard)', () => {
  assert.equal(checkLockfile(plant('@img/sharp-libvips-evil', 'LGPL-3.0-or-later')).bad.length, 1);
  assert.equal(checkLockfile(plant('@img/sharp-libvips-linux-x64-extra', 'LGPL-3.0-or-later')).bad.length, 1);
});

test('a named exception whose licence changed fails (name and licence must both match)', () => {
  assert.equal(checkLockfile(plant('tslib', 'GPL-3.0', '9.9.9')).bad.length, 1);
  assert.equal(checkLockfile(plant('@speed-highlight/core', 'AGPL-3.0', '9.9.9')).bad.length, 1);
  assert.equal(checkLockfile(plant('@img/sharp-libvips-linux-x64', 'GPL-3.0-or-later', '9.9.9')).bad.length, 1);
});

test('a nested copy of a package is judged by its name too', () => {
  const lock = { packages: { '': {}, 'node_modules/a/node_modules/tslib': { version: '1.0.0', license: '0BSD' }, 'node_modules/a/node_modules/evil': { version: '1.0.0', license: 'GPL-3.0' } } };
  const r = checkLockfile(lock);
  assert.equal(r.bad.length, 1);
  assert.match(r.bad[0], /evil/);
});
