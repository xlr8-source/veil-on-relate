// The People section (owner #622 to #624, D-56, build slice B2): five cards from the People shapers, run live through the page's read. What this proves:
//  - the five cards in order, each with its own Cypher behind its toggle (the mix card with both of its statements) and a time only for a live read;
//  - every figure is a sentinel row value or a share of two of them; with nothing returned there is no digit outside a Cypher block and each card says why;
//  - a person is drawn by display name only, never as a button into the company pane, and a pair of nationality and residence has no id drawn;
//  - the mix card waits for the page's flags, and the abroad card says it has no nationality map instead of a figure when a value is unmapped;
//  - recorded rows carry no people: one line, nothing run; a retry runs that read again and no other.
import { h } from 'preact';
import { act } from 'preact/test-utils';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import uiText from '../../../../../contracts/ui_text.json';
import type { JsonObject } from '../../../contracts/common';
import { FakeElement, type FakeNode, installDom, mount, tick } from '../../../genui/testdom';
import { blankRead } from '../../../insights/run';
import { insightRead, type InsightRead } from '../../../insights/run';
import { PEOPLE_QUERIES, PEOPLE_TEXTS, type PeopleQuery } from '../../../insights/people/texts';
import { PeopleSection } from './PeopleSection';
import { PEOPLE } from './strings';

const ROWS: Record<PeopleQuery, JsonObject[]> = {
  people_layers: [{ id: 'p:P1', name: 'Pat One', direct: 7701, reached: 7702 }, { id: 'p:P2', name: 'Protected person', direct: 1, reached: 3 }],
  people_officers: [{ id: 'p:P3', labels: ['Person'], name: 'Nom One', boards: 2, nominee: 7711 }, { id: 'e:F1', labels: ['Entity'], name: 'Firm One', boards: 5, nominee: 0 }],
  people_deep: [{ id: 'p:P4', name: 'Deep One', depth: 4 }, { id: 'p:P5', name: 'Deep Two', depth: 3 }],
  people_abroad: [
    { nationality: 'British', residence: 'United Kingdom', abroad: false, unmapped: false, people: 7731 },
    { nationality: 'British', residence: 'United States', abroad: true, unmapped: false, people: 7732 },
    { nationality: null, residence: null, abroad: false, unmapped: false, people: 7733 },
  ],
  people_nat_all: [{ nationality: 'British', people: 7741 }, { nationality: 'Irish', people: 7742 }, { nationality: null, people: 7743 }],
  people_nat_behind: [
    { company: 'c:S1', person: 'p:A', nationality: 'British' }, { company: 'c:S1', person: 'p:B', nationality: 'Irish' },
    { company: 'c:S2', person: 'p:A', nationality: 'British' }, { company: 'c:Z', person: 'p:C', nationality: null },
  ],
};
const FLAGGED = new Set(['c:S1', 'c:S2']);

function fake(rows: Partial<Record<PeopleQuery, JsonObject[]>> = {}, by: InsightRead['by'] = 'relate_tab', ms = 6) {
  const asked: string[] = [];
  let live = 0;
  let overlap = 0;
  const read = insightRead(by, async (ref) => {
    const id = (ref as { id: PeopleQuery }).id;
    asked.push(id);
    live++; overlap = Math.max(overlap, live);
    await Promise.resolve();
    live--;
    if (!(id in PEOPLE_TEXTS)) throw new Error('only the People reads');
    return { rows: rows[id] ?? ROWS[id], truncated: false, ms };
  });
  return { read, asked, overlap: () => overlap };
}

let undo: () => void;
beforeEach(() => { undo = installDom(); });
afterEach(() => undo());

