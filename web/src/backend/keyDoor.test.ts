// AI-KEY-954 (owner #954, #955): the page's door when no AI door URL is built in. With no key it is the fixture door exactly (worked examples
// only). A saved key loads the live path (a lazy chunk in the build) and says the new Health; Forget key goes back. A key the API refused
// is forgotten, and the turn ends on one plain line that says so.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createKeyStore, type KeyStore } from '../agent/keyStore';
import { noticeStep } from '../agent/notice';
import { createFixtureBackend } from './fixture';
import { KEY_GATE } from '../chat/strings';
import { keyDoor } from './keyDoor';
import type { Backend, ExploreStep, Health } from './types';

const FAKE = 'test-fake-key-not-real-0003';

class MemStorage {
  m = new Map<string, string>();
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { this.m.set(k, v); }
  removeItem(k: string) { this.m.delete(k); }
}
beforeEach(() => { vi.stubGlobal('sessionStorage', new MemStorage()); });
afterEach(() => { vi.unstubAllGlobals(); });

/** A stand-in for the live path: its own Health, an explore that can play a refused key, and a subscribe the test can fire. */
function fakeLive(base: Backend, keys: KeyStore, play: 'answer' | 'refuse' | 'credit' = 'answer') {
  const subs = new Set<(h: Health) => void>();
  const step: ExploreStep = noticeStep('relate_required');
  const live: Backend = {
    ...base,
    async health() { return { ...(await base.health()), agent: 'byok' }; },
    explore: vi.fn(async () => {
      if (play === 'refuse') { keys.refused(); return noticeStep('upstream_auth'); }
      return play === 'credit' ? noticeStep('budget_exhausted') : step;
    }),
    subscribe(fn) { subs.add(fn); return () => { subs.delete(fn); }; },
  };
  return { live, subs, step };
}

