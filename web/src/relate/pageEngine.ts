// The Without-AI engine for a page with no Relate in it (the fixture door, and an unknown door): the five templates answered by the pure
// walkers over the page's own graph. It says so: ranBy is 'page' and ms is null, so nothing here may read "Relate ran it" or show a time.
// It builds the same ubograph-ui/1 payload a tool would (parseUiPayload before it returns), so the same cards draw it.
import type { GraphData } from '../backend/types';
import uiText from '../../../contracts/ui_text.json';
import {
  parseUiPayload, type Action, type BandValue, type Cell, type ChainCard, type Component, type CypherBlock, type EdgeChip, type NodeChip, type Table, type TableRow, type UiPayload,
} from '../contracts/ui';
import { boardControlWords, hasBoardRight, isMajority, registerTest } from '../genui/psc';
import { indexGraph, type GraphIndex } from '../graph/logic';
import { MAJORITY_MIN_BP, rangeText } from '../graph/bands.mjs';
import type { Chips, RelateEngine, RelateResult } from './engine';
import { searchCompanies } from './search';
import { RESULT_TEXT, fill, layersWord, renderCypher, resolveValues, sentenceText, templateById, type Template, type TemplateArgs } from './templates';
import { entityCountry, walkTemplate, type ChainItem, type Found, type GroupItem } from './walk';
import { createWhole } from './wholeGraph';

const WORDS = (uiText as unknown as { bands: Record<string, string> }).bands;
const REGISTER_TEST = (uiText as unknown as { register_test: Record<string, string> }).register_test;
const CONTROL = (uiText as unknown as { control: Record<string, string> }).control;

/** A ubograph-ui/1 payload from tool components, validated by parseUiPayload before it is returned. */
export const uiPayload = (tool: string, caption: string | null, components: Component[], sync: UiPayload['sync']): UiPayload =>
  parseUiPayload({ format: 'ubograph-ui/1', source: { kind: 'tool', tools: [tool], digests: [] }, caption, components, sync, mascot: null });

/** A refusal or a failure as one notice card: no query, no highlight. */
export function noticePayload(tool: string, level: 'refused' | 'error' | 'info', code: string, text: string, focus: string | null = null): UiPayload {
  return uiPayload(tool, null, [{
    kind: 'notice', key: 'c0', title: RESULT_TEXT.noticeTitle, refs: { nodes: [], edges: [] }, truncated: false, level, code, text,
  }], { highlight: { nodes: [], edges: [] }, glow: [], focus });
}

const refsOf = (nodes: string[], edges: string[]) => ({ nodes, edges });
const highlight = (nodes: string[], edges: string[]): Action => ({ do: 'highlight', nodes, edges });

/** The share wordings of a filed link text (graph/bands.mjs bandText puts the share part first), with the range each one stands for. */
const SHARE_WORDS: [string, number, number][] = [
  [WORDS['75_100']!, 7500, 10000], [WORDS['50_75']!, 5001, 7499], [WORDS['25_50']!, 2501, 5000], [WORDS.more_than_25!, 2501, 10000],
];

/** True when a link is filed with a share band (graph/bands.mjs bandText puts the share part first); false for a right only. */
const hasShare = (e: EdgeChip | undefined): boolean => SHARE_WORDS.some(([w]) => w === (e?.text ?? '').split('; ')[0]);

/**
 * What every link of a chain holds, in words, from the filed bands (AI-T2b, Orbit; worded by Orbit S1): "Each link: more than
 * 25 percent". A link filed with shares counts by its shares (a right on top never lowers it); a link filed with a right only counts by
 * that right, which joins the words as an alternative ("Each link: more than 25 percent, or significant influence"). Words only: no bar is
 * drawn from them (S1), and they never carry the range worked out through the chain, which for a long chain of controlling holdings is a
 * small figure ("between 0 and 14 percent") that reads as "barely owns it".
 */
export function everyLink(edges: readonly (EdgeChip | undefined)[]): string {
  let floor: number | null = null;
  const rights: string[] = [];
  for (const e of edges) {
    const parts = (e?.text ?? WORDS.other!).split('; ');
    const share = SHARE_WORDS.find(([w]) => w === parts[0]);
    if (share) floor = Math.min(floor ?? 10000, share[1]);
    else for (const r of parts) if (!rights.includes(r)) rights.push(r);
  }
  const share = floor === null ? [] : [floor >= 7500 ? WORDS['75_100']! : floor >= 5001 ? WORDS.more_than_50! : WORDS.more_than_25!];
  const said = [...share, ...rights].reduce((a, b) => fill(WORDS.either!, { a, b }));
  return fill(WORDS.every_link!, { band: said });
}

