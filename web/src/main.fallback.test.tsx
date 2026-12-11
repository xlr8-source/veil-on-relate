// main.tsx (STEP3 S4): with VITE_AGENT_URL set but the hosted door's chunk failing to load (a deploy that lost it, a flaky network), the
// page still opens, on the fixture door, rather than staying blank. The hosted module is a stand-in that cannot load.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const seen = vi.hoisted(() => ({ backends: [] as unknown[], made: [] as unknown[] }));
vi.mock('preact', async (orig) => ({ ...(await orig<typeof import('preact')>()), render: (vnode: { props: { backend: unknown } }) => { seen.backends.push(vnode.props.backend); } }));
vi.mock('./app/shell', () => ({ App: () => null }));
vi.mock('./backend/fixture', () => ({ createFixtureBackend: () => { const b = { name: 'base' }; seen.made.push(b); return b; } }));
vi.mock('./backend/hosted', () => { throw new Error('the hosted chunk failed to load'); });

beforeEach(() => {
  vi.stubGlobal('document', { body: { dataset: {} }, getElementById: () => ({}) });
  vi.stubGlobal('window', { location: { hash: '#/' } });
  vi.stubEnv('VITE_AGENT_URL', 'https://door.test');
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe('main.tsx when the hosted door cannot load', () => {
  it('renders once, on the fixture door object', async () => {
    await import('./main');
    await vi.waitFor(() => { if (seen.backends.length === 0) throw new Error('not rendered yet'); });
    expect(seen.backends).toEqual([seen.made[0]]);
  });
});
