// @vitest-environment node
// The decisions of BUILD-RL-OPEN on the Codex file robustness findings, each pinned (reports/BUILD-RL-OPEN-1127.md, section Robustness),
// plus the three minimum fixes at the reader level and the UI bar for every refusal line (owner #706: plain words, a fix, no echoed input).
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { PackFileError, readPackFile } from './readPack';
import { readRlFile, startsLikeRl } from './readRl';
import { BYOD } from './strings';
import { bundleFixtures } from './rl-fixtures';
import { tiny, gz, fileOf } from './byod.testutil';

const lines = tiny.raw.trimEnd().split('\n');
const refused = (text: string | Uint8Array) => readPackFile(fileOf(typeof text === 'string' ? gz(text) : text)).then(() => null, (e: unknown) => (e as Error).message);

describe('decisions', () => {
  it('several gzip members are refused: browsers differ on how many they read and make pack writes one', async () => {
    const parts = Buffer.concat([lines.slice(0, 10), lines.slice(10)].map((p) => gzipSync(`${p.join('\n')}\n`)));
    expect(await refused(new Uint8Array(parts))).toBe(BYOD.file.parts);
    expect(await refused(gz(tiny.raw))).toBeNull();            // the same text in one member opens
  });
  it('a row line over 16 KiB is refused before it is parsed: a real row is under 1 KB, and one cap also bounds a single stored string', async () => {
    const long = lines[0]!.replace('{', `{"pad":"${'x'.repeat(16_400)}",`);
    expect(await refused([long, ...lines.slice(1)].join('\n') + '\n')).toBe(BYOD.file.lineTooLong(1));
    const fine = lines[0]!.replace('{', `{"pad":"${'x'.repeat(100)}",`);
    expect(await refused([fine, ...lines.slice(1)].join('\n') + '\n')).not.toBe(BYOD.file.lineTooLong(1));
  });
  it('a repeated key is accepted, the last one wins: the tab and the worker both read it the same way, so nothing is hidden', async () => {
    const dup = lines[0]!.replace('{', '{"name":"First copy",');
    const picked = await readPackFile(fileOf(gz([dup, ...lines.slice(1)].join('\n') + '\n')));
    expect(picked.descriptor.counts).toEqual(tiny.counts);
  });
  it('a manifest field the real manifest does not have (graph_bytes, node_count) is ignored: nothing to check, no dead rule', async () => {
    for (const f of bundleFixtures.filter((x) => x.id.startsWith('5-manifest-'))) {
      expect(await readRlFile(fileOf(new Uint8Array(f.bytes()), 'x.rl')).then((r) => r.descriptor.pack.path.endsWith('.rl'))).toBe(true);
    }
  });
});

describe('the three minimum fixes', () => {
  it('more than 100,000 rows are refused before any row is parsed, with the words', async () => {
    expect(await refused('["Company",{}]\n'.repeat(100_001))).toBe(BYOD.file.tooManyRows);
  });
  it('text-direction marks are refused whether raw or written as a JSON escape', async () => {
    const withName = (json: string) => [lines[0]!.replace(/"name":"[^"]*"/, () => `"name":${json}`), ...lines.slice(1)].join('\n') + '\n';
    expect(await refused(withName('"East ‮Lab"'))).toBe(BYOD.file.hiddenMarks(1));
    expect(await refused(withName('"East \\u202eLab"'))).toBe(BYOD.file.hiddenMarks(1));
    expect(await refused(withName('"East ⁧Lab"'))).toBe(BYOD.file.hiddenMarks(1));
    expect(await refused(withName('"\u0645\u062D\u0645\u062F"'))).toBeNull();      // plain right-to-left text is fine
  });
  it('a refusal never carries a key or any other text of the file', async () => {
    for (const key of ['__proto__', 'constructor', '/synthetic/private/column', 'k:person-key']) {
      const m = await refused([lines[0]!.replace('{', `{${JSON.stringify(key)}:"v",`), ...lines.slice(1)].join('\n') + '\n');
      expect(m).toBeTruthy();
      expect(m).not.toContain(key);
    }
  });
});

describe('routing', () => {
  const sized = (name: string, size: number) => ({ name, size, arrayBuffer: async () => { throw new Error('read'); } });
  it('a file over the pack cap that is not named .rl is never read; a .rl one still is sniffed', async () => {
    expect(await startsLikeRl(sized('big.jsonl.gz', 3 * 1024 * 1024))).toBe(false);
    await expect(startsLikeRl(sized('big.rl', 3 * 1024 * 1024))).rejects.toThrow('read');
  });
});

describe('the UI bar for refusal lines', () => {
  const fixed = Object.entries(BYOD.file).filter(([, v]) => typeof v === 'string') as [string, string][];
  const made: [string, string][] = [
    ['notLines', BYOD.file.notLines(12)], ['invalid', BYOD.file.invalid('Pack line 3 Company: has a property the tab does not use')],
    ['lineTooLong', BYOD.file.lineTooLong(7)], ['hiddenMarks', BYOD.file.hiddenMarks(7)],
  ];
  it.each([...fixed, ...made, ['startFailed', BYOD.startFailed]])('%s: short, plain, no dash, no stack, no path', (_name, m) => {
    expect(m.length).toBeLessThanOrEqual(180);
    expect(m).not.toMatch(/[–—]/);
    expect(m).not.toMatch(/\bat \S+\(|\w+Error\b|\bfile:\/\/|\/\w+\/\w+/);
    expect(m).toMatch(/\.$/);
  });
  it.each([...fixed, ...made, ['startFailed', BYOD.startFailed]])('%s names the next step', (_name, m) => {
    expect(m).toMatch(/\b(Run|Make|Open|Remove|Save|Try)\b/);
  });
});
