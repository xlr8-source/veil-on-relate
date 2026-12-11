// Islands of a big live view (EXPLORE-1K-PHYS-2). Orbit's pre-screen of the fixed 1k step: one uniform disc, the small ownership trees spread
// evenly through it, nothing showing where one group ends. Here each connected component is an island: it is laid out on its own (its nodes
// repel each other and are pulled to the island's own centre, physics.ts), and the islands are packed apart with a clear gap.
// EXPLORE-1K-PHYS-3 (Orbit pre-screen): packing each island at the free spot nearest the biggest one set the small trees on two rings
// round the big group, and the owner's complaint was rings. The islands are now a loose scatter in a box of the panel's shape (as wide as
// the room on a desktop, tall on a phone), the big group on the box's left side. Pure and deterministic: the same nodes and links give the same islands and the
// same centres, in whatever order they come.

/** An island to place: its key, the radius of the disc it settles into, px, and its node count. */
export interface IslandDisc { key: string; r: number; size: number }
/** An island that already has its place. */
export interface PlacedIsland extends IslandDisc { x: number; y: number }

/** Clear room kept between the discs of two islands, px. The discs are 1.2 times the trees' predicted radius, so the hulls stand further apart than this: the narrowest hull gap on the desktop page path is 101 px (the test asks one link length, 92). */
export const ISLAND_GAP = 60;
/** The panel's width over its height when the caller does not know it (a desktop stage). */
export const DEFAULT_ASPECT = 1.6;
/** Spots tried round each placed island (every 10 degrees). */
const ANGLES = 36;
/** Share of the box the islands' footprints (each disc and half the gap round it) fill at first; the box grows when an island finds no room. */
const FILL = 0.7;
/** How much the box grows when an island finds no free spot in it. */
const GROW = 1.03;
/** Extra room, up to this share of the gap, a small island keeps from the biggest one, so the islands next to it do not sit on its circle. */
const LOOSE = 1.5;
/** Each island keeps a random inset from the box's sides, up to this share of its own radius and the gap, so the islands on the edge do not line up. */
const RAGGED = 1;
/** Where the biggest island sits on the box's left side: this share of the way from the middle to the top. */
const BIG_UP = 0.3;
/** In a round pack next to placed islands, the biggest island sits this share of the way from the circle's middle to its rim. */
const BIG_OFF = 0.35;

/** Each node's island: the smallest id of its connected component. `links` are pairs of node ids; a link to a node not listed is ignored. */
export function islandKeys(ids: readonly string[], links: Iterable<readonly [string, string]>): Map<string, string> {
  const up = new Map<string, string>(ids.map((id) => [id, id]));
  const root = (a: string): string => {
    let r = a;
    while (up.get(r) !== r) r = up.get(r)!;
    for (let c = a; c !== r;) { const n = up.get(c)!; up.set(c, r); c = n; }
    return r;
  };
  for (const [a, b] of links) {
    if (!up.has(a) || !up.has(b)) continue;
    const ra = root(a), rb = root(b);
    // the smaller root wins, so every component is named by its smallest id whatever the order of the links
    if (ra !== rb) { if (ra < rb) up.set(rb, ra); else up.set(ra, rb); }
  }
  return new Map(ids.map((id) => [id, root(id)]));
}

/** Biggest first (by node count, then radius), ties by key: the order islands are placed in, whatever order they were given in. */
const byPlace = (a: IslandDisc, b: IslandDisc): number => b.size - a.size || b.r - a.r || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

const UNIT = Array.from({ length: ANGLES }, (_, k) => [Math.cos((k / ANGLES) * Math.PI * 2), Math.sin((k / ANGLES) * Math.PI * 2)] as const);

/** A seeded number in [0, 1) from three integers (a 32-bit mix): the same spot of the same island always gets the same draw. */
function draw(a: number, b: number, c: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35) ^ Math.imul(c + 0x27d4eb2f, 0x165667b1);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * Place islands as discs that keep `gap` clear of each other, as a loose scatter that fills a box of the panel's shape (`aspect`, its width
 * over its height): no ring round anything. The box holds the islands' footprints (each disc and half the gap round it) at FILL. With
 * nothing placed, the biggest island sits on the box's left side, a little above the middle, and the box grows away from it; islands
 * already `placed` stay where they are and the box is centred on them. Each next island, biggest first, goes to a free spot that touches a
 * placed island (at its own distance plus the gap: every 10 degrees round it, and in the notch where it touches two) and lies inside the
 * box less its own random inset; of those, the spot with the lowest seeded draw, so the pack is dense like a pack but the spot is not the
 * one nearest anything: no shells, no rows. A small island keeps a seeded extra room from the biggest one, so the islands next to it do not
 * sit on its circle. When no spot is left the box grows a little. Deterministic: a fixed order and seeded draws; the same islands in any
 * order get the same centres. A placed island with no free spot round it is not tried again for islands as big until the box grows, and a
 * grid finds the islands near a spot: the 110 islands of the 800-node demo's whole view pack in under 10 ms (the figure measured on the earlier 61-island 1k step), 1,000 islands in about 1.3 s.
 */
