import { tmpdir } from 'node:os';
import { describe, expect, it } from 'vitest';
import { nativeCli } from './nativeCli.testutil';

// F5: the strict parity gate (the caller passes strict = VEIL_PARITY_GATE === '1') must run the native store, through an absolute RELATE_CLI. A relative path would resolve
// from web/ and an unset one would fall back to the in-process store.
describe('nativeCli', () => {
  it('strict mode refuses an unset, empty or relative RELATE_CLI', () => {
    for (const cli of [undefined, '', 'relate', '../bin/relate']) {
      expect(() => nativeCli({ RELATE_CLI: cli }, true), String(cli)).toThrow(/absolute path/);
    }
  });
  it('strict mode refuses an absolute path that is not an executable file', () => {
    for (const cli of ['/nonexistent/relate', tmpdir()]) {
      expect(() => nativeCli({ RELATE_CLI: cli }, true), cli).toThrow(/cannot execute/);
    }
  });
  it('strict mode accepts an absolute executable file', () => {
    expect(nativeCli({ RELATE_CLI: process.execPath }, true)).toBe(process.execPath);
  });
  it('outside strict mode an unset RELATE_CLI selects the in-process store', () => {
    expect(nativeCli({}, false)).toBeUndefined();
  });
});
