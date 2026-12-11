import { describe, expect, it } from 'vitest';
import * as parts from './parts';
import { checkView, viewPart } from './parts';

describe('the view part: the size step and the pinned company card', () => {
  // BUG-EXPLORE-1127: Explore opens on 1k, so Focus is no longer the page's default: a case saved in Focus used to carry no step and came back as 1k.
  it('always publishes the step (Focus included), and a pinned company only', () => {
    expect(viewPart('focus', null)).toEqual({ s: 'focus' });
    expect(viewPart('1k', null)).toEqual({ s: '1k' });
    expect(viewPart('focus', { id: 'c:A1', label: 'Company' })).toEqual({ s: 'focus', p: 'c:A1' });
    expect(viewPart('1k', { id: 'c:A1', label: 'Company' })).toEqual({ s: '1k', p: 'c:A1' });
  });
  it('never publishes a pinned person or holding: only company ids go into a case', () => {
    expect(viewPart('focus', { id: 'p:P501', label: 'Person' })).toEqual({ s: 'focus' });
    expect(viewPart('1k', { id: 'e:E1', label: 'Entity' })).toEqual({ s: '1k' });
  });
  it('opening takes only a step the page offers and a pinned node that is a company here; the rest is dropped', () => {
    const ctx = { current: 'focus' as const, steps: ['focus', '1k'] as const, isCompany: (id: string) => id === 'c:A1' };
    expect(checkView({ s: '1k', p: 'c:A1' }, ctx)).toEqual({ size: '1k', pin: 'c:A1' });
    expect(checkView({ s: '10k', p: 'c:GONE' }, ctx)).toEqual({ size: null, pin: null });
    expect(checkView({ s: 'focus' }, ctx)).toEqual({ size: null, pin: null }); // already there
    expect(checkView({ s: '1k' }, { ...ctx, current: '1k' })).toEqual({ size: null, pin: null });
  });
});

describe('OWNER-963: the form part is gone with the question form', () => {
  it('parts.ts has no form rule left (a case saved with a form is read by schema.ts, and ignored on open)', () => {
    expect(Object.keys(parts).sort()).toEqual(['checkView', 'viewPart']);
  });
});
