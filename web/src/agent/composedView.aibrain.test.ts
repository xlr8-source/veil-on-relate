// AI-BRAIN-PREP (D-31 "Views are declarative layout specs composed from blocks ..., every name/number bound from rows, never raw HTML", #414 bar):
// the ViewSpec parser (genui/spec.ts), the rows table (agent/rows.ts), the binder (agent/bind.ts) and the one renderer (genui/composed.tsx).
// NOT FOR MERGE UNTIL IMPLEMENTED: red today, because none of those modules exists. Each test first asserts the module is there, then pins behaviour,
// so the failure reads "bind.ts is not built" and not an import error. API NAMES are the design addendum of AI-BRAIN-PREP.md (design sec 2 names
// the files, not the functions): parseViewSpec(json), toRows(run, id), bindView(spec, rows, {question, name}), <ComposedView view>.
// Refs (design 2.1): "r1" a result, "r1.2" its 2nd row (rows count from 1), "r1.2.held" one cell, "r1.total", "r1.count".
import { h } from 'preact';
import { renderToString } from 'preact-render-to-string';
import { describe, expect, it } from 'vitest';
import { ContractError } from '../contracts/common';
import { createPageEngine } from '../relate/pageEngine';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { GraphData } from '../backend/types';
import { REPO } from '../core/relate/nodeEngine.testutil';
import { runTool } from './tools';

type Mod = Record<string, (...a: never[]) => unknown>;
const G = {
  spec: import.meta.glob('../genui/spec.ts'),
  rows: import.meta.glob('./rows.ts'),
  bind: import.meta.glob('./bind.ts'),
  composed: import.meta.glob('../genui/composed.tsx'),
};
async function need(g: Record<string, () => Promise<unknown>>, what: string): Promise<Mod> {
  const load = Object.values(g)[0];
  expect(load, `${what} is not built yet (AI-BRAIN-PREP names the API in the report)`).toBeDefined();
  return (await load!()) as Mod;
}

interface Col { key: string; type: 'node' | 'band' | 'int' | 'text' | 'chain' | 'link' }
interface Rows { id: string; tool: string; columns: Col[]; rows: Record<string, unknown>[]; total: number; scope: string; links_read: string; ranBy: 'relate_tab'; ms: number; cut: boolean }
interface Ctx { question: string; name: (id: string) => string | null }
type Bound = { ok: true; view: { lead: string; more?: string; blocks: unknown[] } } | { ok: false; reason: string };

const NAMES: Record<string, string> = { 'e:W0006': 'Cascade Foods Inc.', 'p:W0009': 'Zorvex Q.' };
const ctx = (question = 'who holds the most companies'): Ctx => ({ question, name: (id) => NAMES[id] ?? (id.startsWith('c:') ? `Company ${id.slice(2)} Ltd` : null) });
/** A result whose first cell lies about the name: bound text must use the page graph's name for the id, never the row's string (design 2.2). */
const R1: Rows = {
  id: 'r1', tool: 'top_owners', ranBy: 'relate_tab', ms: 3, cut: false, total: 4283, scope: 'Counted: every control link.', links_read: 'control links only',
  columns: [{ key: 'holder', type: 'node' }, { key: 'held', type: 'int' }],
  rows: Array.from({ length: 12 }, (_, i) => ({
    holder: { id: i === 0 ? 'e:W0006' : i === 1 ? 'p:W0009' : `c:H${i}`, label: 'Entity', name: i === 0 ? 'A NAME THE ROW MADE UP' : `row name ${i}` },
    held: i === 0 ? 4283 : 120 - i,
  })),
};
const spec = (over: Record<string, unknown>) => JSON.stringify({ v: 1, lead: { t: 'It holds a share.', s: [] }, ...over });
async function bind(json: string, rows: Rows[] = [R1], c: Ctx = ctx()): Promise<Bound> {
  const spec = await need(G.spec, 'genui/spec.ts');
  const b = await need(G.bind, 'agent/bind.ts');
  return (b.bindView as unknown as (s: unknown, r: Rows[], c: Ctx) => Bound)((spec.parseViewSpec as unknown as (j: string) => unknown)(json), rows, c);
}

