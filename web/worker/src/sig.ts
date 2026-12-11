// The turn signature chain (design sec 3 sig.ts). sig = hex(HMAC-SHA256(SIG_KEY bytes, sha256Hex(canonical({arm, prompt_version, day,
// qid, messages, spent_micro})))), where the HMAC message is the UTF-8 of the 64 lowercase hex characters. The door signs messages_in
// plus the assistant turn it returns, with the new spent_micro, the UTC day and the question id; the next request is verified over its
// messages[:-1], its spent_micro, the door's own day and the id, so a forged assistant turn, an edited spent_micro or a chain from
// another UTC day fails. Verification is constant time (WebCrypto verify).
// The question id (S2 fix, MUST-1) names one question in the Budget object, which lets each signed step be used once. It is the hash
// of the question and the first assistant turn: the door signed both, and the first assistant turn holds Anthropic's own tool_use ids,
// so no client can choose it and it needs no wire field.
import { canonical, sha256Hex } from '../../src/agent/canonical';
import type { Message } from '../../src/agent/contract';

export interface SigInput { arm: string; prompt_version: string; day: string; qid: string; messages: Message[]; spent_micro: number }

const HEX64 = /^[0-9a-fA-F]{64}$/;
const SIG = /^[0-9a-f]{64}$/;

function bytes(hex: string): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(new ArrayBuffer(hex.length / 2));
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(2 * i, 2 * i + 2), 16);
  return out;
}

function key(keyHex: string, use: 'sign' | 'verify'): Promise<CryptoKey> {
  if (!HEX64.test(keyHex)) throw new Error('SIG_KEY must be 32 bytes of hex');
  return crypto.subtle.importKey('raw', bytes(keyHex), { name: 'HMAC', hash: 'SHA-256' }, false, [use]);
}

const digest = async (input: SigInput): Promise<Uint8Array<ArrayBuffer>> =>
  new TextEncoder().encode(await sha256Hex(canonical({
    arm: input.arm, prompt_version: input.prompt_version, day: input.day, qid: input.qid, messages: input.messages, spent_micro: input.spent_micro,
  })));

export const QID = /^[0-9a-f]{32}$/;

/** The question id: the first 32 hex of sha256(canonical([question, first assistant turn])). Throws on fewer than two messages. */
export async function questionId(messages: readonly Message[]): Promise<string> {
  if (messages.length < 2) throw new Error('a question id needs the question and the first assistant turn');
  return (await sha256Hex(canonical([messages[0], messages[1]]))).slice(0, 32);
}

/** The 64-hex signature. Throws when the input is not canonical JSON (a float in a tool input, a lone surrogate). */
export async function turnSig(keyHex: string, input: SigInput): Promise<string> {
  const mac = await crypto.subtle.sign('HMAC', await key(keyHex, 'sign'), await digest(input));
  return [...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** True only for the exact signature of this input under this key. Never throws: anything malformed is false. */
export async function verifyTurnSig(keyHex: string, input: SigInput, sig: string): Promise<boolean> {
  if (typeof sig !== 'string' || !SIG.test(sig)) return false;
  try {
    return await crypto.subtle.verify('HMAC', await key(keyHex, 'verify'), bytes(sig), await digest(input));
  } catch {
    return false;
  }
}
