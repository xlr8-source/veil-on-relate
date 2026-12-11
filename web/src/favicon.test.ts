// HOME-FIX-2: /favicon.ico was a 404 on the built site. FAVICON-BRAND: the tab icon is the approved VEIL brand favicon (dark rounded plate, white left half of the V, purple right half), a file of
// our own. Never a Neo4j logo and never a recoloured Relate lockup (D-59). The built index must reference it and the file must be in the dist.
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { build } from 'vite';
import { makeConfig } from '../vite.config';

const WEB = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (p: string) => readFileSync(p, 'utf8');
const dirs: string[] = [];
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

describe('favicon', () => {
  it('is the approved VEIL brand favicon: dark plate, white left half, purple right half, no Neo4j or Relate art', () => {
    const svg = read(join(WEB, 'public', 'favicon.svg'));
    expect(svg).toMatch(/<rect [^>]*fill="#0f0e13"/);
    expect(svg).toMatch(/<polygon fill="#ecebf0" points="[^"]+"\/>/);
    expect(svg).toMatch(/<polygon fill="#cf8ff5" points="[^"]+"\/>/);
    expect(svg).not.toMatch(/<path\b/);
    expect(svg).toMatch(/width="32" height="32" viewBox="0 0 32 32" role="img" aria-labelledby="vfs"><title id="vfs">VEIL<\/title>/);
    expect(svg).not.toMatch(/#16141b|#7a2fb0/i);
    const relate = read(join(WEB, 'brand-neo4j', 'relate-lockup-light.svg'));
    const first = /\sd="([^"]{20,})"/.exec(relate)![1]!.slice(0, 20);
    expect(svg).not.toContain(first);
    expect(svg).not.toMatch(/neo4j|relate/i);
  });

  it('both HTML entries reference it', () => {
    expect(read(join(WEB, 'index.html'))).toMatch(/<link rel="icon" type="image\/svg\+xml" href="\.\/favicon\.svg" \/>/);
    expect(read(join(WEB, 'app', 'index.html'))).toMatch(/<link rel="icon" type="image\/svg\+xml" href="\.\.\/favicon\.svg" \/>/);
  });

  it('a public build references it in index.html and ships the file', async () => {
    const out = mkdtempSync(join(tmpdir(), 'favicon-'));
    dirs.push(out);
    const cfg = makeConfig('public');
    await build({ ...cfg, configFile: false, logLevel: 'silent', build: { ...cfg.build, outDir: out, emptyOutDir: true } });
    expect(read(join(out, 'index.html'))).toMatch(/<link rel="icon" type="image\/svg\+xml" href="\.\/favicon\.svg"\s*\/?>/);
    expect(existsSync(join(out, 'favicon.svg'))).toBe(true);
  }, 120_000);
});
