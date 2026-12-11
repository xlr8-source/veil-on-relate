import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

// The hosted door (backend/hosted.ts and the agent client it pulls in) is loaded on demand by main.tsx, so the door turn URL lives in
// the hosted chunk only (check-bundle.mjs --hosted). A static import of it from the page code folds it back into the main chunk.
const HERE = dirname(fileURLToPath(import.meta.url));

describe('Explore page code does not import the hosted door statically', () => {
  it('runExample.ts imports nothing from backend/hosted (waitForTab lives in relate/tabWait.ts)', () => {
    const src = readFileSync(join(HERE, 'runExample.ts'), 'utf-8');
    const from = [...src.matchAll(/from\s+'([^']+)'/g)].map((m) => m[1]!);
    expect(from.filter((p) => /backend\/hosted(kit)?$/.test(p))).toEqual([]);
    expect(from).toContain('../../relate/tabWait');
  });
});