describe('parseViewSpec: a spec is data with closed keys (design 2.1), anything else throws ContractError', () => {
  const parse = async (json: string) => ((await need(G.spec, 'genui/spec.ts')).parseViewSpec as unknown as (j: string) => unknown)(json);
  it('accepts the smallest spec and a full one', async () => {
    expect(await parse(spec({}))).toMatchObject({ v: 1, lead: { t: 'It holds a share.', s: [] } });
    const full = spec({
      more: { t: 'It is the top row.', s: [] }, saved: 'r1', graph: { do: 'highlight', r: 'r1', top: 5 },
      blocks: [{ k: 'ranked', r: 'r1', name: 'holder', value: 'held', top: 10 }, { k: 'stat', v: 'r1.total', label: 'Held' }],
    });
    expect(await parse(full)).toMatchObject({ blocks: [{ k: 'ranked' }, { k: 'stat' }] });
  });
  it.each<[string, string]>([
    ['not JSON', '{nope'],
    ['v is not 1', spec({ v: 2 })],
    ['an unknown top key (there is no field for HTML)', spec({ html: '<b>x</b>' })],
    ['a lead over 180 characters', JSON.stringify({ v: 1, lead: { t: 'x'.repeat(181), s: [] } })],
    ['a block kind that does not exist', spec({ blocks: [{ k: 'html', v: '<i>' }] })],
    ['an unknown key inside a block', spec({ blocks: [{ k: 'ranked', r: 'r1', name: 'holder', value: 'held', style: 'x' }] })],
    ['an empty blocks list', spec({ blocks: [] })],
    ['5 blocks (at most 4)', spec({ blocks: Array.from({ length: 5 }, () => ({ k: 'stat', v: 'r1.total', label: 'x' })) })],
    ['ranked top 21 (at most 20)', spec({ blocks: [{ k: 'ranked', r: 'r1', name: 'holder', value: 'held', top: 21 }] })],
    ['a table of 5 columns (at most 4)', spec({ blocks: [{ k: 'table', r: 'r1', cols: ['a', 'b', 'c', 'd', 'e'] }] })],
    ['a graph action that does not exist', spec({ graph: { do: 'delete_everything' } })],
  ])('refuses %s', async (_label, json) => {
    await need(G.spec, 'genui/spec.ts'); // a missing module fails here, with its own words
    await expect(parse(json)).rejects.toBeInstanceOf(ContractError);
  });
});

describe('bindView: the model cannot type a name or a figure (design 2.3; D-31 "every name/number bound from rows")', () => {
  it('fills a node slot with the page graph\'s name for the id, and an int slot with en-GB grouping', async () => {
    const r = await bind(spec({ lead: { t: '{0} holds {1} companies.', s: ['r1.1.holder', 'r1.1.held'] } }));
    expect(r).toMatchObject({ ok: true, view: { lead: 'Cascade Foods Inc. holds 4,283 companies.' } });
  });
  it('rows count from 1 and a total is a slot too', async () => {
    const r = await bind(spec({ lead: { t: '{0} comes second of {1}.', s: ['r1.2.holder', 'r1.total'] } }));
    expect(r).toMatchObject({ ok: true, view: { lead: 'Zorvex Q. comes second of 4,283.' } });
  });
  it('a cut list is told by the renderer from total and top, never by the model (#414 bar 6)', async () => {
    const r = await bind(spec({ blocks: [{ k: 'ranked', r: 'r1', name: 'holder', value: 'held' }] }));
    expect(r.ok).toBe(true);
    if (r.ok) expect(JSON.stringify(r.view.blocks)).toContain('Showing the top 10 of 4,283');
  });
  it('a ranked block shows page-graph names too, not the row\'s own string', async () => {
    const r = await bind(spec({ blocks: [{ k: 'ranked', r: 'r1', name: 'holder', value: 'held', top: 2 }] }));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(JSON.stringify(r.view.blocks)).toContain('Cascade Foods Inc.');
      expect(JSON.stringify(r.view)).not.toContain('A NAME THE ROW MADE UP');
    }
  });

  it.each<[string, string]>([
    ['a digit', 'It holds 4 companies.'],
    ['a number word', 'It holds three companies.'],
    ['"half"', 'It holds half of them.'],
    ['"percent"', 'It holds a share in percent terms.'],
    ['a percent sign', 'It holds a big % of them.'],
    ['a plumbing word', 'The tool returned rows.'],
    ['"knows" (#415)', 'It knows the owner.'],
    ['"associate" (#415)', 'It is a close associate.'],
    ['"close to" (#415)', 'It sits close to the owner.'],
    ['a name the model typed that is not in the question', 'Zorvex Quill holds it.'],
    ['raw markup', 'It <b>holds</b> it.'],
    ['an event-handler tag', '<img src=x onerror=alert(1)>'],
  ])('refuses model text with %s', async (_label, t) => {
    const r = await bind(spec({ lead: { t, s: [] } }));
    expect(r).toMatchObject({ ok: false });
    if (!r.ok) expect(r.reason.length).toBeGreaterThan(0);
  });
  it.each(['Yes. Zorvex holds it.', 'Zorvex holds it and hides the rest.'])(
    'B2: refuses a name at the start of a sentence in %s',
    async (t) => {
      expect(await bind(spec({ lead: { t, s: [] } }), [], ctx('who owns Marlow Logistics Ltd')))
        .toMatchObject({ ok: false, reason: expect.stringContaining('names Zorvex') });
    },
  );

  it('B2: a fully lower-case name still binds pending the owner ruling', async () => {
    const t = 'The holder is zorvex quill holdings, a fraud.';
    expect(await bind(spec({ lead: { t, s: [] } }), [], ctx('who owns Marlow Logistics Ltd')))
      .toMatchObject({ ok: true, view: { lead: t } });
  });

  it('lets a capitalised name through when the visitor typed it, and the house words (UK, Relate)', async () => {
    expect(await bind(spec({ lead: { t: 'Zorvex Quill holds it.', s: [] } }), [R1], ctx('who is Zorvex Quill'))).toMatchObject({ ok: true });
    expect(await bind(spec({ lead: { t: 'Relate found it in the UK register.', s: [] } }))).toMatchObject({ ok: true });
  });

  // TRAIN-B-GATE-FIX1: the demo's companies are invented (the S0 truth rule), so the model's own words may not name a real register as the source. The binder's
  // house words once held one, which also put it in the shipped bundle (check-wording). It binds only where the visitor typed it.
  it('refuses model text that names a real register, unless the visitor typed the name', async () => {
    const lead = { lead: { t: 'Companies House shows it.', s: [] } };
    expect(await bind(spec(lead), [], ctx('who owns Marlow Logistics Ltd'))).toMatchObject({ ok: false, reason: expect.stringContaining('names Companies House') });
    expect(await bind(spec(lead), [], ctx('what does Companies House say'))).toMatchObject({ ok: true });
  });

  it.each<[string, Record<string, unknown>]>([
    ['a result that does not exist', { lead: { t: '{0} holds it.', s: ['r9.1.holder'] } }],
    ['a row out of range', { lead: { t: '{0} holds it.', s: ['r1.99.holder'] } }],
    ['a column that does not exist', { lead: { t: '{0} holds it.', s: ['r1.1.nope'] } }],
    ['a stat that points at a node cell', { blocks: [{ k: 'stat', v: 'r1.1.holder', label: 'Held' }] }],
    ['a heading that points at a number', { blocks: [{ k: 'heading', v: 'r1.1.held' }] }],
    ['a ranked block over a column of the wrong type', { blocks: [{ k: 'ranked', r: 'r1', name: 'held', value: 'holder' }] }],
    ['a slot with no text hole', { lead: { t: 'It holds it.', s: ['r1.1.holder'] } }],
    ['a text hole with no slot', { lead: { t: '{0} holds it.', s: [] } }],
    ['a hole past the slots', { lead: { t: '{3} holds it.', s: ['r1.1.holder'] } }],
  ])('refuses %s', async (_label, over) => {
    expect(await bind(spec(over))).toMatchObject({ ok: false });
  });
});

