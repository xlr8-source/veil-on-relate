// The two ways to explore, named in code `ai` and `relate`: the address words and the safe default (design G1b-modes §2, §5).
import { describe, expect, it } from 'vitest';
import type { Health } from '../../backend/types';
import { aiLive, modeHref, parseMode } from './modes';

const health = (agent: Health['agent']): Health => ({ door: 'fixture', store: { sha: 'x', counts: {} }, agent, relate: 'x' });

describe('parseMode: ?mode=relate is Without AI, everything else is AI', () => {
  it('relate opens Without AI', () => expect(parseMode('relate')).toBe('relate'));
  it('absent, empty, ai and unknown values are AI', () => {
    for (const q of [undefined, null, '', 'ai', 'AI', 'Relate', ' relate', 'relate-only', 'xyz', 'relate,ai']) expect(parseMode(q), String(q)).toBe('ai');
  });
});

describe('modeHref: the address of a mode on Explore', () => {
  it('AI is the plain page, Without AI carries ?mode=relate', () => {
    expect(modeHref('ai')).toBe('#/explore');
    expect(modeHref('relate')).toBe('#/explore?mode=relate');
  });
  it('round trips through parseMode', () => {
    for (const m of ['ai', 'relate'] as const) expect(parseMode(new URLSearchParams(modeHref(m).split('?')[1] ?? '').get('mode'))).toBe(m);
  });
});

describe('aiLive: a live AI exists only with a key or a hosted agent', () => {
  it('true for byok and hosted, false for replay_only and for no health', () => {
    expect(aiLive(health('byok'))).toBe(true);
    expect(aiLive(health('hosted'))).toBe(true);
    expect(aiLive(health('replay_only'))).toBe(false);
    expect(aiLive(null)).toBe(false);
  });
});