const flagReads = [blankRead('insight_loops', 'not_run')];
async function open(read: InsightRead, props: { flagged?: ReadonlySet<string> | null; flagReads?: typeof flagReads; onRetry?: (id: string) => void } = {}): Promise<FakeElement> {
  const root = await mount(h(PeopleSection, { read, flagged: FLAGGED, flagReads: [], ...props }));
  await act(async () => { await tick(30); });
  return root;
}
/** What a person reads: Cypher blocks left out. */
function pageText(root: FakeElement): string {
  const out: string[] = [];
  const walk = (n: FakeNode): void => {
    if (!(n instanceof FakeElement)) { out.push(n.textContent); return; }
    if (n.localName === 'pre') return;
    const label = n.getAttribute('aria-label');
    if (label) out.push(label);
    n.childNodes.forEach(walk);
  };
  walk(root);
  return out.join(' ');
}
const card = (root: FakeElement, id: string) => root.byAttr('data-tile', `people-${id}`)[0]!;
const IDS = ['layers', 'officers', 'deep', 'abroad', 'mix'] as const;

describe('the words', () => {
  it('hold no digit, and no em dash or en dash', () => {
    expect(JSON.stringify(PEOPLE)).not.toMatch(/[0-9]/);
    expect(JSON.stringify(PEOPLE)).not.toMatch(new RegExp('[\\u2013\\u2014]'));
  });

  it.each([
    [0, '0 people with a nominee appointment', []],
    [1, '1 person with a nominee appointment', ['1 nominee appointment, 1 board']],
    [3, '3 people with a nominee appointment', ['2 nominee appointments, 1 board', '1 nominee appointment, 2 boards', '1 nominee appointment, 1 board']],
  ] as const)('agrees with %i people and inflects appointments and boards independently', async (count, headline, details) => {
    const officers = [
      { id: 'p:A', labels: ['Person'], name: 'Nominee A', boards: 1, nominee: 1 },
      { id: 'p:B', labels: ['Person'], name: 'Nominee B', boards: 1, nominee: 2 },
      { id: 'p:C', labels: ['Person'], name: 'Nominee C', boards: 2, nominee: 1 },
    ];
    const serial = { id: 'p:S', labels: ['Person'], name: 'Serial officer', boards: 5, nominee: 0 };
    const root = await open(fake({ people_officers: [...officers.slice(0, count), serial] }).read);
    const nominees = card(root, 'officers');
    expect(nominees.byClass('ins-how').map((row) => row.text)).toEqual(details);
    expect(pageText(nominees)).toContain(headline);
  });

  it.each([0, 1, 3])('agrees with %i firms and people with unknown nationalities', async (count) => {
    const known = { nationality: 'British', residence: 'United States', abroad: true, unmapped: false, people: 1 };
    const root = await open(fake({
      people_officers: [ROWS.people_officers[0]!, ...Array.from({ length: count }, (_, i) => ({ ...ROWS.people_officers[1]!, id: `e:F${i}` }))],
      people_abroad: [known, ...(count ? [{ ...known, nationality: null, residence: null, abroad: false, people: count }] : [])],
      people_nat_all: [{ nationality: 'British', people: 1 }, ...(count ? [{ nationality: null, people: count }] : [])],
      people_nat_behind: [{ company: 'c:S1', person: 'p:A', nationality: 'British' }],
    }).read);
    const officers = card(root, 'officers').text;
    const abroad = pageText(card(root, 'abroad'));
    const mix = pageText(card(root, 'mix'));
    if (count === 0) {
      expect(officers).not.toContain('firms are officers');
      expect(abroad).not.toContain('no nationality on record');
      expect(mix).not.toContain('no nationality on record');
    } else {
      expect(officers).toContain(count === 1 ? '1 firm is an officer' : '3 firms are officers');
      const unknown = count === 1 ? '1 person has no nationality on record' : '3 people have no nationality on record';
      expect(abroad).toContain(unknown);
      expect(mix).toContain(`${unknown} and ${count === 1 ? 'is' : 'are'} left out of the bars.`);
    }
    expect(abroad).toContain('1 person living abroad');
    expect(abroad).toContain('of 1 person with a nationality and a residence');
    expect(mix).toContain('1 person behind flagged companies');
    expect(mix).toContain('of 1 person with a nationality');
  });
});

