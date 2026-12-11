// Capture the worked example from the .rl for tabs that cannot start Relate.
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { runnerImport } from 'vite';
import { queryDemoStore } from './demo-store.mjs';

const web = new URL('../', import.meta.url);
const { module: { DEMO_EXAMPLE, DEMO_OWNERS, demoExamplePayload } } = await runnerImport(
  fileURLToPath(new URL('src/pages/explore/demoExample.ts', web)), { envDir: false, logLevel: 'error' },
);
const { module: { fixedText } } = await runnerImport(
  fileURLToPath(new URL('src/core/relate/fixed.ts', web)), { envDir: false, logLevel: 'error' },
);
const read = (path) => JSON.parse(readFileSync(new URL(path, web), 'utf8'));
const { text, params } = fixedText({ source: 'template', ...DEMO_OWNERS });
const rows = queryDemoStore(fileURLToPath(new URL('public/data/demo/relate-demo.rl', web)), text, params);
const ui = demoExamplePayload(read('public/data/demo/graph.json'), rows);
const { manifest_sha256, created_at } = read('public/data/demo/tab-store.json');
const answer = { text: ui.components[0].text };
const replay = {
  format: 'ubograph-replay/1', run_id: DEMO_EXAMPLE.id, question: DEMO_EXAMPLE.question,
  arm: 'graph', model: null, provider: null, door: 'repo', prompt_version: null, created_at,
  store: { snapshot_name: 'demo', manifest_sha256 },
  tool_schema: null, steps: [{ i: 0, type: 'assistant_text', text: answer.text }], answer, check: null,
  end: 'answered', usage: { input_tokens: 0, output_tokens: 0, cache_read_tokens: 0 },
};
writeFileSync(new URL('src/fixtures/demo-owners.json', web), JSON.stringify({ replay, check: null, ui, agent: 'replay' }, null, 2) + '\n');
