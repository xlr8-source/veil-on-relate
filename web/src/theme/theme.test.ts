import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { h } from 'preact';
import { renderToString } from 'preact-render-to-string';
import { describe, expect, it } from 'vitest';
import { createFixtureBackend } from '../backend/fixture';
import { App } from '../app/shell';
import { BRAND_BY, BRAND_LINE, BRAND_TAIL, CREDIT_TEXT, CREDIT_URL, PARTNER_MARK } from '../brand';
import { brandTitle } from '../../vite.config';

const THEME = dirname(fileURLToPath(import.meta.url));
const SRC = join(THEME, '..');
const WEB = join(SRC, '..');
const read = (p: string) => readFileSync(p, 'utf-8');
const css = (name: string) => read(join(THEME, name));

// ---- a small CSS reader: rules and one level of @media, comments removed -------------------------------------------------
interface Rule { at: string | null; selector: string; decls: Map<string, string> }

function parseRules(source: string): Rule[] {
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
      else if (head.startsWith('@')) out.push({ at, selector: head, decls: declsOf(inner) });
      else out.push({ at, selector: head, decls: declsOf(inner) });
      i = j;
    }
  };
  walk(text, null);
  return out;
}

function declsOf(inner: string): Map<string, string> {
  const m = new Map<string, string>();
  for (const part of inner.split(';')) {
    const k = part.indexOf(':');
    if (k < 0) continue;
    m.set(part.slice(0, k).trim(), part.slice(k + 1).trim().replace(/\s+/g, ' '));
  }
  return m;
}

const tokenRules = parseRules(css('tokens.css'));
const find = (selector: string, at: string | null = null) => {
  const r = tokenRules.find((x) => x.selector === selector && x.at === at);
  if (!r) throw new Error(`tokens.css has no rule "${selector}"${at ? ` inside ${at}` : ''}`);
  return r.decls;
};

const LIGHT = find(':root, [data-theme="light"]');
const DARK = find('[data-theme="dark"]');
const MQ = '@media (prefers-contrast: more)';
const LIGHT_MORE = find(':root:not([data-theme="dark"])', MQ);
const DARK_MORE = find(':root[data-theme="dark"]', MQ);

