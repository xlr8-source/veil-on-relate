// The geometry of the Offshore card's world map (owner #621, D-55). Pure: no figures live here, only geography (where a jurisdiction is) and the rule that turns a count into a dot.
// Land: Natural Earth 110m land (public domain), clipped to the accepted crop (North America to Cyprus, 16 N to 64 N) and simplified into one path by the round 3 mockup's land.py.
// Projection: plain equirectangular with a standard parallel at 38 N; `kx` and `ky` in the asset are its units per degree.
import type { MapRow } from '../../insights/model';
import land from './world-land.json';

export const LAND: { d: string; w: number; h: number; kx: number; ky: number; lon0: number; lat1: number } = land;

/** Where each jurisdiction is drawn, as [longitude, latitude]: the island for a small territory, a central point for a country. A place missing here is set apart, never guessed. */
const PLACES: Readonly<Record<string, readonly [number, number]>> = {
  // Crown Dependencies and Overseas Territories
  'Jersey': [-2.13, 49.21], 'Guernsey': [-2.59, 49.46], 'Isle of Man': [-4.55, 54.24], 'Gibraltar': [-5.35, 36.14], 'Bermuda': [-64.75, 32.3],
  'Cayman Islands': [-81.2, 19.3], 'British Virgin Islands': [-64.6, 18.4], 'Anguilla': [-63.05, 18.22], 'Turks and Caicos Islands': [-71.8, 21.8], 'Montserrat': [-62.19, 16.74],
  // other jurisdictions
  'United States': [-98.5, 39.8], 'Canada': [-100, 56], 'Bahamas': [-77.4, 24.7], 'Ireland': [-8, 53.4], 'Portugal': [-8, 39.6], 'Spain': [-3.7, 40.2],
  'France': [2.5, 46.6], 'Belgium': [4.6, 50.6], 'Netherlands': [5.3, 52.2], 'Luxembourg': [6.1, 49.8], 'Switzerland': [8.2, 46.8], 'Liechtenstein': [9.55, 47.16],
  'Monaco': [7.42, 43.74], 'Germany': [10.4, 51.1], 'Denmark': [9.5, 56], 'Norway': [9.5, 61], 'Sweden': [15, 61], 'Poland': [19.4, 52], 'Austria': [14.5, 47.6],
  'Italy': [12.6, 42.8], 'Malta': [14.4, 35.9], 'Greece': [22, 39.1], 'Cyprus': [33.4, 35.1], 'Israel': [34.9, 31],
  'United Arab Emirates': [54.3, 24], 'Singapore': [103.8, 1.35], 'Hong Kong': [114.2, 22.3],
};
/** The short name an offshore dot is labelled with on the map (D-55 build notes). */
const SHORT: Readonly<Record<string, string>> = { 'Cayman Islands': 'Cayman', 'British Virgin Islands': 'BVI', 'Turks and Caicos Islands': 'Turks and Caicos' };

/** Dot radius of the largest place, and the floor that keeps a one-company place visible (map units, about a pixel each on a desktop card). */
export const R_MAX = 6;
export const R_MIN = 2;
/** The UK mark the offshore flows end at. */
const UK: readonly [number, number] = [-1.5, 52.6];
const UK_R = 3.4;
/** Air kept between two dots after they are pushed apart. */
const GAP = 1.25;

export const project = (lon: number, lat: number): [number, number] => [(lon - LAND.lon0) * LAND.kx, (LAND.lat1 - lat) * LAND.ky];

/** A proportional symbol: the dot's AREA follows the count, the largest place gets R_MAX, nothing goes below R_MIN. */
export const dotRadius = (count: number, max: number): number => Math.max(R_MIN, R_MAX * Math.sqrt(Math.max(0, count) / Math.max(1, max)));

export interface Dot { row: MapRow; lon: number; lat: number; x: number; y: number; r: number; label: string }
export interface MapLayout { dots: Dot[]; beyond: MapRow[]; uk: { x: number; y: number; r: number }; max: number }

/** Pushes overlapping dots apart along the line between them until none overlaps (the UK mark stays put), then keeps each inside the map. Deterministic: same rows, same picture. */
function relax(dots: Dot[], uk: { x: number; y: number; r: number }): void {
  const clamp = (d: Dot) => {
    d.x = Math.min(LAND.w - d.r, Math.max(d.r, d.x));
    d.y = Math.min(LAND.h - d.r, Math.max(d.r, d.y));
  };
  for (let round = 0; round < 400; round++) {
    let moved = false;
    for (let i = 0; i < dots.length; i++) {
      const a = dots[i]!;
      const ux = a.x - uk.x, uy = a.y - uk.y, ud = Math.hypot(ux, uy), uneed = a.r + uk.r + GAP;
      if (ud < uneed) {
        const k = ud > 1e-6 ? (uneed - ud) / ud : 0;
        a.x += ud > 1e-6 ? ux * k : -uneed; a.y += uy * k; moved = true;
      }
      for (let j = i + 1; j < dots.length; j++) {
        const b = dots[j]!;
        const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy), need = a.r + b.r + GAP;
        if (d >= need) continue;
        const [nx, ny] = d > 1e-6 ? [dx / d, dy / d] : [1, 0];
        const push = (need - d) / 2;
        a.x -= nx * push; a.y -= ny * push; b.x += nx * push; b.y += ny * push;
        moved = true;
      }
    }
    dots.forEach(clamp);
    if (!moved) return;
  }
}

const byCompanies = (a: MapRow, b: MapRow) => b.companies - a.companies || (a.place < b.place ? -1 : a.place > b.place ? 1 : 0);

