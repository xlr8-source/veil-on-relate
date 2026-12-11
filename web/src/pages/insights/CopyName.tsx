// OWNER-1019 B: the copy button beside the selected company's name (Insights > Ranked list > Selected company). A press puts the name exactly as the list holds it on the clipboard, so the owner can paste
// it into Trace. The tooltip is the page's own (tips.ts reads `data-tip`, on hover and on keyboard focus); it says "Copy name", then "Copied" for a moment. The icon turns from copy to check for the same
// moment, and a status line says it to a screen reader (the tooltip is hidden from them). A clipboard that is missing or refuses is said too: "Copied" is never shown for a copy that did not happen.
import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { W } from './charts';
import { Icon } from './icons';

/** How long "Copied" (or "Copy unavailable") stays before the button is "Copy name" again, ms. */
export const COPIED_MS = 1600;

type Say = 'idle' | 'copied' | 'failed';

export function CopyName({ name }: { name: string }): JSX.Element {
  const [say, setSay] = useState<Say>('idle');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; if (timer.current) clearTimeout(timer.current); }, []);
  const show = (next: Say): void => {
    if (!alive.current) return;
    setSay(next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setSay('idle'), COPIED_MS);
  };
  const copy = (): void => {
    let write: Promise<void> | undefined;
    try { write = typeof navigator === 'undefined' ? undefined : navigator.clipboard?.writeText(name); } catch { write = undefined; }
    if (!write) { show('failed'); return; }
    write.then(() => show('copied'), () => show('failed'));
  };
  const tip = say === 'copied' ? W.pane.copied : say === 'failed' ? W.pane.copyFailed : W.pane.copy;
  return (
    <>
      <button type="button" class="ins-copy" data-copy-name="" data-copied={say === 'copied' ? '' : undefined} data-tip={tip} aria-label={W.pane.copy} onClick={copy}>
        <Icon name={say === 'copied' ? 'check' : 'copy'} />
      </button>
      <span class="ins-copy-status" role="status">{say === 'idle' ? '' : tip}</span>
    </>
  );
}
