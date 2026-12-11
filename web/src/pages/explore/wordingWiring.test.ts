// WOA-WORDING review MUST-1 and SHOULD-1: the owner's wording gate (scripts/check-wording.mjs, owner #381) cannot be switched off quietly.
// vitest only reads src/**, so the gate's own node tests run only through `test:node`, and on a fresh tree their real-dist tests skip (no
// dist built). Only the make targets that build a dist scan it without skipping, so their lines are pinned here, as wranglerPin.test.ts
// pins deploy-check (review N-1, plant M01):
//  - make web-build scans dist-site and dist-local, after both builds and before the site-output check;
//  - make web-public scans dist-public, the folder that gets deployed (SHOULD-1);
//  - make web-hosted scans dist-public too: the hosted build is the only one that holds the agent notices (SHOULD-1);
//  - npm run check:wording is the gate itself, test:node runs its tests, and make web-test runs test:node.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO, WEB } from '../../testing/contracts';

const mk = readFileSync(join(REPO, 'Makefile'), 'utf-8');
const pkg = JSON.parse(readFileSync(join(WEB, 'package.json'), 'utf-8')) as { scripts: Record<string, string> };
const recipe = (name: string) => (new RegExp(`^${name}:\\n((?:\\t.*\\n)+)`, 'm').exec(mk)?.[1] ?? '').trimEnd().split('\n');
const at = (lines: string[], re: RegExp) => lines.findIndex((l) => re.test(l));
const WORDING = (dists: string) => new RegExp(`^\\tPATH=\\$\\$HOME/\\.local/node/bin:\\$\\$PATH npm --prefix web run check:wording -- ${dists}$`);

describe('WOA-WORDING MUST-1, SHOULD-1: every make target that builds a dist runs the wording gate on it', () => {
  it('npm run check:wording is the gate, test:node runs its tests, and make web-test runs test:node', () => {
    expect(pkg.scripts['check:wording']).toBe('node scripts/check-wording.mjs');
    expect(pkg.scripts['test:node']!.split(/\s+/)).toContain('scripts/check-wording.test.mjs');
    expect(recipe('web-test').some((l) => /npm --prefix web run test:node(\s|$)/.test(l))).toBe(true);
  });
  it('make web-build: the gate reads dist-site and dist-local, after both builds and before the site-output check', () => {
    const r = recipe('web-build');
    const w = at(r, WORDING('--dist dist-site --dist dist-local'));
    expect(w, r.join('\n')).toBeGreaterThan(-1);
    expect(w).toBeGreaterThan(at(r, /run build:site$/));
    expect(w).toBeGreaterThan(at(r, /run build:local$/));
    expect(at(r, /run build:site$/)).toBeGreaterThan(-1);
    expect(at(r, /run build:local$/)).toBeGreaterThan(-1);
    expect(w).toBeLessThan(at(r, /node tools\/deploy\/check-dist\.mjs --require web\/dist-site$/));
  });
  for (const [target, build] of [['web-public', 'build:public'], ['web-hosted', 'build:hosted']] as const) {
    it(`make ${target}: the gate reads dist-public after ${build} and before the site-output check (the last line)`, () => {
      const r = recipe(target);
      const w = at(r, WORDING('--dist dist-public'));
      expect(w, r.join('\n')).toBeGreaterThan(-1);
      expect(at(r, new RegExp(`run ${build}$`))).toBeGreaterThan(-1);
      expect(w).toBeGreaterThan(at(r, new RegExp(`run ${build}$`)));
      expect(w).toBe(r.length - 2);
      expect(r.at(-1)).toMatch(/node tools\/deploy\/check-dist\.mjs --require web\/dist-public$/);
    });
  }
});
