// The filename and file actions share the toolbar button used to upload a Relate file.
import type { JSX } from 'preact';
import { useEffect, useId, useRef, useState } from 'preact/hooks';
import { backToDemo, backToFile, openFile, useByod } from './loaded';
import { BYOD, CLONE_LINE, plain } from './strings';
import '../savecase/saveCase.css';
import './openData.css';

/** Open the file picker. The input is made on the press and never put in the page, so the page holds no file field of its own. */
export function pickFile(): void {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = '.rl,.gz,.jsonl.gz,application/gzip';
  input.addEventListener('change', () => {
    const file = input.files?.[0];
    if (file) void openFile(file);
  }, { once: true });
  input.click();
}

/** A refusal, in one alert. When it holds the fix line (a Relate file saved as Parquet) the line is set as code, with a button that copies it. */
function Problem({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const at = text.indexOf(CLONE_LINE);
  const copy = (): void => {
    void navigator.clipboard?.writeText(CLONE_LINE).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }, () => undefined);
  };
  return (
    <div class="open-data-problem">
      <p class="open-data-error" role="alert" data-byod="error">
        {at < 0 ? text : <>{text.slice(0, at)}<code class="open-data-code" data-byod="fix-command">{CLONE_LINE}</code>{text.slice(at + CLONE_LINE.length)}</>}
      </p>
      {at < 0 ? null : <button type="button" class="open-data-button" data-control="copy-command" onClick={copy}>{copied ? BYOD.copied : BYOD.copy}</button>}
    </div>
  );
}

/** Set when Back to the demo is pressed, taken by the Upload button that is drawn next. `toFile` is the same for Back to the file: the file button takes the focus once the file is open. */
const back = { pressed: false, toFile: false };

/** An arrow rising from a tray: the file goes into the page. Drawn like the Save case icons. */
const UPLOAD_ICON = <path d="M10 13V4.5m0 0L6.5 8M10 4.5L13.5 8M4.5 15.5h11" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />;
const FILE_ICON = <path d="M5.5 3.5h6.25l2.75 2.75v10.25h-9zM11.75 3.5v2.75h2.75" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" />;
/** An arrow turning back: the way to the other source. */
const BACK_ICON = <path d="M8 4.5L4.5 8L8 11.5M4.5 8H11a4 4 0 0 1 0 8H8.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />;
const Icon = ({ d }: { d: JSX.Element }) => <svg class="explore-save-icon" viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" focusable="false">{d}</svg>;

/**
 * The way to the other source (OWNER-985): Back to the demo while a file is open, Back to the file while the demo is shown and a file is kept (Back to the demo no longer throws the
 * upload away). A Save case button like the file button, drawn beside it.
 */
function SourceSwitch() {
  const { busy, loaded, kept } = useByod();
  const self = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!loaded && back.toFile && !busy) { back.toFile = false; self.current?.focus({ preventScroll: true }); }   // the file did not open: the button stays and gets the focus back
  }, [loaded, busy]);
  if (loaded) {
    return (
      <button type="button" class="explore-save-btn" data-control="back-to-demo" ref={self} title={BYOD.back} onClick={() => { back.pressed = true; void backToDemo(); }}>
        <Icon d={BACK_ICON} />
        <span class="explore-save-label">{BYOD.back}</span>
      </button>
    );
  }
  if (kept === null) return null;
  return (
    <button type="button" class="explore-save-btn" data-control="back-to-file" ref={self} disabled={busy} title={BYOD.backToFile(kept, true)} onClick={() => { back.toFile = true; void backToFile(); }}>
      <Icon d={FILE_ICON} />
      <span class="explore-save-label">{BYOD.backToFile(kept)}</span>
    </button>
  );
}

/**
 * The file controls, one group: Upload your .rl file (the file's own name with a Replace file disclosure once one is open), and beside it the way to the other source. One group in both
 * bars. `switchInRow`: the bar has no room for it (Explore's sheet bar on a phone holds five 44 px buttons already), so the page draws it in the row under the bar (OpenData switchInRow).
 */
export function FileControl({ switchInRow = false }: { switchInRow?: boolean }) {
  const { busy, loaded } = useByod();
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const root = useRef<HTMLSpanElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const wasLoaded = useRef(false);
  useEffect(() => { if (!loaded) setOpen(false); }, [loaded]);   // leaving the file closes its disclosure: it must not be open when the file comes back
  useEffect(() => {
    if (loaded) {
      wasLoaded.current = true;
      if (back.toFile && !busy) { back.toFile = false; button.current?.focus({ preventScroll: true }); }   // the pressed button is gone: the file button takes the focus
      return;
    }
    if ((wasLoaded.current || back.pressed) && !busy) {
      wasLoaded.current = false;
      back.pressed = false;
      button.current?.focus({ preventScroll: true });
    }
  }, [loaded, busy]);

  useEffect(() => {
    if (!open || !document.addEventListener) return;
    const closeOutside = (e: Event) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', closeOutside);
    document.addEventListener('focusin', closeOutside);
    return () => {
      document.removeEventListener('pointerdown', closeOutside);
      document.removeEventListener('focusin', closeOutside);
    };
  }, [open]);

  const close = () => {
    setOpen(false);
    button.current?.focus({ preventScroll: true });
  };
  const label = loaded ? plain(loaded.name) : BYOD.open;
  return (
    <span class="open-data-group">
      <span class="open-data-control" ref={root} onKeyDown={(e) => {
        if (e.key !== 'Escape' || !open) return;
        e.preventDefault();
        e.stopPropagation();
        close();
      }}>
        <button
          type="button" class="explore-save-btn" data-control={loaded ? 'file-menu' : 'open-data'}
          ref={button} disabled={!loaded && busy} title={label}
          aria-expanded={loaded ? open : undefined} aria-controls={open && loaded ? menuId : undefined}
          onClick={loaded ? () => setOpen(!open) : pickFile}
        >
          <Icon d={loaded ? FILE_ICON : UPLOAD_ICON} />
          <span class="explore-save-label" aria-live="polite">{label}</span>
        </button>
        {loaded && open ? (
          <span class="open-data-menu" id={menuId}>
            <button type="button" data-control="replace-file" disabled={busy} onClick={() => { close(); pickFile(); }}>{BYOD.replace}</button>
          </span>
        ) : null}
      </span>
      {switchInRow ? null : <SourceSwitch />}
    </span>
  );
}

/** The row under the bar: the status while a file opens and the plain error, and with `switchInRow` the way to the other source. Empty (and not drawn) the rest of the time. */
export function OpenData({ switchInRow = false }: { switchInRow?: boolean }) {
  const s = useByod();
  return (
    <div class="open-data" data-byod="open" data-state={s.loaded ? 'loaded' : s.busy ? 'busy' : 'idle'}>
      {switchInRow ? <SourceSwitch /> : null}
      {s.busy ? <p class="open-data-status" role="status" data-byod="working">{BYOD.working}</p> : null}
      {s.error ? <Problem text={s.error} /> : null}
    </div>
  );
}
