// Test helper (never imported by the app): WCAG contrast between two colours, and the theme tokens of theme/tokens.css by theme.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { WEB } from '../../testing/contracts';

const channel = (v: number) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
export function parseHex(hex: string): [number, number, number] {
  const h = hex.trim().replace('#', '');
  const f = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.slice(0, 6);
  const n = parseInt(f, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
export const luminance = ([r, g, b]: [number, number, number]) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
export function contrast(a: [number, number, number], b: [number, number, number]): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}
/** Blend `fg` at `alpha` over `bg`. */
export const over = (fg: [number, number, number], alpha: number, bg: [number, number, number]): [number, number, number] =>
  [0, 1, 2].map((i) => Math.round(fg[i]! * alpha + bg[i]! * (1 - alpha))) as [number, number, number];

const css = readFileSync(join(WEB, 'src', 'theme', 'tokens.css'), 'utf-8');
/** The custom properties of one rule of tokens.css (by its selector text), `var(--x)` resolved inside the rule or the base theme. */
export function tokens(selector: string, base: Record<string, string> = {}): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`no rule ${selector}`);
  const body = css.slice(start, css.indexOf('}', start));
  const out: Record<string, string> = { ...base };
  for (const m of body.matchAll(/(--[\w-]+):\s*([^;]+);/g)) out[m[1]!] = m[2]!.trim();
  for (const k of Object.keys(out)) { const v = /^var\((--[\w-]+)\)$/.exec(out[k]!); if (v && out[v[1]!]) out[k] = out[v[1]!]!; }
  return out;
}
export const LIGHT = () => tokens('[data-theme="light"]');
export const DARK = () => tokens('[data-theme="dark"]');

// ---- colour vision: deuteranopia (owner ruling A item 4) -------------------------------------------------------------------------------
const toLinear = (v: number) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const toByte = (v: number) => { const c = Math.min(1, Math.max(0, v)); return Math.round((c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055) * 255); };
/** Machado, Oliveira and Fernandes (2009), deuteranopia at full severity, applied in linear sRGB. */
const DEUTERANOPIA = [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]] as const;
/** What a viewer with deuteranopia sees of a colour. */
export function deuteranopia(rgb: [number, number, number]): [number, number, number] {
  const l = rgb.map(toLinear);
  return DEUTERANOPIA.map((row) => toByte(row[0] * l[0]! + row[1] * l[1]! + row[2] * l[2]!)) as [number, number, number];
}
/** CIE L*a*b* (D65) of an sRGB colour. */
export function lab(rgb: [number, number, number]): [number, number, number] {
  const [r, g, b] = rgb.map(toLinear) as [number, number, number];
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = f((r * 0.4124 + g * 0.3576 + b * 0.1805) / 0.95047), y = f(r * 0.2126 + g * 0.7152 + b * 0.0722), z = f((r * 0.0193 + g * 0.1192 + b * 0.9505) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
/** The CIE76 colour difference of two sRGB colours (about 2.3 is the smallest difference an eye notices; 20 or more reads as another colour). */
export function deltaE(a: [number, number, number], b: [number, number, number]): number {
  const p = lab(a), q = lab(b);
  return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
}
