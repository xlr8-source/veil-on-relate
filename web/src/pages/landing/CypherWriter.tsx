// Text that types itself without moving the page: every character is in the DOM from the start (screen readers and copy get the whole
// text at once), the part not yet "typed" is drawn transparent. So the box keeps its final size, nothing reflows while it types, and
// reduced motion only has to pass `shown` = the full length. The Cypher is the real recorded query, coloured by genui's tokenizeCypher.
import { Fragment } from 'preact';
import { tokenizeCypher } from '../../genui';

type Kind = 'keyword' | 'param' | 'string' | 'number' | 'comment' | 'text';
export interface Run { kind: Kind; text: string; typed: boolean }

/** Cut tokens at `shown` characters: the runs before it are typed, the rest are not. Pure, so the tests can walk it char by char. */
export function splitTyped(tokens: readonly { kind: Kind; text: string }[], shown: number): Run[] {
  const out: Run[] = [];
  let left = Math.max(0, shown);
  for (const t of tokens) {
    if (left >= t.text.length) { out.push({ ...t, typed: true }); left -= t.text.length; continue; }
    if (left > 0) out.push({ kind: t.kind, text: t.text.slice(0, left), typed: true });
    out.push({ kind: t.kind, text: t.text.slice(left), typed: false });
    left = 0;
  }
  return out;
}

/** The caret sits after the last typed character while typing, and is gone when the text is complete. */
function Runs({ runs, caret }: { runs: Run[]; caret: boolean }) {
  const cut = runs.findIndex((r) => !r.typed);
  return (
    <>
      {runs.map((r, i) => (
        <Fragment key={i}>
          {caret && i === cut ? <span class="dg-caret" aria-hidden="true" /> : null}
          <span class={`dg-tok dg-tok-${r.kind}`} data-typed={r.typed ? '' : undefined}>{r.text}</span>
        </Fragment>
      ))}
    </>
  );
}

/** The recorded Cypher, typed out. `shown` is how many characters are typed so far. */
export function CypherWriter({ text, shown }: { text: string; shown: number }) {
  const runs = splitTyped(tokenizeCypher(text), shown);
  const typing = shown > 0 && shown < text.length;
  return (
    <pre class="dg-code" data-cypher-writer="" data-done={shown >= text.length ? '' : undefined}>
      <code><Runs runs={runs} caret={typing} /></code>
    </pre>
  );
}

/** The question, typed into a quiet ask field. Plain text, the same trick: the whole question is in the DOM at once. */
export function QuestionWriter({ text, shown }: { text: string; shown: number }) {
  const runs = splitTyped([{ kind: 'text', text }], shown);
  return (
    <span class="dg-q-text" data-question="">
      <Runs runs={runs} caret={shown < text.length} />
    </span>
  );
}
