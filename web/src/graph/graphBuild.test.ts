// S10: the measurement hooks (a window handle on sigma, a debug() that returns every position, hover and threshold switches,
// always-on counters) must not be in a production bundle. They live in bench.ts behind VITE_GRAPH_BENCH, a build-time flag.
// This builds what a page importing the graph panel would ship, twice: with the flag off (the site build) and on (the bench).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { build } from 'vite';
import { describe, expect, it } from 'vitest';
import { WEB } from '../testing/contracts';

const NAMES = ['__graphBench', '__GRAPH_DEBUG', '__sigma', '__NO_HOVER', '__LIVE_MAX', 'lastTickMs', 'dragStarts', 'dragMoves', 'attachBench', 'simNodeList', 'setLiveMaxForMeasurement'];

async function bundle(flag: boolean): Promise<string> {
  const before = process.env['VITE_GRAPH_BENCH'];
  if (flag) process.env['VITE_GRAPH_BENCH'] = '1';
  else delete process.env['VITE_GRAPH_BENCH'];
  try {
    const out = await build({
      configFile: false, root: WEB, logLevel: 'silent', mode: 'production',
      esbuild: { jsx: 'automatic', jsxImportSource: 'preact' },
      build: { write: false, minify: true, rollupOptions: { input: join(WEB, 'src', 'graph', 'testing', 'shipEntry.ts') } },
    });
    const outputs = (Array.isArray(out) ? out : [out]).flatMap((o) => ('output' in o ? o.output : []));
    return outputs.map((o) => (o.type === 'chunk' ? o.code : '')).join('\n');
  } finally {
    if (before === undefined) delete process.env['VITE_GRAPH_BENCH'];
    else process.env['VITE_GRAPH_BENCH'] = before;
  }
}

describe('the production bundle of the graph holds no debug hook', () => {
  it('has none of the hook names, but does hold the renderer (the scan is not vacuous)', async () => {
    const code = await bundle(false);
    expect(code).toContain('hideEdgesOnMove'); // the sigma renderer is in the bundle
    for (const n of NAMES) expect(code.includes(n), `${n} must not be in the production bundle`).toBe(false);
  }, 120000);

  it('the bench build does hold them (so the scan can see them)', async () => {
    const code = await bundle(true);
    expect(code).toContain('__graphBench');
  }, 120000);

  it('the source of the renderer and the view names no debug global', () => {
    for (const f of ['sigmaRenderer.ts', 'view.ts', 'types.ts', 'physics.ts']) {
      const text = readFileSync(join(WEB, 'src', 'graph', f), 'utf-8');
      for (const n of ['__GRAPH_DEBUG', '__NO_HOVER', '__LIVE_MAX', '__sigma', 'lastTickMs', 'dragStarts', 'dragMoves']) expect(text.includes(n), `${f} names ${n}`).toBe(false);
      expect(/\bdebug\s*[(?]/.test(text), `${f} declares a debug()`).toBe(false);
    }
  });
});
