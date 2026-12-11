// AI-KEY-954 (owner #954, #955): the page's door when no AI door URL is built in (the clone, the public site). With no key it is the fixture
// door exactly: worked examples only, and none of the live path is loaded. A saved key loads the live path, the byok chunk (byok.ts, a lazy
// import, the one chunk that may call Anthropic), and says the new Health to subscribers; Forget key goes back. Each save starts a fresh live
// path, so a page that fell back after a hard failure gets live Ask again by saving the key again. A key the API refused is forgotten
// (keyStore.ts) and the turn ends on one plain line, which never holds the key. A key whose account has no credit stays held (Forget key
// stays reachable, ChatPanel.tsx) and the turn ends on a line about the visitor's own account.
import { noticeStep, type NoticeCode } from '../agent/notice';
import type { KeyStore } from '../agent/keyStore';
import { KEY_GATE } from '../chat/strings';
import type { Backend, ExploreStep, Health } from './types';

export interface KeyDoorOptions {
  keys: KeyStore;
  /** Build the live path over the fixture door for this key store (byok.ts through a dynamic import in main.tsx). */
  load: (base: Backend, keys: KeyStore) => Promise<Backend>;
}

/** The same notice card the live path draws for this code, with a plain own-key line in place of its words (they speak of the site, not the visitor's key). */
function ownKeyStep(code: NoticeCode, text: string): ExploreStep {
  const step = noticeStep(code);
  return { ...step, ui: { ...step.ui, components: step.ui.components.map((c) => (c.kind === 'notice' ? { ...c, text } : c)) } };
}

/** The code of a step that is one notice card, else null. */
const noticeCode = (step: ExploreStep): string | null => {
  const c = step.ui.components[0];
  return c?.kind === 'notice' ? c.code : null;
};

export const keyDoor = (base: Backend, opts: KeyDoorOptions): Backend & { keys: KeyStore } => build(base, opts).door;

function build(base: Backend, opts: KeyDoorOptions): { door: Backend & { keys: KeyStore }; stop(): void } {
  const { keys } = opts;
  const subs = new Set<(h: Health) => void>();
  type Slot = { key: string; backend: Promise<Backend | null>; ready: Backend | null; off: () => void };
  let live: Slot | null = null;

  const end = (): void => { live?.off(); live = null; };
  /** The live path for the key held now, built once per save; null with no key or when its chunk cannot load. */
  const current = (): Promise<Backend | null> => {
    const key = keys.get();
    if (!key) { end(); return Promise.resolve(null); }
    if (live?.key === key) return live.backend;
    end();
    const slot: Slot = { key, backend: Promise.resolve(null), ready: null, off: () => undefined };
    slot.backend = opts.load(base, keys).then((b) => {
      if (live !== slot) return b;
      slot.ready = b;
      const off = b.subscribe?.((h) => { if (live === slot) notify(h); });
      if (off) slot.off = off;
      return b;
    }, () => null);
    live = slot;
    return slot.backend;
  };
  const notify = (h: Health): void => { for (const fn of [...subs]) { try { fn(h); } catch { /* a subscriber error stays local */ } } };
  const health = async (): Promise<Health> => {
    const b = await current();
    return b ? b.health() : base.health();
  };

  let saved = keys.get();
  const unsubscribe = keys.subscribe(() => {
    const k = keys.get();
    if (k !== null && k === saved) end();       // the same key saved again: a fresh live path all the same
    saved = k;
    if (subs.size === 0) { if (k === null) end(); return; }
    void health().then(notify, () => undefined);
  });

  let file: { stop(): void } | null = null;   // the door over the open file, if any: one at a time

  const door: Backend & { keys: KeyStore } = {
    keys,
    health,
    graph: () => base.graph(),
    tool: (name, args) => base.tool(name, args),
    ask: (question) => base.ask(question),
    replays: () => base.replays(),
    replay: (id) => base.replay(id),
    tryAsking: () => base.tryAsking(),
    subscribe(fn) { subs.add(fn); return () => { subs.delete(fn); }; },
    resetChat() {
      const undo = (live?.ready ?? base).resetChat?.();
      return () => { undo?.(); };
    },
    async explore(input) {
      const b = await current();
      if (!b) return base.explore(input);
      const step = await b.explore(input);
      if (keys.bad() && keys.get() === null) return ownKeyStep('upstream_auth', KEY_GATE.refused);
      // the visitor's own account has no credit: say so, not "the AI has used its budget" (the site's); the key is still held, so Forget key stays
      return keys.get() !== null && noticeCode(step) === 'budget_exhausted' ? ownKeyStep('budget_exhausted', KEY_GATE.noCredit) : step;
    },
    /**
     * OWNER-1039: the same door over an uploaded file. Its base is this base with the file's store line and graph, so the live path (the engine, the tab check, the session) is
     * built over the file and never over the demo. The visitor's key store is shared. The door of an earlier file stops listening to the key.
     */
    over(f) {
      file?.stop();
      const fileBase = Object.create(base, {
        health: { value: async (): Promise<Health> => ({ ...(await base.health()), store: f.store }) },
        graph: { value: async () => f.graph },
        ...(base.subscribe ? { subscribe: { value: (fn: (h: Health) => void) => base.subscribe!((h) => fn({ ...h, store: f.store })) } } : {}),
      }) as Backend;
      const inner = build(fileBase, opts);
      file = inner;
      return inner.door;
    },
  };
  return { door, stop: () => { file?.stop(); end(); unsubscribe(); } };
}
