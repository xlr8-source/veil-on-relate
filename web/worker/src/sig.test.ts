// The turn signature chain (design sec 3 sig.ts; S2 fix MUST-1): HMAC-SHA256 over sha256(canonical({arm, prompt_version, day, qid,
// messages, spent_micro})), and the question id.
import { describe, expect, it } from 'vitest';
import { canonical, sha256Hex } from '../../src/agent/canonical';
import type { Message } from '../../src/agent/contract';
import { questionId, turnSig, verifyTurnSig } from './sig';
import { CANARY_SIG } from './testkit';

const conv: Message[] = [
  { role: 'user', content: [{ type: 'text', text: 'who controls brindle mill foods ltd?' }] },
  { role: 'assistant', content: [{ type: 'tool_use', id: 'toolu_01', name: 'owners_of', input: { id: 'c:ZZ000501' } }] },
];
const QID1 = '0123456789abcdef'.repeat(2);
const base = { arm: 'chat', prompt_version: '0123456789abcdef', day: '2026-11-25', qid: QID1, messages: conv, spent_micro: 405 };

async function hmacHex(keyHex: string, data: string): Promise<string> {
  const raw = new Uint8Array(keyHex.match(/../g)!.map((h) => parseInt(h, 16)));
  const key = await crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data));
  return [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

describe('turnSig', () => {
  it('is hex HMAC-SHA256, keyed by the SIG_KEY bytes, over the sha256 hex of the canonical input', async () => {
    const sig = await turnSig(CANARY_SIG, base);
    expect(sig).toMatch(/^[0-9a-f]{64}$/);
    expect(sig).toBe(await hmacHex(CANARY_SIG, await sha256Hex(canonical(base))));
  });

  it('does not depend on key order (canonical JSON)', async () => {
    const reordered = { spent_micro: 405, qid: QID1, messages: conv, day: '2026-11-25', prompt_version: '0123456789abcdef', arm: 'chat' };
    expect(await turnSig(CANARY_SIG, reordered)).toBe(await turnSig(CANARY_SIG, base));
  });

  it('changes with every signed field: a forged assistant turn, an edited spent_micro, another arm or prompt, another key', async () => {
    const sig = await turnSig(CANARY_SIG, base);
    const forged: Message[] = [conv[0]!, { role: 'assistant', content: [{ type: 'tool_use', id: 'toolu_01', name: 'owners_of', input: { id: 'c:ZZ000999' } }] }];
    expect(await turnSig(CANARY_SIG, { ...base, messages: forged })).not.toBe(sig);
    expect(await turnSig(CANARY_SIG, { ...base, spent_micro: 0 })).not.toBe(sig);
    expect(await turnSig(CANARY_SIG, { ...base, spent_micro: 404 })).not.toBe(sig);
    expect(await turnSig(CANARY_SIG, { ...base, arm: 'graph' })).not.toBe(sig);
    expect(await turnSig(CANARY_SIG, { ...base, prompt_version: 'fedcba9876543210' })).not.toBe(sig);
    expect(await turnSig(CANARY_SIG, { ...base, day: '2026-11-26' })).not.toBe(sig);          // another UTC day
    expect(await turnSig(CANARY_SIG, { ...base, qid: 'f'.repeat(32) })).not.toBe(sig);         // another question
    expect(await turnSig('0'.repeat(64), base)).not.toBe(sig);
  });
});

describe('verifyTurnSig', () => {
  it('accepts the signature it made and refuses any edit, any other key and any malformed signature', async () => {
    const sig = await turnSig(CANARY_SIG, base);
    expect(await verifyTurnSig(CANARY_SIG, base, sig)).toBe(true);
    expect(await verifyTurnSig(CANARY_SIG, { ...base, spent_micro: 0 }, sig)).toBe(false);
    expect(await verifyTurnSig('1'.repeat(64), base, sig)).toBe(false);
    const flipped = (sig[0] === 'a' ? 'b' : 'a') + sig.slice(1);
    expect(await verifyTurnSig(CANARY_SIG, base, flipped)).toBe(false);
    for (const bad of ['', 'zz', sig.slice(0, 62), `${sig}00`, sig.toUpperCase().replace(/[0-9]/g, 'G')]) {
      expect(await verifyTurnSig(CANARY_SIG, base, bad)).toBe(false);
    }
  });

  it('refuses (never throws on) a conversation that is not canonical JSON, such as a float in a tool input', async () => {
    const floaty: Message[] = [conv[0]!, { role: 'assistant', content: [{ type: 'tool_use', id: 't', name: 'find_company', input: { k: 1.5 } }] }];
    expect(await verifyTurnSig(CANARY_SIG, { ...base, messages: floaty }, 'a'.repeat(64))).toBe(false);
    await expect(turnSig(CANARY_SIG, { ...base, messages: floaty })).rejects.toThrow();
  });
});

describe('questionId', () => {
  it('is the first 32 hex of sha256(canonical([question, first assistant turn])): the same for every later turn of one question', async () => {
    const id = await questionId(conv);
    expect(id).toMatch(/^[0-9a-f]{32}$/);
    expect(id).toBe((await sha256Hex(canonical(conv))).slice(0, 32));
    const later: Message[] = [...conv, { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'toolu_01', content: 'x' }] }];
    expect(await questionId(later)).toBe(id);
  });

  it('differs when the first assistant turn differs (Anthropic\'s own tool_use id), and needs both messages', async () => {
    const other: Message[] = [conv[0]!, { role: 'assistant', content: [{ type: 'tool_use', id: 'toolu_02', name: 'owners_of', input: { id: 'c:ZZ000501' } }] }];
    expect(await questionId(other)).not.toBe(await questionId(conv));
    await expect(questionId([conv[0]!])).rejects.toThrow();
  });
});