/** The words of a one link filed "<share band>; right to appoint directors", by its share band (ruling [3], AI-T2g Orbit (5)). */
const BOARD_ROW: Record<string, string> = {
  [`${WORDS['25_50']}; ${WORDS.appoints_directors}`]: WORDS.board_row!,
  [`${WORDS['50_75']}; ${WORDS.appoints_directors}`]: WORDS.board_row_50_75!,
  [`${WORDS['75_100']}; ${WORDS.appoints_directors}`]: WORDS.board_row_75_100!,
  [`${WORDS.more_than_25}; ${WORDS.appoints_directors}`]: WORDS.board_row_more_than_25!,
};

/**
 * The basis of a majority link in words (AI-T2h, Orbit (c)): a share band filed with the board right is the exact band plus the right
 * (BOARD_ROW, "25-50% of shares, plus the right to appoint most directors"); the right filed alone is "the right to appoint most directors";
 * a share majority is its band "of shares". Never "majority control", which beside 25 to 50 percent of shares reads as a share majority.
 */
function controlBasis(e: EdgeChip): string {
  const share = SHARE_WORDS.find(([w]) => w === (e.text ?? '').split('; ')[0])?.[0];
  if (hasBoardRight(e)) return share !== undefined ? BOARD_ROW[`${share}; ${WORDS.appoints_directors}`]! : CONTROL.right_only!;
  return fill(CONTROL.of_shares!, { band: share ?? WORDS.other! });
}

/**
 * The one fixed control sentence of a company (AI-T2h, Orbit (a)), worked out from the register's test on the links
 * into it: a majority link is more than 50 percent by its share band, or the right to appoint directors on any share band (Companies Act
 * 2006 Sch 1A para 18(3)(b); genui/psc.ts isMajority). Each holder of a majority link reads "<holder> holds control of <company> through
 * <basis>"; with none, "No single person or company holds control in this data.". The model copies it, as it copies a link's `says`, and
 * never works control out itself. No demo company has two majority links in; should one, each holder is said, joined by "; ". null when
 * the id is not a company of this graph.
 */
export function controlSentence(index: GraphIndex, id: string): string | null {
  const company = index.nodes.get(id);
  if (company?.label !== 'Company') return null;
  const held = (index.inControls.get(id) ?? []).filter(isMajority);
  if (held.length === 0) return CONTROL.none!;
  return held.map((e) => fill(CONTROL.holds!, { holder: index.nodes.get(e.src)?.text ?? e.src, company: company.text, basis: controlBasis(e) })).join('; ');
}

/**
 * An owners row's stake, in words: one link is its filed band; a longer chain is what each link holds (everyLink). AI-T2f (Orbit [3]):
 * a one link filed "more than 25 up to 50 percent; right to appoint directors" reads "25-50% of shares, plus the right to appoint most
 * directors", so the share band and the board right that makes it a majority are both said. AI-T2g (Orbit (5)): every share band
 * filed with the right reads the same way ("50-75% of shares, plus the right to appoint most directors").
 */
function stake(item: ChainItem, index: GraphIndex): string {
  if (item.layers > 1) return everyLink(item.edges.map((e) => index.edges.get(e)));
  const [lo, hi] = item.eff ?? [0, 0];
  const text = index.edges.get(item.edges[0]!)?.text ?? null;
  return (text !== null ? BOARD_ROW[text] : undefined) ?? text ?? rangeText(lo, hi, WORDS);
}

/**
 * An owners row's worked-out range (AI-T2d, Orbit S1 and S2): the bar, in its own column labelled "Worked out through the chain",
 * with its own range as its words, so no words beside a bar ever say a different number. The table is ranked by this range (traceChains),
 * so the reader sees what the order is. A chain with a link filed with influence only (no share) draws no bar: "Influence, no share filed".
 */
function through(item: ChainItem, index: GraphIndex): BandValue | string {
  if (!item.edges.every((e) => hasShare(index.edges.get(e)))) return RESULT_TEXT.noShare;
  const [lo, hi] = item.eff ?? [0, 0];
  const range = rangeText(lo, hi, WORDS);
  return { lo, hi, text: boardControl(item, index) ? fill(WORDS.board_control!, { range }) : range };
}

