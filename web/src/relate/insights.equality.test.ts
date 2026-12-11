// Exact CLI, real wasm and recorded row parity, with independently calculated headline facts.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { expect, it } from 'vitest';
import type { JsonObject } from '../contracts/common';
import { HELPER_TEXTS } from '../core/relate/exec';
import { REPO } from '../core/relate/nodeEngine.testutil';
import { COMPANY_GRAPH_QUERIES, type CompanyGraphQuery } from '../insights/queries';
import { RECORD_IDS, parseRecord, runQuery, tabRead, type RecordId } from '../insights/run';
import { buildModel, type InsightsModel } from '../insights/model';
import { oracle, readDemoPack } from '../insights/testing/oracle';
import { SENTINEL_ROWS } from '../insights/testing/fakeModel';
import { realTab } from './tabEngine.testutil';

const DEMO = join(REPO, 'web', 'public', 'data', 'demo');
const FIXTURE = process.env.INSIGHTS_RECORD ?? join(DEMO, 'insights-run.json');
const GATE = process.env.VEIL_PARITY_GATE === '1';
const CLI = process.env.RELATE_CLI || 'relate';
const env = { ...process.env, RELATE_TELEMETRY: 'off' };
const sha256 = (b: string | Buffer): string => createHash('sha256').update(b).digest('hex');

interface Check { name: string; ok: boolean; detail: string }
interface CliAnswer { rows: JsonObject[]; ms: number }
type Rows = JsonObject[] | null;
const keyed = (r: JsonObject): string => JSON.stringify(Object.fromEntries(Object.entries(r).sort(([a], [b]) => (a < b ? -1 : 1))));
const canon = (rows: JsonObject[]): string[] => rows.map(keyed).sort();

const cliAvailable = (): boolean => spawnSync(CLI, ['--version'], { env }).status === 0;
function cliAnswer(text: string, params: Record<string, string> = {}): CliAnswer {
  const args = Object.entries(params).flatMap(([k, v]) => ['--param', `${k}=${v}`]);
  const r = spawnSync(CLI, ['--database', join(DEMO, 'relate-demo.rl'), '--read-only', '--mode', 'envelope', '--max-rows', '0', ...args, '-c', text], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024, env });
  if (r.status !== 0) throw new Error(`the Relate CLI failed: ${r.stderr.slice(0, 200)}`);
  const out = JSON.parse(r.stdout) as { rows: JsonObject[]; timings: { elapsed_ms: number }; error: unknown; truncated: boolean };
  if (out.error || out.truncated) throw new Error('The Relate CLI returned an error or a cut answer.');
  return { rows: out.rows, ms: out.timings.elapsed_ms };
}
const cliVersion = (): string => JSON.parse(spawnSync(CLI, ['--version', '--json'], { encoding: 'utf8', env }).stdout).version as string;

const first = (a: string[], b: string[]): string => { const i = a.findIndex((x, k) => x !== b[k]); return i < 0 ? `row ${Math.min(a.length, b.length)} only in one` : `row ${i}: ${a[i] ?? 'none'} | ${b[i] ?? 'none'}`; };

