// The chat a Saved cases row keeps in this browser. It lives ONLY in the list entry (localStorage), never in the address, which can be shared.
// Only questions and answers are kept (notices are not), and every row read back is checked again, since storage is not trusted.
import type { BoundView } from '../agent/viewParts';
import type { Sync, UiPayload } from '../contracts/ui';

export type StoredTurn =
  | { role: 'user'; text: string; example?: boolean }
  | { role: 'answer'; ui: UiPayload; view?: BoundView; summary?: string; caption: string | null; relate: { ms: number; label?: string } | null; example?: boolean; fallback?: boolean; legacy?: boolean; recorded?: boolean };

/** Keep the graph state the visitor left with the newest answer. Earlier answers keep their own graph state. */
export function withStanding<T extends { role: 'answer'; ui: UiPayload } | { role: 'user' | 'notice' }>(turns: readonly T[], standing: Sync): readonly T[] {
  const latest = turns.map((turn) => turn.role).lastIndexOf('answer');
  const answer = turns[latest];
  if (answer?.role !== 'answer' || answer.ui.sync === standing) return turns;
  return turns.map((turn, index) => index === latest ? { ...answer, ui: { ...answer.ui, sync: standing } } : turn);
}

/** The most a kept chat may weigh as JSON: twelve rows then stay far under the storage quota. */
export const CHAT_MAX_CHARS = 60_000;
const TEXT_MAX = 2000;

const obj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const flags = (t: Record<string, unknown>, keys: readonly string[]): Record<string, boolean> =>
  Object.fromEntries(keys.filter((k) => typeof t[k] === 'boolean').map((k) => [k, t[k] as boolean]));

function readTurn(t: unknown): StoredTurn | 'skip' | null {
  if (!obj(t)) return null;
  if (t['role'] === 'notice') return 'skip';
  if (t['role'] === 'user') {
    const text = t['text'];
    return typeof text === 'string' && text.length > 0 && text.length <= TEXT_MAX ? { role: 'user', text, ...flags(t, ['example']) } : null;
  }
  if (t['role'] !== 'answer') return null;
  const ui = t['ui'];
  const relate = t['relate'];
  const goodRelate = relate === null || (obj(relate) && typeof relate['ms'] === 'number' && Number.isFinite(relate['ms']) && (relate['label'] === undefined || typeof relate['label'] === 'string'));
  if (!obj(ui) || !Array.isArray(ui['components']) || !obj(ui['sync']) || !goodRelate) return null;
  if (!(t['caption'] === null || typeof t['caption'] === 'string')) return null;
  return {
    role: 'answer', ui: ui as unknown as UiPayload, ...(obj(t['view']) ? { view: t['view'] as unknown as BoundView } : {}),
    ...(typeof t['summary'] === 'string' && t['summary'].length > 0 && t['summary'].length <= TEXT_MAX ? { summary: t['summary'] } : {}),
    caption: t['caption'] as string | null, relate: relate as { ms: number; label?: string } | null, ...flags(t, ['example', 'fallback', 'legacy', 'recorded']),
  };
}

/** A stored chat checked: questions and answers only, at least one answer. null: not a chat. */
export function readChat(x: unknown): StoredTurn[] | null {
  if (!Array.isArray(x)) return null;
  const out: StoredTurn[] = [];
  for (const t of x) {
    const got = readTurn(t);
    if (got === null) return null;
    if (got !== 'skip') out.push(got);
  }
  return out.some((t) => t.role === 'answer') ? out : null;
}

/** The newest turns that fit CHAT_MAX_CHARS, starting at a question; [] when not even the newest answer fits. */
export function capChat(turns: readonly StoredTurn[]): StoredTurn[] {
  let from = 0;
  while (from < turns.length && JSON.stringify(turns.slice(from)).length > CHAT_MAX_CHARS) {
    from += 1;
    while (from < turns.length && turns[from]!.role !== 'user') from += 1;
  }
  return turns.slice(from);
}

/** What a row keeps of the chat on screen: the checked, capped chat, or null when there is no answer to keep. */
export function keepChat(live: unknown): StoredTurn[] | null {
  const got = readChat(live);
  return got ? readChat(capChat(got)) : null;
}
