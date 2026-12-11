// FX0: both builds wire #/explore to the 5k demo world. Built in memory (nothing written), with the real config: the app entry (the chunk
// that holds src/main.tsx, and every chunk it imports or loads later) must reach web/public/data/demo/graph.json, and must carry the demo
// store's fingerprint (the Health the door gives). On main before FX0 only the bench entry reached the demo graph, and the app carried the
// 6-company hand fixture alone.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'vite';
import { describe, expect, it } from 'vitest';
import { makeConfig } from '../../vite.config';
import { REPO, WEB } from '../testing/contracts';

interface Chunk { type: string; fileName: string; code: string; imports: string[]; dynamicImports: string[]; moduleIds: string[] }

async function chunks(mode: 'site' | 'local-app'): Promise<Chunk[]> {
  const cfg = makeConfig(mode);
  const out = (await build({ ...cfg, logLevel: 'silent', configFile: false, build: { ...cfg.build, write: false, emptyOutDir: false } })) as unknown;
  return (Array.isArray(out) ? out : [out]).flatMap((o) => (o as { output: Chunk[] }).output).filter((c) => c.type === 'chunk');
}

/** The chunks the app can load: the ones holding src/main.tsx, then their static and dynamic imports, transitively. */
function fromApp(all: Chunk[]): Chunk[] {
  const byName = new Map(all.map((c) => [c.fileName, c]));
  const main = resolve(WEB, 'src', 'main.tsx');
  const todo = all.filter((c) => c.moduleIds.includes(main));
  const seen = new Map<string, Chunk>();
  while (todo.length) {
    const c = todo.pop()!;
    if (seen.has(c.fileName)) continue;
    seen.set(c.fileName, c);
    for (const n of [...c.imports, ...c.dynamicImports]) { const next = byName.get(n); if (next) todo.push(next); }
  }
  return [...seen.values()];
}

const DEMO_GRAPH = resolve(WEB, 'public', 'data', 'demo', 'graph.json');
const DEMO_SHA = createHash('sha256').update(readFileSync(join(REPO, 'snapshots', 'demo', 'manifest.json'))).digest('hex');

describe('#/explore on both builds draws the demo world', () => {
  for (const mode of ['site', 'local-app'] as const) {
    it(`${mode}: the app entry reaches the demo graph and carries the demo store fingerprint`, async () => {
      const all = await chunks(mode);
      const app = fromApp(all);
      expect(app.length, 'the chunk that holds src/main.tsx').toBeGreaterThan(0);
      expect(app.some((c) => c.moduleIds.includes(DEMO_GRAPH)), 'a chunk the app loads holds web/public/data/demo/graph.json').toBe(true);
      expect(app.some((c) => c.code.includes(DEMO_SHA)), 'the app carries the demo store fingerprint').toBe(true);
      // reaching the files is not enough (the door can hold both worlds): the entry must ask for the demo one
      const entry = app.filter((c) => c.moduleIds.includes(resolve(WEB, 'src', 'main.tsx')));
      expect(entry.some((c) => /\bdataset:\s*"demo"/.test(c.code)), 'main.tsx asks the fixture door for the demo world').toBe(true);
    }, 120_000);
  }
});
