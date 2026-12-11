// The voice wrapper: Web Speech only where the browser has it, no network call of our own, exactly one outcome per session.
// The mascot and panel side of voice (no API, permission denied, speech during waking) is in chat.test.tsx.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { findRecognition, startVoice, type Outcome, type RecognitionLike } from './voice';
import { S } from './strings';
import { FakeRecognition as PanelRecognition, rig, type Rig } from './testrig';

class FakeRecognition implements RecognitionLike {
  static last: FakeRecognition | null = null;
  lang = '';
  continuous = true;
  interimResults = false;
  onresult: ((e: any) => void) | null = null;
  onerror: ((e: any) => void) | null = null;
  onend: (() => void) | null = null;
  started = 0;
  stopped = 0;
  aborted = 0;
  constructor() { FakeRecognition.last = this; }
  start() { this.started++; }
  stop() { this.stopped++; }
  abort() { this.aborted++; }
  say(parts: { t: string; final: boolean }[]) {
    const results = parts.map((p) => Object.assign([{ transcript: p.t }], { isFinal: p.final }));
    this.onresult?.({ resultIndex: 0, results });
  }
}

function run() {
  const interim: string[] = [];
  const done: Outcome[] = [];
  const session = startVoice(FakeRecognition, { onInterim: (t) => interim.push(t), onDone: (o) => done.push(o) });
  return { interim, done, session, rec: FakeRecognition.last! };
}

describe('findRecognition', () => {
  it('is null where the browser has no speech API (typing is the only way in)', () => {
    expect(findRecognition({})).toBeNull();
  });
  it('finds the standard name, then the webkit one', () => {
    class A {}
    class B {}
    expect(findRecognition({ SpeechRecognition: A })).toBe(A);
    expect(findRecognition({ webkitSpeechRecognition: B })).toBe(B);
    expect(findRecognition({ SpeechRecognition: A, webkitSpeechRecognition: B })).toBe(A);
  });
});

describe('startVoice', () => {
  it('sets one utterance with interim results, starts, and reports interim text as it grows', () => {
    const { rec, interim, done } = run();
    expect(rec.continuous).toBe(false);
    expect(rec.interimResults).toBe(true);
    expect(rec.lang).toMatch(/^en/);
    expect(rec.started).toBe(1);
    rec.say([{ t: 'who owns', final: false }]);
    rec.say([{ t: 'who owns brindle', final: false }]);
    expect(interim).toEqual(['who owns', 'who owns brindle']);
    expect(done).toEqual([]);
  });

  it('a final result ends the session at once with that text, and asks the engine to stop', () => {
    const { rec, done } = run();
    rec.say([{ t: ' who owns brindle mill ', final: true }]);
    expect(done).toEqual([{ kind: 'final', text: 'who owns brindle mill' }]);
    expect(rec.stopped).toBe(1);
    rec.onend?.();
    expect(done.length).toBe(1);
  });

  it('several result segments are joined in order', () => {
    const { rec, done } = run();
    rec.say([{ t: 'who owns', final: true }, { t: 'brindle mill', final: true }]);
    expect(done).toEqual([{ kind: 'final', text: 'who owns brindle mill' }]);
  });

  it('an end with nothing heard is "empty", exactly once', () => {
    const { rec, done } = run();
    rec.onend?.();
    rec.onend?.();
    expect(done).toEqual([{ kind: 'empty' }]);
  });

  it('an end after only interim text uses what was heard', () => {
    const { rec, done } = run();
    rec.say([{ t: 'show the top', final: false }]);
    rec.onend?.();
    expect(done).toEqual([{ kind: 'final', text: 'show the top' }]);
  });

  it.each([
    ['not-allowed', 'denied'],
    ['service-not-allowed', 'denied'],
    ['no-speech', 'empty'],
    ['audio-capture', 'unavailable'],
    ['network', 'unavailable'],
    ['language-not-supported', 'unavailable'],
    ['something-new', 'unavailable'],
  ])('error %s is %s, and the end that follows adds nothing', (code, kind) => {
    const { rec, done } = run();
    rec.onerror?.({ error: code });
    rec.onend?.();
    expect(done).toEqual([{ kind }]);
  });

  it('the engine throwing on start is "unavailable", not an exception', () => {
    class Boom extends FakeRecognition { override start() { throw new Error('already started'); } }
    const done: Outcome[] = [];
    expect(() => startVoice(Boom, { onInterim: () => {}, onDone: (o) => done.push(o) })).not.toThrow();
    expect(done).toEqual([{ kind: 'unavailable' }]);
  });

  it('a constructor that throws is "unavailable" too', () => {
    const Bad = class { constructor() { throw new Error('no'); } } as unknown as new () => RecognitionLike;
    const done: Outcome[] = [];
    startVoice(Bad, { onInterim: () => {}, onDone: (o) => done.push(o) });
    expect(done).toEqual([{ kind: 'unavailable' }]);
  });

  it('abort() silences every later event and aborts the engine', () => {
    const { rec, session, done, interim } = run();
    session.abort();
    expect(rec.aborted).toBe(1);
    rec.say([{ t: 'late', final: true }]);
    rec.onerror?.({ error: 'aborted' });
    rec.onend?.();
    expect(done).toEqual([]);
    expect(interim).toEqual([]);
  });

  it('stop() asks the engine to finish and keep what it heard', () => {
    const { rec, session, done } = run();
    rec.say([{ t: 'who owns', final: false }]);
    session.stop();
    expect(rec.stopped).toBe(1);
    rec.onend?.();
    expect(done).toEqual([{ kind: 'final', text: 'who owns' }]);
  });

  it('an "aborted" error that we did not ask for is an empty ending, not a crash', () => {
    const { rec, done } = run();
    rec.onerror?.({ error: 'aborted' });
    expect(done).toEqual([{ kind: 'empty' }]);
  });

  it('makes no network call of its own', () => {
    const f = vi.fn();
    const saved = (globalThis as any).fetch;
    (globalThis as any).fetch = f;
    try {
      const { rec } = run();
      rec.say([{ t: 'x', final: true }]);
    } finally {
      (globalThis as any).fetch = saved;
    }
    expect(f).not.toHaveBeenCalled();
  });
});