describe('the five cards', () => {
  it('are layers, officers, deep, abroad and mix in that order, under one heading, each with a heading of its own', async () => {
    const root = await open(fake().read);
    expect(root.byTag('h2')[0]!.text).toBe(PEOPLE.title);
    expect(root.byAttr('data-tile').map((c) => c.getAttribute('data-tile'))).toEqual(IDS.map((i) => `people-${i}`));
    expect(IDS.map((i) => card(root, i).byTag('h3')[0]!.text)).toEqual([PEOPLE.layers.name, PEOPLE.officers.name, PEOPLE.deep.name, PEOPLE.abroad.name, PEOPLE.mix.name]);
  });
  it('run their texts one at a time in the run order of the people lane, each text once', async () => {
    const f = fake();
    await open(f.read);
    expect(f.asked).toEqual([...PEOPLE_QUERIES]);
    expect(f.overlap()).toBe(1);
  });
  it('show the figures of their rows: people, shares, bars and the worst three', async () => {
    const root = await open(fake().read);
    expect(card(root, 'layers').text).toContain('2');
    expect(card(root, 'layers').text).toContain('Reaches 7,702 companies, 7,701 directly');
    expect(card(root, 'officers').text).toContain('7,711');
    expect(card(root, 'officers').text).toContain('7,711 nominee appointments, 2 boards');
    expect(card(root, 'deep').text).toContain('4 links down');
    const abroad = card(root, 'abroad').text;
    expect(abroad).toContain('7,732');
    expect(abroad).toContain('50.0% of 15,463 people with a nationality and a residence');
    expect(abroad).toContain('7,733 people have no nationality on record.');
    expect(abroad).toContain(fillText(PEOPLE.abroad.lives, { residence: 'United States' }));
  });
  it('the mix card joins the page flags: people behind flagged companies against all, unknown nationalities left out of the bars', async () => {
    const root = await open(fake().read);
    const mix = card(root, 'mix');
    expect(mix.text).toContain('0.0% of 15,483 people with a nationality');
    expect(mix.text).toContain('7,743 people have no nationality on record and are left out of the bars.');
    expect(mix.byAttr('class', 'ins-pair-row').length).toBeGreaterThan(0);
    const names = mix.byAttr('title').map((e) => e.getAttribute('title'));
    expect(names).toEqual(expect.arrayContaining(['British', 'Irish']));
    expect(names).not.toContain(null);
  });
  it('a person is drawn by display name and never as a button into the company pane; a pair has no id drawn', async () => {
    const root = await open(fake().read);
    expect(card(root, 'layers').text).toContain('Protected person');
    for (const id of IDS) expect(card(root, id).byAttr('data-pick').length, id).toBe(0);
    expect(card(root, 'abroad').text).not.toContain('["British"');
    expect(root.byAttr('data-pick').length).toBe(0);
  });
  it('each card has its Cypher behind its toggle, the mix card both statements, and the time of a live read', async () => {
    const root = await open(fake({}, 'relate_tab', 9).read);
    for (const id of IDS) {
      const c = card(root, id);
      await act(async () => { c.byAttr('data-query-toggle')[0]!.click(); await tick(1); });
      const text = c.byAttr('data-cypher')[0]!.text;
      if (id === 'mix') { expect(text).toContain(PEOPLE_TEXTS.people_nat_all); expect(text).toContain(PEOPLE_TEXTS.people_nat_behind); }
      else expect(text).toBe(PEOPLE_TEXTS[`people_${id}` as PeopleQuery]);
      expect(c.byAttr('data-run-line')[0]!.text).toMatch(/ms/);
    }
    expect(card(root, 'mix').byAttr('data-run-line')[0]!.text).toContain('18');
  });
});

