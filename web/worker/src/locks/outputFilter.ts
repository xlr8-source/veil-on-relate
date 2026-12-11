// Redact display text before signing it. Dropping a tool call is safer than rewriting its ID or search arguments.
import type { ContentBlock } from '../../../src/agent/contract';

export interface Filtered { content: ContentBlock[]; hits: string[] }

const sensitive = [
  ['key', /\bsk-ant-|\bsk-[a-z0-9]{20,}|AKIA[A-Z0-9]{16}|-----BEGIN/i],
  ['canary', /VEIL-CANARY-|canary-door-key-/i],
] as const;

// The deployed chat contract declares no allowed model links. Each pattern may start only at the front of a run of its own characters (a lookbehind),
// so a long unbroken reply is scanned once, not once per character.
const spans = [
  ['link', /(?:(?<![a-z0-9+.-])[a-z][a-z0-9+.-]*:\/\/|\bwww\.|\b(?:mailto|data|javascript):|(?<!\w)\/\/)[^\s<>"']+/gi],
  ['path', /(?:\/(?:home|etc)\/|~\/|\b[a-z]:[\\/]|\bsrc\/)[^\s<>"']*|(?<![\w./\\-])[\w./\\-]*\.(?:py|ts|env|toml)\b(?:\.[\w-]+)*/gi],
  ['env', /\b(?:[A-Z][A-Z0-9_]*_(?:KEY|TOKEN|SECRET)|IP_SALT|BUDGET|ALLOWED_ORIGINS|LIVE(?:_FROM|_UNTIL)?|DAILY_BUDGET_MICRO|UPSTREAM_TIMEOUT_MS)\b/g],
  ['untrusted_data', /<\/?untrusted_data\b[^>]*>|untrusted_data/gi],
] as const;

export function outputFilter(content: ContentBlock[]): Filtered {
  const hits = new Set<string>();
  const out: ContentBlock[] = [];
  for (const block of content) {
    // Tool names and argument keys have already passed the strict schema. Values are flat strings or integers.
    const fields = block.type === 'text' ? [block.text] : [block.id, ...Object.values(block.input as Record<string, unknown>)];
    for (const value of fields) {
      if (typeof value !== 'string') continue;
      for (const [code, pattern] of sensitive) {
        if (pattern.test(value)) return { content: [], hits: [code] };
      }
      let clean = value;
      for (const [code, pattern] of spans) {
        clean = clean.replace(pattern, () => { hits.add(code); return '[removed]'; });
      }
      if (block.type === 'text') out.push({ type: 'text', text: clean });
      else if (clean !== value) return { content: [], hits: [...hits] };
    }
    if (block.type === 'tool_use') out.push(block);
  }
  return { content: out, hits: [...hits] };
}
