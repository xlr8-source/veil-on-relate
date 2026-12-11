import { describe, expect, it } from 'vitest';
import { PALETTE_TOKENS, parseColour, readPalette } from './palette';

const LIGHT: Record<string, string> = { '--node': '#57546a', '--deco-link': '#cbc8d4', '--live-text': '#7a2fb0', '--base': '#f4f3f7', '--text': '#16141b', '--deco-link-width': '1.1px' };
const DARK: Record<string, string> = { '--node': '#b1aebb', '--deco-link': '#35333f', '--live-text': '#cf8ff5', '--base': '#0c0b10', '--text': '#ecebf0', '--deco-link-width': '1.1px' };
const get = (m: Record<string, string>) => (name: string) => m[name] ?? '';

describe('colours from the app tokens', () => {
  it('parses hex and rgb()', () => {
    expect(parseColour('#7a2fb0')).toEqual([122, 47, 176]);
    expect(parseColour('#fff')).toEqual([255, 255, 255]);
    expect(parseColour('rgb(1, 2, 3)')).toEqual([1, 2, 3]);
    expect(parseColour('Highlight')).toBeNull();
  });
  it('reads the graph ink, the edge grey, the chain purple, the page colour and the ink from the tokens', () => {
    const p = readPalette(get(LIGHT), false);
    expect(p).toMatchObject({ node: '#57546a', link: '#cbc8d4', live: '#7a2fb0', base: '#f4f3f7', ink: '#16141b', dark: false, linkWidth: 1.1 });
  });
  it('mixes the lighter lilac of Company A from the purple and the page: about 180,139,209 light and 115,80,137 dark', () => {
    const rgb = (s: string) => s.match(/\d+/g)!.map(Number);
    const l = rgb(readPalette(get(LIGHT), false).lilac);
    expect(Math.abs(l[0]! - 180)).toBeLessThan(8);
    expect(Math.abs(l[1]! - 139)).toBeLessThan(8);
    expect(Math.abs(l[2]! - 209)).toBeLessThan(8);
    const d = rgb(readPalette(get(DARK), true).lilac);
    expect(Math.abs(d[0]! - 115)).toBeLessThan(10);
    expect(Math.abs(d[1]! - 80)).toBeLessThan(10);
    expect(Math.abs(d[2]! - 137)).toBeLessThan(10);
  });
  it('falls back to the live colour itself where a colour cannot be parsed, and to light values where a token is missing', () => {
    const p = readPalette(get({ '--live-text': 'Highlight' }), false);
    expect(p.lilac).toBe('Highlight');
    expect(p.node).toBe('#57546a');
    expect(Object.keys(PALETTE_TOKENS).length).toBeGreaterThanOrEqual(5);
  });
});
