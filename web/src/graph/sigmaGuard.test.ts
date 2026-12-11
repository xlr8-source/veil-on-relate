// A guard for the two places sigma's inside is patched (sigmaRenderer.ts: the edge-label face and the drag manager's graph). Both reach into
// sigma 4.0.6's internals, so a different version must fail HERE, loudly, instead of the patches quietly doing nothing.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(__dirname, '..', '..', 'node_modules', 'sigma');
const dist = join(root, 'dist');
const sigmaFiles = () => readdirSync(dist).filter((f) => /^sigma\.(esm|cjs\.dev)\.js$/.test(f)).concat(readdirSync(dist).filter((f) => /^factory-.*\.js$/.test(f)));
const source = () => sigmaFiles().map((f) => readFileSync(join(dist, f), 'utf8')).join('\n');

describe('sigma guard: the patched internals are the 4.0.6 ones', () => {
  it('the installed sigma is exactly 4.0.6, as package.json pins it', () => {
    const installed = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
    const pinned = JSON.parse(readFileSync(join(__dirname, '..', '..', 'package.json'), 'utf8')).dependencies.sigma;
    expect(pinned, 'package.json must pin sigma exactly').toBe('4.0.6');
    expect(installed, 'sigma changed: re-check fixEdgeLabelFont and the dragManager.graph patch in sigmaRenderer.ts, then update this guard').toBe('4.0.6');
  });
  it('the internals the patches touch are present in its dist', () => {
    const src = source();
    for (const name of ['edgeLabelProgram', 'defaultFontKey', 'registerFont', 'labelGlyphCache', 'dragManager']) {
      expect(src, `sigma 4.0.6 dist no longer mentions ${name}: the patch in sigmaRenderer.ts would do nothing`).toContain(name);
    }
  });
  it('the renderer still reads exactly those internals (so this guard covers what it patches)', () => {
    const own = readFileSync(join(__dirname, 'sigmaRenderer.ts'), 'utf8');
    for (const name of ['edgeLabelProgram', 'defaultFontKey', 'registerFont', 'labelGlyphCache', 'dragManager']) expect(own).toContain(name);
  });
});
