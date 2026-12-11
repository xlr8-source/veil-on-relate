// OWNER-1034 part B: the recorded answers in the no-key Ask panel. The foot band cannot grow (only the thread scrolls, chatLayout.test), so they are a
// list in the thread, under the welcome, and the foot chips stay the worked examples they were (Brindle first). A row plays through the same playExample as a chip:
// the visitor turn, then the answer turn, which carries the owner's label (a recorded answer; add your own API key to ask your own question).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { h } from 'preact';
import { createKeyStore, type KeyStore } from '../agent/keyStore';
import { createFixtureBackend } from '../backend/fixture';
import demoReplays from '../fixtures/demo-replays.json';
import { caseBridge } from '../savecase/bridge';
import { isRecordedExample, RECORDED_ANSWERS, RECORDED_INDEX, runRecordedExample } from '../pages/explore/recordedExamples';
import { RECORDED_LABEL, recordedKicker, S } from './strings';
import { rig, type Rig } from './testrig';

// the graph drawing is a stand-in: only the chat is tested here
vi.mock('../graph/GraphPanel', () => ({ GraphPanel: () => h('div', { 'data-testid': 'graph-panel' }) }));

class MemStorage {
  m = new Map<string, string>();
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { this.m.set(k, v); }
  removeItem(k: string) { this.m.delete(k); }
}

const demo = createFixtureBackend({ dataset: 'demo', loadDemo: async () => ({ nodes: [], edges: [], layout: {} }) });
let current: Rig | null = null;
let keys: KeyStore;
beforeEach(() => { vi.stubGlobal('sessionStorage', new MemStorage()); keys = createKeyStore(); caseBridge.reset(); });
afterEach(async () => { await current?.dispose(); current = null; vi.unstubAllGlobals(); caseBridge.reset(); });

// the page's own hook: a recorded example answers from the record, anything else falls through to backend.replay
const open = async (props: Record<string, unknown> = {}) => (current = await rig({
  backend: demo,
  props: { examplesOnly: true, recorded: RECORDED_INDEX, runExample: (item: { id: string; question: string }) => (isRecordedExample(item) ? runRecordedExample(item) : Promise.resolve(undefined)), ...props },
}));
const rows = (r: Rig) => r.root.byAttr('data-chat', 'recorded-row');
const chips = (r: Rig) => r.root.byAttr('data-chat', 'chip');
const kickers = (r: Rig) => r.root.byAttr('data-chat', 'example').map((e) => e.text);

describe('the list of recorded answers', () => {
  it('is in the thread, under the welcome, named "Recorded answers", and holds the recorded questions in order', async () => {
    const r = await open();
    const section = r.root.byAttr('data-chat', 'recorded')[0]!;
    expect(section).toBeTruthy();
    expect(r.root.byClass('chat-thread')[0]!.all((e) => e === section)).toHaveLength(1);
    expect(section.getAttribute('aria-label')).toBe(S.recordedHeading);
    expect(S.recordedHeading).toBe('Recorded answers');
    expect(section.byClass('chat-recorded-h')[0]!.text).toBe(S.recordedHeading);
    expect(rows(r).map((e) => e.text)).toEqual(RECORDED_ANSWERS.map((e) => e.question));
  });

  it('is not in the foot: the chips there are the worked examples that were (the backend\'s own two here), and none of them is a recorded answer', async () => {
    const r = await open();
    expect(chips(r).map((c) => c.text)).toEqual(['Who controls Brindle Mill Foods Ltd?', "What is Jane D.'s date of birth?"]);
    for (const c of chips(r)) expect(RECORDED_ANSWERS.map((e) => e.question)).not.toContain(c.text);
    expect(r.root.byClass('chat-foot')[0]!.byAttr('data-chat', 'recorded-row')).toHaveLength(0);
  });

  it('every row is a button that reads its own direction (the Arabic question runs right to left), and there is no link in the list', async () => {
    const r = await open();
    for (const row of rows(r)) { expect(row.localName).toBe('button'); expect(row.getAttribute('dir')).toBe('auto'); }
    const section = r.root.byAttr('data-chat', 'recorded')[0]!;
    expect(section.byTag('a')).toHaveLength(0);
    expect(section.all((e) => e.attrs.has('href'))).toHaveLength(0);
  });

  it('draws nothing when the page hands the chat no recorded answers (a door that has none)', async () => {
    const r = await open({ recorded: undefined });
    expect(r.root.byAttr('data-chat', 'recorded')).toHaveLength(0);
  });

  it('is not drawn in a live chat that has no example index (a door whose store is not the demo): there the field is', async () => {
    const r = await open({ examplesOnly: false });
    expect(r.root.byAttr('data-chat', 'recorded')).toHaveLength(0);
  });
});