// ---- the panel side: the mascot and the field while the mic is used --------------------------------------------------------------
describe('voice in the panel', () => {
  let current: Rig | null = null;
  afterEach(async () => { await current?.dispose(); current = null; PanelRecognition.last = null; PanelRecognition.count = 0; });
  const open = async (speech: any = PanelRecognition) => (current = await rig({ speech }));
  const rec = () => PanelRecognition.last!;

  it('with no speech API the mic is not drawn at all, there is no voice note and no explain-on-press path, and typing works', async () => {
    const r = await open(null);
    expect(r.root.byAttr('data-chat', 'mic').length).toBe(0);
    expect(r.root.byAttr('data-chat', 'voice-note').length).toBe(0);
    expect(r.root.text).not.toContain('Voice uses');
    expect(r.root.byAttr('data-chat', 'send').length).toBe(1);
    expect(PanelRecognition.count).toBe(0);
    await r.advance(16_000);
    expect(r.mascotState()).toBe('asleep');
    expect(r.root.byAttr('data-chat', 'note').length).toBe(0);
    await r.type('who owns it');
    await r.enter();
    await r.advance(10);
    expect(r.explore).toHaveBeenCalledWith({ text: 'who owns it' });
  });

  it('SF1: the no-speech panel has no "mic" in its text (the welcome line is the typed one), and a panel with speech keeps the mic line', async () => {
    const r = await open(null);
    expect(r.root.byClass('chat-welcome')[0]!.text).toBe(S.welcomeTyped);
    expect(S.welcomeTyped).toBe('Ask about a company or its owners. Type your question.');
    expect(r.root.text.toLowerCase()).not.toContain('mic');
    await r.dispose();
    const r2 = await open();
    expect(r2.root.byClass('chat-welcome')[0]!.text).toBe(S.welcome);
    expect(S.welcome).toContain('mic');
  });

  it('with a speech API the mic is drawn', async () => {
    const r = await open();
    expect(r.root.byAttr('data-chat', 'mic').length).toBe(1);
  });

  it('the exact notice sentence is the popover body (RV11), says nothing about typing staying on the page, and the mic has no tooltip title', async () => {
    const r = await rig({ speech: PanelRecognition, consent: false });
    current = r;
    await r.press('mic');
    const pop = r.root.byAttr('data-chat', 'voice-consent')[0]!;
    expect(pop.text).toContain("Voice uses your browser's speech service, which sends your audio to its provider (Google in Chrome).");
    expect(S.voiceNote).not.toMatch(/typ|stay|page|locally/i);
    expect(r.root.byAttr('data-chat', 'mic')[0]!.getAttribute('title')).toBeNull();
    expect(PanelRecognition.count).toBe(0);
  });

  it('permission denied: the mascot leaves listening, the note says the mic is blocked, typing still works', async () => {
    const r = await open();
    await r.press('mic');
    await r.advance(450);
    expect(r.mascotState()).toBe('listening');
    rec().onerror?.({ error: 'not-allowed' });
    rec().onend?.();
    await r.advance(0);
    expect(r.mascotState()).toBe('asleep');
    expect(r.root.byAttr('data-chat', 'note')[0]!.text).toBe(S.micBlocked);
    await r.advance(16_000);
    expect(r.mascotState()).not.toBe('listening');
    await r.type('top 100');
    await r.enter();
    await r.advance(10);
    expect(r.explore).toHaveBeenCalledWith({ text: 'top 100' });
  });

  it('a mic press wakes the V, then it listens, and the interim words show in the field', async () => {
    const r = await open();
    await r.press('mic');
    expect(r.mascotState()).toBe('waking');
    expect(PanelRecognition.count).toBe(1);
    await r.advance(400);
    expect(r.mascotState()).toBe('listening');
    rec().say('who owns');
    await r.advance(0);
    expect(r.field().value).toBe('who owns');
    expect(r.root.byAttr('data-chat', 'mic')[0]!.getAttribute('aria-pressed')).toBe('true');
  });

  it('the end of speech inside the 400 ms wake (nothing heard) does not leave the V listening for 15 s', async () => {
    const r = await open();
    await r.press('mic');
    expect(r.mascotState()).toBe('waking');
    rec().onend?.(); // speech_end during the draw-on
    await r.advance(0);
    expect(r.mascotState()).toBe('asleep');
    await r.advance(400);
    expect(r.mascotState()).not.toBe('listening');
    await r.advance(15_000);
    expect(r.mascotState()).not.toBe('listening');
    expect(r.root.byAttr('data-chat', 'note')[0]!.text).toBe(S.heardNothing);
  });

  it('a whole short question that ends inside the 400 ms wake fills the field and waits: nothing is sent, the V leaves listening cleanly', async () => {
    const r = await open();
    await r.press('mic');
    rec().say('who owns brindle mill', true);
    await r.advance(0);
    expect(r.explore).not.toHaveBeenCalled();
    expect(r.field().value).toBe('who owns brindle mill');
    await r.advance(400);
    expect(r.mascotState()).toBe('asleep');
    await r.advance(16_000);
    expect(r.explore).not.toHaveBeenCalled();
    expect(r.mascotState()).toBe('asleep');
    expect(r.root.byAttr('data-chat', 'mic')[0]!.getAttribute('aria-pressed')).toBe('false');
    expect(r.turns().length).toBe(0);
  });

  it('a final result after listening never calls explore until send or Enter; then it sends and the V thinks and finishes', async () => {
    let release!: () => void;
    const fx = (await import('../backend/fixture')).createFixtureBackend();
    const slow = await fx.explore({ text: 'x' });
    const r = (current = await rig({ speech: PanelRecognition, backend: { ...fx, explore: () => new Promise((res) => { release = () => res(structuredClone(slow)); }) } }));
    await r.press('mic');
    await r.advance(400);
    rec().say('show only the top 100', true);
    await r.advance(0);
    expect(r.explore).not.toHaveBeenCalled();
    expect(r.field().value).toBe('show only the top 100');
    expect(r.mascotState()).toBe('asleep');
    await r.advance(5_000);
    expect(r.explore).not.toHaveBeenCalled();
    await r.enter();
    await r.advance(0);
    expect(r.explore).toHaveBeenCalledTimes(1);
    expect(r.explore).toHaveBeenCalledWith({ text: 'show only the top 100' });
    expect(r.mascotState()).toBe('waking');
    await r.advance(400);
    expect(r.mascotState()).toBe('thinking');
    release();
    await r.advance(0);
    expect(r.mascotState()).toBe('done');
  });

  it('after a final result one press of the send button sends it', async () => {
    const r = await open();
    await r.press('mic');
    await r.advance(400);
    rec().say('who owns brindle mill', true);
    await r.advance(0);
    expect(r.explore).not.toHaveBeenCalled();
    await r.press('send');
    await r.advance(10);
    expect(r.explore).toHaveBeenCalledTimes(1);
  });

  it('a second mic press (stop and keep) also only fills the field', async () => {
    const r = await open();
    await r.press('mic');
    await r.advance(400);
    rec().say('who owns');
    await r.press('mic');
    rec().onend?.();
    await r.advance(0);
    expect(r.field().value).toBe('who owns');
    expect(r.explore).not.toHaveBeenCalled();
    expect(r.mascotState()).toBe('asleep');
  });

  it('a long question never folds the V: speech activity keeps listening past 15 s, up to 30 s of talking', async () => {
    const r = await open();
    await r.press('mic');
    await r.advance(400);
    for (let i = 1; i <= 10; i++) {
      await r.advance(3000);
      rec().say('who owns ' + 'the very long company name '.repeat(i));
      await r.advance(0);
      expect(r.mascotState(), `after ${i * 3} s`).toBe('listening');
    }
  });

  it('silence for the 15 s timeout still ends listening, and the mic note and recognition are tidied', async () => {
    const r = await open();
    await r.press('mic');
    await r.advance(400 + 15_000);
    expect(r.mascotState()).toBe('asleep');
    expect(rec().aborted).toBe(1); // the engine is not left open behind a sleeping V
    expect(r.root.byAttr('data-chat', 'mic')[0]!.getAttribute('aria-pressed')).toBe('false');
  });

  it('pressing the mic while listening asks the engine to stop and keep what it heard', async () => {
    const r = await open();
    await r.press('mic');
    await r.advance(400);
    rec().say('who owns');
    await r.press('mic');
    expect(rec().stopped).toBe(1);
  });

  it('typing while listening stops the recognition and the V leaves listening', async () => {
    const r = await open();
    await r.press('mic');
    await r.advance(400);
    await r.type('who');
    expect(rec().aborted).toBe(1);
    expect(r.mascotState()).toBe('asleep');
    expect(r.field().value).toBe('who');
  });

  it('Escape in the field stops listening', async () => {
    const r = await open();
    await r.press('mic');
    await r.advance(400);
    r.field().fire('keydown', { key: 'Escape' });
    await r.advance(0);
    expect(rec().aborted).toBe(1);
    expect(r.mascotState()).toBe('asleep');
  });

  it('closing the panel while listening aborts the engine and leaves no timer behind', async () => {
    const r = await open();
    await r.press('mic');
    await r.advance(400);
    const engine = rec();
    await r.unmount();
    expect(engine.aborted).toBe(1);
    expect(vi.getTimerCount()).toBe(0); // the machine's listening timeout is gone
  });

  it('closing the panel while an answer is on its way does not touch the machine or the graph after', async () => {
    let release!: () => void;
    const fx = (await import('../backend/fixture')).createFixtureBackend();
    const s = await fx.explore({ text: 'x' });
    const r = (current = await rig({ speech: null, backend: { ...fx, explore: () => new Promise((res) => { release = () => res(structuredClone(s)); }) } }));
    await r.type('q');
    await r.enter();
    await r.unmount();
    release();
    await r.advance(500);
    expect(r.graph.calls.length).toBe(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('voice makes no network call of its own', async () => {
    const f = vi.fn();
    const saved = (globalThis as any).fetch;
    (globalThis as any).fetch = f;
    try {
      const r = await open();
      await r.press('mic');
      await r.advance(400);
      rec().say('who owns', false);
      rec().say('who owns it', true);
      await r.advance(500);
    } finally {
      (globalThis as any).fetch = saved;
    }
    expect(f).not.toHaveBeenCalled();
  });

  it('with reduced motion the panel still works by voice (the mascot is a still frame, state unchanged)', async () => {
    current = await rig({ speech: PanelRecognition, reduced: true });
    await current.press('mic');
    await current.advance(400);
    expect(current.mascotState()).toBe('listening');
  });
});
