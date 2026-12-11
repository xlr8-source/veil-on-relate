// The still of the hero as SVG strings built from the same graph the canvas draws. It paints first, stands in where the canvas does not
// run (forced colours, the page's hero=off switch), and carries the chain with its tags as real text there. The background is a few paths
// (one for the edges, one for the dashed edges, one for all the nodes); colours and fades come from home-hero.css, so the string has none.
import { CAPSULE, CHAIN_TAG_AT, OWNER_GAP, TAG_H, TAG_PAD_X, tagWidth } from './layout';
import type { Graph } from './graph';
import { HUB_R, LEAF_R, circle, r1 } from './look';
import { RING_R } from './paint';
import { CHAIN_NAMES, CHAIN_ROLES, OWNER, OWNER_TAG } from './strings';

const BOX = { wide: [1366, 620], tall: [360, 450] } as const;

const open = (g: Graph, cls: string): string => {
  const [w, h] = BOX[g.variant];
  return `<svg class="hh-svg hh-svg-${g.variant} ${cls}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">`;
};

export function stillBackground(g: Graph): string {
  let solid = '';
  let dashed = '';
  for (const e of g.edges) {
    if (e.chain) continue;
    const seg = `M${r1(g.x[e.a]!)} ${r1(g.y[e.a]!)}L${r1(g.x[e.b]!)} ${r1(g.y[e.b]!)}`;
    if (e.dashed) dashed += seg; else solid += seg;
  }
  let nodes = '';
  for (let i = 0; i < g.n; i++) {
    if (g.kind[i] === 'owner') continue;
    nodes += circle(g.x[i]!, g.y[i]!, g.kind[i] === 'hub' ? HUB_R : LEAF_R);
  }
  return `${open(g, 'hh-still-bg hh-masked')}<path class="hh-s-edge" d="${solid}"/><path class="hh-s-edge hh-s-dash" d="${dashed}"/><path class="hh-s-node" d="${nodes}"/></svg>`;
}

function tag(x: number, y: number, name: string, role: string): string {
  const w = tagWidth(Math.max(name.length, role.length));
  const tx = x + TAG_PAD_X;
  return `<g class="hh-s-tag"><rect x="${r1(x)}" y="${r1(y)}" width="${w}" height="${TAG_H}" rx="4"/><text x="${r1(tx)}" y="${r1(y + 15)}"><tspan class="hh-s-name">${name}</tspan></text><text x="${r1(tx)}" y="${r1(y + 31)}">${role}</text></g>`;
}

export function stillChain(g: Graph): string {
  const c = g.chain;
  const pos = (k: number): [number, number] => [g.x[c[k]!]!, g.y[c[k]!]!];
  const [ax, ay] = pos(0);
  const [bx, by] = pos(1);
  const grad = `<defs><linearGradient id="hh-lilac-${g.variant}" gradientUnits="userSpaceOnUse" x1="${r1(ax)}" y1="${r1(ay)}" x2="${r1(bx)}" y2="${r1(by)}"><stop offset="0" class="hh-s-lilac"/><stop offset="1" class="hh-s-live"/></linearGradient></defs>`;
  const last = c.length - 1; // the owner
  let edges = '';
  for (let k = 0; k < last; k++) {
    const [x0, y0] = pos(k);
    const [x1, y1] = pos(k + 1);
    edges += `<line class="hh-s-chain-edge${k === 0 ? ' hh-s-first' : ''}" x1="${r1(x0)}" y1="${r1(y0)}" x2="${r1(x1)}" y2="${r1(y1)}"${k === 0 ? ` stroke="url(#hh-lilac-${g.variant})"` : ''}/>`;
  }
  let rings = '';
  for (let k = 0; k < last; k++) {
    const [x, y] = pos(k);
    rings += `<circle class="hh-s-ring${k === 0 ? ' hh-s-ring-first' : ''}" cx="${r1(x)}" cy="${r1(y)}" r="${RING_R - 1}"/>`;
    if (k === 0) rings += `<circle class="hh-s-dot" cx="${r1(x)}" cy="${r1(y)}" r="1.8"/>`;
  }
  const [ox, oy] = pos(last);
  const capsule = `<rect class="hh-s-capsule" x="${r1(ox - CAPSULE.w / 2)}" y="${r1(oy - CAPSULE.h / 2)}" width="${CAPSULE.w}" height="${CAPSULE.h}" rx="${CAPSULE.h / 2}"/>`
    + `<rect class="hh-s-lock" x="${r1(ox - 3.5)}" y="${r1(oy - 0.5)}" width="7" height="5"/><path class="hh-s-shackle" d="M${r1(ox - 2.2)} ${r1(oy - 0.8)}a2.2 2.2 0 0 1 4.4 0"/>`;
  let tags = '';
  CHAIN_TAG_AT[g.variant].forEach(([dx, dy], k) => {
    const [x, y] = pos(k);
    tags += tag(x + dx!, y + dy!, CHAIN_NAMES[k]!, CHAIN_ROLES[k]!);
  });
  const ow = tagWidth(OWNER_TAG.length + 3);
  const ox0 = ox - CAPSULE.w / 2 - OWNER_GAP - ow;
  const oy0 = oy - 13;
  tags += `<g class="hh-s-tag hh-s-owner"><rect x="${r1(ox0)}" y="${r1(oy0)}" width="${ow}" height="26" rx="4"/><text x="${r1(ox0 + TAG_PAD_X)}" y="${r1(oy0 + 17)}"><tspan class="hh-s-name">${OWNER}</tspan></text><path class="hh-s-chev" d="M${r1(ox0 + ow - 14)} ${r1(oy0 + 11)}l3 3 3-3"/></g>`;
  return `${open(g, 'hh-still-chain')}${grad}${edges}${rings}${capsule}${tags}</svg>`;
}
