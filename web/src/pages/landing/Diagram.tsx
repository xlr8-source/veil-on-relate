// An illustrated ownership answer, replayed in five steps. The question types into an ask field, the example Cypher
// types into a terminal, the graph engine has its official mark, the chain lights node by node in a small graph, and the real
// chain card builds in. It plays once when it
// scrolls into view, in about 3.2 s in all (owner HOW-PACE, 18 Nov: the old 2.3 s times about 1.4); Replay plays it again. Before it
// plays, the four boxes and the card are dimmed silhouettes (RV13) and the engine marks are dim (STEP3-LOGO, no box); while steps 1 to 4 play
// the card's silhouette is a shimmering loading skeleton (HOW-PACE b). Reduced motion and forced colours get the calm final state at
// once, no shimmer. Every step's words are in the DOM from the start; the motion only reveals them. The sample-data counts and the store
// fingerprint (rulings S2, G18) sit in a quiet line in its own row under the card (STEP3-LOGO moved them out of the engine art).
// The layout (RV5): the first four steps in a row, the card tall on the right, and under the four the `aside` (the "Your turn" panel) fills
// the room the tall card leaves. On a phone it is one column: the steps, the card, then the aside.
// Truth (rulings T6, T7, G10, G15, G18; R4, owner #870): no step says or implies an agent chose, picked or wrote the query; nothing says "you
// asked" or "just now". Relate words and a time only with run.kind === 'live' (R1 S6: Relate ran the query in this tab); otherwise it says recorded.
import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import uiText from '../../../../contracts/ui_text.json';
import type { AgentRun, Health } from '../../backend/types';
import { CREDIT_TEXT, PARTNER_MARK } from '../../brand';
import { RelateLogo } from '../../RelateLogo';
import type { Component, UiPayload } from '../../contracts/ui';
import { EMPTY_SYNC, GenUiPayload, type ActionHub } from '../../genui';
import { msText } from '../../graph/runLine';
import { P, fill, fmtN } from '../shared/strings';
import { CypherWriter, QuestionWriter } from './CypherWriter';
import type { HomeRun } from './useHomeRun';
import './diagram.css';

type ChainCard = Extract<Component, { kind: 'chain_card' }>;
type CypherBlock = Extract<Component, { kind: 'cypher_block' }>;
type MiniGraph = Extract<Component, { kind: 'mini_graph' }>;
type Query = CypherBlock['queries'][number];
export interface GraphDot { id: string; text: string; x: number; y: number; chain: number | null }
export interface GraphLine { id: string; a: string; b: string; chain: number | null }

/** Everything the diagram shows, taken from one recorded answer. Built by `diagramData`, so the component never invents a word. */
export interface DiagramData {
  question: string;
  query: Query;
  card: UiPayload;
  chain: string[];
  dots: GraphDot[];
  lines: GraphLine[];
}

const W = 224;
const H = 184;

/** Pick what the diagram shows from a recorded run: null when the run has no chain card or no query. Pure. */
export function diagramData(run: AgentRun): DiagramData | null {
  const chain = run.ui.components.find((c): c is ChainCard => c.kind === 'chain_card');
  const block = run.ui.components.find((c): c is CypherBlock => c.kind === 'cypher_block');
  if (!chain || !block || block.queries.length === 0 || chain.hops.length === 0) return null;
  const query = block.queries.find((q) => q.origin === 'agent') ?? block.queries[0]!;
  // the chain, top owner first, as the card draws it; laid out top to bottom
  const ids = chain.hops.map((h) => h.node.id);
  const step = ids.length > 1 ? (H - 48) / (ids.length - 1) : 0;
  const dots: GraphDot[] = chain.hops.map((h, i) => ({ id: h.node.id, text: h.node.text, x: 60, y: Math.round(24 + i * step), chain: i }));
  const lines: GraphLine[] = [];
  chain.hops.forEach((h, i) => { if (h.edge && i + 1 < ids.length) lines.push({ id: h.edge.id, a: ids[i]!, b: ids[i + 1]!, chain: i }); });
  // context: the other nodes the run's own mini graph links to the chain, drawn faint on the left (at most four), so the lit path reads as a
  // path in a graph. R1 S6: from the run, not graph.json, so nothing here is read from a file the run did not return.
  const graph = run.ui.components.find((c): c is MiniGraph => c.kind === 'mini_graph');
  if (graph) {
    const on = new Set(ids);
    const seen = new Set<string>();
    for (const e of graph.edges) {
      const inA = on.has(e.src);
      const inB = on.has(e.dst);
      if (inA === inB) continue;
      const other = inA ? e.dst : e.src;
      const anchor = inA ? e.src : e.dst;
      if (seen.has(other) || seen.size >= 4) continue;
      seen.add(other);
      const a = dots.find((d) => d.id === anchor)!;
      const n = graph.nodes.find((x) => x.id === other);
      if (!n) continue;
      const k = [...seen].length;
      dots.push({ id: other, text: n.text, x: 18, y: Math.round(Math.min(H - 14, Math.max(14, a.y + (k % 2 ? -22 : 22)))), chain: null });
      lines.push({ id: e.id, a: other, b: anchor, chain: null });
    }
  }
  return { question: run.replay.question, query, card: { ...run.ui, components: [chain], sync: EMPTY_SYNC }, chain: chain.hops.map((h) => h.node.text), dots, lines };
}

