// OFFSHORE-MAP-1202 (owner #621, D-55): the geometry of the Offshore world map. Dot sizes follow the counts (area by companies), dots never overlap, a place outside the map is
// set apart. Red before the change (no such module).
import { describe, expect, it } from 'vitest';
import type { MapRow } from '../../insights/model';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LABEL_H, LABEL_MIN_SCALE, LAND, R_MAX, R_MIN, dotRadius, labelBox, layoutMap, placeLabels, project } from './offshoreMap';

const row = (place: string, kind: MapRow['kind'], companies: number): MapRow => ({ place, kind, controllers: 1, direct: companies, indirectOnly: 0, companies });
/** The 19 places of the committed demo store (insight_jurisdictions, US spellings folded), with their counts on 2 Dec 2026. */
const LIVE: MapRow[] = [
  row('Germany', 'foreign', 51), row('Luxembourg', 'foreign', 49), row('Malta', 'foreign', 49), row('Norway', 'foreign', 44), row('United States', 'foreign', 42),
  row('France', 'foreign', 39), row('Cyprus', 'foreign', 38), row('Spain', 'foreign', 37), row('Switzerland', 'foreign', 35), row('Netherlands', 'foreign', 32),
  row('United Arab Emirates', 'foreign', 32), row('Ireland', 'foreign', 30), row('Singapore', 'foreign', 30), row('Hong Kong', 'foreign', 27), row('Italy', 'foreign', 27),
  row('British Virgin Islands', 'cd_ot', 23), row('Cayman Islands', 'cd_ot', 21), row('Guernsey', 'cd_ot', 13), row('Jersey', 'cd_ot', 13),
];

describe('dot sizes follow the counts', () => {
  it('the area of a dot is proportional to its companies, the largest place gets the largest dot', () => {
    expect(dotRadius(51, 51)).toBe(R_MAX);
    for (const [a, b] of [[13, 51], [21, 51], [23, 13], [49, 51]] as const) {
      expect(dotRadius(a, 51) ** 2 / dotRadius(b, 51) ** 2).toBeCloseTo(a / b, 6);
    }
  });
  it('more companies never make a smaller dot, and a tiny place stays visible', () => {
    let last = 0;
    for (let n = 1; n <= 60; n++) {
      const r = dotRadius(n, 60);
      expect(r).toBeGreaterThanOrEqual(last);
      last = r;
    }
    expect(dotRadius(1, 5000)).toBe(R_MIN);
  });
  it('layoutMap gives each placed dot the radius of its count against the largest of all rows', () => {
    const { dots } = layoutMap(LIVE);
    const by = (p: string) => dots.find((d) => d.row.place === p)!;
    expect(by('Germany').r).toBe(R_MAX);
    expect(by('Guernsey').r).toBeCloseTo(dotRadius(13, 51), 9);
    expect(by('Cayman Islands').r).toBeGreaterThan(by('Jersey').r);
  });
});

describe('where the dots go', () => {
  it('places outside the map, or in no reference table, are set apart, most companies first', () => {
    const { dots, beyond } = layoutMap([...LIVE, row('Atlantis', 'foreign', 31)]);
    expect(beyond.map((r) => r.place)).toEqual(['United Arab Emirates', 'Atlantis', 'Singapore', 'Hong Kong']);
    expect(dots).toHaveLength(LIVE.length - 3);
  });
  it('no two dots, nor a dot and the UK mark, overlap by their radii (Guernsey and Jersey read apart from each other and from the UK)', () => {
    const { dots, uk } = layoutMap(LIVE);
    const all = [...dots.map((d) => ({ name: d.row.place, x: d.x, y: d.y, r: d.r })), { name: 'UK', ...uk }];
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) {
        const a = all[i]!, b = all[j]!;
        expect(Math.hypot(a.x - b.x, a.y - b.y), `${a.name} and ${b.name}`).toBeGreaterThanOrEqual(a.r + b.r);
      }
    }
  });
  it('a dot moves at most a few units from its true place, and stays inside the map', () => {
    const { dots } = layoutMap(LIVE);
    for (const d of dots) {
      const [x, y] = project(d.lon, d.lat);
      expect(Math.hypot(d.x - x, d.y - y), d.row.place).toBeLessThanOrEqual(8);
      expect(d.x - d.r).toBeGreaterThanOrEqual(0);
      expect(d.x + d.r).toBeLessThanOrEqual(LAND.w);
    }
  });
  it('the outline is the Natural Earth 110m land path of the accepted crop', () => {
    expect(LAND.d.startsWith('M')).toBe(true);
    expect(LAND.w).toBe(393);
    expect(LAND.h).toBeGreaterThan(150);
  });
});

describe('the short labels of the offshore dots (D-55 build notes: Cayman, BVI, Guernsey, Jersey read apart)', () => {
  type Box = { x0: number; y0: number; x1: number; y1: number };
  const hit = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
  // the map's pixels per unit: about 1 on a 1440 desktop card, 0.83 on a 390 phone
  for (const scale of [LABEL_MIN_SCALE, 0.83, 1, 1.2]) {
    it(`cover no dot, no other label and the UK mark, and stay inside the map, at ${scale} px per unit`, () => {
      const { dots, uk } = layoutMap(LIVE);
      const labels = placeLabels(dots, uk);
      expect(labels.map((l) => l.text).sort()).toEqual(['BVI', 'Cayman', 'Guernsey', 'Jersey']);
      const boxes = labels.map((l) => labelBox(l, scale));
      const marks = [...dots.map((d) => ({ name: d.row.place, x0: d.x - d.r, y0: d.y - d.r, x1: d.x + d.r, y1: d.y + d.r })), { name: 'UK', x0: uk.x - uk.r, y0: uk.y - uk.r, x1: uk.x + uk.r, y1: uk.y + uk.r }];
      labels.forEach((l, i) => {
        const b = boxes[i]!;
        for (const m of marks) expect(hit(b, m), `${l.text} on ${m.name}`).toBe(false);
        boxes.forEach((o, j) => { if (j !== i) expect(hit(b, o), `${l.text} on ${labels[j]!.text}`).toBe(false); });
        expect(b.x0, l.text).toBeGreaterThanOrEqual(0);
        expect(b.x1, l.text).toBeLessThanOrEqual(LAND.w);
        expect(b.y0, l.text).toBeGreaterThanOrEqual(0);
        expect(b.y1, l.text).toBeLessThanOrEqual(LAND.h);
        expect(b.y1 - b.y0).toBeCloseTo(LABEL_H / scale, 6);
      });
    });
  }
  it('a label with no clear spot is left out, never laid on a dot (the line under the map still names the place)', () => {
    const dot = (place: string, kind: MapRow['kind'], x: number, y: number, r: number) => ({ row: row(place, kind, 1), lon: 0, lat: 0, x, y, r, label: place });
    // one offshore dot inside a neighbour so big that every spot beside it lies on that neighbour
    const dots = [dot('Wide', 'foreign', 200, 80, 400), dot('Jersey', 'cd_ot', 200, 80, 2)];
    expect(placeLabels(dots, { x: 10, y: 10, r: 1 })).toEqual([]);
  });
  it('CSS hides the labels on a map narrower than the scale they were placed for', () => {
    const css = readFileSync(join(__dirname, 'insights.css'), 'utf8');
    const m = /@container \(max-width: (\d+)px\) \{ \.ins-world-label \{ display: none; \} \}/.exec(css);
    expect(m, 'the container rule').not.toBeNull();
    expect(Number(m![1]) + 1).toBeGreaterThanOrEqual(LAND.w * LABEL_MIN_SCALE);
  });
});
