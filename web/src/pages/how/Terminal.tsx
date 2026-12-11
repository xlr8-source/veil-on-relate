// The terminal block (owner #695): commands shown as code in a terminal frame, the way a shell shows them. A row is a comment line (what the
// command does), the prompt and the command, then the line to expect, when there is one. Every command has its own Copy button: a real
// button, so the keyboard reaches it; it says "Copied" for a moment, or "Copy failed" when the browser refuses, and a status line says the
// same to a screen reader. The frame is the theme's terminal (theme/tokens.css --relate-term-*), dark in both themes.
import { useEffect, useRef, useState } from 'preact/hooks';
import { readMs } from '../../genui/motion';
import { H } from './strings';
import './terminal.css';

export interface TermRow {
  /** Exactly what is copied and shown after the prompt. */
  command: string;
  /** What it does: drawn as a shell comment over the command. */
  detail?: string;
  /** A line the command prints, with the words that say which line it is ("Last line"). */
  output?: string;
  outputLabel?: string;
}

type Tint = 'env' | 'program' | 'flag' | 'arg' | 'text';

/** A command cut into tinted parts: leading NAME=value pairs, the program, flags, and the rest. Joined, the parts are the command again. */
export function tintCommand(command: string): { kind: Tint; text: string }[] {
  let program = false;
  return command.split(/(\s+)/).filter((text) => text !== '').map((text) => {
    if (/^\s+$/.test(text)) return { kind: 'text', text };
    if (!program && /^[A-Z_][A-Z0-9_]*=/.test(text)) return { kind: 'env', text };
    if (!program) { program = true; return { kind: 'program', text }; }
    return { kind: text.startsWith('-') ? 'flag' : 'arg', text };
  });
}

async function copyText(text: string): Promise<boolean> {
  try {
    const clipboard = typeof navigator !== 'undefined' ? navigator.clipboard : undefined;
    if (!clipboard?.writeText) return false;
    await clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

type CopyState = 'idle' | 'copied' | 'failed';

function CopyIcon({ done }: { done: boolean }) {
  return (
    <svg class="term-copy-icon" viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">
      {done ? <path d="M4.5 10.5l3.6 3.6L15.5 6.5" /> : (
        <>
          <rect x="7.25" y="7.25" width="9" height="9.5" rx="1.75" />
          <path d="M12.75 4.9V4.5a1.75 1.75 0 0 0-1.75-1.75H5.75A1.75 1.75 0 0 0 4 4.5v7.25a1.75 1.75 0 0 0 1.75 1.75H7" />
        </>
      )}
    </svg>
  );
}

export function Terminal({ title, rows }: { title: string; rows: readonly TermRow[] }) {
  const [copy, setCopy] = useState<{ row: number; state: CopyState }>({ row: -1, state: 'idle' });
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const press = async (row: number, command: string) => {
    const ok = await copyText(command);
    setCopy({ row, state: ok ? 'copied' : 'failed' });
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    // the word stays for the theme's calm period; when the page cannot say how long that is, it goes back when the pointer or focus leaves
    const back = readMs('--cycle-calm');
    if (back !== null) timer.current = setTimeout(() => setCopy({ row: -1, state: 'idle' }), back);
  };
  const settle = () => { if (!timer.current) setCopy({ row: -1, state: 'idle' }); };
  const said = copy.state === 'copied' ? H.runs.copied : copy.state === 'failed' ? H.runs.copyFailed : '';

  return (
    <div class="term" data-terminal="frame">
      <div class="term-bar">
        <span class="term-dots" aria-hidden="true"><i /><i /><i /></span>
        <span class="term-title">{title}</span>
      </div>
      <ul class="term-rows">
        {rows.map((row, i) => {
          const state: CopyState = copy.row === i ? copy.state : 'idle';
          return (
            <li class="term-row" key={row.command}>
              {row.detail ? <p class="term-line term-comment"># {row.detail}</p> : null}
              <div class="term-cmd">
                <p class="term-line">
                  <span class="term-prompt" aria-hidden="true">$</span>
                  <code data-command={row.command}>
                    {tintCommand(row.command).map((part, k) => (part.kind === 'text' ? part.text : <span key={k} class={`tok-${part.kind}`}>{part.text}</span>))}
                  </code>
                </p>
                <button
                  type="button" class="term-copy" data-control="copy-command" data-copy-state={state} aria-label={`${H.runs.copy} ${row.command}`}
                  onClick={() => { void press(i, row.command); }} onBlur={settle} onMouseLeave={settle}
                >
                  <CopyIcon done={state === 'copied'} />
                  <span class="term-copy-word">{state === 'copied' ? H.runs.copied : state === 'failed' ? H.runs.copyFailed : H.runs.copy}</span>
                </button>
              </div>
              {row.output ? (
                <p class="term-line term-out">{row.outputLabel ? <span class="term-note">{row.outputLabel}</span> : null}{' '}<span class="term-pass">{row.output}</span></p>
              ) : null}
            </li>
          );
        })}
      </ul>
      <span class="term-sr" role="status" aria-live="polite">{said}</span>
    </div>
  );
}
