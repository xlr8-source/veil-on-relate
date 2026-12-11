import { gzipSync } from 'node:zlib';
import { tiny } from './byod.testutil';
import { PACK_LIMITS } from './schemaCheck.mjs';

const MiB = 1024 * 1024;
const raw = tiny.raw;
const lines = raw.trimEnd().split('\n');
const firstCompany = lines[0]!;
const firstControl = lines.findIndex((line) => line.startsWith('["CONTROLS",'));
const rawLine = (index: number, line: string) => {
  const changed = [...lines];
  changed[index] = line;
  return `${changed.join('\n')}\n`;
};
const name = (json: string) => rawLine(0, firstCompany.replace(/"name":"[^"]*"/, () => `"name":${json}`));
const key = (jsonKey: string) => rawLine(0, firstCompany.replace('{', () => `{${jsonKey}:"fixture-value",`));
const strength = (token: string) => rawLine(firstControl, lines[firstControl]!.replace(/"strength":\d+/, `"strength":${token}`));
const markers = {
  filename: '/synthetic-fixtures/private-name.jsonl.gz',
  pathKey: '/synthetic-fixtures/private-column',
  longKey: 'unrecognized-column-' + 'x'.repeat(180),
  value: 'fixture-value',
  readError: 'SYNTHETIC_READ_ERROR',
};

export const gzip = (bytes: string | Uint8Array) => gzipSync(bytes, { level: 1 });
const valid = gzip(raw);
const withBadHeader = () => {
  const bytes = Buffer.from(valid);
  bytes[2] = 7;
  return bytes;
};
const splitIntoMembers = () => {
  const chunks = [lines.slice(0, 10), lines.slice(10, 30), lines.slice(30)];
  return Buffer.concat(chunks.map((chunk) => gzip(`${chunk.join('\n')}\n`)));
};
const invalidUtf8 = () => gzip(Buffer.concat([Buffer.from(raw.slice(0, 25)), Buffer.from([0xc3, 0x28]), Buffer.from(raw.slice(25))]));
const missingTarget = () => {
  const row = lines[firstControl]!.replace(/"dst":"[^"]*"/, '"dst":"c:ZZ999999"');
  if (row === lines[firstControl] || raw.includes('c:ZZ999999')) throw new Error('Missing-target fixture is invalid');
  return gzip(rawLine(firstControl, row));
};

const messages = {
  size: 'That file is over 2 MB. Make a smaller pack with make pack.',
  expanded: 'That file unpacks to more than 8 MB, so it was not opened. Make a smaller pack with make pack.',
  header: 'That is not a pack file or a Relate file. Open a .rl file saved as JSON, or the .jsonl.gz file that make pack writes.',   // BUILD-RL-OPEN: the picker now takes .rl, so the words say both
  text: 'That file does not unpack to readable text, so it was not opened. Make the pack again with make pack.',
  line: (n: number) => `That is not a pack file: line ${n} is not a pack line. Make the pack again with make pack.`,
  start: 'Relate could not open that file. The demo is still loaded. Save the file again and try once more.',
};

export interface Input {
  id: string;
  bytes(): Buffer;
  expected: 'refused' | 'accepted';
  message?: string;
  inputBytes?: string[];
  reads?: number;
  readError?: boolean;
  build?: boolean;
  replacing?: boolean;
}

export const inputs: Input[] = [
  { id: '1-size', bytes: () => Buffer.alloc(PACK_LIMITS.gzBytes + 1), expected: 'refused', message: messages.size, reads: 0 },
  { id: '1-expanded', bytes: () => gzip(Buffer.alloc(32 * MiB, 0x20)), expected: 'refused', message: messages.expanded },
  { id: '2-truncated', bytes: () => valid.subarray(0, -5), expected: 'refused', message: messages.text },
  { id: '2-header', bytes: withBadHeader, expected: 'refused', message: messages.header },
  { id: '2-trailing', bytes: () => Buffer.concat([valid, Buffer.from('FIXTURE_TRAILING_BYTES')]), expected: 'refused', inputBytes: ['FIXTURE_TRAILING_BYTES'] },
  { id: '2-members', bytes: splitIntoMembers, expected: 'refused' },
  { id: '3-unfinished', bytes: () => gzip(rawLine(0, '["Company",{"name":"UNFINISHED_FIXTURE')), expected: 'refused', message: messages.line(1), inputBytes: ['UNFINISHED_FIXTURE'] },
  { id: '3-depth', bytes: () => gzip(name(`${'['.repeat(20_000)}0${']'.repeat(20_000)}`)), expected: 'refused' },
  { id: '3-line-length', bytes: () => gzip(rawLine(0, `${firstCompany}${' '.repeat(2 * MiB)}`)), expected: 'refused' },
  { id: '3-duplicate-key', bytes: () => gzip(rawLine(0, firstCompany.replace('{', '{"name":"DISCARDED_DUPLICATE",'))), expected: 'accepted', inputBytes: ['DISCARDED_DUPLICATE'] },   // DECISION (BUILD-RL-OPEN): accepted, last key wins, see robustnessDecisions.test.ts
  { id: '3-proto-key', bytes: () => gzip(key('"__proto__"')), expected: 'refused', inputBytes: ['__proto__'] },
  { id: '3-constructor-key', bytes: () => gzip(key('"constructor"')), expected: 'refused', inputBytes: ['constructor'] },
  { id: '3-number-overflow', bytes: () => gzip(strength('1e309')), expected: 'refused', inputBytes: ['1e309'] },
  { id: '3-unsafe-integer', bytes: () => gzip(strength('9007199254740993')), expected: 'refused', inputBytes: ['9007199254740993', '9007199254740992'] },
  { id: '3-nan', bytes: () => gzip(strength('NaN')), expected: 'refused', message: messages.line(firstControl + 1), inputBytes: ['NaN'] },
  { id: '4-utf8', bytes: invalidUtf8, expected: 'refused', message: messages.text },
  { id: '4-bom', bytes: () => gzip(`\uFEFF${raw}`), expected: 'accepted' },
  { id: '4-nul', bytes: () => gzip(name('"NUL\u0000FIXTURE"')), expected: 'refused', message: messages.line(1), inputBytes: ['NUL\u0000FIXTURE'] },
  { id: '4-bidi', bytes: () => gzip(name('"East \u202eLab\u202c"')), expected: 'refused', inputBytes: ['\u202e', '\u202c'] },
  { id: '6-empty-nodes', bytes: () => gzip('["Company",{}]\n'.repeat(500_000) + raw), expected: 'refused' },
  { id: '6-colliding-ids', bytes: () => gzip(`${firstCompany}\n${raw}`), expected: 'refused', build: true },
  { id: '6-missing-node', bytes: missingTarget, expected: 'refused', build: true },
  { id: '6-many-labels', bytes: () => gzip(Array.from({ length: 60_000 }, (_, i) => `["Synthetic${i}",{}]\n`).join('') + raw), expected: 'refused' },
  { id: '6-large-property', bytes: () => gzip(name(`"${'x'.repeat(MiB)}"`)), expected: 'refused', inputBytes: ['x'.repeat(32)], build: true },
  { id: '7-path-key', bytes: () => gzip(key(JSON.stringify(markers.pathKey))), expected: 'refused', inputBytes: [markers.pathKey] },
  { id: '7-long-key', bytes: () => gzip(key(JSON.stringify(markers.longKey))), expected: 'refused', inputBytes: [markers.longKey] },
  { id: '7-read-error', bytes: () => valid, expected: 'refused', message: messages.start, inputBytes: [markers.readError], readError: true },
  { id: '7-replacement', bytes: () => valid.subarray(0, -5), expected: 'refused', message: messages.text, replacing: true },
];

export function pickedFile(bytes: Buffer, readError = false) {
  let reads = 0;
  return {
    reads: () => reads,
    file: {
      name: markers.filename,
      size: bytes.length,
      async arrayBuffer() {
        reads++;
        if (readError) throw new Error(`${markers.readError} ${markers.filename}\n    at syntheticRead (reader.ts:1:2)`);
        return new Uint8Array(bytes).buffer;
      },
    },
  };
}

export function messageIssues(message: string, inputBytes: string[] = []) {
  return {
    stack: /(?:^|\n)\s*at\s+\S+\s*\(|\b(?:Type|Range|Syntax|Reference)Error:/.test(message),
    path: /(?:\/[^\s/]+){2,}|\b[A-Z]:[\\/]|file:\/\//i.test(message),
    inputBytes: [markers.filename, markers.value, ...inputBytes].some((marker) => message.includes(marker)),
    tooLong: message.length > 180,
  };
}
