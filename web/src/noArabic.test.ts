// OWNER-1065 C and E (owner orders): "remove arabic completely from the ui" and "remove the french question as well".
// Nothing in the page's source, its text file, its fonts or its recorded worked examples is Arabic, and no recorded worked example is French. The Arabic letters
// are written as escapes here, so this file does not match its own search.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import uiText from '../../contracts/ui_text.json';
import { identityLang } from './agent/identity';
import recorded from './fixtures/demo-recorded.json';
import { RECORDED_ANSWERS, RECORDED_INDEX } from './pages/explore/recordedExamples';

const WEB = fileURLToPath(new URL('..', import.meta.url));
const SRC = join(WEB, 'src');
const ARABIC = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/u;
const TEXT = /\.(?:ts|tsx|css|json|mjs|md|html)$/;

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : TEXT.test(name) ? [path] : [];
  });
}

describe('no Arabic in the UI (OWNER-1065 C)', () => {
  it('no source, test, style or fixture file under web/src holds an Arabic letter', () => {
    const hits = files(SRC).filter((f) => ARABIC.test(readFileSync(f, 'utf8'))).map((f) => relative(WEB, f));
    expect(hits).toEqual([]);
  });

  it('contracts/ui_text.json holds no Arabic letter and no "ar" text anywhere', () => {
    const raw = readFileSync(join(WEB, '..', 'contracts', 'ui_text.json'), 'utf8');
    expect(ARABIC.test(raw)).toBe(false);
    const keys: string[] = [];
    const walk = (x: unknown, at: string): void => {
      if (typeof x !== 'object' || x === null) return;
      for (const [k, v] of Object.entries(x)) { if (k === 'ar') keys.push(`${at}.${k}`); walk(v, `${at}.${k}`); }
    };
    walk(uiText, 'ui_text');
    expect(keys).toEqual([]);
  });

  it('the model\'s introduction marker has no Arabic: [ar] reads as the English introduction, [fr] stays French', () => {
    expect(identityLang('I am the VEIL assistant [ar]', [])).toBe('en');
    expect(identityLang('I am the VEIL assistant [fr]', [])).toBe('fr');
    expect(identityLang('I am the VEIL assistant [en]', [])).toBe('en');
  });

  it('the Arabic font, its licence line and its style rules are gone', () => {
    expect(existsSync(join(WEB, 'public', 'fonts-ar'))).toBe(false);
    expect(readFileSync(join(SRC, 'genui', 'genui.css'), 'utf8')).not.toMatch(/arabic|:lang\(ar\)|fonts-ar/i);
    expect(readFileSync(join(WEB, 'THIRD-PARTY.md'), 'utf8')).not.toMatch(/arabic|fonts-ar/i);
  });

  it('a card is drawn left to right: no right-to-left direction is ever set for a language', () => {
    expect(readFileSync(join(SRC, 'genui', 'composed.tsx'), 'utf8')).not.toMatch(/rtl/);
  });
});

describe('no Arabic and no French worked example (OWNER-1065 C and E)', () => {
  it('the recorded examples are all English: none of the Arabic ones (Q197, Q128, Q217) and not the French one (Q117)', () => {
    expect(recorded.items.map((i) => (i as { language: string }).language).filter((l) => l !== 'en')).toEqual([]);
    const ids = recorded.items.map((i) => i.id);
    for (const gone of ['recorded-q197', 'recorded-q128', 'recorded-q217', 'recorded-q117']) expect(ids).not.toContain(gone);
    expect(recorded.items).toHaveLength(11);
    expect(RECORDED_ANSWERS).toHaveLength(recorded.items.length);
  });

  it('the Ask list of recorded answers holds the same recorded answers and none is Arabic or French', () => {
    expect(RECORDED_INDEX).toHaveLength(recorded.items.length);
    for (const item of RECORDED_INDEX) {
      expect(ARABIC.test(item.question)).toBe(false);
      expect(item.question).not.toMatch(/\bQuelle\b|\bchaîne\b|\bcontrôle\b/);
    }
  });
});
