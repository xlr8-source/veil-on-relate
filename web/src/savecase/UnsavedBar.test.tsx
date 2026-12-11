// OWNER-1025 (owner #1025): the bar a reload shows for an unsaved case: one sentence, three answers.
import { h } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeElement, installDom } from '../genui/testdom';
import { UnsavedBar } from './UnsavedBar';

let undo: (() => void) | null = null;
let root: FakeElement | null = null;
beforeEach(() => { undo = installDom(); });
afterEach(async () => {
  if (root) await act(async () => { (await import('preact')).render(null, root as unknown as Element); });
  root = null;
  undo?.();
});

async function mount() {
  const { render } = await import('preact');
  const calls: string[] = [];
  root = new FakeElement('div', null);
  await act(async () => { render(h(UnsavedBar, { onRestore: () => calls.push('restore'), onSave: () => calls.push('save'), onDiscard: () => calls.push('discard') }), root as unknown as Element); });
  return { r: root, calls };
}

describe('the unsaved case bar', () => {
  it('says "You had an unsaved case." and offers Restore, Save as case and Discard, in that order', async () => {
    const { r } = await mount();
    expect(r.byTag('p').map((x) => x.text)).toEqual(['You had an unsaved case.']);
    expect(r.byTag('button').map((b) => b.text)).toEqual(['Restore', 'Save as case', 'Discard']);
    expect(r.byAttr('data-explore', 'unsaved')).toHaveLength(1);
    expect(r.byTag('section')[0]!.getAttribute('aria-label')).toBe('Unsaved case');
  });

  it('each button does its one thing', async () => {
    const { r, calls } = await mount();
    for (const control of ['unsaved-discard', 'unsaved-restore', 'unsaved-save']) r.byAttr('data-control', control)[0]!.click();
    expect(calls).toEqual(['discard', 'restore', 'save']);
  });

  it('Restore is the one primary answer', async () => {
    const { r } = await mount();
    expect(r.byAttr('data-primary').map((b) => b.text)).toEqual(['Restore']);
  });
});
