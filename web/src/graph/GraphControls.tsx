// The controls over the graph: size (Focus and 1k; 10k and All only in a maintainer build, see largeSteps.ts) with the animated count,
// zoom in, zoom out, fit, the legend of the three node kinds (owner ruling A item 3: Person, Company, Holding), and a "Start Relate in this tab"
// button where Relate did not start by itself. The graph prints no caption of its own over the picture (OWNER-963, owner #963).
// Keyboard: arrow keys move the size choice, Home and End jump, Tab reaches every button. Motion reads the tokens in graph.css.
import { useEffect, useRef, useState } from 'preact/hooks';
import { Glyph } from './KindGlyph';
import { KIND_LOOK, NODE_KINDS } from './kinds';
import { LARGE_STEPS, offeredSteps } from './largeSteps';
import { START_LABEL } from './runLine';
import { STEP_TARGET, stepLabel, type SizeStep } from './sizes';
import { G } from './strings';
import type { GraphCounts, GraphView } from './types';
import './graph.css';
import './legend.css';
import './startRelate.css';

const fmt = (n: number) => n.toLocaleString('en-GB');

/** The count as one plain sentence, for the screen reader: it changes once per step, never during the count-up. */
export const countSentence = (c: GraphCounts): string => G.countSentence(c.shown.nodes, c.loaded.nodes, c.shown.edges);

/**
 * A number that counts to its new value (one short step, the --dur-count token) and jumps at once under reduced motion. The count starts on
 * its first frame's own timestamp: a frame's timestamp is the time the frame began, which comes before performance.now() when the value
 * lands inside that frame, and a start taken from performance.now() made the first fraction negative and ran the count backwards past its
 * start ("-135 of 9,600" 0.3 s after the 1k click, EXPLORE-1K-PHYS-3). The fraction is also kept to 0..1, so a shown number always lies
 * between where the count started and where it ends.
 */
export function useCountUp(value: number, ms: number, reduced: boolean): number {
  const [shown, setShown] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    if (reduced || ms <= 0 || from.current === value) {
      from.current = value;
      setShown(value);
      return;
    }
    let start: number | null = null;
    const a = from.current;
    let raf = 0;
    const tick = (t: number) => {
      start ??= t;
      const k = Math.min(1, Math.max(0, (t - start) / ms));
      const eased = 1 - (1 - k) ** 3;
      setShown(Math.round(a + (value - a) * eased));
      if (k < 1) raf = requestAnimationFrame(tick);
      else from.current = value;
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      from.current = value;
    };
  }, [value, ms, reduced]);
  return shown;
}

const Icon = ({ d, cls }: { d: string; cls?: string }) => (
  <svg viewBox="0 0 24 24" class={cls} aria-hidden="true"><path d={d} /></svg>
);

/** The legend: each kind's glyph in its own colour token (the one the graph reads) and its name. */
export const KindLegend = () => (
  <ul class="gc-legend" aria-label={G.legendName}>
    {NODE_KINDS.map((k) => (
      <li key={k} class="gc-legend-item" data-kind={k} style={{ '--gc-kind': `var(${KIND_LOOK[k].token})` }}>
        <Glyph kind={k} />
        {G.kindLabel[k]}
      </li>
    ))}
  </ul>
);

export interface GraphControlsProps {
  view: GraphView;
  counts: GraphCounts;
  reduced?: boolean;
  countMs?: number;
  /** The maintainer switch (largeSteps.ts): true offers 10k and All too. Defaults to the committed switch, which is off. */
  largeSteps?: boolean;
  /** The starter for the "Start Relate in this tab" button (pages/explore/useGraphSource.ts), handed in only where Relate did not start by itself. The graph never starts Relate itself. */
  onStart?: (() => void) | null;
  answerOnScreen?: boolean;
}

