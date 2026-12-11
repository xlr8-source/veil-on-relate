import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

const readJson = (path) => JSON.parse(readFileSync(path, 'utf8'));

export function readSiteFacts(webRoot) {
  const repo = resolve(webRoot, '..');
  const name = 'relate-demo.rl';
  const url = `/data/demo/${name}`;
  const database = resolve(webRoot, `public${url}`);
  const bytes = statSync(database).size;
  const sha256 = createHash('sha256').update(readFileSync(database)).digest('hex');
  const { nodes, rels } = readJson(resolve(repo, 'snapshots/demo/manifest.json')).counts;
  const { dependencies } = readJson(resolve(webRoot, 'package.json'));
  const makefile = readFileSync(resolve(repo, 'Makefile'), 'utf8');
  const makeTargets = [...new Set([...makefile.matchAll(/^([a-z][a-z0-9-]*):/gm)].map((match) => match[1]))].sort();

  return {
    demoFile: { url, name, bytes, sha256 },
    counts: { companies: nodes.Company, people: nodes.Person, entities: nodes.Entity, holdings: rels.CONTROLS },
    relate: dependencies['@relate/relate-wasm'],
    makeTargets,
    docs: {
      disclosure: existsSync(resolve(repo, 'docs/DISCLOSURE.md')),
      aiUse: existsSync(resolve(repo, 'docs/AI-USE.md')),
    },
  };
}

export function readByodData(webRoot) {
  const schema = resolve(webRoot, '../contracts/byod_schema.json');
  const starter = resolve(webRoot, 'public/data/starter/starter.json');
  if (!existsSync(schema) && !existsSync(starter)) return null;
  return { schema: readJson(schema), starter: readJson(starter) };
}
