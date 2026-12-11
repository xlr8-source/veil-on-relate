// The load sequence of the traced chain, as pure functions of the time since the first live frame (HERO-FINAL, owner ruling 19 Nov).
// ONE light. Company A, at the bottom, lights first; then the light leaves it and travels up the chain, one link every LINK_EVERY seconds at
// a steady pace, and each node lights as the light reaches it: Holding B, Holding C, Holding D and Person A last. Nothing starts from Person A.

/** Seconds the light takes over one link. */
export const LINK_EVERY = 0.4;
/** Seconds after the first frame at which the light leaves Company A (Company A has begun to light by then). */
export const LIGHT_FROM = 0.2;
/** Seconds one node takes to go from unlit to lit. */
export const STEP_FADE = 0.3;
/** Seconds after which the "Drag a node" hint starts to come in: once Person A is lit. */
export const HINT_AT = 2.1;
const HINT_FADE = 0.4;

export interface Reveal {
  /** Company A, Holding B, Holding C, Holding D, the owner: 0 unlit, 1 lit. */
  node: [number, number, number, number, number];
  /** How much of each link the light has drawn, from its lower end: A to B, B to C, C to D, D to the owner. */
  edge: [number, number, number, number];
  hint: number;
}

const clamp = (v: number): number => Math.max(0, Math.min(1, v));
const ramp = (t: number, from: number, len: number): number => clamp((t - from) / len);
const ease = (v: number): number => v * v * (3 - 2 * v);

export function reveal(seconds: number, motion: boolean): Reveal {
  if (!motion) return { node: [1, 1, 1, 1, 1], edge: [1, 1, 1, 1], hint: 0 };
  // where the light is, in links from Company A: 0 at Company A, 4 at Person A
  const head = Math.max(0, (seconds - LIGHT_FROM) / LINK_EVERY);
  const edge = (k: number): number => clamp(head - k);
  // a node lights as the light arrives at it; Company A lights from the first frame
  const node = (k: number): number => ease(ramp(seconds, k === 0 ? 0 : LIGHT_FROM + k * LINK_EVERY, STEP_FADE));
  return {
    node: [node(0), node(1), node(2), node(3), node(4)],
    edge: [edge(0), edge(1), edge(2), edge(3)],
    hint: ease(ramp(seconds, HINT_AT, HINT_FADE)),
  };
}
