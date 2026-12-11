// Publish the transcript on screen and restore it when an opened row hands it back. Links and older rows with only a worked example ID
// are replayed by useExampleCase.ts.
import { useEffect } from 'preact/hooks';
import { caseBridge, useBridge, useCaseStore } from './bridge';
import type { StoredTurn } from './chat';

export function useChatCase(live: readonly StoredTurn[], restore: (turns: readonly StoredTurn[], example: string | null) => void): void {
  useBridge();
  useEffect(() => { caseBridge.setChat(live.length > 0 ? live : null); }, [live]);
  useEffect(() => () => caseBridge.setChat(null), []);

  const store = useCaseStore();
  const waiting = caseBridge.pendingChat(store);
  useEffect(() => {
    if (!waiting) return;
    restore(waiting, caseBridge.pendingChatExample(store));
    caseBridge.acceptChat();
  }, [waiting]);
}
