// The transition table of the seven states, row by row, on fake timers.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MASCOT_STATES, type MascotState } from '../contracts/mascot';
import {
  ASLEEP_REST_MS,
  DONE_MS,
  HIGHLIGHT_HOLD_MS,
  LISTEN_TIMEOUT_MS,
  THINK_TAP_AFTER_MS,
  WAKING_MS,
  createMascotMachine,
  type MascotEvent,
  type MascotMachine,
} from './machine';

const TARGET = { x: 120, y: 340 };
beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** A machine already in the given state, reached by the table's own rows. */
function at(state: MascotState): MascotMachine {
  const m = createMascotMachine();
  const path: Record<MascotState, MascotEvent[]> = {
    asleep: [],
    waking: [{ type: 'open' }],
    listening: [{ type: 'mic' }],
    thinking: [{ type: 'send' }],
    highlighting: [{ type: 'send' }, { type: 'result', target: TARGET }],
    done: [{ type: 'send' }, { type: 'result' }],
    error: [{ type: 'failure' }],
  };
  for (const e of path[state]) {
    m.send(e);
    if (e.type === 'open' || e.type === 'mic' || e.type === 'send') if (state !== 'waking') vi.advanceTimersByTime(WAKING_MS);
  }
  expect(m.state).toBe(state);
  return m;
}

describe('the constants are the 4.6 numbers', () => {
  it('draw-on 400 ms, pointing hold 1200 ms, wave 1000 ms', () => {
    expect([WAKING_MS, HIGHLIGHT_HOLD_MS, DONE_MS]).toEqual([400, 1200, 1000]);
  });
  it('starts asleep, with no variant and no target', () => {
    const m = createMascotMachine();
    expect([m.state, m.variant, m.target]).toEqual(['asleep', null, null]);
  });
});

describe('asleep > waking on open, mic or send', () => {
  for (const type of ['open', 'mic', 'send'] as const) {
    it(`${type}`, () => {
      const m = createMascotMachine();
      m.send({ type });
      expect(m.state).toBe('waking');
    });
  }
  it('other events do nothing while asleep', () => {
    for (const type of ['speech_end', 'result', 'failure', 'close'] as const) {
      const m = createMascotMachine();
      m.send({ type });
      expect(m.state, type).toBe(type === 'failure' ? 'error' : 'asleep');
    }
  });
});

describe('waking > listening (or thinking when text was sent) after the draw-on', () => {
  it('open then 400 ms gives listening', () => {
    const m = at('waking');
    vi.advanceTimersByTime(WAKING_MS - 1);
    expect(m.state).toBe('waking');
    vi.advanceTimersByTime(1);
    expect(m.state).toBe('listening');
  });
  it('mic gives listening', () => {
    const m = createMascotMachine();
    m.send({ type: 'mic' });
    vi.advanceTimersByTime(WAKING_MS);
    expect(m.state).toBe('listening');
  });
  it('send gives thinking', () => {
    const m = createMascotMachine();
    m.send({ type: 'send' });
    vi.advanceTimersByTime(WAKING_MS);
    expect(m.state).toBe('thinking');
  });
  it('a send during the draw-on turns the target into thinking; close folds back to asleep', () => {
    const m = at('waking');
    m.send({ type: 'send' });
    vi.advanceTimersByTime(WAKING_MS);
    expect(m.state).toBe('thinking');
    const n = at('waking');
    n.send({ type: 'close' });
    expect(n.state).toBe('asleep');
    vi.advanceTimersByTime(5000);
    expect(n.state).toBe('asleep');
  });
});

