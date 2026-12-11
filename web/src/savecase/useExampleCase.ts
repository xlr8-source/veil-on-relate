// The chat's side of Save case: it publishes the worked example whose answer is on screen to the bridge, and it replays the worked example a
// case names when one is waiting and the page's example list is in. An example the list does not hold rejects the whole case as stale. What is
// replayed is the example's own recorded or tab-run answer, so no chat text is ever stored in a case.
import { useEffect } from 'preact/hooks';
import { caseBridge, useBridge, useCaseStore, type LiveExample } from './bridge';

export function useExampleCase<T extends { id: string }>(live: LiveExample | null, examples: readonly T[] | null, play: (item: T) => void): void {
  useBridge();
  useEffect(() => { caseBridge.setExample(live); }, [live?.id, live?.question]);
  useEffect(() => () => caseBridge.setExample(null), []);

  const waiting = caseBridge.pendingExample(useCaseStore());
  useEffect(() => {
    if (!waiting || examples === null) return; // nothing waits, or the example list is not in yet: it stays waiting
    const item = examples.find((e) => e.id === waiting);
    if (!item) { caseBridge.reject('stale'); return; }
    play(item);
    caseBridge.acceptExample();
  }, [waiting, examples]);
}
