import { useEffect, useRef, useState } from 'preact/hooks';
import type { CypherBlock, CypherQuery } from '../contracts/ui';
import { Card, Part } from './card';
import { useGenUi } from './context';
import { tokenizeCypher } from './cypher';
import { readMs } from './motion';
import { fill, T } from './strings';

type CopyState = 'idle' | 'copied' | 'failed';

function Code({ text }: { text: string }) {
  return (
    <pre class="gu-code">
      <code data-code="">
        {tokenizeCypher(text).map((t, i) => (t.kind === 'text' ? t.text : <span key={i} class={`cy-${t.kind}`}>{t.text}</span>))}
      </code>
    </pre>
  );
}

function Params({ q }: { q: CypherQuery }) {
  const entries = Object.entries(q.params);
  if (entries.length === 0) return null;
  return (
    <dl class="gu-params">
      {entries.map(([k, v]) => {
        const cut = q.params_cut.find((p) => p.key === k);
        const shown = Array.isArray(v) ? v.length : null;
        return (
          <div key={k} class="gu-param">
            <dt>{k}</dt>
            <dd>
              {typeof v === 'string' ? v : JSON.stringify(v)}
              {cut && shown !== null ? <span class="gu-param-cut">{fill(T.cypher.list_cut, { shown, total: cut.total })}</span> : null}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

/** Two sheets, one in front of the other: the copy mark. After a copy it becomes a tick. */
function CopyIcon({ done }: { done: boolean }) {
  return (
    <svg class="gu-icon" viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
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

/** The Cypher is always shown (owner E8): no fold, no Show or Hide control. The one control here is the copy icon. */
export function CypherBlockView({ c, index }: { c: CypherBlock; index: number }) {
  const { hub, relate } = useGenUi();
  const [copy, setCopy] = useState<CopyState>('idle');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const doCopy = async () => {
    const ok = await hub.copy(c.copy_text);
    setCopy(ok ? 'copied' : 'failed');
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    // how long the word stays: the calm period of the theme. If the page cannot say, script invents no time: the word
    // goes back when the pointer or focus leaves the button instead.
    const back = readMs('--cycle-calm');
    if (back !== null) timer.current = setTimeout(() => setCopy('idle'), back);
  };
  const settle = () => { if (!timer.current) setCopy('idle'); };
  const none = c.none_reason === 'restored_view' ? T.cypher.none_restored_view : c.none_reason === 'no_rows' ? T.cypher.none_no_rows : null;
  const canCopy = c.copy_text !== '' && c.queries.length > 0;
  // The accessible name is always "Copy Cypher"; the tooltip tells the state, and the status line below announces the result.
  const tip = copy === 'copied' ? T.copied : copy === 'failed' ? T.copyFailed : T.copyCypher;
  return (
    <Card
      kind="cypher_block" id={c.key} title={c.title} index={index} truncated={c.truncated} parts={3} source={false}
      aside={canCopy ? (
        <span class="gu-card-tools">
          <button
            type="button" data-control="copy" data-copy-state={copy} class={`gu-icon-btn gu-copy is-${copy}`} aria-label={T.copyCypher} title={tip}
            onClick={doCopy} onBlur={settle} onMouseLeave={settle}
          >
            <CopyIcon done={copy === 'copied'} />
          </button>
        </span>
      ) : null}
    >
      {relate ? <Part n={2} tag="p" class="gu-relate" data-relate="">{relate.label ?? fill(T.cypher.relate_line, { ms: relate.ms })}</Part> : null}
      <Part n={2} class="gu-queries">
        {c.queries.map((q, qi) => (
          <div key={`${qi}-${q.name}`} class="gu-query" data-query={q.name}>
            <div class="gu-query-head">
              <span class="gu-query-name">{q.name}</span>
              <span class="gu-chip">{T.originNames[q.origin] ?? q.origin}</span>
              {q.count > 1 ? <span class="gu-query-count">{fill(T.cypher.queries_count, { count: q.count })}</span> : null}
            </div>
            <Code text={q.text} />
            <Params q={q} />
          </div>
        ))}
        {none ? <p class="gu-none" data-none={c.none_reason}>{none}</p> : null}
        {c.shaping.map((s, i) => <p key={i} class="gu-shaping">{s}</p>)}
      </Part>
      <span class="gu-sr-only" aria-live="polite" role="status">{copy === 'copied' ? T.copied : copy === 'failed' ? T.copyFailed : ''}</span>
    </Card>
  );
}
