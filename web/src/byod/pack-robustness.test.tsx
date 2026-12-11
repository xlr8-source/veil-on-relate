// @vitest-environment node
import { RelateDb } from '@relate/relate-wasm';
import { render } from 'preact';
import { act } from 'preact/test-utils';
import { expect, it, vi } from 'vitest';
import { installDom, mount, tick } from '../genui/testdom';
import { connectWith } from '../core/relate/client';
import { FakeWorker } from '../core/relate/fakeWorker.testutil';
import { startEngine } from '../core/relate/nodeEngine.testutil';
import { loadedRuntime } from '../core/relate/runtime';
import { createCore, LOAD_TEXTS } from '../core/relate/worker';
import { backToDemo, byodState, openFile, resetByod } from './loaded';
import { FileControl, OpenData } from './OpenData';
import { fileOf, tiny, world } from './byod.testutil';
import { gzip, inputs, messageIssues, pickedFile } from './robustness-inputs';

const ORIGIN = 'https://fixture.invalid';

// Run the production client and worker core against real Relate WASM, with the
// worker transport and OPFS replaced by an in-process channel and memory store.
function engineRuntime(bytes: Uint8Array, errors: string[]) {
  return (descriptor: Parameters<typeof loadedRuntime>[0], base: string) => loadedRuntime(descriptor, base, async () => ({
    connect: async () => { throw new Error('Unexpected demo runtime start'); },
    connectWith: (desc, href, onState) => connectWith(desc, href, onState, {
      spawn: () => {
        const transport = new FakeWorker(0);
        const core = createCore({
          post: (msg) => {
            if (msg.op === 'error') errors.push(`${msg.code}: ${msg.message}`);
            queueMicrotask(() => { if (!transport.terminated) transport.send(msg); });
          },
          startWasm: async () => { startEngine(); },
          relate: { RelateDb }, opfs: null, sleep: tick, origin: ORIGIN,
          fetchBytes: async (url) => {
            if (url !== desc.pack.path) throw new Error('Unexpected fixture URL');
            return bytes;
          },
          buildId: 'dev', texts: LOAD_TEXTS, hasWebAssembly: true, now: () => performance.now(),
        });
        transport.postMessage = (msg) => {
          const copy = structuredClone(msg);
          queueMicrotask(() => { if (!transport.terminated) void core.onMessage(copy); });
        };
        return transport;
      },
    }),
  }));
}

const round = (ms: number) => Math.round(ms * 10) / 10;

it.each(inputs)('$id', async (input) => {
  const undo = installDom();
  const w = world();
  const workerErrors: string[] = [];
  resetByod();
  const root = await mount(<><FileControl /><OpenData /></>);
  const errors = () => root.byAttr('data-byod', 'error');
  const button = (control: string) => root.byAttr('data-control', control)[0];
  try {
    if (input.replacing) {
      await act(async () => { await openFile(fileOf(gzip(tiny.raw), 'already-open.jsonl.gz'), w.deps); });
      expect(byodState().loaded?.name).toBe('already-open.jsonl.gz');
    }
    const before = byodState().loaded;
    const bytes = input.bytes();
    const picked = pickedFile(bytes, input.readError);
    const deps = { ...w.deps };
    const start = performance.now();
    let lastBeat = start;
    let lastCpu = process.threadCpuUsage();
    let maxGapMs = 0;
    let maxCpuMs = 0;
    let readerTiming: { gapMs: number; cpuMs: number } | undefined;
    const sample = () => {
      const now = performance.now();
      const cpu = process.threadCpuUsage();
      maxGapMs = Math.max(maxGapMs, now - lastBeat);
      maxCpuMs = Math.max(maxCpuMs, (cpu.user - lastCpu.user + cpu.system - lastCpu.system) / 1_000);
      lastBeat = now;
      lastCpu = cpu;
      return { gapMs: maxGapMs, cpuMs: maxCpuMs };
    };
    const heartbeat = setInterval(sample, 10);
    if (input.build) {
      // wasm-bindgen resolves performance through window in this fake DOM.
      Object.assign(window, { performance: globalThis.performance });
      vi.stubGlobal('Worker', class {});
      deps.base = () => `${ORIGIN}/`;
      deps.createUrl = () => `blob:${ORIGIN}/0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d`;
      deps.runtime = (descriptor, base) => {
        readerTiming = sample();
        return engineRuntime(bytes, workerErrors)(descriptor, base);
      };
    }
    let openMs: number;
    try {
      await act(async () => { await openFile(picked.file, deps); });
      openMs = performance.now() - start;
      await tick(15);
    } finally {
      clearInterval(heartbeat);
    }

    const state = byodState();
    const alert = errors()[0];
    const message = alert?.textContent ?? null;
    const issues = messageIssues(message ?? '', input.inputBytes);
    const actual = state.loaded !== before ? 'accepted' : state.error ? 'refused' : 'no result';
    const peakKiB = process.resourceUsage().maxRSS;
    if (state.loaded) await act(async () => { button('file-menu')!.click(); });
    const enabled = button(state.loaded ? 'replace-file' : 'open-data')?.getAttribute('disabled') === null;
    const foreground = readerTiming ?? { gapMs: maxGapMs, cpuMs: maxCpuMs };
    console.info('PACK_OBSERVATION', JSON.stringify({
      id: input.id, actual, message, issues, reads: picked.reads(), fileBytes: bytes.length,
      openMs: round(openMs), maxGapMs: round(maxGapMs), foregroundGapMs: round(foreground.gapMs),
      foregroundCpuMs: round(foreground.cpuMs), peakKiB, enabled, workerErrors,
    }));

    expect.soft(actual).toBe(input.expected);
    expect.soft(state.busy).toBe(false);
    expect.soft(enabled).toBe(true);
    expect.soft(foreground.cpuMs, 'maximum foreground thread CPU between 10 ms timer samples').toBeLessThan(250);
    expect.soft(peakKiB).toBeLessThan(800_000);
    if (input.reads !== undefined) expect.soft(picked.reads()).toBe(input.reads);
    if (input.message !== undefined) expect.soft(message).toBe(input.message);
    if (input.expected === 'refused') {
      expect.soft(state.loaded).toBe(before);
      expect.soft(errors()).toHaveLength(1);
      expect.soft(alert?.getAttribute('role')).toBe('alert');
      expect.soft(message).toBeTruthy();
      expect.soft(message).toBe(state.error);
      expect.soft(issues).toEqual({ stack: false, path: false, inputBytes: false, tooLong: false });
    } else {
      expect.soft(state.loaded?.descriptor.counts).toEqual(tiny.counts);
      expect.soft(errors()).toHaveLength(0);
    }

    // A second pick with distinct valid bytes must work on the same mounted panel.
    const recovery = gzip(tiny.raw.replace('Alder Retail Ltd', 'Recovery Fixture Ltd'));
    const recoverDeps = input.build ? { ...deps, runtime: engineRuntime(recovery, []) } : w.deps;
    await act(async () => { await openFile(fileOf(recovery, 'recovery.jsonl.gz'), recoverDeps); });
    expect(byodState()).toMatchObject({ busy: false, error: null, loaded: { name: 'recovery.jsonl.gz' } });
    expect(errors()).toHaveLength(0);
  } finally {
    await act(async () => { await backToDemo(w.deps); render(null, root as unknown as Element); });
    resetByod();
    vi.unstubAllGlobals();
    undo();
  }
}, 8_000);
