import type { Notice } from '../contracts/ui';
import { Part } from './card';
import { T } from './strings';
import './genui.css';

/** The first sentence, and what follows it. A reply with one sentence has no rest. */
function firstSentence(text: string): [string, string] {
  const m = /^(.+?[.!?])(?:\s+(.*))?$/s.exec(text.trim());
  return m ? [m[1]!, m[2] ?? ''] : [text, ''];
}

export function NoticeView({ c, index }: { c: Notice; index: number }) {
  const [lead, rest] = c.level === 'refused' ? firstSentence(c.text) : [c.text, ''];
  return (
    <div
      class={`gu-notice is-${c.level}`} data-genui-card="" data-kind="notice" data-key={c.key} data-level={c.level} data-code={c.code}
      role={c.level === 'error' ? 'alert' : 'status'}
      style={{ '--card': String(Math.min(index, 4)) }}
    >
      {c.level === 'refused' ? (
        <Part n={1}>
          <p class="refusal-line">{lead}</p>
          {rest ? <p class="gu-notice-text">{rest}</p> : null}
        </Part>
      ) : (
        <Part n={1} class="gu-notice-row">
          <span class="gu-notice-mark" aria-hidden="true">{c.level === 'error' ? '!' : 'i'}</span>
          <p class="gu-notice-text">{lead}</p>
        </Part>
      )}
    </div>
  );
}

/** What stands in for a part that is not known or could not be drawn. Calm, never an error screen. */
export function PlaceholderNotice({ id, index, unknown, broken }: { id: string; index: number; unknown?: string; broken?: string }) {
  return (
    <div
      class="gu-notice is-info" data-genui-card="" data-kind="notice" data-key={id} data-level="info" data-code="unshown"
      data-unknown={unknown} data-broken={broken} role="status" style={{ '--card': String(Math.min(index, 4)) }}
    >
      <Part n={1} class="gu-notice-row">
        <span class="gu-notice-mark" aria-hidden="true">i</span>
        <p class="gu-notice-text">{T.unknownPart}</p>
      </Part>
    </div>
  );
}