/**
 * True when a chain's worked-out range is a majority and a link on it carries the board right, so its bar is labelled with the register's
 * conditions in words. AI-T2f (Orbit [3]): a majority bar that only a board right makes never leaves 25 to 50 percent unexplained
 * beside it. AI-T2g (Orbit (5)): a majority by shares on a chain with a board right is labelled too (a 50 to 75 percent link with the
 * right draws 50 to 100: the right is what reaches 100). AI-T2h (Orbit (c)): one label for both, "control through shares and the
 * right to appoint most directors", never "majority control", which beside 25 to 50 percent of shares reads as a share majority. A bar
 * under half never gets it, even with a right mid-chain.
 */
function boardControl(item: ChainItem, index: GraphIndex): boolean {
  if ((item.eff ?? [0, 0])[0] < MAJORITY_MIN_BP) return false;
  return item.edges.some((e) => { const c = index.edges.get(e); return c !== undefined && hasBoardRight(c); });
}

/**
 * An owners row's register's test (AI-T2c, genui/psc.ts registerTest): the label and its one reason line. The same words reach the model
 * (render.ts copies the cell into the row) and the Without AI table. Only a person can be a beneficial owner: a company or an entity at the
 * top says the test does not apply, so every row still has every column. The words describe the fictional data's register-style test.
 */
function ownerTest(item: ChainItem, index: GraphIndex): string {
  const test = index.nodes.get(item.top)?.label === 'Person' ? registerTest(item.edges.map((e) => index.edges.get(e))) : null;
  return test?.text ?? REGISTER_TEST.not_person!;
}

/**
 * A chain card's effective block: the range worked out through the whole chain (the bar and the one PSC rule read it, genui/psc.ts), with
 * the words saying first what every link holds and then that the range is worked out through all the links, never a bare small figure.
 */
function effectiveBand(item: ChainItem, index: GraphIndex): BandValue {
  const [lo, hi] = item.eff ?? [0, 0];
  // AI-T2h (Orbit (b)): a one link filed with the board right gets its block too, so its bar is never left unlabelled
  // AI-T2j (review SHOULD-2): the right filed with no share band says the right alone (genui/psc.ts boardControlWords)
  if (item.layers === 1) {
    const words = boardControlWords(index.edges.get(item.edges[0]!)!) ?? WORDS.board_control!;
    return { lo, hi, text: fill(words, { range: rangeText(lo, hi, WORDS) }) };
  }
  const range = fill(WORDS.worked_through!, { range: rangeText(lo, hi, WORDS), n: item.layers });
  // AI-T2h (Orbit (b)): a majority worked out on a chain with a board right says the register's conditions, as the owners bar does
  const said = boardControl(item, index) ? fill(WORDS.board_control!, { range }) : range;
  return { lo, hi, text: `${everyLink(item.edges.map((e) => index.edges.get(e)))}; ${said}` };
}

/** True for a chain of one link filed with the board right: its graph range is the right's, past its share band, so the card says why. */
const oneBoardLink = (item: ChainItem, index: GraphIndex): boolean => {
  const e = item.layers === 1 ? index.edges.get(item.edges[0]!) : undefined;
  return e !== undefined && hasBoardRight(e);
};

/**
 * One chain as a card. For owners and outside_uk the card carries the chain's effective range when it is longer than one link, so
 * genui/psc.ts ownerLabel judges the whole chain by the one rule and not by its first link. A one-layer chain carries no effective band: the
 * filed link decides, as it always did. AI-T2h (Orbit (b)): except a one link filed with the board right, whose bar is the right's
 * range; its block has the link's own range (so ownerLabel reads the same floor as the link) and says the register's conditions in words.
 * A path card is no ownership claim and keeps `effective` null.
 */
export function chainCard(key: string, title: string, item: ChainItem, variant: ChainCard['variant'], index: GraphIndex): ChainCard {
  const chip = (id: string): NodeChip => index.nodes.get(id)!;
  return {
    kind: 'chain_card', key, title, refs: refsOf(item.nodes, item.edges), truncated: false, variant, reason: null, layers: item.layers,
    hops: item.nodes.map((n, i) => ({ node: chip(n), edge: i < item.edges.length ? index.edges.get(item.edges[i]!)! : null })),
    effective: variant !== 'path' && (item.layers > 1 || oneBoardLink(item, index)) && item.eff ? effectiveBand(item, index) : null,
  };
}

