// Test-only: the whole graph of a Relate file (.rl), read read-only with the Relate CLI and shaped the way the tab shapes it (tabData.ts
// queryProjection: the two fixed graph reads, then the chip builders). The kind sweep walks every node of the demo and the second sample
// through this. Nothing in the app imports this file.
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import type { GraphData } from '../backend/types';
import type { JsonObject } from '../contracts/common';
import { HELPER_TEXTS } from '../core/relate/exec';
import { REPO } from '../core/relate/nodeEngine.testutil';
import uiText from '../../../contracts/ui_text.json';
import { graphEdge } from './chips.mjs';
import { projectedNodes } from './tabData';

export const DEMO_FILE = resolve(REPO, 'web', 'public', 'data', 'demo', 'relate-demo.rl');
export const SECOND_FILE = resolve(REPO, 'samples', 'second-demo.rl');

const CLI = process.env.RELATE_CLI || 'relate';

function rows(database: string, text: string): JsonObject[] {
  const out = execFileSync(CLI, ['--database', database, '--read-only', '--jsonl', '--max-rows', '0', '-c', text], {
    encoding: 'utf8', maxBuffer: 1 << 28, env: { ...process.env, RELATE_TELEMETRY: 'off' },
  });
  return out.split('\n').filter((line) => line.trim() !== '').map((line) => JSON.parse(line) as JsonObject);
}

const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Every node and every CONTROLS and OFFICER_OF link of the file, in the shape the page draws. */
export function readRlGraph(database: string): Pick<GraphData, 'nodes' | 'edges'> {
  const nodes = projectedNodes(rows(database, HELPER_TEXTS.graph_nodes));
  const links = rows(database, HELPER_TEXTS.graph_links);
  const edges = (['CONTROLS', 'OFFICER_OF'] as const).flatMap((type) => links.filter((row) => row.type === type).map((row) => graphEdge(type, row, uiText.bands)).sort(byId));
  return { nodes, edges };
}