describe('listening', () => {
  it('> thinking on send', () => {
    const m = at('listening');
    m.send({ type: 'send' });
    expect(m.state).toBe('thinking');
  });
  it('> thinking at the end of speech', () => {
    const m = at('listening');
    m.send({ type: 'speech_end' });
    expect(m.state).toBe('thinking');
  });
  it('> asleep on timeout', () => {
    const m = at('listening');
    vi.advanceTimersByTime(LISTEN_TIMEOUT_MS - 1);
    expect(m.state).toBe('listening');
    vi.advanceTimersByTime(1);
    expect(m.state).toBe('asleep');
  });
  it('a 20 s question with speech activity every 3 s never folds the V', () => {
    const m = at('listening');
    for (let t = 0; t < 20_000; t += 3000) {
      vi.advanceTimersByTime(3000);
      expect(m.state).toBe('listening');
      m.send({ type: 'speech' });
    }
    m.send({ type: 'speech_end' });
    expect(m.state).toBe('thinking');
  });
  it('silence for the full timeout after the last speech activity still falls asleep', () => {
    const m = at('listening');
    vi.advanceTimersByTime(LISTEN_TIMEOUT_MS - 1);
    m.send({ type: 'speech' });
    vi.advanceTimersByTime(LISTEN_TIMEOUT_MS - 1);
    expect(m.state).toBe('listening');
    vi.advanceTimersByTime(1);
    expect(m.state).toBe('asleep');
  });
  it('speech activity tells nobody and does nothing outside listening', () => {
    const m = at('listening');
    let n = 0;
    m.subscribe(() => n++);
    m.send({ type: 'speech' });
    expect(n).toBe(0);
    for (const s of ['asleep', 'thinking', 'done', 'error'] as const) {
      const o = at(s);
      o.send({ type: 'speech' });
      expect(o.state).toBe(s);
    }
  });
  it('cancel (mic stopped, permission denied) > asleep, from listening and from waking', () => {
    const m = at('listening');
    m.send({ type: 'cancel' });
    expect(m.state).toBe('asleep');
    vi.advanceTimersByTime(LISTEN_TIMEOUT_MS * 2);
    expect(m.state).toBe('asleep');
    const w = at('waking');
    w.send({ type: 'cancel' });
    expect(w.state).toBe('asleep');
  });
  it('cancel does nothing in the other states', () => {
    for (const s of ['thinking', 'highlighting', 'done', 'error'] as const) {
      const o = at(s);
      o.send({ type: 'cancel' });
      expect(o.state).toBe(s);
    }
  });
  it('the timeout is cancelled once it leaves listening', () => {
    const m = at('listening');
    m.send({ type: 'send' });
    vi.advanceTimersByTime(LISTEN_TIMEOUT_MS * 2);
    expect(m.state).toBe('thinking');
  });
});

describe('thinking', () => {
  it('> done on a result', () => {
    const m = at('thinking');
    m.send({ type: 'result' });
    expect(m.state).toBe('done');
    expect(m.target).toBeNull();
  });
  it('> highlighting on a result with a target, and keeps the target', () => {
    const m = at('thinking');
    m.send({ type: 'result', target: TARGET });
    expect(m.state).toBe('highlighting');
    expect(m.target).toEqual(TARGET);
  });
  it('starts with the head scratch (no variant), taps its foot after a long wait', () => {
    const m = at('thinking');
    expect(m.variant).toBeNull();
    vi.advanceTimersByTime(THINK_TAP_AFTER_MS - 1);
    expect(m.variant).toBeNull();
    vi.advanceTimersByTime(1);
    expect([m.state, m.variant]).toEqual(['thinking', 'foot_tap']);
  });
  it('a result after the tap still goes to done, and the variant is gone', () => {
    const m = at('thinking');
    vi.advanceTimersByTime(THINK_TAP_AFTER_MS);
    m.send({ type: 'result' });
    expect([m.state, m.variant]).toEqual(['done', null]);
  });
  it('a send while thinking stays in thinking', () => {
    const m = at('thinking');
    m.send({ type: 'send' });
    expect(m.state).toBe('thinking');
  });
});