function table(
  key: string, t: Template, variant: Table['variant'], cols: [string, Table['columns'][number]['type']][], rows: TableRow[], found: Found<unknown>,
  sort: Table['sort'] = { key: 'rank', order: 'asc' },
): Table {
  return {
    kind: 'table', key, title: RESULT_TEXT.title[t.id]!, refs: refsOf(found.nodes, found.edges), truncated: found.truncated, variant,
    columns: cols.map(([k, type]) => ({ key: k, label: RESULT_TEXT.col[k as keyof typeof RESULT_TEXT.col], type, sortable: false })),
    rows, sort, total: rows.length,
  };
}

const copyText = (q: { name: string; text: string; params: unknown }) => `// ${q.name}\n// params: ${JSON.stringify(q.params)}\n${q.text}`;

/** What a run of the template's Cypher says on its card: how many times it ran and why it has no rows. null: nothing ran (the page engine). */
export interface RunFacts { count: number; noneReason: CypherBlock['none_reason'] }

/**
 * The query this template shows. On the page engine (`run` null) the page ran no query, so the card must not say one ran: count stays 1
 * ("Ran N times" shows only above 1) and none_reason stays null ("The query ran and found nothing" is a run claim). An empty answer is said
 * by the notice card above it. The tab engine passes what its run did (tabEngine.ts).
 */
function cypherBlock(key: string, t: Template, values: TemplateArgs, run: RunFacts | null): CypherBlock {
  const q = renderCypher(t, values);
  return {
    kind: 'cypher_block', key, title: RESULT_TEXT.cypherTitle, refs: refsOf([], []), truncated: false,
    queries: [{ name: q.name, text: q.text, params: q.params, params_cut: [], origin: 'typed', count: run?.count ?? 1 }],
    shaping: RESULT_TEXT.shaping[t.id] ?? [], copy_text: copyText(q), none_reason: run?.noneReason ?? null,
  };
}

/**
 * The answer card of a non-empty result: a chain card (path) or a table (the other four). The same card Explore draws, and the one the
 * dossier uses for its outside and group blocks, so the two never disagree. `found` must hold at least one item.
 */
export function resultComponent(t: Template, found: Found<ChainItem> | Found<GroupItem>, index: GraphIndex): Component {
  const chip = (id: string): NodeChip => index.nodes.get(id)!;
  const nameOf = (id: string) => chip(id).text;
  const rows: TableRow[] = [];
  let main: Component;
  if (t.id === 'path') {
    const c = found.items[0] as ChainItem;
    main = chainCard('c0', RESULT_TEXT.title.path!, c, 'path', index);
  } else if (t.id === 'group') {
    (found.items as GroupItem[]).forEach((g, i) => rows.push({
      key: `g${i}`, node: g.id, cells: { rank: i + 1, company: chip(g.id), hops: g.hops }, on_click: { do: 'zoom', node: g.id }, on_hover: highlight(g.nodes, g.edges),
    }));
    main = table('c0', t, 'list', [['rank', 'rank'], ['company', 'node'], ['hops', 'int']], rows, found);
  } else if (t.id === 'loops') {
    (found.items as ChainItem[]).forEach((c, i) => rows.push({
      key: `l${i}`, node: null,
      cells: { rank: i + 1, loop: c.nodes.map(nameOf).join(' → '), layers: c.layers } as Record<string, Cell>,
      on_click: { do: 'zoom', node: c.nodes[1] ?? c.top }, on_hover: highlight(c.nodes.filter((n, k) => c.nodes.indexOf(n) === k), c.edges),
    }));
    main = table('c0', t, 'list', [['rank', 'rank'], ['loop', 'text'], ['layers', 'int']], rows, found);
  } else if (t.id === 'outside') {
    (found.items as ChainItem[]).forEach((c, i) => rows.push({
      key: `o${i}`, node: c.top,
      cells: { rank: i + 1, who: chip(c.top), country: entityCountry(chip(c.top)) ?? '', layers: c.layers },
      on_click: { do: 'zoom', node: c.top }, on_hover: highlight(c.nodes, c.edges),
    }));
    main = table('c0', t, 'list', [['rank', 'rank'], ['who', 'node'], ['country', 'text'], ['layers', 'int']], rows, found);
  } else {
    (found.items as ChainItem[]).forEach((c, i) => {
      const test = ownerTest(c, index);
      rows.push({
        key: `p${i}`, node: c.top,
        cells: { rank: i + 1, who: chip(c.top), stake: stake(c, index), through: through(c, index), test, layers: c.layers },
        on_click: { do: 'zoom', node: c.top }, on_hover: highlight(c.nodes, c.edges),
      });
    });
    // the rows come in traceChains order (the worked-out range, highest first): the sort names that column, whose header says so (S2)
    const cols: [string, Table['columns'][number]['type']][] = [['rank', 'rank'], ['who', 'node'], ['stake', 'text'], ['through', 'band'], ['test', 'text'], ['layers', 'int']];
    main = table('c0', t, 'ranked', cols, rows, found, { key: 'through', order: 'desc' });
  }
  return main;
}