// ---- the timeline: pure, in ms, so a test can pin every step and the total

/** Owner HOW-PACE (a): every value is the 2.3 s pace times about 1.4 (diagram.css runs its step motion at the same factor, --dg-pace).
 *  Typing is capped (qMax, cyMax), so a longer record still plays in about 4 s; the recorded example runs about 3.2 s (3216 ms). */
export const PACE = { qChar: 20, qMax: 840, qHold: 110, cyChar: 8, cyMax: 980, cyHold: 110, relate: 340, node: 200, graphHold: 110, card: 530 } as const;
export interface Plan { starts: [number, number, number, number, number]; end: number; qLen: number; cyLen: number; nodes: number; qDur: number; cyDur: number }
export function planFor(qLen: number, cyLen: number, nodes: number): Plan {
  const qDur = Math.min(qLen * PACE.qChar, PACE.qMax);
  const cyDur = Math.min(cyLen * PACE.cyChar, PACE.cyMax);
  const s1 = 0;
  const s2 = s1 + qDur + PACE.qHold;
  const s3 = s2 + cyDur + PACE.cyHold;
  const s4 = s3 + PACE.relate;
  const s5 = s4 + nodes * PACE.node + PACE.graphHold;
  return { starts: [s1, s2, s3, s4, s5], end: s5 + PACE.card, qLen, cyLen, nodes, qDur, cyDur };
}

/** What shows at time t. step 1-5 is the step playing; 0 is before the run (every step a silhouette); 6 is the calm final state. */
export interface Frame { step: number; q: number; cy: number; lit: number }
export const IDLE: Frame = { step: 0, q: 0, cy: 0, lit: 0 };
export const finalFrame = (p: Plan): Frame => ({ step: 6, q: p.qLen, cy: p.cyLen, lit: p.nodes });
const typed = (t: number, dur: number, len: number): number => (dur <= 0 ? len : Math.min(len, Math.max(0, Math.floor((t / dur) * len))));
export function frameAt(t: number, p: Plan): Frame {
  if (t >= p.end) return finalFrame(p);
  const [s1, s2, s3, s4, s5] = p.starts;
  const step = t >= s5 ? 5 : t >= s4 ? 4 : t >= s3 ? 3 : t >= s2 ? 2 : 1;
  const q = typed(t - s1, p.qDur, p.qLen);
  const cy = step < 2 ? 0 : typed(t - s2, p.cyDur, p.cyLen);
  const lit = step < 4 ? 0 : Math.min(p.nodes, 1 + Math.floor((t - s4) / PACE.node));
  return { step, q, cy, lit };
}

/** HOW-PACE (b): the card's silhouette shimmers as a loading skeleton while steps 1 to 4 play; not before the run, not from step 5 on. */
export const cardLoading = (f: Frame): boolean => f.step >= 1 && f.step <= 4;

type StepState = 'wait' | 'on' | 'done';
const stateOf = (i: number, f: Frame): StepState => (f.step > i ? 'done' : f.step === i ? 'on' : 'wait');

/** True when the page should not animate: the reduced-motion choice or forced colours. */
function useCalm(): boolean {
  const q = '(prefers-reduced-motion: reduce), (forced-colors: active)';
  const [calm, setCalm] = useState(() => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(q).matches);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const m = window.matchMedia(q);
    const on = () => setCalm(m.matches);
    m.addEventListener?.('change', on);
    return () => m.removeEventListener?.('change', on);
  }, []);
  return calm;
}