describe('highlighting > done after 1.2 s or the next input', () => {
  it('after 1200 ms', () => {
    const m = at('highlighting');
    vi.advanceTimersByTime(HIGHLIGHT_HOLD_MS - 1);
    expect(m.state).toBe('highlighting');
    vi.advanceTimersByTime(1);
    expect(m.state).toBe('done');
    expect(m.target).toBeNull();
  });
  it('on the next input (send, mic or open)', () => {
    for (const [type, next] of [['send', 'thinking'], ['mic', 'listening'], ['open', 'done']] as const) {
      const m = at('highlighting');
      m.send({ type });
      expect(m.state, type).toBe(next);
      vi.advanceTimersByTime(HIGHLIGHT_HOLD_MS * 2);
      expect(m.target, type).toBeNull();
    }
  });
});

describe('done > asleep after the wave', () => {
  it('after 1000 ms', () => {
    const m = at('done');
    vi.advanceTimersByTime(DONE_MS - 1);
    expect(m.state).toBe('done');
    vi.advanceTimersByTime(1);
    expect(m.state).toBe('asleep');
  });
  it('a new question or mic press during the wave is taken, and the fold-back is cancelled', () => {
    const a = at('done');
    a.send({ type: 'send' });
    expect(a.state).toBe('thinking');
    const b = at('done');
    b.send({ type: 'mic' });
    expect(b.state).toBe('listening');
    vi.advanceTimersByTime(DONE_MS * 2);
    expect([a.state, b.state]).toEqual(['thinking', 'listening']);
  });
});

describe('any > error on failure', () => {
  for (const s of MASCOT_STATES) {
    it(`from ${s}`, () => {
      const m = at(s);
      m.send({ type: 'failure' });
      expect(m.state).toBe('error');
      expect(m.target).toBeNull();
      expect(m.variant).toBeNull();
    });
  }
  it('a failure clears every timer: error stays until the next input', () => {
    const m = at('listening');
    m.send({ type: 'failure' });
    vi.advanceTimersByTime(60_000);
    expect(m.state).toBe('error');
  });
});

describe('error always leaves on the next input', () => {
  const rows: [MascotEvent['type'], MascotState][] = [['open', 'waking'], ['mic', 'listening'], ['send', 'thinking'], ['close', 'asleep']];
  for (const [type, next] of rows) {
    it(`${type} > ${next}`, () => {
      const m = at('error');
      m.send({ type } as MascotEvent);
      expect(m.state).toBe(next);
    });
  }
  it('a late result or end of speech does not pull it out (they are not input)', () => {
    const m = at('error');
    m.send({ type: 'result', target: TARGET });
    m.send({ type: 'speech_end' });
    expect(m.state).toBe('error');
  });
  it('open from error wakes and then listens', () => {
    const m = at('error');
    m.send({ type: 'open' });
    vi.advanceTimersByTime(WAKING_MS);
    expect(m.state).toBe('listening');
  });
});

describe('any > asleep on close', () => {
  for (const s of MASCOT_STATES) {
    it(`from ${s}`, () => {
      const m = at(s);
      m.send({ type: 'close' });
      expect(m.state).toBe('asleep');
      vi.advanceTimersByTime(60_000);
      expect(m.state).toBe('asleep');
      expect([m.variant, m.target]).toEqual([null, null]);
    });
  }
});

