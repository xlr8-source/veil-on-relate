// O1 in code (STEP3 S4, design sec 6; owner 18 Nov R1 ruled: Relate in the browser first, policy.ts stays strict). The agent may use the
// page's own tools (ranBy 'page') only on the Vite dev server with VITE_AGENT_PAGE_TOOLS=1, so no build on the page engine can offer a
// live AI: "AI + Relate" never shows over the page's JS walkers. Relate engines (relate_local, relate_tab) are always allowed.
// STEP3 S5-GATE (S4 review SHOULD-1): "the dev server" is Vite's own command (__DEV_SERVER__, vite.config.ts), not NODE_ENV, so a build
// made with NODE_ENV=development (DEV true) still has page tools off. The real builds are in hostedGate.test.ts.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { allowAgent, pageToolsAllowed } from './policy';

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.resetModules(); });

describe('pageToolsAllowed: the dev server with the flag, and nothing else', () => {
  it('true only for the dev server (DEV_SERVER and DEV both true) with the flag exactly "1"', () => {
    expect(pageToolsAllowed({ DEV_SERVER: true, DEV: true, VITE_AGENT_PAGE_TOOLS: '1' })).toBe(true);
    for (const env of [
      { DEV: true, VITE_AGENT_PAGE_TOOLS: '1' },                       // a NODE_ENV=development build: DEV true, but not the dev server
      { DEV_SERVER: false, DEV: true, VITE_AGENT_PAGE_TOOLS: '1' },    // the same, as vite build compiles it
      { DEV_SERVER: true, DEV: false, VITE_AGENT_PAGE_TOOLS: '1' },    // the dev server started with NODE_ENV=production
      { DEV_SERVER: false, DEV: false, VITE_AGENT_PAGE_TOOLS: '1' },   // a production build, flag or not
      { DEV_SERVER: true, DEV: true },
      { DEV_SERVER: true, DEV: true, VITE_AGENT_PAGE_TOOLS: '0' },
      { DEV_SERVER: true, DEV: true, VITE_AGENT_PAGE_TOOLS: 'true' },
      { DEV_SERVER: true, DEV: true, VITE_AGENT_PAGE_TOOLS: ' 1' },
      { DEV_SERVER: 'true' as unknown as boolean, DEV: true, VITE_AGENT_PAGE_TOOLS: '1' },
      { DEV_SERVER: true, DEV: 'true' as unknown as boolean, VITE_AGENT_PAGE_TOOLS: '1' },
      { DEV: false },
      {},
    ]) expect([env, pageToolsAllowed(env)]).toEqual([env, false]);
  });
});

describe('allowAgent: Relate engines always, the page engine only with page tools allowed', () => {
  it('page: no unless allowed; relate_local and relate_tab: yes; an unknown ranBy counts as the page', () => {
    expect(allowAgent({ ranBy: 'page' }, false)).toBe(false);
    expect(allowAgent({ ranBy: 'page' }, true)).toBe(true);
    for (const ranBy of ['relate_local', 'relate_tab'] as const) {
      expect(allowAgent({ ranBy }, false)).toBe(true);
      expect(allowAgent({ ranBy }, true)).toBe(true);
    }
    expect(allowAgent({ ranBy: 'relate' as never }, false)).toBe(false);
    expect(allowAgent({ ranBy: undefined as never }, false)).toBe(false);
  });
});

describe('ALLOW_PAGE_TOOLS reads the real build constants (__DEV_SERVER__ and import.meta.env), not a test\'s object', () => {
  it('vitest runs as the dev server (Vite command "serve"), so __DEV_SERVER__ is the global true here', () => {
    expect((globalThis as { __DEV_SERVER__?: unknown }).__DEV_SERVER__).toBe(true);
  });

  it('false here (the flag is unset), true on the dev server with DEV and the flag, false with the flag on a production build', async () => {
    expect((await import('./policy')).ALLOW_PAGE_TOOLS).toBe(false);
    vi.resetModules();
    vi.stubEnv('VITE_AGENT_PAGE_TOOLS', '1');
    vi.stubEnv('DEV', true);
    expect((await import('./policy')).ALLOW_PAGE_TOOLS).toBe(true);
    vi.resetModules();
    vi.stubEnv('DEV', false);
    expect((await import('./policy')).ALLOW_PAGE_TOOLS).toBe(false);
  });

  it('SHOULD-1: false when not compiled for the dev server, even with DEV true and the flag (a NODE_ENV=development build)', async () => {
    vi.stubEnv('VITE_AGENT_PAGE_TOOLS', '1');
    vi.stubEnv('DEV', true);
    vi.stubGlobal('__DEV_SERVER__', false);
    expect((await import('./policy')).ALLOW_PAGE_TOOLS).toBe(false);
    // the constant missing altogether (code loaded without the Vite config) fails closed too, and so does a value that is not true
    for (const v of [undefined, 'true', 1]) {
      vi.resetModules();
      vi.stubGlobal('__DEV_SERVER__', v);
      expect([v, (await import('./policy')).ALLOW_PAGE_TOOLS]).toEqual([v, false]);
    }
    vi.resetModules();
    vi.stubGlobal('__DEV_SERVER__', true);
    expect((await import('./policy')).ALLOW_PAGE_TOOLS).toBe(true);
  });
});
