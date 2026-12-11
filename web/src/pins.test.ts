import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { WEB, readJson } from './testing/contracts';

type Json = Record<string, any>;
const pkg = readJson(join(WEB, 'package.json')) as Json;
const lock = readJson(join(WEB, 'package-lock.json')) as Json;

describe('version pins', () => {
  it('the Relate WASM package is exactly 1.0.1 (no range)', () => {
    expect(pkg.dependencies['@relate/relate-wasm']).toBe('1.0.1');
  });

  it('the lockfile and the installed copy agree with the pin', () => {
    expect(lock.packages['node_modules/@relate/relate-wasm'].version).toBe('1.0.1');
    const installed = join(WEB, 'node_modules', '@relate', 'relate-wasm', 'package.json');
    expect(existsSync(installed), 'run npm --prefix web install').toBe(true);
    expect((JSON.parse(readFileSync(installed, 'utf-8')) as Json).version).toBe('1.0.1');
  });

  it('every direct dependency is an exact version: no ^, ~, range, tag or url', () => {
    const all = { ...pkg.dependencies, ...pkg.devDependencies, ...pkg.optionalDependencies } as Record<string, string>;
    expect(Object.keys(all).length).toBeGreaterThan(5);
    for (const [name, version] of Object.entries(all)) {
      expect(version, name).toMatch(/^\d+\.\d+\.\d+$/);
    }
  });

  it('the lockfile exists and names every direct dependency at the pinned version', () => {
    const all = { ...pkg.dependencies, ...pkg.devDependencies } as Record<string, string>;
    for (const [name, version] of Object.entries(all)) {
      expect(lock.packages[`node_modules/${name}`]?.version, name).toBe(version);
    }
  });

  it('Preact is the UI library: exact pin, and react and react-dom are not in the dependency tree', () => {
    expect(pkg.dependencies['preact']).toMatch(/^\d+\.\d+\.\d+$/);
    const banned = /(^|\/)(react|react-dom|react-is|scheduler|@types\/react|@types\/react-dom)$/;
    const names = Object.keys(lock.packages as Record<string, unknown>).map((p) => p.slice(p.lastIndexOf('node_modules/') + 'node_modules/'.length));
    expect(names.filter((n) => banned.test(n))).toEqual([]);
    for (const section of ['dependencies', 'devDependencies']) {
      for (const n of Object.keys(pkg[section] ?? {})) expect(banned.test(n), `${section}.${n}`).toBe(false);
    }
    expect(existsSync(join(WEB, 'node_modules', 'react')), 'run npm --prefix web ci').toBe(false);
    expect(existsSync(join(WEB, 'node_modules', 'react-dom'))).toBe(false);
  });
});
