// The engine without a browser: hover, drag, reveal, hint, reduced motion, visibility and touch, all through fake ports. The layout (where
// the nodes are, and the drag) is the library's (live.ts, force-graph): here a fake layout that tests move by hand, and once the library's
// own engine through the hero's wrapper (heroLayout).
import { beforeEach, describe, expect, it } from 'vitest';
import { dist, libraryLayout, type Layout as LibLayout } from '../forceGraphLayout.testutil';
import { Engine } from './engine';
import { heroForces, heroLayout, type HeroNode } from './forces';
import { buildGraph } from './graph';
import { fakePorts, type FakePorts } from './fakes';
import { CAPSULE, OWNER_GAP } from './layout';

const PAL = { node: '#57546a', link: '#cbc8d4', live: '#7a2fb0', lilac: '#b487d0', base: '#f4f3f7', ink: '#16141b', dark: false, linkWidth: 1.1 };
const W = 1440;
const H = 653;
const SCALE = W / 1366;
const g = buildGraph('wide');

let ports: FakePorts;
let e: Engine;
let clock = 0;
const run = (ms: number, step = 1000 / 120): void => { for (let t = 0; t < ms - 1e-6; t += step) { clock += step; e.frame(clock); } };
const boot = (motion = true, hint = true): void => {
  ports = fakePorts();
  e = new Engine(g, ports, { motion, hint, onDrag: () => { dragged++; } });
  dragged = 0;
  e.setSize(W, H, 1);
  e.setPalette(PAL);
  clock = 1000;
  e.start(clock);
  e.frame(clock);
};
let dragged = 0;
const at = (i: number): [number, number] => [e.scene.px[i]!, e.scene.py[i]!];
beforeEach(() => boot());

describe('the dots', () => {
  it('are made once for the palette and the device pixel ratio, a hub and a leaf, and again only when either changes', () => {
    expect(ports.spriteCalls.length).toBe(2);
    expect(ports.spriteCalls.map((c) => c[1])).toEqual([PAL.node, PAL.node]);
    run(500);
    expect(ports.spriteCalls.length).toBe(2);
    e.setSize(W, H, 2);
    expect(ports.spriteCalls.length).toBe(4);
    expect(ports.spriteCalls.at(-1)![2]).toBe(2);
    e.setPalette({ ...PAL, node: '#b1aebb' });
    expect(ports.spriteCalls.length).toBe(6);
    expect(ports.spriteCalls.at(-1)![1]).toBe('#b1aebb');
    e.setSize(W + 40, H, 2);
    expect(ports.spriteCalls.length).toBe(6);
  });
  it('are stamped on the background, one per node but the owner', () => {
    ports.bgRec.reset();
    e.frame((clock += 8));
    expect(ports.bgRec.calls['drawImage']).toBe(g.n);
  });
});

describe('the baked fades', () => {
  it('are made once for the box and the device pixel ratio (wide with the ramp), again only when either changes, and given to the scene', () => {
    expect(ports.maskCalls.length).toBe(1);
    expect(ports.maskCalls[0]).toEqual([W, H, 1, true]);
    expect(e.scene.mask).not.toBeNull();
    run(500);
    expect(ports.maskCalls.length).toBe(1);
    e.setSize(W, H, 2);
    expect(ports.maskCalls.length).toBe(2);
    expect(ports.maskCalls.at(-1)![2]).toBe(2);
    e.setPalette({ ...PAL, node: '#b1aebb' });
    expect(ports.maskCalls.length).toBe(2);
    e.setSize(W + 40, H, 2);
    expect(ports.maskCalls.length).toBe(3);
  });
  it('the first background frame already multiplies by the mask: no frame is ever drawn unfaded', () => {
    boot();
    ports.bgRec.reset();
    e.frame((clock += 8));
    expect(ports.bgRec.log.filter(([n, a]) => n === 'drawImage' && a[0] === e.scene.mask).length).toBe(1);
  });
});

