// The hero's import graph holds two packages, preact (MIT) and force-graph (MIT, owner #703: the drag and the engine are a ready library's),
// and nothing else from node_modules. force-graph comes in through live.ts alone, so it stays in the hero's lazy chunk.
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const HERE = dirname(fileURLToPath(import.meta.url));
const sources = readdirSync(HERE).filter((f) => /\.(ts|tsx)$/.test(f) && !/\.test\.tsx?$/.test(f) && f !== 'fakes.ts');
const specifiers = (file: string): string[] =>
  [...readFileSync(join(HERE, file), 'utf-8').matchAll(/(?:from|import\()\s*['"]([^'"]+)['"]/g)].map((m) => m[1]!);

describe('what the hero imports', () => {
  it('has sources to read', () => {
    expect(sources.length).toBeGreaterThan(10);
  });
  it('is relative files, preact and preact/hooks, CSS, and force-graph in live.ts only: nothing else', () => {
    for (const f of sources) for (const s of specifiers(f)) {
      expect(s.startsWith('.') || s === 'preact' || s === 'preact/hooks' || (s === 'force-graph' && f === 'live.ts'), `${f}: ${s}`).toBe(true);
    }
  });
  it('live.ts is imported by start.ts alone, which the page loads by dynamic import', () => {
    const users = sources.filter((f) => specifiers(f).includes('./live'));
    expect(users).toEqual(['start.ts']);
    expect(specifiers('HomeHero.tsx')).toContain('./start');
    expect(sources.filter((f) => f !== 'HomeHero.tsx' && specifiers(f).includes('./start'))).toEqual([]);
  });
  it('never reaches into the Explore graph, the chat or the pages', () => {
    for (const f of sources) for (const s of specifiers(f)) expect(s, f).not.toMatch(/\.\.\/(graph|chat|pages|app|backend|genui|mascot)/);
  });
});
