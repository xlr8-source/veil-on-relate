import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { REPO } from '../testing/contracts';

const repoClaims = {
  'web/src/pages/shared/strings.ts': [
    'Ask who controls a company. Relate the chain.',
    'Each answer shows its sources and the query behind it.',
    'Ask in plain words about a data set of companies.',
  ],
  'web/src/pages/how/strings.ts': [
    'The Relate CLI builds relate-demo.rl from the invented snapshot.',
    'Relate {relate} runs the Trace questions and the worked example, read-only.',
    'It also runs the charts on',
    'Every answer shows its Cypher and how long Relate took, timed in your tab.',
    "lastLine: 'Last line'",
    'Every company offered has an answer.',
  ],
  'web/src/pages/how/commands.ts': [
    'Check that the page answers exactly match what Relate returns from the shipped file.',
  ],
  'README.md': [
    'On Explore, Relate runs Trace queries and the worked ownership example in your browser.',
    'A labelled recording covers the worked example if Relate cannot start.',
    'The committed snapshot, stores, runs and eval results in this tree use invented data only.',
    'Doors: the site runs Relate in the tab; no local server ships yet.',
  ],
};

const devpostClaims = [
  'Explore also asks Relate for the nodes and links it draws.',
  'If Relate cannot start, the page says so and plays a labelled recording of the worked example.',
  'All data is invented.',
  'or find the shortest connection between two companies.',
];

function staleClaims(file: string, claims: readonly string[]) {
  const source = readFileSync(file, 'utf8').replace(/\s+/g, ' ');
  return claims.filter((claim) => source.includes(claim));
}

it.each(Object.entries(repoClaims))('%s has none of the audited overclaims', (file, claims) => {
  expect(staleClaims(join(REPO, file), claims)).toEqual([]);
});

// The submission draft is private and lives outside release archives.
const devpost = process.env.COPY_TRUTH_DEVPOST;
it.runIf(!!devpost)('the Devpost draft has none of the audited overclaims', () => {
  expect(staleClaims(devpost!, devpostClaims)).toEqual([]);
});
