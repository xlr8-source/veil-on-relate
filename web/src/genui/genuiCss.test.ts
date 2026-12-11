import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const DIR = dirname(fileURLToPath(import.meta.url));
const css = readFileSync(join(DIR, 'genui.css'), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '');
const tsx = readdirSync(DIR).filter((f) => /\.tsx$/.test(f) && !/\.test\./.test(f)).map((f) => readFileSync(join(DIR, f), 'utf-8')).join('\n');
const motion = readFileSync(join(DIR, '..', 'theme', 'motion.css'), 'utf-8');
const tokens = readFileSync(join(DIR, '..', 'theme', 'tokens.css'), 'utf-8') + motion + readFileSync(join(DIR, '..', 'theme', 'typography.css'), 'utf-8');

describe('genui.css', () => {
  it('every animation it names has keyframes, and every keyframes block is used', () => {
    const used = new Set([...css.matchAll(/animation:\s*([a-z-]+)\s/g)].map((m) => m[1]!));
    const defined = new Set([...css.matchAll(/@keyframes\s+([a-z-]+)/g)].map((m) => m[1]!));
    expect([...used].filter((u) => !defined.has(u))).toEqual([]);
    expect([...defined].filter((d) => !used.has(d))).toEqual([]);
  });

  it('animates opacity, transform and stroke-dashoffset only', () => {
    for (const block of css.matchAll(/@keyframes[^{]+\{((?:[^{}]*\{[^}]*\})*)\s*\}/g)) {
      const props = [...block[1]!.matchAll(/([a-z-]+)\s*:/g)].map((m) => m[1]!);
      for (const p of props) expect(['opacity', 'transform', 'stroke-dashoffset'], p).toContain(p);
    }
    for (const m of css.matchAll(/transition:\s*([^;]+);/g)) {
      for (const part of m[1]!.split(',')) expect(['opacity', 'transform'], part).toContain(part.trim().split(/\s+/)[0]);
    }
  });

  it('reads only tokens that exist in the theme', () => {
    const used = new Set([...css.matchAll(/var\((--[a-z0-9-]+)/g)].map((m) => m[1]!));
    const own = new Set([...css.matchAll(/(--[a-z0-9-]+)\s*:/g)].map((m) => m[1]!));
    const fromMarkup = new Set(['--card', '--part', '--hop', '--link', '--row', '--bar', '--order', '--sx', '--sy']);
    const missing = [...used].filter((t) => !own.has(t) && !fromMarkup.has(t) && !new RegExp(`${t}\\s*:`).test(tokens));
    expect(missing).toEqual([]);
  });

  it('has no hard-coded colour', () => {
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
  });

  it('defines a visible focus state for every custom hit target', () => {
    for (const cls of ['gu-btn', 'gu-icon-btn', 'gu-hop-hit', 'gu-bar-hit', 'gu-row-hit', 'gu-sort', 'gu-mnode']) {
      expect(css, cls).toMatch(new RegExp(`\\.${cls}:focus-visible`));
    }
  });

  it('every gu- class the components use is styled or is a documented hook', () => {
    const hooks = new Set(['gu-range-bar', 'gu-count-real', 'gu-copy', 'gu-mini-edges', 'gu-mini-nodes', 'gu-link-words']); // names for tests and for the page to select, no style of their own
    const classes = new Set([...tsx.matchAll(/class(?:Name)?=(?:"([^"]+)"|\{`([^`]+)`\})/g)].flatMap((m) => (m[1] ?? m[2] ?? '').replace(/\$\{[^}]*\}/g, ' ').split(/\s+/)).filter((c) => /^gu-/.test(c)));
    const missing = [...classes].filter((c) => !hooks.has(c) && !new RegExp(`\\.${c}\\b`).test(css));
    expect(missing).toEqual([]);
  });

  it('build-in respects the caps: shell index stops at the fifth card, parts at the eighth', () => {
    expect(tsx).toMatch(/MAX_CARD_INDEX = 4/);
    expect(tsx).toMatch(/MAX_PART = 7/);
    expect(motion).toMatch(/--stagger-card:\s*120ms/);
  });

  it('fix S4: the mini graph focus ring uses the theme\'s focus tokens, not a stroke swap', () => {
    const rule = /\.gu-mnode:focus-visible \.gu-mnode-ring\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(rule).toMatch(/var\(--focus\)/);
    expect(rule).toMatch(/var\(--focus-width\)/);
    expect(rule).toMatch(/opacity:\s*1/);
    expect(/\.gu-mnode-ring\s*\{([^}]*)\}/.exec(css)?.[1] ?? '').toMatch(/opacity:\s*0/);
  });

  it('fix S5: counters use tabular numbers and a reserved width, right-aligned', () => {
    expect(/\.gu-count\s*\{([^}]*)\}/.exec(css)?.[1] ?? '').toMatch(/tabular-nums/);
    expect(/\.gu-count-live\s*\{([^}]*)\}/.exec(css)?.[1] ?? '').toMatch(/text-align:\s*right/);
  });

  it('fix N10: in forced colours the dots, verdict shapes and range fills stay drawn', () => {
    const forced = css.slice(css.indexOf('@media (forced-colors: active)'));
    expect(forced).toMatch(/\.gu-dot[^{]*\{[^}]*forced-color-adjust:\s*none/);
    expect(forced).toMatch(/\.gu-verdict[^{]*\{[^}]*(border|forced-color-adjust)/);
  });

  it('an unbacked source line is drawn no heavier and no darker than a backed one', () => {
    for (const m of css.matchAll(/([^{}]*\.(?:gu-source|gu-claim-source)\.is-unsupported[^{}]*)\{([^}]*)\}/g)) {
      expect(m[2], m[1]).not.toMatch(/font-weight/);
      expect(m[2], m[1]).not.toMatch(/color\s*:/);
    }
  });
});

describe('ask #616: the AI pane nodes are drawn like the graph, thin and at weight 500', () => {
  const legend = readFileSync(join(DIR, '..', 'graph', 'legend.css'), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = (re: RegExp): string[] => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => re.test(m[1]!)).map((m) => m[2]!);
  const body = (head: string): string => {
    const at = css.indexOf(head);
    expect(at, head).toBeGreaterThan(-1);
    const open = css.indexOf('{', at);
    let depth = 0;
    for (let i = open; i < css.length; i++) {
      if (css[i] === '{') depth++;
      if (css[i] === '}' && --depth === 0) return css.slice(open + 1, i);
    }
    throw new Error('unclosed');
  };
  const weight = (decls: string): string | undefined => /font-weight:\s*(\d+)/.exec(decls)?.[1];

  it('the shape and the ring stroke come from the graph legend alone: no node rule here sets a border, a stroke width, a dash or a fill colour of its own', () => {
    const own = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => /\.gu-dot\b|\.gu-mnode-dot\b|\.gu-mnode-(person|entity|company)\b/.test(m[1]!) && !/gc-glyph/.test(m[1]!)).map((m) => m[2]!);
    expect(own.length).toBeGreaterThan(0);
    for (const d of own) expect(d).not.toMatch(/border(-color|-width|-style)?\s*:|stroke-width|stroke-dasharray|(?:^|[\s;])fill\s*:|background(-color)?\s*:/);
    expect(css).not.toMatch(/\.gu-dot-(person|entity|company)|\.gu-mnode-(person|entity|company)/);
    // the ring the cards inherit is thin: 1.5 to 2 px (the graph draws its ring at 2)
    const ring = Number(/\.gc-glyph-ring\s*\{[^}]*stroke-width:\s*([\d.]+)/.exec(legend)?.[1]);
    expect(ring).toBeGreaterThanOrEqual(1.5);
    expect(ring).toBeLessThanOrEqual(2);
  });

  it('no component here draws the shapes: the circles come from graph/KindGlyph.tsx, and a ring is empty in the middle (the card shows through)', () => {
    expect(tsx).not.toMatch(/gc-glyph-(disc|ring|dot)/);
    expect(rules(/\.gu-dot \.gc-glyph-ring[^-]/).join(' ')).toMatch(/fill:\s*none/);
    expect(rules(/\.gu-mnode \.gc-glyph-ring[^-]/).join(' ')).toMatch(/fill:\s*none/);
    expect(rules(/^\s*\.gu-mnode-hit\s*$/).join(' ')).toMatch(/pointer-events:\s*all/);
  });

  it('node names are weight 500, like the graph labels: hop and cell names, the stacked first line, the mini graph labels (the focused one too)', () => {
    expect(weight(rules(/^\s*\.gu-hop-name,\s*\.gu-cell-name\s*$/).join(' '))).toBe('500');
    expect(weight(rules(/^\s*\.gu-mnode-label\s*$/).join(' '))).toBe('500');
    expect(weight(rules(/^\s*\.gu-mnode\.is-focus \.gu-mnode-label\s*$/).join(' '))).toBe('500');
    for (const head of ['@container gu-table (max-width: 37.9375rem)']) {
      const first = [...body(head).matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter((m) => /\.gu-cell-first\s*$/.test(m[1]!.trim()) && /font-weight/.test(m[2]!));
      expect(first.length, head).toBeGreaterThan(0);
      for (const m of first) expect(weight(m[2]!), head).toBe('500');
    }
  });

  it('forced colours: a dot keeps its shape and takes the system text colour', () => {
    const forced = css.slice(css.indexOf('@media (forced-colors: active)'));
    expect(forced).toMatch(/\.gu-dot \.gc-glyph-disc[^{]*\{[^}]*fill:\s*CanvasText/);
    expect(forced).toMatch(/\.gu-dot \.gc-glyph-ring[^{]*\{[^}]*stroke:\s*CanvasText/);
  });
});

describe('G1b v2: the Cypher block and the copy icon', () => {
  const rule = (sel: string) => new RegExp(`(?:^|\\})\\s*${sel.replace(/[.[\]()]/g, '\\$&')}\\s*\\{([^}]*)\\}`, 'm').exec(css)?.[1] ?? '';

  it('E8: the code wraps and the block grows; it never scrolls inside itself (no overflow auto or scroll on the code or its wrappers)', () => {
    const code = rule('.gu-code');
    expect(code).toMatch(/white-space:\s*pre-wrap/);
    expect(code).toMatch(/overflow-wrap:\s*anywhere/);
    expect(code).toMatch(/overflow:\s*visible/);
    expect(code).not.toMatch(/overflow-[xy]:\s*(auto|scroll)|overflow:\s*(auto|scroll)/);
    for (const sel of ['.gu-query', '.gu-queries', '.gu-card']) expect(rule(sel), sel).not.toMatch(/overflow(-[xy])?:\s*(auto|scroll)/);
    expect(css).not.toMatch(/\.gu-query\[hidden\]/); // nothing folds any more
  });

  it('the copy icon is a quiet square button with the same tint, press and ring as the text buttons, and a coarse-pointer size of 44', () => {
    const b = rule('.gu-icon-btn');
    expect(b).toMatch(/width:\s*32px/);
    expect(b).toMatch(/height:\s*32px/);
    expect(css).toMatch(/\.gu-icon-btn:focus-visible[^{]*\{[^}]*outline:\s*var\(--focus-width\) solid var\(--focus\)/);
    expect(css).toMatch(/@media \(pointer: coarse\)[\s\S]*\.gu-icon-btn\s*\{[^}]*width:\s*44px/);
    expect(rule('.gu-icon-btn.is-copied')).toMatch(/color:\s*var\(--live-text\)/);
    expect(rule('.gu-icon-btn.is-failed')).toMatch(/color:\s*var\(--danger\)/);
  });
});

describe('the public entry', () => {
  it('exports EMPTY_SYNC, so the page can start its one hub from it', async () => {
    const m = await import('./index');
    expect(m.EMPTY_SYNC).toEqual({ highlight: { nodes: [], edges: [] }, glow: [], focus: null });
  });

  it('RV19: the table form is chosen by the width of its panel (a container query), not the window', () => {
    expect(css).toMatch(/\.gu-table-wrap\s*\{[^}]*container:\s*gu-table\s*\/\s*inline-size/);
    // the stacked rows exist only inside container queries, and no media query decides the table's shape
    expect(css).not.toMatch(/@media[^{]*\{[^@]*\.gu-row\s*\{[^}]*display:\s*flex/);
    expect(css).not.toMatch(/gu-lean/); // OWNER-963: the lean table belonged to Trace's question form (relate.css), which is gone
  });

  it('RV19: a card stacks below 38rem, from one body inside one container query (OWNER-963: the Relate panel\'s second, lean copy went with the question form)', () => {
    const at = css.indexOf('@container gu-table (max-width: 37.9375rem)');
    expect(at).toBeGreaterThan(-1);
    expect(css.split('@container gu-table').length - 1).toBe(1);
  });
});

// OWNER-1041 (Lane G): the composed view's rules, read as text. The layout itself is measured in a real browser (composedLayout.browser.test.ts).
describe('OWNER-1041: the composed view stylesheet', () => {
  const raw = readFileSync(join(DIR, 'genui.css'), 'utf-8');
  const cvRaw = raw.slice(raw.indexOf('/* ---- the composed view'));
  const cv = cvRaw.replace(/\/\*[\s\S]*?\*\//g, '');
  const WEB = join(DIR, '..', '..');
  /** Every innermost rule of the composed-view region as [selector, declarations]; nested at-rules (@container, @media) are flattened. */
  const rules = [...cv.replace(/@font-face\s*\{[^}]*\}/g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => [m[1]!.trim(), m[2]!] as const);
  const decl = (sel: string): string => rules.filter(([s]) => s.split(',').map((x) => x.trim()).includes(sel)).map(([, d]) => d).join(';');

  it('the composed view is its own container, and the narrow forms ask the container, not the window', () => {
    expect(decl('.gu-cv')).toMatch(/container:\s*gu-cv\s*\/\s*inline-size/);
    expect(cv).toMatch(/@container gu-cv \(max-width: 37\.5rem\)/);
    expect(cv).not.toMatch(/@media\s*\(\s*max-width/);
  });

  it('logical properties only: nothing here says left or right, so a right-to-left card mirrors', () => {
    expect(cv).not.toMatch(/(?:^|[;{\s])(?:margin|padding|border)-(?:left|right)\s*:/);
    expect(cv).not.toMatch(/text-align:\s*(?:left|right)/);
    expect(cv).not.toMatch(/(?:^|[;{\s])(?:left|right)\s*:/);
    expect(cv).not.toMatch(/float:\s*(?:left|right)/);
  });

  it('no word-per-line: names and cells break only a word that cannot fit (break-word), never anywhere', () => {
    expect(cv).not.toMatch(/overflow-wrap:\s*anywhere/);
    expect(decl('.gu-cv-name')).toMatch(/overflow-wrap:\s*break-word/);
    expect(decl('.gu-cv-figure')).toMatch(/overflow-wrap:\s*break-word/);
  });

  it('every name, figure, fact value and chip label is isolated from the direction of the text around it', () => {
    for (const sel of ['.gu-cv-name', '.gu-cv-figure', '.gu-cv-fact-value', '.gu-cv-chip-text']) expect(decl(sel), sel).toMatch(/unicode-bidi:\s*isolate/);
  });

  it('four sizes and two weights: 13 meta, 15 body, 15 at 600, 28 for numbers', () => {
    const sizes = new Set(rules.flatMap(([, d]) => [...d.matchAll(/font-size:\s*([^;]+)/g)].map((m) => m[1]!.trim())));
    expect([...sizes].filter((v) => !['var(--fs-meta)', 'var(--fs-body)', 'var(--fs-body-strong)', 'var(--fs-h2)', 'inherit'].includes(v))).toEqual([]);
    const weights = new Set(rules.flatMap(([, d]) => [...d.matchAll(/font-weight:\s*([^;]+)/g)].map((m) => m[1]!.trim())));
    expect([...weights].filter((v) => !['400', '600', 'inherit'].includes(v))).toEqual([]);
    expect(decl('.gu-cv-number')).toMatch(/font-size:\s*var\(--fs-h2\)/);
    expect(decl('.gu-cv-number')).toMatch(/tabular-nums/);
  });

  it('space is on the 4 px grid and grouped: every gap, padding and margin is a --space token (or 0, auto)', () => {
    for (const [sel, d] of rules) {
      for (const m of d.matchAll(/(?:^|[;\s])((?:row-|column-)?gap|(?:margin|padding)(?:-[a-z]+)*)\s*:\s*([^;]+)/g)) {
        const bad = m[2]!.trim().split(/\s+/).filter((v) => !/^(?:0|auto|var\(--space(?:-\d+)?\)|-?calc\(.*var\(--space.*\))$/.test(v));
        expect(bad, `${sel} { ${m[1]}: ${m[2]} }`).toEqual([]);
      }
    }
    expect(decl('.gu-cv-sec')).toMatch(/gap:\s*var\(--space-2\)/); // inside a section 8
    expect(decl('.gu-cv > .gu-cv-sec')).toMatch(/margin-block-start:\s*var\(--space-6\)/); // between sections 24
    expect(decl('.gu-cv-tiles')).toMatch(/gap:\s*var\(--space-2\)/);
    expect(decl('.gu-cv-stat')).toMatch(/padding:\s*var\(--space-3\)\s+var\(--space-4\)/);
  });

  it('sections are quiet stations: a 13 px muted title with a faint tabular number, no rule line and no box', () => {
    const title = decl('.gu-cv-group-title');
    expect(title).toMatch(/font-size:\s*var\(--fs-meta\)/);
    expect(title).toMatch(/font-weight:\s*600/);
    expect(title).toMatch(/color:\s*var\(--muted\)/);
    expect(decl('.gu-cv-station')).toMatch(/color:\s*var\(--faint\)/);
    expect(decl('.gu-cv-station')).toMatch(/tabular-nums/);
    expect(decl('.gu-cv-sec')).not.toMatch(/border|box-shadow|background/);
    expect(decl('.gu-cv-group-title')).not.toMatch(/border|box-shadow/);
  });

  it('tiles and the facts block sit on --p2 with a 1 px inset edge and no drop shadow', () => {
    for (const sel of ['.gu-cv-stat', '.gu-cv-facts']) {
      const d = decl(sel);
      expect(d, sel).toMatch(/background:\s*var\(--p2\)/);
      expect(d, sel).toMatch(/box-shadow:\s*inset 0 0 0 1px var\(--hair\)/);
      expect(d, sel).toMatch(/border-radius:\s*var\(--radius-control\)/);
    }
    for (const [sel, d] of rules) expect(d, sel).not.toMatch(/box-shadow:(?!\s*(?:inset|none))/);
  });

  it('tiles: 3 to a row at 385 px and 2 at 320 px, from one grid', () => {
    expect(decl('.gu-cv-tiles')).toMatch(/grid-template-columns:\s*repeat\(auto-fit,\s*minmax\(6\.5rem,\s*1fr\)\)/);
  });

  it('facts: one side is a label column and a value column; two sides put the label on its own line over two equal columns, and stack when narrow', () => {
    expect(decl('.gu-cv-fact')).toMatch(/grid-template-columns:\s*minmax\(9ch,\s*38%\)\s+minmax\(0,\s*1fr\)/);
    expect(decl('.gu-cv-fact.is-long')).toMatch(/grid-template-columns:\s*minmax\(0,\s*1fr\)/);
    expect(decl('.gu-cv-facts.is-compare .gu-cv-fact-label')).toMatch(/grid-column:\s*1\s*\/\s*-1/);
    expect(decl('.gu-cv-facts.is-compare .gu-cv-fact')).toMatch(/minmax\(8\.75rem/);
    expect(cv).toMatch(/@container gu-cv \(max-width: 21rem\)[\s\S]*\.gu-cv-fact-side/);
  });

  it('flags: an inline-start rule and a word tag say the state, a dashed one for a weak signal, and no red or amber anywhere', () => {
    expect(decl('.gu-cv-flag')).toMatch(/border-inline-start:\s*2px solid var\(--edge\)/);
    expect(decl('.gu-cv-flag.is-weak')).toMatch(/border-inline-start-style:\s*dashed/);
    expect(decl('.gu-cv-tag')).toMatch(/border:\s*1px dashed var\(--edge\)/);
    expect(cv).not.toMatch(/var\(--(?:danger|warn|amber|red)[a-z-]*\)/);
  });

  it('chips: at least 36 px tall, a 1 px ring, 13 px text held to two lines, a hover that fades in and a visible focus ring', () => {
    const chip = decl('.gu-cv-chip');
    expect(chip).toMatch(/min-height:\s*36px/);
    expect(chip).toMatch(/background:\s*var\(--p2\)/);
    expect(chip).toMatch(/box-shadow:\s*inset 0 0 0 1px var\(--hair\)/);
    expect(chip).toMatch(/font-size:\s*var\(--fs-meta\)/);
    expect(decl('.gu-cv-chip-text')).toMatch(/-webkit-line-clamp:\s*2/);
    expect(decl('.gu-cv-chip::before')).toMatch(/background:\s*var\(--p3\)/);
    expect(decl('.gu-cv-chip::before')).toMatch(/transition:\s*opacity var\(--dur-fast\)/);
    expect(decl('.gu-cv-chip:hover::before')).toMatch(/opacity:\s*1/);
    for (const cls of ['gu-cv-chip', 'gu-cv-side', 'gu-cv-hit']) expect(cv, cls).toMatch(new RegExp(`\\.${cls}:focus-visible[^{]*\\{[^}]*outline:\\s*var\\(--focus-width\\) solid var\\(--focus\\)`));
  });

  it('a narrow container keeps the stake bar under the name and puts no word in a 6rem column', () => {
    const at = cv.indexOf('@container gu-cv (max-width: 37.5rem)');
    const narrow = cv.slice(at);
    expect(narrow).toMatch(/\.gu-cv-hit\s*\{[^}]*grid-template-columns:\s*2ch minmax\(0,\s*1fr\) auto/);
    expect(narrow).toMatch(/\.gu-cv-bar\s*\{[^}]*grid-column:\s*2\s*\/\s*-1/);
    expect(narrow).not.toMatch(/\.gu-cv-bar\s*\{[^}]*display:\s*none/);
    expect(narrow).not.toMatch(/6rem/);
  });

  it('a composed table of more than 2 columns stacks into label and value rows when the card is narrow', () => {
    expect(cv).toMatch(/@container gu-cv \(max-width: 30rem\)[\s\S]*\.gu-cv-table\.is-wide[\s\S]*attr\(data-label\)/);
  });

  it('colour is tokens only, and forced colours get the edge the inset ring would lose', () => {
    expect(cv).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
    expect(cv).toMatch(/@media \(forced-colors: active\)[\s\S]*\.gu-cv-stat[\s\S]*border:\s*1px solid CanvasText/);
  });

  it('a stake bar is never mirrored: it grows from the left in a right-to-left card too', () => {
    expect(decl('.gu-cv-bar')).toMatch(/direction:\s*ltr/);
  });

  // ---- pass 2: the bar chart (design sec 7.6) ----
  it('bars: the row is label, track, figure from one grid on the list (subgrid, so every track starts and ends together), with no fixed pixel column; 44% so the longest Insights sector name (158 px at 13 px) stays on one line at 385 px', () => {
    const list = decl('.gu-cv-bars-list');
    expect(list).toMatch(/display:\s*grid/);
    expect(list).toMatch(/grid-template-columns:\s*minmax\(7rem,\s*44%\)\s+minmax\(4rem,\s*1fr\)\s+minmax\(3ch,\s*max-content\)/);
    expect(list).not.toMatch(/grid-template-columns:[^;]*\d+px/);
    expect(decl('.gu-cv-bars-row')).toMatch(/grid-column:\s*1\s*\/\s*-1/);
    expect(decl('.gu-cv-bars-row')).toMatch(/grid-template-columns:\s*subgrid/);
    expect(decl('.gu-cv-bars-hit')).toMatch(/grid-template-columns:\s*subgrid/);
    expect(decl('.gu-cv-bars-list')).toMatch(/list-style:\s*none/);
  });

  it('bars: the label is 13 px muted, breaks only a word that cannot fit, is never cut with an ellipsis or a clamp, and is isolated', () => {
    const label = decl('.gu-cv-bars-label');
    expect(label).toMatch(/font-size:\s*var\(--fs-meta\)/);
    expect(label).toMatch(/color:\s*var\(--muted\)/);
    expect(label).toMatch(/overflow-wrap:\s*break-word/);
    expect(label).toMatch(/unicode-bidi:\s*isolate/);
    expect(label).not.toMatch(/text-overflow|line-clamp|white-space:\s*nowrap/);
  });

  it('bars: the track is 20 px (26 px for 3 bars or fewer) and has no background; the fill grows from the start, at least 3 px, with a logical end radius', () => {
    expect(decl('.gu-cv-bars-track')).toMatch(/height:\s*20px/);
    expect(decl('.gu-cv-bars-track')).not.toMatch(/background/);
    expect(decl('.gu-cv-bars.is-few .gu-cv-bars-track')).toMatch(/height:\s*26px/);
    const fill = decl('.gu-cv-bars .gu-cv-fill');
    expect(fill).toMatch(/min-inline-size:\s*3px/);
    expect(fill).toMatch(/border-start-end-radius:\s*3px/);
    expect(fill).toMatch(/border-end-end-radius:\s*3px/);
    expect(fill).toMatch(/border-start-start-radius:\s*0|border-radius:\s*0/);
  });

  it('bars: one brand hue. The fill is the live colour; Others is the soft tint with a 1.5 px inset edge in the live colour, so it differs by pattern and word, not by a second hue', () => {
    expect(decl('.gu-cv-fill')).toMatch(/background:\s*var\(--live-strong\)/);
    const others = decl('.gu-cv-bars .gu-cv-fill.is-others');
    expect(others).toMatch(/background:\s*var\(--live-soft\)/);
    expect(others).toMatch(/box-shadow:\s*inset 0 0 0 1\.5px var\(--live-strong\)/);
    expect(cv).not.toMatch(/\.gu-cv-bars[^{]*\{[^}]*(?:var\(--(?:danger|warn|amber|red)|#[0-9a-f]{3,8}\b)/i);
  });

  it('bars: the figure is 13 px at 600, tabular, ends the row, and is isolated', () => {
    const fig = decl('.gu-cv-bars-fig');
    expect(fig).toMatch(/font-size:\s*var\(--fs-meta\)/);
    expect(fig).toMatch(/font-weight:\s*600/);
    expect(fig).toMatch(/font-variant-numeric:\s*tabular-nums/);
    expect(fig).toMatch(/text-align:\s*end/);
    expect(fig).toMatch(/color:\s*var\(--text\)/);
    expect(fig).toMatch(/unicode-bidi:\s*isolate/);
  });

  it('bars: the caption is the quiet station form (13 px, 600, muted, no box) and the row has a hover tint and the shared focus ring', () => {
    const cap = decl('.gu-cv-bars-cap');
    expect(cap).toMatch(/font-size:\s*var\(--fs-meta\)/);
    expect(cap).toMatch(/font-weight:\s*600/);
    expect(cap).toMatch(/color:\s*var\(--muted\)/);
    expect(cap).not.toMatch(/border|box-shadow|background/);
    expect(decl('.gu-cv-bars-hit:hover')).toMatch(/background:\s*var\(--p2\)/);
    expect(cv).toMatch(/\.gu-cv-bars-hit:focus-visible[^{]*\{[^}]*outline:\s*var\(--focus-width\) solid var\(--focus\)/);
  });

  it('bars: a chart never mirrors its bars, has no entrance animation and no transition (serious mode: nothing moves)', () => {
    expect(decl('.gu-cv-bars-track')).toMatch(/direction:\s*ltr/);
    for (const [sel, d] of rules) if (/\.gu-cv-bars/.test(sel)) expect(d, sel).not.toMatch(/animation|transition/);
  });

  it('bars: a card 20 rem wide or less gives the label its own line, with the track and the figure under it', () => {
    const at = cv.indexOf('@container gu-cv (max-width: 20rem)');
    expect(at).toBeGreaterThan(-1);
    const narrow = cv.slice(at, cv.indexOf('}\n}', at) + 3);
    expect(narrow).toMatch(/\.gu-cv-bars-list\s*\{[^}]*grid-template-columns:\s*minmax\(0,\s*1fr\)\s+minmax\(3ch,\s*max-content\)/);
    expect(narrow).toMatch(/\.gu-cv-bars-label\s*\{[^}]*grid-column:\s*1\s*\/\s*-1/);
  });

  it('bars: forced colours keep the Others edge (the inset ring would be dropped)', () => {
    expect(cv).toMatch(/@media \(forced-colors: active\)[\s\S]*\.gu-cv-bars \.gu-cv-fill\.is-others[\s\S]*border:\s*1\.5px solid CanvasText/);
  });
});
