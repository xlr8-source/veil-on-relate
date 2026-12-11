// How it works (owner #694: a product page, not a text file). A hero whose drawing is the page's own subject, the three places Relate runs,
// joined as a chain. Each node jumps to its station. Then "Run it yourself" as a terminal with a Copy button per command and the Trace steps beside
// a sketch of the Trace pane whose callouts carry the step numbers. The numbers tiles use the site facts.
import type { JSX } from 'preact';
import { SITE_FACTS } from 'virtual:site-facts';
import { TILE_ART } from '../about/art';
import { Node } from '../about/marks';
import { modeHref } from '../explore/modes';
import { L } from '../shared/layoutStrings';
import { RUN_COMMANDS } from './commands';
import { H } from './strings';
import { Terminal, type TermRow } from './Terminal';
import './how.css';

const number = new Intl.NumberFormat('en');
const megabytes = new Intl.NumberFormat('en', { maximumFractionDigits: 1 });

const STATIONS = ['build', 'tab', 'terminal'] as const;
type Station = (typeof STATIONS)[number];
const stationId = (s: Station) => `how-${s}`;

/** The file tile's mark: a sheet with a fold. The version tile's mark: a lit node on a chain. */
function FileMark() {
  return <><path class="pg-sheet" d="M8 3H19L25 9V27a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Z" /><path class="pg-link" d="M19 3V9H25" /></>;
}
function VersionMark() {
  return <><path class="pg-chain" d="M5 22 14 12 24 18" /><Node kind="person" x={5} y={22} lit r={3} /><Node kind="holding" x={14} y={12} lit r={3.5} /><Node kind="company" x={24} y={18} lit r={3.5} /></>;
}

function BuildArt() {
  return (
    <div class="how-art how-art-build" aria-hidden="true">
      <span class="how-file">snapshot</span>
      <span class="how-flow" />
      <span class="how-file is-main">relate-demo.rl</span>
      <span class="how-flow is-split" />
      <span class="how-file-pair"><span class="how-file">graph.json</span><span class="how-file">tab pack</span></span>
    </div>
  );
}

function TabArt() {
  return (
    <div class="how-art how-art-tab" aria-hidden="true">
      <div class="how-window">
        <div class="how-window-bar"><span class="how-window-tab" /><span class="how-window-tab is-quiet" /></div>
        <svg class="how-window-graph" viewBox="0 0 240 96" focusable="false">
          <path class="pg-link" d="M28 70 62 30M62 30 104 58M150 26 196 20M150 26 176 72M104 58 92 86" />
          <path class="pg-chain" d="M28 70 104 58 150 26 212 52" />
          <Node kind="company" x={62} y={30} /><Node kind="company" x={196} y={20} /><Node kind="company" x={176} y={72} /><Node kind="person" x={92} y={86} r={4} />
          <Node kind="person" x={28} y={70} lit /><Node kind="holding" x={104} y={58} lit /><Node kind="holding" x={150} y={26} lit /><Node kind="company" x={212} y={52} lit />
        </svg>
        <div class="how-runline"><span class="how-pulse" /><span class="how-bar is-long" /><span class="how-bar" /></div>
      </div>
    </div>
  );
}

/** A shortened transcript of `make verify` with a placeholder for the elapsed time. */
function TerminalArt() {
  return (
    <div class="how-art how-art-terminal" aria-hidden="true" data-art="terminal">
      <div class="how-mini-term">
        <div class="how-mini-bar"><i /><i /><i /></div>
        <div class="how-mini-body">
          <p class="how-term-line"><span class="how-mini-prompt">$</span> make verify</p>
          <p class="how-term-line is-dim">OK</p>
          <p class="how-term-line is-dim">…</p>
          <p class="how-term-line is-pass">Relate elapsed_ms: …</p>
        </div>
      </div>
    </div>
  );
}

/** A sketch of the Trace pane: the mode tabs, the question picks, the sentence with its company, the answer card and the Cypher card. */
function TraceArt() {
  return (
    <div class="how-art how-art-trace" aria-hidden="true">
      <div class="how-pane">
        <div class="how-pane-row how-callout"><span class="how-chip" /><span class="how-chip is-on" /></div>
        <div class="how-pane-row how-callout"><span class="how-tab is-on" /><span class="how-tab" /><span class="how-tab" /><span class="how-tab" /></div>
        <div class="how-pane-card how-callout"><span class="how-bar" /><span class="how-slot" /><span class="how-run" /></div>
        <div class="how-pane-card is-answer how-callout">
          <svg viewBox="0 0 200 20" focusable="false"><path class="pg-chain" d="M10 10H190" /><Node kind="person" x={10} y={10} lit r={5} /><Node kind="holding" x={100} y={10} lit r={5} /><Node kind="company" x={190} y={10} lit r={5} /></svg>
          <span class="how-band"><i /></span>
          <span class="how-bar is-long" />
        </div>
        <div class="how-pane-term how-callout"><span class="how-bar is-kw" /><span class="how-bar is-dim is-long" /><span class="how-bar is-dim" /></div>
      </div>
    </div>
  );
}

