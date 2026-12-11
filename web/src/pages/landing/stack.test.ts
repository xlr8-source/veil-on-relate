// The stack the Landing credits is a static list. This guard holds it to web/THIRD-PARTY.md (names and licences) and to package.json
// (every runtime dependency is listed), so the page cannot claim a licence the record does not hold.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { WEB, readJson } from '../../testing/contracts';
import { P } from '../shared/strings';
import { STACK } from './stack';

const md = readFileSync(join(WEB, 'THIRD-PARTY.md'), 'utf-8');
const runtime = md.slice(md.indexOf('## Runtime'), md.indexOf('## Build and test tools'));
const rows = new Map([...runtime.matchAll(/^\| (\S+) \| (\S+) \| ([^|]+?) \|$/gm)].map((m) => [m[1]!, m[3]!]));

describe('the Landing stack list against THIRD-PARTY.md', () => {
  it('reads the runtime table', () => {
    expect(rows.size).toBeGreaterThan(5);
  });
  it('every listed package is a runtime package with the same licence', () => {
    for (const s of STACK) expect(rows.get(s.name), s.name).toBe(s.licence);
  });
  it('every runtime dependency of package.json is listed', () => {
    const deps = Object.keys((readJson(join(WEB, 'package.json')) as { dependencies: Record<string, string> }).dependencies);
    expect(STACK.map((s) => s.name).sort()).toEqual([...deps].sort());
  });
  it('has no duplicates and a plain one-line description each', () => {
    expect(new Set(STACK.map((s) => s.name)).size).toBe(STACK.length);
    for (const s of STACK) expect(s.what).toMatch(/^[a-z][^.]*$/);
  });
  it('the fonts line names the three fonts and the licence that THIRD-PARTY.md records for them', () => {
    const fonts = md.slice(md.indexOf('## Fonts and brand files'));
    const line = P.landing.credits.fonts;
    const names = ['Figtree', 'Bricolage Grotesque', 'JetBrains Mono'];
    for (const n of names) {
      expect(line, n).toContain(n);
      expect(fonts, n).toMatch(new RegExp(`- ${n}[^\\n]*OFL-1\\.1|- ${n}[^\\n]*\\n?[^\\n]*OFL-1\\.1`));
    }
    expect(line).not.toContain('Instrument');
    expect(line).toContain('SIL Open Font Licence 1.1');
    expect(fonts).toContain('SIL Open Font Licence 1.1');
    expect(fonts).toContain('all three are SIL OFL 1.1');
  });

  it('scope is the truth (T7, M1): a "page" package is imported by the page code, a "later" package by nothing in it yet', () => {
    // The Relate worker modules (web/src/core/relate) are the only importers of relate-wasm. They are page code only once the shipped code starts
    // them, that is once a file outside the worker's own modules builds a Worker. Until then the package is not in the site bundle: scope 'later'.
    // The slice that adds the client (W3) flips scope to 'page' and the Landing wall (logos.ts, RV14) together; this test forces it.
    const src: string[] = [];
    const walk = (d: string) => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (/\.(ts|tsx)$/.test(n) && !/\.test\./.test(n) && !/\.testutil\./.test(n)) src.push(`${p}\n${readFileSync(p, 'utf-8')}`); } };
    walk(join(WEB, 'src'));
    const WORKER_OWN = /core\/relate\/(worker|exec|loader|cache)\.ts\n/;
    const rest = src.filter((f) => !WORKER_OWN.test(f)).join('\n');
    const workerSide = src.filter((f) => WORKER_OWN.test(f)).join('\n');
    const imported = (code: string, pkg: string) => new RegExp(`from '${pkg.replace(/[/@.-]/g, '\\$&')}(/[^']*)?'|import\\('${pkg.replace(/[/@.-]/g, '\\$&')}`).test(code);
    const shipped = /new Worker\(/.test(rest);
    for (const s of STACK) {
      if (s.name === '@relate/relate-wasm') continue;
      expect(imported(rest + workerSide, s.name), `${s.name} is ${s.scope}`).toBe(s.scope === 'page');
    }
    expect(imported(rest, '@relate/relate-wasm'), 'only the worker modules import relate-wasm').toBe(false);
    expect(imported(workerSide, '@relate/relate-wasm'), 'the worker modules do import it').toBe(true);
    expect(STACK.find((s) => s.name === '@relate/relate-wasm')?.scope, 'later until the shipped code starts the worker').toBe(shipped ? 'page' : 'later');
  });
});
