import { spawnSync } from 'node:child_process';
import { closeSync, fstatSync, mkdtempSync, openSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { runTool } from '../agent/tools';
import { createFixtureBackend } from '../backend/fixture';
import type { Backend, GraphData, Health } from '../backend/types';
import type { JsonObject } from '../contracts/common';
import { fixedTexts, runCapped } from '../core/relate/exec';
import { REPO } from '../core/relate/nodeEngine.testutil';
import { LIMITS } from '../core/relate/protocol';
import { engineFor, type TemplateArgs } from './engine';
import { nativeCli } from './nativeCli.testutil';
import { createPageEngine } from './pageEngine';
import { demoGraph, demoMetaSha, demoStore } from './tabEngine.testutil';
import { WHOLE_IDS } from './wholeGraph';

const cli = nativeCli(process.env, process.env.VEIL_PARITY_GATE === '1');

function nativeRead(cli: string, text: string, params: JsonObject) {
  const dir = mkdtempSync(join(tmpdir(), 'veil-native-parity-'));
  try {
    const output = openSync(join(dir, 'query.json'), 'w+');
    try {
      const bindings = Object.entries(params).flatMap(([k, v]) => ['--param', k + '=' + JSON.stringify(v)]);
      const run = spawnSync(cli, ['--database', join(REPO, 'web/public/data/demo/relate-demo.rl'), '--read-only',
        '--mode', 'envelope', '--max-rows', '0', ...bindings, '-c', text], {
        stdio: ['ignore', output, 'inherit'], env: { ...process.env, DO_NOT_TRACK: '1', RELATE_TELEMETRY: 'off' },
      });
      if (run.error) throw run.error;
      if (run.status !== 0) throw new Error(`Relate CLI failed: ${run.signal ?? run.status}`);
      if (fstatSync(output).size > LIMITS.fixedMaxBytes) throw new Error('Native parity output exceeded the byte cap.');
    } finally {
      closeSync(output);
    }
    return JSON.parse(readFileSync(join(dir, 'query.json'), 'utf8'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function localEngine(graph: GraphData) {
  const health: Health = { door: 'local', store: { sha: demoMetaSha(), counts: {} }, agent: 'replay_only', relate: '1.0.1' };
  const backend = createFixtureBackend();
  const allowed = fixedTexts();
  const times: number[] = [];
  // Only transport is substituted. RELATE_CLI selects the read-only downloadable native database.
  const tool: Backend['tool'] = async (name, args) => {
    expect(name).toBe('read_cypher');
    const text = String(args.statement);
    expect(allowed.has(text)).toBe(true);
    const params = args.parameters as JsonObject;
    let rows: JsonObject[], ms: number, truncated: boolean;
    if (cli) {
      const result = nativeRead(cli, text, params);
      rows = result.rows;
      ms = result.timings.elapsed_ms;
      truncated = result.truncated;
    } else {
      const { db } = await demoStore();
      const result = runCapped(db, text, params, { maxBytes: LIMITS.fixedMaxBytes, maxRows: null });
      rows = result.rows;
      ms = result.elapsedMs;
      truncated = result.truncated;
    }
    times.push(ms);
    const response = await backend.tool(name, args);
    return { ...response, envelope: { ...response.envelope, ok: true, error: null, data: { rows }, elapsed_ms: ms, truncated } };
  };
  return { local: engineFor(health, { ...backend, tool }, graph)!, times, backend, tool, health };
}

it('reads all eight local answers from fixed Relate queries and reports each call’s own elapsed time', async () => {
  const graph = demoGraph();
  const page = createPageEngine(graph);
  const { local, times } = localEngine(graph);
  for (const [i, id] of ([...WHOLE_IDS, 'find_anyone'] as const).entries()) {
    const args: TemplateArgs = id === 'find_anyone' ? { q: i === WHOLE_IDS.length ? 'zzzzqqqq' : 'harlow' }
      : id === 'neighbours_of' || id === 'owner_view' ? { id: 'e:W0500' } : id === 'company_view' ? { id: 'c:ZZ030047' } : {};
    const before = times.length;
    const result = await local.whole!(id, args);
    const expected = await page.whole!(id, args);
    expect(times.length, id).toBeGreaterThan(before);
    // The page has no profile source, so only the Relate doors add companyProfile (company_view) and, for the bands the store files on the links of owner_view's controllers (CONTROL-1087), linkBands; everything else must match the page answer.
    const { companyProfile, linkBands, ...rest } = result;
    expect(rest, id).toEqual({ ...expected, ranBy: 'relate_local', ms: times.slice(before).reduce((sum, value) => sum + value, 0) });
    if (id === 'company_view') {
      expect(companyProfile, id).toMatchObject({ status: 'active', incorporated: '2002-08-25', accounts: 'micro-entity', sic: ['49410'], address_shared: '2-4' });
      expect(Object.keys(companyProfile!.stakes).sort(), id).toEqual(['r:00050', 'r:00051', 'r:00052', 'r:00053']);
    } else expect(companyProfile, id).toBeUndefined();
    if (id === 'owner_view') {
      // each filed band list is the one of a controller link the table shows, by link id
      const shown = new Set(JSON.stringify(result.ui).match(/"r:\d+"/g)?.map((s) => s.slice(1, -1)));
      expect(Object.keys(linkBands ?? {}).length, id).toBeGreaterThan(0);
      for (const [link, bands] of Object.entries(linkBands!)) { expect(shown.has(link), `${id} ${link}`).toBe(true); expect(bands.length, link).toBeGreaterThan(0); }
    } else expect(linkBands, id).toBeUndefined();
  }
}, 180_000);

it('matches page control sentences for both types of majority and companies without a majority', async () => {
  const graph = demoGraph();
  const page = createPageEngine(graph);
  const { local, times } = localEngine(graph);
  for (const name of ['Brindle Property Ltd', 'Eddy Park Health Ltd', 'Quill Ltd']) {
    const company = graph.nodes.find((node) => node.text === name)!;
    const before = times.length;
    expect(await local.control!(company.id, 'relate_local'), name).toBe(await page.control!(company.id));
    expect(times.length).toBe(before + 1);
  }
  const controlled = new Set(graph.edges.filter((e) => e.type === 'CONTROLS').map((e) => e.dst));
  const unlinked = graph.nodes.find((n) => n.label === 'Company' && !controlled.has(n.id))!;
  expect(await local.control!(unlinked.id)).toBe(await page.control!(unlinked.id));
  expect(await local.control!('c:NOPE1')).toBeNull();
}, 120_000);

it('uses Relate for the owners_of control field when the displayed graph has no control links', async () => {
  const id = 'c:ZZ030010';
  const graph = { nodes: demoGraph().nodes.filter((node) => node.id === id), edges: [], layout: {} };
  const { backend, health, tool, times } = localEngine(graph);
  const local = engineFor(health, {
    ...backend,
    // The ownership envelope is held constant while the control field is read from the store.
    tool: (name, args) => name === 'owners_of' ? backend.tool(name, args) : tool(name, args),
  }, graph)!;
  const expected = 'Brindle Group Plc holds control of Brindle Property Ltd through 75 percent or more of shares';
  const run = await runTool(local, 'owners_of', { id, max_depth: 8 });
  expect(run.control).toBe(expected);
  expect(times).toHaveLength(1);
  expect(await local.control!(id, 'page')).toBe('No single person or company holds control in this data.');
  expect(times).toHaveLength(1);
}, 120_000);

it('says nothing about control when the company_control read comes back cut short: a part list of holders is never a sentence', async () => {
  const id = 'c:ZZ030010';
  const graph = { nodes: demoGraph().nodes.filter((node) => node.id === id), edges: [], layout: {} };
  const { backend, health, tool, times } = localEngine(graph);
  const held: number[] = [];
  const cut: Backend['tool'] = async (name, args) => {
    const response = await tool(name, args);
    held.push((response.envelope.data.rows as unknown[]).length);
    return { ...response, envelope: { ...response.envelope, truncated: true } };
  };
  const local = engineFor(health, { ...backend, tool: (name, args) => name === 'owners_of' ? backend.tool(name, args) : cut(name, args) }, graph)!;
  expect(await local.control!(id, 'relate_local')).toBeNull();
  // the cut read still carried its rows, so only the truncated flag can stop the sentence
  expect(held).toHaveLength(1);
  expect(held[0]).toBeGreaterThan(0);
  const run = await runTool(local, 'owners_of', { id, max_depth: 8 });
  expect(run.ok).toBe(true);
  expect(run).not.toHaveProperty('control');
  expect(held).toHaveLength(2);
  expect(times).toHaveLength(2);
}, 120_000);
