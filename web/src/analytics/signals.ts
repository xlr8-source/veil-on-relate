// The signals of a company: neutral facts from the filings (DN 6.2 vocabulary, minus officer signals (O6) and minus possible_duplicate_controller,
// because MAYBE_SAME is not in the page). Each one is a rule over the facts and the walkers the dossier uses, and none says more than the filing.
import type { NodeId, EdgeId } from '../contracts/ui';
import { BAND_INTERVALS } from '../graph/bands.mjs';
import { ownersWalk, outsideWalk, type ChainItem, type Found } from '../relate/walk';
import { A, fill } from './text';
import { SIGNAL_CODES, type Signal, type SignalCode, type World } from './types';

/** Statements that say a controller exists or may exist but is not shown. The same set as UNDISCLOSED in src/ubograph/bulk/statements.py (a test compares them). */
export const UNDISCLOSED: ReadonlySet<string> = new Set([
  'psc-exists-but-not-identified', 'psc-details-not-confirmed', 'psc-contacted-but-no-response', 'awaiting-confirmation-from-psc',
  'steps-to-find-psc-not-yet-completed', 'at-least-one-beneficial-owner-unidentified', 'no-beneficial-owner-identified',
  'psc-has-failed-to-confirm-changed-details', 'restrictions-notice-issued-to-psc', 'information-not-provided-for-at-least-one-beneficial-owner',
  'at-least-one-beneficial-owner-unidentified-and-information-not-provided-for-at-least-one-beneficial-owner',
]);
/** The seven statements that also have a "-partnership" form. */
export const PARTNERSHIP_BASES: ReadonlySet<string> = new Set([
  'no-individual-or-entity-with-signficant-control', 'psc-exists-but-not-identified', 'psc-details-not-confirmed', 'steps-to-find-psc-not-yet-completed',
  'psc-contacted-but-no-response', 'psc-has-failed-to-confirm-changed-details', 'restrictions-notice-issued-to-psc',
]);
const PARTNERSHIP = '-partnership';
const baseOf = (code: string): string => (code.endsWith(PARTNERSHIP) && PARTNERSHIP_BASES.has(code.slice(0, -PARTNERSHIP.length)) ? code.slice(0, -PARTNERSHIP.length) : code);

/** True when a statement says a controller exists or may exist but is not shown. A partnership form counts like its base. */
export const isUndisclosed = (codes: readonly string[]): boolean => codes.some((c) => UNDISCLOSED.has(baseOf(c)));

/** The words for a statement code; a code the copy does not know reads as the generic line and never prints its slug. */
export const statementWords = (code: string): string => (A.statements as Record<string, string>)[code] ?? A.statements.other;

const MAJORITY_75 = BAND_INTERVALS.shares_75_100![0]!;
const sorted = (xs: Iterable<string>): string[] => [...new Set(xs)].sort();

export interface SignalWalks { owners: Found<ChainItem>; outside: Found<ChainItem> }

/** The signals of a company from walks the caller already made (the dossier shares its own, so nothing is walked twice). */
export function signalsFrom(world: World, id: NodeId, walks: SignalWalks): Signal[] {
  const f = world.facts.companies[id];
  if (!f) return [];
  const { index } = world;
  const holders = index.inControls.get(id) ?? [];
  const out: Signal[] = [];
  const add = (code: SignalCode, arg: string | null, text: string, nodes: Iterable<NodeId>, edges: Iterable<EdgeId> = []): void => {
    out.push({ code, arg, text, refs: { nodes: sorted(nodes), edges: sorted(edges) } });
  };
  const items = walks.owners.items;
  const label = (n: NodeId) => index.nodes.get(n)?.label;
  const loopy = (n: NodeId) => world.facts.companies[n]?.loop === 1;
  const unnamed = (n: NodeId) => world.facts.entities[n]?.unnamed === 1;

  for (const code of SIGNAL_CODES) {
    switch (code) {
      case 'no_psc_registered':
        if (holders.length === 0 && !isUndisclosed(f.statements)) add(code, null, A.signals.no_psc_registered, [id]);
        break;
      case 'psc_statement':
        for (const s of [...f.statements].sort()) add(code, s, fill(A.signals.psc_statement, { statement: statementWords(s) }), [id]);
        break;
      case 'undisclosed_controller': {
        const hit = items.filter((i) => label(i.top) === 'Company' && isUndisclosed(world.facts.companies[i.top]?.statements ?? []));
        if (hit.length > 0) add(code, null, A.signals.undisclosed_controller, hit.flatMap((i) => i.nodes), hit.flatMap((i) => i.edges));
        break;
      }
      case 'single_controller_75':
        if (holders.length === 1 && (holders[0]!.lo ?? 0) >= MAJORITY_75) add(code, null, A.signals.single_controller_75, [id, holders[0]!.src], [holders[0]!.id]);
        break;
      case 'chain_depth_3plus': {
        const deep = items.filter((i) => i.layers >= 3);
        if (deep.length > 0) add(code, null, A.signals.chain_depth_3plus, deep.flatMap((i) => i.nodes), deep.flatMap((i) => i.edges));
        break;
      }
      case 'in_cycle':
        if (f.loop === 1) add(code, null, A.signals.in_cycle, [id]);
        break;
      case 'controlled_through_loop': {
        const hit = items.filter((i) => i.nodes.some((n) => n !== id && loopy(n)));
        if (hit.length > 0) add(code, null, A.signals.controlled_through_loop, hit.flatMap((i) => i.nodes), hit.flatMap((i) => i.edges));
        break;
      }
      case 'control_outside_uk':
        if (walks.outside.items.length > 0) add(code, null, A.signals.control_outside_uk, walks.outside.nodes, walks.outside.edges);
        break;
      case 'controller_unnamed': {
        const named = new Set([...holders.map((e) => e.src), ...items.map((i) => i.top)].filter((n) => label(n) === 'Entity' && unnamed(n)));
        if (named.size > 0) add(code, null, A.signals.controller_unnamed, [id, ...named]);
        break;
      }
      case 'address_shared_20plus':
        if (f.address_shared === '20+') add(code, null, fill(A.signals.address_shared_20plus, { address_scope: A.address_scope.demo }), [id]);
        break;
      case 'status_not_active':
        if (f.status !== 'active') {
          const words = (A.company_status as Record<string, string>)[f.status] ?? A.company_status.other;
          add(code, f.status in A.company_status ? f.status : null, fill(A.signals.status_not_active, { status: words }), [id]);
        }
        break;
      case 'slice_edge':
        if ((f.cut_below ?? 0) > 0) add(code, null, A.signals.slice_edge, [id]);
        break;
    }
  }
  return out;
}

/** The signals of a company in this world, by the rules of arch sec 5.3. Pure. */
export function signalsOf(world: World, companyId: NodeId): Signal[] {
  if (!world.facts.companies[companyId]) return [];
  return signalsFrom(world, companyId, { owners: ownersWalk(world.index, companyId, 8), outside: outsideWalk(world.index, companyId, 8) });
}