type Theme = 'light' | 'dark' | 'light-more' | 'dark-more';
function layers(t: Theme): Map<string, string>[] {
  switch (t) {
    case 'light': return [LIGHT];
    case 'dark': return [DARK];
    case 'light-more': return [LIGHT, LIGHT_MORE];
    case 'dark-more': return [DARK, DARK_MORE];
  }
}
function valueIn(ls: Map<string, string>[], name: string, depth = 0): string {
  if (depth > 6) throw new Error(`var() loop at ${name}`);
  let v: string | undefined;
  for (const l of ls) if (l.has(name)) v = l.get(name);
  if (v === undefined) throw new Error(`token ${name} is not defined`);
  const ref = /^var\((--[\w-]+)\)$/.exec(v);
  return ref ? valueIn(ls, ref[1]!, depth + 1) : v;
}
function value(t: Theme, name: string): string {
  return valueIn(layers(t), name);
}
/** An rgba() overlay at its stated alpha laid over a solid hex: the worst case where a glow or sheen sits behind text. */
function mix(base: string, overlay: string): string {
  const m = /^rgba\(\s*(\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)$/.exec(overlay);
  if (!m) throw new Error(`not an rgba overlay: ${overlay}`);
  const b = parseInt(base.slice(1), 16);
  const a = parseFloat(m[4]!);
  const ch = (shift: number, o: string) => Math.round(((b >> shift) & 255) * (1 - a) + parseInt(o, 10) * a);
  return '#' + [ch(16, m[1]!), ch(8, m[2]!), ch(0, m[3]!)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

function channel(c: number) {
  const s = c / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}
function lum(hex: string) {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) throw new Error(`not a solid hex colour: ${hex}`);
  const n = parseInt(m[1]!, 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}
export function ratio(a: string, b: string) {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
}

const LAYER = { light: LIGHT, dark: DARK } as const;
const THEMES: Theme[] = ['light', 'dark', 'light-more', 'dark-more'];

// ---- the token list (art notes sections 1.1 to 1.11) ---------------------------------------------------------------------
const TOKENS = [
  // surfaces, text, borders
  '--ground', '--well', '--p1', '--p2', '--p3', '--text', '--muted', '--faint', '--hair', '--edge', '--grid',
  // accent
  '--live', '--live-strong', '--live-text', '--live-soft', '--on-live', '--on-live-strong', '--live-ring',
  // focus
  '--focus', '--focus-width', '--focus-offset',
  // graph
  '--node', '--node-company', '--node-holding', '--node-dim', '--link', '--link-width', '--chain', '--glow', '--glow-alpha', '--glow-alpha-target', '--glow-width', '--glow-blur',
  // danger and refusal
  '--danger', '--danger-soft', '--refusal-text', '--refusal-mark', '--refusal-surface',
  // radius
  '--radius-xs', '--radius-control', '--radius-card', '--radius-panel', '--radius-sheet', '--radius-round',
  // shadow, elevation, light (amendment A3)
  '--sh-d', '--sh-l', '--shadow-float', '--shadow-popup', '--shadow-ring',
  '--sh-1', '--sh-2', '--sh-3', '--sh-4', '--light-top', '--elev-0', '--elev-1', '--elev-2', '--elev-3', '--sheen', '--aura', '--aura-size',
  // chat input, the picked look (round 2 option 2)
  '--input-bg', '--input-bg-off', '--input-dock', '--input-text', '--input-placeholder', '--input-border', '--input-border-more', '--input-shadow', '--input-shadow-focus',
  '--input-radius', '--input-height', '--input-btn', '--input-mic-ink', '--input-send-bg', '--input-send-ink', '--input-idle-bg', '--input-idle-ink',
  '--input-btn-shadow', '--input-btn-press', '--input-btn-press-solid',
  // names the landing hero reads
  '--base', '--redact', '--redact-edge', '--space',
  // mascot
  '--vm-body', '--vm-edge', '--vm-edge-w', '--vm-round', '--vm-ink', '--vm-white', '--vm-pupil', '--vm-hand',
];
const SPACING = ['--space-1', '--space-2', '--space-3', '--space-4', '--space-5', '--space-6', '--space-8', '--space-10', '--space-12', '--space-16'];

describe('tokens: light and dark are both complete', () => {
  it('every token of the list is declared in the light block and in the dark block', () => {
    expect(TOKENS.filter((t) => !LIGHT.has(t)), 'missing in light').toEqual([]);
    expect(TOKENS.filter((t) => !DARK.has(t)), 'missing in dark').toEqual([]);
  });

  it('the two blocks declare the same set of names (nothing in one theme only)', () => {
    expect([...LIGHT.keys()].filter((k) => !DARK.has(k))).toEqual([]);
    expect([...DARK.keys()].filter((k) => !LIGHT.has(k))).toEqual([]);
  });

  it('the spacing scale is the 4 px scale', () => {
    const px = SPACING.map((n) => value('light', n));
    expect(px).toEqual(['4px', '8px', '12px', '16px', '20px', '24px', '32px', '40px', '48px', '64px']);
  });

  it('the corners are 8, 10 and 12 (control, card, panel); the hero frame keeps 16', () => {
    for (const t of THEMES) {
      expect([value(t, '--radius-control'), value(t, '--radius-card'), value(t, '--radius-panel'), value(t, '--radius-sheet')]).toEqual(['8px', '10px', '12px', '16px']);
    }
  });

  it('the light glow is the darker violet, with the wider halo (the sheet scorer found it weak)', () => {
    expect(value('light', '--glow')).toBe('#9247cc');
    expect(parseFloat(value('light', '--glow-width'))).toBeGreaterThan(parseFloat(value('dark', '--glow-width')));
    expect(parseFloat(value('light', '--glow-alpha-target'))).toBeLessThan(parseFloat(value('dark', '--glow-alpha-target')) + 0.0001);
  });

  it('light is the default: the system dark preference does not switch the theme', () => {
    const t = css('tokens.css');
    expect(t).not.toMatch(/prefers-color-scheme/);
  });

  it('the system contrast preference restores the stronger edges and removes the grid', () => {
    for (const mode of [LIGHT_MORE, DARK_MORE]) {
      expect(Object.fromEntries(mode)).toMatchObject({ '--hair': 'var(--edge)', '--faint': 'var(--muted)', '--node-dim': 'var(--node)', '--grid': 'transparent' });
    }
    expect(css('tokens.css')).not.toMatch(/\[data-contrast=/);
  });

  it('forced colours: outlines use CanvasText and the chain uses Highlight', () => {
    const t = css('tokens.css');
    expect(t).toMatch(/@media \(forced-colors: active\)/);
    expect(t).toMatch(/CanvasText/);
    expect(t).toMatch(/Highlight/);
  });

  it('a focus ring rule exists and is never removed', () => {
    const t = css('tokens.css');
    expect(t).toMatch(/:focus-visible\s*\{[^}]*outline:\s*var\(--focus-width\) solid var\(--focus\)/);
  });
});

describe('contrast: text 4.5 to 1 on every surface, in all four modes', () => {
  const SURFACES = ['--ground', '--well', '--p1', '--p2', '--p3', '--live-soft', '--danger-soft'];
  const TEXTS = ['--text', '--muted', '--faint', '--live-text', '--danger'];

  for (const t of THEMES) {
    it(`${t}: ${TEXTS.length} text tokens on ${SURFACES.length} surfaces`, () => {
      const low: string[] = [];
      for (const tx of TEXTS) {
        for (const s of SURFACES) {
          const r = ratio(value(t, tx), value(t, s));
          if (r < 4.5) low.push(`${tx} on ${s} = ${r.toFixed(2)}`);
        }
      }
      expect(low).toEqual([]);
    });

    it(`${t}: the refusal text reads on the page and on its chip`, () => {
      expect(ratio(value(t, '--refusal-text'), value(t, '--p1'))).toBeGreaterThanOrEqual(4.5);
      expect(ratio(value(t, '--refusal-text'), value(t, '--refusal-surface'))).toBeGreaterThanOrEqual(4.5);
    });

    it(`${t}: text on the accent fills`, () => {
      expect(ratio(value(t, '--on-live'), value(t, '--live'))).toBeGreaterThanOrEqual(4.5);
      expect(ratio(value(t, '--on-live-strong'), value(t, '--live-strong'))).toBeGreaterThanOrEqual(4.5);
    });

    it(`${t}: the focus ring and the control outline are 3 to 1 on every panel surface`, () => {
      for (const s of ['--ground', '--p1', '--p2', '--p3']) {
        expect(ratio(value(t, '--focus'), value(t, s)), `focus on ${s}`).toBeGreaterThanOrEqual(3);
        expect(ratio(value(t, '--edge'), value(t, s)), `edge on ${s}`).toBeGreaterThanOrEqual(3);
        expect(ratio(value(t, '--live-strong'), value(t, s)), `chain on ${s}`).toBeGreaterThanOrEqual(3);
      }
      expect(ratio(value(t, '--node-dim'), value(t, '--ground')), 'context node on ground').toBeGreaterThanOrEqual(3);
    });
  }

  it('resting links meet 3 to 1 contrast in both themes and the stronger system setting preserves it', () => {
    expect(ratio(value('light', '--link'), value('light', '--well'))).toBeGreaterThanOrEqual(3);
    expect(ratio(value('dark', '--link'), value('dark', '--well'))).toBeGreaterThanOrEqual(3);
    expect(ratio(value('light-more', '--link'), value('light-more', '--ground'))).toBeGreaterThanOrEqual(3);
    expect(ratio(value('dark-more', '--link'), value('dark-more', '--ground'))).toBeGreaterThanOrEqual(3);
    expect(parseFloat(value('light', '--link-width'))).toBeGreaterThanOrEqual(1.75);
    expect(parseFloat(value('dark', '--link-width'))).toBeGreaterThanOrEqual(1.75);
    expect(ratio(value('light', '--chain'), value('light', '--well'))).toBeGreaterThanOrEqual(4.5);
    expect(ratio(value('dark', '--chain'), value('dark', '--well'))).toBeGreaterThanOrEqual(4.5);
  });

  it('the contrast helper itself: black on white is 21, equal colours are 1', () => {
    expect(ratio('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(ratio('#777777', '#777777')).toBeCloseTo(1, 5);
  });
});

describe('elevation, depth and light (amendment A3)', () => {
  const ELEV1 = 'inset 0 1px 0 var(--light-top), 0 0 0 1px var(--hair), 0 1px 2px var(--sh-1), 0 3px 8px -3px var(--sh-2)';
  const ELEV2 = 'inset 0 1px 0 var(--light-top), 0 0 0 1px var(--hair), 0 2px 4px var(--sh-1), 0 8px 16px -6px var(--sh-2), 0 24px 48px -16px var(--sh-3)';
  const ELEV3 = 'inset 0 1px 0 var(--light-top), 0 0 0 1px var(--edge), 0 4px 8px var(--sh-2), 0 16px 32px -8px var(--sh-3), 0 32px 64px -16px var(--sh-4)';

  it('the shadow colours and the top light line are the A3.1 values', () => {
    const want = {
      light: { '--sh-1': 'rgba(50, 40, 80, .08)', '--sh-2': 'rgba(50, 40, 80, .12)', '--sh-3': 'rgba(50, 40, 80, .18)', '--sh-4': 'rgba(50, 40, 80, .24)', '--light-top': 'rgba(255, 255, 255, .9)' },
      dark: { '--sh-1': 'rgba(0, 0, 0, .35)', '--sh-2': 'rgba(0, 0, 0, .45)', '--sh-3': 'rgba(0, 0, 0, .6)', '--sh-4': 'rgba(0, 0, 0, .7)', '--light-top': 'rgba(255, 255, 255, .06)' },
    } as const;
    for (const t of ['light', 'dark'] as const) for (const [k, v] of Object.entries(want[t])) expect(value(t, k), `${t} ${k}`).toBe(v);
  });

  it('the elevation scale is the same formula in both themes: tone only at 0, then three parts per level', () => {
    for (const t of ['light', 'dark'] as const) {
      expect(value(t, '--elev-0')).toBe('none');
      expect(value(t, '--elev-1')).toBe(ELEV1);
      expect(value(t, '--elev-2')).toBe(ELEV2);
      expect(value(t, '--elev-3')).toBe(ELEV3);
    }
  });

  it('the old float and popup shadows are aliases of elevation 2 and 3; the ring and the hero names stay', () => {
    for (const t of ['light', 'dark'] as const) {
      expect(LAYER[t].get('--shadow-float')).toBe('var(--elev-2)');
      expect(LAYER[t].get('--shadow-popup')).toBe('var(--elev-3)');
      expect(value(t, '--shadow-ring')).toBe('inset 0 0 0 1px var(--edge)');
      expect(LAYER[t].has('--sh-d') && LAYER[t].has('--sh-l')).toBe(true);
    }
  });

  it('the sheen falls on dark floating panels only, and the aura is a static violet light', () => {
    expect(value('light', '--sheen')).toBe('none');
    expect(value('dark', '--sheen')).toBe('linear-gradient(180deg, rgba(255, 255, 255, .04), transparent 120px)');
    expect(value('light', '--aura')).toBe('rgba(146, 71, 204, .06)');
    expect(value('dark', '--aura')).toBe('rgba(207, 143, 245, .06)');
    expect(value('light', '--aura-size')).toBe('160px');
    expect(value('dark', '--aura-size')).toBe('160px');
  });

  it('text, focus and edge stay readable on a panel under the sheen at its peak (A3.4)', () => {
    const sheen = value('dark', '--sheen').match(/rgba\([^)]*\)/)![0];
    const p1 = mix(value('dark', '--p1'), sheen);
    for (const tx of ['--text', '--muted', '--faint']) expect(ratio(value('dark', tx), p1), tx).toBeGreaterThanOrEqual(4.5);
    expect(ratio(value('dark', '--focus'), p1), 'focus').toBeGreaterThanOrEqual(3);
    expect(ratio(value('dark', '--edge'), p1), 'edge').toBeGreaterThanOrEqual(3);
  });

  it('the graph stays readable on the ground under the aura at its peak (A3.4), in both themes', () => {
    for (const t of ['light', 'dark'] as const) {
      const g = mix(value(t, '--ground'), value(t, '--aura'));
      expect(ratio(value(t, '--muted'), g), `${t} labels`).toBeGreaterThanOrEqual(4.5);
      for (const n of ['--node', '--node-company', '--node-holding', '--node-dim', '--chain']) expect(ratio(value(t, n), g), `${t} ${n}`).toBeGreaterThanOrEqual(3);
    }
  });

  it('forced colours remove the elevation, the sheen and the aura', () => {
    const r = parseRules(css('tokens.css')).filter((x) => x.at === '@media (forced-colors: active)');
    const all = new Map<string, string>();
    for (const x of r) for (const [k, v] of x.decls) all.set(k, v);
    for (const k of ['--elev-1', '--elev-2', '--elev-3', '--sheen']) expect(all.get(k), k).toBe('none');
    expect(all.get('--aura')).toBe('transparent');
  });
});

describe('chat input, the picked look: option 2, true neumorphic (round 2 spec 3.2)', () => {
  const T = ['light', 'dark'] as const;
  const NAMES = [
    '--input-radius', '--input-height', '--input-btn', '--input-dock', '--input-bg', '--input-bg-off', '--input-text', '--input-placeholder',
    '--input-border', '--input-border-more', '--input-shadow', '--input-shadow-focus', '--input-mic-ink', '--input-send-bg', '--input-send-ink',
    '--input-idle-bg', '--input-idle-ink', '--input-btn-shadow', '--input-btn-press', '--input-btn-press-solid',
  ];
  const WANT: Record<'light' | 'dark', Record<string, string>> = {
    light: {
      '--input-dock': '#eceaf1', '--input-bg': '#eceaf1', '--input-bg-off': '#eceaf1', '--input-border': 'transparent', '--input-border-more': '#77748a',
      '--input-mic-ink': '#7a2fb0', '--input-send-bg': '#16141b', '--input-send-ink': '#ffffff', '--input-idle-bg': '#eceaf1', '--input-idle-ink': '#4f4c59',
      '--input-shadow': '-7px -7px 16px rgba(255, 255, 255, .95), 7px 7px 18px rgba(50, 40, 80, .26)',
      '--input-shadow-focus': 'inset 4px 4px 10px rgba(50, 40, 80, .26), inset -4px -4px 10px rgba(255, 255, 255, .95)',
      '--input-btn-shadow': '-3px -3px 7px rgba(255, 255, 255, .95), 3px 3px 8px rgba(50, 40, 80, .28)',
      '--input-btn-press': 'inset 2px 2px 5px rgba(50, 40, 80, .30), inset -2px -2px 5px rgba(255, 255, 255, .95)',
      '--input-btn-press-solid': 'inset 2px 2px 5px rgba(0, 0, 0, .7), inset -2px -2px 5px rgba(255, 255, 255, .14)',
    },
    dark: {
      '--input-dock': '#24232c', '--input-bg': '#24232c', '--input-bg-off': '#24232c', '--input-border': 'transparent', '--input-border-more': '#8a879b',
      '--input-mic-ink': '#cf8ff5', '--input-send-bg': '#ecebf0', '--input-send-ink': '#141219', '--input-idle-bg': '#24232c', '--input-idle-ink': '#b1aebb',
      '--input-shadow': '-6px -6px 14px rgba(255, 255, 255, .07), 7px 7px 16px rgba(0, 0, 0, .62)',
      '--input-shadow-focus': 'inset 4px 4px 10px rgba(0, 0, 0, .62), inset -4px -4px 10px rgba(255, 255, 255, .07)',
      '--input-btn-shadow': '-3px -3px 7px rgba(255, 255, 255, .07), 3px 3px 8px rgba(0, 0, 0, .62)',
      '--input-btn-press': 'inset 2px 2px 5px rgba(0, 0, 0, .62), inset -2px -2px 5px rgba(255, 255, 255, .07)',
      '--input-btn-press-solid': 'inset 2px 2px 5px rgba(20, 18, 25, .45), inset -2px -2px 5px rgba(255, 255, 255, .8)',
    },
  };
  const v = (t: 'light' | 'dark', n: string) => valueIn([LAYER[t]], n);

  for (const t of T) {
    describe(t, () => {
      it('declares every option 2 token, with the spec 3.2 values', () => {
        for (const n of NAMES) expect(() => v(t, n), n).not.toThrow();
        for (const [n, w] of Object.entries(WANT[t])) expect(v(t, n), n).toBe(w);
        expect(v(t, '--input-radius')).toBe('18px');
        expect(v(t, '--input-height')).toBe('52px');
        expect(v(t, '--input-btn')).toBe('36px');
        expect(v(t, '--input-text')).toBe(value(t, '--text'));
        expect(v(t, '--input-placeholder')).toBe(value(t, '--faint'));
      });

      it('field, disabled field and strip are ONE colour (that is the look); the edge is shadow, not a line', () => {
        expect(v(t, '--input-bg')).toBe(v(t, '--input-dock'));
        expect(v(t, '--input-bg-off')).toBe(v(t, '--input-dock'));
        expect(v(t, '--input-border')).toBe('transparent');
        expect(v(t, '--input-shadow')).not.toMatch(/inset/); // rest: pushed out
        expect((v(t, '--input-shadow').match(/rgba/g) ?? []).length).toBe(2);
        expect((v(t, '--input-shadow-focus').match(/inset/g) ?? []).length).toBe(2); // focus: pressed in
      });

      // OWNER GATE (AA): text 4.5, placeholder 4.5, icons 3, the allowance counter 4.5, the disabled message 4.5, the ring 3 on field, strip and ground
      it('text, placeholder and the disabled message pass 4.5 to 1', () => {
        expect(ratio(value(t, '--text'), v(t, '--input-bg'))).toBeGreaterThanOrEqual(4.5);
        expect(ratio(value(t, '--faint'), v(t, '--input-bg'))).toBeGreaterThanOrEqual(4.5);
        expect(ratio(value(t, '--muted'), v(t, '--input-bg-off')), 'cap message').toBeGreaterThanOrEqual(4.5);
      });
      it('the allowance counter on the strip passes 4.5 to 1 (muted, and at the cap in the text colour)', () => {
        expect(ratio(value(t, '--muted'), v(t, '--input-dock'))).toBeGreaterThanOrEqual(4.5);
        expect(ratio(value(t, '--text'), v(t, '--input-dock'))).toBeGreaterThanOrEqual(4.5);
      });
      it('the mic, send and empty-send icons pass 3 to 1 on their knobs', () => {
        expect(ratio(v(t, '--input-mic-ink'), v(t, '--input-bg')), 'mic').toBeGreaterThanOrEqual(3);
        expect(ratio(v(t, '--input-send-ink'), v(t, '--input-send-bg')), 'send').toBeGreaterThanOrEqual(3);
        expect(ratio(v(t, '--input-idle-ink'), v(t, '--input-idle-bg')), 'empty send').toBeGreaterThanOrEqual(3);
      });
      it('the focus ring is 3 to 1 against the field, the strip, the panel and the page ground, and is 2 px or more', () => {
        const ring = value(t, '--focus');
        for (const against of [v(t, '--input-bg'), v(t, '--input-dock'), value(t, '--p1'), value(t, '--ground')]) {
          expect(ratio(ring, against), `ring on ${against}`).toBeGreaterThanOrEqual(3);
        }
        expect(parseFloat(value(t, '--focus-width'))).toBeGreaterThanOrEqual(2);
      });
      it('G1b v2: the allowance meter fill (--focus) and its at-cap fill (--danger) are 3 to 1 on the strip', () => {
        expect(ratio(value(t, '--focus'), v(t, '--input-dock'))).toBeGreaterThanOrEqual(3);
        expect(ratio(value(t, '--danger'), v(t, '--input-dock'))).toBeGreaterThanOrEqual(3);
      });
      it('the 1 px edge with more contrast is 3 to 1 on the strip and the field', () => {
        expect(ratio(v(t, '--input-border-more'), v(t, '--input-dock'))).toBeGreaterThanOrEqual(3);
        expect(ratio(v(t, '--input-border-more'), v(t, '--input-bg'))).toBeGreaterThanOrEqual(3);
      });
      it('the disabled edge (the --edge line) is 3 to 1 against the disabled field', () => {
        expect(ratio(value(t, '--edge'), v(t, '--input-bg-off'))).toBeGreaterThanOrEqual(3);
      });
    });
  }

  it('G1b v2 (WCAG 1.4.11): the input focus ring is 2 px of --focus on the field box, at full strength the moment the field is focused (no fade-in), and it fades out on leaving', () => {
    const rules = parseRules(css('ask.css'));
    const d = (sel: string) => rules.find((r) => r.selector === sel)?.decls;
    expect(d('.ask-box::after')?.get('outline')).toBe('var(--focus-width) solid var(--focus)');
    expect(d('.ask-box::after')?.get('outline-offset')).toBe('var(--focus-offset)');
    expect(d('.ask-box:focus-within::after')?.get('opacity')).toBe('1');
    expect(d('.ask-box:focus-within::after')?.get('transition')).toBe('none'); // on: at once
    expect(d('.ask-box::after')?.get('transition')).toMatch(/^opacity var\(--dur-fast\)/); // off: fades, opacity only
    for (const t of ['light', 'dark'] as const) {
      expect(parseFloat(value(t, '--focus-width'))).toBeGreaterThanOrEqual(2);
      for (const against of ['--p1', '--ground', '--input-dock', '--input-bg']) {
        const surround = against.startsWith('--input') ? valueIn([LAYER[t]], against) : value(t, against);
        expect(ratio(value(t, '--focus'), surround), `${t} ring on ${against}`).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('round 1 is gone: no data-input switch, no glow token, no unused option tokens', () => {
    const tokens = css('tokens.css');
    expect(tokens).not.toMatch(/data-input=|--input-glow-peak/);
    expect(read(join(THEME, 'ask.css'))).not.toMatch(/--input-glow-peak/);
  });
});

describe('ask.css, the field the options style', () => {
  const t = css('ask.css').replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = parseRules(css('ask.css'));
  const decls = (sel: string) => rules.find((r) => r.selector === sel)?.decls;

  it('reads the input tokens: 52 px high, control radius, UI font at 15 px (16 on the phone)', () => {
    const d = decls('.ask-box');
    expect(d?.get('height')).toBe('52px');
    expect(d?.get('border-radius')).toBe('var(--radius-control)');
    expect(d?.get('background')).toBe('var(--input-bg)');
    expect(d?.get('box-shadow')).toBe('var(--input-shadow)');
    expect(t).toMatch(/\.ask-box input\s*\{[^}]*font-family:\s*var\(--font-ui\)/);
    expect(t).toMatch(/@media \(max-width: 480px\)[\s\S]*font-size:\s*16px/);
  });

  it('focus swaps the shadow at once and the ring fades in with opacity only, on the wrapper', () => {
    expect(decls('.ask-box:focus-within')?.get('box-shadow')).toBe('var(--input-shadow-focus)');
    expect(decls('.ask-box::after')?.get('opacity')).toBe('0');
    expect(decls('.ask-box::after')?.get('transition')).toMatch(/^opacity var\(--dur-fast\)/);
    expect(decls('.ask-box:focus-within::after')?.get('opacity')).toBe('1');
    expect(decls('.ask-box::after')?.get('outline')).toBe('var(--focus-width) solid var(--focus)');
    expect(t).not.toMatch(/transition[^;]*box-shadow/);
  });

  it('disabled drops to the border only and never uses opacity', () => {
    expect(rules.find((r) => r.selector === '.ask-box[aria-disabled="true"], .ask-box:has(input:disabled)')?.decls.get('box-shadow')).toBe('inset 0 0 0 1px var(--input-border)');
    const dis = rules.filter((r) => /disabled/.test(r.selector));
    for (const r of dis) expect(r.decls.has('opacity'), r.selector).toBe(false);
  });

  it('the disabled look also covers a disabled input inside the box', () => {
    expect(rules.some((r) => /\.ask-box:has\(input:disabled\)/.test(r.selector) && r.selector.includes('[aria-disabled="true"]'))).toBe(true);
  });

  it('forced colours: the edge is a real transparent outline, not only a box-shadow (the browser drops shadows there)', () => {
    expect(decls('.ask-box')?.get('outline')).toBe('1px solid transparent');
    expect(read(join(THEME, 'header.css')).replace(/\/\*[\s\S]*?\*\//g, '')).toMatch(/\.brand-bar\s*\{[^}]*outline:\s*1px solid transparent/);
  });

  it('no dead forced-colours shadow override is left in tokens.css', () => {
    expect(css('tokens.css')).not.toMatch(/:root:root:root/);
  });
});

describe('motion.css (Q5)', () => {
  const rules = parseRules(css('motion.css'));
  const root = rules.find((r) => r.selector === ':root' && r.at === null);
  const ms = (v: string) => parseFloat(v) * (v.endsWith('ms') ? 1 : 1000);

  it('defines the duration tokens, each 150 to 400 ms', () => {
    const durs = [...(root?.decls ?? [])].filter(([k]) => k.startsWith('--dur-'));
    expect(durs.map(([k]) => k).sort()).toEqual(['--dur-base', '--dur-build', '--dur-count', '--dur-draw', '--dur-fast', '--dur-light', '--dur-move', '--dur-pulse', '--dur-ring', '--dur-settle', '--dur-slow']);
    for (const [k, v] of durs) {
      expect(v, k).toMatch(/^\d+(\.\d+)?m?s$/);
      expect(ms(v), k).toBeGreaterThanOrEqual(150);
      expect(ms(v), k).toBeLessThanOrEqual(400);
    }
  });

  it('defines the loop periods, each 2000 ms or more (no loop faster than one cycle per 2 s)', () => {
    const cycles = [...(root?.decls ?? [])].filter(([k]) => k.startsWith('--cycle-'));
    expect(cycles.map(([k]) => k).sort()).toEqual(['--cycle-breathe', '--cycle-calm', '--cycle-pulse']);
    for (const [k, v] of cycles) expect(ms(v), k).toBeGreaterThanOrEqual(2000);
  });

  it('defines the easing curves and the stagger values', () => {
    for (const k of ['--ease-standard', '--ease-out', '--ease-in', '--ease-linear', '--ease-settle', '--stagger-hop', '--stagger-card', '--stagger-step']) {
      expect(root?.decls.has(k), k).toBe(true);
    }
    expect(root?.decls.get('--ease-standard')).toMatch(/^cubic-bezier\(/);
    expect(root?.decls.get('--ease-linear')).toBe('linear');
    expect(root?.decls.get('--ease-settle')).toBe('cubic-bezier(.34, 1.4, .64, 1)');
  });

  it('the alive-motion tokens have the A4.1 values', () => {
    const want: Record<string, string> = {
      '--dur-build': '280ms', '--dur-count': '400ms', '--dur-draw': '320ms', '--dur-settle': '400ms', '--dur-light': '240ms', '--dur-pulse': '320ms', '--dur-ring': '400ms',
      '--stagger-step': '70ms', '--stagger-card': '120ms', '--stagger-hop': '240ms',
      '--cycle-pulse': '2400ms', '--cycle-calm': '2400ms', '--cycle-breathe': '6400ms',
      '--build-rise': '8px', '--build-scale': '.98', '--settle-offset': '.6', '--pulse-head': '8px', '--pulse-tail': '28px', '--glow-alpha-peak': '.5', '--ring-scale': '1.9',
    };
    for (const [k, v] of Object.entries(want)) expect(root?.decls.get(k), k).toBe(v);
  });

  it('the caps hold: a card builds in 900 ms, an answer starts its cards in 480 ms, the highlight with its echo ends in 4.2 s, nothing by itself runs 5 s', () => {
    const d = (k: string) => ms(root!.decls.get(k)!);
    const lastPart = 7 * d('--stagger-step') + d('--dur-build'); // at most 8 parts are staggered
    expect(lastPart).toBeLessThanOrEqual(900);
    expect(4 * d('--stagger-card')).toBeLessThanOrEqual(480); // five cards start inside 480 ms
    const passCap = 1600; // one pass is capped at 1600 ms (art notes 3.2)
    const echoEnd = d('--cycle-pulse') + passCap;
    expect(echoEnd).toBeLessThanOrEqual(4200);
    expect(echoEnd).toBeLessThanOrEqual(5000);
  });

  it('has a prefers-reduced-motion block that makes every move instant but still ends it: final keyframe, events fire, no animation: none', () => {
    const r = rules.find((x) => x.at === '@media (prefers-reduced-motion: reduce)');
    expect(r, 'reduced-motion block').toBeTruthy();
    const want: Record<string, string> = {
      'animation-duration': '.01ms !important',
      'animation-delay': '0s !important',
      'animation-iteration-count': '1 !important',
      'transition-duration': '.01ms !important',
      'transition-delay': '0s !important',
      'scroll-behavior': 'auto !important',
    };
    for (const [k, v] of Object.entries(want)) expect(r?.decls.get(k), k).toBe(v);
    // `animation: none` or `transition: none` would drop the keyframes (cards stay at opacity 0) and silence animationend and transitionend
    for (const k of ['animation', 'transition']) expect(r?.decls.has(k), k).toBe(false);
  });

  it('no other CSS or TS file in web/src writes a raw duration or curve (they read the tokens)', () => {
    const hits: string[] = [];
    for (const f of walk(SRC)) {
      if (/\.test\.[tj]sx?$/.test(f) || f.endsWith('motion.css')) continue;
      if (/\.css$/.test(f)) {
        const t = read(f).replace(/\/\*[\s\S]*?\*\//g, '');
        if (/(?<![\w.-])\d*\.?\d*[1-9]\d*m?s\b/.test(t.replace(/#[0-9a-f]+/gi, '')) || /cubic-bezier|steps\(/.test(t)) hits.push(relative(SRC, f));
      } else if (/\.tsx?$/.test(f) && /cubic-bezier/.test(read(f))) hits.push(relative(SRC, f));
    }
    expect(hits).toEqual([]);
  });

  it('only opacity, transform and stroke-dashoffset are ever transitioned or animated in the theme files', () => {
    const text = css('motion.css') + css('tokens.css') + css('typography.css');
    expect(text).not.toMatch(/transition(-property)?:[^;]*\b(width|height|box-shadow|filter|background|color)\b/);
  });
});

describe('typography.css and the font files', () => {
  const t = css('typography.css');
  const typo = parseRules(t);
  const FONTS = [
    { dir: 'jetbrains-mono', family: 'JetBrains Mono', file: 'JetBrainsMono-Regular.woff2' },
    { dir: 'jetbrains-mono', family: 'JetBrains Mono', file: 'JetBrainsMono-SemiBold.woff2' },
    { dir: 'figtree', family: 'Figtree', file: 'Figtree-wght.woff2' },
    { dir: 'bricolage-grotesque', family: 'Bricolage Grotesque', file: 'BricolageGrotesque-opsz-wdth-wght.woff2' },
  ];

  it('self-hosts: every font file is a woff2 on disk, declared with @font-face and font-display swap', () => {
    for (const f of FONTS) {
      const p = join(WEB, 'public', 'fonts', f.dir, f.file);
      expect(existsSync(p), p).toBe(true);
      expect(readFileSync(p).subarray(0, 4).toString('latin1'), f.file).toBe('wOF2');
      expect(t, f.file).toContain(`/fonts/${f.dir}/${f.file}`);
    }
    const faces = t.match(/@font-face\s*\{[^}]*\}/g) ?? [];
    expect(faces.length).toBe(FONTS.length);
    for (const face of faces) expect(face).toMatch(/font-display:\s*swap/);
  });

  it('no network font: no @import, no http URL, no Google Fonts', () => {
    expect(t).not.toMatch(/@import/);
    expect(t).not.toMatch(/https?:/);
    expect(t).not.toMatch(/googleapis|gstatic/i);
    expect(read(join(WEB, 'index.html'))).not.toMatch(/fonts\.g/i);
  });

  it('each family ships its SIL OFL 1.1 text beside the file (no Reserved Font Name declared), and THIRD-PARTY.md lists each family and its source', () => {
    const third = read(join(WEB, 'THIRD-PARTY.md'));
    for (const dir of new Set(FONTS.map((f) => f.dir))) {
      const ofl = read(join(WEB, 'public', 'fonts', dir, 'OFL.txt'));
      expect(ofl, dir).toMatch(/SIL OPEN FONT LICENSE Version 1\.1/);
      expect(ofl, dir).toMatch(/^Copyright /);
      expect(ofl.split('\n')[0], `${dir}: a Reserved Font Name would forbid a changed file`).not.toMatch(/Reserved Font Name/i);
      expect(third, dir).toContain(`public/fonts/${dir}/OFL.txt`);
    }
    for (const fam of new Set(FONTS.map((f) => f.family))) expect(third, fam).toContain(fam);
    expect(third).toMatch(/OFL-1\.1/);
    for (const repo of ['erikdkennedy/figtree', 'ateliertriay/bricolage']) {
      expect(third, repo).toContain(`github.com/${repo}`);
    }
  });

  it('fonts are not npm packages (the licence test allows MIT, Apache-2.0, BSD and ISC only)', () => {
    const pkg = read(join(WEB, 'package.json'));
    expect(pkg).not.toMatch(/fontsource|font-awesome|instrument|jetbrains|figtree|bricolage/i);
  });

  it('the size ladder exists; nothing below 13 px', () => {
    const sizes = [...t.matchAll(/--fs-[\w-]+:\s*(\d+)px/g)].map((m) => +m[1]!);
    expect(sizes.length).toBeGreaterThanOrEqual(8);
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(13);
  });

  it('the picked pair (owner): Figtree for the interface, Bricolage Grotesque for headings, on the root', () => {
    const d = typo.find((r) => r.selector === ':root' && r.at === null)?.decls;
    expect(d).toBeTruthy();
    expect(d!.get('--font-ui')).toMatch(/^"Figtree", system-ui/);
    expect(d!.get('--font-display')).toMatch(/^"Bricolage Grotesque", /);
    expect(d!.get('--font-display-stretch')).toBe('100%');
    expect(d!.get('--font-display-tracking')).toBe('-0.015em');
  });

  it('the losing pairs are gone: no data-fontpair rule, no losing family, in the sheet, the notes, the changelog lines or the folders', () => {
    const gone = /data-fontpair|Atkinson|Gabarito|Plus Jakarta|PlusJakarta|Instrument Sans|InstrumentSans/i;
    expect(t).not.toMatch(gone);
    expect(read(join(WEB, 'THIRD-PARTY.md'))).not.toMatch(gone);
    expect(css('PICK.md')).not.toMatch(gone);
    const folders = readdirSync(join(WEB, 'public', 'fonts')).sort();
    expect(folders).toEqual(['bricolage-grotesque', 'figtree', 'jetbrains-mono']);
  });

  it('the code and old-name tokens: JetBrains Mono for code, and the old names are aliases', () => {
    const root = typo.find((r) => r.selector === ':root' && r.at === null)!.decls;
    expect(root.get('--font-code')).toMatch(/^"JetBrains Mono", ui-monospace/);
    expect(root.has('--font-serif')).toBe(false); // RV24: no serif token
    expect(root.get('--font-text')).toBe('var(--font-ui)');
    expect(root.get('--font-mono')).toBe('var(--font-code)');
  });

  it('mono is for code only: a rule that uses the code font is code, kbd, pre, samp or the code class', () => {
    const users = typo.filter((r) => [...r.decls].some(([k, v]) => !k.startsWith('--') && /var\(--font-(code|mono)\)/.test(v)));
    expect(users.length).toBeGreaterThan(0);
    for (const r of users) expect(r.selector, r.selector).toMatch(/\b(code|kbd|pre|samp)\b|\.type-code/);
    const code = typo.find((r) => /\.type-code/.test(r.selector))!;
    expect(code.decls.get('font-variant-ligatures')).toBe('none'); // -> and <> show as typed
  });

  it('counts and timings use the UI font with tabular figures, never mono', () => {
    const body = typo.find((r) => r.selector === 'body')!.decls;
    expect(body.get('font-family')).toBe('var(--font-ui)');
    expect(body.get('font-variant-numeric')).toBe('tabular-nums');
    expect(typo.find((r) => r.selector === '.type-meta')!.decls.get('font-family')).toBeUndefined();
  });

  it('display text sets the pair stretch and tracking from the tokens', () => {
    const d = typo.find((r) => r.selector === 'h1, h2, .type-title')!.decls;
    expect(d.get('font-family')).toBe('var(--font-display)');
    expect(d.get('font-stretch')).toBe('var(--font-display-stretch)');
    expect(d.get('letter-spacing')).toBe('var(--font-display-tracking)');
  });

  it('RV24: there is no serif in the app; the refusal line has the same font family and size as an answer bubble, and a muted colour as its one cue', () => {
    expect(t).not.toMatch(/Instrument|--font-serif|Georgia|Iowan/);
    const chat = readFileSync(join(WEB, 'src', 'chat', 'chat.css'), 'utf-8');
    const panel = parseRules(chat).find((r) => r.selector === '.chat-panel')!.decls;
    const line = typo.find((r) => r.selector === '.refusal-line')!.decls;
    // the answer text takes the panel's family and size; the refusal line sets neither of its own, so it inherits the same ones
    expect(panel.get('font-family')).toBe('var(--font-ui)');
    expect(panel.get('font-size')).toBe('var(--fs-body)');
    for (const prop of ['font-family', 'font-size', 'font-style', 'letter-spacing']) expect(line.get(prop), prop).toBeUndefined();
    expect(line.get('line-height') ?? 'inherit').toBe('inherit');
    expect(typo.filter((r) => r.selector === '.refusal-line' && r.at !== null)).toEqual([]); // no smaller size on a small screen
    expect(t).not.toMatch(/--fs-refusal|--lh-refusal/);
    for (const th of THEMES) expect(value(th, '--refusal-text'), th).toBe(value(th, '--muted')); // the quiet cue
  });

  it('only the default UI font is preloaded, in both pages, with the path that page needs', () => {
    for (const [file, prefix] of [['index.html', './'], ['app/index.html', '../']] as const) {
      const html = read(join(WEB, file));
      const links = html.match(/<link[^>]*rel="preload"[^>]*>/g) ?? [];
      expect(links.length, file).toBe(1);
      expect(links[0], file).toContain(`href="${prefix}fonts/figtree/Figtree-wght.woff2"`);
      expect(links[0], file).toMatch(/as="font"/);
      expect(links[0], file).toMatch(/type="font\/woff2"/);
      expect(links[0], file).toMatch(/crossorigin/);
    }
  });

  it('the sheet files are loaded by the shell', () => {
    const shell = read(join(SRC, 'app', 'shell.tsx'));
    for (const f of ['tokens.css', 'typography.css', 'motion.css', 'ask.css']) expect(shell, f).toContain(`theme/${f}`);
  });

  it('the legacy first-sheet names are gone from the theme and from the shell sheet', () => {
    expect(css('tokens.css')).not.toMatch(/--color-|--font-body|--radius:/);
    const shellCss = read(join(SRC, 'app', 'shell.css'));
    expect(shellCss).not.toMatch(/--color-|--font-body|var\(--radius\)|\.shell-header|\.shell-brand|\.shell-nav/);
  });
});

describe('brand constants and the header', () => {
  const html = renderToString(h(App, { backend: createFixtureBackend(), path: '/explore' }));

  it('hold the brand line, its tail, the credit and the logo slot (filled while the brand switch is on)', () => {
    expect(BRAND_LINE).toBe('VEIL, powered by Relate');
    expect(BRAND_TAIL).toBe('powered by Relate');
    expect(CREDIT_TEXT).toBe('Relate by Neo4j');
    expect(CREDIT_URL).toBe('https://relatedb.ai');
    expect(PARTNER_MARK?.src).toMatch(/brand-neo4j\/relate-lockup-light\.svg$/);
  });

  it('the header is the VEIL split lockup alone (D-62: no "powered by", no Relate logo); the full brand line is still the link name, the images are silent', () => {
    const header = /<header[\s\S]*?<\/header>/.exec(html)?.[0] ?? '';
    expect(header).toContain('brand/lockup-light.svg');
    expect(header).toContain('brand/lockup-dark.svg');
    const imgs = header.match(/<img[^>]*>/g) ?? [];
    expect(imgs.length).toBe(2);
    // server rendering writes an empty alt as a bare `alt`, which HTML reads as alt=""
    for (const img of imgs) expect(img).toMatch(/\salt(=""|(?=[\s/>]))/);
    expect(header).not.toMatch(/relate-lockup|data-relate-logo|brand-credit/);
    expect(header).toContain(`aria-label="${BRAND_LINE}"`);
    expect(header).not.toContain('brand-tail');
    expect(header).not.toContain('Neo4j');
    // the home link holds the two lockup images and no words
    const home = /<a[^>]*class="brand-home"[\s\S]*?<\/a>/.exec(header)?.[0] ?? '';
    expect(home.replace(/<[^>]*>/g, '').trim()).toBe('');
    // no credit words anywhere in the header (the footer, the Landing and the Built on Relate page keep them)
    expect(header.replace(/<[^>]*>/g, ' ').toLowerCase()).not.toContain('powered by');
    // the brand line itself is unchanged: it is still the page title and the link name
    expect(BRAND_TAIL).toBe(`${BRAND_BY} Relate`);
  });

  it('no style rule is left for the retired brand tail, in the theme or in the shell sheet', () => {
    expect(css('header.css')).not.toContain('brand-tail');
    expect(read(join(SRC, 'app', 'shell.css'))).not.toContain('brand-tail');
    expect(read(join(SRC, 'app', 'shell.tsx'))).not.toContain('brand-tail');
    const rules = parseRules(css('header.css'));
    expect(rules.find((r) => r.selector === '.brand-home' && r.at === null)?.decls.get('flex-direction')).toBeUndefined();
  });

  it('phone width (S3t review 1, v2): the bar wraps, the divider goes, and the nav sits in the closed menu, so the page never scrolls sideways', () => {
    const rules = parseRules(read(join(THEME, 'header.css')));
    const phone = (sel: string) => rules.find((r) => r.selector === sel && r.at === '@media (max-width: 480px)')?.decls;
    expect(phone('.brand-bar')?.get('flex-wrap')).toBe('wrap');
    expect(phone('.brand-divider')?.get('display')).toBe('none');
    expect(phone('.brand-menu')?.get('display')).toBe('none');
  });

  it('forced colours (S3t review 3): the VEIL lockup follows the forced-colour palette', () => {
    const rules = parseRules(read(join(THEME, 'header.css')));
    const dark = '@media (forced-colors: active) and (prefers-color-scheme: dark)';
    const light = '@media (forced-colors: active) and (prefers-color-scheme: light)';
    for (const sel of ['.lockup-dark']) expect(rules.find((r) => r.selector.split(', ').includes(`[data-theme] ${sel}`) && r.at === dark)?.decls.get('display'), sel).toBe('block');
    for (const sel of ['.lockup-light']) expect(rules.find((r) => r.selector.split(', ').includes(`[data-theme] ${sel}`) && r.at === dark)?.decls.get('display'), sel).toBe('none');
    for (const sel of ['.lockup-light']) expect(rules.find((r) => r.selector.split(', ').includes(`[data-theme] ${sel}`) && r.at === light)?.decls.get('display'), sel).toBe('block');
    for (const sel of ['.lockup-dark']) expect(rules.find((r) => r.selector.split(', ').includes(`[data-theme] ${sel}`) && r.at === light)?.decls.get('display'), sel).toBe('none');
  });

  it('the page title is the brand line from the first paint: both HTML entries carry it, and main.tsx never sets the product name', () => {
    // the source entries hold the placeholder (one home for the name: brand.ts); the build step puts the brand line in its place
    for (const f of ['index.html', 'app/index.html']) {
      const src = read(join(WEB, f));
      expect(src, f).toContain('<title>%BRAND_LINE%</title>');
      const handler = (brandTitle().transformIndexHtml as { handler: (h: string) => string }).handler;
      expect(handler(src), f).toContain(`<title>${BRAND_LINE}</title>`);
    }
    const main = read(join(SRC, 'main.tsx'));
    expect(main).not.toMatch(/PRODUCT_NAME|contracts\/product/);
    expect(main).not.toMatch(/document\.title\s*=/);
  });

  it('the footer credit is the Relate logo alone (#667): one image, named "Relate by Neo4j", linking to relatedb.ai, no words beside it, no "powered by"', () => {
    const footer = /<footer[\s\S]*?<\/footer>/.exec(html)?.[0] ?? '';
    expect(footer).toContain(`href="${CREDIT_URL}"`);
    expect(footer).toContain('rel="noopener noreferrer"');
    expect(footer).toContain(`aria-label="${CREDIT_TEXT}"`);
    expect(footer).not.toMatch(/data-slot="partner-mark"/);
    // owner #710: the logo is a currentColor mask box, not an <img> (an <img> cannot take the text colour)
    expect((footer.match(/data-relate-logo/g) ?? []).length).toBe(1);
    expect(footer).not.toMatch(/<img/);
    expect(footer.replace(/<[^>]*>/g, ' ').toLowerCase()).not.toContain('powered by');
  });

  it('public/ holds no Relate or Neo4j artwork: public/brand holds the two VEIL lockups only (the official files live in brand-neo4j/, behind the switch)', () => {
    expect(readdirSync(join(WEB, 'public', 'brand')).sort()).toEqual(['lockup-dark.svg', 'lockup-light.svg']);
    const art = [...walk(join(WEB, 'public'))].map((f) => relative(WEB, f))
      .filter((f) => f !== 'public/data/demo/relate-demo.rl' && !f.startsWith('public/data/demo/download/') && /neo4j|relate/i.test(f)); // the data archive is data, not artwork
    expect(art).toEqual([]);
  });

  it('the lockups are the VEIL files unchanged in shape: viewBox 353.21 by 100, light and dark fills', () => {
    const light = read(join(WEB, 'public', 'brand', 'lockup-light.svg'));
    const dark = read(join(WEB, 'public', 'brand', 'lockup-dark.svg'));
    for (const s of [light, dark]) expect(s).toContain('viewBox="0 0 353.21 100"');
    expect(light).toContain('#16141b');
    expect(dark).toContain('#ecebf0');
  });

  it('THIRD-PARTY.md records the lockups as the author\'s own brand, not third-party material', () => {
    expect(read(join(WEB, 'THIRD-PARTY.md'))).toMatch(/lockup-light\.svg[\s\S]*lockup-dark\.svg[^\n]*\n?[^\n]*author's own brand, not third-party/);
  });

  it('the brand line is typed in brand.ts only (no component, style or theme file repeats it)', () => {
    const hits: string[] = [];
    for (const f of walk(SRC)) {
      if (/\.test\.[tj]sx?$/.test(f) || f.endsWith('brand.ts') || !/\.(tsx?|css|md)$/.test(f)) continue;
      if (/powered by Relate/.test(read(f))) hits.push(relative(SRC, f));
    }
    // PICK.md is prose about the choice and may quote the line; code and styles may not.
    expect(hits.filter((h) => !h.endsWith('PICK.md'))).toEqual([]);
  });

  it('PICK.md exists, names direction B and holds neither product name nor working name', () => {
    const pick = css('PICK.md');
    expect(pick).toMatch(/Night studio/);
    expect(pick).not.toContain(['VEIL', 'on', 'Relate'].join(' ')); // the name has one source: config.PRODUCT_NAME
  });
});

function* walk(dir: string): Generator<string> {
  for (const n of readdirSync(dir)) {
    const full = join(dir, n);
    if (n === 'node_modules') continue;
    if (statSync(full).isDirectory()) yield* walk(full);
    else yield full;
  }
}
