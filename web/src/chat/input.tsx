// The chat input: a field, the mic and the send button, in the order a keyboard meets them. It sits in the theme's .ask-box (theme/ask.css),
// so the look comes from the --input-* tokens. The owner's pick, round 2 option 2 (true neumorphic), is made in CSS alone: it keys on
// the one hook `data-input-style="neumorphic"` on the field root (and the state on `data-state`). The mic and send marks are outlines,
// so the mic reads as a violet icon on a knob, not a violet fill.
//
// The mic is drawn only where the browser has a speech engine (prop `mic`), and is disabled while an answer is on its way.
// States: rest, focused (the CSS :focus-within), typing (text in the field), sending (the send button is pressed, the field is already empty and
// read-only until the answer lands), disabled (the daily cap: the reason is in the field as words).
import type { ComponentChildren, Ref } from 'preact';
import { S } from './strings';

export const INPUT_STYLE_DEFAULT = 'neumorphic';

export type InputState = 'rest' | 'typing' | 'sending' | 'disabled';

export function inputState(p: { value: string; sending: boolean; disabled: boolean }): InputState {
  if (p.disabled) return 'disabled';
  if (p.sending) return 'sending';
  return p.value.trim() === '' ? 'rest' : 'typing';
}

export interface ChatInputProps {
  value: string;
  onInput(value: string): void;
  onSubmit(): void;
  onMic(): void;
  /** Escape in the field: the panel uses it to stop listening. Returns true when it did (voice was listening): the key is then used up, so the page's sheet does not also close. */
  onEscape?(): unknown;
  /** Draw the mic. False where the browser has no speech engine: the button is not drawn at all. Default true. */
  mic?: boolean;
  /** The id of an element on the page that describes the mic (none today: the voice notice is in the consent popover, RV11). */
  micDescribedBy?: string;
  /** The mic is on. */
  listening?: boolean;
  /** The text field, for the panel to return the focus to it when a cooldown ends. */
  fieldRef?: Ref<HTMLInputElement>;
  /** The mic button, for the panel to return the focus to it. */
  micRef?: Ref<HTMLButtonElement>;
  /** A press on the mic opens a popup (the voice consent) before it listens: the mic says so (aria-haspopup). */
  micPopup?: boolean;
  /** That popup is open: aria-expanded, and aria-controls points at it. */
  micExpanded?: boolean;
  micControls?: string;
  /** The popover that rises from the mic. Drawn inside the field (the one positioned box), after the buttons. */
  micPopover?: ComponentChildren;
  sending?: boolean;
  /** The daily cap is reached. */
  disabled?: boolean;
  disabledReason?: string;
  /** The one style hook. The picked option's CSS selects on it. */
  inputStyle?: string;
  /** The words in the empty field at rest. Default `S.placeholder`; listening and the daily cap keep their own words. */
  placeholder?: string;
}

const MicIcon = () => (
  <svg class="chat-icon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
    <rect x="9" y="3" width="6" height="11" rx="3" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
    <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
  </svg>
);
const SendIcon = () => (
  <svg class="chat-icon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" focusable="false">
    <path d="M12 19V5M5.5 11.5 12 5l6.5 6.5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" />
  </svg>
);

export function ChatInput(props: ChatInputProps) {
  const { value, mic = true, listening = false, sending = false, disabled = false, inputStyle = INPUT_STYLE_DEFAULT } = props;
  const locked = disabled;
  const state = inputState({ value, sending, disabled: locked });
  const empty = value.trim() === '';

  const submit = () => {
    if (locked || sending || empty) return;
    props.onSubmit();
  };

  return (
    <div class="ask-box chat-field" data-chat="field" data-input-style={inputStyle} data-state={state} data-listening={listening ? 'true' : undefined} aria-disabled={locked ? 'true' : undefined}>
      <input
        class="chat-text"
        type="text"
        ref={props.fieldRef}
        value={value}
        aria-label={S.fieldLabel}
        placeholder={locked ? (props.disabledReason ?? S.limitReached) : listening ? S.listeningPlaceholder : (props.placeholder ?? S.placeholder)}
        autocomplete="off"
        enterkeyhint="send"
        disabled={disabled}
        readOnly={sending}
        onInput={(e) => props.onInput((e.target as HTMLInputElement).value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') { if (props.onEscape?.() === true) e.preventDefault(); }
          else if (e.key === 'Enter' && !e.shiftKey && !(e as KeyboardEvent).isComposing) {
            e.preventDefault();
            submit();
          }
        }}
      />
      {mic ? (
        <button
          type="button"
          class="chat-btn chat-mic"
          data-chat="mic"
          aria-label={S.mic}
          aria-pressed={listening ? 'true' : 'false'}
          aria-describedby={props.micDescribedBy}
          aria-haspopup={props.micPopup ? 'dialog' : undefined}
          aria-expanded={props.micPopup ? (props.micExpanded ? 'true' : 'false') : undefined}
          aria-controls={props.micPopup && props.micExpanded ? props.micControls : undefined}
          ref={props.micRef}
          disabled={locked || sending}
          onClick={() => { if (!locked && !sending) props.onMic(); }}
        >
          <MicIcon />
        </button>
      ) : null}
      <button
        type="button"
        class="chat-btn chat-send"
        data-chat="send"
        aria-label={S.send}
        aria-disabled={empty && !sending ? 'true' : undefined}
        aria-busy={sending ? 'true' : undefined}
        disabled={locked}
        onClick={submit}
      >
        <SendIcon />
      </button>
      {props.micPopover}
    </div>
  );
}
