// @vitest-environment node
// OWNER-1068: the paragraph that opens each recorded answer is held in the record (a recorded answer asks no store, so it plays on any door), and it is the paragraph the page composes
// from its fixed reads. This composes every one again on the REAL demo store (relate-wasm in node, through the real tab runtime and tab engine) and compares: a change to the wording,
// to a read or to the data that does not re-record these paragraphs fails here.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { summaryOf } from '../../agent/summary';
import type { RelateEngine } from '../../relate/engine';
import { createPageEngine } from '../../relate/pageEngine';
import { createTabEngine } from '../../relate/tabEngine';
import { demoGraph, demoMetaSha, realTab } from '../../relate/tabEngine.testutil';
import { RECORDED_ANSWERS, recordedSummary, type RecordedAnswer } from './recordedExamples';

vi.setConfig({ testTimeout: 120_000, hookTimeout: 120_000 });

let engine: RelateEngine;
beforeAll(async () => {
  const real = await realTab({ mode: 'ro_cached' });
  engine = createTabEngine(real.rt, demoGraph(), { sha: demoMetaSha(), page: createPageEngine(demoGraph()) });
});

/** What a recorded question is about: its subject; the two companies a comparison read; nothing (the whole graph) for a count over the graph or a chart. */
const subjectsOf = (e: RecordedAnswer): string[] => (e.subject ? [e.subject] : e.type === 'compare' ? e.queries.map((q) => String(q.params.id)) : []);

describe('the paragraph of every recorded answer', () => {
  it.each(RECORDED_ANSWERS.map((e) => [e.id, e] as const))('%s is what the page composes on the demo store', async (_id, e) => {
    expect(await summaryOf(engine, subjectsOf(e))).toBe(e.summary);
    expect(recordedSummary({ id: e.id, question: e.question })).toBe(e.summary);
  });

  it('is 2 to 4 sentences and names what the example is about', () => {
    for (const e of RECORDED_ANSWERS) {
      const sentences = e.summary.split(/(?<=\.)\s+(?=[A-Z0-9])/);
      expect(sentences.length, e.id).toBeGreaterThanOrEqual(2);
      expect(sentences.length, e.id).toBeLessThanOrEqual(4);
    }
    expect(RECORDED_ANSWERS.find((e) => e.id === 'recorded-showcase-raven')!.summary).toContain('Yara G.');
    expect(RECORDED_ANSWERS.find((e) => e.id === 'recorded-showcase-zorvex')!.summary).toContain('Zorvex Q. holds 120 companies directly');
  });

  it('a question that is not recorded has none', () => {
    expect(recordedSummary({ id: 'demo-owners-1', question: 'Who controls Brindle Property Ltd?' })).toBeNull();
  });
});
