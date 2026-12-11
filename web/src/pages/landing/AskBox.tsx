// The hero's ask box: the neumorphic field of the chat input with a round send button inside it, and no plate behind it (landing.css draws it
// from the shared input tokens). Enter or the button sends. A blank question arms nothing: the button rests quiet (aria-disabled, still
// reachable, as in the chat) and the page does not move. Tab order is the field, then send.
// States on the root (data-state): rest (blank) or typing (text in the field). FX0-T6: `busy` (the question has gone, Explore is on its way)
// puts aria-busy on the root, holds the send button pressed and aria-disabled, and sends nothing more.
import { S } from '../../chat/strings';

export interface AskBoxProps {
  value: string;
  onInput(value: string): void;
  onSubmit(): void;
  placeholder?: string;
  /** The question has gone and Explore is not painted yet (FX0-T6): the field looks pressed and sends nothing. */
  busy?: boolean;
}

const SendArrow = () => (
  <svg class="landing-ask-icon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
    <path d="M12 19V5M6 11l6-6 6 6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
  </svg>
);

export function AskBox({ value, onInput, onSubmit, placeholder, busy = false }: AskBoxProps) {
  const empty = value.trim() === '';
  const submit = () => { if (!empty && !busy) onSubmit(); };
  const ph = placeholder ?? S.placeholder;
  // data-ph repeats the placeholder for landing.css, which draws it with an ellipsis (a focused input shows none of its own)
  return (
    <div class="landing-ask-field" data-ask="field" data-state={empty ? 'rest' : 'typing'} data-ph={ph} aria-busy={busy ? 'true' : undefined}>
      <input
        class="landing-ask-text"
        type="text"
        value={value}
        aria-label={S.fieldLabel}
        placeholder={ph}
        autocomplete="off"
        enterkeyhint="send"
        onInput={(e) => onInput((e.target as HTMLInputElement).value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !(e as KeyboardEvent).isComposing) { e.preventDefault(); submit(); }
        }}
      />
      <button type="button" class="landing-ask-send" data-ask="send" aria-label={S.send} aria-disabled={empty || busy ? 'true' : undefined} onClick={submit}>
        <SendArrow />
      </button>
    </div>
  );
}