export function packIslands(discs: readonly IslandDisc[], gap = ISLAND_GAP, placed: readonly PlacedIsland[] = [], aspect = DEFAULT_ASPECT, round = false): Map<string, [number, number]> {
  const out = new Map<string, [number, number]>();
  const order = [...discs].sort(byPlace);
  const all = [...order, ...placed];
  if (all.length === 0) return out;
  const shape = Number.isFinite(aspect) && aspect > 0 ? Math.min(4, Math.max(0.25, aspect)) : DEFAULT_ASPECT;
  const loose = LOOSE * gap;
  // the widest island still to come after the first, with the widest extra room: two placed islands farther apart than their radii and two
  // of its widths plus gaps share no spot that touches both
  const widest = Math.max(0, ...(placed.length > 0 ? order : order.slice(1)).map((d) => d.r)) + loose;
  const cell = Math.max(32, 2 * (Math.min(...all.map((d) => d.r)) + gap));
  // the box: the footprints at FILL, of the panel's shape; round the placed islands when there are some
  const foot = all.reduce((t, d) => t + Math.PI * (d.r + gap / 2) ** 2, 0);
  let h = Math.sqrt(foot / FILL / shape);
  let cx = 0, cy = 0;
  if (placed.length > 0) {
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const p of placed) { a0 = Math.min(a0, p.x - p.r); a1 = Math.max(a1, p.x + p.r); b0 = Math.min(b0, p.y - p.r); b1 = Math.max(b1, p.y + p.r); }
    cx = (a0 + a1) / 2; cy = (b0 + b1) / 2;
    h = Math.max(h, b1 - b0, (a1 - a0) / shape);
  }
  // at least as tall and as wide as the widest island
  const widestAll = Math.max(...all.map((d) => d.r));
  h = Math.max(h, 2 * widestAll, (2 * widestAll) / shape);
  const w = h * shape;
  let x0 = cx - w / 2, x1 = cx + w / 2, y0 = cy - h / 2, y1 = cy + h / 2;
  // GRAPH-WATER (owner #805): round, the islands fill a circle of the footprints' area at FILL (a square box drew a rectangle)
  let rr = Math.max(Math.sqrt(foot / FILL / Math.PI), widestAll, h / 2);
  const at: PlacedIsland[] = [];
  const extra: number[] = [];
  const near: number[][] = [];
  let full: number[] = [];
  const grid = new Map<number, number[]>();
  const cells = (x: number, y: number, r: number, visit: (k: number) => boolean | void): void => {
    for (let gx = Math.floor((x - r) / cell); gx <= Math.floor((x + r) / cell); gx++) {
      for (let gy = Math.floor((y - r) / cell); gy <= Math.floor((y + r) / cell); gy++) if (visit((gx + 32768) * 65536 + gy + 32768) === false) return;
    }
  };
  const add = (p: PlacedIsland, big: boolean): void => {
    const i = at.length;
    at.push(p);
    extra.push(big ? 1 : 0);
    near.push([]);
    full.push(Infinity);
    cells(p.x, p.y, p.r + gap / 2 + (big ? loose : 0), (k) => { const l = grid.get(k); if (l) l.push(i); else grid.set(k, [i]); });
    for (let j = 0; j < i; j++) {
      const q = at[j]!;
      if (Math.hypot(p.x - q.x, p.y - q.y) <= p.r + q.r + 2 * (widest + gap) + loose) { near[i]!.push(j); near[j]!.push(i); }
    }
  };
  /** The room an island of radius `r` (its extra room from the biggest island `mine`) keeps from placed island i. */
  const keep = (i: number, r: number, mine: number): number => at[i]!.r + r + gap + extra[i]! * mine;
  const free = (x: number, y: number, r: number, mine: number): boolean => {
    let ok = true;
    cells(x, y, r + gap / 2, (k) => {
      for (const i of grid.get(k) ?? []) {
        const p = at[i]!;
        const need = keep(i, r, mine) - 1e-6;
        if ((x - p.x) ** 2 + (y - p.y) ** 2 < need * need) { ok = false; return false; }
      }
      return true;
    });
    return ok;
  };
  // the biggest placed island is the one the others keep extra room from
  [...placed].sort(byPlace).forEach((p, i) => add(p, i === 0));
  order.forEach((d, n) => {
    if (at.length === 0) {
      // the biggest island: on the box's left side, a little above the middle (the box grows to the right)
      const x = round ? cx - 0.35 * (rr - d.r) : x0 + d.r, y = round ? cy + 0.25 * (rr - d.r) : cy + BIG_UP * Math.max(0, h / 2 - d.r);
      add({ ...d, x, y }, true);
      out.set(d.key, [x, y]);
      return;
    }
    // this island's own extra room from the biggest one, and its own inset from the box's sides
    const mine = draw(n, 0x10, 0x5eed) * loose;
    const inset = draw(n, 0x11, 0x5eed) * RAGGED * (d.r + gap);
    let bx = 0, by = 0, best = Infinity;
    for (;;) {
      const l = x0 + d.r + inset, r = x1 - d.r - inset, b = y0 + d.r + inset, t = y1 - d.r - inset;
      // true unless the spot is surely taken (or outside the box): a spot with a higher draw than the best so far is not checked
      const consider = (x: number, y: number, a: number, c: number): boolean => {
        if (round ? n > 0 && Math.hypot(x - cx, y - cy) > rr - d.r - inset : x < l || x > r || y < b || y > t) return false;
        const score = draw(n, a, c);
        if (score >= best) return true;
        if (!free(x, y, d.r, mine)) return false;
        best = score; bx = x; by = y;
        return true;
      };
      for (let i = 0; i < at.length; i++) {
        if (d.r >= full[i]!) continue;
        const p = at[i]!;
        const reach = keep(i, d.r, mine);
        let room = false;
        UNIT.forEach(([ux, uy], k) => { if (consider(p.x + ux * reach, p.y + uy * reach, i, k)) room = true; });
        for (const j of near[i]!) {
          const q = at[j]!;
          const r2 = keep(j, d.r, mine);
          const dx = q.x - p.x, dy = q.y - p.y;
          const dist = Math.hypot(dx, dy);
          if (dist === 0 || dist > reach + r2 || dist < Math.abs(reach - r2)) continue;
          const along = (reach * reach - r2 * r2 + dist * dist) / (2 * dist);
          const hh = Math.sqrt(Math.max(0, reach * reach - along * along));
          const ox = p.x + (dx * along) / dist, oy = p.y + (dy * along) / dist;
          if (consider(ox - (dy * hh) / dist, oy + (dx * hh) / dist, i, ANGLES + 2 * j)) room = true;
          if (consider(ox + (dy * hh) / dist, oy - (dx * hh) / dist, i, ANGLES + 2 * j + 1)) room = true;
        }
        if (!room) full[i] = d.r;
      }
      if (best < Infinity) break;
      // no free spot in the box: a little more room (away from the biggest island when it was placed here), the islands placed so far stay
      const g = GROW - 1;
      const gw = (x1 - x0) * g, gh = (y1 - y0) * g;
      rr *= GROW;
      if (placed.length === 0) x1 += gw; else { x0 -= gw / 2; x1 += gw / 2; }
      y0 -= gh / 2; y1 += gh / 2;
      full = full.map(() => Infinity);
    }
    add({ ...d, x: bx, y: by }, false);
    out.set(d.key, [bx, by]);
    // GRAPH-WATER step 2: next to islands already placed (the Focus chain kept on screen), the biggest island goes where it fits and sits
    // on the circle's rim, the circle reaching past the placed ones, so the others fill the rest round both (a circle centred on the chain
    // alone was stretched one way by a big island; one centred on the big island set the others on a ring round it). GRAPH-WATER round 3:
    // BIG_OFF of the way from the middle to the rim, not on it: on the rim the big island's 446 nodes pulled the node centroid so far that 10%
    // of the nodes lay outside the round outline (pin 1)
    if (round && n === 0 && placed.length > 0) {
      const ux = cx - bx, uy = cy - by, u = Math.hypot(ux, uy) || 1;
      for (let i = 0; i < 2; i++) {
        cx = bx + (ux / u) * (rr - d.r) * BIG_OFF; cy = by + (uy / u) * (rr - d.r) * BIG_OFF;
        rr = Math.max(rr, ...at.map((p) => Math.hypot(p.x - cx, p.y - cy) + p.r));
      }
    }
  });
  return out;
}
