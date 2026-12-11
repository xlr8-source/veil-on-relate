// The chat panel: the header band (the pair, the V then Archie, and the mode's label and line), the thread (caption, generated cards, the
// Cypher that ran), the try-asking chips, the input and the "N of 50 today" meter. It talks to the data only through the Backend seam and to
// the graph only through the hub of genui (one hub per graph; the newest answer sets the graph's standing state, older answers never do).
//
// The mascot is driven through `send` only, never also through setState (S3d re-check R1). Two traps of the machine are handled here:
//  - a `result` that arrives while the V is still waking (400 ms) would be dropped, so it is held until the wake ends;
//  - a `speech_end` that arrives while waking is dropped by the machine, so the end of speech is turned into `send` (we have text)
//    or `cancel` (nothing heard), both of which waking understands. Interim speech sends `speech`, so a long question never folds the V.
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { BoundView } from '../agent/viewParts';
import type { Backend, ExploreStep, ReplayIndex, ReplayIndexItem, TryAskingItem } from '../backend/types';
import { SUMMARY_DEADLINE_MS, withDeadline } from '../backend/deadline';
import type { Command, UiPayload } from '../contracts/ui';
import { EMPTY_SYNC, GenUiPayload, createActionHub, type GraphDriver } from '../genui';
import { readMs, useReducedMotion } from '../genui/motion';
import { Mascot, useMascotMachine } from '../mascot/Mascot';
import type { Side } from '../mascot/aim';
import { V_PERSONA, chatPersona } from '../mascot/registry';
import { CYPHER_MAX, detectCypher } from './cypherDetect';
import { grantVoiceConsent, hasVoiceConsent } from './consent';
import { ChatInput } from './input';
import { isPagesBuild } from '../app/target';
import { KeyDialog } from './keyDialog';
import type { KeyStore } from '../agent/keyStore';
import { Meter } from './meter';
import { NoKeyCard, type KeyWays } from './noKeyCard';
import { ModeHead, type ModeHeadText } from './ModeHead';
import { PANE_ARCHIE_H, PANE_V, useIdleLife, useStartupHold } from './paneMascot';
import { caseBridge } from '../savecase/bridge';
import { withStanding, type StoredTurn } from '../savecase/chat';
import { useChatCase } from '../savecase/useChatCase';
import { useExampleCase } from '../savecase/useExampleCase';
import { ALLOWANCE_FIXTURE, KEY_GATE, S, busyStart, busyWait, cypherNoticeFor, recordedKicker } from './strings';
import { VOICE_POP_ID, VoicePopover } from './voicePopover';
import { findRecognition, startVoice, type Outcome, type RecognitionCtor, type VoiceSession } from './voice';
import './chat.css';

const CHIPS_ID = 'chat-chips';
/** After the first answer "Try asking" shows this many chips and a More button. */
const CHIPS_FOLDED = 2;

export interface Allowance { used: number; cap: number }

export interface ChatPanelProps {
  backend: Backend;
  /** The mounted graph, or null. The hub is rebuilt when it changes. */
  graph?: GraphDriver | null;
  /** Which side of the V the graph is on (the V points that way). Default left. */
  side?: Side;
  /** The counts behind the "N of 50 today" meter, which is drawn only when showAllowance is true. Explore passes a placeholder and showAllowance={false}. */
  allowance?: Allowance;
  /**
   * Draw the allowance meter and its "N of 50 today" words. Default true. The fixture door and the unknown door have no question budget
   * (the number would be made up), so the page passes false there and nothing is drawn.
   */
  showAllowance?: boolean;
  /** Ignored: the Cypher is always shown (owner E8). Still accepted, so a caller written before that keeps compiling. */
  cypherOpen?: boolean;
  /** The one style hook of the input (see input.tsx). */
  inputStyle?: string;
  /** Whether the panel is shown. False (collapsed or hidden but still mounted): voice is aborted and the mascot gets `close`. Default true. */
  open?: boolean;
  /** The speech engine. Undefined: the browser's own, if any. Null: none (typing only). Tests pass a fake. */
  speech?: RecognitionCtor | null;
  /** A question to ask once, on the first mount (the Landing hands its question to Explore this way). Blank asks nothing. */
  initialAsk?: string;
  /**
   * The page's "leave the answer" seam (Escape, a click on the empty graph): each time this number changes, the hub's standing highlight is
   * cleared and the graph shows nothing lit, so a later hover in and out of an old answer cannot bring it back. Not read on first mount.
   */
  clearSignal?: number;
  /** False hides the "Relate took N ms" line: the fixture door's elapsed_ms is a canned number, never a measurement (ruling T6). Default true. */
  showTiming?: boolean;
  /**
   * No AI is connected: the page's door has none (fixture, or unknown until Health says otherwise). Default false, the live path.
   * True: the chips are the recorded examples (backend.replays), a pick plays backend.replay(id) and says "Recorded example", the field is
   * read-only with its reason in it, and free text and typed Cypher are never sent to backend.explore (G1b modes design sections 1 and 5).
   */
  examplesOnly?: boolean;
  /** Examples for the active database. Other callers use the backend's fixture index. */
  exampleIndex?: ReplayIndex;
  /**
   * OWNER-1034 B: recorded answers (each flagged `recorded`), drawn as a list at the end of the thread while no key is on, not as chips: the foot band cannot grow (only the thread
   * scrolls) and a dozen chips would not fit in it. A row plays like a chip, through `runExample`, and its answer turn is labelled as recorded. None given: no list.
   */
  recorded?: readonly ReplayIndexItem[];
  /**
   * OWNER-1068: the paragraph of verified facts that opens an example's answer (a recorded answer's own, or the page's, composed from its fixed reads). null or none: the answer has no paragraph.
   * A live answer carries its own on its step.
   */
  summarize?(example: ReplayIndexItem): Promise<string | null | undefined>;
  /** Run a shipped example. Null means the tab was unavailable, and undefined leaves the original fixture path in place. A null `relate`: the page answered (S9). */
  runExample?(example: ReplayIndexItem): Promise<{ ui: UiPayload; view?: BoundView; relate: { ms: number; label?: string } | null } | null | undefined>;
  /**
   * Decoration the page lays on the panel's ground (RV40). The panel draws it first in its body, the box between the header band and the
   * foot band, under the thread only (MODE-PANELS b: both bands are opaque). It knows nothing else about it.
   */
  backdrop?: ComponentChildren;
  /** The mode's label and line for the header band, computed by the page (pages/explore/modeHead.ts). None given: the band shows the pair alone. */
  head?: ModeHeadText | null;
  /**
   * WOA-WORDING reconcile (Orbit): Relate runs Trace's fixed queries now (pages/explore/modeHead.ts traceRuns). Only then does the
   * typed-Cypher notice say "Trace shows the Cypher it runs"; default false, the always-true line. The notice is a present-tense line about
   * Trace, so its words are picked when it is drawn, never frozen when it is added (WOA-WORDING fix2, re-check RC-MUST-1).
   */
  traceRuns?: boolean;
  /** The page is starting Relate (Explore): the V holds a still frame until it has started and drawn, so its animation does not take the thread from the first draw. */
  starting?: boolean;
  /**
   * The answers are about other data than the graph beside the panel (Explore with the visitor's file open: Ask has only the demo recordings). Nothing in the thread
   * touches the graph (no sync, no Show on graph, no zoom, no aim at a node) and the cards draw as plain examples, as on the Landing. Default false.
   */
  detached?: boolean;
  /**
   * Where the empty Ask view can send the visitor. The page supplies its Trace switch and the Insights address.
   */
  ways?: KeyWays;
  /**
   * False holds the no-key navigation back while the page is still checking the door's Health. Default true.
   */
  keyCard?: boolean;
  /**
   * AI-KEY-954 (owner #954, #955): the visitor's own key, where the door can take one (keyDoor.ts; absent on a hosted build). With
   * `examplesOnly` the field is replaced by the key line, the worked examples and "Add your AI key"; whenever a key is held, in the gate too, the
   * chat shows Forget key. Without `keys` (a hosted build) the gate says only to pick a worked example.
   */
  keys?: KeyStore;
}

