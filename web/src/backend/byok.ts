// AI-KEY-954 (owner #954, #955): the live path for a visitor's own key, loaded by keyDoor.ts through a dynamic import (main.tsx), so it is its
// own chunk (assets/byok-<hash>.js) and the only one scripts/check-bundle.mjs lets name the Anthropic API host. It is the hosted door's own
// question flow (hosted.ts: the Relate tab pinned for each question, the page's tool rule) with one change: the turn client calls Anthropic
// straight from the tab with the key from the key store, instead of a door Worker.
import { createBrowserKeyClient } from '../agent/browserClient';
import type { KeyStore } from '../agent/keyStore';
import { ALLOW_PAGE_TOOLS } from '../agent/policy';
import { autoStartsHere, tabRuntime } from '../core/relate';
import { engineFor } from '../relate/engine';
import { createHostedBackend } from './hosted';
import type { Backend } from './types';

export function byokDoor(base: Backend, keys: KeyStore): Backend {
  return createHostedBackend(base, {
    client: createBrowserKeyClient({ key: () => keys.get(), refused: (used) => keys.refused(used) }),
    engine: async (tab = null) => engineFor(await base.health(), base, await base.graph(), undefined, tab),
    tab: () => tabRuntime('demo'),
    autoStartAllowed: () => autoStartsHere('explore'),
    allowPageTools: ALLOW_PAGE_TOOLS,
  });
}
