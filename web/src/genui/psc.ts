// The label follows the register-style PSC conditions shown by the fictional data. Below that test, a person is "connected".
// Nothing here ranks or scores a person.
import type { ChainCard } from '../contracts/ui';
import uiText from '../../../contracts/ui_text.json';
import { MAJORITY_MIN_BP } from '../graph/bands.mjs';

/** Bands are in basis points. "More than 25 percent" is a band that starts at 2501 or above. */
export const PSC_MORE_THAN_25 = 2501;

export interface FiledBand { lo: number | null; hi?: number | null; text: string | null }

/** True when a band floor is more than 25 percent. The label is a legal claim: only a real whole number counts, never a string or a float. */
const over25 = (lo: unknown): boolean => typeof lo === 'number' && Number.isInteger(lo) && lo >= PSC_MORE_THAN_25;

/** More than 25 percent of shares or votes, the right to appoint or remove directors, or significant influence or control. */
export function meetsPsc(b: FiledBand): boolean {
  if (over25(b.lo)) return true;
  return b.text === uiText.bands.appoints_directors || b.text === uiText.bands.significant_influence;
}

export type OwnerLabel = 'ubo' | 'connected' | null;

/**
 * The label the insights ranking and its checks read (Orbit PAGES-ARCH Q2, "our rule", not the legal test): the effective band of the
 * whole chain decides. The labels a visitor reads on an answer (the With AI tool row, the Without AI owners table and the chain card) are
 * the register's test, registerTest below (AI-T2c).
 * The label for the top of an ownership chain. Only a person can be a beneficial owner, and only the owners variant speaks
 * of owners. The effective band of the whole chain decides; with no effective band the first filed link does.
 * `excluded` is asked about the person at the top, before the rule: a person it names (one who is not ranked, or who asked not to be
 * shown) gets no label at all. Left out, the call is the rule alone, as Explore and the genui card use it.
 */
export function ownerLabel(card: ChainCard, excluded?: (personId: string) => boolean): OwnerLabel {
  if (card.variant !== 'owners') return null;
  const top = card.hops[0];
  if (!top || top.node.label !== 'Person') return null;
  if (excluded?.(top.node.id)) return null;
  const band: FiledBand | null = card.effective ?? (top.edge ? { lo: top.edge.lo, hi: top.edge.hi, text: top.edge.text } : null);
  if (!band) return null;
  return meetsPsc(band) ? 'ubo' : 'connected';
}

// ---- AI-T2c (Orbit ruling): the register's test for an indirect holding, Companies Act 2006 Sch 1A para 18 (with para 9). A person
// holds a share or right indirectly through a chain when they have a majority stake in each entity of the chain except the last, and the
// last entity holds the share or right in the company (more than 25 percent, or a right that counts). Not legal advice.
// AI-T2e (Orbit Q3): a majority stake is more than 50 percent by the filed share band, or a link filed with the right to appoint
// directors: Sch 1A para 18(3)(b), "A is a member of B and has the right to appoint or remove a majority of the board of directors of B".
// A link filed as significant influence only is never a majority: para 18(3)(d) is DOMINANT influence or control, which is not the PSC
// "significant influence or control", and the bands cannot show it. The range the graph file gives a link is never read here.

const RT = (uiText as unknown as {
  register_test: { ubo_demo: string; connected_because: string; reasons: Record<RegisterReason, string>; lines: Record<RegisterReason, string> };
}).register_test;
const BANDS = uiText.bands as Record<string, string>;
/** The share band wordings of a filed link text (graph/bands.mjs bandText puts the share part first), with the share floor each states. */
const SHARE_FLOORS: [string, number][] = [[BANDS['75_100']!, 7500], [BANDS['50_75']!, MAJORITY_MIN_BP], [BANDS['25_50']!, PSC_MORE_THAN_25], [BANDS.more_than_25!, PSC_MORE_THAN_25]];

/** The share floor (basis points) a filed link states by its share band, or null when it states none (a right only, or another kind). */
export function shareFloor(b: FiledBand): number | null {
  const first = typeof b.text === 'string' ? b.text.split('; ')[0] : null;
  return SHARE_FLOORS.find(([w]) => w === first)?.[1] ?? null;
}

