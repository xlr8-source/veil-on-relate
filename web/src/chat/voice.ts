// Voice in, through the Web Speech API only where the browser has it. We make no network call of our own (the browser's engine may send
// the audio to its provider; the panel says so in the consent popover that rises from the mic, S.voiceNote, before the mic first turns on). Typing always works: nothing here is
// needed to ask a question, and where there is no engine the panel does not draw the mic.
// A session ends exactly once, with one Outcome. After abort() it says nothing at all.

/** The part of SpeechRecognition we use. */
export interface RecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: any) => void) | null;
  onerror: ((e: any) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
export type RecognitionCtor = new () => RecognitionLike;

/**
 * final: what was said. empty: nothing heard. denied: the microphone is blocked. unavailable: no engine, no audio, no service.
 */
export type Outcome = { kind: 'final'; text: string } | { kind: 'empty' } | { kind: 'denied' } | { kind: 'unavailable' };

export interface VoiceHandlers {
  /** Speech activity: the text heard so far. Fires on each interim result, so a long question keeps the mascot listening. */
  onInterim(text: string): void;
  onDone(outcome: Outcome): void;
}
export interface VoiceSession {
  /** Finish and keep what was heard. */
  stop(): void;
  /** Throw it away. No callback follows. */
  abort(): void;
}

export const VOICE_LANG = 'en-GB';

/** The browser's recognition class, or null. `scope` is the global object (a parameter so tests can pass any). */
export function findRecognition(scope: Record<string, unknown> = globalThis as unknown as Record<string, unknown>): RecognitionCtor | null {
  const c = scope['SpeechRecognition'] ?? scope['webkitSpeechRecognition'];
  return typeof c === 'function' ? (c as RecognitionCtor) : null;
}

const transcriptOf = (results: ArrayLike<ArrayLike<{ transcript?: string }> & { isFinal?: boolean }> | undefined) => {
  const parts: string[] = [];
  let final = true;
  for (let i = 0; results && i < results.length; i++) {
    const r = results[i]!;
    parts.push(String(r[0]?.transcript ?? ''));
    if (!r.isFinal) final = false;
  }
  return { text: parts.join(' ').replace(/\s+/g, ' ').trim(), final: parts.length > 0 && final };
};

export function startVoice(Ctor: RecognitionCtor, h: VoiceHandlers): VoiceSession {
  let finished = false;
  let heard = '';
  let rec: RecognitionLike | null = null;
  const done = (o: Outcome) => {
    if (finished) return;
    finished = true;
    h.onDone(o);
  };
  const session: VoiceSession = {
    stop() { if (!finished) try { rec?.stop(); } catch { /* ending anyway */ } },
    abort() {
      finished = true;
      try { rec?.abort(); } catch { /* nothing to abort */ }
    },
  };
  try {
    rec = new Ctor();
    rec.lang = VOICE_LANG;
    rec.continuous = false;
    rec.interimResults = true;
    rec.onresult = (e) => {
      if (finished) return;
      const { text, final } = transcriptOf(e?.results);
      if (text === '') return;
      heard = text;
      if (final) {
        done({ kind: 'final', text });
        try { rec?.stop(); } catch { /* ending anyway */ }
      } else h.onInterim(text);
    };
    rec.onerror = (e) => {
      const code = String(e?.error ?? '');
      if (code === 'not-allowed' || code === 'service-not-allowed') done({ kind: 'denied' });
      else if (code === 'no-speech' || code === 'aborted') done(heard ? { kind: 'final', text: heard } : { kind: 'empty' });
      else done({ kind: 'unavailable' });
    };
    rec.onend = () => done(heard ? { kind: 'final', text: heard } : { kind: 'empty' });
    rec.start();
  } catch {
    done({ kind: 'unavailable' });
  }
  return session;
}
