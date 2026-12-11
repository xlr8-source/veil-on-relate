// S2: forced colours must not reach sigma as system colour names (sigma's parser knows hex, rgb() and HTML names, and turns
// anything else into opaque black). readTheme resolves every colour token to a value sigma can parse, or falls back.
import { parseColor } from 'sigma/utils';
import { describe, expect, it } from 'vitest';
import { FALLBACK_THEME, readTheme, sigmaCanParse, withAlpha, type GraphTheme } from './theme';

const COLOUR_KEYS: (keyof GraphTheme)[] = ['node', 'nodeDim', 'link', 'chain', 'text', 'liveText', 'muted', 'ground'];
const TOKENS: Record<string, keyof GraphTheme> = { '--node': 'node', '--node-dim': 'nodeDim', '--link': 'link', '--chain': 'chain', '--text': 'text', '--live-text': 'liveText', '--muted': 'muted', '--ground': 'ground' };

/** What forced colours puts in the tokens (tokens.css, forced-colors block). */
const FORCED: Record<string, string> = {
  '--node': 'CanvasText', '--node-dim': 'GrayText', '--link': 'CanvasText', '--chain': 'Highlight',
  '--text': 'CanvasText', '--live-text': 'LinkText', '--muted': 'GrayText', '--ground': 'Canvas',
};
const SYSTEM_TO_RGB: Record<string, string> = {
  CanvasText: 'rgb(255, 255, 255)', GrayText: 'rgb(60, 255, 60)', Highlight: 'rgb(26, 235, 255)', LinkText: 'rgb(255, 255, 0)', Canvas: 'rgb(0, 0, 0)',
};

describe('graph theme colours reach sigma in a form it can parse', () => {
  it('system colours with no resolver would turn black in sigma: readTheme falls back instead of passing them on', () => {
    const t = readTheme((n) => FORCED[n] ?? '');
    for (const k of COLOUR_KEYS) {
      expect(sigmaCanParse(String(t[k])), `${k} = ${t[k]}`).toBe(true);
      expect(String(t[k])).not.toMatch(/^(CanvasText|Highlight|GrayText|LinkText|Canvas)$/);
    }
    expect(parseColor('CanvasText')).toEqual({ r: 0, g: 0, b: 0, a: 1 }); // the failure the fix is for: sigma reads it as black
  });

  it('with a resolver (the browser: computed colour of a probe element) every token becomes a real colour', () => {
    const t = readTheme((n) => FORCED[n] ?? '', (v) => SYSTEM_TO_RGB[v.trim()] ?? v);
    expect(t.chain).toBe('rgb(26, 235, 255)');
    expect(t.node).toBe('rgb(255, 255, 255)');
    expect(t.ground).toBe('rgb(0, 0, 0)');
    const want: Record<string, [number, number, number]> = {
      node: [255, 255, 255], nodeDim: [60, 255, 60], link: [255, 255, 255], chain: [26, 235, 255],
      text: [255, 255, 255], liveText: [255, 255, 0], muted: [60, 255, 60], ground: [0, 0, 0],
    };
    for (const k of COLOUR_KEYS) {
      expect(sigmaCanParse(String(t[k]))).toBe(true);
      const c = parseColor(String(t[k])); // what sigma will paint
      expect([c.r, c.g, c.b], `${k} as sigma reads it`).toEqual(want[k]);
    }
  });

  it('a value the resolver cannot make parseable (a colour function sigma does not know) falls back to the default colour', () => {
    const t = readTheme(() => 'color-mix(in srgb, red 50%, blue)', (v) => v);
    for (const k of COLOUR_KEYS) expect(String(t[k])).toBe(String(FALLBACK_THEME[k]));
  });

  it('plain hex tokens (light and dark themes) pass through unchanged', () => {
    const t = readTheme((n) => (n === '--chain' ? '#9247cc' : n === '--link' ? '#cbc8d4' : ''), (v) => v);
    expect(t.chain).toBe('#9247cc');
    expect(t.link).toBe('#cbc8d4');
  });

  it('sigmaCanParse accepts hex (3, 6, 8), rgb() and rgba() with integers, transparent and HTML names; rejects the rest', () => {
    for (const ok of ['#fff', '#9247cc', '#9247cc80', 'rgb(1, 2, 3)', 'rgba(1, 2, 3, 0.5)', 'transparent']) expect(sigmaCanParse(ok), ok).toBe(true);
    for (const bad of ['CanvasText', 'Highlight', 'var(--x)', 'color(srgb 1 0 0)', 'oklch(0.5 0.1 200)', 'rgb(1.5 2 3)', 'red', '', 'color-mix(in srgb, red, blue)']) expect(sigmaCanParse(bad), bad).toBe(false);
  });

  it('withAlpha gives an alpha to hex and to rgb(), so halos keep working with resolved colours', () => {
    expect(withAlpha('#9247cc', 0.5)).toBe('rgba(146, 71, 204, 0.5)');
    expect(withAlpha('rgb(26, 235, 255)', 0.25)).toBe('rgba(26, 235, 255, 0.25)');
    expect(withAlpha('rgba(26, 235, 255, 0.9)', 0.25)).toBe('rgba(26, 235, 255, 0.25)');
  });

  it('the token names this test uses are the ones readTheme reads', () => {
    const seen: string[] = [];
    readTheme((n) => { seen.push(n); return ''; });
    for (const n of Object.keys(TOKENS)) expect(seen).toContain(n);
  });
});
