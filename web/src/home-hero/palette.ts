// The colours the canvas draws with, read from the app tokens at mount and whenever the theme changes.
import type { Palette } from './paint';

export const PALETTE_TOKENS = { node: '--node', link: '--deco-link', live: '--live-text', base: '--base', ink: '--text' } as const;
const FALLBACK = { node: '#57546a', link: '#cbc8d4', live: '#7a2fb0', base: '#f4f3f7', ink: '#16141b' };

export function parseColour(value: string): [number, number, number] | null {
  const v = value.trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(v);
  if (hex) {
    const h = hex[1]!.length === 3 ? [...hex[1]!].map((c) => c + c).join('') : hex[1]!;
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  const rgb = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i.exec(v);
  return rgb ? [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])] : null;
}

/** The lighter lilac of the first company's ring: the purple over the page colour at this share. */
const LILAC_SHARE = 0.55;

export function readPalette(get: (name: string) => string, dark: boolean): Palette {
  const pick = (key: keyof typeof PALETTE_TOKENS): string => get(PALETTE_TOKENS[key]).trim() || FALLBACK[key];
  const live = pick('live');
  const base = pick('base');
  const a = parseColour(live);
  const b = parseColour(base);
  const lilac = a && b ? `rgb(${[0, 1, 2].map((i) => Math.round(a[i]! * LILAC_SHARE + b[i]! * (1 - LILAC_SHARE))).join(' ')})` : live;
  const width = parseFloat(get('--deco-link-width'));
  return { node: pick('node'), link: pick('link'), live, lilac, base, ink: pick('ink'), dark, linkWidth: Number.isFinite(width) ? width : 1.1 };
}