const ART: Record<Station, () => JSX.Element> = { build: BuildArt, tab: TabArt, terminal: TerminalArt };

export function How() {
  const { counts, demoFile, makeTargets, relate } = SITE_FACTS;
  const [beforeVersion, afterVersion] = H.engine.tabDetail.split('{relate}');
  const [beforeTab, afterTab] = H.trace.first.split('{tab}');
  const goTo = (id: string, keyboard: boolean) => {
    const card = document.getElementById(id);
    if (!card) return;
    const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    card.scrollIntoView({ behavior: still ? 'instant' : 'smooth', block: 'center' });
    if (keyboard) card.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true });
  };

  const names: Record<Station, string> = { build: H.engine.build, tab: H.engine.tab, terminal: H.engine.terminal };
  const rows: TermRow[] = RUN_COMMANDS.filter(({ target }) => makeTargets.includes(target))
    .map(({ command, detail, lastLine }) => ({
      command, detail,
      ...(lastLine ? { output: lastLine, outputLabel: H.runs.lastLine } : {}),
    }));

  return (
    <main className="shell-main info-page how-page" data-route="how">
      <section class="page-section how-engine" data-section="engine">
        <div class="info-hero" data-how="hero">
          <div class="info-hero-copy">
            <h1 class="info-hero-title">{H.engine.title}</h1>
            <p class="page-section-lead">{H.engine.timing}</p>
          </div>
          <nav class="how-chain" aria-label={H.engine.where}>
            {STATIONS.map((s) => (
              <button key={s} type="button" class="how-hop" data-goto={stationId(s)} onClick={(event) => goTo(stationId(s), event.detail === 0)}>
                <span class="how-hop-node" aria-hidden="true" />
                <span class="how-hop-name">{names[s]}</span>
              </button>
            ))}
          </nav>
        </div>
        <ol class="how-stations" data-how="stations">
          {STATIONS.map((s) => {
            const Art = ART[s];
            return (
              <li key={s} class="how-station" id={stationId(s)} data-station={s}>
                <div class="how-station-copy">
                  <h2 class="how-station-title" tabIndex={-1}>{names[s]}</h2>
                  {s === 'build' ? <p>{H.engine.buildDetail}</p> : null}
                  {s === 'tab' ? (
                    <p>{beforeVersion}<span data-value="relate">{relate}</span>{afterVersion}
                      {makeTargets.includes('insights-check') && <>{' '}{H.engine.tabInsights}{' '}
                        <a class="page-link" href="#/insights">{H.engine.insights}</a>.</>}</p>
                  ) : null}
                  {s === 'terminal' ? <p>{H.engine.terminalDetail}</p> : null}
                </div>
                <Art />
              </li>
            );
          })}
        </ol>
      </section>

      <section class="page-section how-numbers" data-section="numbers">
        <h2 class="page-section-title">{H.numbers.title}</h2>
        <p class="page-section-lead">{H.numbers.lead}</p>
        <ul class="info-tiles">
          <li data-tile="companies">
            <svg class="about-art about-tile-mark" aria-hidden="true" focusable="false" viewBox="0 0 32 32"><TILE_ART.companies /></svg>
            <span class="info-tile-value" data-value="companies">{number.format(counts.companies)}</span>
            <span class="info-tile-label">{H.numbers.companies}</span>
          </li>
          <li data-tile="holdings">
            <svg class="about-art about-tile-mark" aria-hidden="true" focusable="false" viewBox="0 0 32 32"><TILE_ART.holdings /></svg>
            <span class="info-tile-value" data-value="holdings">{number.format(counts.holdings)}</span>
            <span class="info-tile-label">{H.numbers.holdings}</span>
          </li>
          <li data-tile="size">
            <svg class="about-art about-tile-mark" aria-hidden="true" focusable="false" viewBox="0 0 32 32"><FileMark /></svg>
            <span class="info-tile-value" data-value="size">{megabytes.format(demoFile.bytes / 1_000_000)}</span>
            <span class="info-tile-label">{H.numbers.size}</span>
          </li>
          <li data-tile="version">
            <svg class="about-art about-tile-mark" aria-hidden="true" focusable="false" viewBox="0 0 32 32"><VersionMark /></svg>
            <span class="info-tile-value" data-value="version">{relate}</span>
            <span class="info-tile-label">{H.numbers.version}</span>
          </li>
        </ul>
      </section>

      <section class="page-section how-runs" data-section="runs">
        <h2 class="page-section-title">{H.runs.title}</h2>
        <p class="page-section-lead">{H.runs.lead}</p>
        <Terminal title={H.runs.where} rows={rows} />
      </section>

      <section class="page-section how-trace" data-section="trace">
        <h2 class="page-section-title">{H.trace.title}</h2>
        <div class="how-trace-grid">
          <ol class="how-steps">
            <li>{beforeTab}<a class="page-link" href={modeHref('relate')}>{L.explore.tabs.relate}</a>
              {afterTab}</li>
            <li>{H.trace.question}</li>
            <li>{H.trace.company}</li>
            <li>{H.trace.results}</li>
            <li>{H.trace.repeat}</li>
          </ol>
          <TraceArt />
        </div>
      </section>
    </main>
  );
}
