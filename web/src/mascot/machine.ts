// The mascot state machine: the default transitions of the seven states, with no DOM and no framework.
// Timers are plain setTimeout calls, so tests drive them with fake timers. The component only reads state, variant,
// target and still from here; it never decides a transition.
import type { MascotState } from '../contracts/mascot';

/** How long the draw-on lasts before waking moves on. Equals the manifest's waking duration_ms (a test holds them equal). */
export const WAKING_MS = 400;
/** How long the V points before going to done. Equals the manifest's highlighting duration_ms. */
export const HIGHLIGHT_HOLD_MS = 1200;
/** The wave. Equals the manifest's done duration_ms. */
export const DONE_MS = 1000;
/** Listening gives up and falls asleep after this long without a send or the end of speech. */
export const LISTEN_TIMEOUT_MS = 15_000;
/** A long wait: the head scratch gives way to the foot tap after this long in thinking. */
export const THINK_TAP_AFTER_MS = 6000;
/** The 5 s rule: a sleeping V that nobody touched stops breathing this long after it fell asleep (also at page load). */
export const ASLEEP_REST_MS = 5000;

export type MascotVariant = 'foot_tap';
export interface MascotTarget { x: number; y: number }

/**
 * Inputs. open, mic, send, cancel and close come from the person; speech (any speech activity, such as an interim result,
 * which restarts the listening timeout) and speech_end from the voice layer; result and failure from the backend.
 * cancel is "the mic stopped or was refused": waking or listening go back to asleep without an error.
 */
export type MascotEvent =
  | { type: 'open' }
  | { type: 'mic' }
  | { type: 'send' }
  | { type: 'speech' }
  | { type: 'speech_end' }
  | { type: 'cancel' }
  | { type: 'result'; target?: MascotTarget | null }
  | { type: 'failure' }
  | { type: 'close' };

export interface SetStateOptions { variant?: MascotVariant; target?: MascotTarget }

export interface MascotOptions { listenTimeoutMs?: number; thinkTapAfterMs?: number; asleepRestMs?: number }

export interface MascotMachine {
  readonly state: MascotState;
  readonly variant: MascotVariant | null;
  readonly target: MascotTarget | null;
  /** True once the sleeping breath has been stopped by the 5 s rule. Only ever true while asleep. */
  readonly still: boolean;
  send(event: MascotEvent): void;
  /** The MascotAsset interface of 4.6: set any state directly. variant applies to thinking, target to highlighting. */
  setState(state: MascotState, opts?: SetStateOptions): void;
  subscribe(listener: () => void): () => void;
  dispose(): void;
}

/** The MascotAsset interface of 4.6, as one name for S3e and the plan. */
export type MascotAsset = Pick<MascotMachine, 'setState'>;

/** What each state does with each input: the table of 4.6, one place. `waking` rows carry where the draw-on ends. */
type Row = { to: MascotState; then?: 'listening' | 'thinking' };
type Table = Partial<Record<MascotEvent['type'], Row | ((e: MascotEvent) => Row)>>;

const wake = (then: 'listening' | 'thinking'): Row => ({ to: 'waking', then });
const toAsleep: Row = { to: 'asleep' };
const toError: Row = { to: 'error' };

export const TRANSITIONS: Record<MascotState, Table> = {
  asleep: { open: wake('listening'), mic: wake('listening'), send: wake('thinking'), failure: toError },
  // the pending word: a send during the draw-on turns the target into thinking, a mic press into listening
  waking: { mic: { to: 'waking', then: 'listening' }, send: { to: 'waking', then: 'thinking' }, cancel: toAsleep, close: toAsleep, failure: toError },
  // speech re-enters listening, which restarts the 15 s timeout; nothing else changes, so nobody is told
  listening: { send: { to: 'thinking' }, speech: { to: 'listening' }, speech_end: { to: 'thinking' }, cancel: toAsleep, close: toAsleep, failure: toError },
  thinking: {
    result: (e) => ((e as { target?: MascotTarget | null }).target ? { to: 'highlighting' } : { to: 'done' }),
    close: toAsleep,
    failure: toError,
  },
  highlighting: { open: { to: 'done' }, mic: { to: 'listening' }, send: { to: 'thinking' }, close: toAsleep, failure: toError },
  done: { mic: { to: 'listening' }, send: { to: 'thinking' }, close: toAsleep, failure: toError },
  // error leaves on the next input; a late result or end of speech is not input
  error: { open: wake('listening'), mic: { to: 'listening' }, send: { to: 'thinking' }, close: toAsleep },
};

export function createMascotMachine(options: MascotOptions = {}): MascotMachine {
  const listenTimeoutMs = options.listenTimeoutMs ?? LISTEN_TIMEOUT_MS;
  const thinkTapAfterMs = options.thinkTapAfterMs ?? THINK_TAP_AFTER_MS;
  const asleepRestMs = options.asleepRestMs ?? ASLEEP_REST_MS;

  let state: MascotState = 'asleep';
  let variant: MascotVariant | null = null;
  let target: MascotTarget | null = null;
  let still = false;
  let pending: 'listening' | 'thinking' = 'listening';
  let timer: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();

  const notify = () => listeners.forEach((l) => l());
  const clear = () => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
  };
  const after = (ms: number, fn: () => void) => {
    clear();
    timer = setTimeout(() => {
      timer = undefined;
      fn();
    }, ms);
  };

  function enter(next: MascotState, opts: SetStateOptions = {}): void {
    clear();
    state = next;
    still = false;
    variant = next === 'thinking' && opts.variant ? opts.variant : null;
    target = next === 'highlighting' && opts.target ? opts.target : null;
    switch (next) {
      case 'asleep':
        after(asleepRestMs, () => {
          still = true;
          notify();
        });
        break;
      case 'waking':
        after(WAKING_MS, () => {
          enter(pending);
          notify();
        });
        break;
      case 'listening':
        after(listenTimeoutMs, () => {
          enter('asleep');
          notify();
        });
        break;
      case 'thinking':
        if (!variant) {
          after(thinkTapAfterMs, () => {
            variant = 'foot_tap';
            notify();
          });
        }
        break;
      case 'highlighting':
        after(HIGHLIGHT_HOLD_MS, () => {
          enter('done');
          notify();
        });
        break;
      case 'done':
        after(DONE_MS, () => {
          enter('asleep');
          notify();
        });
        break;
      case 'error':
        break; // stays until the next input
    }
  }

  enter('asleep'); // the page starts with a sleeping V: its 5 s begin now

  const snapshot = () => `${state}|${variant ?? ''}|${target ? `${target.x},${target.y}` : ''}|${still}`;
  const change = (fn: () => void) => {
    const before = snapshot();
    fn();
    if (snapshot() !== before) notify();
  };

  return {
    get state() { return state; },
    get variant() { return variant; },
    get target() { return target; },
    get still() { return still; },
    send(event) {
      const entry = TRANSITIONS[state][event.type];
      if (!entry) return;
      const row = typeof entry === 'function' ? entry(event) : entry;
      change(() => {
        if (row.then) pending = row.then;
        else if (row.to === 'waking') pending = 'listening';
        if (row.to === 'waking' && state === 'waking') return; // only the pending word changed
        const t = event.type === 'result' ? event.target ?? undefined : undefined;
        enter(row.to, t ? { target: t } : {});
      });
    },
    setState(next, opts) {
      change(() => {
        if (next === 'waking') pending = 'listening'; // a direct waking is not a send: forget an earlier send-wake
        enter(next, opts);
      });
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    dispose() {
      clear();
      listeners.clear();
    },
  };
}
