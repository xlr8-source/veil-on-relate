// PANE-MASCOT (owner #698, re-raised #771): the V in the Explore chat header must be live and as tall as Archie.
// Before: the V svg was 32 px and its painted body about 20 px high, Archie drew 25.7 px, and the 5 s rule stopped
// the V's only motion (a 2.5 percent breath, 0.4 px) five seconds after load. Now: one pair size table (paneMascot.ts), Archie's box is exactly
// his picture, the V's drawn body equals it, and the V keeps an idle loop (nap, wake, wave) that reduced motion turns off.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ARCHIE_CHAT_RATIO } from '../brandAssets';
import { IDLE_LOOP, PANE_ARCHIE_H, PANE_ARCHIE_W, PANE_V, STARTUP_HOLD_MS } from './paneMascot';
import { rig, withTokens, type Rig } from './testrig';

const WEB = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const svgSource = readFileSync(join(WEB, 'public', 'assets', 'mascot', 'own-v1', 'v.svg'), 'utf-8');

let current: Rig | null = null;
afterEach(async () => { await current?.dispose(); current = null; vi.unstubAllGlobals(); });

const tokensSource = readFileSync(join(WEB, 'src', 'theme', 'tokens.css'), 'utf-8');

/**
 * The V's painted body as a share of the svg box height, read from the art file and the theme token: the .vm-body path, plus the rounded
 * corners, which are a stroke of 2 x --vm-round around it (the first version of this pin forgot the stroke and was 4 px short).
 */
function bodyShare(): number {
  const viewBox = /viewBox="([-\d.\s]+)"/.exec(svgSource)![1]!.trim().split(/\s+/).map(Number);
  const d = /<g class="vm-body">\s*<path class="vm-edge" d="([^"]+)"/.exec(svgSource)![1]!;
  const ys: number[] = [];
  let cy = 0;
  for (const [, cmd, args] of d.matchAll(/([MLHVZ])([^MLHVZ]*)/g)) {
    const n = (args ?? '').trim().split(/[\s,]+/).filter(Boolean).map(Number);
    if (cmd === 'M' || cmd === 'L') { cy = n[1]!; ys.push(cy); } else if (cmd === 'V') { cy = n[0]!; ys.push(cy); }
  }
  const round = Number(/--vm-round:\s*([\d.]+)px/.exec(tokensSource)![1]);
  return (Math.max(...ys) - Math.min(...ys) + 2 * round) / viewBox[3]!;
}
const pngSize = (file: string) => { const b = readFileSync(file); return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) }; };

describe('one size table for the pair', () => {
  it('Archie is drawn at his own ratio: the width and ratio follow the official 512 by 411 file, never stretched', () => {
    const { w, h } = pngSize(join(WEB, 'brand-neo4j', 'archie-mascot.png'));
    expect(ARCHIE_CHAT_RATIO).toBeCloseTo(w / h, 6);
    expect(PANE_ARCHIE_W).toBe(Math.round(PANE_ARCHIE_H * ARCHIE_CHAT_RATIO));
  });

  it('the V body painted in the pane is as tall as Archie: V box times the painted body share equals Archie height, within half a pixel', () => {
    expect(Math.abs(PANE_V * bodyShare() - PANE_ARCHIE_H)).toBeLessThanOrEqual(0.5);
  });

  it('the header draws exactly those sizes: the V svg PANE_V square, the Archie image his own width and height', async () => {
    current = await rig();
    const head = current.root.byClass('chat-head')[0]!;
    const svg = head.byTag('svg')[0]!;
    const img = head.byTag('img')[0]!;
    expect([svg.getAttribute('width'), svg.getAttribute('height')]).toEqual([String(PANE_V), String(PANE_V)]);
    expect([img.getAttribute('width'), img.getAttribute('height')]).toEqual([String(PANE_ARCHIE_W), String(PANE_ARCHIE_H)]);
    expect(img.getAttribute('src')).toMatch(/archie-mascot\.png$/); // the 2D official kit file, not the 3D laptop render
  });
});

/** An IntersectionObserver that says visible at once, so the idle loop may run (the page's own rule: the loop runs only on screen). */
function onScreen() {
  vi.stubGlobal('IntersectionObserver', class {
    constructor(private cb: (e: { isIntersecting: boolean }[]) => void) {}
    observe() { this.cb([{ isIntersecting: true }]); }
    disconnect() {}
  });
}
const vState = (r: Rig) => r.root.byClass('chat-head')[0]!.byTag('svg')[0]!.getAttribute('data-state');
const vLabel = (r: Rig) => r.root.byClass('chat-head')[0]!.byTag('svg')[0]!.getAttribute('aria-label');
const vMotion = (r: Rig) => r.root.byClass('chat-head')[0]!.byTag('svg')[0]!.getAttribute('data-motion');

