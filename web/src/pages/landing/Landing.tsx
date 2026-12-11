// The Landing. The hero field fills the first screen; the headline, the sub line and the ask field sit on its left, so the ask is above
// the fold on a laptop. Then "Follow an ownership answer" (one recorded answer replayed in five steps, Diagram.tsx; R1 S6: on the demo door it is the
// worked example `make verify` runs, and once it is in view Relate starts in the tab and runs it live, useHomeRun.ts) with "Your turn" (the V and
// Archie before the "Talk to VEIL" button) in the room under its first four steps (RV5), then the credits and open-source stack. Every claim is worded for the door that serves the page
// (rulings T6, T7): unknown Health counts as the fixture door, so the safe wording paints first.
// The hero is reached only through its contract (home-hero/HomeHero.tsx): lazy() plus a dynamic import, props theme, live and className, no data, no children.
import { Suspense, lazy } from 'preact/compat';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { demoExamplesFor } from '../../backend/fixture';
import type { Backend, Health } from '../../backend/types';
import { TARGET } from '../../app/target';
import { CREDIT_URL, NEO4J_URL, PARTNER_MARK } from '../../brand';
import { createActionHub, EMPTY_SYNC } from '../../genui';
import { useBackend, useTheme } from '../../app/context';
import { Mascot } from '../../mascot/Mascot';
import { landingPersona } from '../../mascot/registry';
import { RelateLogo } from '../../RelateLogo';
import { PUBLIC_REPO } from '../shared/config';
import { isRealStore } from '../shared/demo';
import { Section } from '../shared/section';
import { P } from '../shared/strings';
import { AskBox } from './AskBox';
import { HeroLockup, LOCKUP } from './HeroLockup';
import { Diagram, diagramData, type DiagramData } from './Diagram';
import { useHomeRun } from './useHomeRun';
import { WALL, type WallGroup, type WallItem } from './logos';
import { DecoNodes } from '../../deco-nodes';
import { poseById, useVLoop, type Pose } from './vLoop';
import '../../chat/chat.css';
import './landing.css';

/** Owner #995 (D-59): the official Neo4j logo, unmodified, in the Neo4j box of "Credits and stack" and nowhere else on the page. A glob, not an
 *  import: the public source tree leaves the file out (make public-tree) and still builds, without the image; with the brand switch off the
 *  build resolves it to null (vite.config.ts noNeo4jLogo). */
const neo4jLogo = Object.values(import.meta.glob<string>('./logos/neo4j-logo.svg', { query: '?no-inline', import: 'default', eager: true }))[0];
/** The height of both tier-1 logos in "Credits and stack", in px: the Relate lockup and the Neo4j logo (its own 677.5 by 242.4 proportions, so 115 wide). */
export const CREDIT_LOGO_HEIGHT = 41;
const NEO4J_LOGO_WIDTH = Math.round(CREDIT_LOGO_HEIGHT * (677.5 / 242.4));

// Loaded after the first paint and never in the way of the ask control (Q3). The fallback keeps the hero's box, so nothing moves when it lands.
const LazyHero = lazy(() => import('../../home-hero').then((m) => ({ default: m.HomeHero })));
const HeroBox = () => <div class="landing-hero landing-hero-wait" data-hero-slot="waiting" aria-hidden="true" />;

type Load<T> = { state: 'loading' } | { state: 'failed' } | { state: 'ready'; value: T };

/** Health, and the first recorded answer that has a chain and a query (no question is asked here). R1 S6: the door's own examples when it has
 *  them (the demo door: the worked example, demo-owners.json), else the replays the backend keeps (the hand-made example). So the example
 *  waits for Health; a failed Health means the hand-made one. `demo` is true when the example is the demo store's worked example. */
function useLanding(backend: Backend) {
  const [health, setHealth] = useState<Load<Health>>({ state: 'loading' });
  const [answer, setAnswer] = useState<Load<{ data: DiagramData; demo: boolean }>>({ state: 'loading' });
  useEffect(() => {
    let live = true;
    const asked = backend.health();
    asked.then((h) => live && setHealth({ state: 'ready', value: h }), () => live && setHealth({ state: 'failed' }));
    void backend.graph().catch(() => {}); // Explore's warm-up only (FX0-T3: one load, kept by the door); nothing on Home reads it
    (async () => {
      try {
        const own = demoExamplesFor(await asked.catch(() => null));
        const index = own ?? await backend.replays();
        for (const item of index.items) {
          const data = diagramData(await backend.replay(item.id));
          if (data) { if (live) setAnswer({ state: 'ready', value: { data, demo: !!own } }); return; }
        }
        throw new Error('no recorded answer with a chain');
      } catch {
        if (live) setAnswer({ state: 'failed' });
      }
    })();
    return () => { live = false; };
  }, [backend]);
  return { health, answer };
}

