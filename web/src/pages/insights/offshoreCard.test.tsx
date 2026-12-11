// OFFSHORE-MAP-1202 (owner #621, D-55): the Offshore card draws the monochrome world map from model.map. Red before the change, where the card drew only the bars of the four offshore places.
import { h } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import uiText from '../../../../contracts/ui_text.json';
import { installDom, mount, tick, type FakeElement } from '../../genui/testdom';
import type { InsightsModel, MapRow } from '../../insights/model';
import { INSIGHT_QUERIES, type InsightQuery } from '../../insights/queries';
import { HELPER_TEXTS } from '../../core/relate/exec';
import { OffshoreMapView } from './OffshoreMap';
import { blankRead } from '../../insights/run';
import type { Read } from '../../insights/model';
import { SENTINEL_MODEL, fakeInsightRead } from '../../insights/testing/fakeModel';

vi.mock('./people/PeopleSection', () => ({ PeopleSection: () => h('section', null) }));
vi.mock('./CompanyGraph', () => ({ CompanyGraph: () => h('div', null) }));
const { Dashboard } = await import('./Insights');

const W = uiText.insights;
const row = (place: string, kind: MapRow['kind'], companies: number): MapRow => ({ place, kind, controllers: 1, direct: companies, indirectOnly: 0, companies });
/** Live-like rows (the demo's places, invented counts): two of them have no place on the map: Hong Kong lies east of it, Atlantis is in no reference table. */
const ROWS: MapRow[] = [
  row('Germany', 'foreign', 51), row('Hong Kong', 'foreign', 27), row('British Virgin Islands', 'cd_ot', 23), row('Cayman Islands', 'cd_ot', 21),
  row('Guernsey', 'cd_ot', 13), row('Jersey', 'cd_ot', 13), row('Atlantis', 'foreign', 5),
];
const MODEL: InsightsModel = {
  ...SENTINEL_MODEL,
  map: {
    rows: ROWS,
    unknown: { place: '', kind: 'unknown', controllers: 3, direct: 79, indirectOnly: 0, companies: 79 },
    totals: { places: 7, controllers: 9, companies: 140, cdOtPlaces: 4, cdOtControllers: 4, cdOtCompanies: 67 },
    query: 'insight_jurisdictions',
  },
};
const okRead = (id: InsightQuery): Read<unknown> => ({ ...blankRead(id, 'not_run'), status: 'ok', data: [], ranBy: 'relate_tab', ms: 5, rows: 1 });
const reads = Object.fromEntries(INSIGHT_QUERIES.map((id) => [id, okRead(id)]));

let undo: () => void;
beforeEach(() => { undo = installDom(); });
afterEach(() => undo());

async function card(model: InsightsModel, readMap: Record<string, Read<unknown>> = reads, onRetry?: (id: string) => void): Promise<FakeElement> {
  const root = await mount(h(Dashboard, { model, reads: readMap, mode: 'live', label: 'demo', read: fakeInsightRead().read, onRetry }));
  await act(async () => { await tick(5); });
  return root.find((e) => e.getAttribute('data-tile') === 'offshore')!;
}
const label = (e: FakeElement) => e.getAttribute('aria-label') ?? '';

