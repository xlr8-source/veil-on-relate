// The card over a node: a small popover while the pointer is on it (name and kind, one line), and a pinned card after a click with that
// node's information. Fictional persons rule: a person shows the first name and initial, nationality and residence (`nodeLine`), nothing else:
// no birth, title, middle name or officer id can reach the card, because only the chip's `text` and `sub` are read.
import { useEffect, useRef, useState } from 'preact/hooks';
import uiText from '../../../contracts/ui_text.json';
import type { NodeChip } from '../contracts/ui';
import { kindName, type KindName } from './kindName';
import { kindFromLabel, type NodeKind } from './kinds';
import { nodeLine } from '../pages/explore/personLine';
import { msText } from './runLine';
import { G } from './strings';
import type { CardRead, ViewSource } from './types';
import './graph.css';

/** Keep a Relate read with its source and node so a late answer cannot land on another card. */
export function useCardRead(source: ViewSource | null, pinned: string | null): CardRead | null {
  const [got, setGot] = useState<{ source: ViewSource; node: string; read: CardRead } | null>(null);
  useEffect(() => {
    if (!source?.card || pinned === null) return;
    let live = true;
    source.card(pinned).then((read) => { if (live && read) setGot({ source, node: pinned, read }); }, () => {});
    return () => { live = false; };
  }, [source, pinned]);
  return got && got.source === source && got.node === pinned ? got.read : null;
}

export interface CardLines { kind: string; title: string; rows: { key: string; value: string }[] }

/**
 * What a pinned card says. `controllers` is the count of controlling links the data holds for a company, or null when it holds none. `kind` is the
 * node's kind from the links of the data (kinds.ts); without it, the kind its label allows (a person, or a company). `name` is the kind in words
 * (kindName.ts, the one name every surface uses); without it, the name `kind` and the label allow.
 */
export function cardLines(node: Pick<NodeChip, 'label' | 'text' | 'sub'>, controllers: number | null, kind: NodeKind = kindFromLabel(node.label), name: KindName = kindName(node, { holds: kind === 'holding' })): CardLines {
  const word = name.text;
  if (node.label === 'Company') {
    const rows: CardLines['rows'] = [];
    const number = typeof node.sub === 'string' ? node.sub.trim() : '';
    if (number !== '') rows.push({ key: G.numberLabel, value: number });
    if (controllers !== null && controllers > 0) rows.push({ key: G.controllersLabel, value: String(controllers) });
    return { kind: word, title: node.text, rows };
  }
  // an entity's sub line ("Entity, Jersey") is already the head of its kind line, so the title is the name alone
  if (node.label === 'Entity') return { kind: word, title: node.text, rows: [] };
  return { kind: word, title: nodeLine(node), rows: [] };
}

export interface Size { w: number; h: number }
export interface Point { x: number; y: number }
export const CARD_GAP = 18;
export const CARD_PAD = 8;

/** Clear room kept round the node's own disc, px: the card never sits on the node it is about. */
export const NODE_CLEAR = 14;

/**
 * Where the card's top-left goes, inside the stage on every side and off the node: beside it (right, then left), and when neither side has
 * room for the whole card (a phone), above or below it. Each try is clamped into the stage; the first that leaves the node uncovered wins.
 * With no anchor (the list view, a node not drawn yet) it docks at the top left corner.
 */
export function placeCard(anchor: Point | null, stage: Size, card: Size, gap = CARD_GAP, pad = CARD_PAD): Point {
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(v, Math.max(lo, hi)));
  if (!anchor) return { x: pad, y: pad };
  const inX = (x: number) => clamp(x, pad, stage.w - card.w - pad);
  const inY = (y: number) => clamp(y, pad, stage.h - card.h - pad);
  const tries: Point[] = [
    { x: inX(anchor.x + gap), y: inY(anchor.y - card.h / 2) },
    { x: inX(anchor.x - gap - card.w), y: inY(anchor.y - card.h / 2) },
    { x: inX(anchor.x - card.w / 2), y: inY(anchor.y + gap) },
    { x: inX(anchor.x - card.w / 2), y: inY(anchor.y - gap - card.h) },
  ];
  const covers = (p: Point) => anchor.x > p.x - NODE_CLEAR && anchor.x < p.x + card.w + NODE_CLEAR && anchor.y > p.y - NODE_CLEAR && anchor.y < p.y + card.h + NODE_CLEAR;
  return tries.find((p) => !covers(p)) ?? tries[0]!;
}

/** What the card needs of the stage element: where it sits in the panel and how big it is. */
export interface StageBox { offsetLeft: number; offsetTop: number; clientWidth: number; clientHeight: number }

/**
 * The card's top-left in the panel's own coordinates (the card is positioned in the panel), kept inside the STAGE, not the whole panel: on a
 * phone the panel is the stage plus the control rows, and a card clamped to the panel could end on top of the controls. The anchor is in
 * stage coordinates; the stage's offset is added back at the end.
 */
export function placeInStage(anchor: Point | null, stage: StageBox, card: Size): Point {
  const at = placeCard(anchor, { w: stage.clientWidth, h: stage.clientHeight }, card);
  return { x: at.x + stage.offsetLeft, y: at.y + stage.offsetTop };
}

/**
 * The stage element the card is kept inside: the `.graph-stage` that is a direct child of the card's parent (the panel). The card is a
 * sibling of the stage, so its own parent is the panel, which on a phone also holds the control rows. No fallback to the panel: a card
 * that cannot find its stage is not placed.
 */
