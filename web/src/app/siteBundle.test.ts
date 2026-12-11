// The site build is a static page: it must hold no settings route and no password input. Built in memory (nothing written), with the real config.
import { build } from 'vite';
import { describe, expect, it } from 'vitest';
import { makeConfig } from '../../vite.config';

async function files(mode: 'site' | 'local-app'): Promise<{ name: string; code: string }[]> {
  const out = (await build({ ...makeConfig(mode), logLevel: 'silent', configFile: false, build: { ...makeConfig(mode).build, write: false, emptyOutDir: false } })) as unknown;
  const outputs = (Array.isArray(out) ? out : [out]).flatMap((o) => (o as { output: { fileName: string; type: string; code?: string; source?: string | Uint8Array }[] }).output);
  return outputs
    .filter((f) => /\.(js|html|css)$/.test(f.fileName))
    .map((f) => ({ name: f.fileName, code: f.type === 'chunk' ? f.code! : typeof f.source === 'string' ? f.source : Buffer.from(f.source!).toString('utf-8') }));
}

describe('the site build', () => {
  it('holds no /api/settings string and no password input, in any file', async () => {
    const built = await files('site');
    expect(built.length).toBeGreaterThan(2);
    for (const f of built) {
      expect(f.code, f.name).not.toContain('/api/settings');
      expect(f.code, f.name).not.toMatch(/type=["']password["']|type:\s*["']password["']/);
    }
  }, 60_000);

  it('holds no price, waitlist or buy control in any script or page', async () => {
    const built = await files('site');
    for (const f of built.filter((x) => /\.(js|html)$/.test(x.name))) expect(f.code, f.name).not.toMatch(/waitlist|data-control=["']buy|add to cart/i);
  }, 60_000);
});
