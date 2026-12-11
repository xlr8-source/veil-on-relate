// What each node and edge looks like, as plain attributes the renderer hands to sigma. Pure: a node's look depends only on its
// kind, size, mark (normal, dim, lit), whether the pointer is near it, and the theme.
import type { EdgeChip, NodeChip } from '../contracts/ui';
import type { EdgeVis, NodeVis } from './graphState';
import { KIND_LOOK, kindFromLabel, type NodeKind } from './kinds';
import type { GraphTheme } from './theme';

/** What a node's size goes by: its label (the three kinds of kinds.ts decide its shape and colour, not its size, so the layout never moves). */
export type Kind = 'company' | 'entity' | 'person';
export const kindOf = (label: NodeChip['label']): Kind => (label === 'Company' ? 'company' : label === 'Entity' ? 'entity' : 'person');

/** Disc radius in px: bigger for hubs, a little smaller for persons. */
export function nodeRadius(kind: Kind, degree: number): number {
  const base = kind === 'person' ? 4 : kind === 'entity' ? 5 : 5.5;
  return Math.round((base + Math.min(6.5, Math.sqrt(degree) * 1.1)) * 10) / 10;
}

/**
 * Owner ruling A (ask #369): Person a solid disc (0), Company a ring with an empty centre (1), Holding a ring with a solid centre dot (2). Every
 * node is one solid disc for picking, so a click in the middle of a ring still hits it; only the fill layer draws the opening.
 */
export const RING_MODE: Record<NodeKind, number> = { person: KIND_LOOK.person.ring, company: KIND_LOOK.company.ring, holding: KIND_LOOK.holding.ring };

/** The colour of a kind in a theme. */
export const kindColour = (theme: GraphTheme, kind: NodeKind): string => (kind === 'person' ? theme.node : kind === 'company' ? theme.nodeCompany : theme.nodeHolding);

export interface HoverState { node: string | null; near: ReadonlySet<string>; nearEdges: ReadonlySet<string> }
export const NO_HOVER: HoverState = { node: null, near: new Set(), nearEdges: new Set() };

/**
 * What a hover does to the rest of the picture. 'strong': everything but the hovered node and its neighbours dims (Focus, small views).
 * 'none': nothing else changes; only the hovered node and its neighbourhood are rewritten (every big view). A big view's soft fade of every
 * other node (EXPLORE-1K-LABELS item 2a) is gone: each hover rewrote the 1,000 nodes and every enter and leave of the pointer flickered them,
 * most visibly Zorvex's 120-node ring (owner #874 flaw A, GRAPH-CLICK-OPUS-1129).
 */
export type HoverDim = 'strong' | 'none';
/** A view of this many nodes or more, outside Focus, is a big view: its hover touches only the hovered neighbourhood. */
export const BIG_VIEW = 150;
/** The hovered node's incident links use a wider stroke and the hover accent. */
export const HOVER_LINK_WIDTH = 3.8;

/** The hover regime of a view of `nodeCount` nodes: strong in Focus and under BIG_VIEW, none above. */
export function hoverDimFor(nodeCount: number, focus: boolean): HoverDim {
  return focus || nodeCount < BIG_VIEW ? 'strong' : 'none';
}

/** The ring around the asked company and other answer nodes: stroke width and gap in pixels. */
export const ASKED_RING = { width: 2, pad: 3 } as const;
/** The knockout under an edge label: px of stage colour round the text, so the text never sits on the line. */
export const LABEL_KNOCKOUT_PAD = 3;

export interface NodeAttrs {
  size: number; color: string; opacity: number; ring: number; label: string; labelVisibility: 'auto' | 'visible' | 'hidden';
  labelColor: string; zIndex: number; halo: 'visible' | 'hidden'; haloPad: number;
  /** Colour and width of the asked ring (the backdrop's border); width 0 draws none. */
  haloBorder: string; haloBorderWidth: number;
  /** The colour inside a ring (the empty centre, and the gap round a holding's dot): the stage's own, so a link's end never shows there. */
  hole: string;
}
export interface EdgeAttrs {
  size: number; color: string; label: string; labelVisibility: 'auto' | 'visible' | 'hidden'; labelColor: string;
  zIndex: number; depth: 'edges' | 'topEdges';
  /** The stage colour painted under the label text, and its padding in px: the label is knocked out of the line it sits on. */
  labelBackground: string; labelPadding: number;
}

