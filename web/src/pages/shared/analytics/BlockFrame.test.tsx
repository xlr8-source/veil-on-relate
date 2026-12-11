// BlockFrame (PAGES-P2u): the dossier layout. Data on the left, Run on Relate in a right rail, one element per block, the same place everywhere.
import { renderToString } from 'preact-render-to-string';
import { describe, expect, it } from 'vitest';
import type { RelateRun } from '../../../analytics';
import uiText from '../../../../../contracts/ui_text.json';
import { BlockFrame } from './BlockFrame';
import { countRunOnRelate, expectOneRunOnRelatePerCard } from './testkit';

const run: RelateRun = {
  query: { name: 'holders', text: 'MATCH (a)-[:CONTROLS]->(b) RETURN a', params: {} }, capability: 'one_hop', state: 'recorded', where: 'build',
  rows: 3, ms: 1.2, relate: '1.0.1', at: '2026-11-01', shaping: [], matches: null, not_run_reason: null,
};
const frame = (id: string, extra: Record<string, unknown> = {}) => (
  <BlockFrame id={id} title={`Title ${id}`} what={`What ${id} counts.`} run={run} {...extra}><p data-data={id}>data {id}</p></BlockFrame>
);

describe('BlockFrame', () => {
  const h = renderToString(frame('holders', { chip: '3 holders', note: 'Not a finding.' }));
  it('is a section named by its h2, with the what line and the count chip', () => {
    expect(h).toMatch(/<section[^>]*data-block="holders"[^>]*aria-labelledby="block-holders"/);
    expect(h).toMatch(/<h2[^>]*id="block-holders"[^>]*>Title holders<\/h2>/);
    expect(h).toContain('What holders counts.');
    expect(h).toContain('3 holders');
    expect(h).toContain('Not a finding.');
  });
  it('puts the data first and the Run on Relate rail after it, so a phone stacks it under the data', () => {
    expect(h.indexOf('data-data="holders"')).toBeGreaterThan(-1);
    expect(h.indexOf('data-run-on-relate')).toBeGreaterThan(h.indexOf('data-data="holders"'));
    expect(h).toMatch(/<(div|aside)[^>]*class="ab-rail"/);
    expect(h).toMatch(/<div[^>]*class="ab-data"/);
  });
  it('puts the "How Relate got this" footnote in the data column under the data and the note, not in the rail (P2U-SPACE)', () => {
    const data = h.slice(h.indexOf('class="ab-data"'), h.indexOf('class="ab-rail"'));
    const rail = h.slice(h.indexOf('class="ab-rail"'));
    expect(data).toContain('data-run-how');
    expect(data).toContain('How Relate got this');
    expect(data.indexOf('data-data="holders"')).toBeLessThan(data.indexOf('Not a finding.'));
    expect(data.indexOf('Not a finding.')).toBeLessThan(data.indexOf('data-run-how'));
    expect(rail).toContain('data-run-on-relate');
    expect(rail).not.toContain('data-run-how');
    expect(rail).not.toContain('How Relate got this');
    expect(rail).not.toContain(uiText.analytics.run_on_relate.capability.one_hop.line);
    expect(data).toContain(uiText.analytics.run_on_relate.capability.one_hop.line);
  });
  it('the footnote has one Checked line in recorded or live, and none in not run or not built', () => {
    const checked = (over: Partial<RelateRun>) => renderToString(frame('x', { run: { ...run, matches: 'checked', ...over } }));
    expect(checked({}).match(/>Checked</g) ?? []).toHaveLength(1);
    expect(checked({ state: 'live', where: 'local' }).match(/>Checked</g) ?? []).toHaveLength(1);
    expect(checked({ state: 'not_run', where: null, rows: null, ms: null, not_run_reason: 'too_slow' })).not.toContain('>Checked<');
    expect(checked({ state: 'not_built', where: null, rows: null, ms: null, relate: null, at: null, query: { name: null, text: '', params: {} } })).not.toContain('>Checked<');
  });
  it('sits beside the data by default, and goes under it for a block marked below or a block with no query (P2U-SPACE)', () => {
    const fit = (x: string) => x.match(/data-fit="([a-z]+)"/)?.[1];
    expect(fit(h)).toBe('side');
    expect(fit(renderToString(frame('a', { fit: 'below' })))).toBe('below');
    expect(fit(renderToString(frame('b', { fit: 'side' })))).toBe('side');
    // not built has no Cypher, so its rail is short: it always goes under the data, whatever the page asked for
    const nb = { ...run, state: 'not_built' as const, where: null, rows: null, ms: null, relate: null, at: null, query: { name: null, text: '', params: {} } };
    expect(fit(renderToString(frame('c', { run: nb })))).toBe('below');
    expect(fit(renderToString(frame('d', { run: nb, fit: 'side' })))).toBe('below');
  });
  it('a block whose run is not_run or not_built has no How Relate got this footnote; recorded and live do', () => {
    const base = { ...run, shaping: ['A step.'] };
    const has = (r: RelateRun, fit?: 'side' | 'below') => renderToString(frame('x', { run: r, ...(fit ? { fit } : {}) })).includes('data-run-how');
    expect(has(base)).toBe(true);
    expect(has({ ...base, state: 'live', where: 'local' })).toBe(true);
    expect(has({ ...base, state: 'not_run', where: null, rows: null, ms: null, not_run_reason: 'too_slow' })).toBe(false);
    expect(has({ ...base, state: 'not_run', where: null, rows: null, ms: null, not_run_reason: 'too_slow' }, 'below')).toBe(false);
    expect(has({ ...base, state: 'not_built', where: null, rows: null, ms: null, relate: null, at: null, query: { name: null, text: '', params: {} } })).toBe(false);
  });
  it('names the element for this card', () => {
    expect(h).toContain('aria-label="Run on Relate for Title holders"');
  });
  it('carries no chip, note or logo when none is given, and needs no brand asset', () => {
    const bare = renderToString(frame('loops'));
    expect(bare).not.toContain('ab-chip');
    expect(bare).not.toContain('ab-note');
    expect(bare).not.toMatch(/<img|archie|logo/i);
  });
  it('one Run on Relate per card, over several cards, every state including a block with no data', () => {
    const page = ['a', 'b', 'c'].map((id) => renderToString(frame(id))).join('') + renderToString(<BlockFrame id="d" title="D" what="d" run={{ ...run, state: 'not_built', query: { name: null, text: '', params: {} }, rows: null, ms: null }} />);
    expect(countRunOnRelate(page)).toEqual({ a: 1, b: 1, c: 1, d: 1 });
    expectOneRunOnRelatePerCard(page, ['a', 'b', 'c', 'd']);
  });
});

describe('expectOneRunOnRelatePerCard', () => {
  const card = (id: string, n: number) => `<section data-block="${id}">${'<div data-run-on-relate=""></div>'.repeat(n)}</section>`;
  it('fails on a card with none, a card with two, a missing card, and an extra card', () => {
    expect(() => expectOneRunOnRelatePerCard(card('a', 1) + card('b', 0), ['a', 'b'])).toThrow();
    expect(() => expectOneRunOnRelatePerCard(card('a', 2), ['a'])).toThrow();
    expect(() => expectOneRunOnRelatePerCard(card('a', 1), ['a', 'b'])).toThrow();
    expect(() => expectOneRunOnRelatePerCard(card('a', 1) + card('b', 1), ['a'])).toThrow();
    expect(() => expectOneRunOnRelatePerCard(card('a', 1) + card('b', 1), ['a', 'b'])).not.toThrow();
  });
});
