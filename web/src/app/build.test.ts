import { describe, expect, it } from 'vitest';
import { makeConfig } from '../../vite.config';

describe('two build targets', () => {
  const site = makeConfig('site');
  const local = makeConfig('local-app');

  it('write to different folders, both ignored by git', () => {
    expect(site.build?.outDir).toBe('dist-site');
    expect(local.build?.outDir).toBe('dist-local');
  });

  it('carry a TARGET flag so the site build can drop settings code', () => {
    expect(site.define?.['__TARGET__']).toBe('"site"');
    expect(local.define?.['__TARGET__']).toBe('"local"');
  });

  it('build both HTML entries: the landing and the app shell', () => {
    for (const c of [site, local]) {
      const input = (c.build?.rollupOptions?.input ?? {}) as Record<string, string>;
      expect(Object.keys(input).sort()).toEqual(['app', 'bench', 'landing']);
      expect(input['landing']).toMatch(/index\.html$/);
      expect(input['app']).toMatch(/app[\\/]index\.html$/);
      expect(input['bench']).toMatch(/bench[\\/]index\.html$/);
    }
  });

  it('the dev server and every other mode default to the site target', () => {
    expect(makeConfig('development').define?.['__TARGET__']).toBe('"site"');
    expect(makeConfig('test').define?.['__TARGET__']).toBe('"site"');
  });
});

describe('target flag at run time', () => {
  it('is "site" under the test runner, so local-only code stays out unless a local build asks for it', async () => {
    const { TARGET, IS_LOCAL } = await import('./target');
    expect(TARGET).toBe('site');
    expect(IS_LOCAL).toBe(false);
  });
});
