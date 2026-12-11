import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { readSiteFacts } from './site-facts.mjs';

const web = fileURLToPath(new URL('../', import.meta.url));
const repo = join(web, '..');
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

test('site facts come from the committed demo file, manifest, package and Makefile', () => {
  const facts = readSiteFacts(web);
  const database = join(web, 'public/data/demo/relate-demo.rl');
  const { nodes, rels } = readJson(join(repo, 'snapshots/demo/manifest.json')).counts;
  const targets = readFileSync(join(repo, 'Makefile'), 'utf8').split('\n')
    .flatMap((line) => {
      const colon = line.indexOf(':');
      const name = line.slice(0, colon);
      return colon > 0 && /^[a-z][a-z0-9-]*$/.test(name) ? [name] : [];
    });
  assert.deepEqual(facts.demoFile, {
    url: '/data/demo/relate-demo.rl',
    name: 'relate-demo.rl',
    bytes: statSync(database).size,
    sha256: createHash('sha256').update(readFileSync(database)).digest('hex'),
  });
  assert.deepEqual(facts.counts, {
    companies: nodes.Company, people: nodes.Person, entities: nodes.Entity, holdings: rels.CONTROLS,
  });
  assert.equal(facts.relate, readJson(join(web, 'package.json')).dependencies['@relate/relate-wasm']);
  assert.deepEqual(facts.makeTargets, [...new Set(targets)].sort());
  assert.deepEqual(facts.docs, {
    disclosure: existsSync(join(repo, 'docs/DISCLOSURE.md')),
    aiUse: existsSync(join(repo, 'docs/AI-USE.md')),
  });
});

test('a missing required file stops the build with its name', () => {
  const empty = mkdtempSync(join(tmpdir(), 'veil-site-facts-'));
  try {
    assert.throws(() => readSiteFacts(join(empty, 'web')), { name: 'Error', message: /relate-demo\.rl/ });
  } finally {
    rmSync(empty, { recursive: true, force: true });
  }
});