type Turn =
  | { id: number; role: 'user'; text: string; example?: boolean }
  | { id: number; role: 'answer'; ui: UiPayload; view?: BoundView; summary?: string; caption: string | null; relate: { ms: number; label?: string } | null; example?: boolean; fallback?: boolean; legacy?: boolean; recorded?: boolean; run?: string }
  | { id: number; role: 'notice'; text: string; alert: boolean; cypher?: true };

type NewTurn = Turn extends infer T ? (T extends { id: number } ? Omit<T, 'id'> : never) : never;
type Input = { text: string } | { command: Command };

/** The same match the fixture's ask() makes (backend/fixture.ts): case and runs of spaces do not count. */
const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

/** The time Relate took: the sum over the envelopes. Null when no query ran (a restored view). */
function relateTime(step: ExploreStep): { ms: number } | null {
  const list = Array.isArray(step.envelopes) ? step.envelopes : [];
  if (list.length === 0) return null;
  return { ms: list.reduce((n, e) => n + (Number.isFinite(e?.elapsed_ms) ? e.elapsed_ms : 0), 0) };
}

export function ChatPanel(props: ChatPanelProps) {
  const { backend, side = 'left', allowance = ALLOWANCE_FIXTURE, showAllowance = true, inputStyle, open = true, showTiming = true, examplesOnly = false } = props;
  const graph = props.detached ? null : props.graph ?? null;
  const reduced = useReducedMotion();
  const { machine, props: mascotProps } = useMascotMachine();
  // The V's idle life (paneMascot.ts): a look while the machine is asleep and the panel is open and on screen. The 5 s rule of the machine is not
  // applied here: it stopped the V's only motion five seconds after load, and the owner saw a dead V (PANE-MASCOT).
  const [vBox, setVBox] = useState<HTMLElement | null>(null);
  // Cold start (MASCOT-RED-REPRO-1128): while the page starts Relate, and for a moment after, the V holds a still frame so its frames do not starve Relate's first draw.
  const hold = useStartupHold(props.starting === true);
  const idleLook = useIdleLife(vBox, open && machine.state === 'asleep', reduced || hold);

  const [turns, setTurns] = useState<Turn[]>([]);
  // The no-key card (Open Trace, Open Insights, the key steps) is the intro to a thread nobody has used. Once a turn has been in the thread, an emptied one (New case,
  // owner #953: it only empties the chat) does not draw it again, so no Insights button appears out of nothing.
  const spoke = useRef(false);
  if (turns.length > 0) spoke.current = true;
  // the worked example whose answer is the standing one: Save case keeps its id, and opening that case replays it (savecase/useExampleCase.ts)
  const [onScreen, setOnScreen] = useState<{ id: string; question: string } | null>(null);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [listening, setListening] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [chips, setChips] = useState<TryAskingItem[]>([]);
  const [announce, setAnnounce] = useState('');
  const [thinking, setThinking] = useState(false);
  const [chipsOpen, setChipsOpen] = useState(false);
  // Voice consent (RV11): the popover that rises from the mic, and the session's yes (consent.ts: sessionStorage, plus memory).
  const [popOpen, setPopOpen] = useState(false);
  const [consented, setConsented] = useState(hasVoiceConsent);
  const [more, setMore] = useState(false);
  const [chipsMore, setChipsMore] = useState(false);
  // The recorded examples (examplesOnly): null until the index has answered; an empty list when it failed.
  const [loadedExamples, setExamples] = useState<ReplayIndexItem[] | null>(null);
  const examples = props.exampleIndex?.items ?? loadedExamples;
  // OWNER-1065 B: the worked examples are suggested from the start wherever the page holds an index for this store (the demo), with the AI on too, not only where no AI is connected.
  // A chat over the visitor's own file (detached) keeps the try-asking chips: the demo's questions are not about their data.
  const suggest = examplesOnly || (!props.detached && (examples?.length ?? 0) > 0);
  // A 429 from the live door (AI-T1): whole seconds left before the field opens again, 0 when it is open. The step carries the length
  // (ExploreStep.cooldown); the end is a clock time, so a tab that was in the background still opens on time. Nothing is ever sent by it.
  const [wait, setWait] = useState(0);
  const cooling = useRef<ReturnType<typeof setInterval> | null>(null);
  // Set when a cooldown ends: the field is disabled until the render after, so the focus goes back to it in the effect below, not in the timer.
  const refocus = useRef(false);

  const alive = useRef(true);
  const busy = useRef(false);
  const exchangeId = useRef(0);
  const focusCaseInput = useRef(false);
  const nextId = useRef(1);
  const voice = useRef<VoiceSession | null>(null);
  const threadRef = useRef<HTMLDivElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  const micRef = useRef<HTMLButtonElement>(null);
  const fieldRef = useRef<HTMLInputElement>(null);
  // AI-KEY-954: the key dialog, and a redraw when the key store changes (a save, Forget key, or a key the API refused, which reopens the dialog)
  const keys = props.keys;
  const pages = isPagesBuild(); // PAGES-1095: the Pages build has no key slot: the gate keeps its route text and drops the or line, the button and the dialog
  const [keyOpen, setKeyOpen] = useState(false);
  const [, setKeyTick] = useState(0);
  const addRef = useRef<HTMLButtonElement>(null);
  useEffect(() => keys?.subscribe(() => { setKeyTick((n) => n + 1); if (keys.bad()) setKeyOpen(true); }), [keys]);
  // after a save the field appears once the door says the AI is live: it takes the focus then
  const focusFieldNext = useRef(false);
  const closeKey = (saved: boolean) => {
    setKeyOpen(false);
    if (saved) focusFieldNext.current = true;
    else addRef.current?.focus?.();
  };
  useLayoutEffect(() => {
    if (!focusFieldNext.current || examplesOnly || !fieldRef.current) return;
    focusFieldNext.current = false;
    fieldRef.current.focus?.();
  });
  const newestAnswer = useRef<HTMLDivElement | null>(null);
  const newestQuestion = useRef<HTMLDivElement | null>(null);
  const chipsRef = useRef<HTMLDivElement>(null);
  const firstChipRef = useRef<HTMLButtonElement>(null);
  const runRef = useRef<(c: Command) => void>(() => {});
  // The paragraph of an example is composed by the page's hook as it stands when the answer is ready: the question may have been asked many frames before (a question handed over from the
  // Landing is asked while the page has no graph and its tab is still starting), and an exchange keeps the props of the render it began in.
  const summarizeRef = useRef(props.summarize);
  summarizeRef.current = props.summarize;
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const capped = allowance.used >= allowance.cap;
  const resting = wait > 0;
  // Voice is drawn only where the browser has a speech engine (orbit ruling O2): no engine, no mic, no note, no explain-on-press path.
  // With no AI behind the page the mic has nothing to feed, so it is not drawn either.
  const Engine = examplesOnly ? null : props.speech === undefined ? findRecognition() : props.speech;

  // ---- the hub: one per graph; its restore frame must not reach a graph that has gone ------------------------------------
  const bundle = useMemo(() => {
    const guard = { alive: true };
    const driver = graph
      ? { apply: (s: Parameters<GraphDriver['apply']>[0]) => { if (guard.alive) graph.apply(s); }, zoomTo: (id: string) => { if (guard.alive) graph.zoomTo(id); } }
      : null;
    return { guard, hub: createActionHub({ graph: driver, hasGraph: !props.detached, run: (c) => runRef.current(c), base: EMPTY_SYNC }) };
  }, [graph, props.detached]);
  useEffect(() => () => { bundle.guard.alive = false; }, [bundle]);

  // leave the answer: the standing state goes back to nothing lit (the hub applies it to the graph too)
  const lastClear = useRef(props.clearSignal);
  useEffect(() => {
    if (props.clearSignal === lastClear.current) return;
    lastClear.current = props.clearSignal;
    if (bundle.hub.standing() !== EMPTY_SYNC) caseBridge.markActive(null);
    setOnScreen(null);
    bundle.hub.setStanding(EMPTY_SYNC);
  }, [props.clearSignal, bundle]);

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (holdTimer.current) clearTimeout(holdTimer.current);
      if (cooling.current) clearInterval(cooling.current);
      cooling.current = null;
      voice.current?.abort();
      voice.current = null;
      // no `close` event: the machine is disposed with the panel, and an event here could start a timer after its dispose
    };
  }, [machine]);

  useEffect(() => {
    if (!examplesOnly || props.exampleIndex) return;
    let live = true;
    backend.replays().then((r) => { if (live) setExamples(Array.isArray(r?.items) ? r.items : []); }, () => { if (live) setExamples([]); });
    return () => { live = false; };
  }, [backend, examplesOnly, props.exampleIndex]);

  useEffect(() => {
    if (examplesOnly) return;
    let live = true;
    backend.tryAsking().then((t) => { if (live) setChips(Array.isArray(t?.items) ? t.items.filter((i) => i.show_chip) : []); }, () => {});
    return () => { live = false; };
  }, [backend, examplesOnly]);

  // A new answer scrolls to the top of the question that asked it (RV19c), so the question stays whole below the mascot row and the caption
  // follows it (a long answer never lands at its bottom). An answer with no question just before it (a card's command) scrolls to its own top.
  // Anything else (the question just asked, the thinking row, a notice) goes to the bottom of the thread.
  useEffect(() => {
    const el = threadRef.current;
    if (!el) return;
    const answered = !thinking && turns[turns.length - 1]?.role === 'answer';
    const anchor = answered ? (turns[turns.length - 2]?.role === 'user' ? newestQuestion.current : null) ?? newestAnswer.current : null;
    const pad = anchor && typeof getComputedStyle === 'function' ? parseFloat(getComputedStyle(el).paddingTop) || 0 : 0;
    // an empty thread (the welcome and, with no AI, the key card) opens at its top: its end is the card's last line, not what a visitor needs first
    const top = turns.length === 0 ? 0 : anchor && typeof anchor.offsetTop === 'number' ? Math.max(0, anchor.offsetTop - pad) : el.scrollHeight;
    if (typeof el.scrollTo === 'function') el.scrollTo({ top, behavior: reduced ? 'auto' : 'smooth' });
    else el.scrollTop = top;
    measureMore();
  }, [turns.length, thinking, reduced]);

  /** The "more below" cue shows while some of the thread is still under the visible part. Hidden at the bottom. */
  function measureMore() {
    const el = threadRef.current;
    if (!el) return;
    const left = el.scrollHeight - el.scrollTop - el.clientHeight;
    setMore(Number.isFinite(left) && left > 1);
  }
  /** The chip row scrolls sideways at half in the phone sheet: while a chip is still past its end edge it says so (data-more="end"), never a silent clip. */
  function measureChips() {
    const el = chipsRef.current;
    if (!el) return;
    const left = el.scrollWidth - el.scrollLeft - el.clientWidth;
    setChipsMore(Number.isFinite(left) && left > 1);
  }
  /**
   * After a chip asks, the sideways row goes back to its start: a tap on a chip past the edge scrolls the row to show it, and left there the
   * first chip stays cut at the start edge (phone sheet at half). A keyboard user keeps the chip they are on in view: with focus visible on
   * a chip in the row, the row is left where it is.
   */
  /** :focus-visible on this element; false on an engine that does not know the selector (it throws there: iOS before 15.4) */
  function focusVisible(at: Element): boolean {
    try { return typeof at.matches === 'function' && at.matches(':focus-visible'); } catch { return false; }
  }
  function chipsHome() {
    const el = chipsRef.current;
    if (!el || !el.scrollLeft) return;
    const at = typeof document !== 'undefined' ? (document as { activeElement?: Element | null }).activeElement : null;
    if (at && typeof el.contains === 'function' && el.contains(at) && focusVisible(at)) return;
    el.scrollLeft = 0;
    measureChips();
  }
  // the answer re-lays the row (it folds, the sheet goes back to half): it starts from its start again
  useEffect(() => { chipsHome(); }, [turns.length, sending]);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    window.addEventListener('resize', measureMore);
    return () => window.removeEventListener('resize', measureMore);
  }, []);
  // The chip row is measured again when its chips change and when its own box changes (the sheet going from full to half makes it one row).
  useEffect(() => {
    measureChips();
    const el = chipsRef.current;
    if (!el || typeof ResizeObserver !== 'function') return;
    const ro = new ResizeObserver(() => measureChips());
    ro.observe(el);
    return () => ro.disconnect();
  }, [chips, examples, chipsOpen, turns.length]);

  // the panel is hidden but still mounted (a small laptop collapses it): the engine must not keep listening behind it
  // (With `open` false at the very first mount, `close` goes to an asleep machine, which ignores it. That is expected, not a bug.)
  useEffect(() => {
    if (open) return;
    voice.current?.abort();
    voice.current = null;
    setListening(false);
    setPopOpen(false);
    machine.send({ type: 'close' });
  }, [open, machine]);

  // the V gave up (15 s of silence) or moved on: the engine must not stay open behind it
  useEffect(() => {
    if (voice.current && machine.state !== 'waking' && machine.state !== 'listening') {
      voice.current.abort();
      voice.current = null;
      setListening(false);
    }
  }, [machine.state, machine]);

  const add = (t: NewTurn) => setTurns((list) => [...list, { ...t, id: nextId.current++ } as Turn]);

  /** Run `fn` once the V is not waking. A result must not land inside the 400 ms draw-on, where the machine would drop it. */
  const afterWake = (fn: () => void) => {
    if (machine.state !== 'waking') return fn();
    const off = machine.subscribe(() => {
      if (machine.state === 'waking') return;
      off();
      if (alive.current) fn();
    });
  };

  /** Stop the mic. Returns whether it was listening (Escape in the field uses that: only then is the key used up). */
  const stopListening = (): boolean => {
    if (!voice.current) return false;
    voice.current.abort();
    voice.current = null;
    setListening(false);
    machine.send({ type: 'cancel' });
    return true;
  };

  /** Lock the field for `seconds`, counting down once a second, then open it again and say so. It never asks anything itself. The length is
   *  said once to a screen reader here (the live region), not every second; the field's placeholder counts for the eyes. */
  const startCooldown = (seconds: number) => {
    if (cooling.current) clearInterval(cooling.current);
    const end = Date.now() + seconds * 1000;
    setWait(seconds);
    setAnnounce(busyStart(seconds));
    cooling.current = setInterval(() => {
      if (!alive.current) return;
      const left = Math.ceil((end - Date.now()) / 1000);
      if (left > 0) { setWait(left); return; }
      if (cooling.current) clearInterval(cooling.current);
      cooling.current = null;
      refocus.current = true;
      setWait(0);
      setAnnounce(S.busyDone);
    }, 1000);
  };

  // The field opens again: a visitor whose focus was on it (a disabled field drops it) or on nothing gets it back; one who moved on is left alone.
  useEffect(() => {
    if (resting || !refocus.current) return;
    refocus.current = false;
    const input = fieldRef.current;
    const at = typeof document !== 'undefined' ? (document as { activeElement?: Element | null }).activeElement : null;
    if (input && (!at || at === document.body || at === input)) input.focus?.();
  }, [resting]);

  /** The result is delivered, so the panel may take the next input. Busy is held until here, so a double click cannot send twice. */
  const release = () => {
    busy.current = false;
    if (alive.current) setSending(false);
  };

  /** `clear`: the send came from the field or the voice, so the field is emptied as soon as the question is sent. A chip or a card leaves typed text alone. */
  async function exchange(input: Input, shown: string | null, clear: boolean, example: ReplayIndexItem | null = null, restoring = false) {
    const id = ++exchangeId.current;
    const isCurrent = () => alive.current && id === exchangeId.current;
    caseBridge.dismissUndo();
    if (!restoring) caseBridge.markActive(null);
    busy.current = true;
    setSending(true);
    setPopOpen(false);
    setThinking(true);
    setNote(null);
    setAnnounce(S.thinking);
    if (shown !== null) add({ role: 'user', text: shown, ...(example ? { example: true } : {}) });
    if (clear) setText('');
    machine.send({ type: 'send' });
    try {
      const live = example && props.runExample ? await props.runExample(example) : undefined;
      if (!isCurrent()) return;
      const step: Pick<ExploreStep, 'ui'> & Partial<ExploreStep> = example ? live ?? await backend.replay(example.id) : await backend.explore(input);
      if (!isCurrent()) return;
      const ui = step.ui; // kept as the same object for as long as the answer is on screen
      // OWNER-1068: the paragraph of verified facts above the cards: a live answer brings its own, an example's comes from the page's hook (a failed hook leaves it out)
      let summary = step.summary;
      if (summary === undefined && example && summarizeRef.current) {
        summary = (await withDeadline(summarizeRef.current(example).catch(() => null), SUMMARY_DEADLINE_MS, null)) ?? undefined;
        if (!isCurrent()) return;
      }
      const caption = ui?.caption ?? step.state?.caption ?? null;
      const relate = example ? live?.relate ?? null : relateTime(step as ExploreStep);
      const gesture = ui?.mascot?.event === 'gesture' ? ui.mascot.target : null;
      const land = () => {
        setThinking(false);
        add({ role: 'answer', ui, ...(step.view ? { view: step.view } : {}), ...(summary ? { summary } : {}), caption, relate, ...(example ? { example: true, fallback: live === null, legacy: live === undefined, run: example.id, ...(example.recorded ? { recorded: true } : {}) } : {}) });
        setAnnounce(caption ? caption : S.answered);
        setOnScreen(example ? { id: example.id, question: example.question } : null);
        // A 429 keeps what was typed (the visitor asks the same question again once the field opens, with no retyping); the locked field
        // shows the countdown instead of it (the `value` below).
        const cools = !example && typeof step.cooldown === 'number' && step.cooldown > 0;
        if (cools) {
          if (clear) setText(text);
          startCooldown(Math.ceil(step.cooldown!));
        }
        const at = gesture && graph ? graph.screenPos(gesture) : null;
        afterWake(() => { if (isCurrent()) { machine.send({ type: 'result', target: at }); release(); } });
      };
      // The thinking beat (owner E2): the V wakes, then thinks for one beat of the theme (--dur-slow) before the cards build in. The same
      // beat on every door, so a recorded answer never looks faster or slower than a live one. Reduced motion, or a page that cannot read
      // the token, shows the answer at once: script invents no time.
      const beat = reduced ? null : readMs('--dur-slow');
      if (beat === null || beat <= 0) land();
      else afterWake(() => {
        if (!isCurrent()) return;
        holdTimer.current = setTimeout(() => { holdTimer.current = null; if (isCurrent()) land(); }, beat);
      });
    } catch {
      if (!isCurrent()) return;
      setThinking(false);
      setAnnounce(''); // a failure is announced once, by its own alert
      // text that was read as Cypher and failed gets its own line: the visitor should know why, and what to do
      const asCypher = !example && shown !== null && 'command' in input && input.command.op === 'cypher';
      if (clear && asCypher) setText(text); // the notice says "fix the query": the query stays in the field to fix (a plain question stays cleared, owner #895)
      add({ role: 'notice', text: asCypher ? S.cypherFailed : S.failed, alert: true });
      machine.send({ type: 'failure' });
      release();
    }
  }

  function resetThread() {
    const restoreContext = backend.resetChat?.();
    exchangeId.current += 1;
    if (holdTimer.current) clearTimeout(holdTimer.current);
    holdTimer.current = null;
    busy.current = false;
    stopListening();
    machine.send({ type: 'close' });
    bundle.hub.setStanding(EMPTY_SYNC);
    setTurns([]);
    setText('');
    setOnScreen(null);
    setSending(false);
    setThinking(false);
    setPopOpen(false);
    setNote(null);
    setAnnounce('');
    setChipsOpen(false);
    return restoreContext;
  }

  useLayoutEffect(() => caseBridge.bindChat({
    standing: bundle.hub.standing,
    clear(saved) {
      focusCaseInput.current = true;
      if (turns.length === 0 && !text && !busy.current && !voice.current) return null;
      const previous = withStanding(turns, bundle.hub.standing());
      const restoreContext = resetThread();
      if (!text.trim() && (saved || previous.length === 0)) return null;
      return () => {
        if (!alive.current) return;
        restoreContext?.();
        focusCaseInput.current = true;
        setTurns([...previous]);
        setText(text);
        setOnScreen(onScreen);
      };
    },
  }));

  useLayoutEffect(() => {
    if (!open || !focusCaseInput.current || fieldRef.current?.disabled) return;
    focusCaseInput.current = false;
    // AI-KEY-954: with no key there is no field; the first worked example is the chat's next step
    (examplesOnly ? firstChipRef.current : fieldRef.current)?.focus?.();
  });

  useEffect(() => () => {
    caseBridge.dismissUndo();
    caseBridge.markActive(null);
  }, []);

  /** A pick among the recorded examples: the example's own question is the visitor turn (labelled), the replay is the answer. */
  function playExample(item: ReplayIndexItem) {
    if (busy.current) return;
    void exchange({ text: item.question }, item.question, false, item);
  }

  // a saved case that names a worked example plays it here; a door with no example list turns the case away (stale). The recorded answers (no key) are worked examples a case can name
  // too: Save case keeps the id of the one on screen, so the lookup holds that list as well, or a recorded case opened from its address would be turned away.
  const caseExamples = useMemo(() => (examples === null ? (examplesOnly ? null : []) : [...examples, ...(suggest ? props.recorded ?? [] : [])]), [examples, examplesOnly, suggest, props.recorded]);
  useExampleCase(onScreen, caseExamples, (item) => {
    resetThread();
    void exchange({ text: item.question }, item.question, false, item, true);
  });
  // a free-text chat is kept with a saved case (in the list, never the address) and comes back when that case is opened from the list
  // `run` (the example id the answer's Relate proof names, S9) is the page's own mark, not part of a saved chat: a saved chat is compared as JSON
  const kept = useMemo<StoredTurn[]>(() => turns.flatMap((t): StoredTurn[] => (t.role === 'notice' ? [] : [(({ id: _id, run: _run, ...rest }) => rest)(t as Turn & { run?: string }) as StoredTurn])), [turns]);
  useChatCase(kept, (back, example) => {
    resetThread();
    setTurns(back.map((t) => ({ ...t, id: nextId.current++ }) as Turn));
    const asked = back.filter((t) => t.role === 'user' && t.example).at(-1);
    if (example && asked?.role === 'user') setOnScreen({ id: example, question: asked.text });
  });

  /** Where no AI is connected a question is answered only when it IS a recorded one; anything else gets a notice and is sent nowhere. */
  function askExamples(raw: string) {
    const t = raw.trim();
    if (t === '' || busy.current) return;
    const hit = detectCypher(raw) === null ? (examples ?? []).find((e) => norm(e.question) === norm(t)) : undefined;
    if (hit) { playExample(hit); return; }
    caseBridge.dismissUndo();
    caseBridge.markActive(null);
    add({ role: 'user', text: t });
    if (detectCypher(raw) !== null) add({ role: 'notice', text: '', alert: false, cypher: true });
    else add({ role: 'notice', text: keys ? `${S.noAiNotice} ${KEY_GATE.askOwn}` : S.noAiNotice, alert: false });
  }

  /** A question from the field or a chip. Raw Cypher goes as a Cypher command and never to a model. */
  function ask(raw: string, fromField: boolean) {
    if (examplesOnly) return askExamples(raw);
    const t = raw.trim();
    if (t === '' || busy.current || capped || resting) return;
    voice.current?.abort();
    voice.current = null;
    setListening(false);
    const cypher = detectCypher(raw);
    if (cypher !== null && cypher.length > CYPHER_MAX) {
      caseBridge.dismissUndo();
      caseBridge.markActive(null);
      add({ role: 'user', text: t });
      add({ role: 'notice', text: S.tooLong, alert: false });
      return;
    }
    void exchange(cypher !== null ? { command: { op: 'cypher', statement: cypher, why: 'typed by you' } } : { text: t }, t, fromField);
  }
  // The Landing's question, asked once. It is the first non-empty value the page passes, at mount or later: Explore passes it once it knows
  // the question opens With AI (pages/explore/askRoute.ts, FX0d). Kept in a ref, so a re-render, a later value or none never asks again.
  const firstAsk = useRef<string | undefined>(undefined);
  if (firstAsk.current === undefined && props.initialAsk?.trim()) firstAsk.current = props.initialAsk;
  // Where no AI is connected the hand-over waits for the example index, since the match needs it; it runs once, whatever re-renders after.
  const handed = useRef(false);
  useEffect(() => {
    const q = firstAsk.current;
    if (handed.current || !q?.trim() || (examplesOnly && examples === null)) return;
    handed.current = true;
    if (examplesOnly) askExamples(q);
    else ask(q, false);
  }, [examples, examplesOnly, props.initialAsk]);
  // A card's run action is a command for explore(); with no AI behind the page there is nothing to run it, so it is dropped.
  runRef.current = (command) => { if (!examplesOnly && !busy.current && !capped && !resting) void exchange({ command }, null, false); };

  function finished(o: Outcome) {
    voice.current = null;
    setListening(false);
    // `cancel` is understood in waking and in listening, so the V leaves listening cleanly even when the end comes inside the wake
    machine.send({ type: 'cancel' });
    if (o.kind === 'final') {
      // Orbit ruling O3: no auto-send. The heard question fills the field and waits for one press of send (Enter works).
      setText(o.text);
      (dockRef.current?.querySelector?.('input') as HTMLInputElement | null)?.focus?.();
      return;
    }
    setNote(o.kind === 'denied' ? S.micBlocked : o.kind === 'unavailable' ? S.micUnavailable : S.heardNothing);
  }

  function onMic() {
    // while the answer is on its way the mic is disabled in the input (visible); this guard is the second line.
    // The `machine.state === 'thinking'` test below is never hit today (busy is held through thinking); kept as a cheap belt and braces.
    if (!Engine || !open || capped || resting || busy.current || machine.state === 'thinking') return;
    if (voice.current) { voice.current.stop(); return; }
    // RV11: before the first yes of the session the press only asks. No engine is built and nothing listens until "Turn on".
    if (popOpen) { closePop(true); return; }
    if (!consented) { setPopOpen(true); return; }
    startMic(Engine);
  }

  /** Close the consent popover. `refocus`: the focus goes back to the mic (Cancel, Escape, a second press); a click elsewhere keeps its own focus. */
  function closePop(refocus: boolean) {
    setPopOpen(false);
    if (refocus) micRef.current?.focus?.();
  }

  function turnOn() {
    if (!Engine) return;
    grantVoiceConsent();
    setConsented(true);
    closePop(true);
    startMic(Engine);
  }

  function startMic(Ctor: RecognitionCtor) {
    setNote(null);
    machine.send({ type: 'mic' });
    setListening(true);
    let ended = false;
    const session = startVoice(Ctor, {
      onInterim: (heard) => { machine.send({ type: 'speech' }); setText(heard); },
      onDone: (o) => { ended = true; finished(o); },
    });
    if (!ended) voice.current = session;
  }

  const renderTurn = (t: Turn, i: number): ComponentChildren => {
    if (t.role === 'user') {
      return (
        <div class="chat-turn chat-user" data-chat="turn" data-role="user" key={t.id} ref={turns[i + 1]?.role === 'answer' && !turns.slice(i + 2).some((x) => x.role === 'answer') ? newestQuestion : undefined}>
          <p class="chat-bubble" dir="auto">
            {t.example ? <span class="chat-kicker" data-chat="example">{S.exampleKicker}</span> : <span class="chat-sr">{S.you}: </span>}
            {t.text}
          </p>
        </div>
      );
    }
    if (t.role === 'notice') {
      return (
        <div class="chat-turn chat-notice" data-chat="turn" data-role="notice" data-level={t.alert ? 'error' : 'info'} role={t.alert ? 'alert' : 'status'} key={t.id}>
          {t.cypher ? cypherNoticeFor(props.traceRuns === true) : t.text}
        </div>
      );
    }
    const newest = !turns.slice(i + 1).some((x) => x.role === 'answer');
    return (
      <div class="chat-turn chat-answer" data-chat="turn" data-role="answer" key={t.id} ref={newest ? newestAnswer : undefined} {...(t.run && t.relate ? { 'data-relate-run': t.run, 'data-relate-ms': String(Math.round(t.relate.ms)) } : {})}>
        {t.example ? <p class="chat-kicker" data-chat="example">{t.fallback ? S.exampleFallback : t.recorded ? recordedKicker(keys !== undefined) : S.exampleKicker}</p> : null}
        {t.caption ? <p class="chat-caption" data-chat="caption">{t.caption}</p> : null}
        {t.summary ? <p class="chat-summary" data-chat="summary">{t.summary}</p> : null}
        <GenUiPayload payload={t.ui} hub={bundle.hub} applySync={newest} relate={showTiming || t.example ? t.relate : null} recorded={t.legacy === true} view={t.view ?? null} onAsk={(q) => ask(q, false)} />
      </div>
    );
  };

  const empty = turns.length === 0 && !thinking;
  const answered = turns.some((t) => t.role === 'answer');
  // The V is always drawn, alive, on the left. The persona of the registry goes on the right only when it is a still image (Archie, switch on).
  const beside = chatPersona();
  const companion = beside.kind === 'static' ? beside : null;
  // The V and Archie are one pair with one treatment (RV10): no box on either, and the same drawn height (paneMascot.ts: the V's body, Archie's picture).
  // "Try asking" folds to one row after the first answer; More opens the rest (and Fewer folds it again).
  // The chips: the try-asking ones on a live-AI door, the recorded examples (labelled so) where no AI is connected.
  const rows: { id: string; text: string; label: string }[] = suggest
    ? (examples ?? []).map((e) => ({ id: e.id, text: e.question, label: e.question }))
    : chips.map((c) => ({ id: c.id, text: c.text, label: c.chip }));
  // OWNER-1034 B: the recorded answers are a list in the thread, not chips: the foot band never grows (only the thread scrolls), and a dozen chips would not fit in it.
  // After the first question the AI-on door keeps the examples as the chips and More under the answer, not this list under every answer (REVIEW-1205-G O2); the no-AI door keeps its list.
  const recordedList = suggest && (examplesOnly || empty) ? props.recorded ?? [] : [];
  const rowsLabel = suggest ? S.examplesLabel : S.tryAsking;
  const foldChips = answered && rows.length > CHIPS_FOLDED;
  const shownChips = foldChips && !chipsOpen ? rows.slice(0, CHIPS_FOLDED) : rows;

  return (
    <section class="chat-panel" aria-label={S.panel} data-chat="panel" data-empty={empty ? 'true' : undefined}>
      {/* One band, one row: the pair is the mark, the mode's words follow (MODE-PANELS a, c). Opaque, with a hairline: the thread passes under it. */}
      <ModeHead
        class="chat-head" hook={{ 'data-chat': 'head' }} text={props.head}
        mark={<>
          <span class="chat-head-v" ref={setVBox as never}>
            <Mascot {...mascotProps} persona={V_PERSONA} still={hold && machine.state === 'asleep'} look={idleLook ?? undefined} side={side} size={PANE_V} reducedMotion={reduced} />
          </span>
          {/* Archie sits still: one official 2D image (the kit's default pose), a fixed state, held at rest, no status line (the V says the state). No box around it. */}
          {companion ? <Mascot state="asleep" still persona={companion} size={PANE_ARCHIE_H} reducedMotion status={false} /> : null}
        </>}
      />
      {/* The body: the box between the two bands. The page's decoration lies here, under the thread only. */}
      <div class="chat-body">
        {props.backdrop}
        <div class="chat-thread" role="region" aria-label={S.thread} ref={threadRef} tabIndex={0} onScroll={measureMore}>
          {turns.length ? turns.map(renderTurn) : examplesOnly ? (
            <div class="chat-example-intro">
              <p class="chat-welcome">{S.noAiWelcome}</p>
              {!spoke.current && props.keyCard !== false ? <NoKeyCard ways={props.ways} /> : null}
            </div>
          ) : <p class="chat-welcome">{Engine ? S.welcome : S.welcomeTyped}</p>}
          {thinking ? (
            <div class="chat-turn chat-pending" data-chat="pending" aria-hidden="true">
              <span class="chat-skel" />
              <span class="chat-skel" />
              <span class="chat-skel" />
            </div>
          ) : null}
          {recordedList.length > 0 && !thinking ? (
            <section class="chat-recorded" data-chat="recorded" aria-label={S.recordedHeading}>
              <h3 class="chat-recorded-h">{S.recordedHeading}</h3>
              <ul class="chat-recorded-list">
                {recordedList.map((e) => (
                  <li key={e.id}>
                    <button type="button" class="chat-recorded-row" data-chat="recorded-row" dir="auto" disabled={sending} onClick={() => playExample(e)}>{e.question}</button>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
      </div>
      {/* The thread is not a live region (whole cards would be read aloud). This one says a short line: "Thinking", then the caption, or "Answer ready".
          A failure is announced once, by its own alert in the thread. */}
      <div class="chat-sr" role="status" aria-live="polite" data-chat="announce">{announce}</div>
      <div class="chat-foot">
        {/* "More below": a quiet chevron in the foot band, under its hairline, while some of the thread is still under the band. It is never
            drawn over the thread, so it never covers a bubble (MODE-PANELS b). */}
        <div class="chat-more" data-chat="more" data-show={more ? 'true' : undefined} aria-hidden="true">
          <svg class="chat-more-icon" viewBox="2 6 20 12" width="20" height="12" focusable="false"><path d="M6 9.5l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" /></svg>
        </div>
        {rows.length > 0 ? (
          <div
            class="chat-chips" id={CHIPS_ID} role="group" aria-label={rowsLabel} ref={chipsRef} onScroll={measureChips}
            data-folded={foldChips && !chipsOpen ? 'true' : undefined} data-more={chipsMore ? 'end' : undefined}
          >
            <span class="chat-chips-label">{rowsLabel}</span>
            {shownChips.map((c, at) => (
              <button
                type="button" class="chat-chip" data-chat="chip" title={c.text} key={c.id} ref={at === 0 ? firstChipRef : undefined} disabled={sending || (!examplesOnly && (capped || resting))}
                onClick={() => { if (suggest) playExample({ id: c.id, question: c.text }); else ask(c.text, false); chipsHome(); }}
              >{c.label}</button>
            ))}
            {foldChips ? (
              <button type="button" class="chat-chip chat-chip-more" data-chat="chips-more" aria-expanded={chipsOpen ? 'true' : 'false'} aria-controls={CHIPS_ID} onClick={() => setChipsOpen(!chipsOpen)}>
                {chipsOpen ? S.fewerChips : S.moreChips}
              </button>
            ) : null}
          </div>
        ) : null}
        <div class="ask-dock chat-dock" ref={dockRef}>
          {/* AI-KEY-954: with no key there is no field at all (owner #954): the worked examples above, then the gate. OWNER-1015: the gate leads with the shell route (line, command, pointer) and ends with the Add button. */}
          {examplesOnly ? (
            <div class="chat-keygate" data-chat="key-gate">
              <p class="chat-keygate-line" data-chat="key-line">{keys || pages ? KEY_GATE.line : KEY_GATE.pick}</p>
              {keys || pages ? (
                <>
                  <code class="chat-keygate-cmd" data-chat="key-cmd">{KEY_GATE.command}</code>
                  <p class="chat-keygate-self" data-chat="key-self">{KEY_GATE.selfBefore}<code>{KEY_GATE.selfPath}</code>{KEY_GATE.selfAfter}</p>
                </>
              ) : null}
              {keys && !pages ? (
                <>
                  <p class="chat-keygate-or" data-chat="key-or">{KEY_GATE.or}</p>
                  <button type="button" class="chat-keygate-add" data-chat="key-add" ref={addRef} onClick={() => setKeyOpen(true)}>{KEY_GATE.add}</button>
                </>
              ) : null}
            </div>
          ) : (
            <ChatInput
              value={resting ? '' : text}
              sending={sending}
              mic={Engine !== null}
              micRef={micRef}
              fieldRef={fieldRef}
              micPopup={Engine !== null && !consented}
              micExpanded={popOpen}
              micControls={VOICE_POP_ID}
              micPopover={popOpen && Engine ? <VoicePopover onTurnOn={turnOn} onClose={closePop} anchor={micRef} /> : null}
              listening={listening}
              disabled={capped || resting}
              disabledReason={capped ? S.limitReached : busyWait(wait)}
              inputStyle={inputStyle}
              onInput={(v) => { if (voice.current) stopListening(); if (v.trim()) caseBridge.dismissUndo(); setText(v); }}
              onSubmit={() => ask(text, true)}
              onMic={onMic}
              onEscape={stopListening}
            />
          )}
          {keys?.get() ? (
            <p class="chat-keyon" data-chat="key-on">
              <span>{KEY_GATE.on}</span>
              <button type="button" class="chat-keyon-forget" data-chat="key-forget" onClick={() => keys.forget()}>{KEY_GATE.forget}</button>
            </p>
          ) : null}
          {!pages && keyOpen && keys ? <KeyDialog keys={keys} onClose={closeKey} /> : null}
          {note ? <p class="chat-note" data-chat="note" role="status">{note}</p> : null}
          {showAllowance && !examplesOnly ? (
            <div class="chat-meta">
              <Meter used={allowance.used} cap={allowance.cap} />
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
