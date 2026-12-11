// @vitest-environment node
// The controller of "Upload your .rl file" (17c): what happens to the demo, the blob URL and the runtime on every path.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLoadedRuntime, tabRuntime } from '../core/relate';
import { fileOf, gz, tiny, withName, world, type World } from './byod.testutil';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { backToDemo, backToFile, byodState, openFile, resetByod } from './loaded';
import { BYOD } from './strings';

let w: World;
beforeEach(() => { w = world(); resetByod(); });
afterEach(() => { resetByod(); setLoadedRuntime(null); });

describe('a good file', () => {
  it('swaps to the loaded runtime, names the file and closes the demo runtime; the blob URL stays alive while the file is open and is revoked by Back to the demo', async () => {
    w.demo.start();
    await openFile(fileOf(gz(withName('visitor')), 'my-data.jsonl.gz'), w.deps);
    expect(byodState()).toMatchObject({ busy: false, error: null, loaded: { name: 'my-data.jsonl.gz' } });
    expect(w.made).toHaveLength(1);
    expect(w.made[0]!.descriptorPath).toMatch(/^blob:http:\/\/127\.0\.0\.1:4955\/.+#store-[0-9a-f]{12}\.jsonl\.gz$/);
    expect(tabRuntime('demo')).toBe(w.made[0]);
    expect(w.log).toContain('demo.close');
    expect(w.urls).toHaveLength(1);
    expect(w.revoked).toEqual([]);   // a worker restart (timeout, crash) re-reads the descriptor's URL: it must outlive the open
    await backToDemo(w.deps);
    expect(w.revoked).toEqual(w.urls);
  });
  it('R3-FIX-1203 (Codex P1-3, Opus P2-1): with REAL blob URLs the file source can still be fetched while the file is open, as a restarted worker does, and is gone after Back to the demo', async () => {
    w.demo.start();
    const real = { ...w.deps, createUrl: (b: Blob) => URL.createObjectURL(b), revokeUrl: (u: string) => URL.revokeObjectURL(u) };
    await openFile(fileOf(gz(withName('visitor'))), real);
    const src = w.made[0]!.descriptorPath!.split('#')[0]!;   // the part of the descriptor path the worker fetches
    expect(src).toMatch(/^blob:/);
    const again = await fetch(src);                           // what the respawned worker does with its original descriptor
    expect(again.ok).toBe(true);
    expect((await again.arrayBuffer()).byteLength).toBeGreaterThan(0);
    await backToDemo(real);
    await expect(fetch(src)).rejects.toThrow();
  });
  it('the demo runtime is not closed or replaced before the loaded one is ready; Back to the demo cancels and revokes', async () => {
    w.demo.start();
    w.next = 'hang';
    const p = openFile(fileOf(gz(withName('visitor'))), w.deps);
    await vi.waitFor(() => expect(w.made).toHaveLength(1));   // the file is read and its runtime is building (it hangs); a fixed sleep raced the read under load
    expect(byodState().busy).toBe(true);
    expect(w.log).not.toContain('demo.close');
    expect(tabRuntime('demo')).not.toBe(w.made[0]);   // the page still reads the demo's own runtime while the file builds
    await backToDemo(w.deps);
    await p;
    expect(byodState()).toMatchObject({ busy: false, loaded: null, error: null });
    expect(w.revoked).toEqual(w.urls);
    expect(w.urls).toHaveLength(1);
  });
  it('Back to the demo while the file is still being read cancels it: no runtime, no blob URL, no error', async () => {
    w.demo.start();
    const p = openFile(fileOf(gz(withName('visitor'))), w.deps);
    expect(byodState().busy).toBe(true);
    await backToDemo(w.deps);
    await p;
    expect(byodState()).toMatchObject({ busy: false, loaded: null, error: null });
    expect(w.made).toHaveLength(0);
    expect(w.urls).toHaveLength(0);
    expect(w.log).toEqual(['demo.start']);
  });
  it('the same file again changes nothing; another file replaces the first and closes it', async () => {
    w.demo.start();
    await openFile(fileOf(gz(withName('visitor'))), w.deps);
    await openFile(fileOf(gz(withName('visitor')), 'again.jsonl.gz'), w.deps);
    expect(w.made).toHaveLength(1);
    expect(byodState().loaded?.name).toBe('mine.jsonl.gz');
    await openFile(fileOf(gz(withName('second')), 'second.jsonl.gz'), w.deps);
    expect(w.made).toHaveLength(2);
    expect(byodState().loaded?.name).toBe('second.jsonl.gz');
    expect(w.log).toContain('v0.close');
    expect(tabRuntime('demo')).toBe(w.made[1]);
    await vi.waitFor(() => expect(w.revoked).toEqual([w.urls[0]]));   // Replace file revokes the first file's URL once it is closed; the second file's stays alive
    await backToDemo(w.deps);
    expect(w.revoked).toEqual(w.urls);
  });
  it('the loaded descriptor carries the figures of the file, not the demo ones', async () => {
    await openFile(fileOf(gz(withName('visitor'))), w.deps);
    expect(byodState().loaded?.descriptor.counts).toEqual(tiny.counts);
    expect(byodState().loaded?.descriptor.pack.raw_sha256).not.toBe(tiny.rawSha256);
  });
});

describe('every error keeps the demo loaded', () => {
  it('a refused file: the plain message, no runtime made, no blob URL, the demo runtime untouched', async () => {
    w.demo.start();
    await openFile(fileOf(new Uint8Array([1, 2, 3, 4])), w.deps);
    expect(byodState()).toMatchObject({ busy: false, error: BYOD.file.notPack, loaded: null });
    expect(w.made).toHaveLength(0);
    expect(w.urls).toHaveLength(0);
    expect(w.log).toEqual(['demo.start']);
  });
  it('a file Relate cannot open: the plain message, the blob URL revoked, the demo still running', async () => {
    w.demo.start();
    w.next = 'failed';
    await openFile(fileOf(gz(withName('visitor'))), w.deps);
    expect(byodState()).toMatchObject({ busy: false, error: BYOD.startFailed, loaded: null });
    expect(w.urls).toHaveLength(1);
    expect(w.revoked).toEqual(w.urls);
    expect(w.log).not.toContain('demo.close');
    expect(tabRuntime('demo')).not.toBe(w.made[0]);
  });
  it('a refused replacement keeps the first file loaded', async () => {
    w.demo.start();
    await openFile(fileOf(gz(withName('visitor'))), w.deps);
    await openFile(fileOf(new Uint8Array([9, 9, 9, 9])), w.deps);
    expect(byodState()).toMatchObject({ error: BYOD.file.notPack, loaded: { name: 'mine.jsonl.gz' } });
    expect(tabRuntime('demo')).toBe(w.made[0]);
  });
  it('a replacement Relate cannot open revokes its own URL only: the first file stays loaded and its URL stays alive', async () => {
    w.demo.start();
    await openFile(fileOf(gz(withName('visitor'))), w.deps);
    w.next = 'failed';
    await openFile(fileOf(gz(withName('second')), 'second.jsonl.gz'), w.deps);
    expect(byodState()).toMatchObject({ error: BYOD.startFailed, loaded: { name: 'mine.jsonl.gz' } });
    expect(w.urls).toHaveLength(2);
    expect(w.revoked).toEqual([w.urls[1]]);
  });
  it('a new try clears the old error', async () => {
    await openFile(fileOf(new Uint8Array([1, 2, 3, 4])), w.deps);
    expect(byodState().error).not.toBeNull();
    await openFile(fileOf(gz(withName('visitor'))), w.deps);
    expect(byodState().error).toBeNull();
  });
});

describe('a file whose graph cannot be read (R3-FIX-1203, Codex P1-2)', () => {
  // The store opens and its counts pass, but the graph projection rejects (a fixed query over the response ceiling, a truncated read). Before, the file was published anyway and
  // Explore kept the previous graph on screen under the new file's name.
  it('is refused in plain words: nothing is published, the demo stays, the new runtime and its URL are closed', async () => {
    w.demo.start();
    w.projection = 'fail';
    await openFile(fileOf(gz(withName('visitor'))), w.deps);
    expect(byodState()).toMatchObject({ busy: false, loaded: null, error: BYOD.graphFailed });
    expect(tabRuntime('demo')).not.toBe(w.made[0]);
    expect(w.log).toEqual(['demo.start', 'v0.start', 'v0.close']);
    expect(w.revoked).toEqual(w.urls);
  });
  it('a replacement whose graph cannot be read keeps the first file published, with its graph, runtime and URL', async () => {
    w.demo.start();
    await openFile(fileOf(gz(withName('visitor'))), w.deps);
    const first = byodState().loaded!;
    w.projection = 'fail';
    await openFile(fileOf(gz(withName('second')), 'second.jsonl.gz'), w.deps);
    expect(byodState()).toMatchObject({ busy: false, error: BYOD.graphFailed });
    expect(byodState().loaded).toBe(first);
    expect(tabRuntime('demo')).toBe(w.made[0]);
    expect(w.log).toContain('v1.close');
    expect(w.log).not.toContain('v0.close');
    expect(w.revoked).toEqual([w.urls[1]]);
  });
  it('the published file carries the graph that was read, so graph, counts and identity arrive together', async () => {
    w.deps.project = async () => { w.projected++; return { nodes: [{ id: 'c:1' }], edges: [], reads: [{ name: 'graph_nodes' }] } as never; };
    await openFile(fileOf(gz(withName('visitor'))), w.deps);
    expect(byodState().loaded?.graph).toEqual({ nodes: [{ id: 'c:1' }], edges: [], layout: {} });
    expect(w.projected).toBe(1);
  });
});

describe('back to the demo', () => {
  it('drops the loaded runtime (closed first), gives tabRuntime back to the demo and starts the demo runtime again', async () => {
    w.demo.start();
    await openFile(fileOf(gz(withName('visitor'))), w.deps);
    w.log.length = 0;
    await backToDemo(w.deps);
    expect(byodState()).toMatchObject({ loaded: null, error: null, busy: false });
    expect(w.log).toEqual(['v0.close', 'demo.start']);
    expect(tabRuntime('demo')).not.toBe(w.made[0]);
  });
  it('does nothing when no file is loaded', async () => {
    await backToDemo(w.deps);
    expect(w.log).toEqual([]);
  });
  it('R3-FIX2-1203 (Codex P2-3, Opus P3-1): a Back to the demo whose close is slow revokes only the URL of the file it closes; a file opened meanwhile keeps its URL and the demo is not started under it', async () => {
    w.demo.start();
    await openFile(fileOf(gz(withName('visitor')), 'first.jsonl.gz'), w.deps);
    const first = w.made[0]!;
    let finishClose: () => void = () => {};
    const slow = new Promise<void>((resolve) => { finishClose = resolve; });
    const close = first.close;
    first.close = async () => { await slow; await close(); };   // the first file's worker takes its time to close
    w.log.length = 0;
    const back = backToDemo(w.deps);
    await openFile(fileOf(gz(withName('second')), 'second.jsonl.gz'), w.deps);   // a new file opens while the first is still closing
    expect(byodState().loaded?.name).toBe('second.jsonl.gz');
    finishClose();
    await back;
    expect(w.revoked).toEqual([w.urls[0]]);   // the first file's URL only: the second file's (urls[1]) is alive, a restart of its worker can still read it
    expect(w.log).not.toContain('demo.start');
    expect(byodState().loaded?.name).toBe('second.jsonl.gz');
    await backToDemo(w.deps);
    expect(w.revoked).toEqual(w.urls);   // and leaving the second file revokes its URL then
  });
});

describe('Back to the demo keeps the file in the tab (OWNER-985)', () => {
  const open = async (name = 'mine.jsonl.gz', world = 'visitor'): Promise<void> => { await openFile(fileOf(gz(withName(world)), name), w.deps); };

  it('the file is named in the state, the demo is the active source again, and the file runtime and blob URL are released', async () => {
    w.demo.start();
    await open();
    await backToDemo(w.deps);
    expect(byodState()).toMatchObject({ loaded: null, kept: 'mine.jsonl.gz', busy: false, error: null });
    expect(w.made.map((r) => r as unknown)).not.toContain(tabRuntime('demo'));   // the page's runtime is the registry's demo, never one built for the file
    expect(w.revoked).toEqual(w.urls);   // nothing keeps a store or a URL alive while the demo is shown: only the bytes
    expect(w.made[0]!.state().s).toBe('off');
  });
  it('Back to the file opens the same file again with no file picked: its runtime is rebuilt, its graph and counts are its own, the demo closes', async () => {
    w.demo.start();
    await open();
    const first = byodState().loaded!;
    await backToDemo(w.deps);
    w.log.length = 0;
    await backToFile(w.deps);
    expect(w.made).toHaveLength(2);
    expect(byodState()).toMatchObject({ busy: false, error: null, kept: null, loaded: { name: 'mine.jsonl.gz', counts: first.counts } });
    expect(byodState().loaded!.descriptor.pack.raw_sha256).toBe(first.descriptor.pack.raw_sha256);
    expect(byodState().loaded!.runtime).toBe(w.made[1]);
    expect(tabRuntime('demo')).toBe(w.made[1]);
    expect(w.projected).toBe(2);   // the graph of the rebuilt store was read again, not carried over
    expect(w.log).toContain('demo.close');
    expect(w.urls).toHaveLength(2);
    expect(w.urls[1]).not.toBe(w.urls[0]);   // a new URL for the new runtime; the first one stays revoked
    expect(w.revoked).toEqual([w.urls[0]]);
    await backToDemo(w.deps);
    expect(w.revoked).toEqual(w.urls);
    expect(byodState().kept).toBe('mine.jsonl.gz');   // and again: the file survives any number of trips
  });
  it('a file replaced while the demo is shown replaces the kept one: only the newest file is kept', async () => {
    w.demo.start();
    await open('first.jsonl.gz', 'visitor');
    const firstSha = byodState().loaded!.descriptor.pack.raw_sha256;
    await backToDemo(w.deps);
    await open('second.jsonl.gz', 'second');
    const secondSha = byodState().loaded!.descriptor.pack.raw_sha256;
    expect(secondSha).not.toBe(firstSha);
    expect(byodState()).toMatchObject({ loaded: { name: 'second.jsonl.gz' }, kept: null });
    await backToDemo(w.deps);
    expect(byodState().kept).toBe('second.jsonl.gz');
    await backToFile(w.deps);
    expect(byodState().loaded?.name).toBe('second.jsonl.gz');   // never the first file
    expect(byodState().loaded?.descriptor.pack.raw_sha256).toBe(secondSha);
  });
  it('the same bytes picked again while the demo is shown open as the file (no second kept copy)', async () => {
    w.demo.start();
    await open();
    await backToDemo(w.deps);
    await open('again.jsonl.gz');
    expect(byodState()).toMatchObject({ loaded: { name: 'again.jsonl.gz' }, kept: null });
  });
  it('Back to the file does nothing when nothing is kept, while a file is open, or while another open is in progress', async () => {
    w.demo.start();
    await backToFile(w.deps);
    expect(w.made).toHaveLength(0);
    await open();
    await backToFile(w.deps);
    expect(w.made).toHaveLength(1);
    await backToDemo(w.deps);
    w.next = 'hang';
    const p = open('slow.jsonl.gz', 'second');
    await vi.waitFor(() => expect(w.made).toHaveLength(2));
    await backToFile(w.deps);
    expect(w.made).toHaveLength(2);   // busy: refused
    await backToDemo(w.deps);
    await p;
  });
  it('a file Relate cannot reopen: the plain message, the demo untouched, the file still kept, nothing leaked', async () => {
    w.demo.start();
    await open();
    await backToDemo(w.deps);
    w.log.length = 0;
    w.next = 'failed';
    await backToFile(w.deps);
    expect(byodState()).toMatchObject({ busy: false, error: BYOD.startFailed, loaded: null, kept: 'mine.jsonl.gz' });
    expect(w.made.map((r) => r as unknown)).not.toContain(tabRuntime('demo'));   // the page's runtime is the registry's demo, never one built for the file
    expect(w.log).not.toContain('demo.close');
    expect(w.revoked).toEqual(w.urls);   // the URL made for the failed try is revoked too
    w.next = 'ready';
    await backToFile(w.deps);   // a second try works, and clears the error
    expect(byodState()).toMatchObject({ error: null, kept: null, loaded: { name: 'mine.jsonl.gz' } });
  });
  it('a rebuilt store whose graph cannot be read is refused like any open: the file stays kept and the demo stays shown', async () => {
    w.demo.start();
    await open();
    await backToDemo(w.deps);
    w.projection = 'fail';
    await backToFile(w.deps);
    expect(byodState()).toMatchObject({ busy: false, error: BYOD.graphFailed, loaded: null, kept: 'mine.jsonl.gz' });
    expect(w.made.map((r) => r as unknown)).not.toContain(tabRuntime('demo'));   // the page's runtime is the registry's demo, never one built for the file
  });
  it('Back to the demo while the file is coming back cancels it: the demo stays and the file is still kept', async () => {
    w.demo.start();
    await open();
    await backToDemo(w.deps);
    w.next = 'hang';
    const p = backToFile(w.deps);
    await vi.waitFor(() => expect(w.made).toHaveLength(2));
    expect(byodState().busy).toBe(true);
    await backToDemo(w.deps);
    await p;
    expect(byodState()).toMatchObject({ busy: false, loaded: null, kept: 'mine.jsonl.gz' });
    expect(w.made.map((r) => r as unknown)).not.toContain(tabRuntime('demo'));   // the page's runtime is the registry's demo, never one built for the file
    expect(w.revoked).toEqual(w.urls);
  });
  it('D-93: while the demo is shown the file is only a name; the demo never answers with the file, and a refused open does not drop the kept file', async () => {
    w.demo.start();
    await open();
    await backToDemo(w.deps);
    expect(typeof byodState().kept).toBe('string');
    expect(w.made.map((r) => r as unknown)).not.toContain(tabRuntime('demo'));   // the page's runtime is the registry's demo, never one built for the file
    await openFile(fileOf(new Uint8Array([1, 2, 3, 4])), w.deps);   // a refused file
    expect(byodState()).toMatchObject({ error: BYOD.file.notPack, loaded: null, kept: 'mine.jsonl.gz' });
  });
  it('resetByod forgets the kept file', async () => {
    w.demo.start();
    await open();
    await backToDemo(w.deps);
    resetByod();
    expect(byodState().kept).toBeNull();
    await backToFile(w.deps);
    expect(w.made).toHaveLength(1);
  });
});

describe('a Relate file (.rl, routed by its first 8 bytes)', () => {
  const FIX = resolve(__dirname, '..', '..', '..', 'tests', 'fixtures', 'byod');
  const rl = (name: string) => new Uint8Array(readFileSync(resolve(FIX, name)));
  const ZERO = { nodes: { Company: 0, Entity: 0, Person: 0 }, rels: { CONTROLS: 0, MAYBE_SAME: 0, OFFICER_OF: 0 } };
  it('small.rl opens through the .rl route: the descriptor path ends in .rl and the counts shown are the STORE counts the runtime reported', async () => {
    w.demo.start();
    w.counts = { nodes: { Company: 34, Entity: 5, Person: 6 }, rels: { CONTROLS: 30, MAYBE_SAME: 0, OFFICER_OF: 11 } };
    await openFile(fileOf(rl('small.rl'), 'small.rl'), w.deps);
    expect(byodState()).toMatchObject({ busy: false, error: null, loaded: { name: 'small.rl', counts: w.counts } });
    expect(w.made[0]!.descriptorPath).toMatch(/^blob:http:\/\/127\.0\.0\.1:4955\/.+#store-[0-9a-f]{12}\.rl$/);
    expect(w.revoked).toEqual([]);   // open: the URL stays alive for a worker restart
    await backToDemo(w.deps);
    expect(w.revoked).toEqual(w.urls);
  });
  it('the same .rl bytes again change nothing', async () => {
    w.demo.start();
    await openFile(fileOf(rl('small.rl')), w.deps);
    await openFile(fileOf(rl('small.rl'), 'again.rl'), w.deps);
    expect(w.made).toHaveLength(1);
  });
  it('a Parquet-codec file is refused with the clone line: no runtime is made, no blob URL, the demo is untouched', async () => {
    w.demo.start();
    await openFile(fileOf(rl('parquet-codec.rl'), 'cli-default.rl'), w.deps);
    expect(byodState()).toMatchObject({ busy: false, loaded: null, error: BYOD.file.parquet });
    expect(byodState().error).toContain('relate clone --to-snapshot-format json in.rl out.rl');
    expect(w.made).toHaveLength(0);
    expect(w.urls).toHaveLength(0);
    expect(w.log).toEqual(['demo.start']);
  });
  it('a wrong-schema file opens in the engine but is refused in the existing wrong-schema words; the new runtime is closed and the demo stays', async () => {
    w.demo.start();
    w.counts = ZERO;
    await openFile(fileOf(rl('wrong-schema.rl'), 'other.rl'), w.deps);
    const { error, loaded } = byodState();
    expect(loaded).toBeNull();
    expect(error).toContain('The data has no Company nodes. Explore needs the label Company.');
    expect(error).not.toMatch(/[\u2013\u2014]/);
    expect(w.log).toEqual(['demo.start', 'v0.start', 'v0.close']);
    expect(w.revoked).toEqual(w.urls);
    expect(tabRuntime('demo')).not.toBe(w.made[0]);
  });
  it('a pack whose store reports counts is still checked the same way (no new path for packs)', async () => {
    w.demo.start();
    await openFile(fileOf(gz(withName('visitor'))), w.deps);
    expect(byodState().loaded?.counts).toEqual(tiny.counts);
  });
  it('a damaged .rl is refused in plain words and nothing starts', async () => {
    const b = rl('small.rl').slice(0, 12288);
    await openFile(fileOf(b), w.deps);
    expect(byodState().error).toBe(BYOD.file.rlDamaged);
    expect(w.made).toHaveLength(0);
  });
});
