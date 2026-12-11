// The two ways to explore. Code ids: `ai` (the chat) and `relate` (Trace: the ownership report). The words a visitor reads are
// in ../shared/layoutStrings.ts. The address carries the mode as ?mode=relate; everything else, and no value at all, is AI.
import type { Health } from '../../backend/types';

export type ExploreMode = 'ai' | 'relate';

/** The mode a ?mode= value names. Only the exact word `relate` opens Without AI; any other value is the safe default, AI. */
export function parseMode(q?: string | null): ExploreMode {
  return q === 'relate' ? 'relate' : 'ai';
}

/** The address of a mode on Explore (written with history.replaceState, never a new entry). A subject carries the store it was picked on (caseStore), so a
 *  history entry read on another store opens no record (R3-FIX7-1203); an address with no store names the demo. */
export function modeHref(m: ExploreMode, subject?: string | null, store?: string): string {
  if (m === 'ai') return '#/explore';
  if (!subject) return '#/explore?mode=relate';
  return `#/explore?mode=relate&subject=${encodeURIComponent(subject)}${store ? `&store=${encodeURIComponent(store)}` : ''}`;
}

/** True only when a live AI sits behind the chat: a visitor's own key or a hosted agent. Recorded replays do not count. */
export function aiLive(h: Health | null): boolean {
  return h?.agent === 'byok' || h?.agent === 'hosted';
}
