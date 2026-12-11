// The voice consent popover (owner REVIEW 1, RV11). It rises from the mic button on a press, says what the browser's speech service does with
// the audio, and asks for an explicit "Turn on" before the mic activates. It is a small non-modal dialog:
//  - the focus moves into it when it opens (onto the dialog itself, so a screen reader reads its name and the notice first);
//  - Tab stays between the two buttons; Escape closes it and is used up here, so it never reaches the page (which would clear the graph);
//  - a click outside closes it. The panel returns the focus to the mic on every close except that one (the click put it somewhere on purpose).
import { useEffect, useRef } from 'preact/hooks';
import { S } from './strings';

export const VOICE_POP_ID = 'chat-voice-pop';
const TITLE_ID = 'chat-voice-title';
const TEXT_ID = 'chat-voice-text';

export interface VoicePopoverProps {
  onTurnOn(): void;
  /** `refocus`: the focus goes back to the mic (Cancel, Escape). False for a click elsewhere. */
  onClose(refocus: boolean): void;
  /** The mic button: a press on it is not "outside" (the mic's own click closes or reopens the popover). */
  anchor: { current: HTMLElement | null };
}

/** True when `node` is `root` or inside it (walks parentNode, so it also works in the test DOM). */
function within(root: unknown, node: unknown): boolean {
  for (let n = node as { parentNode?: unknown } | null; n; n = n.parentNode as { parentNode?: unknown } | null) if (n === root) return true;
  return false;
}

export function VoicePopover(props: VoicePopoverProps) {
  const box = useRef<HTMLDivElement>(null);
  const on = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const close = useRef(props.onClose);
  close.current = props.onClose;

  useEffect(() => { box.current?.focus?.(); }, []);

  useEffect(() => {
    const doc = typeof document !== 'undefined' ? document : null;
    if (!doc || typeof doc.addEventListener !== 'function') return;
    const outside = (e: Event) => {
      const t = e.target;
      if (within(box.current, t) || within(props.anchor.current, t)) return;
      close.current(false);
    };
    doc.addEventListener('pointerdown', outside, true);
    return () => doc.removeEventListener('pointerdown', outside, true);
  }, [props.anchor]);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close.current(true);
    } else if (e.key === 'Tab') {
      const t = e.target;
      if (!e.shiftKey && t === cancel.current) { e.preventDefault(); on.current?.focus?.(); }
      else if (e.shiftKey && (t === on.current || t === box.current)) { e.preventDefault(); cancel.current?.focus?.(); }
    }
  };

  return (
    <div class="chat-voice-pop" id={VOICE_POP_ID} data-chat="voice-consent" role="dialog" aria-labelledby={TITLE_ID} aria-describedby={TEXT_ID} tabindex={-1} ref={box} onKeyDown={onKeyDown}>
      <p class="chat-voice-title" id={TITLE_ID}>{S.voiceTitle}</p>
      <p class="chat-voice-text" id={TEXT_ID}>{S.voiceNote}</p>
      <div class="chat-voice-actions">
        <button type="button" class="chat-pop-btn chat-pop-on" data-chat="voice-on" ref={on} onClick={props.onTurnOn}>{S.voiceOn}</button>
        <button type="button" class="chat-pop-btn chat-pop-cancel" data-chat="voice-cancel" ref={cancel} onClick={() => close.current(true)}>{S.voiceCancel}</button>
      </div>
    </div>
  );
}