describe('how often it draws', () => {
  const clears = () => ports.bgRec.calls['clearRect'] ?? 0;
  it('redraws the ambient drift at most 30 times a second however fast frames come (the drift is 3 px a second)', () => {
    run(2700); // past the reveal and the hint (2.6 s of full-rate drawing)
    ports.bgRec.reset();
    run(1000, 1000 / 120);
    expect(clears()).toBeGreaterThanOrEqual(28);
    expect(clears()).toBeLessThanOrEqual(32);
  });
  it('still asks for every frame, and keeps the clock: a skipped frame costs a comparison, not a draw', () => {
    run(2500);
    const a = at(40)[0];
    for (let i = 0; i < 3; i++) expect(e.frame((clock += 1000 / 120))).toBe(true);
    run(1000);
    expect(Math.abs(at(40)[0] - a)).toBeGreaterThan(0);
  });
  it('draws every frame while a node is held, while the layout moves the nodes after it, and while the dim moves: interaction runs at display rate', () => {
    run(2500);
    const [x, y] = at(50);
    e.grabbed(50);
    ports.bgRec.reset();
    for (let i = 0; i < 60; i++) { ports.lay.move(50, x + i, y); e.frame((clock += 1000 / 120)); }
    expect(clears()).toBe(60);
    e.released();
    ports.bgRec.reset();
    // the layout glides on after the release: every frame is drawn while any node moves
    for (let i = 0; i < 30; i++) { ports.lay.move(50, x + 60 - i, y); e.frame((clock += 1000 / 120)); }
    expect(clears()).toBe(30);
    // and once it is still, back to the ambient rate
    run(1000);
    ports.bgRec.reset();
    run(1000, 1000 / 120);
    expect(clears()).toBeLessThanOrEqual(32);
  });
  it('draws the first two and a half seconds at full rate, so the one light and the hint are smooth', () => {
    boot();
    ports.bgRec.reset();
    run(1500, 1000 / 120);
    expect(clears()).toBeGreaterThanOrEqual(175);
  });
  it('a pointer move that changes nothing visible does not force a draw', () => {
    run(2700);
    ports.bgRec.reset();
    e.pointerMove(3, 3, 'mouse');
    run(1000, 1000 / 120);
    expect(clears()).toBeLessThanOrEqual(32);
  });
});

describe('where things are drawn', () => {
  it('puts every node on its home spot scaled to the stage, within the ambient drift of about 3 px', () => {
    for (let i = 0; i < g.n; i += 7) {
      const [x, y] = at(i);
      expect(Math.abs(x - g.x[i]! * SCALE)).toBeLessThan(3.5);
      expect(Math.abs(y - g.y[i]! * SCALE)).toBeLessThan(3.5);
    }
  });
  it('drifts slowly while motion is on and keeps asking for the next frame', () => {
    const [x0] = at(40);
    run(1500);
    const [x1] = at(40);
    expect(Math.abs(x1 - x0)).toBeGreaterThan(0.001);
    expect(e.frame(clock + 8)).toBe(true);
  });
  it('RV20: in a field taller than the box ratio (1440 by 824) the picture covers it, centred: scaled to the height, the far sides cropped', () => {
    e.setSize(1440, 824, 1);
    e.frame(clock + 16);
    const k = 824 / 620;
    const offX = (1440 - 1366 * k) / 2;
    for (let i = 0; i < g.n; i += 7) {
      const [x, y] = at(i);
      expect(Math.abs(x - (g.x[i]! * k + offX))).toBeLessThan(3.5);
      expect(Math.abs(y - g.y[i]! * k)).toBeLessThan(3.5);
    }
  });
  it('sizes the canvases once, with the device pixel ratio', () => {
    e.setSize(W, H, 2);
    expect(ports.sizes.at(-1)).toEqual([W, H, 2]);
  });
});

