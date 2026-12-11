// The chat a Saved cases row keeps in this browser (never in the address): what a stored chat must look like, and how long it may be.
import type { UiPayload } from '../contracts/ui';
import { describe, expect, it } from 'vitest';
import { CHAT_MAX_CHARS, capChat, readChat, type StoredTurn } from './chat';

const user = (text: string): StoredTurn => ({ role: 'user', text });
const answer = (caption = 'c'): StoredTurn => ({ role: 'answer', ui: { format: 'x', source: { kind: 'k', tools: [], digests: [] }, caption, components: [], sync: { highlight: { nodes: [], edges: [] } }, mascot: null } as unknown as UiPayload, caption, relate: { ms: 5 } });

describe('readChat', () => {
  it('takes user and answer turns as they are and keeps the example and fallback marks', () => {
    const turns = [user('who owns it'), { ...answer(), example: true, fallback: false, legacy: false }];
    expect(readChat(turns)).toEqual(turns);
  });
  // OWNER-1034 B: a saved chat that holds a recorded answer keeps the mark, so the answer is still labelled as one when the case is opened from the list
  it('keeps the recorded mark of a recorded answer (and drops it when it is not a boolean)', () => {
    const turns = [user('who owns it'), { ...answer(), example: true, fallback: false, legacy: false, recorded: true }];
    expect(readChat(turns)).toEqual(turns);
    expect(readChat([user('q'), { ...answer(), recorded: 'yes' }])).toEqual([user('q'), answer()]);
  });
  it('rejects what is not a chat: not a list, an empty list, a turn with no role, a user turn with no text, an answer with no payload', () => {
    expect(readChat('x')).toBeNull();
    expect(readChat([])).toBeNull();
    expect(readChat([{ text: 'a' }])).toBeNull();
    expect(readChat([{ role: 'user', text: 5 }])).toBeNull();
    expect(readChat([{ role: 'answer', ui: 5, caption: null, relate: null }])).toBeNull();
    expect(readChat([{ role: 'answer', ui: { components: 'no' }, caption: null, relate: null }])).toBeNull();
  });
  it('a chat with no answer in it is not worth keeping', () => {
    expect(readChat([user('hello')])).toBeNull();
  });
  it('drops a field it does not know and a notice turn', () => {
    const got = readChat([{ ...user('q'), extra: 1 }, { role: 'notice', text: 'n', alert: false }, answer()]);
    expect(got).toEqual([user('q'), answer()]);
  });
});

describe('capChat', () => {
  it('keeps a short chat whole and drops the oldest turns of a long one, so the newest answer is always kept', () => {
    const small = [user('a'), answer()];
    expect(capChat(small)).toEqual(small);
    const big = Array.from({ length: 40 }, (_, i) => [user(`q${i}`), answer('x'.repeat(2000))]).flat();
    const out = capChat(big);
    expect(JSON.stringify(out).length).toBeLessThanOrEqual(CHAT_MAX_CHARS);
    expect(out.at(-1)).toEqual(big.at(-1));
    expect(out[0]!.role).toBe('user');
    expect(out.length).toBeLessThan(big.length);
  });
  it('a single answer too large for the limit is not kept at all', () => {
    expect(capChat([user('q'), answer('x'.repeat(CHAT_MAX_CHARS))])).toEqual([]);
  });
});
