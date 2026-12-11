// @vitest-environment node
import { expect, it } from 'vitest';
import { messageIssues, pickedFile } from './robustness-inputs';
import { bundleFixtures, originalBundle } from './rl-fixtures';

// The implementation brief places the .rl entry point beside readPack.ts.
// Align this adapter with the final pre-OPFS entry point if its API differs.
interface ReaderModule {
  readRlFile(file: ReturnType<typeof pickedFile>['file']): Promise<unknown>;
}
const loadReader = import.meta.glob<ReaderModule>('./readRl.ts')['./readRl.ts'];
// Build every fixture even on commits without the reader, so a broken fixture
// generator cannot silently pass as an unexercised assertion.
// DECISION (BUILD-RL-OPEN): the real manifest has no graph_bytes or node_count, so the two cases that invent them are not refusals; robustnessDecisions.test.ts pins that.
const fixtures = bundleFixtures.filter((fixture) => !fixture.id.startsWith('5-manifest-')).map((fixture) => ({ ...fixture, bundle: fixture.bytes() }));

const fileOf = (bytes: Buffer) => ({ ...pickedFile(bytes).file, name: 'synthetic.rl' });

it.skipIf(!loadReader).each(fixtures)('$id', async (fixture) => {
  const { readRlFile } = await loadReader!();
  expect(typeof readRlFile).toBe('function');
  await expect(readRlFile(fileOf(originalBundle()))).resolves.toBeDefined();

  const failure: unknown = await readRlFile(fileOf(fixture.bundle)).then(() => null, (error: unknown) => error);
  expect(failure, 'the bundle must be refused before OPFS or WASM open').toBeInstanceOf(Error);
  expect(failure).not.toBeInstanceOf(RangeError);
  expect(failure).not.toBeInstanceOf(SyntaxError);
  expect(failure).not.toBeInstanceOf(TypeError);
  const { message } = failure as Error;
  console.info('RL_OBSERVATION', JSON.stringify({ id: fixture.id, message }));
  expect(message).toBeTruthy();
  expect(messageIssues(message, fixture.marker ? [fixture.marker] : [])).toEqual({
    stack: false, path: false, inputBytes: false, tooLong: false,
  });
  if (fixture.conversion) expect(message).toContain('relate clone --to-snapshot-format json in.rl out.rl');
}, 8_000);
