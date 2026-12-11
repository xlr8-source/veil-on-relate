import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export function pageOnlyPaths(tree) {
  const { page_only, pending_fixed_queries } = JSON.parse(readFileSync(join(tree, 'contracts', 'relate_parity.json'), 'utf8'));
  for (const list of [page_only, pending_fixed_queries]) {
    if (!Array.isArray(list) || list.some((entry) => typeof entry !== 'string' || entry.trim() === '')) {
      throw new Error('The parity inventory must contain two lists of nonempty path names');
    }
  }
  return [...page_only, ...pending_fixed_queries.map((name) => `Pending fixed query: ${name}`)];
}

const script = fileURLToPath(import.meta.url);
if (process.argv[1] && resolve(process.argv[1]) === script) {
  const paths = pageOnlyPaths(resolve(dirname(script), '..', '..'));
  if (paths.length) {
    console.error(`parity-gate: FAIL. Page-only paths:\n- ${paths.join('\n- ')}`);
    process.exitCode = 1;
  } else {
    console.log('parity-gate: Page-only paths: none');
  }
}