export function stageBoxOf(card: HTMLElement | null): HTMLElement | null {
  return card?.parentElement?.querySelector<HTMLElement>(':scope > .graph-stage') ?? null;
}

export type CardEvent = { type: 'select'; id: string } | { type: 'empty' } | { type: 'escape' } | { type: 'close' };
/** Which node the card is pinned to after an event: a click pins it, a second click on the same node, a click on the empty graph, Escape or Close unpins it. */
export function nextPinned(pinned: string | null, ev: CardEvent): string | null {
  if (ev.type === 'select') return pinned === ev.id ? null : ev.id;
  return null;
}

/** What follows a frame loop needs: the browser's own, or a test's. */
export interface FrameScheduler { raf(cb: FrameRequestCallback): number; caf(id: number): void }
const browserFrames: FrameScheduler = { raf: (cb) => requestAnimationFrame(cb), caf: (id) => cancelAnimationFrame(id) };

/**
 * Keeps a floating card beside its node: places it now and again every frame (the node settles, is dragged, or the camera moves), with a
 * transform and no re-render. Returns the stop function. A docked card (a phone) is part of the page's flow: nothing is placed, no frame is
 * asked for and the card's style is not touched.
 */
export function followCard(getCard: () => HTMLElement | null, anchorOf: () => Point | null, docked: boolean, frames: FrameScheduler = browserFrames): () => void {
  if (docked) return () => {};
  let raf = 0;
  let last = '';
  const place = () => {
    const card = getCard();
    // the clamp box is the stage (a sibling in the panel), not the card's parent: the panel also holds the controls on a phone
    const stage = stageBoxOf(card);
    if (!card || !stage) return;
    const at = placeInStage(anchorOf(), stage, { w: card.offsetWidth, h: card.offsetHeight });
    const css = `translate(${Math.round(at.x)}px, ${Math.round(at.y)}px)`;
    if (css !== last) { card.style.transform = css; last = css; }
    card.style.visibility = 'visible';
  };
  const loop = () => { place(); raf = frames.raf(loop); };
  place();
  raf = frames.raf(loop);
  return () => frames.caf(raf);
}

export interface NodeCardProps {
  node: NodeChip;
  /** Its kind (kinds.ts); without it, the kind its label allows. */
  kind?: NodeKind;
  /** Its kind in words (kindName.ts), the same on every surface; without it, the name its kind and label allow. The tooltip and the card say it. */
  name?: KindName;
  variant: 'hover' | 'pinned';
  controllers?: number | null;
  /** Where the node is on the stage now (px from the stage's top left), or null. Read every frame while the card is shown. */
  anchorOf(): Point | null;
  onClose?(): void;
  /** Opened from the keyboard (a list row): the card takes focus. */
  focusOnOpen?: boolean;
  /** A phone: the pinned card is a strip in the page's flow between the stage and the bottom bar, never over a node. No placing, no frame loop. */
  docked?: boolean;
  /** R1 S7: Relate read this company in the tab (company_control): the pinned card says so with the engine ms. Absent or null: no line. */
  relate?: { ms: number } | null;
}

const Cross = () => (
  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
);

export function NodeCard({ node, kind = kindFromLabel(node.label), name = kindName(node, { holds: kind === 'holding' }), variant, controllers = null, anchorOf, onClose, focusOnOpen = false, docked = false, relate = null }: NodeCardProps) {
  const el = useRef<HTMLDivElement>(null);
  const anchorRef = useRef(anchorOf);
  anchorRef.current = anchorOf;

  // follow the node: its place changes while it settles, is dragged or the camera moves; the card is moved with a transform, no re-render
  useEffect(() => {
    const dock = docked && variant === 'pinned';
    const stop = followCard(() => el.current, () => anchorRef.current(), dock);
    // a card that was floating and is docked now (the window went phone-wide) drops the place the loop last wrote
    if (dock && el.current) { el.current.style.transform = ''; el.current.style.visibility = ''; }
    return stop;
  }, [node.id, variant, docked]);

  useEffect(() => {
    if (focusOnOpen && variant === 'pinned') el.current?.focus();
  }, [node.id, focusOnOpen, variant]);

  if (variant === 'hover') {
    return <div class="node-card node-card-hover" data-variant="hover" role="tooltip" ref={el} style={{ visibility: 'hidden' }}>{G.popover(node.text, name.word)}</div>;
  }
  const lines = cardLines(node, controllers, kind, name);
  const rows = lines.rows.map((r) => (
    <p class="node-card-row" key={r.key}><span class="node-card-key">{r.key}</span> <span class="node-card-val">{r.value}</span></p>
  ));
  if (relate) rows.push(<p key="relate" class="node-card-row" data-relate-run="company_control" data-relate-ms={String(Math.round(relate.ms))}>{uiText.graph.card.relate.replace('{ms}', msText(relate.ms))}</p>);
  return (
    <div
      class={docked ? 'node-card node-card-pinned node-card-docked' : 'node-card node-card-pinned'}
      data-variant="pinned"
      role="group"
      aria-label={G.cardName(node.text)}
      tabIndex={-1}
      ref={el}
      style={docked ? undefined : { visibility: 'hidden' }}
    >
      <p class="node-card-kind">{lines.kind}</p>
      <p class="node-card-title">{lines.title}</p>
      {docked ? (rows.length > 0 ? <div class="node-card-rows">{rows}</div> : null) : rows}
      <button type="button" class="node-card-close" aria-label={G.close} onClick={onClose}><Cross /></button>
    </div>
  );
}