export function nodeAttrs(
  chip: Pick<NodeChip, 'text' | 'label'>, degree: number, vis: NodeVis, hover: HoverState, id: string, theme: GraphTheme,
  opts: {
    /** What a hover does to the other nodes; default 'strong'. */ hoverDim?: HoverDim;
    /** This node is the company the question was about. */ asked?: boolean;
    /** Its kind (kinds.ts, from the links of the whole data); without one, the kind its label allows (person or company). */ kind?: NodeKind;
  },
): NodeAttrs {
  const kind = kindOf(chip.label);
  const look = opts.kind ?? kindFromLabel(chip.label);
  const lit = vis.mark === 'lit' || vis.glow !== null;
  const hovered = hover.node === id;
  const near = hover.node !== null && hover.near.has(id);
  const hoverDim = opts.hoverDim ?? 'strong';
  const away = hover.node !== null && !hovered && !near;
  const dimBySync = vis.mark === 'dim';
  const asked = opts.asked === true;
  // the asked company is never dimmed (by the answer or by hover) but it is not lit: its colour stays the plain node colour
  const dim = !lit && !asked && (dimBySync || (hoverDim === 'strong' && away));
  const r = nodeRadius(kind, degree);
  return {
    // a lit node is shown by its halo ring, not by size; a hovered one grows half a pixel (ORBIT RULING 28 Nov item 1: the gap was 1.5 px)
    size: hovered ? r + 0.5 : r,
    // Lit colour keeps the node's kind; the purple halo alone identifies answer membership.
    color: dim ? theme.nodeDim : kindColour(theme, look),
    opacity: dim ? 0.38 : 1,
    ring: RING_MODE[look],
    label: chip.text,
    // owner ruling A item 1: no node text at rest. Only the node the pointer is on shows its name at any zoom; every other node ('auto') is
    // named once the camera is past the zoom threshold, and then every one in view is (the renderer places them). OWNER-981: lighting a node (an
    // answer, Show on graph, the ringed company) never forces its name: 135 lit companies drew 135 names in one pile.
    labelVisibility: hovered ? 'visible' : 'auto',
    labelColor: dim ? theme.muted : theme.text,
    zIndex: lit ? 3 : hovered ? 4 : asked ? 3 : near ? 2 : 1,
    halo: lit || asked ? 'visible' : 'hidden',
    haloPad: ASKED_RING.pad,
    haloBorder: theme.chain,
    haloBorderWidth: lit || asked ? ASKED_RING.width : 0,
    hole: theme.well,
  };
}

export function edgeAttrs(edge: Pick<EdgeChip, 'text'>, vis: EdgeVis, hover: HoverState, id: string, theme: GraphTheme, hoverDim: HoverDim = 'strong', bands = true): EdgeAttrs {
  const lit = vis.mark === 'lit';
  const band = lit && bands && !!edge.text; // `bands` false: a lit link with no band text (the first view's marks, FX0d)
  const nearHover = hover.nearEdges.has(id);
  const away = hover.node !== null && !nearHover;
  const dim = !lit && (vis.mark === 'dim' || (hoverDim === 'strong' && away));
  return {
    size: lit ? 3 : nearHover ? HOVER_LINK_WIDTH : dim ? theme.linkWidth * 0.9 : theme.linkWidth,
    color: lit ? theme.chain : nearHover ? theme.linkHover : dim ? theme.linkDim : theme.link,
    label: band ? edge.text! : '',
    labelVisibility: band ? 'visible' : 'hidden',
    labelColor: theme.liveText,
    zIndex: lit ? 3 : nearHover ? 2 : 1,
    depth: lit || nearHover ? 'topEdges' : 'edges',
    labelBackground: theme.well,
    labelPadding: LABEL_KNOCKOUT_PAD,
  };
}
