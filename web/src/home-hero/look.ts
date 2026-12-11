// The look of the hero's background network as numbers, in one place: how big a node is, how a cluster spreads, how often an edge is
// dashed. The hero (graph.ts, paint.ts, still.ts) draws with these, and so does the decorative field on other surfaces (deco-nodes), so
// the two can never drift apart. This file imports nothing: a page that only wants the look does not pull the hero's engine with it.

export const HUB_R = 4.5;
export const LEAF_R = 2.4;
/** The dash of a dashed edge, in px: on, off. */
export const DASH = [3, 3] as const;

/** A leaf sits between these two distances from its hub. */
export const LEAF_NEAR = 18;
export const LEAF_FAR = 48;
/** Two clusters are tied by a longer edge only when their hubs are nearer than this. */
export const CROSS_REACH = 190;
/** How often: a leaf's edge is dashed, a cluster is tied to a near one, that tie is dashed. */
export const ODDS = { leafDashed: 0.06, cross: 0.3, crossDashed: 0.1 } as const;
/** The least distance between two hubs in the wide hero, and how many dart throws it makes per px of its box (5200 over 1366 by 620). */
export const HUB_SPACING = 59.5;
export const WIDE_TRIES = 5200;
export const TRIES_PER_PX = WIDE_TRIES / (1366 * 620);
/** How many leaves an ordinary hub asks for: mostly few, now and then many. */
export const leafCount = (R: () => number): number => 3 + Math.floor(R() * R() * 8);

/** One decimal, as the SVG strings carry it. */
export const r1 = (v: number): string => (Math.round(v * 10) / 10).toString();
/** A full circle as one SVG path piece, so every node of a layer goes into one path. */
export const circle = (x: number, y: number, r: number): string => `M${r1(x + r)} ${r1(y)}a${r} ${r} 0 1 0 ${-2 * r} 0a${r} ${r} 0 1 0 ${2 * r} 0`;