describe('playing a recorded answer', () => {
  it('asks nothing: the visitor turn is the example question, the answer is built from the record, explore() and replay() are never called', async () => {
    const r = await open();
    const replay = vi.spyOn(r.backend, 'replay');
    const row = RECORDED_ANSWERS.findIndex((e) => e.id === 'recorded-showcase-raven');
    rows(r)[row]!.click();
    await r.advance(700);
    expect(r.explore).not.toHaveBeenCalled();
    expect(replay).not.toHaveBeenCalled();
    expect(r.turns().map((t) => t.getAttribute('data-role'))).toEqual(['user', 'answer']);
    expect(r.turns()[0]!.text).toContain('Who is at the top of Raven Partners Ltd? Follow the chain all the way up.');
    const answer = r.turns()[1]!;
    // OWNER-1034-B2: the card is the one the page drew in the run (its composed view): the lead, then the control chain, with the Cypher block under it
    const card = answer.byAttr('data-genui', 'composed')[0]!;
    expect(card.text).toContain(RECORDED_ANSWERS.find((e) => e.id === 'recorded-showcase-raven')!.answer);
    expect(card.text).toContain('Yara G.');
    expect(card.text).toContain('Pebble Marsh Engineering Ltd');
    const cypher = answer.byAttr('data-kind', 'cypher_block')[0]!;
    expect(cypher.text).toContain('MATCH p = (top)-[:CONTROLS*1..8]->(:Company {id: $id})');
    expect(cypher.text).toContain('c:ZZ031168');
  });

  it('the answer turn carries the owner\'s label, after "Worked example"; the visitor turn says only "Worked example"', async () => {
    const r = await open({ keys });
    rows(r)[0]!.click();
    await r.advance(700);
    expect(kickers(r)).toEqual([S.exampleKicker, `Worked example · ${RECORDED_LABEL}`]);
    expect(kickers(r)[1]).toBe(recordedKicker(true));
    expect(RECORDED_LABEL).toBe('a recorded answer; add your own API key to ask your own question');
  });

  it('where no key can be added (a hosted build, no key store) the label says only that it is recorded, and no word of a key', async () => {
    const r = await open();
    rows(r)[0]!.click();
    await r.advance(700);
    expect(kickers(r)[1]).toBe('Worked example · a recorded answer');
    expect(kickers(r)[1]).not.toMatch(/key/i);
  });

  it('claims no run: no "ran in Relate", no milliseconds, no data-relate line; the card says the rows are recorded', async () => {
    const r = await open({ keys });
    rows(r)[3]!.click();
    await r.advance(700);
    expect(r.root.byAttr('data-relate')).toHaveLength(0);
    const answer = r.turns()[1]!;
    expect(answer.text).not.toMatch(/\b\d+ ms\b|ran in Relate|in your browser tab/i);
    expect(answer.byClass('gu-shaping')[0]!.text).toMatch(/^Recorded on \d{4}-\d{2}-\d{2} from the AI on the demo data with Relate 1\.0\.1: \d+ rows?\. The page drew the card from verified Relate rows\.$/);
    expect(answer.text).not.toContain('Relate runs the queries, right in your browser');   // the page's footer says Relate runs here; nothing ran in this tab, so a recorded card has none
    expect(answer.text).not.toMatch(/claude|haiku/i);   // owner #1046: no model's name on the page
  });

  it('a chain example says that its card was drawn from verified rows', async () => {
    const r = await open({ keys });
    rows(r)[RECORDED_ANSWERS.findIndex((e) => e.id === 'recorded-showcase-raven')]!.click();
    await r.advance(700);
    const answer = r.turns()[1]!;
    expect(answer.byAttr('data-genui', 'composed')[0]!.text).toContain(RECORDED_ANSWERS.find((e) => e.id === 'recorded-showcase-raven')!.answer);
    expect(answer.byClass('gu-shaping')[0]!.text).toBe('Recorded on 2026-12-06 from the AI on the demo data with Relate 1.0.1: 2 rows. The page drew the card from verified Relate rows.');
  });

  it('Brindle is not labelled a recorded answer (it is the demo worked example), and the chips still play it', async () => {
    await demo.replay('demo-owners-1'); // loads the demo recording's chunk once, so the play below needs no real time
    const r = await open({ keys });
    chips(r)[0]!.click();
    await r.advance(700);
    expect(kickers(r)).toEqual([S.exampleKicker, S.exampleKicker]);
    expect(r.turns()[1]!.text).not.toContain('recorded answer');
  });

  it('the list is still there after an answer, so the next one can be picked, and each answer draws its own card', async () => {
    const r = await open({ keys });
    rows(r)[0]!.click();
    await r.advance(700);
    expect(rows(r)).toHaveLength(RECORDED_ANSWERS.length);
    rows(r)[1]!.click();
    await r.advance(700);
    expect(r.turns().map((t) => t.getAttribute('data-role'))).toEqual(['user', 'answer', 'user', 'answer']);
    expect(r.turns()[3]!.text).toContain('Anchor Ltd');
  });

  it('every recorded example draws its recorded card (the lead and every fact in it) and the Cypher', async () => {
    const r = await open({ keys });
    for (let i = 0; i < RECORDED_ANSWERS.length; i++) {
      rows(r)[i]!.click();
      await r.advance(700);
    }
    const answers = r.turns().filter((t) => t.getAttribute('data-role') === 'answer');
    expect(answers).toHaveLength(RECORDED_ANSWERS.length);
    RECORDED_ANSWERS.forEach((e, i) => {
      const a = answers[i]!;
      const card = a.byAttr('data-genui', 'composed')[0]!.text;
      expect(card, e.id).toContain(e.answer);
      expect(card, e.id).toEqual(expect.stringContaining(e.view.lead));
      for (const f of e.facts) expect(card, `${e.id} ${f.shown}`).toContain(f.shown);
      expect(a.byClass('gu-cv-next'), e.id).toHaveLength(0);   // no next-question chips: they would ask the AI, and no key is on
      const code = a.byAttr('data-kind', 'cypher_block')[0]!.text;
      for (const q of e.queries) expect(code, e.id).toContain(q.cypher.replace(/\s+/g, ' ').slice(0, 40));
    });
  });
});

