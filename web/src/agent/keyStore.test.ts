// AI-KEY-954 (owner #954, #955): the visitor's own AI key lives for this tab only. It sits in memory and in sessionStorage (it dies with the
// tab), never in localStorage, and Forget key removes it from both. A key the API refused is forgotten and marked so the dialog can say so.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KEY_MAX, createKeyStore } from './keyStore';

const FAKE = 'test-fake-key-not-real-0001';

class MemStorage implements Storage {
  private m = new Map<string, string>();
  get length() { return this.m.size; }
  clear() { this.m.clear(); }
  getItem(k: string) { return this.m.has(k) ? this.m.get(k)! : null; }
  key(i: number) { return [...this.m.keys()][i] ?? null; }
  removeItem(k: string) { this.m.delete(k); }
  setItem(k: string, v: string) { this.m.set(k, String(v)); }
  dump() { return JSON.stringify([...this.m]); }
}

let session: MemStorage;
let local: MemStorage;
beforeEach(() => {
  session = new MemStorage();
  local = new MemStorage();
  vi.stubGlobal('sessionStorage', session);
  vi.stubGlobal('localStorage', local);
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('the AI key store', () => {
  it('starts with no key, holds a saved key for this tab only, and never writes localStorage', () => {
    const keys = createKeyStore();
    expect(keys.get()).toBeNull();
    expect(keys.save(`  ${FAKE}  `)).toBe(true);
    expect(keys.get()).toBe(FAKE);
    expect(session.dump()).toContain(FAKE);
    expect(local.length).toBe(0);
    expect(createKeyStore().get()).toBe(FAKE); // a reload of the same tab still has it
  });

  it('Forget key removes it from memory and from the tab storage', () => {
    const keys = createKeyStore();
    keys.save(FAKE);
    keys.forget();
    expect(keys.get()).toBeNull();
    expect(session.dump()).not.toContain(FAKE);
    expect(createKeyStore().get()).toBeNull();
  });

  it('refuses an empty, spaced or overlong paste and keeps what it had', () => {
    const keys = createKeyStore();
    expect(keys.save('   ')).toBe(false);
    expect(keys.save('two words')).toBe(false);
    expect(keys.save('x'.repeat(KEY_MAX + 1))).toBe(false);
    expect(keys.get()).toBeNull();
  });

  it('tells subscribers each change, and a refused key is forgotten and marked bad until the next save', () => {
    const keys = createKeyStore();
    const seen: (string | null)[] = [];
    const off = keys.subscribe(() => seen.push(keys.get()));
    keys.save(FAKE);
    keys.refused();
    expect(keys.get()).toBeNull();
    expect(keys.bad()).toBe(true);
    expect(session.dump()).not.toContain(FAKE);
    keys.save(FAKE);
    expect(keys.bad()).toBe(false);
    off();
    keys.forget();
    expect(seen).toEqual([FAKE, null, FAKE]);
  });

  it('a refusal that comes back for an older key keeps the key saved since (Forget, then a new key, while a turn was out)', () => {
    const keys = createKeyStore();
    keys.save(FAKE);
    keys.save(`${FAKE}-new`);
    keys.refused(FAKE);
    expect(keys.get()).toBe(`${FAKE}-new`);
    expect(keys.bad()).toBe(false);
    expect(session.dump()).toContain(`${FAKE}-new`);
    keys.refused(`${FAKE}-new`);
    expect(keys.get()).toBeNull();
    expect(keys.bad()).toBe(true);
  });

  it('still works for the page where the browser blocks storage', () => {
    vi.stubGlobal('sessionStorage', { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }, removeItem() { throw new Error('blocked'); } });
    const keys = createKeyStore();
    expect(keys.save(FAKE)).toBe(true);
    expect(keys.get()).toBe(FAKE);
    keys.forget();
    expect(keys.get()).toBeNull();
  });
});
