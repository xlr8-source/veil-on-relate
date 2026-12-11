// The "Relate query" button of a card (INSIGHTS-V2-BUILD-DESIGN sec 0.3) and the pop-up it opens: the one Cypher behind the card, with the run line of THIS read under it. The text is the
// read's own `text` (HELPER_TEXTS verbatim, never retyped). The run line has a time only for a live read: the recorded fallback says it is recorded and has none (the R3b rule).
// The pop-up is a native modal <dialog> (INSIGHTS-LIFE, owner #792): it opens over the page instead of growing the card, closes on Esc, on its X and on a click of the backdrop, gives focus back
// to the button that opened it, and locks the page behind it (`html.ins-locked`, insights.css) while it is open. Where a browser has no showModal the dialog is shown with the `open` attribute.
import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { Read } from '../../insights/model';
import { runLine } from '../../insights/run';
import { W } from './charts';

const LOCK = 'ins-locked';
/** The page behind a pop-up does not scroll. The scrollbar it has now goes when overflow is hidden, so its width stays as padding (`--ins-sbw`, insights.css) and nothing shifts. */
function lockPage(): void {
  const root = document.documentElement;
  root?.style?.setProperty('--ins-sbw', `${Math.max(0, window.innerWidth - root.clientWidth) || 0}px`);
  root?.classList.add(LOCK);
}
function unlockPage(): void {
  const root = document.documentElement;
  root?.classList.remove(LOCK);
  root?.style?.removeProperty('--ins-sbw');
}

/** The pop-up of one read. `onClose` is called once however it was closed. */
function QueryDialog({ read, title, onClose, returnTo }: { read: Read<unknown>; title: string; onClose: () => void; returnTo: { current: HTMLElement | null } }): ComponentChildren {
  const ref = useRef<HTMLDialogElement>(null);
  const line = runLine(read);
  // however it is closed: the dialog is closed first (the page behind it is inert until then), focus goes back to the button that opened it, then the state follows
  const finish = (): void => {
    const dlg = ref.current;
    if (dlg && typeof dlg.close === 'function' && dlg.getAttribute('open') !== null) dlg.close();
    unlockPage();
    returnTo.current?.focus();
    onClose();
  };
  const heading = `ins-q-title-${read.query}`;

  // a layout effect: the dialog is opened in the commit that puts it on the page, so there is no moment (a busy tab can make it 60 ms) where its text is there and a key press reaches nothing
  useLayoutEffect(() => {
    const dlg = ref.current;
    if (!dlg) return;
    if (typeof dlg.showModal === 'function') dlg.showModal();
    else dlg.setAttribute('open', '');
    lockPage();
    return () => {
      unlockPage();
      if (typeof dlg.close === 'function' && dlg.getAttribute('open') !== null) dlg.close();
    };
  }, []);

  return (
    <dialog
      class="ins-dialog" ref={ref} data-query-dialog="" aria-labelledby={heading}
      onCancel={(e) => { e.preventDefault(); finish(); }}
      onKeyDown={(e) => {
        // The open-attribute fallback has no native dialog cancel event.
        if (e.key === 'Escape' && typeof ref.current?.showModal !== 'function') { e.preventDefault(); finish(); }
      }}
      onClick={(e) => { if (e.target === ref.current) finish(); }}
    >
      <div class="ins-dialog-body">
        <div class="ins-dialog-head">
          <div>
            <p class="ins-eyebrow">{W.query.toggle}</p>
            <h2 id={heading} data-query-title="">{title}</h2>
          </div>
          <button type="button" class="ins-dialog-x" data-query-close="" aria-label={W.query.close} onClick={finish}>
            <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="M4.5 4.5l9 9M13.5 4.5l-9 9" /></svg>
          </button>
        </div>
        <pre data-cypher="" tabindex={0}>{read.text}</pre>
        {line ? <p class="ins-run-line" data-run-line="">{line}</p> : null}
      </div>
    </dialog>
  );
}

/** A button for a card's foot row and, when open, the pop-up. `title` names the card in the pop-up. */
export function QueryToggle({ read, title }: { read: Read<unknown> | undefined; title?: string }): ComponentChildren {
  const [open, setOpen] = useState(false);
  const opener = useRef<HTMLButtonElement>(null);
  if (!read) return null;
  const close = (): void => setOpen(false);
  return (
    <>
      {read.ranBy === 'recorded' ? <span class="ins-tag" data-recorded-tag="">{W.states.recorded_tag}</span> : null}
      <button type="button" class="ins-link-btn quiet" data-query-toggle="" ref={opener} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(true)}>
        <span>{W.query.toggle}</span>
        <svg class="ins-caret" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 2.5 8 6l-3.5 3.5" /></svg>
      </button>
      {open ? <QueryDialog read={read} title={title ?? W.query.toggle} onClose={close} returnTo={opener} /> : null}
    </>
  );
}
