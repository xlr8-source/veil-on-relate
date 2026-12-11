// The nodes a question adds are hidden while the simulation settles them off screen, then fade in at their resting place (S3b-fix3).
// Pure bookkeeping: no sigma, no DOM, so the order of events can be tested (reveal.test.ts). The renderer asks it which nodes are
// hidden and how opaque a fading node is, and writes the answers into the graph.
import type { GraphMarks } from './graphState';

/** How long a node takes to fade in once it appears. */
export const REVEAL_FADE_MS = 200;

export class Reveal {
  private hidden = new Set<string>();
  /** node id -> the time its fade started */
  private fades = new Map<string, number>();

  hide(ids: Iterable<string>): void { for (const id of ids) this.hidden.add(id); }
  isHidden(id: string): boolean { return this.hidden.has(id); }
  get hiddenCount(): number { return this.hidden.size; }
  get fading(): boolean { return this.fades.size > 0; }

  /** Show every hidden node. With `fade` they start clear at `now`; without (reduced motion, or a plain redraw) they are opaque at once. */
  show(now: number, fade: boolean): string[] {
    const ids = [...this.hidden];
    this.hidden.clear();
    if (fade) for (const id of ids) this.fades.set(id, now);
    return ids;
  }

  /** A node left the view. */
  forget(id: string): void { this.hidden.delete(id); this.fades.delete(id); }
  clear(): void { this.hidden.clear(); this.fades.clear(); }

  /** 1 for a node that is not fading in, else 0 to 1 over REVEAL_FADE_MS. */
  opacity(id: string, now: number): number {
    const t0 = this.fades.get(id);
    return t0 === undefined ? 1 : Math.min(1, Math.max(0, (now - t0) / REVEAL_FADE_MS));
  }

  /** The nodes whose look must be rewritten at `now`: the ones still fading, and the ones that just finished (their last write is opaque). */
  step(now: number): string[] {
    const out: string[] = [];
    for (const [id, t0] of this.fades) {
      out.push(id);
      if (now - t0 >= REVEAL_FADE_MS) this.fades.delete(id);
    }
    return out;
  }
}

/**
 * When each lit node and edge of `marks` switches its light on: `now` plus its place in the chain times `stagger`. `only` limits it to
 * those ids: a node that was hidden when the question was marked is timed again from the moment it appears.
 */
export function lightTimes(marks: GraphMarks, now: number, stagger: number, only?: ReadonlySet<string>): Map<string, number> {
  const out = new Map<string, number>();
  for (const [id, v] of marks.nodes) if ((v.mark === 'lit' || v.glow !== null) && (!only || only.has(id))) out.set(id, now + (v.glow ?? 0) * stagger);
  for (const [id, v] of marks.edges) if (v.mark === 'lit' && (!only || only.has(id))) out.set(id, now + (v.order ?? 0) * stagger);
  return out;
}
