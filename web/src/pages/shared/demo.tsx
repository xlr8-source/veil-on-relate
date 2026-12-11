// Which door serves the page, and what that lets the page claim. The header "Fictional demo data" label of ruling Q4 is gone (owner ruling
// RV29): the footer line on every page and the in-page notices say the data is fictional.
import { useEffect, useState } from 'preact/hooks';
import type { Backend, Health } from '../../backend/types';

/**
 * Whether the page is served by the local runtime store, so a claim that needs it ("runs on your machine", a live timing) is true. The site door (Relate in the
 * tab) is real, and a local door would be (no `ubograph serve` ships yet); the fixture door is a recorded demo (ruling T6). Unknown until
 * Health arrives counts as not real, so the safe wording shows first.
 */
export const isRealStore = (health: Health | null): boolean => health?.door === 'local' || health?.door === 'site';

/** The backend's Health and whether it has settled: it came (health) or failed (null). Before that, health is null and settled false. */
export interface HealthState { health: Health | null; settled: boolean }

/**
 * The backend's Health, read once, and followed afterwards on a door that can change it (Backend.subscribe, STEP3 S4 design sec 3): the
 * hosted door says agent 'replay_only' for the rest of the page session after a hard failure, and the With AI tab turns into the worked
 * examples. A Health told that way is never overwritten by a slower first answer. A door without subscribe is read once, as before.
 */
export function useHealthState(backend: Backend): HealthState {
  // kept with the backend that told it: a page whose backend changes (a file opened or closed) never reads one door's Health as the other's
  const [state, setState] = useState<HealthState & { backend: Backend | null }>({ health: null, settled: false, backend: null });
  useEffect(() => {
    let live = true;
    let told = false;
    const off = backend.subscribe?.((h) => {
      if (!live) return;
      told = true;
      setState({ health: h, settled: true, backend });
    });
    backend.health().then(
      (h) => { if (live && !told) setState({ health: h, settled: true, backend }); },
      () => { if (live && !told) setState({ health: null, settled: true, backend }); },
    );
    return () => { live = false; off?.(); };
  }, [backend]);
  return state.backend === backend ? { health: state.health, settled: state.settled } : { health: null, settled: false };
}

/** The backend's Health, once it arrives (null before, and null when it fails); a door that tells a new Health later is followed. */
export function useHealth(backend: Backend): Health | null {
  return useHealthState(backend).health;
}