describe('hover', () => {
  it('shows a grab cursor over a node, dims everything but the node and its neighbours to 35 percent in about 150 ms, and names it', () => {
    const id = g.hub.findIndex((_, i) => g.kind[i] === 'hub' && !g.chain.includes(i));
    const [x, y] = at(id);
    e.pointerMove(x + 1, y, 'mouse');
    expect(ports.cursors.at(-1)).toBe('grab');
    run(40);
    expect(e.scene.dim).toBeGreaterThan(0.35);
    run(200);
    expect(e.scene.dim).toBeLessThan(0.38);
    expect(e.scene.lit[id]).toBe(1);
    for (const nb of g.adj[id]!) expect(e.scene.lit[nb]).toBe(1);
    expect(ports.hover.opacity).toBe(1);
    expect(ports.hover.text).toBe(g.name[id]);
    expect(ports.hover.x).toBeGreaterThan(x);
  });
  it('puts the name on the left of a node too close to the right edge for it to fit, so it is never cut off', () => {
    const id = [...Array(g.n).keys()].filter((i) => g.kind[i] === 'hub' && !g.chain.includes(i)).sort((a, b) => g.x[b]! - g.x[a]!)[0]!;
    const [x, y] = at(id);
    e.pointerMove(x, y, 'mouse');
    run(50);
    expect(ports.hover.left).toBe(true);
    expect(ports.hover.x).toBeLessThan(x);
    const [lx, ly] = at(g.kind.findIndex((k, i) => k === 'hub' && !g.chain.includes(i) && g.x[i]! * SCALE < 600));
    e.pointerMove(lx, ly, 'mouse');
    run(50);
    expect(ports.hover.left).toBe(false);
  });
  it('dims the chain tags too, unless the hovered node is on the chain', () => {
    const id = g.kind.findIndex((k, i) => k === 'hub' && !g.chain.includes(i) && !g.adj[i]!.some((n) => g.chain.includes(n)));
    const [x, y] = at(id);
    e.pointerMove(x, y, 'mouse');
    run(300);
    expect(ports.chain.every((t) => t.dimmed)).toBe(true);
    expect(ports.owner.dimmed).toBe(true);
    const [bx, by] = at(g.chain[1]!);
    e.pointerMove(bx, by, 'mouse');
    run(100);
    expect(ports.chain[1]!.dimmed).toBe(false);
    expect(ports.chain[0]!.dimmed).toBe(false); // its neighbours stay full strength
    expect(ports.hover.opacity).toBe(0); // a chain node already has its own tag
  });
  it('lets go when the pointer leaves, with the cursor back to normal', () => {
    const [x, y] = at(20);
    e.pointerMove(x, y, 'mouse');
    e.pointerLeave();
    expect(ports.cursors.at(-1)).toBe('');
    run(400);
    expect(e.scene.dim).toBe(1);
  });
  it('is not a thing on touch: a touch move over a node hovers nothing', () => {
    const [x, y] = at(20);
    e.pointerMove(x, y, 'touch');
    expect(e.scene.hovered).toBe(-1);
  });
});