describe('the key door', () => {
  it('with no key is the fixture door: worked examples only, and nothing of the live path loads', async () => {
    const base = createFixtureBackend();
    const keys = createKeyStore();
    const load = vi.fn();
    const door = keyDoor(base, { keys, load });
    expect((await door.health()).agent).toBe('replay_only');
    expect(door.keys).toBe(keys);
    await door.explore({ text: 'hello' });
    expect(load).not.toHaveBeenCalled();
  });

  it('a saved key loads the live path once, tells subscribers it is live, and its questions go there', async () => {
    const base = createFixtureBackend();
    const keys = createKeyStore();
    const { live, step } = fakeLive(base, keys);
    const load = vi.fn(async () => live);
    const door = keyDoor(base, { keys, load });
    const told: Health[] = [];
    door.subscribe!((h) => told.push(h));
    keys.save(FAKE);
    await vi.waitFor(() => expect(told.at(-1)?.agent).toBe('byok'));
    expect((await door.health()).agent).toBe('byok');
    expect(await door.explore({ text: 'who owns quill ltd?' })).toBe(step);
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('Forget key goes back to the worked examples and tells subscribers', async () => {
    const base = createFixtureBackend();
    const keys = createKeyStore();
    keys.save(FAKE);
    const { live } = fakeLive(base, keys);
    const door = keyDoor(base, { keys, load: async () => live });
    expect((await door.health()).agent).toBe('byok');
    const told: Health[] = [];
    door.subscribe!((h) => told.push(h));
    keys.forget();
    await vi.waitFor(() => expect(told.at(-1)?.agent).toBe('replay_only'));
    expect((await door.health()).agent).toBe('replay_only');
  });

  it('a refused key is forgotten, marked bad, and the turn ends on one plain line that never holds the key', async () => {
    const base = createFixtureBackend();
    const keys = createKeyStore();
    keys.save(FAKE);
    const { live } = fakeLive(base, keys, 'refuse');
    const door = keyDoor(base, { keys, load: async () => live });
    const out = await door.explore({ text: 'who owns quill ltd?' });
    const notice = out.ui.components[0] as { kind: string; text: string };
    expect(notice.kind).toBe('notice');
    expect(notice.text).toBe(KEY_GATE.refused);
    expect(JSON.stringify(out)).not.toContain(FAKE);
    expect(keys.get()).toBeNull();
    expect(keys.bad()).toBe(true);
    expect((await door.health()).agent).toBe('replay_only');
  });

  // review P1: an own key with no credit is the visitor's own account, not the site's budget. The turn says so in one own-key line, the key
  // stays held (so Forget key is still there to press), and the page falls back to the worked examples as the live path told it to.
  it('a turn that ends on no credit says the visitor\'s own account has none, and the key stays held', async () => {
    const base = createFixtureBackend();
    const keys = createKeyStore();
    keys.save(FAKE);
    const { live } = fakeLive(base, keys, 'credit');
    const door = keyDoor(base, { keys, load: async () => live });
    const out = await door.explore({ text: 'who owns quill ltd?' });
    const notice = out.ui.components[0] as { kind: string; code: string; text: string };
    expect(notice.kind).toBe('notice');
    expect(notice.code).toBe('budget_exhausted');
    expect(notice.text).toBe(KEY_GATE.noCredit);
    expect(notice.text).not.toMatch(/used its budget/);
    expect(JSON.stringify(out)).not.toContain(FAKE);
    expect(keys.get()).toBe(FAKE);
    expect(keys.bad()).toBe(false);
  });

  it('a new save starts a fresh live path (a page that lost live Ask gets it back by saving the key again)', async () => {
    const base = createFixtureBackend();
    const keys = createKeyStore();
    const load = vi.fn(async () => fakeLive(base, keys).live);
    const door = keyDoor(base, { keys, load });
    keys.save(FAKE);
    await door.health();
    keys.save(FAKE);
    await door.health();
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('a live path whose chunk cannot load leaves the page on the worked examples', async () => {
    const base = createFixtureBackend();
    const keys = createKeyStore();
    keys.save(FAKE);
    const door = keyDoor(base, { keys, load: async () => { throw new Error('chunk failed'); } });
    expect((await door.health()).agent).toBe('replay_only');
    expect(keys.get()).toBe(FAKE);                // the key stays held, so the gate still shows Forget key (review P1)
  });

  it('forwards the live path\'s own Health changes while its key is held, and not after Forget key', async () => {
    const base = createFixtureBackend();
    const keys = createKeyStore();
    keys.save(FAKE);
    const { live, subs } = fakeLive(base, keys);
    const door = keyDoor(base, { keys, load: async () => live });
    await door.health();
    const told: Health[] = [];
    door.subscribe!((h) => told.push(h));
    const h = { ...(await base.health()), agent: 'replay_only' as const };
    for (const fn of subs) fn(h);
    expect(told.at(-1)).toBe(h);
    keys.forget();
    await vi.waitFor(() => expect(told.length).toBe(2));
    for (const fn of subs) fn({ ...h, agent: 'byok' });
    expect(told.length).toBe(2);
  });
});

// OWNER-1039: Ask is live on an uploaded file. The file gets its own door: the same visitor's key and live path, built over the file's store and graph, never the demo's.
describe('over(file): the same door over an opened file', () => {
  const store = { sha: 'a'.repeat(64), counts: { Company: 3 } };
  const graph = { nodes: [{ id: 'c:U1', label: 'Company', text: 'Uploaded Ltd', sub: null, badge: null }], edges: [], layout: {} } as never;

  it('its health names the file store and its graph is the file graph; with no key it is the worked examples, as the demo door is', async () => {
    const base = createFixtureBackend();
    const keys = createKeyStore();
    const door = keyDoor(base, { keys, load: vi.fn() });
    const file = door.over!({ store, graph });
    expect(await file.health()).toMatchObject({ agent: 'replay_only', store });
    expect(await file.graph()).toBe(graph);
    expect((file as typeof door).keys).toBe(keys);
  });
  it('with a key the live path is loaded over a base that is the file (its Health and its graph), so the questions run on the file', async () => {
    const base = createFixtureBackend();
    const keys = createKeyStore();
    keys.save(FAKE);
    const seen: Backend[] = [];
    const door = keyDoor(base, { keys, load: async (b) => { seen.push(b); return fakeLive(b, keys).live; } });
    const file = door.over!({ store, graph });
    expect((await file.health())).toMatchObject({ agent: 'byok', store });
    expect(seen).toHaveLength(1);
    expect(await seen[0]!.graph()).toBe(graph);
    expect((await seen[0]!.health()).store).toEqual(store);
    expect((await base.health()).store).not.toEqual(store);   // the demo base is untouched
  });
  it('pushes the file Health to subscribers when the key changes, and the demo door keeps the demo store', async () => {
    const base = createFixtureBackend();
    const keys = createKeyStore();
    const door = keyDoor(base, { keys, load: async (b) => fakeLive(b, keys).live });
    const file = door.over!({ store, graph });
    const told: Health[] = [];
    file.subscribe!((h) => told.push(h));
    keys.save(FAKE);
    await vi.waitFor(() => expect(told.at(-1)).toMatchObject({ agent: 'byok', store }));
    expect((await door.health()).store.sha).not.toBe(store.sha);
  });
  it('a second file replaces the first: the first door stops listening to the key', async () => {
    const base = createFixtureBackend();
    const keys = createKeyStore();
    const load = vi.fn(async (b: Backend) => fakeLive(b, keys).live);
    const door = keyDoor(base, { keys, load });
    const first = door.over!({ store, graph });
    const told: Health[] = [];
    first.subscribe!((h) => told.push(h));
    door.over!({ store: { ...store, sha: 'b'.repeat(64) }, graph });
    keys.save(FAKE);
    await new Promise((r) => setTimeout(r, 20));
    expect(told).toEqual([]);
    expect(load).not.toHaveBeenCalled();
  });
});

