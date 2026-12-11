// The visitor's yes to voice, kept for this session only. The browser's speech engine may send the audio to its provider, so the panel
// asks before the mic first turns on (the popover in ChatPanel). The yes is the flag "1" in sessionStorage (it dies with the tab; never
// localStorage) and in memory (so a browser that blocks storage still remembers it for the page). Nothing else is stored.
export const VOICE_CONSENT_KEY = 'relate.voice.consent';

let memory = false;

/** sessionStorage, or null where there is none or the browser blocks it (access itself can throw). */
function store(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null {
  try {
    const s = (globalThis as { sessionStorage?: Storage }).sessionStorage;
    return s ?? null;
  } catch {
    return null;
  }
}

export function hasVoiceConsent(): boolean {
  if (memory) return true;
  try { return store()?.getItem(VOICE_CONSENT_KEY) === '1'; } catch { return false; }
}

export function grantVoiceConsent(): void {
  memory = true;
  try { store()?.setItem(VOICE_CONSENT_KEY, '1'); } catch { /* blocked: the memory flag holds for this page */ }
}

/** Forget it (tests, and a future "turn voice off"). */
export function clearVoiceConsent(): void {
  memory = false;
  try { store()?.removeItem(VOICE_CONSENT_KEY); } catch { /* nothing to remove */ }
}