export function GraphControls({ view, counts, reduced = false, countMs = 400, largeSteps = LARGE_STEPS, onStart, answerOnScreen = false }: GraphControlsProps) {
  const nodes = useCountUp(counts.shown.nodes, countMs, reduced);
  const links = useCountUp(counts.shown.edges, countMs, reduced);
  const segs = useRef<(HTMLButtonElement | null)[]>([]);
  const keyRoot = useRef<HTMLDivElement>(null);
  const keyButton = useRef<HTMLButtonElement>(null);
  const keyPopover = useRef<HTMLDivElement>(null);
  const [keyOpen, setKeyOpen] = useState(false);
  const closeKey = () => {
    setKeyOpen(false);
    keyButton.current?.focus({ preventScroll: true });
  };
  const steps = offeredSteps(largeSteps);
  const index = Math.max(0, steps.indexOf(counts.step));
  // a step is off when the step below it already shows the whole store: 10k when 1k does, All when 10k does. 1k is off only while Focus is on
  // screen and shows every node (Focus is one company's neighbourhood, not the first 300: a small store has more than it, and 1k is its whole set)
  const disabled = (s: SizeStep) => s === '1k'
    ? counts.step === 'focus' && counts.shown.nodes >= counts.loaded.nodes
    : (s === '10k' || s === 'all') && counts.loaded.nodes <= STEP_TARGET[s === '10k' ? '1k' : '10k'];

  useEffect(() => {
    if (!keyOpen) return;
    keyPopover.current?.focus({ preventScroll: true });
    const onPointerDown = (e: PointerEvent) => {
      if (keyRoot.current?.contains(e.target as Node)) return;
      setKeyOpen(false);
      if (document.activeElement === keyPopover.current) keyButton.current?.focus();
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [keyOpen]);

  const choose = (s: SizeStep) => {
    if (disabled(s)) return;
    view.setSize(s);
  };
  const onKey = (e: KeyboardEvent) => {
    const enabled = steps.filter((s) => !disabled(s));
    const at = enabled.indexOf(counts.step);
    let next: SizeStep | undefined;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') next = enabled[Math.min(enabled.length - 1, at + 1)];
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') next = enabled[Math.max(0, at - 1)];
    else if (e.key === 'Home') next = enabled[0];
    else if (e.key === 'End') next = enabled[enabled.length - 1];
    if (!next) return;
    e.preventDefault();
    choose(next);
    segs.current[steps.indexOf(next)]?.focus();
  };

  return (
    <div class="graph-controls" data-testid="graph-controls">
      <div class="gc-group" role="group" aria-label="Zoom">
        <button type="button" class="gc-btn" aria-label="Zoom in" onClick={() => view.zoomBy(1.6)}>
          <Icon d="M12 5v14M5 12h14" />
        </button>
        <button type="button" class="gc-btn" aria-label="Zoom out" onClick={() => view.zoomBy(1 / 1.6)}>
          <Icon d="M5 12h14" />
        </button>
        <button type="button" class="gc-btn" aria-label="Fit the graph to the view" onClick={() => view.fit()}>
          <Icon d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
        </button>
      </div>
      <div class="gc-key-wrap" ref={keyRoot} onKeyDown={(e) => {
        if (e.key !== 'Escape' || !keyOpen) return;
        e.preventDefault();
        e.stopPropagation();
        closeKey();
      }}>
        <button ref={keyButton} type="button" class="gc-key" aria-label={G.keyName} aria-expanded={keyOpen} aria-controls="graph-key-popover" onClick={() => keyOpen ? closeKey() : setKeyOpen(true)}>
          <Icon d="M5 8a2.5 2.5 0 1 0 5 0 2.5 2.5 0 0 0-5 0ZM14 8h5M5 16h3m3 0h3m3 0h2" />
          <span>{G.key}</span>
        </button>
        <div id="graph-key-popover" class="gc-key-popover" role="group" aria-label={G.key} tabIndex={-1} ref={keyPopover} hidden={!keyOpen}>
          <KindLegend />
          <ul class="gc-key-marks" aria-label={G.marksName}>
            <li><span class="gc-key-swatch gc-key-link" aria-hidden="true" />{G.controlsMark}</li>
            <li><span class="gc-key-swatch gc-key-officer" aria-hidden="true" />{G.officerMark}</li>
            {answerOnScreen ? <li><span class="gc-key-swatch gc-key-glow" aria-hidden="true" />{G.answerMark}</li> : null}
            {answerOnScreen ? <li><span class="gc-key-swatch gc-key-chain" aria-hidden="true" />{G.pathMark}</li> : null}
          </ul>
        </div>
      </div>
      {onStart ? <div class="gc-run" data-testid="graph-run"><button type="button" class="gc-start" onClick={() => onStart()}>{START_LABEL}</button></div> : null}
      <div class="gc-size" role="radiogroup" aria-label="How much of the graph to show" onKeyDown={onKey} style={{ '--gc-seg-i': String(index), '--gc-seg-n': String(steps.length) }}>
        <span class="gc-size-thumb" aria-hidden="true" />
        {steps.map((s, i) => (
          <button
            key={s}
            ref={(el) => { segs.current[i] = el; }}
            type="button"
            role="radio"
            class="gc-seg"
            aria-checked={counts.step === s}
            tabIndex={counts.step === s ? 0 : -1}
            disabled={disabled(s)}
            title={disabled(s) ? `The whole store is ${fmt(counts.loaded.nodes)} nodes, so this step shows nothing more.` : undefined}
            onClick={() => choose(s)}
          >
            {stepLabel(s, counts.loaded.nodes)}
          </button>
        ))}
      </div>
      <p class="gc-count" data-testid="graph-count">
        <span aria-hidden="true"><strong>{fmt(nodes)}</strong> {G.countParts.of} {fmt(counts.loaded.nodes)} {G.countParts.shown} <strong>{fmt(links)}</strong> {G.countParts.links}</span>
        <span class="gc-visually-hidden" aria-live="polite">{countSentence(counts)}</span>
      </p>
    </div>
  );
}
