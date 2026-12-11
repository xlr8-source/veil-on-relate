// What the panel hands to GenUiPayload (S3c hand-over notes): one hub for every answer, applySync true for the newest answer only,
// one stable payload object and one stable relate object per answer, the milliseconds from the envelope.
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { GenUiPayloadProps } from '../genui';
import { graphDouble } from '../genui/testdom';

const seen: GenUiPayloadProps[] = [];
vi.mock('../genui/render', async (orig) => {
  const real = await orig<typeof import('../genui/render')>();
  return { ...real, GenUiPayload: (p: GenUiPayloadProps) => { seen.push(p); return real.GenUiPayload(p); } };
});

const { rig } = await import('./testrig');

let current: Awaited<ReturnType<typeof rig>> | null = null;
afterEach(async () => { await current?.dispose(); current = null; seen.length = 0; });

async function ask(r: NonNullable<typeof current>, q: string) {
  await r.type(q);
  await r.enter();
  await r.advance(500);
}

describe('GenUiPayload props from the panel', () => {
  it('applySync is true for the newest answer and false for every older one; one hub serves them all', async () => {
    const r = (current = await rig());
    await ask(r, 'one');
    await ask(r, 'two');
    await ask(r, 'three');
    const last = (ui: unknown) => [...seen].reverse().find((p) => p.payload === ui)!;
    const payloads = [...new Set(seen.map((p) => p.payload))];
    expect(payloads.length).toBe(3);
    expect(last(payloads[0]).applySync).toBe(false);
    expect(last(payloads[1]).applySync).toBe(false);
    expect(last(payloads[2]).applySync).toBe(true);
    expect(new Set(seen.map((p) => p.hub)).size).toBe(1);
  });

  it('the payload and the relate object of an answer keep their identity through every re-render', async () => {
    const r = (current = await rig());
    await ask(r, 'one');
    await r.type('a');
    await r.type('ab');
    await ask(r, 'two');
    const byPayload = new Map<unknown, Set<unknown>>();
    for (const p of seen) byPayload.set(p.payload, (byPayload.get(p.payload) ?? new Set()).add(p.relate));
    expect(byPayload.size).toBe(2);
    for (const relates of byPayload.values()) expect(relates.size).toBe(1);
  });

  it('relate carries the envelope milliseconds', async () => {
    const r = (current = await rig());
    await ask(r, 'one');
    expect(seen[seen.length - 1]!.relate).toEqual({ ms: 5 });
  });

  it('E8: the Cypher is always shown, so the panel hands no cypherOpen to the cards, whatever it was given', async () => {
    const r = (current = await rig());
    await ask(r, 'one');
    expect(seen[seen.length - 1]!).not.toHaveProperty('cypherOpen');
    await current.dispose();
    const r2 = (current = await rig({ props: { cypherOpen: true } }));
    await ask(r2, 'one');
    expect(seen[seen.length - 1]!).not.toHaveProperty('cypherOpen');
    expect(r2.root.byAttr('data-query').some((q) => q.attrs.has('hidden'))).toBe(false);
  });

  it('the hub knows a graph sits beside the cards, even before the graph mounts (so the cards keep one shape on Explore)', async () => {
    const r = (current = await rig());
    await r.setGraph(null);
    await ask(r, 'one');
    expect(seen[seen.length - 1]!.hub.hasGraph).toBe(true);
  });

  it('a new graph gets a new hub, the newest answer sends its state to it, and the old graph hears nothing more', async () => {
    const r = (current = await rig());
    await ask(r, 'one');
    await ask(r, 'two');
    const hub1 = seen[seen.length - 1]!.hub;
    const oldCalls = r.graph.calls.length;
    const second = graphDouble();
    await r.setGraph(second);
    await r.advance(50);
    expect(seen[seen.length - 1]!.hub).not.toBe(hub1);
    expect(second.applied().length).toBe(1);
    expect(second.applied()[0]).toEqual(seen[seen.length - 1]!.payload.sync);
    expect(r.graph.calls.length).toBe(oldCalls);
  });
});
