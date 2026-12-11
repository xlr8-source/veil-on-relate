// The Run on Relate element (N-REL, PAGES-P2u). One component, one marker `[data-run-on-relate]`, the same place on every analytic card.
// The rail shows the summary line (capability, rows, time), the state and the whole Cypher with its parameters. What Relate did and what was
// checked is the footnote RunHow, which BlockFrame puts in the data column (Orbit P2U-SPACE), so a short block leaves no hole.
// Orbit PAGES-UX Q1: the full Cypher is always visible. No Details or Show toggle, no inner scroll, no expanded state.
// Every word comes from ui_text.json `analytics.run_on_relate` by key. Numbers come from the RelateRun only.
import { useEffect, useRef, useState } from 'preact/hooks';
import type { JsonObject } from '../../../contracts/common';
import type { RelateRun } from '../../../analytics';
import { A, fill, msText, rowsText } from '../../../analytics/text';
import { tokenizeCypher } from '../../../genui/cypher';
import { readMs } from '../../../genui/motion';
import './analytics.css';

const R = A.run_on_relate;

/** The slow-query limit the build recorded against (SLOW_MS in the build, 2000). The not-run sentence prints it in seconds. A page may pass the build's own. */
export const SLOW_MS = 2000;

export interface RunCopy { chip: string; chipSr: string; facts: string; sentence: string }

/**
 * The one place that turns a run's state into words. Everything the element says about a state is chosen here.
 * "in this tab" and "Live" are reachable only from the `live` branch.
 */
export function runCopy(run: RelateRun, slowMs: number = SLOW_MS): RunCopy {
  const capability = R.capability[run.capability].label;
  const chip = R.state[run.state];
  const chipSr = R.state_sr[run.state];
  switch (run.state) {
    case 'not_built':
      return { chip, chipSr, facts: fill(R.facts_not_built, { capability }), sentence: R.not_built };
    case 'not_run':
      return { chip, chipSr, facts: fill(R.facts_not_run, { capability }), sentence: fill(R.not_run_too_slow, { limit: Math.round(slowMs / 1000) }) };
    case 'recorded':
    case 'live': {
      // A run with a state of recorded or live always has its numbers: the parsers guarantee it. A blank would be a lie, so this throws instead.
      if (run.rows === null || run.ms === null || run.relate === null) throw new Error(`a ${run.state} run needs rows, ms and relate`);
      const values = { relate: run.relate, rows: rowsText(run.rows), ms: msText(run.ms) };
      const facts = fill(R.facts_recorded, { capability, rows: rowsText(run.rows), ms: msText(run.ms) });
      // RELATE_TAB_WIRED plugs in here (S2 sec 6): when the tab runtime is wired, a run that came from it arrives as state live with where 'tab'.
      // Nothing else changes in this file. Until then no run has where 'tab', so the tab sentence is never reached.
      const sentence = run.state === 'recorded' ? fill(R.recorded, values) : fill(run.where === 'tab' ? R.live_tab : R.live_local, values);
      return { chip, chipSr, facts, sentence };
    }
  }
}

/** Three nodes on one path: the element's own mark. Not a logo, no brand asset. */
function PathGlyph() {
  return (
    <svg class="ror-glyph" viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
      <path d="M5 14.5 L10 5.5 L15 14.5" />
      <circle cx="5" cy="14.5" r="2" fill="var(--relate-soft)" />
      <circle cx="10" cy="5.5" r="2" fill="var(--relate-soft)" />
      <circle cx="15" cy="14.5" r="2" fill="var(--relate-soft)" />
    </svg>
  );
}

/** Two sheets, one in front of the other: the copy mark. After a copy it becomes a tick. */
function CopyIcon({ done }: { done: boolean }) {
  return (
    <svg class="ror-icon" viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
      {done ? (
        <path d="M4.5 10.5l3.6 3.6L15.5 6.5" />
      ) : (
        <>
          <rect x="7.25" y="7.25" width="9" height="9.5" rx="1.75" />
          <path d="M12.75 4.9V4.5a1.75 1.75 0 0 0-1.75-1.75H5.75A1.75 1.75 0 0 0 4 4.5v7.25a1.75 1.75 0 0 0 1.75 1.75H7" />
        </>
      )}
    </svg>
  );
}

type CopyState = 'idle' | 'copied' | 'failed';

async function writeClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator === 'undefined' || !navigator.clipboard) return false;
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

const paramText = (v: unknown): string => (typeof v === 'string' ? v : JSON.stringify(v));