export interface DiagramProps {
  data: DiagramData;
  /** The local runtime store serves the page (local, site). False on the fixture door and while Health is unknown. */
  real: boolean;
  health: Health | null;
  hub: ActionHub;
  /** The section's own heading block (kicker, title, lead): drawn at the left of the top row, the label and Replay at its right. */
  head?: ComponentChildren;
  /** Fills the room under the first four steps (RV5). In the DOM after the card, so a phone reads steps, card, then this. */
  aside?: ComponentChildren;
  /** R1 S6: Home's run of the worked example. With it the label says what the run is (recorded, starting, or live with Relate's ms); without
   *  it (the hand-made example) the hand-made label. */
  run?: HomeRun;
  /** R1 S6: called once, when the first four steps reach the middle band after a scroll (when the run plays), so Home starts Relate then. */
  onInView?: () => void;
}

const S = P.landing.how.steps;
const pad = (n: number) => String(n).padStart(2, '0');

const H6 = uiText.landing.how;

/** R1 S6: the label for a Home run. Relate words and a time only when Relate ran the query in this tab. */
function RunLabel({ run }: { run: HomeRun }) {
  if (run.kind === 'live') {
    return (
      <p class="dg-label" data-diagram-label="" data-how-run="live" data-relate-run="owners" data-relate-ms={String(Math.round(run.ms))}>
        {fill(H6.live, { rows: fmtN(run.rows), ms: msText(run.ms) })}
      </p>
    );
  }
  return <p class="dg-label" data-diagram-label="" data-how-run={run.kind}>{run.kind === 'starting' ? H6.starting : H6.recorded}</p>;
}