/**
 * Where each known place goes: a dot inside the crop, or the `beyond` list (east of the crop, or in no table above). Dots are in drawing order: the other jurisdictions first, the
 * offshore ones on top (D-55 build notes), largest first within each, so a small dot is never hidden under a big one.
 */
export function layoutMap(rows: readonly MapRow[]): MapLayout {
  const max = Math.max(1, ...rows.map((r) => r.companies));
  const [ux, uy] = project(...UK);
  const uk = { x: ux, y: uy, r: UK_R };
  const dots: Dot[] = [];
  const beyond: MapRow[] = [];
  for (const row of rows) {
    const at = PLACES[row.place];
    const [x, y] = at ? project(...at) : [-1, -1];
    if (!at || x < 0 || x > LAND.w || y < 0 || y > LAND.h) { beyond.push(row); continue; }
    dots.push({ row, lon: at[0], lat: at[1], x, y, r: dotRadius(row.companies, max), label: SHORT[row.place] ?? row.place });
  }
  dots.sort((a, b) => Number(a.row.kind === 'cd_ot') - Number(b.row.kind === 'cd_ot') || byCompanies(a.row, b.row));
  relax(dots, uk);
  return { dots, beyond: beyond.sort(byCompanies), uk, max };
}

// ---- the short labels of the offshore dots (D-55 build notes) ----
/** A label's line box in CSS px (insights.css .ins-world-label: 12 px type on a 16 px line), the gap to its dot, and a generous width per character plus side padding. */
export const LABEL_H = 16;
const LABEL_GAP = 3;
const CHAR_W = 7.4;
const LABEL_PAD = 6;
/** The narrowest map the labels are drawn on, in px per map unit (0.82 = a 323 px wide map; a 390 px phone gives 0.83). Below it CSS hides them (insights.css @container; the line
 *  under the map names every place). */
export const LABEL_MIN_SCALE = 0.82;

/** A label: beside its dot on side `side`, its near edge at map x `ax`, centred on map y `y` moved `dy` CSS px. */
export interface Label { dot: Dot; text: string; side: 'l' | 'r'; ax: number; y: number; dy: number }
type Box = { x0: number; y0: number; x1: number; y1: number };

/** The box a label covers, in map units, when the map is drawn at `scale` px per unit. A larger scale only shrinks it toward its anchor, so a box clear at the minimum scale stays clear above it. */
export function labelBox(l: Label, scale: number): Box {
  const w = (l.text.length * CHAR_W + LABEL_PAD) / scale;
  const x0 = l.side === 'l' ? l.ax - LABEL_GAP / scale - w : l.ax + LABEL_GAP / scale;
  const y0 = l.y + (l.dy - LABEL_H / 2) / scale;
  return { x0, y0, x1: x0 + w, y1: y0 + LABEL_H / scale };
}

const hit = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

/**
 * Where each offshore dot's short label goes: a close pair (Guernsey and Jersey) gets one column left of both, stacked down from the upper dot; any other label takes the first
 * of left, right, left above, right above, left below, right below that covers no dot, no UK mark and no earlier label and stays inside the map (checked at LABEL_MIN_SCALE).
 */
export function placeLabels(dots: readonly Dot[], uk: { x: number; y: number; r: number }): Label[] {
  const marks: Box[] = [...dots, uk].map((d) => ({ x0: d.x - d.r, y0: d.y - d.r, x1: d.x + d.r, y1: d.y + d.r }));
  const placed: Label[] = [];
  const fits = (l: Label): boolean => {
    const b = labelBox(l, LABEL_MIN_SCALE);
    return b.x0 >= 0 && b.x1 <= LAND.w && b.y0 >= 0 && b.y1 <= LAND.h && !marks.some((m) => hit(b, m)) && !placed.some((p) => hit(b, labelBox(p, LABEL_MIN_SCALE)));
  };
  const offshore = dots.filter((d) => d.row.kind === 'cd_ot').sort((a, b) => a.y - b.y || a.x - b.x);
  for (let i = 0; i < offshore.length;) {
    let j = i + 1;
    while (j < offshore.length && offshore[j]!.y - offshore[j - 1]!.y < 12 && Math.abs(offshore[j]!.x - offshore[j - 1]!.x) < 30) j++;
    const group = offshore.slice(i, j);
    i = j;
    if (group.length > 1) {
      const ax = Math.min(...group.map((d) => d.x - d.r));
      const column = group.map((dot, k): Label => ({ dot, text: dot.label, side: 'l', ax, y: group[0]!.y, dy: 4 + k * LABEL_H }));
      if (column.every(fits)) { placed.push(...column); continue; }
    }
    for (const dot of group) {
      // a label beside a dot near the top or bottom edge slides along it to stay inside the map
      const inside = (dy: number) => Math.min(Math.max(dy, LABEL_H / 2 + 0.5 - dot.y * LABEL_MIN_SCALE), (LAND.h - dot.y) * LABEL_MIN_SCALE - LABEL_H / 2 - 0.5);
      const tries = ([['l', 0], ['r', 0], ['l', -LABEL_H], ['r', -LABEL_H], ['l', LABEL_H], ['r', LABEL_H]] as const)
        .map(([side, dy]): Label => ({ dot, text: dot.label, side, ax: side === 'l' ? dot.x - dot.r : dot.x + dot.r, y: dot.y, dy: inside(dy) }));
      const t = tries.find(fits);
      if (t) placed.push(t);   // no clear spot: no label (the line under the map names every offshore place)
    }
  }
  return placed;
}
