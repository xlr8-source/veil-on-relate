import type { ChainCard, EdgeChip } from '../contracts/ui';
import { rangeText } from '../graph/bands.mjs';
import { nodeKinds, type NodeKind } from '../graph/kinds';
import { Badge, Btn, Card, Counter, NodeDot, Part, RangeBar } from './card';
import { useGenUi } from './context';
import { boardControlWords, chainTest } from './psc';
import { fill, T } from './strings';

const BANDS = T.bands as Record<string, string>;

/**
 * The words beside a link's bar for a link filed with the board right, or null (AI-T2i, Orbit (2)). Such a link is a majority link
 * by the register's test (Sch 1A para 18(3)(b)) and draws the right's range, which on a share band under 75 percent (or the right alone) is
 * 50 to 100 percent, wider than the band its filed text states. Every such link says the register's conditions in words, the Orbit (c)
 * way, with its bar's own range: "control through shares and the right to appoint most directors (between 50 and 100 percent)", as the
 * one-link card's effective block does. Never "majority control". The shown text only: the EdgeChip the model reads is unchanged.
 */
export function linkWords(e: EdgeChip): string | null {
  if (e.lo === null || e.hi === null) return null;
  const words = boardControlWords(e); // AI-T2j SHOULD-2: the right filed with no share band says no shares
  return words === null ? null : fill(words, { range: rangeText(e.lo, e.hi, BANDS) });
}

/** Hops that count for the stagger stop here, so one pass of a long chain stays inside 1600 ms. */
const MAX_HOP_STEP = 5;

/** The chain is listed top first. It draws from the asked company toward the final owner, as the graph does. */
function drawIndexes(c: ChainCard): number[] {
  const last = c.hops[c.hops.length - 1];
  const fromEnd = last?.node.badge === T.badges.target;
  return c.hops.map((_, i) => Math.min(MAX_HOP_STEP, fromEnd ? c.hops.length - 1 - i : i));
}

/** The inside of one hop: the dot (the kind the graph gives the node), the name and the sub line, the chip. */
function Hop({ h, kind, badge }: { h: ChainCard['hops'][number]; kind: NodeKind; badge: (raw: string) => string }) {
  return (
    <>
      <NodeDot kind={kind} />
      <span class="gu-hop-text">
        <span class="gu-hop-name">{h.node.text}</span>
        {h.node.sub ? <span class="gu-hop-sub">{h.node.sub}</span> : null}
      </span>
      {h.node.badge ? <Badge text={badge(h.node.badge)} /> : null}
    </>
  );
}