describe('the V is live: an idle loop that is not the 5 s rule', () => {
  it('the loop is a nap, a wake and a wave, and ends where it began', () => {
    expect(IDLE_LOOP.map((s) => s.state)).toEqual(['asleep', 'waking', 'done']);
    for (const s of IDLE_LOOP) expect(s.ms).toBeGreaterThan(0);
  });

  it('on screen and idle, the V keeps moving long after 5 s: it wakes, waves and naps again; the words about it stay the machine\'s', async () => {
    onScreen();
    current = await rig();
    const r = current;
    const seen: (string | null)[] = [];
    for (let i = 0; i < 60; i++) { await r.advance(500); seen.push(vState(r)); }
    expect(new Set(seen)).toEqual(new Set(['asleep', 'waking', 'done']));
    expect(seen.slice(40)).toContain('done'); // still moving after 20 s
    expect(vMotion(r)).toBeNull(); // the 5 s rule no longer stops it in the pane
    expect(vLabel(r)).toBe('V, asleep. Press to open the chat.'); // the machine is asleep; the loop is a look, not a state
    expect(r.mascotState()).toBe(vState(r));
  });

  it('a question hands the V back to the machine: it thinks, it does not wave or nap', async () => {
    onScreen();
    current = await rig();
    const r = current;
    await r.advance(5000);
    withTokens(); // the thinking beat reads a motion token; without one a question is answered at once
    await r.type('Who controls Brindle Mill Foods Ltd?');
    await r.enter();
    const states = new Set<string | null>();
    for (let i = 0; i < 12; i++) { await r.advance(50); states.add(vState(r)); }
    expect([...states].every((s) => s === 'waking' || s === 'thinking')).toBe(true);
    expect(states.has('thinking')).toBe(true);
  });

  it('reduced motion: no loop, a still frame, and no timer left running for it', async () => {
    onScreen();
    current = await rig({ reduced: true });
    const r = current;
    const seen = new Set<string | null>();
    for (let i = 0; i < 30; i++) { await r.advance(500); seen.add(vState(r)); }
    expect([...seen]).toEqual(['asleep']);
    expect(vMotion(r)).toBe('off');
  });

  it('off screen (or no observer): nothing loops and nothing is scheduled', async () => {
    current = await rig(); // the fake DOM has no IntersectionObserver
    const r = current;
    const seen = new Set<string | null>();
    for (let i = 0; i < 30; i++) { await r.advance(500); seen.add(vState(r)); }
    expect([...seen]).toEqual(['asleep']);
  });

  it('a hidden panel (open false) does not loop', async () => {
    onScreen();
    current = await rig({ props: { open: false } });
    const r = current;
    const seen = new Set<string | null>();
    for (let i = 0; i < 30; i++) { await r.advance(500); seen.add(vState(r)); }
    expect([...seen]).toEqual(['asleep']);
  });
});

// Round 2 (MASCOT-RED-REPRO-1128): on a cold first visit the V's animation (frames every 16 ms for ever) took the main thread from Relate's
// first draw. With the CPU throttled 8x in Chromium (CDP, same build) the run line never read "Relate returned" within 40 s, while with
// reduced motion, or on main (whose V rests after 5 s), it did in about 10 s: the graph waits at most PLAN_WAIT_MS (300 ms) for Relate's plan, a
// starved page missed it and drew "Picked on this page". So the V holds still while the page starts and for a moment after.
describe('the V holds still while the page starts (cold-start rule)', () => {
  it('starting: no loop, no breath, a still frame, for as long as the page is starting', async () => {
    onScreen();
    current = await rig({ props: { starting: true } });
    const r = current;
    const seen = new Set<string | null>();
    for (let i = 0; i < 60; i++) { await r.advance(500); seen.add(vState(r)); }
    expect([...seen]).toEqual(['asleep']);
    expect(vMotion(r)).toBe('off');
    expect(vLabel(r)).toBe('V, asleep. Press to open the chat.');
  });

  it('when the page has started the V stays still for the hold, then lives: it breathes and wakes, waves and naps again', async () => {
    onScreen();
    current = await rig({ props: { starting: true } });
    const r = current;
    await r.advance(10_000);
    await r.setProps({ starting: false });
    await r.advance(STARTUP_HOLD_MS - 500);
    expect(vMotion(r)).toBe('off');
    expect(vState(r)).toBe('asleep');
    await r.advance(600);
    expect(vMotion(r)).toBeNull();
    const seen = new Set<string | null>();
    for (let i = 0; i < 30; i++) { await r.advance(500); seen.add(vState(r)); }
    expect(seen).toEqual(new Set(['asleep', 'waking', 'done']));
  });

  it('a page that is never starting (every other door) has no hold: the V lives at once', async () => {
    onScreen();
    current = await rig();
    expect(vMotion(current)).toBeNull();
  });

  it('the same in both AI modes (examplesOnly true: Without AI recordings, false: live agent): held while starting, alive after', async () => {
    onScreen();
    for (const examplesOnly of [true, false]) {
      const r = await rig({ props: { starting: true, examplesOnly } });
      current = r;
      await r.advance(6000);
      expect([vMotion(r), vState(r)]).toEqual(['off', 'asleep']);
      await r.setProps({ starting: false });
      await r.advance(STARTUP_HOLD_MS + 200);
      expect(vMotion(r)).toBeNull();
      const seen = new Set<string | null>();
      for (let i = 0; i < 20; i++) { await r.advance(500); seen.add(vState(r)); }
      expect(seen).toEqual(new Set(['asleep', 'waking', 'done']));
      await r.dispose(); current = null;
    }
  });
});