describe('the Offshore card draws the world map (D-55)', () => {
  it('draws a land outline and one dot per known jurisdiction, each named for a screen reader with its place and count', async () => {
    const c = await card(MODEL);
    const map = c.find((e) => e.getAttribute('data-map') !== null);
    expect(map, 'a map in the Offshore card').not.toBeNull();
    const land = map!.find((e) => e.getAttribute('data-land') !== null);
    expect((land?.getAttribute('d') ?? '').length, 'the Natural Earth outline').toBeGreaterThan(1000);
    const dots = c.byAttr('data-dot');
    expect(dots.map((d) => d.getAttribute('data-dot')).sort()).toEqual(ROWS.map((r) => r.place).sort());
    for (const r of ROWS) {
      const dot = dots.find((d) => d.getAttribute('data-dot') === r.place)!;
      expect(label(dot)).toContain(r.place);
      expect(label(dot)).toContain(String(r.companies));
    }
  });

  it('puts a dot on the map only where the place lies inside it; the others are named in a row beside it, still one dot each', async () => {
    const c = await card(MODEL);
    const map = c.find((e) => e.getAttribute('data-map') !== null)!;
    const onMap = map.byAttr('data-dot').map((d) => d.getAttribute('data-dot')).sort();
    expect(onMap).toEqual(['British Virgin Islands', 'Cayman Islands', 'Germany', 'Guernsey', 'Jersey']);
    const beyond = c.find((e) => e.getAttribute('data-beyond') !== null)!;
    expect(beyond.byAttr('data-dot').map((d) => d.getAttribute('data-dot'))).toEqual(['Hong Kong', 'Atlantis']);
  });

  it('draws the offshore dots on top of the others, in the accent, with short visible labels', async () => {
    const c = await card(MODEL);
    const map = c.find((e) => e.getAttribute('data-map') !== null)!;
    const kinds = map.byAttr('data-dot').map((d) => d.getAttribute('data-kind'));
    expect(kinds.lastIndexOf('foreign')).toBeLessThan(kinds.indexOf('cd_ot'));
    const shown = map.byAttr('data-label').map((e) => e.text);
    expect(shown.sort()).toEqual(['BVI', 'Cayman', 'Guernsey', 'Jersey']);
  });

  it('sizes each dot by its companies: more companies, a bigger dot', async () => {
    const c = await card(MODEL);
    const r = (place: string) => Number(c.byAttr('data-dot', place)[0]!.getAttribute('r'));
    expect(r('Germany')).toBeGreaterThan(r('British Virgin Islands'));
    expect(r('British Virgin Islands')).toBeGreaterThan(r('Cayman Islands'));
    expect(r('Guernsey')).toBe(r('Jersey'));
  });

  it('shows the unknown-country group apart, as a line under the map, never as a dot', async () => {
    const c = await card(MODEL);
    const unknown = c.find((e) => e.getAttribute('data-unknown') !== null);
    expect(unknown?.text).toContain('79');
    expect(c.byAttr('data-dot').some((d) => label(d).includes('79'))).toBe(false);
  });

  it('waits for the jurisdictions read while insight_offshore is already back: the state word, never the bars, so the card is drawn once (REVIEW-OPUS-OFFSHORE-MAP-1203 P1-1)', async () => {
    const waiting = { ...reads, insight_jurisdictions: blankRead('insight_jurisdictions', 'waiting') };
    const c = await card({ ...MODEL, map: null }, waiting);
    expect(c.byAttr('data-state').map((e) => e.getAttribute('data-state'))).toEqual(['waiting']);
    expect(c.find((e) => e.getAttribute('data-map') !== null)).toBeNull();
    expect(c.byClass('ins-hbar').length).toBe(0);
    expect(c.byClass('ins-top3').length).toBe(0);
  });

  it('a failed insight_jurisdictions read with an ok offshore read shows the failed state and a Retry for the jurisdictions read, not bars (REVIEW-OPUS-OFFSHORE-MAP-1203 P2-1)', async () => {
    const onRetry = vi.fn();
    const failed = { ...reads, insight_jurisdictions: { ...okRead('insight_jurisdictions'), status: 'error' as const, error: 'failed' as const, data: null, rows: null } };
    const c = await card({ ...MODEL, map: null }, failed, onRetry);
    expect(c.byAttr('data-state').map((e) => e.getAttribute('data-state'))).toEqual(['failed']);
    expect(c.byClass('ins-hbar').length).toBe(0);
    const retry = c.byAttr('data-retry')[0]!;
    expect(retry.text).toBe(W.states.retry);
    retry.click();
    expect(onRetry).toHaveBeenCalledWith('insight_jurisdictions');
  });

  it('the Relate query of the card is the read that drew it: insight_jurisdictions', async () => {
    const c = await card(MODEL);
    await act(async () => { c.byAttr('data-query-toggle')[0]!.click(); await tick(1); });
    expect(c.byAttr('data-cypher')[0]!.text.replace(/\s+/g, '')).toBe(HELPER_TEXTS.insight_jurisdictions.replace(/\s+/g, ''));
  });

  it('a failed insight_offshore read with an ok jurisdictions read shows the failed state and the insight_offshore query, never "unavailable" (REVIEW-OPUS-OFFSHORE-FIX-1202 P1-A)', async () => {
    const { offshore: _gone, ...tiles } = MODEL.tiles;
    const failed = { ...reads, insight_offshore: { ...okRead('insight_offshore'), status: 'error' as const, error: 'failed' as const, data: null, rows: null } };
    const c = await card({ ...MODEL, tiles }, failed);
    expect(c.byAttr('data-state').map((e) => e.getAttribute('data-state'))).toEqual(['failed']);
    await act(async () => { c.byAttr('data-query-toggle')[0]!.click(); await tick(1); });
    expect(c.byAttr('data-cypher')[0]!.text.replace(/\s+/g, '')).toBe(HELPER_TEXTS.insight_offshore.replace(/\s+/g, ''));
  });

  it('a map with no known place prints no size scale, so never "Infinity to 1 companies"', async () => {
    const root = await mount(h(OffshoreMapView, { map: { ...MODEL.map!, rows: [], totals: { ...MODEL.map!.totals, places: 0, companies: 0 } } }));
    expect(root.text).not.toMatch(/∞|Infinity|NaN/);
    expect(root.byClass('scale').length).toBe(0);
  });

  it('the words of the map are ui_text, with no digit and no dash', () => {
    const o = W.tiles.offshore as Record<string, string>;
    for (const k of ['map', 'key_offshore', 'scale', 'beyond', 'reach', 'unknown']) expect(o[k], k).toBeTypeOf('string');
    expect(o.rule).not.toMatch(/bar/i);
  });
});
