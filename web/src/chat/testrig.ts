// Test helper (never imported by the app): mounts the chat panel in the fake DOM under fake timers, and drives it.
import { h, render } from 'preact';
import { act } from 'preact/test-utils';
import { vi } from 'vitest';
import type { Backend } from '../backend/types';
import { createFixtureBackend } from '../backend/fixture';
import { FakeElement, graphDouble, installDom } from '../genui/testdom';
import { ChatPanel, type ChatPanelProps } from './ChatPanel';
import { clearVoiceConsent, grantVoiceConsent } from './consent';
import type { RecognitionLike } from './voice';

export class FakeRecognition implements RecognitionLike {
  static last: FakeRecognition | null = null;
  static count = 0;
  lang = '';
  continuous = true;
  interimResults = false;
  onresult: ((e: any) => void) | null = null;
  onerror: ((e: any) => void) | null = null;
  onend: (() => void) | null = null;
  started = 0;
  stopped = 0;
  aborted = 0;
  constructor() { FakeRecognition.last = this; FakeRecognition.count++; }
  start() { this.started++; }
  stop() { this.stopped++; }
  abort() { this.aborted++; }
  say(text: string, final = false) {
    this.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript: text }], { isFinal: final })] });
  }
}

export interface Rig {
  root: FakeElement;
  backend: Backend;
  graph: ReturnType<typeof graphDouble>;
  explore: ReturnType<typeof vi.fn>;
  advance(ms?: number): Promise<void>;
  /** Run a step (an event on the fake recognition, for example) inside act, then let the zero-delay timers run. */
  act(fn: () => Promise<void> | void): Promise<void>;
  /** Re-render the same panel around another graph (the page mounted a new one). */
  setGraph(g: ReturnType<typeof graphDouble> | null): Promise<void>;
  /** Re-render the same panel with other props (for example `open`). */
  setProps(p: Partial<ChatPanelProps>): Promise<void>;
  type(text: string): Promise<void>;
  press(name: string): Promise<void>;
  enter(): Promise<void>;
  /** Close the panel. Timers and the fake DOM stay, so a test can look at what a closed panel left behind. */
  unmount(): Promise<void>;
  /** Close it if open, then restore the real timers and DOM. Idempotent. */
  dispose(): Promise<void>;
  mascotState(): string | null;
  turns(): FakeElement[];
  field(): FakeElement & { value: string };
}

export async function rig(opts: { backend?: Backend; speech?: ChatPanelProps['speech']; reduced?: boolean; /** The voice consent of the session. true (default): granted, so a mic press starts the mic as the older voice tests expect. false: none yet, the popover asks. 'keep': leave it as it is. */ consent?: boolean | 'keep'; props?: Partial<ChatPanelProps>; positions?: Record<string, { x: number; y: number }> } = {}): Promise<Rig> {
  if (opts.consent === false) clearVoiceConsent();
  else if (opts.consent !== 'keep') grantVoiceConsent();
  vi.useFakeTimers();
  const undoDom = installDom({ reduced: opts.reduced });
  const graph = graphDouble(opts.positions ?? {});
  const backend = opts.backend ?? createFixtureBackend();
  const explore = vi.fn(backend.explore.bind(backend));
  const wrapped: Backend = { ...backend, explore: explore as Backend['explore'] };
  const root = new FakeElement('div', null);
  const advance = async (ms = 0) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };
  let extra: Partial<ChatPanelProps> = { ...opts.props };
  let currentGraph: ReturnType<typeof graphDouble> | null = graph;
  const panel = (g: ReturnType<typeof graphDouble> | null) => h(ChatPanel, { backend: wrapped, graph: g, speech: opts.speech === undefined ? null : opts.speech, ...extra });
  await act(async () => {
    render(panel(graph), root as unknown as Element);
    await vi.advanceTimersByTimeAsync(1);
  });
  let open = true;
  let disposed = false;
  // the Ask field (AI-KEY-954: a panel with no key has none, and the key dialog has an input of its own)
  const field = () => root.byAttr('data-chat', 'field')[0]?.byTag('input')[0] as FakeElement & { value: string };
  // the fake element has no `value` property until one is set, and Preact then writes an attribute instead: give it one
  const input = field() as (FakeElement & { value?: string }) | undefined;
  if (input && !('value' in input)) input.value = input.getAttribute('value') ?? '';
  const api: Rig = {
    root, backend: wrapped, graph, explore, advance,
    async act(fn) { await act(async () => { await fn(); await vi.advanceTimersByTimeAsync(0); }); },
    async setGraph(g) { currentGraph = g; await act(async () => { render(panel(g), root as unknown as Element); await vi.advanceTimersByTimeAsync(0); }); },
    async setProps(p) { extra = { ...extra, ...p }; await act(async () => { render(panel(currentGraph), root as unknown as Element); await vi.advanceTimersByTimeAsync(0); }); },
    async type(text) { await act(async () => { field().value = text; field().fire('input'); await vi.advanceTimersByTimeAsync(0); }); },
    async press(name) { await act(async () => { root.byAttr('data-chat', name)[0]!.click(); await vi.advanceTimersByTimeAsync(0); }); },
    async enter() { await act(async () => { field().fire('keydown', { key: 'Enter' }); await vi.advanceTimersByTimeAsync(0); }); },
    async unmount() {
      if (open) await act(() => { render(null, root as unknown as Element); }); // cleanups run when act ends, before any timer
      open = false;
    },
    async dispose() {
      await api.unmount();
      if (!disposed) { disposed = true; vi.useRealTimers(); undoDom(); }
    },
    mascotState() {
      const m = root.byClass('mascot')[0];
      return m?.all((e) => e.attrs.has('data-state'))[0]?.getAttribute('data-state') ?? null;
    },
    turns: () => root.byAttr('data-chat', 'turn'),
    field,
  };
  return api;
}

/** Make the page able to read the motion tokens (the fake window reads none): the thinking beat is one --dur-slow, and without it a question has no pending row. */
export function withTokens(): void {
  (globalThis as unknown as { document: { documentElement: unknown } }).document.documentElement = {};
  (globalThis as unknown as { window: { getComputedStyle: unknown } }).window.getComputedStyle = () => ({ getPropertyValue: (n: string) => (n === '--dur-slow' ? '400ms' : '') });
}
