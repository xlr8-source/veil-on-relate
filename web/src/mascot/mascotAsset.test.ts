// The own-v1 asset: manifest against the contract, the art file against what the machine toggles, and the motion rules.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MASCOT_STATES, parseMascotManifest } from '../contracts/mascot';
import { WEB, assertValid, exampleFiles, readJson, validator } from '../testing/contracts';
import { V_MANIFEST, V_SVG_INNER, V_SVG_ROOT_ATTRS } from './rig';
import { DONE_MS, HIGHLIGHT_HOLD_MS, WAKING_MS } from './machine';

const ASSET = join(WEB, 'public', 'assets', 'mascot', 'own-v1');
const svgText = readFileSync(join(ASSET, 'v.svg'), 'utf-8');
const manifestOnDisk = readJson(join(ASSET, 'manifest.json'));

describe('own-v1 manifest', () => {
  it('validates against contracts/mascot.schema.json and parses into the TS type', () => {
    assertValid(validator('mascot.schema.json'), manifestOnDisk, 'manifest.json');
    expect(parseMascotManifest(manifestOnDisk).id).toBe('own-v1');
  });

  it('is the contract example, field for field (anchor 102/626, aim 45, loop times, sizes 48, 64, 96, 128)', () => {
    const example = exampleFiles('mascot').find((e) => e.name === 'own-v1.manifest.json');
    expect(example).toBeDefined();
    expect(example!.data).toEqual(manifestOnDisk);
    const m = parseMascotManifest(manifestOnDisk);
    expect(m.hand_anchor_permille).toEqual({ x: 102, y: 626 });
    expect(m.aim).toEqual({ supported: true, max_angle_deg: 45 });
  });

  it('every state file is a fragment of v.svg and every fragment exists in the file', () => {
    const m = parseMascotManifest(manifestOnDisk);
    const files = [...MASCOT_STATES.map((s) => m.states[s]), m.variants!.thinking_foot_tap!];
    for (const f of files) {
      expect(f.file.startsWith('v.svg#')).toBe(true);
      expect(svgText, f.file).toContain(`id="${f.file.split('#')[1]}"`);
    }
  });

  it('loops are 2000 ms or longer; the machine waits as long as the manifest says for the one-shot states', () => {
    const m = parseMascotManifest(manifestOnDisk);
    for (const s of MASCOT_STATES) if (m.states[s].loop) expect(m.states[s].duration_ms, s).toBeGreaterThanOrEqual(2000);
    expect(m.variants!.thinking_foot_tap!.duration_ms).toBeGreaterThanOrEqual(2000);
    expect(WAKING_MS).toBe(m.states.waking.duration_ms);
    expect(HIGHLIGHT_HOLD_MS).toBe(m.states.highlighting.duration_ms);
    expect(DONE_MS).toBe(m.states.done.duration_ms);
  });

  it('the bundled manifest is the one on disk', () => {
    expect(V_MANIFEST).toEqual(parseMascotManifest(manifestOnDisk));
  });
});

describe('v.svg motion rules', () => {
  const style = /<style>([\s\S]*?)<\/style>/.exec(svgText)![1]!;

  it('every loop (infinite animation) runs on a --cycle token, never a raw time', () => {
    const infinite = style.split('\n').filter((l) => /\binfinite\b/.test(l));
    expect(infinite.length).toBeGreaterThanOrEqual(4);
    for (const l of infinite) expect(l, l).toMatch(/var\(--vmt-(calm|breathe)\)/);
    expect(style).toMatch(/--vmt-calm:var\(--cycle-calm,2400ms\)/);
    expect(style).toMatch(/--vmt-breathe:var\(--cycle-breathe,6400ms\)/);
  });

  it('reduced motion and data-motion="off" both stop every animation and transition (a still frame per state)', () => {
    expect(style).toMatch(/@media \(prefers-reduced-motion:reduce\)\{\.vm \*\{animation:none!important;transition:none!important\}\}/);
    expect(style).toMatch(/\.vm\[data-motion="off"\] \*\{animation:none!important;transition:none!important\}/);
  });

  it('every state has a still-frame block (state block sets the pose without any animation)', () => {
    for (const s of MASCOT_STATES) expect(style, s).toContain(`.vm[data-state="${s}"] .vm-stage`);
    expect(style).toContain('[data-variant="foot_tap"] .vm-stage');
  });

  it('animates only transform, opacity and stroke-dashoffset', () => {
    const keyframes = style.split('\n').filter((l) => l.startsWith('@keyframes')).map((l) => l.replace(/^@keyframes [\w-]+/, ''));
    expect(keyframes.length).toBeGreaterThanOrEqual(9);
    for (const k of keyframes) for (const prop of k.matchAll(/([a-z-]+):/g)) expect(['transform', 'opacity', 'stroke-dashoffset'], prop[1]).toContain(prop[1]);
  });

  it('draws no guide line: no dashed or dotted stroke, no guide, aim-line or measure element', () => {
    expect(svgText).not.toMatch(/guide|measure|ruler|debug/i);
    expect(svgText).not.toMatch(/stroke-dasharray:\s*(?!1 2)[\d.]/);
    expect(svgText).not.toMatch(/<line\b/);
  });
});

describe('inline form (ART.md section 1)', () => {
  it('drops the empty fragment groups and the title, keeps the rig and the style', () => {
    expect(V_SVG_INNER).not.toContain('vm-mark');
    expect(V_SVG_INNER).not.toContain('<title');
    expect(V_SVG_INNER).not.toContain('id="');
    expect(V_SVG_INNER).toContain('<style>');
    expect(V_SVG_INNER).toContain('class="vm-stage"');
    expect(V_SVG_INNER).toContain('class="vm-hand"');
  });
  it('keeps the root attributes it needs (class vm, view box), not the title link', () => {
    expect(V_SVG_ROOT_ATTRS.class).toBe('vm');
    expect(V_SVG_ROOT_ATTRS.viewBox).toBe('0 -6 160 160');
    expect(Object.keys(V_SVG_ROOT_ATTRS)).not.toContain('aria-labelledby');
  });
});