describe('setState (the MascotAsset interface of 4.6)', () => {
  it('a direct waking after an earlier wake-by-send ends in listening, not thinking', () => {
    const m = createMascotMachine();
    m.send({ type: 'send' });
    vi.advanceTimersByTime(WAKING_MS);
    m.send({ type: 'result' });
    vi.advanceTimersByTime(DONE_MS);
    expect(m.state).toBe('asleep');
    m.setState('waking');
    vi.advanceTimersByTime(WAKING_MS);
    expect(m.state).toBe('listening');
  });
  it('a send during a direct waking still turns the target into thinking', () => {
    const m = createMascotMachine();
    m.setState('waking');
    m.send({ type: 'send' });
    vi.advanceTimersByTime(WAKING_MS);
    expect(m.state).toBe('thinking');
  });
  it('sets any of the seven states directly', () => {
    for (const s of MASCOT_STATES) {
      const m = createMascotMachine();
      m.setState(s);
      expect(m.state).toBe(s);
    }
  });
  it('takes the foot_tap variant on thinking and the target on highlighting, and ignores them elsewhere', () => {
    const m = createMascotMachine();
    m.setState('thinking', { variant: 'foot_tap' });
    expect([m.state, m.variant]).toEqual(['thinking', 'foot_tap']);
    m.setState('highlighting', { target: TARGET, variant: 'foot_tap' });
    expect([m.state, m.variant, m.target]).toEqual(['highlighting', null, TARGET]);
    m.setState('listening', { target: TARGET });
    expect([m.state, m.target]).toEqual(['listening', null]);
  });
  it('one-shot states still take their default next step', () => {
    const m = createMascotMachine();
    m.setState('highlighting', { target: TARGET });
    vi.advanceTimersByTime(HIGHLIGHT_HOLD_MS + DONE_MS);
    expect(m.state).toBe('asleep');
  });
  it('error set directly stays until the next input', () => {
    const m = createMascotMachine();
    m.setState('error');
    vi.advanceTimersByTime(60_000);
    expect(m.state).toBe('error');
  });
});

describe('subscribe', () => {
  it('tells listeners each change once, and stops after unsubscribe', () => {
    const m = createMascotMachine();
    const seen: string[] = [];
    const off = m.subscribe(() => seen.push(m.state));
    m.send({ type: 'send' });
    vi.advanceTimersByTime(WAKING_MS);
    m.send({ type: 'result' });
    off();
    vi.advanceTimersByTime(DONE_MS);
    expect(seen).toEqual(['waking', 'thinking', 'done']);
    expect(m.state).toBe('asleep');
  });
  it('an event that changes nothing tells nobody', () => {
    const m = createMascotMachine();
    let n = 0;
    m.subscribe(() => n++);
    m.send({ type: 'close' });
    expect(n).toBe(0);
  });
  it('dispose clears timers', () => {
    const m = createMascotMachine();
    m.send({ type: 'open' });
    m.dispose();
    vi.advanceTimersByTime(WAKING_MS * 3);
    expect(m.state).toBe('waking');
  });
});

describe('options', () => {
  it('shorter listen timeout and tap delay can be set', () => {
    const m = createMascotMachine({ listenTimeoutMs: 1000, thinkTapAfterMs: 500 });
    m.setState('listening');
    vi.advanceTimersByTime(1000);
    expect(m.state).toBe('asleep');
    m.setState('thinking');
    vi.advanceTimersByTime(500);
    expect(m.variant).toBe('foot_tap');
  });
});

describe('the 5 s rule: nothing that starts by itself keeps moving', () => {
  it('the sleeping breath stops (still = true) 5 s after it falls asleep, including at page load', () => {
    expect(ASLEEP_REST_MS).toBe(5000);
    const m = createMascotMachine();
    expect(m.still).toBe(false);
    vi.advanceTimersByTime(ASLEEP_REST_MS - 1);
    expect(m.still).toBe(false);
    vi.advanceTimersByTime(1);
    expect(m.still).toBe(true);
  });
  it('waking the V ends the stillness at once; falling asleep again starts a new 5 s', () => {
    const m = createMascotMachine();
    vi.advanceTimersByTime(ASLEEP_REST_MS);
    m.send({ type: 'open' });
    expect(m.still).toBe(false);
    m.send({ type: 'close' });
    expect(m.still).toBe(false);
    vi.advanceTimersByTime(ASLEEP_REST_MS);
    expect(m.still).toBe(true);
  });
  it('still is never true outside asleep (listening and thinking loops run while the state lasts, bounded by their own exits)', () => {
    for (const s of MASCOT_STATES.filter((x) => x !== 'asleep')) expect(at(s).still, s).toBe(false);
  });
  it('listeners hear the change to still', () => {
    const m = createMascotMachine();
    let n = 0;
    m.subscribe(() => n++);
    vi.advanceTimersByTime(ASLEEP_REST_MS);
    expect(n).toBe(1);
  });
});