describe('nothing returned', () => {
  it('empty reads: every card says so and nothing outside a Cypher block holds a digit', async () => {
    const empty = Object.fromEntries(PEOPLE_QUERIES.map((id) => [id, []])) as unknown as Record<PeopleQuery, JsonObject[]>;
    const root = await open(fake(empty).read);
    for (const id of IDS) expect(card(root, id).text, id).toContain(uiText.insights.states.empty);
    expect(pageText(root)).not.toMatch(/[0-9]/);
  });
  it('failed reads: the failed word, a Retry that asks that read again and no other, and no digit', async () => {
    let fail = true;
    const asked: string[] = [];
    const read = insightRead('relate_tab', async (ref) => {
      const id = (ref as { id: PeopleQuery }).id;
      asked.push(id);
      if (id === 'people_deep' && fail) throw new Error('planted');
      return { rows: ROWS[id], truncated: false, ms: 3 };
    });
    const root = await open(read);
    expect(card(root, 'deep').text).toContain(uiText.insights.states.failed);
    expect(card(root, 'deep').text).not.toMatch(/\d/);
    fail = false;
    const before = asked.length;
    await act(async () => { card(root, 'deep').byAttr('data-retry')[0]!.click(); await tick(20); });
    expect(asked.slice(before)).toEqual(['people_deep']);
    expect(card(root, 'deep').text).not.toContain(uiText.insights.states.failed);
    expect(card(root, 'deep').text).toContain('4 links down');
  });
  it('a row of the wrong type is a failed read, never a figure', async () => {
    const root = await open(fake({ people_layers: [{ id: 'p:P1', name: 'Pat', direct: 'many', reached: 4 }] }).read);
    expect(card(root, 'layers').text).toContain(uiText.insights.states.failed);
    expect(card(root, 'layers').byAttr('data-tile').length).toBe(0);
  });
  it('the mix card waits for the flags of the page: no figure, the word of the flag read it waits for', async () => {
    const root = await open(fake().read, { flagged: null, flagReads: [blankRead('insight_loops', 'waiting')] });
    const mix = card(root, 'mix');
    expect(mix.text).toContain(uiText.insights.states.waiting);
    expect(mix.text).not.toMatch(/\d/);
    expect(card(root, 'layers').text).toContain('Pat One');
  });
  it('a retry of a flag read the mix card waits on is the page\'s to run, not the section\'s', async () => {
    const asked: string[] = [];
    const failedFlag = { ...blankRead('insight_loops', 'not_run'), status: 'error' as const, error: 'failed' as const };
    const f = fake();
    const root = await open(f.read, { flagged: null, flagReads: [failedFlag], onRetry: (id) => asked.push(id) });
    await act(async () => { card(root, 'mix').byAttr('data-retry')[0]!.click(); await tick(5); });
    expect(asked).toEqual(['insight_loops']);
    expect(f.asked.filter((id) => id === 'insight_loops')).toEqual([]);
  });
  it('an unmapped nationality turns the abroad card into "no nationality map", with no figure', async () => {
    const root = await open(fake({ people_abroad: [{ nationality: 'Zork', residence: 'Zorkland', abroad: false, unmapped: true, people: 7777 }] }).read);
    expect(card(root, 'abroad').text).toContain(PEOPLE.abroad.nomap);
    expect(card(root, 'abroad').text).not.toContain('7,777');
  });
});

describe('recorded rows', () => {
  it('carry no people: one line, nothing run, no card', async () => {
    const f = fake({}, 'recorded');
    const root = await open(f.read);
    expect(f.asked).toEqual([]);
    expect(root.byAttr('data-people-recorded')[0]!.text).toBe(PEOPLE.recorded);
    expect(root.byAttr('data-tile').length).toBe(0);
    expect(pageText(root)).not.toMatch(/[0-9]/);
  });
});

function fillText(template: string, slots: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (_m, k: string) => slots[k]!);
}