function components(t: Template, values: TemplateArgs, found: Found<ChainItem> | Found<GroupItem>, index: GraphIndex, run: RunFacts | null): Component[] {
  if (found.items.length === 0) {
    const text = fill(RESULT_TEXT.empty[t.id]!, { n: 8, layers: layersWord(Number(values.n ?? 8)) });
    return [
      { kind: 'notice', key: 'c0', title: RESULT_TEXT.noticeTitle, refs: refsOf([], []), truncated: false, level: 'info', code: 'no_rows', text },
      cypherBlock('c1', t, values, run),
    ];
  }
  return [resultComponent(t, found, index), cypherBlock('c1', t, values, run)];
}

/**
 * The payload of an answered template: the question in words (company names from the page graph), the answer card and the Cypher card, the
 * lit nodes and links, the focus. The page engine and the tab engine both build it here, so the two answers differ only in what `run` says.
 * `values` must be resolved and every company in them on the page graph.
 */
export function templatePayload(t: Template, values: TemplateArgs, found: Found<ChainItem> | Found<GroupItem>, index: GraphIndex, run: RunFacts | null): UiPayload {
  const focus = String(values[t.fields.find((f) => f.type === 'company')!.key]);
  const shown: Record<string, string | number> = Object.fromEntries(t.fields.map((f) => [f.key, f.type === 'company' ? index.nodes.get(String(values[f.key]))!.text : values[f.key]!]));
  return uiPayload(t.tool, sentenceText(t, shown), components(t, values, found, index, run), { highlight: refsOf(found.nodes, found.edges), glow: [], focus });
}

/** The page's check of a template's values: a refusal notice for bad input or a company that is not on the page graph, else the resolved values. */
export function refusalOf(t: Template, args: TemplateArgs, index: GraphIndex): { ok: true; values: TemplateArgs } | { ok: false; ui: UiPayload } {
  const r = resolveValues(t, args);
  if (!r.ok) return { ok: false, ui: noticePayload(t.tool, 'refused', r.code, r.text) };
  for (const f of t.fields) {
    if (f.type === 'company' && index.nodes.get(String(r.values[f.key]))?.label !== 'Company') {
      return { ok: false, ui: noticePayload(t.tool, 'refused', 'not_found', RESULT_TEXT.notFound) };
    }
  }
  return { ok: true, values: r.values };
}

/** RelateEngine.chips over a graph's nodes and edges by id: each id it holds, in the order asked, the rest left out. */
export const chipsOf = (index: { nodes: ReadonlyMap<string, NodeChip>; edges: ReadonlyMap<string, EdgeChip> }) =>
  (nodes: readonly string[], edges: readonly string[]): Chips => ({
    nodes: nodes.flatMap((id) => index.nodes.get(id) ?? []),
    edges: edges.flatMap((id) => index.edges.get(id) ?? []),
  });

export function createPageEngine(data: GraphData): RelateEngine {
  const index = indexGraph(data);
  return {
    ranBy: 'page',
    chips: chipsOf(index),
    control: (id) => controlSentence(index, id),
    whole: createWhole(index),
    search: async (q, k) => searchCompanies(data, q, k),
    async run(id, args): Promise<RelateResult> {
      const t = templateById(id);
      if (!t) throw new Error(`no template ${id}`);
      const done = (ui: UiPayload): RelateResult => ({ template: id, args, ui, ranBy: 'page', ms: null });
      const r = refusalOf(t, args, index);
      if (!r.ok) return done(r.ui);
      return done(templatePayload(t, r.values, walkTemplate(index, id, r.values), index, null));
    },
  };
}