describe('drawn where the layout has the nodes (the library owns the drag)', () => {
  it('seeds the layout with the composed picture at rest, and a touch reach of 8 px from each node\'s edge', () => {
    expect(ports.lay.seeds).toBe(1);
    for (let i = 0; i < g.n; i += 7) {
      expect(ports.lay.px[i]).toBeCloseTo(g.x[i]! * SCALE, 0);
      expect(ports.lay.py[i]).toBeCloseTo(g.y[i]! * SCALE, 0);
    }
    const c = g.chain[2]!;
    expect(ports.lay.reach[c]).toBeCloseTo(6.5 + 8, 3);
  });
  it('seeds it again when the stage changes size, so the picture is composed for the new box', () => {
    e.setSize(1000, 454, 1);
    expect(ports.lay.seeds).toBe(2);
    expect(ports.lay.px[40]).toBeCloseTo(g.x[40]! * (1000 / 1366), 0);
  });
  it('a node the layout moves is drawn there, and a chain node takes its tag with it', () => {
    const id = g.chain[1]!;
    const [x, y] = at(id);
    const tag = ports.chain[1]!;
    const before = [tag.x, tag.y];
    e.grabbed(id);
    ports.lay.move(id, x - 80, y + 40);
    run(50);
    expect(at(id)[0]).toBeCloseTo(x - 80, 0);
    expect(at(id)[1]).toBeCloseTo(y + 40, 0);
    expect(tag.x - before[0]!).toBeCloseTo(-80, 0);
    expect(tag.y - before[1]!).toBeCloseTo(40, 0);
  });
  it('while a node is dragged it stays lit with its neighbours under a grabbing cursor, whatever the pointer passes over', () => {
    const id = g.kind.findIndex((k, i) => k === 'hub' && !g.chain.includes(i));
    e.grabbed(id);
    expect(ports.cursors.at(-1)).toBe('grabbing');
    const other = g.kind.findIndex((k, i) => k === 'hub' && i !== id && !g.adj[id]!.includes(i));
    e.pointerMove(...at(other), 'mouse');
    e.pointerLeave();
    run(300);
    expect(e.scene.hovered).toBe(id);
    expect(e.scene.dim).toBeLessThan(0.4);
    for (const nb of g.adj[id]!) expect(e.scene.lit[nb]).toBe(1);
  });
  it('on release the dim lifts at once (under 80 ms) and the cursor is back to normal', () => {
    e.grabbed(g.chain[0]!);
    run(400);
    e.released();
    expect(ports.cursors.at(-1)).toBe('');
    run(80);
    expect(e.scene.dim).toBeGreaterThan(0.9);
  });
  it('a press on empty graph reaches no node, so the page can scroll', () => {
    expect(e.hit(3, 3, 'touch')).toBe(false);
  });
  it('through the hero\'s wrapper on the library\'s own engine: a dragged hub is drawn under the pointer and its neighbours are drawn following it', () => {
    let L: LibLayout<HeroNode> | null = null;
    const p = fakePorts();
    const layout = heroLayout(g, (d) => { L = libraryLayout(d.nodes, d.links, heroForces); });
    const en = new Engine(g, { ...p, layout }, { motion: false, hint: false });
    en.setSize(W, H, 1); en.setPalette(PAL); en.start(0); en.frame(0);
    const hub = [...Array(g.n).keys()].filter((i) => g.kind[i] === 'hub').sort((a, b) => g.adj[b]!.length - g.adj[a]!.length)[0]!;
    const n = layout.data()!.nodes[hub]!;
    const [x0, y0] = [en.scene.px[hub]!, en.scene.py[hub]!];
    const nb0 = g.adj[hub]!.map((o) => [en.scene.px[o]!, en.scene.py[o]!] as const);
    let t = 0;
    L!.grab(n);
    en.grabbed(hub);
    for (let s = 1; s <= 30; s++) { L!.dragTo(n, n.x + 200 / 30, n.y); L!.frame(); en.frame((t += 16)); }
    expect(en.scene.px[hub]! - x0).toBeCloseTo(200, 0);
    expect(en.scene.py[hub]!).toBeCloseTo(y0, 0);
    for (let s = 0; s < 30; s++) { L!.frame(); en.frame((t += 16)); }
    const follow = g.adj[hub]!.map((o, k) => dist(en.scene.px[o]!, en.scene.py[o]!, nb0[k]![0], nb0[k]![1]));
    follow.sort((a, b) => a - b);
    expect(follow[follow.length >> 1]!).toBeGreaterThan(100);
    L!.release(n);
    en.released();
    L!.frame();
    expect(en.frame((t += 16))).toBe(true); // the layout glides on after the release: frames go on
  });
});