export interface LandingProps {
  /** False draws the hero as its still only (the Q3 seam: #/?hero=off, so the runner can compare live against still). Default true. */
  hero?: boolean;
  /** Where a question goes. Default: the Explore address with the question in it. */
  navigate?: (hash: string) => void;
  repoUrl?: string | null;
}

const goTo = (hash: string) => { if (typeof window !== 'undefined') window.location.hash = hash; };
const p = P.landing;

export function Landing({ hero = true, navigate = goTo, repoUrl = PUBLIC_REPO }: LandingProps) {
  const backend = useBackend();
  const theme = useTheme();
  const [text, setText] = useState('');
  const { health, answer } = useLanding(backend);
  // R1 S6: only the demo store's worked example runs live, only on the site build (the local app's door runs Relate itself), and only once the
  // diagram reports it in view; the hand-made example never starts Relate and keeps its hand-made label
  const [inView, setInView] = useState(false);
  const demo = answer.state === 'ready' && answer.value.demo;
  const runs = demo && TARGET === 'site';
  const run = useHomeRun(runs && inView, runs && health.state === 'ready' ? health.value : null);
  const hub = useMemo(() => createActionHub({ graph: null, hasGraph: false, base: EMPTY_SYNC }), []);
  // FX0-T6 (Orbit ruling): from Enter until Explore paints, the field looks pressed. Explore's first render can be one long task (the graph
  // warm-up, 0.35 s here and about 1.8 s on a slow phone), and nothing set in that task would be painted. So the busy state is set in the
  // Enter task, and the address changes inside the next frame's callback: that frame paints the busy field, then the hand-over runs.
  const [sent, setSent] = useState(false);
  const sending = useRef(false);
  const pending = useRef<{ frame?: number; timer?: ReturnType<typeof setTimeout> }>({});
  useEffect(() => () => {
    const p = pending.current;
    if (p.frame !== undefined && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(p.frame);
    if (p.timer !== undefined) clearTimeout(p.timer);
  }, []);
  const ask = () => {
    const q = text.trim();
    if (!q || sending.current) return;
    sending.current = true;
    setSent(true);
    const hand = () => {
      pending.current.frame = undefined;
      navigate(`#/explore?ask=${encodeURIComponent(q)}`);
      // the field is not left filled behind the page it opened. It clears in a later task: the hand-over (the hashchange, already queued) runs
      // first, so the field never shows un-pressed or empty before Explore paints.
      pending.current.timer = setTimeout(() => {
        pending.current.timer = undefined;
        sending.current = false;
        setSent(false);
        setText((t) => (t.trim() === q ? '' : t));
      }, 0);
    };
    if (typeof requestAnimationFrame === 'function') pending.current.frame = requestAnimationFrame(hand);
    else hand();
  };
  const real = health.state === 'ready' && isRealStore(health.value);
  // the example heading: the diagram draws it at the left of its top row, beside the label and Replay
  const head = (
    <>
      <p class="landing-kicker" data-credit-line="">
        <span>{p.how.kicker}</span>
      </p>
      <h2 class="page-section-title landing-how-title" id="section-how">{p.how.title}</h2>
    </>
  );
  const pair = <Pair real={real} navigate={navigate} />;

  return (
    <main class="landing" data-route="landing" data-door={real ? 'real' : 'demo'}>
      <section class="landing-hero-section" data-section="hero" aria-labelledby="landing-headline">
        <div class="landing-hero-copy">
          {/* HERO-LOCKUP, F4: VEIL and the text credit, one line above all hero text (no Relate logo here) */}
          <HeroLockup />
          {/* TODO-COPY: interim sub (G1b-copy, demo sub b); the owner picks at G1b. The headline is settled (Orbit default, 3 Dec). */}
          {/* RV42: the text zone. It is exactly as big as the headline, the sub line and the field together, and it takes the pointer, so no node behind the words can be hovered or dragged. */}
          <div class="landing-hero-zone" data-hero-zone="">
            <h1 class="landing-headline" id="landing-headline">{p.headline}</h1>
            <p class="landing-sub">{real ? p.sub : p.subDemo}</p>
            <p class="landing-data-label" data-data-label="tag">{P.data_label.tag}</p>
            <div class="landing-ask" role="search" aria-label={p.askLabel}>
              <AskBox value={text} onInput={setText} onSubmit={ask} placeholder={real ? undefined : p.askPlaceholderDemo} busy={sent} />
            </div>
          </div>
        </div>
        <div class="landing-hero-frame">
          <Suspense fallback={<HeroBox />}>
            <LazyHero theme={theme} live={hero} className="landing-hero" />
          </Suspense>
        </div>
      </section>

      {/* HOME-FIX 2: the official Relate lockup, small, in the band right under the hero; never taller than the VEIL mark above (LOCKUP.veil). */}
      {PARTNER_MARK ? (
        <div class="landing-strip" data-section="relate-strip">
          <RelateLogo mark={PARTNER_MARK} height={STRIP_LOGO_HEIGHT} />
        </div>
      ) : null}

      <section class="landing-how" data-section="how" aria-labelledby="section-how">
        <div class="landing-how-in">
          {answer.state === 'ready' ? (
            <Diagram data={answer.value.data} real={real} health={health.state === 'ready' ? health.value : null} hub={hub} head={head} aside={pair}
              run={demo ? run : undefined} onInView={() => setInView(true)} />
          ) : (
            <>
              <div class="landing-how-head">{head}</div>
              {answer.state === 'loading' ? <p class="landing-note" role="status">{p.how.waiting}</p> : null}
              {answer.state === 'failed' ? <p class="landing-note" role="status">{p.how.failed}</p> : null}
              {pair}
            </>
          )}
        </div>
      </section>

      <Section id="credits" title={p.credits.title}>
        <ul class="landing-tier1">
          <li class="landing-t1" data-credit="relate">
            <span class="landing-t1-mark" data-slot="partner-mark">
              {PARTNER_MARK ? <span class="landing-t1-lockup" data-lockup="relate"><RelateLogo mark={PARTNER_MARK} height={CREDIT_LOGO_HEIGHT} cls="landing-t1-logo" /></span> : null}
            </span>
            <span class="landing-t1-text">
              <a class="page-link landing-t1-name" href={CREDIT_URL} rel="noopener noreferrer">{p.credits.relate}</a>
              <span class="landing-t1-body">{real ? p.credits.relateBody : p.credits.relateBodyDemo}</span>
            </span>
          </li>
          <li class="landing-t1" data-credit="neo4j">
            {/* owner #995: the official Neo4j logo, in the slot and at the height of the Relate lockup above it; decorative, the name under it says it */}
            <span class="landing-t1-mark" data-slot="neo4j-mark">
              {PARTNER_MARK && neo4jLogo ? (
                <span class="landing-t1-backing">
                  <img class="landing-t1-neo4j" data-logo="neo4j" src={neo4jLogo} width={NEO4J_LOGO_WIDTH} height={CREDIT_LOGO_HEIGHT} alt="" />
                </span>
              ) : null}
            </span>
            <span class="landing-t1-text">
              <a class="page-link landing-t1-name" href={NEO4J_URL} rel="noopener noreferrer">{p.credits.neo4j}</a>
              <span class="landing-t1-body">{p.credits.neo4jBody}</span>
            </span>
          </li>
        </ul>
        <h3 class="landing-stack-title">{p.credits.stackTitle}</h3>
        <WallGroupView group="page" lead={p.credits.stackLead} />
        <WallGroupView group="tools" lead={p.credits.stackTools} />
        <p class="landing-fine" data-logos-line="">{p.credits.logosLine}</p>
        <p class="landing-fine">{p.credits.fonts}</p>
        {repoUrl ? <p><a class="page-link" data-link="repo" href={repoUrl} rel="noopener noreferrer">{p.credits.repo}</a></p> : null}
      </Section>
    </main>
  );
}

/** The strip's logo height in px: well under the VEIL mark (LOCKUP.veil, 56). */
export const STRIP_LOGO_HEIGHT = Math.min(24, LOCKUP.veil);

function WallGroupView({ group, lead }: { group: WallGroup; lead: string }) {
  const items = WALL.filter((w) => w.group === group);
  return (
    <div class="landing-wall-group" data-wall={group}>
      <p class="landing-wall-lead">{lead}</p>
      <ul class="landing-wall">
        {items.map((w) => <WallTile key={w.pkg} item={w} />)}
      </ul>
    </div>
  );
}

function WallTile({ item }: { item: WallItem }) {
  return (
    <li class="landing-tile" data-stack={item.pkg} data-logo={item.logo ? item.logo.file : item.wordmark ? 'wordmark' : undefined}>
      <span class="landing-tile-art" aria-hidden="true">
        {item.logo ? <img class="landing-tile-logo" src={item.logo.src} alt="" width={item.logo.width} height={item.logo.height} /> : null}
        {item.wordmark ? <span class="landing-tile-wordmark">{item.name}</span> : null}
      </span>
      <span class="landing-tile-line">
        <span class="landing-tile-name">{item.name}</span>
        {item.licence ? <span class="landing-tile-licence">{item.licence}</span> : null}
      </span>
    </li>
  );
}

/**
 * "Your turn": the V and Archie side by side, then the "Talk to VEIL" button, in the room under the first four steps of the ownership example
 * (RV5). The V is awake (RV6): while the panel is on screen it loops through its poses (all but the worried error one), one change every 3 s; it is decorative here, so the whole figure is hidden from screen readers (vLoop.ts); under reduced
 * motion it holds one still pose; off screen the loop and every animation stop. Hovering or focusing the button makes it listen, pressing it
 * makes it think. The second figure is the Landing's own Archie (`landingPersona()`, the laptop pose; the chat avatar is a different pose): with the brand switch on that is Archie, one official still
 * image that never moves; with it off it is the V itself, so the V sits alone and centred. The pairing is visual only: no words say anyone
 * checks or approves the answers.
 */
function Pair({ real, navigate }: { real: boolean; navigate: (hash: string) => void }) {
  const mate = landingPersona();
  const [calm, setCalm] = useState(false);
  const [box, setBox] = useState<HTMLElement | null>(null);
  const [hold, setHold] = useState<Pose | null>(null);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const q = window.matchMedia('(prefers-reduced-motion: reduce)');
    const on = () => setCalm(q.matches);
    on();
    q.addEventListener?.('change', on);
    return () => q.removeEventListener?.('change', on);
  }, []);
  const { pose, mode } = useVLoop(box, calm, hold);
  const listen = () => setHold(poseById('listening'));
  const rest = () => setHold(null);
  const go = (e: Event) => { e.preventDefault(); setHold(poseById('thinking')); navigate('#/explore'); };
  const solo = mate.kind !== 'static';
  // The V aims with the layout box (mascot/aim.ts). The server render and any real page have what it needs; a DOM with no layout engine
  // (no Element class, such as the test DOM) gets the same box, empty, so nothing asks for a layout that is not there.
  const canDraw = typeof window === 'undefined' || typeof Element !== 'undefined';
  return (
    <div class="landing-pair" data-section="pair" role="group" aria-labelledby="section-pair" data-loop={mode} ref={setBox as never}>
      <div class="landing-pair-in">
        <DecoNodes surface="pair" />
        <DecoNodes surface="pair-tall" />
        <div class="landing-pair-stage" data-pair={solo ? 'solo' : 'pair'}>
          <span class="landing-pair-spot" aria-hidden="true" />
          <span class="landing-pair-v" data-pose={pose.id} aria-hidden="true">
            {canDraw ? <Mascot state={pose.state} variant={pose.variant ?? null} persona="v" size={96} reducedMotion={calm} still={mode === 'paused'} status={false} side="right" /> : <span class="landing-pair-box" data-persona="v" />}
          </span>
          {mate.kind === 'static' ? (
            <span class="landing-pair-mate"><img class="landing-pair-img" src={mate.src} alt={mate.alt} width={96} height={96} /></span>
          ) : null}
        </div>
        <div class="landing-pair-copy">
          <h2 class="page-section-title" id="section-pair">{p.pair.title}</h2>
          <p class="landing-pair-body">{real ? p.pair.body : p.pair.bodyDemo}</p>
          <a class="landing-cta" href="#/explore" data-control="talk" onClick={go} onMouseEnter={listen} onMouseLeave={rest} onFocus={listen} onBlur={rest}>
            <span>{p.pair.cta}</span>
            <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M3 8h10M9 4l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" /></svg>
          </a>
        </div>
      </div>
    </div>
  );
}
