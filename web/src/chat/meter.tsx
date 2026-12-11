// The allowance as a meter (owner E3): ten segments that fill with the REAL count (used of the cap, both given by the caller, never made up).
// The bar is decoration (aria-hidden). The words "N of 50 today" are the one thing assistive tech reads, and the visible label.
import type { CSSProperties } from 'preact';
import { allowanceLine } from './strings';

/** How many segments the track has. Each is worth cap / SEGMENTS questions. */
export const SEGMENTS = 10;

/** How full each segment is, 0 to 1: whole segments first, one part segment, the rest empty. Clamped, so nonsense never draws past the track. */
export function segmentFills(used: number, cap: number): number[] {
  if (!(cap > 0)) return Array(SEGMENTS).fill(1);
  const step = cap / SEGMENTS;
  const u = Number.isFinite(used) ? Math.max(0, used) : 0;
  return Array.from({ length: SEGMENTS }, (_, i) => Math.min(1, Math.max(0, (u - i * step) / step)));
}

export interface MeterProps { used: number; cap: number }

export function Meter({ used, cap }: MeterProps) {
  const atCap = used >= cap;
  const at = atCap ? 'true' : undefined;
  return (
    <div class="chat-meter" data-chat="meter" data-at-cap={at}>
      <span class="chat-meter-track" aria-hidden="true">
        {segmentFills(used, cap).map((f, i) => (
          <span class="chat-meter-seg" key={i} style={{ '--chat-fill': String(Number(f.toFixed(4))) } as CSSProperties}>
            <span class="chat-meter-fill" />
          </span>
        ))}
      </span>
      <p class="chat-allowance" data-chat="allowance" data-at-cap={at}>{allowanceLine(used, cap)}</p>
    </div>
  );
}
