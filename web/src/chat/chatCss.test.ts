// chat.css and input.tsx against the theme: tokens exist, no raw colour or time, only opacity and transform move, the focus ring is
// visible on every control, and every colour pair clears WCAG AA in all four modes (light, dark, and each with high contrast on).
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { MODES, contrast, parseRules, token } from './cssTokens';

const DIR = dirname(fileURLToPath(import.meta.url));
const css = readFileSync(join(DIR, 'chat.css'), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '');
const tsx = readdirSync(DIR).filter((f) => /\.tsx$/.test(f) && !/\.test\./.test(f)).map((f) => readFileSync(join(DIR, f), 'utf-8')).join('\n');
const themeCss = ['tokens.css', 'motion.css', 'typography.css'].map((f) => readFileSync(join(DIR, '..', 'theme', f), 'utf-8')).join('\n');
const askCss = readFileSync(join(DIR, '..', 'theme', 'ask.css'), 'utf-8');

describe('chat.css', () => {
  it('reads only tokens that exist in the theme', () => {
    const used = new Set([...css.matchAll(/var\((--[a-z0-9-]+)/g)].map((m) => m[1]!));
    const own = new Set([...css.matchAll(/(--chat-[a-z0-9-]+)\s*:/g)].map((m) => m[1]!)); // chat.css's own local property (--chat-edge)
    const missing = [...used].filter((t) => !own.has(t) && !new RegExp(`${t}\\s*:`).test(themeCss));
    expect(missing).toEqual([]);
  });

  it('has no hard-coded colour and no raw time', () => {
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
    expect(css).not.toMatch(/\b\d+(\.\d+)?m?s\b(?![^{]*\{)/);
    expect(css.replace(/calc\([^)]*\)/g, '')).not.toMatch(/[:\s,]\d+m?s[\s;,]/);
  });

  it('animates opacity and transform only; box-shadow is never transitioned', () => {
    for (const block of css.matchAll(/@keyframes\s+([^{\s]+)\s*\{((?:[^{}]*\{[^}]*\})*)\s*\}/g)) {
      const allowed = ['opacity', 'transform'];
      for (const p of [...block[2]!.matchAll(/([a-z-]+)\s*:/g)].map((m) => m[1]!)) expect(allowed, `${block[1]} ${p}`).toContain(p);
    }
    for (const m of css.matchAll(/transition:\s*([^;]+);/g)) {
      for (const part of m[1]!.split(',')) expect(['opacity', 'transform'], part).toContain(part.trim().split(/\s+/)[0]);
    }
  });

  it('every animation it names has keyframes, and the loop reads a --cycle token', () => {
    const used = [...css.matchAll(/animation:\s*([a-z-]+)\s+([^;]+);/g)];
    expect(used.length).toBeGreaterThan(0);
    for (const u of used) {
      expect(css).toMatch(new RegExp(`@keyframes\\s+${u[1]}\\b`));
      if (/infinite/.test(u[2]!)) expect(u[2]).toMatch(/var\(--cycle-/);
    }
  });

  it('shows a visible focus ring on every control it styles (mic, send, chips, the scrolling thread)', () => {
    for (const sel of ['.chat-btn', '.chat-chip', '.chat-thread']) {
      expect(css, sel).toMatch(new RegExp(`\\${sel.replace('.', '.')}:focus-visible\\s*\\{[^}]*outline:\\s*var\\(--focus-width\\) solid var\\(--focus\\)`));
    }
  });

  it('never has a ring in a ring: a focused button hides the field ring', () => {
    expect(css).toMatch(/\.chat-field:focus-within:has\(\.chat-btn:focus-visible\)::after\s*\{[^}]*opacity:\s*0/);
  });

  it('every chat- class the components use is styled or is a documented hook', () => {
    const hooks = new Set(['chat-text', 'chat-dock']); // chat-text is styled by the theme (.ask-box input); chat-dock extends .ask-dock below
    const classes = new Set([...tsx.matchAll(/class(?:Name)?=(?:"([^"]+)"|\{`([^`]+)`\})/g)].flatMap((m) => (m[1] ?? m[2] ?? '').split(/\s+/)).filter((c) => /^chat-/.test(c)));
    const missing = [...classes].filter((c) => !new RegExp(`\\.${c}\\b`).test(css) && !hooks.has(c));
    expect(missing).toEqual([]);
    expect(css).toMatch(/\.chat-dock\s*\{/);
  });

  it('the style hook: the picked look (neumorphic) lives under data-input-style, the five states have selectors, round 1 is gone', () => {
    expect(css).toMatch(/\.chat-field\[data-input-style="neumorphic"\]/);
    expect(css).not.toMatch(/data-input-style="raised"/);
    expect(css).toMatch(/\.chat-field\[data-state="sending"\] \.chat-send/);
    expect(css).toMatch(/\.chat-btn:hover/);
    expect(css).toMatch(/\.chat-btn:active/);
    expect(css).toMatch(/\.chat-btn:disabled/);
    expect(css).toMatch(/\.chat-send\[aria-disabled="true"\]/);
    expect(css).not.toMatch(/data-input="[abc]"/); // round 1's token switch is gone
    expect(themeCss).not.toMatch(/data-input="[abc]"|--input-glow-peak/);
  });

  it('RV25 no plate: the dock under the field is not a tinted strip, so the field sits on the panel as the hero field sits on the page', () => {
    const all = parseRules(readFileSync(join(DIR, 'chat.css'), 'utf-8'));
    const dock = all.find((r) => r.at === null && r.selector === '.ask-dock.chat-dock')!;
    expect(dock, 'a dock rule that out-ranks ask.css').toBeDefined();
    expect(dock.decls.get('background')).toBe('none');
    expect(css).not.toMatch(/\.chat-dock[^{]*\{[^}]*background:\s*var\(--input-dock\)/);
    expect(all.find((r) => r.at === null && r.selector === '.chat-foot')!.decls.get('padding')).toBe('0');
  });

  it('RV25-T1: the dock keeps the same room under the field as above and beside it (22 px), so the raised shadow is not tight to the panel edge', () => {
    const all = parseRules(readFileSync(join(DIR, 'chat.css'), 'utf-8'));
    const docks = all.filter((r) => r.selector.includes('.chat-dock'));
    expect(docks.map((r) => r.selector)).toEqual(['.ask-dock.chat-dock']); // one rule, no size overrides it
    expect(docks[0]!.at).toBeNull();
    expect(docks[0]!.decls.get('padding')).toBe('calc(var(--space-5) + 2px)');
  });

  it('the knobs are 36 by 36 (owner: smaller, 15 Nov) and 8 px apart, the field 52 px high (knob plus 8 px above and below, as at the right) with an 18 px radius, from tokens; 36 px is above the WCAG 2.2 AA target size of 24 px', () => {
    const all = parseRules(readFileSync(join(DIR, 'chat.css'), 'utf-8'));
    const btn = all.find((r) => r.at === null && r.selector === '.chat-btn')!.decls;
    expect(btn.get('width')).toBe('var(--input-btn)');
    expect(btn.get('height')).toBe('var(--input-btn)');
    for (const m of MODES) {
      expect(token(m, '--input-btn')).toBe('36px');
      expect(token(m, '--input-height')).toBe('52px');
      expect(parseFloat(token(m, '--input-btn'))).toBeGreaterThanOrEqual(24); // WCAG 2.2 SC 2.5.8 (AA)
      expect(parseFloat(token(m, '--input-height'))).toBe(parseFloat(token(m, '--input-btn')) + 16);
      expect(token(m, '--input-radius')).toBe('18px');
    }
    const field = all.find((r) => r.at === null && r.selector === '.ask-box.chat-field[data-input-style="neumorphic"]')!.decls;
    expect(field.get('height')).toBe('var(--input-height)');
    expect(field.get('border-radius')).toBe('var(--input-radius)');
    expect(all.find((r) => r.at === null && r.selector === '.chat-field')!.decls.get('gap')).toBe('var(--space-2)');
  });

  it('the field and the knobs are pressed in on focus and press: inset shadows swap at once, the ring comes from the theme', () => {
    const all = parseRules(readFileSync(join(DIR, 'chat.css'), 'utf-8'));
    const d = (sel: string) => all.find((r) => r.at === null && r.selector === sel)?.decls;
    const H = '.chat-field[data-input-style="neumorphic"]';
    expect(d(`${H} .chat-btn`)?.get('box-shadow')).toBe('var(--chat-edge), var(--input-btn-shadow)');
    expect(d(`${H} .chat-btn:active`)?.get('box-shadow')).toBe('var(--chat-edge), var(--input-btn-press)');
    expect(d(`${H} .chat-send:active`)?.get('box-shadow')).toBe('var(--chat-edge), var(--input-btn-press-solid)');
    expect(d(`${H} .chat-send[aria-disabled="true"]:active`)?.get('box-shadow')).toBe('var(--chat-edge), var(--input-btn-press)');
    expect(d(`${H}[data-state="sending"] .chat-send`)?.get('box-shadow')).toBe('var(--chat-edge), var(--input-btn-press-solid)');
    expect(askCss).toMatch(/\.ask-box:focus-within\s*\{[^}]*box-shadow:\s*var\(--input-shadow-focus\)/);
  });

  it('the mic is a violet ICON on a knob of the field colour, not a violet fill', () => {
    const all = parseRules(readFileSync(join(DIR, 'chat.css'), 'utf-8'));
    const mic = all.find((r) => r.at === null && r.selector === '.chat-mic')!.decls;
    expect(mic.get('background')).toBe('var(--input-bg)');
    expect(mic.get('color')).toBe('var(--input-mic-ink)');
  });

  it('RV25 disabled field (the cap, and "no AI on this page"): the hero look, raised, the reason in --muted words (no opacity trick)', () => {
    const all = parseRules(readFileSync(join(DIR, 'chat.css'), 'utf-8'));
    const f = all.find((r) => r.at === null && r.selector === '.ask-box.chat-field[data-state="disabled"]')!.decls;
    expect(f.get('background')).toBe('var(--input-bg-off)');
    expect(f.has('box-shadow'), 'no flat edge line: the neumorphic shadow applies in every state').toBe(false);
    expect(all.some((r) => r.selector.includes(':not([data-state="disabled"])'))).toBe(false);
    expect(all.some((r) => r.at === null && /\.chat-btn:disabled/.test(r.selector) && r.decls.has('box-shadow')), 'a disabled knob stays the raised hero knob').toBe(false);
    const msg = all.find((r) => r.at === null && r.selector === '.chat-field[data-state="disabled"] .chat-text::placeholder')!.decls;
    expect(msg.get('color')).toBe('var(--muted)');
  });

  it('listening has a STEADY style (the ring is on, outside the button) and it pulses only where motion is allowed (S1)', () => {
    const all = parseRules(readFileSync(join(DIR, 'chat.css'), 'utf-8'));
    const steady = all.find((r) => r.at === null && r.selector === '.chat-field[data-listening="true"] .chat-mic::after');
    expect(steady, 'a base rule for the listening ring').toBeDefined();
    expect(steady!.decls.get('opacity')).toBe('1');
    expect(steady!.decls.has('animation')).toBe(false);
    const ring = all.find((r) => r.at === null && r.selector === '.chat-mic::before, .chat-mic::after')!;
    expect(ring.decls.get('opacity')).toBe('0');
    expect(ring.decls.get('outline-offset'), 'the ring sits off the fill, so it reads as a ring').toMatch(/^var\(--focus-offset\)$|^\d+px$/);
    // the breathing animation exists only under no-preference, so reduced motion keeps the visible steady ring
    const animated = all.filter((r) => r.decls.has('animation'));
    expect(animated.length).toBeGreaterThan(0);
    for (const r of animated) expect(r.at, r.selector).toMatch(/prefers-reduced-motion:\s*no-preference/);
    const pulse = animated.find((r) => r.selector.includes('data-listening'))!;
    expect(pulse.decls.get('animation')).toMatch(/^chat-listen\b/);
    expect(pulse.selector).toContain('::before'); // the pulse is its own ring: the steady ring never blinks off
  });

  it('disabled never uses an opacity trick', () => {
    for (const m of css.matchAll(/([^{}]*disabled[^{}]*)\{([^}]*)\}/g)) expect(m[2], m[1]).not.toMatch(/opacity/);
  });

  it('forced colours get a real edge on the buttons, and the field keeps the theme edge', () => {
    expect(css).toMatch(/@media \(forced-colors: active\)[\s\S]*ButtonText/);
    expect(css).toMatch(/\.chat-btn\s*\{[^}]*outline:\s*1px solid transparent/);
    expect(askCss).toMatch(/outline:\s*1px solid transparent/);
  });
});

describe('owner gate: forced colours and high contrast (the shadows are the look, never the only edge)', () => {
  const all = parseRules(readFileSync(join(DIR, 'chat.css'), 'utf-8'));
  const forced = all.filter((r) => r.at === '@media (forced-colors: active)');
  const f = (sel: string) => forced.find((r) => r.selector === sel)?.decls;

  it('forced colours: the field gets a real system-colour border and no shadow-only edge', () => {
    const d = f('.ask-box.chat-field')!;
    expect(d.get('outline')).toBe('1px solid CanvasText');
    expect(d.get('box-shadow')).toBe('none');
  });
  it('forced colours: the field ring uses Highlight, the focused button ring too', () => {
    expect(f('.ask-box.chat-field::after')!.get('outline-color')).toBe('Highlight');
    expect(f('.chat-btn:focus-visible')!.get('outline-color')).toBe('Highlight');
  });
  it('forced colours: the knobs use ButtonText for icon and edge, GrayText when disabled', () => {
    const d = f('.chat-field .chat-btn')!;
    expect(d.get('color')).toBe('ButtonText');
    expect(d.get('background')).toBe('ButtonFace');
    expect(d.get('border')).toBe('1px solid ButtonText');
    expect(d.has('box-shadow'), 'forced colours drops shadows itself').toBe(false);
    expect(f('.chat-field .chat-btn:disabled')!.get('color')).toBe('GrayText');
  });
  it('forced colours: the cap message is plain system text', () => {
    expect(f('.chat-field[data-state="disabled"] .chat-text::placeholder')!.get('color')).toBe('GrayText');
  });

  const H = '.chat-field[data-input-style="neumorphic"]';
  const rules = all.filter((r) => r.at === null);
  it('the field and the knobs draw --chat-edge (off by default) with their shadow, at rest and focused', () => {
    expect(rules.find((r) => r.selector === H)?.decls.get('--chat-edge')).toMatch(/^inset 0 0 0 0 transparent$/);
    const field = `.ask-box.chat-field[data-input-style="neumorphic"]`;
    expect(rules.find((r) => r.selector === field)?.decls.get('box-shadow')).toBe('var(--chat-edge), var(--input-shadow)');
    expect(rules.find((r) => r.selector === `${field}:focus-within`)?.decls.get('box-shadow')).toBe('var(--chat-edge), var(--input-shadow-focus)');
  });
  it('prefers-contrast: more brings back the 1 px edge on the field and the knobs', () => {
    const r = all.find((x) => x.at === '@media (prefers-contrast: more)' && x.selector === H);
    expect(r?.decls.get('--chat-edge')).toBe('inset 0 0 0 1px var(--input-border-more)');
  });
});

// ---- RV25 (owner ruling): the Explore chat input is the hero's owner-approved neumorphic input: no plate, the round send inside the field,
// the same shadows in light and dark. Shared through the --input-* tokens and the hero's own geometry formula, never copied values. ----
describe('RV25: the chat input is the hero input', () => {
  const all = parseRules(readFileSync(join(DIR, 'chat.css'), 'utf-8'));
  const landing = parseRules(readFileSync(join(DIR, '..', 'pages', 'landing', 'landing.css'), 'utf-8'));
  // every top-level rule for the selector, merged in source order (a later declaration wins, as in the cascade)
  const d = (rules: typeof all, sel: string) => {
    const hits = rules.filter((r) => r.at === null && r.selector === sel);
    return hits.length ? new Map(hits.flatMap((r) => [...r.decls])) : undefined;
  };
  const field = d(all, '.ask-box.chat-field[data-input-style="neumorphic"]')!;
  const hero = d(landing, '.landing-ask-field')!;
  const heroAsk = d(landing, '.landing-ask')!;

  it('the knob inset is the hero formula on the shared tokens: (field height - knob) / 2, the same 8 px top, bottom and right', () => {
    const inset = 'calc((var(--input-height) - var(--input-btn)) / 2)';
    expect(heroAsk.get('--ask-pad')).toBe(inset); // the hero's own formula: if it changes, this test says so
    expect(d(all, '.chat-field')!.get('--chat-pad')).toBe(inset);
    expect(field.get('padding')).toBe('0 var(--chat-pad) 0 var(--space-5)');
    expect(hero.get('--ask-left')).toBe('var(--space-5)'); // 20 px of room before the text, as in the hero
    expect(field.get('height')).toBe('var(--input-height)');
    expect(hero.get('height')).toBe('var(--ask-h)');
    expect(heroAsk.get('--ask-h')).toBe('var(--input-height)');
    expect(field.get('border-radius')).toBe(hero.get('border-radius'));
  });

  it('the same shadows as the hero, light and dark (the shared --input-* tokens), in every state, focus pressed in', () => {
    expect(d(all, '.ask-box.chat-field[data-input-style="neumorphic"]')!.get('box-shadow')).toBe('var(--chat-edge), var(--input-shadow)');
    expect(hero.get('box-shadow')).toBe('var(--ask-edge), var(--input-shadow)');
    expect(d(all, '.ask-box.chat-field[data-input-style="neumorphic"]:focus-within')!.get('box-shadow')).toBe('var(--chat-edge), var(--input-shadow-focus)');
    expect(d(landing, '.landing-ask-field:focus-within')!.get('box-shadow')).toBe('var(--ask-edge), var(--input-shadow-focus)');
    expect(d(all, '.chat-field[data-input-style="neumorphic"] .chat-btn')!.get('box-shadow')).toBe('var(--chat-edge), var(--input-btn-shadow)');
    expect(d(landing, '.landing-ask-send')!.get('box-shadow')).toBe('var(--ask-edge), var(--input-btn-shadow)');
    expect(askCss).toMatch(/\.ask-box\s*\{[^}]*background:\s*var\(--input-bg\)/); // the chat field's fill (theme .ask-box)
    expect(hero.get('background')).toBe('var(--input-bg)');
  });

  it('the voice popover caret follows the new right inset (the field padding, the send knob, the knob gap, half the mic)', () => {
    expect(d(all, '.chat-voice-pop::after')!.get('right')).toBe('calc(var(--chat-pad) + var(--input-btn) + var(--space-2) + var(--input-btn) / 2 - 6px)');
  });
});

describe('the colour pairs below are the ones chat.css really uses', () => {
  const rules = parseRules(readFileSync(join(DIR, 'chat.css'), 'utf-8'));
  const pair = (sel: string) => {
    const d = rules.find((r) => r.at === null && r.selector === sel)?.decls;
    return [d?.get('background'), d?.get('color')];
  };
  it.each([
    ['.chat-mic', 'var(--input-bg)', 'var(--input-mic-ink)'],
    ['.chat-mic:disabled', 'var(--input-bg-off)', 'var(--faint)'],
    ['.chat-send', 'var(--input-send-bg)', 'var(--input-send-ink)'],
    ['.chat-send[aria-disabled="true"]', 'var(--input-idle-bg)', 'var(--input-idle-ink)'],
    ['.chat-send:disabled', 'var(--input-bg-off)', 'var(--faint)'],
    ['.chat-bubble', 'var(--live-soft)', 'var(--text)'],
    ['.chat-notice', 'var(--p3)', 'var(--text)'],
    ['.chat-notice[data-level="error"]', 'var(--danger-soft)', 'var(--text)'],
    ['.chat-chip', 'var(--p3)', 'var(--text)'],
    ['.chat-panel', 'var(--p1)', 'var(--text)'],
    ['.chat-voice-pop', 'var(--p2)', 'var(--text)'],
    ['.chat-pop-on', 'var(--input-send-bg)', 'var(--input-send-ink)'],
    ['.chat-pop-cancel', 'transparent', 'var(--text)'],
  ])('%s is %s with %s', (sel, bg, fg) => {
    expect(pair(sel)).toEqual([bg, fg]);
  });
  it('the text lines take their colours from the pairs', () => {
    const color = (sel: string) => rules.find((r) => r.at === null && r.selector === sel)?.decls.get('color');
    expect(color('.chat-allowance')).toBe('var(--muted)'); // the wording and the colour stay as they were (S3w owns the line)
    expect(color('.chat-allowance[data-at-cap="true"]')).toBe('var(--text)');
    expect(color('.chat-note')).toBe('var(--text)');
    expect(color('.chat-voice-pop')).toBe('var(--text)');
    expect(color('.chat-welcome')).toBe('var(--muted)');
    expect(color('.chat-chips-label')).toBe('var(--muted)');
  });
});

describe('OWNER-ACCEPTED design choice (docs/ACCESSIBILITY.md): the field edge against the strip at rest is shadow only', () => {
  it.each(MODES)('in %s the field is the strip colour, so its rest edge is 1.00 to 1 by colour; the opt-in 1 px --input-border-more edge still clears 3 to 1', (mode) => {
    expect(contrast(mode, '--input-bg', '--input-dock')).toBeCloseTo(1, 5);
    expect(token(mode, '--input-border')).toBe('transparent');
    expect(contrast(mode, '--input-border-more', '--input-dock')).toBeGreaterThanOrEqual(3);
  });
  it('docs/ACCESSIBILITY.md names this choice, so removing the entry fails the build', () => {
    const doc = readFileSync(join(DIR, '..', '..', '..', 'docs', 'ACCESSIBILITY.md'), 'utf-8');
    expect(doc).not.toMatch(/high-contrast switch/i);
    expect(doc).toContain('prefers-contrast: more');
    expect(doc).toMatch(/forced colours/i);
    expect(doc).toMatch(/## Accepted design choice/);
    expect(doc).toMatch(/1\.4\.11/);
    expect(doc).toMatch(/shadow only/);
    expect(doc).toMatch(/chatCss\.test\.ts/);
  });
});

describe.each(MODES)('contrast in %s', (mode) => {
  const text: [string, string, string][] = [
    ['field text', '--input-text', '--input-bg'],
    ['field placeholder', '--input-placeholder', '--input-bg'],
    ['the disabled (cap) message on the disabled field', '--muted', '--input-bg-off'],
    ['disabled icons on the disabled field', '--faint', '--input-bg-off'],
    ['question bubble', '--text', '--live-soft'],
    ['failure notice', '--text', '--danger-soft'],
    ['plain notice', '--text', '--p3'],
    ['chip label', '--text', '--p3'],
    ['"Try asking" label on the panel', '--muted', '--p1'],
    ['allowance line under the field, on the panel', '--muted', '--p1'],
    ['allowance at the cap', '--text', '--p1'],
    ['mic note under the field, on the panel', '--text', '--p1'],
    ['voice note under the field, on the panel', '--text', '--p1'],
    ['welcome line on the panel', '--muted', '--p1'],
    ['panel text', '--text', '--p1'],
    ['no-key card title on the card', '--text', '--p2'],
    ['no-key card lines on the card', '--muted', '--p2'],
    ['no-key card command on its well', '--text', '--well'],
    ['no-key card Copy and Open Insights labels on their buttons', '--text', '--p1'],
    ['no-key card Open Trace label on its fill', '--on-live', '--live'],
    ['no-key card Copied word on its button', '--live-text', '--p1'],
    ['no-key card Could not copy word on its button', '--danger', '--p1'],
  ];
  it.each(text)('%s is 4.5 to 1 or more', (_name, fg, bg) => {
    expect(contrast(mode, fg, bg), `${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5);
  });

  const parts: [string, string, string][] = [
    ['the focus ring on the panel', '--focus', '--p1'],
    ['the focus ring on the no-key card', '--focus', '--p2'],
    ['the focus ring on the field', '--focus', '--input-bg'],
    ['the focus ring on the strip', '--focus', '--input-dock'],
    ['the focus ring on the page ground', '--focus', '--ground'],
    ['the mic icon on its knob', '--input-mic-ink', '--input-bg'],
    ['the send icon on the send button', '--input-send-ink', '--input-send-bg'],
    ['the empty-send icon on its knob', '--input-idle-ink', '--input-idle-bg'],
    ['the 1 px edge with more contrast, on the strip', '--input-border-more', '--input-dock'],
    ['the listening ring against the field', '--live-strong', '--input-bg'],
    ['the failure notice edge on the notice', '--danger', '--danger-soft'],
  ];
  it('the focus ring is 2 px or more wide', () => {
    expect(parseFloat(token(mode, '--focus-width'))).toBeGreaterThanOrEqual(2);
  });

  it.each(parts)('%s is 3 to 1 or more', (_name, fg, bg) => {
    expect(contrast(mode, fg, bg), `${fg} on ${bg}`).toBeGreaterThanOrEqual(3);
  });
});

// ---- the owner dropped the edge animation (15 Nov): the field is a field, nothing draws round its edge ----
describe('the field keeps its box and no edge animation is left in the CSS', () => {
  const all = parseRules(readFileSync(join(DIR, 'chat.css'), 'utf-8'));
  const bare = (f: string) => readFileSync(f, 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '');

  it('the field rule sets the box: height and radius from the input tokens', () => {
    const field = all.find((r) => r.at === null && r.selector === '.ask-box.chat-field[data-input-style="neumorphic"]')!.decls;
    expect(field.get('height')).toBe('var(--input-height)');
    expect(field.get('border-radius')).toBe('var(--input-radius)');
    expect(askCss).toMatch(/\.ask-box\s*\{[^}]*position:\s*relative/);
  });

  it('GUARD: no rule, property or keyframe in chat.css or tokens.css names the dropped edge animation (fails if it comes back)', () => {
    // narrow on purpose: the bare word is allowed, so a future graph token for the traced chain can pass
    const banned = new RegExp(['chat-tra' + 'ce', '--tra' + 'ce-', 'ne' + 'on', '@keyframes[^{]*tra' + 'ce'].join('|'), 'i');
    for (const f of [join(DIR, 'chat.css'), join(DIR, '..', 'theme', 'tokens.css')]) expect(bare(f), f).not.toMatch(banned);
  });

  it('a plain graph token for the traced chain is not banned (the guard is narrow, not the bare word)', () => {
    const banned = new RegExp(['chat-tra' + 'ce', '--tra' + 'ce-', 'ne' + 'on', '@keyframes[^{]*tra' + 'ce'].join('|'), 'i');
    expect('--chain-trace: var(--live-strong);').not.toMatch(banned);
    expect('--trace: 1px;').not.toMatch(banned);
    expect('.chat-trace { }').toMatch(banned);
    expect('--trace-glow: red;').toMatch(banned);
    expect('@keyframes chat-edge-trace { }').toMatch(banned);
  });

  it('input stays cheap (CSS): chat.css has no filter, backdrop-filter or will-change rule', () => {
    const props = new Set(all.flatMap((r) => [...r.decls.keys()]));
    for (const p of ['filter', 'backdrop-filter', 'will-change']) expect(props.has(p), p).toBe(false);
    expect(bare(join(DIR, 'chat.css'))).not.toMatch(/(^|[\s{;])(backdrop-)?filter\s*:|will-change\s*:/);
  });
});
