// AI-T1b (SHOULD-1): the panel's own guards stand on their own. ChatInput locks the field, the mic and the send button while the panel cools
// down, and ChatPanel guards ask(), the mic press and the card run action again behind it. This file takes the input's locks away (the input
// is wrapped so it is never disabled) and presses the mic: nothing may start. The guard in onMic is the one this file holds; the ask() and
// card run guards are held in cooldownGuards.test.tsx (initialAsk and a card press reach them without the input).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFixtureBackend } from '../backend/fixture';
import type { Backend } from '../backend/types';
import { FakeRecognition, rig, type Rig } from './testrig';

vi.mock('./input', async (importActual) => {
  const actual = await importActual<typeof import('./input')>();
  const { h } = await import('preact');
  return { ...actual, ChatInput: (p: Parameters<typeof actual.ChatInput>[0]) => h(actual.ChatInput, { ...p, disabled: false, sending: false }) };
});

let current: Rig | null = null;
afterEach(async () => { await current?.dispose(); current = null; FakeRecognition.last = null; FakeRecognition.count = 0; });

const fixture = createFixtureBackend();
async function open() {
  const step = await fixture.explore({ text: 'x' });
  step.cooldown = 30;
  const backend: Backend = { ...fixture, explore: async () => structuredClone(step) };
  const r = (current = await rig({ backend, speech: FakeRecognition }));
  await r.type('first question');
  await r.enter();
  await r.advance(500);
  expect(r.explore).toHaveBeenCalledTimes(1);
  return r;
}

describe('with the input\'s own locks gone, the mic press still starts nothing during the cooldown', () => {
  it('a mic press starts no listening', async () => {
    const r = await open();
    await r.press('mic');
    await r.advance(500);
    expect(FakeRecognition.count).toBe(0);
    expect(r.mascotState()).not.toBe('listening');
  });

  it('after the cooldown the same mic press does start the mic (the guard is the cooldown, not something else)', async () => {
    const r = await open();
    await r.advance(31_000);
    await r.press('mic');
    await r.advance(500);
    expect(FakeRecognition.count).toBe(1);
  });
});
