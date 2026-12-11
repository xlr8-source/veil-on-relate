// PAGES-1095: the Cloudflare Pages mode of the one vite config: its own folder, and __PAGES__ true in it alone.
import { describe, expect, it } from 'vitest';
import { makeConfig } from '../vite.config';

describe('vite build --mode pages', () => {
  it('writes web/dist-pages and defines __PAGES__ true', () => {
    const cfg = makeConfig('pages');
    expect(cfg.build?.outDir).toBe('dist-pages');
    expect(cfg.define?.['__PAGES__']).toBe('true');
  });
  it('no other mode defines __PAGES__ true or changes its folder', () => {
    for (const [mode, dir] of [['site', 'dist-site'], ['public', 'dist-public'], ['local-app', 'dist-local']] as const) {
      const cfg = makeConfig(mode);
      expect(cfg.define?.['__PAGES__']).toBe('false');
      expect(cfg.build?.outDir).toBe(dir);
    }
  });
});
