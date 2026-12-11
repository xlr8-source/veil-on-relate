// The step 3 runner for the TypeScript entries of web/worker/ (STEP3 S3): dev.ts (the local door) and ask.ts (the question runner).
// vitest 5 ships no vite-node and nothing is installed for this: it loads the entry with Vite's own module runner (runnerImport, vite
// 7 in web/node_modules), with no config file and no .env file read, then calls the entry's main(args) and exits with its number.
//   node web/worker/run.mjs web/worker/dev.ts [--port N]
//   node web/worker/run.mjs web/worker/ask.ts <door-url> <graph.json> <questions.txt> <out.jsonl> [--max-micro N]
import { resolve } from 'node:path';
import { runnerImport } from 'vite';

const [entry, ...args] = process.argv.slice(2);
if (entry === undefined || !/\.ts$/.test(entry)) {
  process.stderr.write('usage: node web/worker/run.mjs <web/worker entry .ts> [args...]\n');
  process.exit(2);
}
const { module } = await runnerImport(resolve(entry), { envDir: false, logLevel: 'error' });
if (typeof module.main !== 'function') {
  process.stderr.write(`run.mjs: ${entry} has no main(args)\n`);
  process.exit(2);
}
process.exit(await module.main(args));
