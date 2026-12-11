// The Mascot component: attributes the V rig is driven by (ART.md section 2), the persona seam, still frames.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderToString } from 'preact-render-to-string';
import { describe, expect, it } from 'vitest';
import { MASCOT_STATES } from '../contracts/mascot';
import { Mascot } from './Mascot';
import { PERSONAS, getPersona, type PersonaEntry } from './registry';
import { V_MANIFEST } from './rig';

const html = (props: Parameters<typeof Mascot>[0]) => renderToString(<Mascot {...props} />);
const svgTag = (h: string) => /<svg[^>]*>/.exec(h)![0];

describe('the V (default persona)', () => {
  for (const s of MASCOT_STATES) {
    it(`${s}: data-state, role img, the manifest alt text as its name, and the rig inside`, () => {
      const h = html({ state: s });
      const tag = svgTag(h);
      expect(tag).toContain('class="vm"');
      expect(tag).toContain(`data-state="${s}"`);
      expect(tag).toContain('role="img"');
      expect(tag).toContain(`aria-label="${V_MANIFEST.alt[s]}"`);
      expect(h).toContain('class="vm-stage"');
      expect(h).not.toContain('vm-mark');
      expect(h).not.toContain('<title');
    });
  }

  it('foot_tap variant only on thinking; the head scratch has no data-variant', () => {
    expect(svgTag(html({ state: 'thinking', variant: 'foot_tap' }))).toContain('data-variant="foot_tap"');
    expect(svgTag(html({ state: 'thinking' }))).not.toContain('data-variant');
    expect(svgTag(html({ state: 'listening', variant: 'foot_tap' }))).not.toContain('data-variant');
  });

  it('data-motion="off" when reduced motion is asked for or the machine says still; not otherwise', () => {
    expect(svgTag(html({ state: 'done', reducedMotion: true }))).toContain('data-motion="off"');
    expect(svgTag(html({ state: 'asleep', still: true }))).toContain('data-motion="off"');
    expect(svgTag(html({ state: 'asleep' }))).not.toContain('data-motion');
  });

  it('data-point="right" only while highlighting and only when the graph is on the right', () => {
    expect(svgTag(html({ state: 'highlighting', side: 'right' }))).toContain('data-point="right"');
    expect(svgTag(html({ state: 'highlighting' }))).not.toContain('data-point');
    expect(svgTag(html({ state: 'thinking', side: 'right' }))).not.toContain('data-point');
  });

  it('size sets the square pixel size; default 64', () => {
    expect(svgTag(html({ state: 'asleep', size: 96 }))).toMatch(/width="96"[^>]*height="96"|height="96"[^>]*width="96"/);
    expect(svgTag(html({ state: 'asleep' }))).toContain('width="64"');
  });

  it('a status line says the state in words for screen readers (the picture is not the only sign)', () => {
    const h = html({ state: 'error' });
    expect(h).toContain('role="status"');
    expect(h).toContain(`>${V_MANIFEST.alt.error}<`);
    expect(html({ state: 'error', status: false })).not.toContain('role="status"');
  });

  it('draws no guide line or measuring overlay, whatever the state and aim', () => {
    for (const s of MASCOT_STATES) expect(html({ state: s, target: { x: 10, y: 10 } })).not.toMatch(/guide|measure|debug|<line\b/i);
  });
});

describe('the persona seam (the one brand switch is in brandSwitch.ts; its tests are in brandSwitch.test.ts)', () => {
  it('the registry holds "v" and, with the switch on, "archie"; an unknown or missing id falls back to the V rig', () => {
    expect(Object.keys(PERSONAS).sort()).toEqual(['archie', 'v']);
    expect(getPersona(undefined).id).toBe('v');
    expect(getPersona('nobody').id).toBe('v');
    expect(getPersona('v').kind).toBe('rig');
  });

  it('a static persona renders one image with its own alt and no rig, whatever the state', () => {
    const staticPersona: PersonaEntry = { kind: 'static', id: 'test-static', src: './x.png', alt: 'A test mascot' };
    for (const s of MASCOT_STATES) {
      const h = html({ state: s, persona: staticPersona });
      expect(h).toContain('<img');
      expect(h).toContain('src="./x.png"');
      expect(h).toContain('alt="A test mascot"');
      expect(h).not.toContain('vm-stage');
      expect(h).not.toContain('<svg');
      expect(h).toContain(`data-state="${s}"`);
    }
  });

  it('with the V chosen by id or by default the machine rig is fully there (switch off = V works)', () => {
    for (const p of [undefined, 'v', PERSONAS['v']] as const) expect(html({ state: 'highlighting', persona: p })).toContain('vm-finger');
  });
});

describe('a static persona: the motion is in the frame around the avatar, never in the image', () => {
  const still: PersonaEntry = { kind: 'static', id: 'test-static', src: './x.png', alt: 'A test mascot' };

  it('wraps the one image in a frame that carries the state, with the image (and its alt) unchanged inside and not hidden', () => {
    const h = html({ state: 'thinking', persona: still, size: 96 });
    expect(h).toMatch(/<span class="mascot-frame"[^>]*data-state="thinking"/);
    expect(h).toMatch(/<span class="mascot-frame"[^>]*>\s*<img/);
    expect(h).toContain('width="96"');
    expect(h).toContain('alt="A test mascot"');
    expect(h).not.toContain('aria-hidden');
  });

  it('the frame says "motion off" when the user chose reduced motion or the machine stilled the breath', () => {
    expect(html({ state: 'thinking', persona: still })).not.toContain('data-motion="off"');
    expect(html({ state: 'thinking', persona: still, reducedMotion: true })).toMatch(/class="mascot-frame"[^>]*data-motion="off"/);
    expect(html({ state: 'asleep', persona: still, still: true })).toMatch(/class="mascot-frame"[^>]*data-motion="off"/);
  });

  it('the status line still says the state in words, so the avatar needs no animation to be understood', () => {
    expect(html({ state: 'listening', persona: still })).toMatch(/role="status">[^<]*listening/i);
  });

  it('the style sheet draws nothing around the avatar (RV10: no box, no halo), animates nothing, and has no reduced-motion block', () => {
    const css = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'mascot.css'), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(css).toMatch(/\.mascot-frame\s*\{[^}]*display:\s*inline-block/);
    expect(css).not.toMatch(/mascot-frame[^{]*::(before|after)|@keyframes mascot-glow|--glow/);
    expect(css).not.toMatch(/animation|transition|box-shadow|background/);
    const frame = /\.mascot-frame\s*\{([^}]*)\}/.exec(css)![1]!;
    expect(frame).not.toMatch(/padding|border|outline|filter/);
    // N1: no local reduced-motion block (it lost to the thinking rule and motion.css says never to use animation: none there);
    // the global rule in theme/motion.css is what cuts every animation to one still frame.
    expect(css).not.toMatch(/prefers-reduced-motion/);
    const motion = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'theme', 'motion.css'), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(motion).toMatch(/@media \(prefers-reduced-motion: reduce\)\s*\{[^@]*\*::before[^@]*animation-duration:\s*\.01ms\s*!important/);
    expect(css).not.toMatch(/archie/i);
  });
});
