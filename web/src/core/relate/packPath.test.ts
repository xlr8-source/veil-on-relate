// 17c RULING 1: the descriptor's pack.path may also be `blob:<origin>/<uuid>#store-<12 hex>.jsonl.gz` (a file the visitor picked, held by the tab
// as a blob URL). The shape is strict and anchored. The origin cannot be known to this pure parser: the worker compares it with its own (worker.test.ts).
import { describe, expect, it } from 'vitest';
import { parseDescriptor } from './protocol';
import descriptorJson from '../../../../contracts/examples/tab_store/descriptor.json';

const HEX = 'a1b2c3d4e5f6';
const SHA = `${HEX}${'0'.repeat(52)}`;
const UUID = '0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const TAIL = `store-${HEX}.jsonl.gz`;
const withPath = (path: string, sha = SHA) => ({ ...descriptorJson, pack: { ...descriptorJson.pack, path, raw_sha256: sha } });

describe('pack.path: the demo form and the blob form', () => {
  it('accepts the plain file name and a blob URL of the page with the store tail', () => {
    expect(parseDescriptor(withPath(TAIL)).pack.path).toBe(TAIL);
    expect(parseDescriptor(withPath(`blob:http://localhost:4955/${UUID}#${TAIL}`)).pack.path).toBe(`blob:http://localhost:4955/${UUID}#${TAIL}`);
    expect(parseDescriptor(withPath(`blob:https://veil.example/${UUID}#${TAIL}`)).pack.path).toContain('blob:https://veil.example/');
  });
  it('the tail hex must still be the first 12 of raw_sha256, in the blob form too', () => {
    expect(() => parseDescriptor(withPath(`blob:http://localhost:4955/${UUID}#${TAIL}`, `ffffffffffff${'0'.repeat(52)}`))).toThrow(/first 12/);
  });
  const REFUSED: [string, string][] = [
    ['an http address of another site', `http://evil.test/${TAIL}`],
    ['an https address of the same kind', `https://evil.test/${UUID}#${TAIL}`],
    ['a blob path with ..', `blob:http://localhost:4955/${UUID}/../x#${TAIL}`],
    ['a blob path with an encoded dot', `blob:http://localhost:4955/%2e%2e/${UUID}#${TAIL}`],
    ['a blob path with an encoded slash', `blob:http://localhost:4955/${UUID}%2fx#${TAIL}`],
    ['a blob without the store tail', `blob:http://localhost:4955/${UUID}`],
    ['a blob with an empty tail', `blob:http://localhost:4955/${UUID}#`],
    ['a blob with a wrong tail name', `blob:http://localhost:4955/${UUID}#other-${HEX}.jsonl.gz`],
    ['upper-case hex in the tail', `blob:http://localhost:4955/${UUID}#store-${HEX.toUpperCase()}.jsonl.gz`],
    ['a 13 hex tail', `blob:http://localhost:4955/${UUID}#store-${HEX}0.jsonl.gz`],
    ['a second #', `blob:http://localhost:4955/${UUID}#${TAIL}#${TAIL}`],
    ['a query', `blob:http://localhost:4955/${UUID}?x=1#${TAIL}`],
    ['a path that is not a uuid', `blob:http://localhost:4955/not-a-uuid#${TAIL}`],
    ['a user name in the origin', `blob:http://me@localhost:4955/${UUID}#${TAIL}`],
    ['a javascript: URL', `javascript:alert(1)//#${TAIL}`],
    ['a data: URL', `data:text/plain,x#${TAIL}`],
    ['a file: URL', `file:///etc/passwd#${TAIL}`],
    ['a blob of a file: origin', `blob:file:///${UUID}#${TAIL}`],
    ['text before the blob', ` blob:http://localhost:4955/${UUID}#${TAIL}`],
    ['text after the tail', `blob:http://localhost:4955/${UUID}#${TAIL}x`],
    ['a line feed at the end', `blob:http://localhost:4955/${UUID}#${TAIL}\n`],
  ];
  for (const [name, path] of REFUSED) {
    it(`refuses ${name}`, () => {
      expect(() => parseDescriptor(withPath(path))).toThrow(/pack\.path/);
    });
  }
});
