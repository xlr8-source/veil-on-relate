// AI-KEY-954 (owner #954, #955): the visitor's own AI key, for this tab only. It lives in memory and in sessionStorage (so a reload of the
// same tab keeps it, and it dies with the tab); never localStorage, never the address, never a log. Forget key removes it from both. A key
// the API refused is forgotten and marked bad, so the dialog can say so once; the next save clears the mark. Nothing here sends anything.

/** The longest paste taken as a key. Anthropic keys are about a hundred characters; anything far longer is not a key. */
export const KEY_MAX = 256;
const SLOT = 'veil.aiKey';

export interface KeyStore {
  /** The key, or null. */
  get(): string | null;
  /** Keep a pasted key (trimmed). False, and nothing changes, for an empty, spaced or overlong paste. */
  save(raw: string): boolean;
  /** Forget key: remove it from memory and the tab's storage. */
  forget(): void;
  /** The API refused `used` (the key that turn was sent with): forget it and mark it bad. A key saved since then is kept. */
  refused(used?: string): void;
  /** The last key was refused, and no key has been saved since. */
  bad(): boolean;
  /** Called after each change; returns the function that ends the subscription. */
  subscribe(fn: () => void): () => void;
}

/** sessionStorage, or null where there is none or the browser blocks it (access itself can throw). */
function tabStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> | null {
  try {
    return (globalThis as { sessionStorage?: Storage }).sessionStorage ?? null;
  } catch {
    return null;
  }
}

function read(): string | null {
  try {
    const v = tabStorage()?.getItem(SLOT) ?? null;
    return v && valid(v) ? v : null;
  } catch {
    return null;
  }
}

function write(v: string | null): void {
  try {
    const s = tabStorage();
    if (v === null) s?.removeItem(SLOT);
    else s?.setItem(SLOT, v);
  } catch { /* storage blocked: the key stays in memory for this page */ }
}

const valid = (k: string): boolean => k.length > 0 && k.length <= KEY_MAX && !/\s/.test(k);

export function createKeyStore(): KeyStore {
  let key = read();
  let wasRefused = false;
  const subs = new Set<() => void>();
  const tell = (): void => { for (const fn of [...subs]) { try { fn(); } catch { /* a subscriber error stays local */ } } };
  const drop = (): void => { key = null; write(null); };
  return {
    get: () => key,
    save(raw) {
      const k = raw.trim();
      if (!valid(k)) return false;
      key = k;
      wasRefused = false;
      write(k);
      tell();
      return true;
    },
    forget() { drop(); tell(); },
    refused(used) { if (used !== undefined && used !== key) return; drop(); wasRefused = true; tell(); },
    bad: () => wasRefused,
    subscribe(fn) { subs.add(fn); return () => { subs.delete(fn); }; },
  };
}