/** The parts of a link text (bandText joins the share band and each right with "; "). */
const partsOf = (b: FiledBand): string[] => (typeof b.text === 'string' ? b.text.split('; ') : []);

/** True when the link is filed with the right to appoint (and remove) directors: a majority stake by Sch 1A para 18(3)(b) (AI-T2e Q3). */
export const hasBoardRight = (b: FiledBand): boolean => partsOf(b).includes(BANDS.appoints_directors!);

/**
 * The words for a link filed with the board right, with a {range} slot, or null for a link without it (AI-T2h, Orbit (c); AI-T2j,
 * review SHOULD-2): with a share band, "control through shares and the right to appoint most directors"; with no share band, the right
 * alone, "control through the right to appoint most directors", so no shares are claimed that are not filed.
 */
export const boardControlWords = (b: FiledBand): string | null =>
  !hasBoardRight(b) ? null : shareFloor(b) === null ? BANDS.board_control_right_only! : BANDS.board_control!;

/** A majority link: more than 50 percent by its share band, or the board right (para 18(3)(b)). Significant influence alone never is. */
export const isMajority = (b: FiledBand): boolean => hasBoardRight(b) || (shareFloor(b) ?? 0) >= MAJORITY_MIN_BP;

/**
 * Why the test does not count a person: the first link that fails, top first. `direct` is a one-link chain below the PSC conditions.
 * `influence_only` is a link above the last filed as significant influence only (AI-T2e Q3: not a majority stake).
 */
export type RegisterReason = 'under_half' | 'no_share_band' | 'influence_only' | 'last_link' | 'direct';
export interface RegisterTest {
  label: 'ubo' | 'connected';
  reason: RegisterReason | null;
  /** The words of a table cell or a tool row: the register-style test or "connected: <short reason>". */
  text: string;
  /** The one plain reason line a "connected" card shows under its kicker; null for a beneficial owner. */
  line: string | null;
}

const verdict = (reason: RegisterReason | null): RegisterTest => (reason === null
  ? { label: 'ubo', reason: null, text: RT.ubo_demo, line: null }
  : { label: 'connected', reason, text: RT.connected_because.replace('{reason}', RT.reasons[reason]), line: RT.lines[reason] });

/**
 * The register's test for the person at the top of a chain whose filed links, top first, are `links` (the last one into the company).
 * One link is a direct holding: the PSC conditions as filed (meetsPsc, a right such as significant influence counts). A longer chain passes
 * only when every link above the last is a majority link (more than 50 percent by its share band, or the right to appoint directors) and
 * the last is more than 25 percent or carries that right. A chain with a missing link gets null. `source` picks the words of a beneficial
 * owner: demo (the default, which claims no filing) or real.
 */
export function registerTest(links: readonly (FiledBand | null | undefined)[]): RegisterTest | null {
  if (links.length === 0 || links.some((l) => !l)) return null;
  const all = links as readonly FiledBand[];
  if (all.length === 1) return verdict(meetsPsc(all[0]!) ? null : 'direct');
  for (const l of all.slice(0, -1)) {
    if (isMajority(l)) continue;
    if (shareFloor(l) !== null) return verdict('under_half');
    return verdict(l.text === BANDS.significant_influence ? 'influence_only' : 'no_share_band');
  }
  const last = all[all.length - 1]!;
  return verdict(over25(shareFloor(last)) || hasBoardRight(last) ? null : 'last_link');
}

/**
 * The register-style test of a chain card, read from its links (never its worked-out effective range). Only a person at the top of an
 * owners card gets one; `excluded` is asked about that person first, as in ownerLabel.
 */
export function chainTest(card: ChainCard, excluded?: (personId: string) => boolean): RegisterTest | null {
  if (card.variant !== 'owners') return null;
  const top = card.hops[0];
  if (!top || top.node.label !== 'Person') return null;
  if (excluded?.(top.node.id)) return null;
  return registerTest(card.hops.slice(0, -1).map((h) => (h.edge ? { lo: h.edge.lo, hi: h.edge.hi, text: h.edge.text } : null)));
}