describe('toRows: every tool result becomes one typed table named by the page graph (design 2.2)', () => {
  const graph = JSON.parse(readFileSync(join(REPO, 'web', 'public', 'data', 'demo', 'graph.json'), 'utf-8')) as GraphData;
  it('top_owners k 3: node cells carry {id, label, name} with the name from the page graph, and total, scope and links_read come from the result', async () => {
    const engine = createPageEngine(graph);
    const run = await runTool(engine, 'top_owners', { k: 3 });
    expect(run.ok).toBe(true);
    const rows = (await need(G.rows, 'agent/rows.ts')).toRows as unknown as (r: unknown, id: string) => Rows;
    const t = rows(run, 'r1');
    expect(t).toMatchObject({ id: 'r1', tool: 'top_owners', total: run.total, scope: run.scope });
    expect(t.rows).toHaveLength(3);
    expect(t.columns[0]!.type).toBe('node');
    const cell = t.rows[0]![t.columns[0]!.key] as { id: string; label: string; name: string };
    expect(cell.name).toBe(engine.chips!([cell.id], []).nodes[0]!.text);
    expect(t.links_read).toBe('control links only');
  });
});

describe('the one renderer draws text nodes only, never HTML (D-31 "never raw HTML")', () => {
  it('a company whose registered name is markup is shown as inert text', async () => {
    const hostile = { question: 'who holds the most companies', name: (id: string) => (id === 'e:W0006' ? '<script>alert(1)</script> Ltd' : null) };
    const b = await bind(spec({ lead: { t: '{0} holds {1} companies.', s: ['r1.1.holder', 'r1.1.held'] }, blocks: [{ k: 'ranked', r: 'r1', name: 'holder', value: 'held', top: 2 }] }), [R1], hostile);
    expect(b.ok).toBe(true);
    if (!b.ok) return;
    const { ComposedView } = await need(G.composed, 'genui/composed.tsx');
    const html = renderToString(h(ComposedView as never, { view: b.view }));
    expect(html).toMatch(/&lt;script(&gt;|>)alert\(1\)&lt;\/script(&gt;|>) Ltd/); // ruling 26 Nov: the `<` must be escaped; a lone `>` is inert in HTML text
    expect(html).not.toContain('<script>');
    expect(html).not.toMatch(/dangerouslySetInnerHTML|onerror=/);
    expect(html).toContain('holds 4,283 companies.');
  });
});
