import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const SRC = dirname(fileURLToPath(import.meta.url));
const SELF = join(SRC, 'naming.test.ts');
const TEXT = /\.(ts|tsx|json|css|html|md)$/;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? files(full) : [full];
  });
}

describe('naming rule: the feature is "Ultimate beneficial owners"', () => {
  it('no file under web/src says "powerful" (fixtures, chips, strings, comments)', () => {
    const hits = files(SRC)
      .filter((f) => TEXT.test(f) && f !== SELF)
      .filter((f) => /powerful/i.test(readFileSync(f, 'utf-8')))
      .map((f) => relative(SRC, f));
    expect(hits).toEqual([]);
  });

  it('the scan sees the fixtures (it is not scanning an empty folder)', () => {
    expect(files(join(SRC, 'fixtures')).length).toBeGreaterThan(5);
  });
});
