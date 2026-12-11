import { render } from 'preact';
import { App } from './app/shell';
import { createFixtureBackend } from './backend/fixture';
import { keyDoor } from './backend/keyDoor';
import type { Backend } from './backend/types';
import { createKeyStore } from './agent/keyStore';
import { isPagesBuild } from './app/target';
import './theme/tokens.css';

// Wiring is one factory call: swap `createFixtureBackend` for the local or tab door (S3g, S3i).
// The fixture door draws the 800-node demo world (web/public/data/demo) on both builds, not the 6-company hand fixture (FX0).
const base = createFixtureBackend({ dataset: 'demo' });

// STEP3 S4 (design sec 1 step 1): the door Worker's URL, fixed at build time. Unset or empty (the clone, the fresh-clone setup, the public build)
// the app gets the fixture door itself, exactly as before, and the build drops the import below with all the agent's code (check-bundle.mjs
// proves it). Set, the hosted door wraps the fixture door; if its chunk cannot load, the page still opens on the fixture door.
const agentUrl = import.meta.env.VITE_AGENT_URL;

// The page title is the brand line from the first paint: it sits in both HTML entries and the shell keeps it (brand.ts).

// The app entry (app/index.html) opens on Explore; the landing entry opens on the landing page.
if (document.body.dataset['entry'] === 'app' && !window.location.hash) window.location.hash = '#/explore';

const mount = (backend: Backend) => render(<App backend={backend} />, document.getElementById('root')!);
// PAGES-1095: the Cloudflare Pages build (--mode pages) has no key slot: the fixture door alone, and the build drops every import below.
if (isPagesBuild()) mount(base);
else if (agentUrl) import('./backend/hosted').then((m) => mount(m.hostedDoor(base, agentUrl)), () => mount(base));
// AI-KEY-954 (owner #954, #955): with no door URL the visitor may paste their own key. Until then the page is the fixture door exactly; a saved
// key loads the live path (backend/byok.ts) as its own chunk, the only one that calls Anthropic (check-bundle.mjs check 7).
else mount(keyDoor(base, { keys: createKeyStore(), load: (b, keys) => import('./backend/byok').then((m) => m.byokDoor(b, keys)) }));