describe('the load reveal and the hint', () => {
  it('starts with the chain dark, lights it with one light from Company A up to Person A, node by node, and fades the hint in after Person A', () => {
    boot();
    expect(ports.chain.map((t) => t.opacity)).toEqual([0, 0, 0, 0]);
    expect(ports.owner.opacity).toBe(0);
    run(100);
    expect(ports.chain[0]!.opacity).toBeGreaterThan(0);
    expect(ports.owner.opacity).toBe(0);
    expect([ports.chain[1]!.opacity, ports.chain[2]!.opacity, ports.chain[3]!.opacity]).toEqual([0, 0, 0]);
    run(700);
    expect(ports.chain[1]!.opacity).toBeGreaterThan(0);
    expect(ports.chain[2]!.opacity).toBe(0);
    expect(ports.chain[3]!.opacity).toBe(0);
    expect(ports.owner.opacity).toBe(0);
    run(800);
    expect(ports.chain[3]!.opacity).toBeGreaterThan(0);
    expect(ports.owner.opacity).toBe(0);
    expect(ports.hint.opacity).toBe(0);
    run(1500);
    expect(ports.chain.map((t) => t.opacity)).toEqual([1, 1, 1, 1]);
    expect(ports.owner.opacity).toBe(1);
    expect(ports.hint.opacity).toBe(1);
  });
  it('after a stall of a second or so (a slow first paint), the chain is lit on the wall clock, 2.1 s after the first frame, not 0.5 s late per stall', () => {
    boot();
    run(100);
    clock += 1200; // the page froze for 1.2 s
    e.frame(clock);
    run(1000);
    expect(ports.owner.opacity).toBe(1);
    expect(ports.chain.map((t) => t.opacity)).toEqual([1, 1, 1, 1]);
  });
  it('puts the owner tag left of the capsule, centred on it, and the hint under Company A tag', () => {
    run(2200);
    const [ox, oy] = at(g.chain[4]!);
    expect(ports.owner.x).toBeCloseTo(ox - CAPSULE.w / 2 - OWNER_GAP, 0);
    expect(ports.owner.y).toBeCloseTo(oy, 0);
    expect(ports.hint.x).toBeCloseTo(ports.chain[0]!.x, 0);
    expect(ports.hint.y).toBeGreaterThan(ports.chain[0]!.y + 38);
  });
  it('the hint is gone for good after the first drag (and the page is told once)', () => {
    run(2200);
    e.grabbed(50);
    e.grabbed(50); // every drag move tells the engine again
    run(600);
    expect(ports.hint.opacity).toBe(0);
    e.released();
    e.grabbed(50);
    e.released();
    run(2000);
    expect(ports.hint.opacity).toBe(0);
    expect(dragged).toBe(1);
  });
  it('is never shown when the page does not want it (phone, reduced motion)', () => {
    boot(true, false);
    run(3000);
    expect(ports.hint.opacity).toBe(0);
  });
});

describe('reduced motion', () => {
  beforeEach(() => boot(false, false));
  it('draws the chain fully lit on the first frame, with no hint and no drift', () => {
    expect(ports.chain.map((t) => t.opacity)).toEqual([1, 1, 1, 1]);
    expect(ports.hint.opacity).toBe(0);
    const a = at(40);
    run(2000);
    expect(at(40)).toEqual(a);
    expect(Math.abs(a[0] - g.x[40]! * SCALE)).toBeLessThan(1e-3);
  });
  it('asks for no further frame at rest: the field is drawn once, and again only when something happens', () => {
    expect(e.frame(clock + 16)).toBe(false);
  });
  it('still drags, dims at once, and asks for frames only while something moves', () => {
    const id = g.chain[1]!;
    const [x, y] = at(id);
    const wakes = ports.frames.length;
    e.grabbed(id);
    expect(ports.frames.length).toBeGreaterThan(wakes);
    ports.lay.move(id, x + 70, y + 20);
    e.frame((clock += 16));
    expect(at(id)[0]).toBeCloseTo(x + 70, 0);
    expect(e.scene.dim).toBeCloseTo(0.35, 2);
    e.released();
    e.frame((clock += 16));
    expect(e.scene.dim).toBe(1);
    expect(e.frame((clock += 16))).toBe(false);
  });
});

describe('motion preference changing while the page is open', () => {
  it('turning motion back on keeps the chain lit instead of playing the reveal again, and starts the drift', () => {
    boot(false, false);
    e.setMotion(true);
    run(50);
    expect(ports.chain.map((t) => t.opacity)).toEqual([1, 1, 1, 1]);
    expect(e.frame(clock + 8)).toBe(true);
  });
  it('turning motion off puts the dim and the chain at rest at once', () => {
    const [x, y] = at(g.chain[1]!);
    e.pointerMove(x, y, 'mouse');
    e.setMotion(false);
    e.frame((clock += 16));
    expect(e.scene.dim).toBeCloseTo(0.35, 2);
    expect(ports.chain.map((t) => t.opacity)).toEqual([1, 1, 1, 1]);
  });
});