// OWNER-1034 B fix pass (review R1): Save case keeps the id of the recorded answer on screen, and a case opened from its address (a refresh, a shared link) names that id with no list
// row to click. The chat looks the id up in its examples, so the lookup has to hold the recorded list too, or the case is turned away as stale.
describe('a saved case that names a recorded answer', () => {
  it('opened from its address, plays that recorded answer: no stale notice, the visitor turn and the labelled answer, and nothing asked', async () => {
    caseBridge.request({ v: 1, d: 'demo', x: 'recorded-showcase-raven' }, 'case-address', null);
    const r = await open({ keys });
    await r.advance(700);
    expect(caseBridge.notice()).toBeNull();
    expect(r.turns().map((t) => t.getAttribute('data-role'))).toEqual(['user', 'answer']);
    expect(r.turns()[0]!.text).toContain('Who is at the top of Raven Partners Ltd? Follow the chain all the way up.');
    expect(r.turns()[1]!.byAttr('data-genui', 'composed')[0]!.text).toContain(RECORDED_ANSWERS.find((e) => e.id === 'recorded-showcase-raven')!.answer);
    expect(kickers(r)).toEqual([S.exampleKicker, recordedKicker(true)]);
    expect(r.explore).not.toHaveBeenCalled();
  });

  it('an id that is neither a worked example nor a recorded answer is still turned away as stale', async () => {
    caseBridge.request({ v: 1, d: 'demo', x: 'recorded-nope' }, 'case-address', null);
    const r = await open({ keys });
    await r.advance(700);
    expect(caseBridge.notice()?.kind).toBe('stale');
    expect(r.turns()).toHaveLength(0);
  });

  it('a live chat with no example index has no recorded list, so a case naming a recorded answer is stale there', async () => {
    caseBridge.request({ v: 1, d: 'demo', x: 'recorded-showcase-raven' }, 'case-address', null);
    const r = await open({ examplesOnly: false });
    await r.advance(700);
    expect(caseBridge.notice()?.kind).toBe('stale');
  });
});
