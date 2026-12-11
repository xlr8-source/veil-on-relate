import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer, type ViteDevServer } from 'vite';
import { CONTRACTS, REPO, WEB } from '../testing/contracts';

// The dev server may serve web/ and contracts/ over /@fs/ and nothing else in the repo: the repo root will hold the install token.
describe('dev server file access', () => {
  let server: ViteDevServer;
  let base = '';
  beforeAll(async () => {
    server = await createServer({
      configFile: join(WEB, 'vite.config.ts'),
      logLevel: 'silent',
      server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false, watch: null },
    });
    await server.listen();
    const addr = server.httpServer?.address();
    if (!addr || typeof addr === 'string') throw new Error('no dev server address');
    base = `http://127.0.0.1:${addr.port}`;
  });
  afterAll(async () => {
    await server?.close();
  });

  const status = async (abs: string) => (await fetch(`${base}/@fs${abs}`)).status;

  it('serves the contracts file the app imports and a file under web/', async () => {
    expect(await status(join(CONTRACTS, 'product.json'))).toBe(200);
    expect(await status(join(WEB, 'package.json'))).toBe(200);
  });

  it('refuses repo files outside web/ and contracts/', async () => {
    for (const f of ['README.md', 'pyproject.toml', 'Makefile', 'tests/test_ui_schema.py', '.gitignore']) {
      expect(await status(join(REPO, f)), f).toBe(403);
    }
  });
});
