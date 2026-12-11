// The empty Ask view links to the other ways to explore the data.
import { KEY_CARD } from './strings';

/** Where the card can send the visitor: the page's own mode switch to Trace, and the Insights route. Absent, the card is not drawn. */
export interface KeyWays {
  trace: () => void;
  insights: string;
}

export function NoKeyCard({ ways }: { ways?: KeyWays }) {
  if (!ways) return null;
  return (
    <nav class="chat-key-actions" aria-label={KEY_CARD.label} data-chat="key-card">
      <button type="button" class="chat-key-btn" data-chat="key-trace" onClick={ways.trace}>{KEY_CARD.trace}</button>
      <a class="chat-key-btn" data-chat="key-insights" href={ways.insights}>{KEY_CARD.insights}</a>
    </nav>
  );
}