describe('visibility and size', () => {
  it('draws nothing and asks for nothing while the hero is out of view or the tab is hidden', () => {
    e.setVisible(false);
    const calls = ports.bgRec.total();
    expect(e.frame(clock + 16)).toBe(false);
    expect(ports.bgRec.total()).toBe(calls);
    e.setVisible(true);
    expect(ports.frames.length).toBeGreaterThan(0);
    expect(e.frame(clock + 32)).toBe(true);
  });
  it('does not lurch after a long hidden spell: the first frame back moves time by one frame at most', () => {
    e.setVisible(false);
    e.setVisible(true);
    e.frame(clock + 60000);
    const a = at(5);
    e.frame(clock + 60016);
    expect(Math.abs(at(5)[0] - a[0])).toBeLessThan(0.2);
  });
  it('rescales the picture when the stage changes width', () => {
    e.setSize(1000, 454, 1);
    e.frame(clock + 16);
    expect(Math.abs(at(40)[0] - g.x[40]! * (1000 / 1366))).toBeLessThan(3.5);
  });
});

describe('touch', () => {
  it('reaches a node a little further for a thumb (8 px from its edge) than for a mouse (5 px)', () => {
    const id = g.chain[2]!;
    const [x, y] = at(id);
    expect(e.hit(x + 13, y, 'touch')).toBe(true);
    expect(e.hit(x + 13, y, 'mouse')).toBe(false);
  });
  it('leaves most of the phone graph to the page: a swipe that starts at a random spot of the graph is caught by a node less than half the time', () => {
    const t = buildGraph('tall');
    const pp = fakePorts();
    const en = new Engine(t, pp, { motion: false, hint: false });
    en.setSize(390, 487.5, 1);
    en.frame(0);
    let caught = 0;
    let tried = 0;
    for (let x = 5; x < 390; x += 5) for (let y = 5; y < 487; y += 5) { tried++; if (en.hit(x, y, 'touch')) caught++; }
    expect(caught / tried).toBeLessThan(0.5);
  });
});

describe('cost of a steady frame', () => {
  it('writes to at most a handful of tags per frame and nothing else in the document', () => {
    run(2500);
    for (const t of ports.tagList) t.writes = 0;
    run(1000 / 120);
    const writes = ports.tagList.reduce((a, t) => a + t.writes, 0);
    expect(writes).toBeLessThanOrEqual(6);
  });
});

describe('no sway (HERO-FINAL)', () => {
  it('no sway: with motion on, the five chain nodes stand still on their home spots while the rest of the field drifts', () => {
    boot();
    let chainMove = 0;
    let fieldMove = 0;
    const bgId = g.kind.findIndex((k, i) => k === 'hub' && !g.chain.includes(i));
    const home = g.chain.map((id) => at(id));
    const bgHome = at(bgId);
    for (let k = 0; k < 40; k++) {
      run(250);
      g.chain.forEach((id, j) => { chainMove = Math.max(chainMove, Math.abs(at(id)[0] - home[j]![0]), Math.abs(at(id)[1] - home[j]![1])); });
      fieldMove = Math.max(fieldMove, Math.abs(at(bgId)[0] - bgHome[0]));
    }
    expect(chainMove).toBeLessThan(1e-3);
    expect(fieldMove).toBeGreaterThan(0.3);
  });
});

describe('the rings never breathe and have no halo (HERO-RIGID)', () => {
  it('the scene keeps no breath and no halo bitmaps, and the engine asks its ports for none', () => {
    run(3000);
    expect('breath' in e.scene).toBe(false);
    expect('glows' in e.scene).toBe(false);
    expect('glow' in ports).toBe(false);
  });
});
