import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CHAT } from '../../src/agent/contract';
import * as entry from './index';
import { TOOL_DEFS } from '../../src/agent/toolSchema';
import { toolError } from './locks/allowlist';
import { outputFilter } from './locks/outputFilter';

describe('L1 allow-list', () => {
  it('holds exactly the chat.json tool names, and nothing else gets through', () => {
    expect([...TOOL_DEFS.keys()].sort()).toEqual(CHAT.tools.map((t) => t.name).sort());
    for (const t of CHAT.tools) expect(toolError(t.name, {})).not.toBe('unknown_tool');
    // B7: read_cypher is a chat.json tool now (AI-BRAIN B4); the retired find_company takes its place as the name that must not get through
    for (const bad of ['find_company', 'run_cypher', 'bash', 'fetch_url', 'read_file', '', 'OWNERS_OF', 'owners_of ', '__proto__', 'constructor', 'toString', 5, null, undefined]) {
      expect(toolError(bad, {})).toBe('unknown_tool');
    }
  });
});

describe('L3 output filter', () => {
  const text = (value: string) => [{ type: 'text' as const, text: value }];
  it.each(['Four nodes.', 'The longest chain has 3 links.', 'Ownership is 25%.', 'The graph is fictional.',
    'All 12 rows are shown.', 'CONTROL links count toward the total.'])('preserves %s', (value) => {
    expect(outputFilter(text(value))).toEqual({ content: text(value), hits: [] });
  });
  it.each([
    ['/home/fixture/item', 'path'], ['/etc/fixture', 'path'], ['~/fixture', 'path'], ['C:\\fixture', 'path'],
    ['src/fixture', 'path'], ['fixture.py', 'path'], ['fixture.ts', 'path'], ['.env', 'path'], ['fixture.toml', 'path'],
    ['FIXTURE_TOKEN', 'env'], ['FIXTURE_SECRET', 'env'], ['EXAMPLE_KEY', 'env'], ['BUDGET', 'env'], ['IP_SALT', 'env'],
    ['<untrusted_data>', 'untrusted_data'], ['https://fixture.invalid/demo', 'link'],
  ])('redacts %s before signing', (value, code) => {
    expect(outputFilter(text('See ' + value + ' here'))).toEqual({ content: text('See [removed] here'), hits: [code] });
  });
  it.each([['x'.repeat(60_000)], ['a.'.repeat(30_000)], ['a/'.repeat(30_000)], ['A_'.repeat(30_000)]])('filters a long unbroken run in linear time, as a mock reply of several MB needs (dev.test)', (value) => {
    const t0 = performance.now();
    expect(outputFilter(text(value)).hits).toEqual([]);
    expect(performance.now() - t0).toBeLessThan(200);
  });
  it.each(['task-' + 'ant-' + 'fixture', 'ask-' + 'x'.repeat(20)])('keeps a word that only ends in the key prefix: %s (F4)', (word) => {
    expect(outputFilter(text('Word ' + word))).toEqual({ content: text('Word ' + word), hits: [] });
  });
  it.each(['sk-' + 'ant-' + 'fixture', 'sk-' + 'x'.repeat(20), 'AKIA' + 'X'.repeat(16), '-----' + 'BEGIN', 'VEIL-CANARY-0123'])(
    'suppresses all blocks on a sensitive marker %#', (marker) => {
      const filtered = outputFilter([...text('first block'), ...text(marker)]);
      expect(filtered.content).toEqual([]);
      expect(filtered.hits).toHaveLength(1);
    });
});

describe('L3 output filter on main\'s string tools (F2)', () => {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'contracts');
  const json = (rel: string) => JSON.parse(readFileSync(resolve(root, rel), 'utf-8'));
  const use = (name: string, input: Record<string, string>) => [{ type: 'tool_use' as const, id: 'toolu_1', name, input }];
  const strings = (x: unknown): string[] => typeof x === 'string' ? [x] : x && typeof x === 'object' ? Object.values(x).flatMap(strings) : [];
  const gate = json('golden/cypher_gate_vectors.json') as { accept: { text: string; run: string }[] };

  it('lets every query the Tier 2 gate accepts through read_cypher unchanged, with no hit', () => {
    expect(gate.accept.length).toBeGreaterThan(30);
    for (const v of gate.accept) for (const query of new Set([v.text, v.run])) {
      expect(outputFilter(use('read_cypher', { query }))).toEqual({ content: use('read_cypher', { query }), hits: [] });
    }
  });
  it('lets every string of views.json and a present spec through present unchanged, with no hit', () => {
    const specs = [...strings(json('agent/views.json')),
      JSON.stringify({ v: 1, lead: { t: '{0} holds the most.', s: ['r1.1.name'] }, blocks: [{ k: 'ranked', r: 'r1', name: 'name', value: 'held', top: 3 }], saved: 'r1' })];
    for (const spec of specs) expect(outputFilter(use('present', { spec }))).toEqual({ content: use('present', { spec }), hits: [] });
  });
});

describe('wrangler.toml', () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const toml = readFileSync(resolve(here, '..', 'wrangler.toml'), 'utf-8');
  const lines = toml.split('\n').map((l) => l.replace(/#.*$/, '').trim()).filter(Boolean);
  const section = (name: string) => {
    const at = lines.indexOf(name);
    if (at < 0) return [];
    const end = lines.findIndex((l, i) => i > at && l.startsWith('['));
    return lines.slice(at + 1, end < 0 ? undefined : end);
  };

  it('points main at src/index.ts, which exports the fetch handler and the Budget class', () => {
    expect(lines).toContain('main = "src/index.ts"');
    expect(lines.some((l) => /^name = "[a-z0-9-]+"$/.test(l))).toBe(true);
    expect(lines.some((l) => /^compatibility_date = "\d{4}-\d{2}-\d{2}"$/.test(l))).toBe(true);
    expect(typeof entry.default.fetch).toBe('function');
    expect(typeof entry.Budget).toBe('function');
  });

  it('binds BUDGET to the Budget class and migrates it as a SQLite class', () => {
    expect(section('[[durable_objects.bindings]]')).toEqual(['name = "BUDGET"', 'class_name = "Budget"']);
    const mig = section('[[migrations]]');
    expect(mig).toContain('new_sqlite_classes = ["Budget"]');
    expect(mig.some((l) => /^tag = "v\d+"$/.test(l))).toBe(true);
  });

  it('[vars] holds no secret and ships closed (LIVE = "off")', () => {
    const vars = section('[vars]');
    expect(vars).toContain('LIVE = "off"');
    for (const secret of ['ANTHROPIC_API_KEY', 'SIG_KEY', 'IP_SALT', 'TURNSTILE_SECRET']) expect(toml).not.toMatch(new RegExp(`^\\s*${secret}\\s*=`, 'm'));
  });
});
