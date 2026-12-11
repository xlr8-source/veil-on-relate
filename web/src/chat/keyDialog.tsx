// AI-KEY-954 (owner #954, #955): the small dialog behind "Add your AI key". Three lines at most: where to get a key (the Anthropic console),
// the paste field, and what happens to the key (this tab only, sent only to Anthropic, Forget key removes it). Save keeps it in the key store
// (agent/keyStore.ts); the page then says the new Health and the field comes back. A key the API refused reopens it with one plain line.
// The field is a text field masked by CSS, not a password field: a password field invites the browser to save the key in its password
// manager, and the key lives for this tab only. It is never in the address and never logged. It is a native modal <dialog> (showModal): the
// browser's top layer, so no transformed ancestor (the phone sheet) can clip or move it, the page behind is inert, and focus stays inside.
import { useEffect, useRef, useState } from 'preact/hooks';
import type { KeyStore } from '../agent/keyStore';
import { KEY_GATE } from './strings';

const TITLE_ID = 'chat-keydlg-title';
const FIELD_ID = 'chat-keydlg-field';

export function KeyDialog({ keys, onClose }: { keys: KeyStore; onClose: (saved: boolean) => void }) {
  const [value, setValue] = useState('');
  const [invalid, setInvalid] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = box.current;
    if (d && !d.open) d.showModal?.();
    field.current?.focus?.();
    return () => { if (d?.open) d.close?.(); };
  }, []);

  const save = (e: Event) => {
    e.preventDefault?.();
    if (keys.save(value)) { setValue(''); onClose(true); } else setInvalid(true);
  };
  // Escape closes (the browser's cancel, and the key itself where there is no native dialog); it goes no further, so the sheet stays open.
  const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault?.(); e.stopPropagation?.(); onClose(false); } };
  const alert = invalid ? KEY_GATE.invalid : keys.bad() ? KEY_GATE.refused : null;

  return (
    <dialog
      class="chat-keydlg" role="dialog" aria-modal="true" aria-labelledby={TITLE_ID} data-chat="key-dialog" ref={box} onKeyDown={onKey}
      onCancel={(e) => { e.preventDefault(); onClose(false); }}
      onClick={(e) => { if (e.target === box.current) onClose(false); }}
    >
      <div class="chat-keydlg-body">
        <form class="chat-keydlg-form" method="dialog" onSubmit={save} noValidate>
          <h2 class="chat-keydlg-title" id={TITLE_ID}>{KEY_GATE.title}</h2>
          <p class="chat-keydlg-line">
            {KEY_GATE.getBefore}
            <a href={KEY_GATE.consoleUrl} target="_blank" rel="noopener noreferrer">{KEY_GATE.getLink}</a>
            {KEY_GATE.getAfter}
          </p>
          <div class="chat-keydlg-entry">
            <label class="chat-keydlg-label" for={FIELD_ID}>{KEY_GATE.field}</label>
            <input
              id={FIELD_ID} class="chat-keydlg-field" type="text" name="ai-key" autocomplete="off" autocapitalize="off" spellcheck={false}
              data-1p-ignore="true" data-lpignore="true"
              value={value} ref={field} aria-invalid={alert ? 'true' : undefined}
              onInput={(e) => { setValue((e.target as HTMLInputElement).value); setInvalid(false); }}
            />
            {alert ? <p class="chat-keydlg-line chat-keydlg-alert" role="alert">{alert}</p> : null}
          </div>
          <p class="chat-keydlg-line">{KEY_GATE.keep}</p>
          <div class="chat-keydlg-actions">
            <button type="button" class="chat-keydlg-btn" data-chat="key-cancel" onClick={() => onClose(false)}>{KEY_GATE.cancel}</button>
            <button type="submit" class="chat-keydlg-btn chat-keydlg-primary" data-chat="key-save">{KEY_GATE.save}</button>
          </div>
        </form>
      </div>
    </dialog>
  );
}