export function ChainCardView({ c, index }: { c: ChainCard; index: number }) {
  const { hub, recorded } = useGenUi();
  const landing = !hub.hasGraph;
  /** The words drawn on a chip. The Landing shows an example, not the visitor's own question, so its two chips read differently.
   *  Logic (the draw order above) always compares the raw chip value, never these words. */
  const badgeWords = (raw: string): string => (landing && raw === T.badges.target ? T.badgeTargetLanding : landing && raw === T.badges.top ? T.badgeTopOwner : raw);
  const draw = drawIndexes(c);
  // the kind of each hop, worked out from the card's own links the way the graph works it out (a company that holds shares in a hop is a Holding)
  const kinds = nodeKinds({ nodes: c.hops.map((h) => h.node), edges: c.hops.flatMap((h) => (h.edge ? [h.edge] : [])) });
  // AI-T2c: the label is the register's test read from the filed links (genui/psc.ts chainTest), and a "connected" label says why in one line
  const test = chainTest(c);
  const label = test?.label ?? null;
  const why = test?.label === 'connected' && test.reason ? T.registerReason[test.reason] : null; // the same words as test.line
  const showOnGraph = () => {
    const edges = c.hops.flatMap((h) => (h.edge ? [h.edge.id] : []));
    const nodes = c.hops.map((h) => h.node.id);
    const glow = draw[draw.length - 1] === 0 ? [...nodes].reverse() : nodes;
    hub.show({ nodes, edges }, glow);
  };
  const hopRefs = (i: number) => ({ nodes: [c.hops[i]!.node.id], edges: c.hops[i]!.edge ? [c.hops[i]!.edge!.id] : [] });
  let part = 2;
  return (
    <Card
      kind="chain_card" id={c.key} title={c.title} index={index} truncated={c.truncated} parts={2 + (label ? 1 : 0) + (why ? 1 : 0) + (c.reason ? 1 : 0)}
      aside={landing ? undefined : <Btn data-control="show-on-graph" class="gu-btn-quiet" onClick={showOnGraph}>{T.showOnGraph}</Btn>}
    >
      {label ? (
        <Part n={part++} tag="p" class={`gu-kicker is-${label}`} data-owner-label={label}>
          {recorded ? (label === 'ubo' ? T.uboKickerRecorded : T.connectedKickerRecorded)
            : label === 'ubo' ? T.uboKickerDemo : T.connectedKickerDemo}
        </Part>
      ) : null}
      {why ? <Part n={part++} tag="p" class="gu-reason" data-owner-reason={test!.reason!}>{why}</Part> : null}
      {c.reason ? <Part n={part++} tag="p" class="gu-reason">{c.reason}</Part> : null}
      <Part n={part++} tag="ol" class="gu-chain">
        {c.hops.map((h, i) => {
          const next = draw[i + 1];
          const linkIndex = next === undefined ? 0 : Math.min(draw[i]!, next);
          // AI-T2i: a bar wider than its filed words says why. AI-T2j (review SHOULD-1, Orbit (a)): on a one-link card the words
          // appear once, in the Effective control block below, so the link does not repeat them
          const words = h.edge && !(c.layers === 1 && c.effective) ? linkWords(h.edge) : null;
          return (
            <li
              key={`${i}-${h.node.id}`} class="gu-hop" data-hop="" data-node={h.node.id}
              style={{ '--hop': String(draw[i]), '--link': String(linkIndex) }}
              onMouseEnter={() => hub.hover({ do: 'highlight', ...hopRefs(i) })} onMouseLeave={() => hub.hover(null)}
            >
              {landing ? (
                // no graph behind the hub (the Landing): the hop is text, not a button that does nothing
                <div class="gu-hop-hit" data-static="">
                  <Hop h={h} kind={kinds.get(h.node.id)!} badge={badgeWords} />
                </div>
              ) : (
                <button
                  type="button" class="gu-hop-hit" data-control="hop" aria-label={`${T.zoomTo} ${h.node.text}`}
                  onClick={() => hub.dispatch({ do: 'zoom', node: h.node.id })}
                  onFocus={() => hub.hover({ do: 'highlight', ...hopRefs(i) })} onBlur={() => hub.hover(null)}
                >
                  <Hop h={h} kind={kinds.get(h.node.id)!} badge={badgeWords} />
                </button>
              )}
              {h.edge ? (
                <div class="gu-link">
                  <svg class="gu-link-line" viewBox="0 0 10 28" aria-hidden="true" focusable="false">
                    <path d="M5 0 V28" pathLength="1" />
                    <path class="gu-comet" d="M5 0 V28" pathLength="1" />
                  </svg>
                  <span class="gu-link-body">
                    {h.edge.lo !== null && h.edge.hi !== null ? <RangeBar lo={h.edge.lo} hi={h.edge.hi} /> : null}
                    {h.edge.text ? <span class="gu-link-text">{h.edge.text}</span> : null}
                    {words ? <span class="gu-link-text gu-link-words" data-link-words="">{words}</span> : null}
                  </span>
                </div>
              ) : null}
            </li>
          );
        })}
      </Part>
      <Part n={part++} class="gu-effective-wrap">
        <p class="gu-chain-meta">
          <Counter value={c.layers} /> {c.layers === 1 ? T.link : T.links}{c.variant === 'owners' ? `, ${T.topFirst}` : ''}
        </p>
        {c.effective ? (
          <div class="gu-effective" data-effective="">
            <div class="gu-effective-row">
              <span class="gu-effective-label">{T.effectiveDemo}</span>
              <span class="gu-effective-text">{c.effective.text}</span>
            </div>
            <RangeBar lo={c.effective.lo} hi={c.effective.hi} class="gu-range-lg" />
            <p class="range-note">{T.rangeNoteDemo}</p>
          </div>
        ) : null}
      </Part>
    </Card>
  );
}