export function Diagram({ data, real, health, hub, head, aside, run: home, onInView }: DiagramProps) {
  const plan = useMemo(() => planFor(data.question.length, data.query.text.length, data.chain.length), [data]);
  const calm = useCalm();
  const watch = useRef<HTMLOListElement>(null);
  // Without a browser to watch the scroll (the server render, the tests), the diagram is drawn in its final state.
  const canWatch = typeof window !== 'undefined' && typeof IntersectionObserver === 'function' && typeof requestAnimationFrame === 'function';
  const [frame, setFrame] = useState<Frame>(() => (canWatch && !calm ? IDLE : finalFrame(plan)));
  const [run, setRun] = useState(0);
  const played = useRef(false);
  /** The reader has scrolled at least once. A ref, so a change of plan or calm (which sets the watcher up again) does not forget it. */
  const scrolled = useRef(false);
  const raf = useRef<number | null>(null);
  /** R1 S6: onInView has fired; the latest callback, so a new one from the page does not set the watcher up again. */
  const seen = useRef(false);
  const inView = useRef(onInView);
  inView.current = onInView;

  const stop = () => { if (raf.current !== null) cancelAnimationFrame(raf.current); raf.current = null; };
  const play = () => {
    stop();
    if (calm || !canWatch) { setFrame(finalFrame(plan)); return; }
    played.current = true;
    setRun((r) => r + 1);
    const t0 = performance.now();
    let last = '';
    const tick = (now: number) => {
      const f = frameAt(now - t0, plan);
      const key = `${f.step}:${f.q}:${f.cy}:${f.lit}`;
      if (key !== last) { last = key; setFrame(f); }
      raf.current = f.step < 6 ? requestAnimationFrame(tick) : null;
    };
    raf.current = requestAnimationFrame(tick);
  };

  useEffect(() => {
    if (calm || !canWatch) { stop(); setFrame(finalFrame(plan)); }
    if (!canWatch) return;
    const el = watch.current;
    // calm: nothing plays, but the band still tells the page the example is in view (R1 S6)
    if (!el || ((calm || played.current) && seen.current)) return;
    // HOW-SCROLL: it plays when the list of the first four steps is in the middle band of the screen AND the reader has scrolled at least once.
    // A share of the list (the old 20 %) is already on a 1440 or 1920 desktop at load, so the run started with the page. The band (the middle
    // fifth of the screen, threshold 0) still catches a phone, where the list is taller than the screen: any part of it in the band counts.
    let inBand = false;
    const maybe = () => {
      if (!inBand || !scrolled.current) return;
      off();
      if (!seen.current) { seen.current = true; inView.current?.(); }
      if (!calm && !played.current) play();
    };
    const io = new IntersectionObserver((entries) => {
      const last = entries[entries.length - 1];
      if (last) { inBand = last.isIntersecting; maybe(); }
    }, { rootMargin: '-40% 0px -40% 0px', threshold: 0 });
    const onScroll = () => { scrolled.current = true; maybe(); };
    const off = () => { io.disconnect(); window.removeEventListener('scroll', onScroll); };
    window.addEventListener('scroll', onScroll, { passive: true });
    io.observe(el as unknown as Element);
    return off;
  }, [calm, plan]);
  useEffect(() => stop, []);

  const st = (i: number) => stateOf(i, frame);
  // the figures Relate counted in this tab once the run is live (R1 S6, useStoreCounts), else Health's
  const counted = home?.kind === 'live' ? home.counts : null;
  const counts = health?.store.counts ?? null;
  const figures = counted ?? (counts ? { companies: counts['Company'] ?? 0, links: counts['CONTROLS'] ?? 0 } : null);
  const countLine = figures ? fill(real ? S.relate.counts : S.relate.countsDemo, { companies: fmtN(figures.companies), links: fmtN(figures.links) }) : null;
  const cardOn = frame.step >= 5;
  const loading = !calm && cardLoading(frame);
  const sha = real && health ? health.store.sha : null;

  return (
    <div class="dg" data-diagram="" data-step-now={frame.step} data-motion={calm ? 'calm' : 'full'}>
      <div class="dg-top">
        {head ? <div class="dg-top-head">{head}</div> : null}
        <div class="dg-bar">
          {home ? <RunLabel run={home} /> : <p class="dg-label" data-diagram-label="">{P.landing.how.example}</p>}
          <button type="button" class="dg-replay" data-control="replay" aria-label={P.landing.how.replayHint} hidden={calm} onClick={play}>
            <svg class="dg-replay-icon" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M3.5 8a4.5 4.5 0 1 0 1.4-3.3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" /><path d="M4.6 1.8v3h3" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" /></svg>
            <span>{P.landing.how.replay}</span>
          </button>
        </div>
      </div>
      <div class="dg-layout">
      <ol class="dg-steps dg-steps-first" data-steps="first" ref={watch}>
        <li class="dg-step" data-step="ask" data-state={st(1)}>
          <StepHead n={1} title={S.ask.title} body={S.ask.body} />
          <div class="dg-art dg-ask" data-art="ask">
            <span class="dg-ask-field"><QuestionWriter text={data.question} shown={frame.q} /></span>
            <span class="dg-ask-send" aria-hidden="true" data-sent={frame.step > 1 ? '' : undefined}>
              <svg viewBox="0 0 16 16" width="14" height="14"><path d="M8 13V3M3.5 7.5 8 3l4.5 4.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" /></svg>
            </span>
          </div>
        </li>

        <li class="dg-step" data-step="cypher" data-state={st(2)} data-origin={data.query.origin}>
          <StepHead n={2} title={S.cypher.title} body={S.cypher.body} />
          <div class="dg-art dg-term" data-art="cypher">
            <div class="dg-term-bar">
              <span class="dg-term-name">{S.cypher.window}</span>
              <span class="dg-term-origin" data-origin-chip="">{S.cypher.chip}</span>
            </div>
            <CypherWriter text={data.query.text} shown={frame.cy} />
          </div>
        </li>

        <li class="dg-step dg-step-relate" data-step="relate" data-state={st(3)}>
          <StepHead n={3} title={S.relate.title} body={real ? S.relate.body : S.relate.bodyDemo} />
          <div class="dg-art dg-stage" data-art="relate">
            <span class="dg-logo" data-run={run}>
              {PARTNER_MARK
                ? <RelateLogo mark={{ ...PARTNER_MARK, alt: CREDIT_TEXT }} height={18} />
                : <span class="dg-stage-name">{S.relate.name}</span>}
            </span>
          </div>
        </li>

        <li class="dg-step" data-step="graph" data-state={st(4)}>
          <StepHead n={4} title={S.graph.title} body={S.graph.body} />
          <div class="dg-art dg-graph" data-art="graph">
            <MiniChain data={data} lit={frame.lit} />
          </div>
        </li>
      </ol>
      <ol class="dg-steps dg-steps-last" data-steps="last" start={5}>
        <li class="dg-step dg-step-card" data-step="card" data-state={st(5)}>
          <StepHead n={5} title={S.card.title} body={S.card.body} track={false} />
          {/* RV13: the card has the same dimmed silhouette as steps 1 to 4 (its box is drawn behind the card, see diagram.css), same size and rhythm */}
          <div class="dg-art dg-card" data-art="card" data-card-on={cardOn ? '' : undefined} data-loading={loading ? '' : undefined}>
            <CardSkeleton />
            <div key={cardOn ? `on-${run}` : `wait-${run}`} class="dg-card-in">
              {/* the hand-made example's card says "an earlier small example set"; a Home run's card is the demo data's (R1 S6) */}
              <GenUiPayload payload={data.card} hub={hub} applySync={false} cypherOpen={false} recorded={!home} />
            </div>
          </div>
        </li>
      </ol>
      {/* STEP3-LOGO: the proofs that left the engine art (rulings S2, G18), one quiet line in its own row under the card; a phone reads it after the card */}
      {countLine || sha ? (
        <p class="dg-facts" data-facts="">
          {countLine ? <span class="dg-fact" data-fact="counts">{countLine}</span> : null}
          {sha ? <span class="dg-fact" data-store-sha=""><span class="dg-fact-key">{S.relate.fingerprint}</span> <span class="dg-sha" title={sha}>{sha.slice(0, 12)}</span></span> : null}
        </p>
      ) : null}
      {aside ? <div class="dg-aside">{aside}</div> : null}
      </div>
    </div>
  );
}

