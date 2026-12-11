// main.tsx wiring (STEP3 S4, design sec 1 step 1, sec 4 row 1, sec 6). With no VITE_AGENT_URL at build time (the clone, the fresh-clone setup,
// today's public build) the app gets the key door over the fixture door (AI-KEY-954): with no key it answers as the fixture door, and holds
// the key store the chat's "Add your AI key" fills. With it, the hosted door over that same fixture door, and no key store. The
// render, the shell and the fixture factory are stand-ins, so this reads only what main.tsx hands the app; the env is the real one
// (import.meta.env, stubbed per test).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Backend } from './backend/types';

const seen = vi.hoisted(() => ({ backends: [] as unknown[], made: [] as unknown[], opts: [] as unknown[] }));
vi.mock('preact', async (orig) => ({ ...(await orig<typeof import('preact')>()), render: (vnode: { props: { backend: unknown } }) => { seen.backends.push(vnode.props.backend); } }));
vi.mock('./app/shell', () => ({ App: () => null }));
vi.mock('./backend/fixture', () => ({
  createFixtureBackend: (opts: unknown) => {
    const base = {
      health: async () => ({ door: 'fixture', store: { sha: 'x', counts: {} }, agent: 'replay_only', relate: '1.0.1' }),
      graph: async () => ({ nodes: [], edges: [], layout: {} }), tool: async () => ({}), explore: async () => ({}), ask: async () => ({}),
      replays: async () => ({ items: [{ id: 'base-marker', question: 'q' }] }), replay: async () => ({}), tryAsking: async () => ({}),
    };
    seen.made.push(base);
    seen.opts.push(opts);
    return base;
  },
}));

beforeEach(() => {
  seen.backends.length = 0;
  seen.made.length = 0;
  seen.opts.length = 0;
  vi.resetModules();
  vi.stubGlobal('document', { body: { dataset: {} }, getElementById: () => ({}) });
  vi.stubGlobal('window', { location: { hash: '#/' } });
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

/** Import main.tsx afresh and wait until it has rendered once. */
async function boot(): Promise<Backend> {
  await import('./main');
  await vi.waitFor(() => { if (seen.backends.length === 0) throw new Error('not rendered yet'); });
  expect(seen.backends).toHaveLength(1);
  return seen.backends[0] as Backend;
}

describe('main.tsx hands the app its door', () => {
  it('no VITE_AGENT_URL: the key door over the fixture door (the demo world), rendered once; with no key it is the fixture door\'s answers', async () => {
    vi.stubEnv('VITE_AGENT_URL', undefined);
    vi.stubGlobal('sessionStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined });
    const b = await boot();
    expect(seen.made).toHaveLength(1);
    expect(seen.opts).toEqual([{ dataset: 'demo' }]);
    expect(b.keys).toBeDefined();
    expect(b.keys!.get()).toBeNull();
    expect(await b.health()).toEqual(await (seen.made[0] as Backend).health());
    expect(await b.replays()).toEqual({ items: [{ id: 'base-marker', question: 'q' }] });
  });

  it('an empty VITE_AGENT_URL is no URL: the key door', async () => {
    vi.stubEnv('VITE_AGENT_URL', '');
    vi.stubGlobal('sessionStorage', { getItem: () => null, setItem: () => undefined, removeItem: () => undefined });
    const b = await boot();
    expect(b.keys).toBeDefined();
    expect((await b.health()).agent).toBe('replay_only');
  });

  it('with VITE_AGENT_URL: the hosted door over that fixture door (it subscribes, and the rest is the base\'s)', async () => {
    vi.stubEnv('VITE_AGENT_URL', 'https://door.test');
    vi.stubGlobal('fetch', async () => { throw new TypeError('no network in tests'); });
    const b = await boot();
    expect(b).not.toBe(seen.made[0]);
    expect(typeof b.subscribe).toBe('function');
    expect(await b.replays()).toEqual({ items: [{ id: 'base-marker', question: 'q' }] });
    expect((await b.health()).agent).toBe('replay_only');   // the door cannot be reached here
    expect(b.keys).toBeUndefined();                          // a hosted build takes no key
  });
});
