// The privacy rules of the analytics pages (arch sec 8) as code: how a person reads, and a scan that finds what must never reach a view model.
// A scan names the rule and the path of a hit, never the value, so a leak does not leak again through the error message.
import type { NodeChip } from '../contracts/ui';
import { nodeLine } from '../pages/explore/personLine';

/** Item 1: a person reads "Jane D., British, lives in United Kingdom": name, nationality and residence exactly as the data holds them. A company reads as its name. */
export function personText(chip: Pick<NodeChip, 'label' | 'text' | 'sub'>): string {
  return chip.label === 'Person' ? nodeLine(chip) : chip.text;
}

export type LeakRule = 'reach_id' | 'register_path' | 'birth' | 'exact_percent' | 'officer';
export interface Leak { path: string; rule: LeakRule }

const VALUE_RULES: [LeakRule, RegExp][] = [
  ['reach_id', /k:[a-z2-7]{26}/],
  ['register_path', /\/officers\/|\/persons-with-significant-control\//],
  // a phrase, not a bare word: a company may be called Born Free Ltd, and names are data
  ['birth', /\b(date of birth|birthday|birthdate|born (on|in))\b/i],
  // a share is a band, never one number: a percent sign, or a decimal before the word percent
  ['exact_percent', /%|\d\.\d+\s*percent/i],
  ['officer', /^o:[A-Za-z0-9]|OFFICER_OF/],
];
const KEY_RULES: [LeakRule, RegExp][] = [
  ['birth', /birth|dob|born/i],
  ['officer', /officer/i],
  ['reach_id', /^reach_id$/i],
];

/** Every leak in a value: strings, and the names of object keys. Walks arrays and objects; a number is never a leak. */
export function findLeaks(x: unknown): Leak[] {
  const out: Leak[] = [];
  const seen = new Set<unknown>();
  const walk = (v: unknown, path: string): void => {
    if (typeof v === 'string') {
      for (const [rule, re] of VALUE_RULES) if (re.test(v)) out.push({ path, rule });
    } else if (Array.isArray(v)) {
      v.forEach((e, i) => walk(e, `${path}[${i}]`));
    } else if (v !== null && typeof v === 'object') {
      if (seen.has(v)) return;
      seen.add(v);
      for (const [k, e] of Object.entries(v)) {
        for (const [rule, re] of KEY_RULES) if (re.test(k)) out.push({ path: `${path}.${k}`, rule });
        walk(e, `${path}.${k}`);
      }
    }
  };
  walk(x, '$');
  return out;
}

export class PrivacyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PrivacyError';
  }
}

/** Throws when a view model holds a leak. The message lists rules and paths only. */
export function assertPublic(x: unknown, what: string): void {
  const leaks = findLeaks(x);
  if (leaks.length > 0) throw new PrivacyError(`${what}: ${leaks.map((l) => `${l.rule} at ${l.path}`).join(', ')}`);
}

/** Item 8: no verdict word in any string the pages say. Run it over the copy, not over names: a company may be called Shell Energy. */
export const VERDICT_WORDS = ['fraud', 'fraudulent', 'suspicious', 'shell', 'launder', 'laundering', 'criminal', 'risk', 'risky', 'score', 'scored'] as const;
const VERDICT = new RegExp(`\\b(${VERDICT_WORDS.join('|')})\\b`, 'gi');

export function verdictHits(x: unknown): { path: string; word: string }[] {
  const out: { path: string; word: string }[] = [];
  const walk = (v: unknown, path: string): void => {
    if (typeof v === 'string') for (const m of v.matchAll(VERDICT)) out.push({ path, word: m[1]!.toLowerCase() });
    else if (Array.isArray(v)) v.forEach((e, i) => walk(e, `${path}[${i}]`));
    else if (v !== null && typeof v === 'object') for (const [k, e] of Object.entries(v)) walk(e, `${path}.${k}`);
  };
  walk(x, '$');
  return out;
}
