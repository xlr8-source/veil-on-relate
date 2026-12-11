// Run on Relate (N-REL, PAGES-P2u). Written first. One element, same place on every analytic. The full Cypher is always shown (Orbit PAGES-UX Q1):
// no Details toggle, no inner scroll, no expanded state. The words "in your tab" and "live" belong to state live and nowhere else.
import { renderToString } from 'preact-render-to-string';
import { afterEach, describe, expect, it } from 'vitest';
import uiText from '../../../../../contracts/ui_text.json';
import { QUERIES } from '../../../analytics';
import type { RelateRun, RunState } from '../../../analytics';
import { FakeElement, installDom, mount, tick } from '../../../genui/testdom';
import { RunHow, RunOnRelate, runCopy } from './RunOnRelate';
import { countRunOnRelate } from './testkit';

const R = uiText.analytics.run_on_relate;
const TITLE = 'Who controls it';
const TEXT = QUERIES.ubo_paths.text;

const run = (over: Partial<RelateRun> = {}): RelateRun => ({
  query: { name: 'ubo_paths', text: TEXT, params: { path_cap: 200000 } },
  capability: 'path_query', state: 'recorded', where: 'build', rows: 1234, ms: 412.34, relate: '1.0.1', at: '2026-11-01',
  shaping: ['Work out the effective range of each chain.', 'Group the people.'], matches: null, not_run_reason: null, ...over,
});
const notRun = (): RelateRun => run({ state: 'not_run', where: null, rows: null, ms: null, not_run_reason: 'too_slow' });
const notBuilt = (): RelateRun => run({ query: { name: null, text: '', params: {} }, capability: 'geospatial', state: 'not_built', where: null, rows: null, ms: null, relate: null, at: null, shaping: [] });
const live = (where: 'tab' | 'local' = 'tab'): RelateRun => run({ state: 'live', where, rows: 7, ms: 3.26, at: null });

const html = (r: RelateRun) => renderToString(<RunOnRelate run={r} title={TITLE} />);
const howHtml = (r: RelateRun) => renderToString(<RunHow run={r} />);
const textOf = (h: string) => h.replace(/<[^>]*>/g, ' ').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const IN_TAB_OR_LIVE = /\bin (?:your|this) tab\b|\blive\b/i;

let undo = () => {};
afterEach(() => undo());