function Params({ params }: { params: JsonObject }) {
  const entries = Object.entries(params);
  if (entries.length === 0) return null;
  return (
    <dl class="ror-params" role="group" aria-label={R.params_label}>
      {entries.map(([k, v]) => (
        <div key={k} class="ror-param"><dt>${k}</dt><dd>{paramText(v)}</dd></div>
      ))}
    </dl>
  );
}

export function RunOnRelate({ run, title, slowMs = SLOW_MS }: { run: RelateRun; title: string; slowMs?: number }) {
  const [copy, setCopy] = useState<CopyState>('idle');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const words = runCopy(run, slowMs);
  const hasQuery = run.query.text !== '';

  const doCopy = async () => {
    const ok = await writeClipboard(run.query.text);
    setCopy(ok ? 'copied' : 'failed');
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    // The word stays for the calm period of the theme. If the page cannot say how long, it goes back when the pointer or focus leaves instead.
    const back = readMs('--cycle-calm');
    if (back !== null) timer.current = setTimeout(() => setCopy('idle'), back);
  };
  const settle = () => { if (!timer.current) setCopy('idle'); };
  const tip = copy === 'copied' ? R.copy.done : copy === 'failed' ? R.copy.failed : R.copy.label;

  return (
    <div class="ror" role="group" aria-label={fill(R.group_label, { title })} data-run-on-relate="" data-state={run.state}>
      <div class="ror-head">
        <PathGlyph />
        <span class="ror-name">{R.name}</span>
        <span class={`ror-chip is-${run.state}`} data-chip={run.state}>
          <span aria-hidden="true">{words.chip}</span>
          {/* The recorded sentence already opens with these words, so a screen reader is told once. */}
          {words.sentence.startsWith(words.chipSr) ? null : <span class="ror-sr">{words.chipSr}</span>}
        </span>
        {hasQuery ? (
          <button
            type="button" class={`ror-copy is-${copy}`} data-control="copy" data-copy-state={copy} aria-label={R.copy.label} title={tip}
            onClick={doCopy} onBlur={settle} onMouseLeave={settle}
          >
            <CopyIcon done={copy === 'copied'} />
          </button>
        ) : null}
      </div>
      <p class="ror-facts" data-facts=""><span class="ror-sr">{R.capability_prefix}</span>{words.facts}</p>
      <p class="ror-sentence">{words.sentence}</p>
      {hasQuery ? (
        <div class="ror-term" data-term="">
          <div class="ror-term-bar"><span class="ror-term-id">{run.query.name}</span><span class="ror-term-tag">{R.readonly_tag}</span></div>
          <pre class="ror-code"><code data-code="">
            {tokenizeCypher(run.query.text).map((t, i) => (t.kind === 'text' ? t.text : <span key={i} class={`ror-cy-${t.kind}`}>{t.text}</span>))}
          </code></pre>
          <Params params={run.query.params} />
        </div>
      ) : null}
      <span class="ror-sr" role="status" aria-live="polite">{copy === 'copied' ? R.copy.done : copy === 'failed' ? R.copy.failed : ''}</span>
    </div>
  );
}

/**
 * The "How Relate got this" footnote (Orbit P2U-SPACE): the capability line, what the page did with the rows, and the Checked line.
 * It sits in the data column under the data. It is not a Run on Relate element and carries no marker the page tests count.
 * It says how Relate got the rows, so it renders only where Relate returned rows: state recorded or live. In not_run and not_built nothing was
 * returned, so nothing is rendered (the rail sentence already says why). The Checked line compares with the recorded Relate rows, so it follows.
 */
export function RunHow({ run }: { run: RelateRun }) {
  if (run.state !== 'recorded' && run.state !== 'live') return null;
  const cap = R.capability[run.capability];
  const checked = run.matches === 'checked';
  return (
    <div class="ab-how" data-run-how="">
      <h3 class="ab-how-title">{R.how_title}</h3>
      <dl class="ab-how-list">
        <div><dt>{R.capability_label}</dt><dd>{cap.line}</dd></div>
        {run.shaping.length > 0 ? (
          <div><dt>{R.shaping}</dt><dd><ol class="ror-steps">{run.shaping.map((s, i) => <li key={i}>{s}</li>)}</ol></dd></div>
        ) : null}
        {checked ? <div><dt>{R.checked_label}</dt><dd>{R.matches_checked}</dd></div> : null}
      </dl>
    </div>
  );
}
