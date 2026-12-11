// The pure rules of the view part of a case: what the graph publishes, and how it checks a case it is asked to open. The hook that wires it to the
// graph (useViewCase.ts) is thin; the decisions are here, where they are tested without a page. (OWNER-963: the form part went with Trace's question form.)
import type { SizeStep } from '../graph/sizes';
import type { ViewPart } from './schema';

/**
 * What the graph publishes: the size step, always (Explore opens on 1k, so Focus is no default: a case saved in Focus used to carry no step and
 * came back as 1k), and the pinned card if it is a company (a person's id never goes into a case).
 */
export function viewPart(step: SizeStep, pinned: { id: string; label: string } | null): ViewPart {
  const p = pinned && pinned.label === 'Company' ? pinned.id : undefined;
  return { s: step, ...(p !== undefined ? { p } : {}) };
}

/** What the graph does with a view part: the step to move to (null: stay) and the company card to pin (null: none). Anything the page does not have is dropped. */
export function checkView(v: ViewPart, ctx: { current: SizeStep; steps: readonly SizeStep[]; isCompany(id: string): boolean }): { size: SizeStep | null; pin: string | null } {
  return {
    size: v.s !== undefined && v.s !== ctx.current && ctx.steps.includes(v.s) ? v.s : null,
    pin: v.p !== undefined && ctx.isCompany(v.p) ? v.p : null,
  };
}