describe('state recorded', () => {
  const h = html(run());
  const t = textOf(h);
  it('is one group named for the card, with the marker the page tests count', () => {
    expect(h).toContain('role="group"');
    expect(h).toContain(`aria-label="${R.group_label.replace('{title}', TITLE)}"`);
    expect(h.match(/data-run-on-relate/g)).toHaveLength(1);
    expect(t).toContain(R.name);
  });
  it('the summary line has the capability word, the rows, the time with one decimal, and the state', () => {
    expect(t).toContain('Path query · 1,234 rows · 412.3 ms');
    expect(t).toContain(R.state.recorded);
    expect(h).toContain(`data-state="recorded"`);
    expect(t).toContain(R.state_sr.recorded);
    expect(t).toContain(R.capability_prefix.trim());
  });
  it('says when and where it ran, with the engine version', () => {
    expect(t).toContain('Recorded when this snapshot was built: Relate 1.0.1 returned 1,234 rows in 412.3 ms.');
  });
  it('shows the whole Cypher text, exactly, and the parameters', () => {
    const code = h.match(/<code[^>]*data-code[^>]*>([\s\S]*?)<\/code>/);
    expect(code).not.toBeNull();
    expect(code![1]!.replace(/<[^>]*>/g, '').replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')).toBe(TEXT);
    expect(t).toContain('ubo_paths');
    expect(t).toContain(R.readonly_tag);
    expect(t).toContain('path_cap');
    expect(t).toContain('200000');
  });
  it('keeps the rail to the summary, the state and the Cypher: no capability line, steps or Checked in it (P2U-SPACE)', () => {
    expect(t).not.toContain(R.capability.path_query.line);
    expect(t).not.toContain(R.shaping);
    expect(t).not.toContain('Work out the effective range');
    expect(t).not.toContain(R.capability_label);
    expect(textOf(html(run({ matches: 'checked' })))).not.toContain(R.checked_label);
    expect(h).not.toContain('<dl class="ror-defs"');
  });
  it('does not say the rows a third time', () => {
    expect(t).not.toContain('returned by Relate, before the page shaped');
    expect(h).not.toContain('>Rows<');
    expect((t.match(/1,234 rows/g) ?? []).length).toBe(2);
  });
  it('has no Details or Show toggle, no expanded state, and one button only (copy)', () => {
    expect(h.match(/<button/g)).toHaveLength(1);
    expect(h).not.toContain('aria-expanded');
    expect(h).not.toContain('aria-controls');
    expect(t).not.toMatch(/\b(details|show|hide|expand|collapse|more)\b/i);
  });
  it('says the state to a screen reader once, not twice', () => {
    expect(t.split(R.state_sr.recorded)).toHaveLength(2);
    expect(h).not.toContain('class="ror-sr">' + R.state_sr.recorded);
  });
  it('gives the parameter list a name that is read out', () => {
    expect(h).toMatch(/<dl[^>]*role="group"[^>]*aria-label="Parameters"|<dl[^>]*aria-label="Parameters"[^>]*role="group"/);
  });
});

describe('the Checked line is true only where a run is recorded or live', () => {
  const checked = (r: RelateRun) => textOf(howHtml({ ...r, matches: 'checked' }));
  it('shows in recorded and live, and only when the page result is proven equal', () => {
    expect(checked(run())).toContain(R.checked_label);
    expect(checked(live())).toContain(R.checked_label);
    expect(textOf(howHtml(run()))).not.toContain(R.checked_label);
  });
  it('is absent in not run, even when matches says checked', () => {
    const c = checked(notRun());
    expect(c).not.toContain(R.checked_label);
    expect(c).not.toContain(R.matches_checked);
  });
  it('is absent in not built, even when matches says checked', () => {
    const c = checked(notBuilt());
    expect(c).not.toContain(R.checked_label);
    expect(c).not.toContain(R.matches_checked);
  });
});

describe('RunHow, the "How Relate got this" footnote (P2U-SPACE)', () => {
  const h = howHtml(run({ matches: 'checked' }));
  const t = textOf(h);
  it('is headed by the contract key, and is not a Run on Relate element', () => {
    expect(R.how_title).toBe('How Relate got this');
    expect(h).toMatch(/<h3[^>]*>How Relate got this<\/h3>/);
    expect(h).toContain('data-run-how');
    expect(h).not.toContain('data-run-on-relate');
    expect(h).not.toContain('<button');
  });
  it('has the capability line, the steps in order, then Checked', () => {
    expect(t).toContain(R.capability_label);
    expect(t).toContain(R.capability.path_query.line);
    expect(t).toContain(R.shaping);
    expect(h).toMatch(/<ol[^>]*>\s*<li[^>]*>Work out the effective range of each chain\.<\/li>\s*<li[^>]*>Group the people\.<\/li>/);
    expect(t.indexOf(R.capability.path_query.line)).toBeLessThan(t.indexOf('Work out the effective range'));
    expect(t.indexOf('Work out the effective range')).toBeLessThan(t.indexOf(R.checked_label));
    expect(t).toContain(R.matches_checked);
  });
  it('leaves out the steps when there are none, and says nothing about rows or time', () => {
    const bare = textOf(howHtml(run({ shaping: [] })));
    expect(bare).not.toContain(R.shaping);
    expect(bare).toContain(R.capability.path_query.line);
    expect(t).not.toMatch(/1,234|412\.3/);
  });
});

describe('RunHow renders only when Relate returned something: recorded or live (PAGES-P2u-fix3)', () => {
  const shown = (r: RelateRun) => howHtml(r).includes('data-run-how');
  it('state recorded: present, with the title', () => {
    expect(shown(run())).toBe(true);
    expect(textOf(howHtml(run()))).toContain(R.how_title);
  });
  it('state live: present, with the title', () => {
    expect(shown(live())).toBe(true);
    expect(textOf(howHtml(live('local')))).toContain(R.how_title);
  });
  it('state not_run: absent, nothing rendered, even with steps and checked set', () => {
    expect(howHtml({ ...notRun(), matches: 'checked' })).toBe('');
  });
  it('state not_built: absent, nothing rendered', () => {
    expect(howHtml(notBuilt())).toBe('');
    expect(howHtml({ ...notBuilt(), shaping: ['A step.'] })).toBe('');
  });
});

describe('rows and time formats', () => {
  it('no rows, 1 row, thousands commas', () => {
    expect(textOf(html(run({ rows: 0 })))).toContain('Path query · no rows · 412.3 ms');
    expect(textOf(html(run({ rows: 1 })))).toContain('Path query · 1 row · 412.3 ms');
    expect(textOf(html(run({ rows: 1234567 })))).toContain('1,234,567 rows');
  });
  it('time keeps one decimal, also for whole and small values', () => {
    expect(textOf(html(run({ ms: 5 })))).toContain('· 5.0 ms');
    expect(textOf(html(run({ ms: 0.04 })))).toContain('· 0.0 ms');
    expect(textOf(html(run({ ms: 1500.06 })))).toContain('· 1,500.1 ms');
  });
});

describe('state live', () => {
  it('in this tab: the chip says Live and the sentence says where it ran', () => {
    const t = textOf(html(live('tab')));
    expect(t).toContain(R.state.live);
    expect(t).toContain('Ran just now in this tab: Relate 1.0.1 returned 7 rows in 3.3 ms.');
    expect(t).toContain(R.state_sr.live);
  });
  it('on your machine: the local wording', () => {
    expect(textOf(html(live('local')))).toContain('Ran just now on your machine: Relate 1.0.1 returned 7 rows in 3.3 ms.');
  });
});

describe('state not_run', () => {
  const h = html(notRun());
  const t = textOf(h);
  it('says why nothing was recorded, with the limit in seconds, and still shows the Cypher and the copy button', () => {
    expect(t).toContain(R.state.not_run);
    expect(t).toContain('Path query · no run recorded');
    expect(t).toContain('this query went over our 2 second limit, so no run is recorded.');
    expect(t).toContain(R.state_sr.not_run);
    expect(h).toContain('data-code');
    expect(h).toContain(`aria-label="${R.copy.label}"`);
  });
  it('takes the limit from the caller, never a number of its own in the copy', () => {
    expect(textOf(renderToString(<RunOnRelate run={notRun()} title={TITLE} slowMs={5000} />))).toContain('over our 5 second limit');
  });
  it('shows no rows, no time, no invented figure', () => {
    expect(t).not.toMatch(/\d+(\.\d)? ms\b/);
    expect(t).not.toMatch(/\brows\b.*returned/);
  });
});

describe('state not_built', () => {
  const h = html(notBuilt());
  const t = textOf(h);
  it('says nothing runs yet; no terminal, no copy button, no rows or time', () => {
    expect(t).toContain(R.state.not_built);
    expect(t).toContain('Geospatial · no query yet');
    expect(t).toContain(R.not_built);
    expect(h).not.toContain('data-code');
    expect(h).not.toContain('<button');
    expect(h).not.toContain(R.readonly_tag);
    expect(t).not.toMatch(/\d+(\.\d)? ms\b/);
  });
});

describe('the words "in your tab" and "live"', () => {
  it('appear only in state live', () => {
    for (const r of [run(), run({ rows: 0 }), run({ matches: 'checked' }), notRun(), notBuilt()]) {
      const h = html(r);
      expect(textOf(h), r.state).not.toMatch(IN_TAB_OR_LIVE);
      expect(h.toLowerCase(), r.state).not.toContain('in your tab');
    }
    expect(textOf(html(live()))).toMatch(IN_TAB_OR_LIVE);
  });
  it('no copy key outside the live sentences and the Live chip holds them', () => {
    const strings = (v: unknown): string[] => (typeof v === 'string' ? [v] : Object.values(v as object).flatMap(strings));
    const own = strings({ ...R, live_tab: '', live_local: '', state: { ...R.state, live: '' }, state_sr: { ...R.state_sr, live: '' } });
    for (const s of own) expect(s).not.toMatch(/in your tab|in this tab|\blive\b/i);
  });
});

describe('runCopy, the one place that picks the words for a state', () => {
  it('returns chip, screen reader chip, facts and sentence for each state', () => {
    const states: RunState[] = ['recorded', 'live', 'not_run', 'not_built'];
    const runs = { recorded: run(), live: live(), not_run: notRun(), not_built: notBuilt() };
    for (const s of states) {
      const c = runCopy(runs[s]);
      expect(c.chip).toBe(R.state[s]);
      expect(c.chipSr).toBe(R.state_sr[s]);
      expect(c.facts.length).toBeGreaterThan(0);
      expect(c.sentence.length).toBeGreaterThan(0);
    }
  });
  it('throws on a recorded run that has no numbers, instead of printing a blank', () => {
    expect(() => runCopy(run({ rows: null }))).toThrow();
    expect(() => runCopy(run({ ms: null }))).toThrow();
  });
});

describe('the copy button', () => {
  const button = (root: FakeElement) => root.byAttr('data-control', 'copy')[0]!;
  it('is an icon button named "Copy Cypher" with the same tooltip and no word on it', async () => {
    undo = installDom();
    const root = await mount(<RunOnRelate run={run()} title={TITLE} />);
    const b = button(root);
    expect(b.localName).toBe('button');
    expect(b.attrs.get('aria-label')).toBe('Copy Cypher');
    expect(b.attrs.get('title')).toBe('Copy Cypher');
    expect(b.attrs.get('type')).toBe('button');
    expect(b.text).toBe('');
    expect(b.byTag('svg')[0]!.attrs.get('aria-hidden')).toBe('true');
  });
  it('copies the query text only, then shows the copied state and says so politely', async () => {
    const written: string[] = [];
    undo = installDom({ clipboard: { writeText: (t) => (written.push(t), Promise.resolve()) } });
    const root = await mount(<RunOnRelate run={run()} title={TITLE} />);
    button(root).click();
    await tick(5);
    expect(written).toEqual([TEXT]);
    expect(button(root).attrs.get('data-copy-state')).toBe('copied');
    expect(button(root).attrs.get('title')).toBe(R.copy.done);
    expect(button(root).attrs.get('aria-label')).toBe('Copy Cypher');
    const live = root.byAttr('role', 'status')[0]!;
    expect(live.attrs.get('aria-live')).toBe('polite');
    expect(live.text).toBe(R.copy.done);
  });
  it('a failed copy says so and does not claim success', async () => {
    undo = installDom({ clipboard: { writeText: () => Promise.reject(new Error('denied')) } });
    const root = await mount(<RunOnRelate run={run()} title={TITLE} />);
    button(root).click();
    await tick(5);
    expect(button(root).attrs.get('data-copy-state')).toBe('failed');
    expect(root.byAttr('role', 'status')[0]!.text).toBe(R.copy.failed);
    expect(button(root).attrs.get('title')).toBe(R.copy.failed);
    expect(button(root).attrs.get('aria-label')).toBe('Copy Cypher');
  });
  it('with no clipboard it fails the same way, without throwing', async () => {
    undo = installDom({ clipboard: null });
    const root = await mount(<RunOnRelate run={run()} title={TITLE} />);
    button(root).click();
    await tick(5);
    expect(button(root).attrs.get('data-copy-state')).toBe('failed');
  });
});

describe('the brand switch (Q10)', () => {
  it('the element needs no logo and no mascot in any state: no image, no brand word', () => {
    for (const r of [run(), live(), notRun(), notBuilt()]) {
      const h = html(r);
      expect(h).not.toMatch(/<img|<picture|<video|archie|logo|brand/i);
    }
  });
});

describe('the shared one-per-card helper', () => {
  it('counts exactly one marker in each block and names the block that has none or two', () => {
    const el = (id: string, n: number) => `<section data-block="${id}">x${'<div data-run-on-relate=""></div>'.repeat(n)}</section>`;
    expect(countRunOnRelate(el('a', 1) + el('b', 1))).toEqual({ a: 1, b: 1 });
    expect(() => countRunOnRelate(el('a', 1) + el('b', 0))).not.toThrow();
    expect(countRunOnRelate(el('a', 1) + el('b', 0))).toEqual({ a: 1, b: 0 });
    expect(countRunOnRelate(el('a', 2))).toEqual({ a: 2 });
  });
});