/** HOW-PACE (b): the card's loading silhouette, in the chain card's own shape: a title, a sub line, the chain (three nodes on a line, each
 *  with a name bar and a range bar but the last), a rule and the closing line with its range bar. No words; hidden from screen readers. */
function CardSkeleton() {
  return (
    <div class="dg-skel" aria-hidden="true" data-skel="">
      <span class="dg-skel-bar dg-skel-title" data-skel-bar="" />
      <span class="dg-skel-bar dg-skel-sub" data-skel-bar="" />
      <span class="dg-skel-graph" data-skel-graph="">
        {[0, 1, 2].map((i) => (
          <span key={i} class="dg-skel-node" data-skel-node="">
            <span class="dg-skel-dot" />
            <span class="dg-skel-lines">
              <span class="dg-skel-bar dg-skel-name" data-skel-bar="" />
              {i < 2 ? <span class="dg-skel-bar dg-skel-range" data-skel-bar="" /> : null}
            </span>
          </span>
        ))}
      </span>
      <span class="dg-skel-rule" />
      <span class="dg-skel-bar dg-skel-close" data-skel-bar="" />
      <span class="dg-skel-bar dg-skel-range" data-skel-bar="" />
    </div>
  );
}

/** The number, the title and (but for the last step) the track that runs on to the next number, on one line; the words under them. */
function StepHead({ n, title, body, track = true }: { n: number; title: string; body: string; track?: boolean }) {
  return (
    <div class="dg-head">
      <span class="dg-n" aria-hidden="true">{pad(n)}</span>
      <h3 class="dg-title">{title}</h3>
      {track ? <span class="dg-track" aria-hidden="true" /> : null}
      <p class="dg-body">{body}</p>
    </div>
  );
}

/** The graph result: the chain top to bottom, the nodes around it faint. Lights node by node (opacity and scale only). */
function MiniChain({ data, lit }: { data: DiagramData; lit: number }) {
  const at = new Map(data.dots.map((d) => [d.id, d]));
  const alt = fill(S.graph.alt, { chain: data.chain.join(', then ') });
  return (
    <svg class="dg-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={alt} data-lit={lit}>
      {data.lines.map((l) => {
        const a = at.get(l.a)!;
        const b = at.get(l.b)!;
        const on = l.chain !== null && lit > l.chain + 1;
        return (
          <g key={l.id} class="dg-edge" data-chain={l.chain !== null ? '' : undefined} data-lit={on ? '' : undefined}>
            <line class="dg-edge-base" x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
            {l.chain !== null ? <line class="dg-edge-lit" x1={a.x} y1={a.y} x2={b.x} y2={b.y} /> : null}
          </g>
        );
      })}
      {data.dots.map((d) => {
        const on = d.chain !== null && lit > d.chain;
        return (
          <g key={d.id} class="dg-dot" data-chain={d.chain !== null ? '' : undefined} data-lit={on ? '' : undefined} transform={`translate(${d.x} ${d.y})`}>
            {d.chain !== null ? <circle class="dg-dot-ring" r="7" /> : null}
            <circle class="dg-dot-base" r={d.chain !== null ? 6 : 3.5} />
            {d.chain !== null ? <circle class="dg-dot-lit" r="6" /> : null}
            {d.chain !== null ? <text class="dg-dot-label" x="14" y="4">{d.text}</text> : null}
          </g>
        );
      })}
    </svg>
  );
}
