// Test helper (never imported by the app): reads the theme's tokens per mode and computes WCAG contrast, so the chat's colour pairs are
// checked from the real token files. Same method as theme/theme.test.ts.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const THEME = join(dirname(fileURLToPath(import.meta.url)), '..', 'theme');

interface Rule { at: string | null; selector: string; decls: Map<string, string> }

function declsOf(inner: string): Map<string, string> {
  const m = new Map<string, string>();
  for (const part of inner.split(';')) {
    const k = part.indexOf(':');
    if (k < 0) continue;
    m.set(part.slice(0, k).trim(), part.slice(k + 1).trim().replace(/\s+/g, ' '));
  }
  return m;
}

export function parseRules(source: string): Rule[] {
  const text = source.replace(/\/\*[\s\S]*?\*\//g, '');
  const out: Rule[] = [];
  const walk = (body: string, at: string | null) => {
    let i = 0;
    while (i < body.length) {
      const open = body.indexOf('{', i);
      if (open < 0) break;
      let depth = 1;
      let j = open + 1;
      while (j < body.length && depth > 0) {
        if (body[j] === '{') depth++;
        else if (body[j] === '}') depth--;
        j++;
      }
      const head = body.slice(i, open).trim().replace(/\s+/g, ' ');
      const inner = body.slice(open + 1, j - 1);
      if (head.startsWith('@media') || head.startsWith('@supports')) walk(inner, head);
      else out.push({ at, selector: head, decls: declsOf(inner) });
      i = j;
    }
  };
  walk(text, null);
  return out;
}

const rules = parseRules(readFileSync(join(THEME, 'tokens.css'), 'utf-8'));
const find = (selector: string, at: string | null = null) => {
  const r = rules.find((x) => x.selector === selector && x.at === at);
  if (!r) throw new Error(`tokens.css has no rule "${selector}"`);
  return r.decls;
};
const LIGHT = find(':root, [data-theme="light"]');
const DARK = find('[data-theme="dark"]');
const LIGHT_MORE = find(':root:not([data-theme="dark"])', '@media (prefers-contrast: more)');
const DARK_MORE = find(':root[data-theme="dark"]', '@media (prefers-contrast: more)');

export type Mode = 'light' | 'dark' | 'light-more' | 'dark-more';
export const MODES: Mode[] = ['light', 'dark', 'light-more', 'dark-more'];
const layers = (m: Mode) => (m === 'light' ? [LIGHT] : m === 'dark' ? [DARK] : m === 'light-more' ? [LIGHT, LIGHT_MORE] : [DARK, DARK_MORE]);

export function token(mode: Mode, name: string, depth = 0): string {
  if (depth > 6) throw new Error(`var() loop at ${name}`);
  let v: string | undefined;
  for (const l of layers(mode)) if (l.has(name)) v = l.get(name);
  if (v === undefined) throw new Error(`token ${name} is not defined in ${mode}`);
  const ref = /^var\((--[\w-]+)\)$/.exec(v);
  return ref ? token(mode, ref[1]!, depth + 1) : v;
}

const channel = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
function lum(hex: string): number {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) throw new Error(`not a solid hex colour: ${hex}`);
  const n = parseInt(m[1]!, 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}
export function ratio(a: string, b: string): number {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
}
/** Contrast of two tokens in one mode. */
export const contrast = (mode: Mode, fg: string, bg: string) => ratio(token(mode, fg), token(mode, bg));