it('Insights: the Relate CLI, the tab store and the recorded file agree on every read, and the recorded file is current', async () => {
  const checks: Check[] = [];
  const add = (name: string, ok: boolean, detail: string): void => { checks.push({ name, ok, detail }); };
  const probe: { id: string; samples: number; rows_cli: number | null; rows_wasm: number; ms_cli: number | null; ms_wasm: number; equal: boolean }[] = [];
  const useCli = GATE || cliAvailable();
  if (GATE && !cliAvailable()) throw new Error('VEIL_PARITY_GATE=1 needs the Relate CLI: put it on PATH or set RELATE_CLI.');

  let rec: ReturnType<typeof parseRecord> = null;
  try { rec = parseRecord(JSON.parse(readFileSync(FIXTURE, 'utf8'))); } catch { /* reported below */ }

  const { rt } = await realTab({ mode: 'ro_built' });
  const read = tabRead(rt);
  const rows: Record<'cli' | 'tab' | 'recorded', Partial<Record<RecordId, Rows>>> = { cli: {}, tab: {}, recorded: {} };
  const ms: Record<string, { cli: number | null; wasm: number }> = {};
  for (const id of RECORD_IDS) {
    const cli = useCli ? cliAnswer(HELPER_TEXTS[id]) : null;
    const tab = await runQuery(id, read);
    if (tab.data === null) throw new Error(`Tab query ${id} failed: ${tab.error}`);
    rows.cli[id] = cli ? cli.rows : null;
    rows.tab[id] = tab.data;
    rows.recorded[id] = rec?.queries[id].rows ?? null;
    ms[id] = { cli: cli ? cli.ms : null, wasm: tab.ms ?? NaN };
  }
  const sources = (['cli', 'tab', 'recorded'] as const).filter((s) => s !== 'cli' || useCli);
  const count = (s: 'cli' | 'tab' | 'recorded', id: RecordId): string => (rows[s][id] === null ? 'none' : String(rows[s][id]!.length));

  // rows: whole sets by exact equality, per text
  for (const id of RECORD_IDS) {
    const want = canon(rows.tab[id]!);
    const bad = sources.filter((s) => s !== 'tab').map((s) => ({ s, got: rows[s][id] === null ? null : canon(rows[s][id]!) })).filter((x) => x.got === null || JSON.stringify(x.got) !== JSON.stringify(want));
    add(`${id} rows`, bad.length === 0, bad.length === 0 ? '' : `cli ${useCli ? count('cli', id) : 'not run'}, tab ${count('tab', id)}, recorded ${count('recorded', id)}; first difference ${bad[0]!.got ? `${bad[0]!.s} ${first(bad[0]!.got, want)}` : `${bad[0]!.s} has no rows`}`);
    probe.push({ id, samples: 0, rows_cli: rows.cli[id] ? rows.cli[id]!.length : null, rows_wasm: rows.tab[id]!.length, ms_cli: ms[id]!.cli, ms_wasm: ms[id]!.wasm, equal: bad.length === 0 });
  }

  // the offshore text is the offshore (cd_ot) part of the jurisdictions text: the map and the offshore figures cannot disagree
  const cdOt = canon(rows.tab.insight_jurisdictions!.filter((r) => r.class === 'cd_ot' && r.country !== '').map(({ class: _class, ...rest }) => rest));
  const offshore = canon(rows.tab.insight_offshore!);
  add('insight_offshore is the cd_ot part of insight_jurisdictions', JSON.stringify(cdOt) === JSON.stringify(offshore), `offshore ${offshore.length} rows, jurisdictions cd_ot ${cdOt.length} rows; first difference ${first(cdOt, offshore)}`);

  const models = new Map<string, InsightsModel>();
  for (const source of sources) {
    try {
      models.set(source, buildModel(Object.fromEntries(Object.entries(rows[source]).filter(([, answer]) => answer !== null))));
    } catch {
      // Keep the row mismatch visible when a malformed answer cannot be shaped.
    }
  }
  const expected = oracle(readDemoPack());
  const headline = (name: string, want: unknown, value: (model: InsightsModel) => unknown) => {
    const mismatched = sources.filter((source) => {
      const model = models.get(source);
      return !model || !isDeepStrictEqual(value(model), want);
    });
    add(name, mismatched.length === 0, mismatched.length ? `differs from the pack oracle: ${mismatched.join(', ')}` : '');
  };
  headline('base counts', expected.base, (m) => m.base);
  for (const id of Object.keys(expected.kpis) as (keyof InsightsModel['kpis'])[]) {
    headline(`KPI ${id}`, expected.kpis[id], (m) => m.kpis[id]);
  }
  for (const id of Object.keys(expected.tiles) as (keyof InsightsModel['tiles'])[]) {
    headline(`tile ${id}`, expected.tiles[id], (m) => m.tiles[id]);
  }
  for (const id of Object.keys(expected.strip) as (keyof InsightsModel['strip'])[]) {
    headline(`dataset ${id}`, expected.strip[id], (m) => m.strip[id]);
  }
  headline('ranked companies', expected.queue, (m) => m.queue);
  headline('offshore map', expected.map, (m) => m.map);

  const sample = models.get('tab')?.queue?.rows.slice(0, 10).map(({ id }) => id) ?? [];
  add('ranked company sample', sample.length === Math.min(10, expected.queue!.total), 'queue sample was incomplete');
  const tabCo: Record<CompanyGraphQuery, { company: string; rows: JsonObject[]; ms: number }[]> = { insight_company_up: [], insight_company_down: [] };
  for (const id of COMPANY_GRAPH_QUERIES) for (const company of sample) {
    const result = await runQuery(id, read, { company });
    if (result.data === null) throw new Error(`Tab query ${id} failed: ${result.error}`);
    tabCo[id].push({ company, rows: result.data, ms: result.ms ?? NaN });
  }

  // the sentinel rows of the fake read have the columns of the real engine (a lane that builds on the fake builds on the real shape)
  const realRow = (id: RecordId | CompanyGraphQuery): JsonObject | undefined => (COMPANY_GRAPH_QUERIES as readonly string[]).includes(id) ? tabCo[id as CompanyGraphQuery].find((x) => x.rows.length > 0)?.rows[0] : rows.tab[id as RecordId]![0];
  for (const id of [...RECORD_IDS, ...COMPANY_GRAPH_QUERIES] as (RecordId | CompanyGraphQuery)[]) {
    const real = Object.keys(realRow(id) ?? {}).sort().join();
    const fake = Object.keys(SENTINEL_ROWS[id][0]!).sort().join();
    add(`${id} sentinel columns`, real !== '' && real === fake, `real ${real || 'no row'}, sentinel ${fake}`);
  }

  // the two company reads: the CLI against the tab store for each sample company
  if (useCli) {
    for (const id of COMPANY_GRAPH_QUERIES) {
      let bad = '';
      let rowsCli = 0;
      let msCli = 0;
      for (const t of tabCo[id]) {
        const cli = cliAnswer(HELPER_TEXTS[id], { company: t.company });
        const want = canon(t.rows);
        const got = canon(cli.rows);
        rowsCli += cli.rows.length;
        msCli = Math.max(msCli, cli.ms);
        if (!bad && JSON.stringify(got) !== JSON.stringify(want)) bad = `${t.company}: cli ${cli.rows.length} rows, tab ${t.rows.length}; first difference ${first(got, want)}`;
      }
      add(`${id} rows (${sample.length} companies)`, bad === '', bad);
      probe.push({ id, samples: sample.length, rows_cli: rowsCli, rows_wasm: tabCo[id].reduce((n, t) => n + t.rows.length, 0), ms_cli: msCli, ms_wasm: Math.max(...tabCo[id].map((t) => t.ms)), equal: bad === '' });
    }
  }

  // the recorded file is for these texts, this .rl and this Relate
  const problems: string[] = [];
  if (!rec) problems.push('the recorded file is missing or not the current format');
  else {
    for (const id of RECORD_IDS) if (rec.queries[id].sha256 !== sha256(HELPER_TEXTS[id])) problems.push(`the text ${id} changed since it was recorded`);
    const onDisk = sha256(readFileSync(join(DEMO, 'relate-demo.rl')));
    if (rec.rl_sha256 !== onDisk) problems.push(`the .rl on disk is ${onDisk.slice(0, 12)}, recorded on ${rec.rl_sha256.slice(0, 12)}`);
    const descriptor = (JSON.parse(readFileSync(join(DEMO, 'tab-store.json'), 'utf8')) as { relate: string }).relate;
    const version = useCli ? cliVersion() : descriptor;
    if (rec.relate !== version || rec.relate !== descriptor) problems.push(`recorded on Relate ${rec.relate}, now ${version} (descriptor ${descriptor})`);
  }
  add('recorded file matches the shipped .rl', problems.length === 0, problems.join('; '));

  if (process.env.INSIGHTS_CHECK_OUT) writeFileSync(process.env.INSIGHTS_CHECK_OUT, JSON.stringify(checks));
  if (process.env.INSIGHTS_PROBE_OUT) writeFileSync(process.env.INSIGHTS_PROBE_OUT, JSON.stringify(probe, null, 1));
  expect(checks.filter((c) => !c.ok), 'every check holds').toEqual([]);
}, 240_000);
