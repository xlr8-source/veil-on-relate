// OWNER-1068 (owner #1068): every Ask answer opens with one short paragraph of verified facts ABOVE its cards. The chat has one slot for it, in the answer turn, before the card:
// a live answer brings it on its step (`summary`), a worked or recorded example gets it from the page's `summarize` hook; no paragraph where the page has none (a refusal, a notice).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { h } from 'preact';
import { createKeyStore } from '../agent/keyStore';
import { SUMMARY_DEADLINE_MS } from '../backend/deadline';
import { createFixtureBackend, DEMO_EXAMPLES } from '../backend/fixture';
import type { ExploreStep } from '../backend/types';
import { isRecordedExample, RECORDED_ANSWERS, RECORDED_INDEX, recordedSummary, runRecordedExample } from '../pages/explore/recordedExamples';
import { caseBridge } from '../savecase/bridge';
import { keepChat } from '../savecase/chat';
import { rig, type Rig } from './testrig';

vi.mock('../graph/GraphPanel', () => ({ GraphPanel: () => h('div', { 'data-testid': 'graph-panel' }) }));

class MemStorage {
  m = new Map<string, string>();
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { this.m.set(k, v); }
  removeItem(k: string) { this.m.delete(k); }
}

const demo = createFixtureBackend({ dataset: 'demo', loadDemo: async () => ({ nodes: [], edges: [], layout: {} }) });
let current: Rig | null = null;
beforeEach(() => { vi.stubGlobal('sessionStorage', new MemStorage()); createKeyStore(); caseBridge.reset(); });
afterEach(async () => { await current?.dispose(); current = null; vi.unstubAllGlobals(); caseBridge.reset(); });

const open = async (props: Record<string, unknown> = {}) => (current = await rig({
  backend: demo,
  props: { examplesOnly: true, recorded: RECORDED_INDEX, runExample: (item: { id: string; question: string }) => (isRecordedExample(item) ? runRecordedExample(item) : Promise.resolve(undefined)), ...props },
}));
const rows = (r: Rig) => r.root.byAttr('data-chat', 'recorded-row');
const RAVEN = RECORDED_ANSWERS.findIndex((e) => e.id === 'recorded-showcase-raven');

describe('a recorded example', () => {
  it('shows its paragraph in the answer turn, above the card and under the labels', async () => {
    const r = await open({ summarize: async (item: { id: string; question: string }) => recordedSummary(item) });
    rows(r)[RAVEN]!.click();
    await r.advance(700);
    const answer = r.turns()[1]!;
    const slot = answer.byAttr('data-chat', 'summary');
    expect(slot).toHaveLength(1);
    expect(slot[0]!.text).toBe(RECORDED_ANSWERS[RAVEN]!.summary);
    expect(slot[0]!.text).toContain('Yara G.');
    const order = answer.all((e) => e === slot[0] || e.getAttribute('data-genui') === 'composed');
    expect(order[0]).toBe(slot[0]);   // the paragraph comes first, then the card
  });

  it('shows no paragraph where the page gives none', async () => {
    const r = await open({ summarize: async () => null });
    rows(r)[0]!.click();
    await r.advance(700);
    expect(r.turns()[1]!.byAttr('data-chat', 'summary')).toHaveLength(0);
  });
});

describe('a live answer', () => {
  it('draws the paragraph its step carries, above the card', async () => {
    const step: ExploreStep = { ...(await demo.explore({ text: 'Who controls Brindle Mill Foods Ltd?' })), summary: 'Brindle Mill Foods Ltd is a company. It has 2 direct holders.' };
    const backend = { ...demo, explore: async () => step };
    current = await rig({ backend, props: { examplesOnly: false } });
    await current.type('Who controls Brindle Mill Foods Ltd?');
    await current.enter();
    await current.advance(700);
    const answer = current.turns().find((t) => t.getAttribute('data-role') === 'answer')!;
    expect(answer.byAttr('data-chat', 'summary')[0]!.text).toBe('Brindle Mill Foods Ltd is a company. It has 2 direct holders.');
  });
});

describe('a saved chat', () => {
  it('keeps the paragraph of its answers', () => {
    const turns = [
      { role: 'user', text: 'q' },
      { role: 'answer', ui: { format: 'ubograph-ui/1', components: [], sync: { highlight: { nodes: [], edges: [] }, glow: [], focus: null } }, caption: null, relate: null, summary: 'A paragraph.' },
    ];
    expect(keepChat(turns)!.find((t) => t.role === 'answer')).toMatchObject({ summary: 'A paragraph.' });
    expect(DEMO_EXAMPLES).toBeTruthy();
  });
});

// REVIEW-1205-G Q1 (make fresh-clone-check): a question handed over from the Landing is asked in the first render that allows it, while the page has read no graph and its tab is still
// starting; the example then waits for the tab. The paragraph came from the hook of THAT render (nothing to read: no paragraph), where a chip clicked later got the hook of its own render.
describe('a worked example that waits for the page', () => {
  it('takes its paragraph from the hook as the page stands when the answer is ready, not as it stood when the question was asked', async () => {
    let release!: () => void;
    const held = new Promise<undefined>((done) => { release = () => done(undefined); });
    const r = await open({ summarize: async () => null, runExample: () => held });
    await r.act(() => { r.root.byAttr('data-chat', 'chip')[0]!.click(); });   // asked while the page holds nothing to read
    await r.setProps({ summarize: async () => 'Brindle Property Ltd is a company.' });   // the graph has loaded and the tab is ready
    release();
    await r.advance(700);
    const answer = r.turns().find((t) => t.getAttribute('data-role') === 'answer')!;
    expect(answer.byAttr('data-chat', 'summary').map((e) => e.text)).toEqual(['Brindle Property Ltd is a company.']);
  });
});

// REVIEW-1205-G P3-7: the page's paragraph hook is bound by the same cap as the live path (deadline.ts), so a hook whose reads hang never holds an example's answer back.
describe('a paragraph hook that never answers', () => {
  it('lets the answer through at the paragraph cap, with no paragraph', async () => {
    const r = await open({ summarize: () => new Promise<string | null>(() => {}) });
    rows(r)[RAVEN]!.click();
    await r.advance(SUMMARY_DEADLINE_MS - 1_000);
    expect(r.turns().filter((t) => t.getAttribute('data-role') === 'answer')).toHaveLength(0);
    await r.advance(1_000 + 700);
    const answers = r.turns().filter((t) => t.getAttribute('data-role') === 'answer');
    expect(answers).toHaveLength(1);
    expect(answers[0]!.byAttr('data-chat', 'summary')).toHaveLength(0);
  });
});
