// OWNER-1040 and OWNER-1041: the introduction of "who are you" is a card of the page: its lead, then three questions from the open file as the card's own `next` block
// (identityView; drawn by the genui lane's NextView). The panel draws no second copy of them under the card. A click on a next question asks it like a typed one, through
// the panel's `onAsk` on the card. Until the genui lane lands, composed.tsx draws no `next` block, so these tests read the step's view and the props the panel hands the card.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { agentStep } from '../agent/answer';
import { IDENTITY, identityView } from '../agent/identity';
import { createFixtureBackend } from '../backend/fixture';
import type { Backend, ExploreStep } from '../backend/types';
import { rig, type Rig } from './testrig';

const seen: { onAsk?: (q: string) => void }[] = [];
vi.mock('../genui', async (orig) => {
  const m = await orig<typeof import('../genui')>();
  return { ...m, GenUiPayload: (p: { onAsk?: (q: string) => void }) => { seen.push(p); return (m.GenUiPayload as unknown as (p: unknown) => unknown)(p); } };
});

let current: Rig | null = null;
afterEach(async () => { await current?.dispose(); current = null; seen.length = 0; });

const EXAMPLES = ['Tell me everything about Lark Labs Ltd', 'Who controls Pine Health Ltd?', 'What does Hollow Oak Group Ltd hold?'];
const introStep = (lang: 'en' | 'fr' = 'en'): ExploreStep => {
  const view = identityView(lang, EXAMPLES);
  return agentStep({ kind: 'answered', text: view.lead, identity: lang, examples: EXAMPLES, view, results: [], tools: [], spent_micro: 100, turns: 1 }, { ranBy: 'relate_tab' });
};

describe('agentStep for an identity answer', () => {
  it('carries the card: the fixed text as its lead, the three examples as its next block, the language, no footer', () => {
    const s = introStep();
    expect(s.view).toEqual({ lead: IDENTITY.en, blocks: [{ k: 'next', title: 'Try asking', items: EXAMPLES }], footer: null, lit: { nodes: [], edges: [] }, lang: 'en' });
    expect(introStep('fr').view).toMatchObject({ lang: 'fr', blocks: [{ k: 'next', title: 'Essayez' }] });
  });
  it('still hands the examples on as `examples` (the U2 harness reads them), and draws no measure line', () => {
    const s = introStep();
    expect(s.examples).toEqual(EXAMPLES);
    expect(s.ui.components[0]).toMatchObject({ kind: 'answer', text: IDENTITY.en, measure_text: null, claims: [] });
  });
  it('a data answer carries no examples', async () => {
    const s = await createFixtureBackend().explore({ text: 'x' });
    expect(s.examples).toBeUndefined();
  });
});

describe('the introduction in the chat', () => {
  const backend = (steps: ExploreStep[]): Backend => { let i = 0; return { ...createFixtureBackend(), explore: async () => structuredClone(steps[Math.min(i++, steps.length - 1)]!) }; };
  it('draws no second set of chips under the card: the three questions belong to the card', async () => {
    current = await rig({ backend: backend([introStep()]) });
    await current.type('Who are you?');
    await current.press('send');
    await current.advance(2000);
    expect(current.root.byAttr('data-chat', 'identity-example')).toHaveLength(0);
    expect(current.root.byAttr('data-chat', 'identity-examples')).toHaveLength(0);
    expect(current.root.byAttr('data-genui', 'composed')[0]!.byClass('gu-cv-lead')[0]!.text).toContain("I'm this page's AI assistant");
  });
  it('hands the card an onAsk that asks the question as if typed', async () => {
    current = await rig({ backend: backend([introStep(), introStep()]) });
    await current.type('Who are you?');
    await current.press('send');
    await current.advance(2000);
    const onAsk = seen.at(-1)!.onAsk!;
    expect(typeof onAsk).toBe('function');
    await current.act(() => { onAsk(EXAMPLES[1]!); });
    await current.advance(2000);
    expect(current.explore).toHaveBeenLastCalledWith({ text: EXAMPLES[1] });
    expect(current.root.byAttr('data-role', 'user').map((t) => t.text).some((t) => t.includes(EXAMPLES[1]!))).toBe(true);
  });
  it('the question bubble reads right to left on its own for a right-to-left question (dir=auto), the Latin name inside it kept in place', async () => {
    current = await rig({ backend: backend([introStep('fr')]) });
    await current.type('\u0623\u062E\u0628\u0631\u0646\u064A \u0639\u0646 Lark Labs Ltd');
    await current.press('send');
    await current.advance(2000);
    expect(current.root.byClass('chat-bubble')[0]!.getAttribute('dir')).toBe('auto');
  });
  it('a data answer has no example chips', async () => {
    current = await rig();
    await current.type('Who controls Brindle Mill Foods Ltd?');
    await current.press('send');
    await current.advance(2000);
    expect(current.root.byAttr('data-chat', 'identity-example')).toHaveLength(0);
  });
});
